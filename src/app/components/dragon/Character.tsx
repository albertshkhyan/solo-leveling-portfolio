import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { HERO } from './hero';
import { KAMISH_RED, SHADOW_BLUE, type Director } from './director';
import { CHARACTER_DISTANCE, pointAtViewDistance, type Stage } from './layout';
import type { StageRef } from './Ground';

/**
 * Sung Jinwoo: public/models/jinwoo.glb, built by scripts/blender/jinwoo.py (painted per vertex, no
 * textures) and jinwoo_rig.py (skeleton, skin weights, and the clips `idle` and `arise`). After
 * replacing the model, bump `?v=` here and in index.html (preload).
 */
export const CHARACTER_MODEL_URL = `${import.meta.env.BASE_URL}models/jinwoo.glb?v=4`;

const C = HERO.character;

/**
 * Cel shading in his own colours: one hard step from light to a tinted shadow, a cool sheen where
 * dark cloth faces the light, and an edge light from the storm behind him (red, blue once the
 * shadow is summoned; lightning makes it flare). The light is fixed to the camera, not the world,
 * so he stays readable against the dark sky.
 */
const VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
varying vec3 vColor;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vColor = color.rgb;
  // position and normal as his skeleton has moved them: transformed, objectNormal
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
  vNormal = normalize(normalMatrix * objectNormal);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uLight;
uniform float uShadeAt;
uniform vec3 uShade;
uniform vec3 uSheen;
uniform vec3 uRimColor;
uniform float uRim;
uniform float uFlash;
varying vec3 vColor;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vView);
  float ndl = dot(n, uLight);
  float lit = smoothstep(uShadeAt - 0.02, uShadeAt + 0.02, ndl);
  vec3 col = vColor * mix(uShade, vec3(1.0), lit);

  // Dark cloth and hair would be flat black: give what faces the light a band of cool sheen.
  float dark = 1.0 - smoothstep(0.03, 0.30, dot(vColor, vec3(0.299, 0.587, 0.114)));
  float band = smoothstep(0.66, 0.70, ndl) * 0.45 + smoothstep(0.86, 0.89, dot(n, normalize(uLight + v))) * 0.55;
  col += uSheen * band * dark;

  // Edge light from behind.
  float fres = 1.0 - max(dot(n, v), 0.0);
  float rim = smoothstep(0.70, 0.78, fres);
  col += uRimColor * rim * (uRim + uFlash * ${C.rimFlash.toFixed(2)});
  col *= 1.0 + uFlash * 0.3;

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** The ink line: the body drawn again, pushed out along its normals, back faces only. */
const OUTLINE_VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
uniform float uThickness;
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
  mv.xyz += normalize(normalMatrix * objectNormal) * uThickness;
  gl_Position = projectionMatrix * mv;
}`;

const OUTLINE_FRAG = /* glsl */ `
uniform vec3 uColor;
void main() {
  gl_FragColor = vec4(uColor, 1.0);
  #include <colorspace_fragment>
}`;

const _center = new THREE.Vector3();
const _offset = new THREE.Vector3();
const _up = new THREE.Vector3();
const _look = new THREE.Matrix4();
const _yaw = new THREE.Quaternion();
const Y_AXIS = new THREE.Vector3(0, 1, 0);

interface CharacterProps {
  director: Director;
  /** Going true plays the ARISE gesture once, then he returns to idle. */
  summoned: boolean;
  stage: StageRef;
  baseCamera: THREE.PerspectiveCamera;
  reducedMotion: boolean;
  onFirstFrame?: () => void;
}

/**
 * The character, standing in the 3D scene exactly where his DOM image sits (the image stays in the
 * page for layout and accessibility, hidden once this renders). Living in the scene lets the dragon
 * land *behind* him and the dust roll *in front of* him. He faces the camera and turns a little
 * toward the pointer. His skeleton plays the model's own clips: `idle` (breathing, shifting his
 * weight) in a loop, and `arise` (the right hand raised, opening, closing) once per summon.
 */
export function Character({ director, summoned, stage, baseCamera, reducedMotion, onFirstFrame }: CharacterProps) {
  const group = useRef<THREE.Group>(null);
  const notified = useRef(false);
  const yaw = useRef(0);
  const { scene, animations } = useGLTF(CHARACTER_MODEL_URL, false, true);

  const body = useMemo(() => {
    let found: THREE.SkinnedMesh | null = null;
    scene.traverse((o) => {
      if (!found && (o as THREE.SkinnedMesh).isSkinnedMesh) found = o as THREE.SkinnedMesh;
    });
    return found as THREE.SkinnedMesh | null;
  }, [scene]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        vertexColors: true,
        uniforms: {
          uLight: { value: new THREE.Vector3(...C.light).normalize() },
          uShadeAt: { value: C.shadeAt },
          uShade: { value: new THREE.Color(C.shade) },
          uSheen: { value: new THREE.Color(C.sheen).multiplyScalar(C.sheenAmount) },
          uRimColor: { value: KAMISH_RED.clone() },
          uRim: { value: C.rim },
          uFlash: { value: 0 },
        },
        fog: false,
      }),
    []
  );
  const outline = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: OUTLINE_VERT,
        fragmentShader: OUTLINE_FRAG,
        uniforms: { uThickness: { value: 0 }, uColor: { value: new THREE.Color(C.outlineColor) } },
        side: THREE.BackSide,
        fog: false,
      }),
    []
  );
  useEffect(
    () => () => {
      material.dispose();
      outline.dispose();
    },
    [material, outline]
  );

  // Dress the loaded mesh in the cel material, and draw it a second time, on the same skeleton, as the ink line.
  useLayoutEffect(() => {
    if (!body) return;
    const loaded = body.material;
    body.material = material;
    body.frustumCulled = false; // its bounds are the rest pose's
    body.renderOrder = 2;
    let ink: THREE.SkinnedMesh | null = null;
    if (C.outline > 0 && body.parent) {
      ink = new THREE.SkinnedMesh(body.geometry, outline);
      ink.position.copy(body.position);
      ink.quaternion.copy(body.quaternion);
      ink.scale.copy(body.scale);
      ink.bind(body.skeleton, body.bindMatrix);
      ink.frustumCulled = false;
      ink.renderOrder = 2;
      body.parent.add(ink);
    }
    return () => {
      body.material = loaded;
      ink?.removeFromParent();
    };
  }, [body, material, outline]);

  const mixer = useMemo(() => new THREE.AnimationMixer(scene), [scene]);
  const clips = useMemo(() => {
    const action = (name: string) => {
      const clip = THREE.AnimationClip.findByName(animations, name);
      return clip ? mixer.clipAction(clip) : null;
    };
    const arise = action('arise');
    if (arise) {
      arise.setLoop(THREE.LoopOnce, 1);
      arise.clampWhenFinished = true; // it ends in the rest pose and holds it while idle fades back in
    }
    return { idle: action('idle'), arise };
  }, [mixer, animations]);

  // Idle from the start; when ARISE has played through, blend back to it.
  useEffect(() => {
    const { idle, arise } = clips;
    if (reducedMotion || !idle) return;
    idle.reset().play();
    const onFinished = (e: { action: THREE.AnimationAction }) => {
      if (e.action !== arise) return;
      idle.enabled = true;
      arise.crossFadeTo(idle, C.ariseBlendOut, false);
    };
    mixer.addEventListener('finished', onFinished);
    return () => {
      mixer.removeEventListener('finished', onFinished);
      mixer.stopAllAction();
    };
  }, [mixer, clips, reducedMotion]);

  // The summon: the gesture starts with the shout's audio. Its hand opens 1 s in (ARISE_APEX in
  // jinwoo_rig.py), which is when the page shows the ARISE word (ARISE_AUDIO_TIMESTAMP_S in HeroSection).
  useEffect(() => {
    const { idle, arise } = clips;
    if (!summoned || reducedMotion || !arise) return;
    arise.reset().play();
    if (idle) idle.crossFadeTo(arise, C.ariseBlendIn, false);
  }, [summoned, clips, reducedMotion]);

  useFrame((_, rawDelta) => {
    const g = group.current;
    const s: Stage | null = stage.current;
    if (!g || !s || !body) return;
    const r = s.character;
    const F = C.frame;

    // Fit the poster's window (C.frame, in the model's own plane) onto the DOM image's box, using
    // the unshaken camera: same centre, same height.
    const cx = (r.left + r.right) / 2;
    const center = _center.copy(pointAtViewDistance(baseCamera, cx, (r.top + r.bottom) / 2, CHARACTER_DISTANCE));
    const top = pointAtViewDistance(baseCamera, cx, r.top, CHARACTER_DISTANCE);
    const bottom = pointAtViewDistance(baseCamera, cx, r.bottom, CHARACTER_DISTANCE);
    const scale = top.distanceTo(bottom) / (F.top - F.bottom);

    // Facing the camera from where he stands, then turned a little toward the pointer.
    const dt = Math.min(rawDelta, 1 / 20);
    if (!reducedMotion) mixer.update(Math.min(rawDelta, 0.25)); // real time, to stay with the audio
    const follow = THREE.MathUtils.clamp(director.pointer.x - cx, -1, 1) * THREE.MathUtils.degToRad(C.followDeg);
    const sway = Math.sin(director.time * 0.45) * THREE.MathUtils.degToRad(C.swayDeg);
    yaw.current = THREE.MathUtils.damp(yaw.current, reducedMotion ? 0 : follow + sway, 2.5, dt);
    _up.set(0, 1, 0).applyQuaternion(baseCamera.quaternion);
    _look.lookAt(baseCamera.position, center, _up);
    g.quaternion.setFromRotationMatrix(_look).multiply(_yaw.setFromAxisAngle(Y_AXIS, yaw.current));
    g.scale.setScalar(scale);
    _offset.set((F.left + F.right) / 2, (F.top + F.bottom) / 2, 0).multiplyScalar(scale);
    _offset.applyQuaternion(_yaw.setFromRotationMatrix(_look));
    g.position.copy(center).sub(_offset);
    g.visible = true;

    const u = material.uniforms;
    u.uFlash.value = director.flash;
    (u.uRimColor.value as THREE.Color).copy(KAMISH_RED).lerp(SHADOW_BLUE, director.shadow);
    outline.uniforms.uThickness.value = C.outline * (F.top - F.bottom) * scale;

    if (!notified.current) {
      notified.current = true;
      // Hand over from the DOM image after this frame has been drawn.
      requestAnimationFrame(() => onFirstFrame?.());
    }
  });

  if (!body) return null;
  return (
    <group ref={group} visible={false}>
      <primitive object={scene} />
    </group>
  );
}
