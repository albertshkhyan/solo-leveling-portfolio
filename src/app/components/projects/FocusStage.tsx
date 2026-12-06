import { Environment, useGLTF } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { cancelFrame, frame, type FrameData, type MotionValue } from 'motion/react';
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { DEVICE_MODELS, DISPLAY_INSET, SCREEN_SIZE, quadTransform, type DeviceKind, type DeviceModel } from './devices';
import type { FocusSession } from './focus';
import { focusArea, screenDesign } from './focusLayout';
import { cardPose, createPoseAt, focusPose, glassQuad, pathFor, poseAt, projectionFor, type FocusPath } from './focusPose';

/**
 * The device chosen on a card, live: the laptop or phone model (public/models/projects/), drawn
 * over the whole page in a canvas of its own. It starts exactly where the card's picture shows it
 * (the same camera, the same place), then comes to the viewer: nearer in depth, turning its screen
 * to face them (focusPose.ts). Each frame it also lays the page's HTML screen onto its glass (the
 * `screen` element, warped to the glass's corners), so the screen is the device's, wherever it is.
 *
 * It draws in motion's frame loop, as the carousel's platforms do, and only while something moves:
 * the flight, a resize, or a video playing on the glass. Lit by the studio its picture was drawn in
 * (scripts/blender/devices.py: a soft key and fill, light from above, blue and violet rims, a dark
 * world with a cool sky high above), as the picture's camera saw it; the studio turns with the
 * device as it flies, so it stays lit as its picture was, and the hand-over is hard to see.
 */

RectAreaLightUniformsLib.init();
useGLTF.preload(DEVICE_MODELS.laptop.url, false, true);
useGLTF.preload(DEVICE_MODELS.phone.url, false, true);

/** The studio's lights (devices.py's LIGHTS, each set's in its devices.json): one count always, so the shaders are built once. */
const LIGHTS = 5;
/**
 * The world the metal reflects (linear RGB): dark below, a cool grey only high above (devices.py's
 * ramp, from 0.45 to 0.85 of the way up); and the exposure (AgX, as the pictures).
 */
const WORLD = { below: new THREE.Color(0.006, 0.007, 0.012), above: new THREE.Color(0.09, 0.1, 0.15), ramp: [0.45, 0.85], exposure: 2 ** 0.35 };
/**
 * Each light's strength on the live models, beside the pictures' (key, fill, top, blue rim, violet
 * rim): three.js's soft lights cast no shadows (the laptop's lid no longer keeps the rims off its
 * keyboard) and EEVEE's are not three.js's. Fitted by measuring the hand-over against the pictures:
 * the lit parts within about ten per cent, most within five.
 */
const STRENGTH: Record<DeviceKind, readonly number[]> = {
  laptop: [1.1, 0.5, 0.5, 0.45, 0.45],
  phone: [0.55, 0.9, 0.55, 0.55, 0.9],
};
const NEAR = 0.05;
const FAR = 400;

export interface StageApi {
  /** Whether a point on the screen (CSS px) is on the device. */
  hits(x: number, y: number): boolean;
}

export interface StagePlan {
  /** The size its screen is laid out at, before the viewer. */
  design: { width: number; height: number };
}

export interface FocusStageProps {
  session: FocusSession | null;
  /** 0 on the card, 1 before the viewer. */
  progress: MotionValue<number>;
  /** The page's screen, laid onto the glass each frame. */
  screen: () => HTMLDivElement | null;
  /**
   * What stands in front of the device on its card (its children, each with its depth in the card
   * camera's space, `data-depth`): shown each frame while the device is still farther than it.
   */
  cover: () => HTMLDivElement | null;
  /** Its hit-testing, once it can (null as it goes). */
  onApi: (api: StageApi | null) => void;
  /** A video to play on the glass, and how much of it shows (0 to 1). */
  video: HTMLVideoElement | null;
  videoMix: MotionValue<number>;
  /** The models are loaded and ready to draw. */
  onReady: () => void;
  /** The flight is planned: the screen's size before the viewer. */
  onPlan: (plan: StagePlan) => void;
  /** The device is drawn where its picture was, for a session (by its id). */
  onShown: (id: number) => void;
}

/** The sky the device reflects: a sphere about it, dark below and cool grey above. */
function Sky() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { uBelow: { value: WORLD.below }, uAbove: { value: WORLD.above }, uRamp: { value: new THREE.Vector2(...WORLD.ramp) } },
        vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader:
          'uniform vec3 uBelow; uniform vec3 uAbove; uniform vec2 uRamp; varying vec3 vDir; void main() { float t = clamp((normalize(vDir).y - uRamp.x) / (uRamp.y - uRamp.x), 0.0, 1.0); gl_FragColor = vec4(mix(uBelow, uAbove, t), 1.0); }',
      }),
    []
  );
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh material={material}>
      <sphereGeometry args={[50, 32, 16]} />
    </mesh>
  );
}

/**
 * The glass as a mesh of its own (rounded, in the glass's plane, a hair in front): where a video
 * plays. Its texture spans the display (inside the laptop's bezel, which the page's screen draws over
 * it), so a recording fills what the screen shows.
 */
function glassGeometry(kind: DeviceKind, model: DeviceModel): THREE.BufferGeometry {
  const [w, h] = model.screen.size;
  const [rt, rb] = model.screen.radius;
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + rb, -h / 2);
  s.lineTo(w / 2 - rb, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + rb);
  s.lineTo(w / 2, h / 2 - rt);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - rt, h / 2);
  s.lineTo(-w / 2 + rt, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - rt);
  s.lineTo(-w / 2, -h / 2 + rb);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + rb, -h / 2);
  const g = new THREE.ShapeGeometry(s, 8);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const size = SCREEN_SIZE[kind];
  const inset = DISPLAY_INSET[kind];
  const [u0, u1] = [inset.left / size.width, 1 - inset.right / size.width];
  const [v0, v1] = [inset.bottom / size.height, 1 - inset.top / size.height];
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) / w + 0.5 - u0) / (u1 - u0), (pos.getY(i) / h + 0.5 - v0) / (v1 - v0));
  const c = model.screen.corners;
  const centre = new THREE.Vector3();
  for (const p of c) centre.add(new THREE.Vector3(p[0], p[1], p[2]));
  centre.multiplyScalar(1 / 4);
  const n = new THREE.Vector3(...model.screen.normal);
  const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(...model.screen.right), new THREE.Vector3(...model.screen.up), n);
  g.applyMatrix4(basis.setPosition(centre.addScaledVector(n, 0.0008)));
  return g;
}

interface DeviceProps extends FocusStageProps {
  camera: THREE.PerspectiveCamera;
}

function Devices({ session, progress, screen, cover, onApi, video, videoMix, onReady, onPlan, onShown, camera }: DeviceProps) {
  const laptop = useGLTF(DEVICE_MODELS.laptop.url, false, true);
  const phone = useGLTF(DEVICE_MODELS.phone.url, false, true);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const advance = useThree((s) => s.advance);
  const size = useThree((s) => s.size);

  // Each model in a group placed by the flight (its own node keeps the GLB's unpacking).
  const parts = useMemo(() => {
    const make = (kind: DeviceKind, root: THREE.Object3D) => {
      const group = new THREE.Group();
      group.matrixAutoUpdate = false;
      group.visible = false;
      group.add(root);
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m && 'envMapIntensity' in m) m.envMapIntensity = 1;
      });
      const glass = new THREE.Mesh(
        glassGeometry(kind, DEVICE_MODELS[kind]),
        new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, toneMapped: false, depthWrite: false })
      );
      glass.visible = false;
      glass.renderOrder = 2;
      group.add(glass);
      return { group, glass };
    };
    return { laptop: make('laptop', laptop.scene), phone: make('phone', phone.scene) };
  }, [laptop.scene, phone.scene]);

  // The studio: its lights where the chosen device's set had them about its camera; placed each frame
  // by how the device has moved from its card (so the studio turns with it), the sky turned likewise.
  const rig = useMemo(() => {
    const group = new THREE.Group();
    group.matrixAutoUpdate = false;
    for (let i = 0; i < LIGHTS; i++) group.add(new THREE.RectAreaLight(0xffffff, 0, 1, 1));
    return group;
  }, []);
  const set = session?.set ?? null;
  const kind = session?.kind;
  const cardModel = session?.layer.model ?? null;
  const studio = useMemo(() => {
    if (!set || !cardModel) return null;
    return {
      fromCard: new THREE.Matrix4().fromArray(cardModel as number[]).invert(),
      sky: new THREE.Matrix4().setFromMatrix3(new THREE.Matrix3().fromArray(set.studio.sky as number[])),
    };
  }, [set, cardModel]);
  useEffect(() => {
    if (!set || !kind) return;
    const aim = new THREE.Matrix4();
    const look = new THREE.Vector3();
    rig.children.forEach((child, i) => {
      const light = child as THREE.RectAreaLight;
      const spec = set.studio.lights[i];
      light.visible = !!spec;
      if (!spec) return;
      light.position.set(spec.at[0], spec.at[1], spec.at[2]);
      // Facing what it faced (a light's -z toward its target, as Object3D.lookAt turns lights).
      light.quaternion.setFromRotationMatrix(aim.lookAt(light.position, look.set(spec.look[0], spec.look[1], spec.look[2]), THREE.Object3D.DEFAULT_UP));
      light.width = light.height = spec.size;
      light.color.setRGB(spec.color[0], spec.color[1], spec.color[2], THREE.LinearSRGBColorSpace);
      light.intensity = spec.intensity * STRENGTH[kind][i];
    });
  }, [set, kind, rig]);

  useEffect(
    () => () => {
      for (const p of Object.values(parts)) {
        p.glass.geometry.dispose();
        (p.glass.material as THREE.Material).dispose();
      }
    },
    [parts]
  );

  // Ready once its programs are built and its textures are on the GPU, so the first flight does not stall.
  useLayoutEffect(() => {
    parts.laptop.group.visible = parts.phone.group.visible = true;
    gl.compile(scene, camera);
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!m) return;
      for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap]) if (t) gl.initTexture(t);
    });
    parts.laptop.group.visible = parts.phone.group.visible = false;
    onReady();
  }, [gl, scene, camera, parts, onReady]);

  // The flight, for this session and this screen size.
  const path: FocusPath | null = useMemo(() => {
    if (!session) return null;
    const model = DEVICE_MODELS[session.kind];
    const card = cardPose(session.set, session.layer, model, session.rect, session.tilt);
    return pathFor(card, focusPose(model, session.kind, card.scale, focusArea(session.kind, size.width, size.height)), model);
  }, [session, size.width, size.height]);

  const design = useMemo(() => {
    if (!path || !kind) return null;
    const model = DEVICE_MODELS[kind];
    const d = -path.to.at.z;
    const k = (path.to.focal * path.scale) / d;
    return screenDesign(kind, { width: model.screen.size[0] * k, height: model.screen.size[1] * k });
  }, [path, kind]);

  useEffect(() => {
    if (design) onPlan({ design });
  }, [design, onPlan]);

  const pose = useMemo(() => createPoseAt(), []);
  const glassAt = useMemo(() => new THREE.Vector3(), []);
  const turned = useMemo(() => ({ matrix: new THREE.Matrix4(), euler: new THREE.Euler() }), []);
  const shownFor = useRef(-1);
  const dirty = useRef(true);

  // The video on the glass, filling its display (cropped to it, as object-fit: cover).
  const texture = useMemo(() => {
    if (!video) return null;
    const t = new THREE.VideoTexture(video);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [video]);
  useEffect(() => {
    if (!texture || !video || !kind) return;
    const size = SCREEN_SIZE[kind];
    const inset = DISPLAY_INSET[kind];
    const display = (size.width - inset.left - inset.right) / (size.height - inset.top - inset.bottom);
    const fit = () => {
      if (!video.videoWidth || !video.videoHeight) return;
      const aspect = video.videoWidth / video.videoHeight;
      if (aspect > display) texture.repeat.set(display / aspect, 1);
      else texture.repeat.set(1, aspect / display);
      texture.offset.set((1 - texture.repeat.x) / 2, (1 - texture.repeat.y) / 2);
      dirty.current = true;
    };
    fit();
    video.addEventListener('loadedmetadata', fit);
    return () => video.removeEventListener('loadedmetadata', fit);
  }, [texture, video, kind]);
  useEffect(() => () => texture?.dispose(), [texture]);

  const draw = useCallback(
    (ms: number) => {
      const active = path && kind ? parts[kind] : null;
      parts.laptop.group.visible = active === parts.laptop;
      parts.phone.group.visible = active === parts.phone;
      if (!active || !path || !kind || !session) {
        advance(ms / 1000);
        return;
      }
      const model = DEVICE_MODELS[kind];
      poseAt(path, progress.get(), pose);
      projectionFor(pose.focal, pose.centre, size.width, size.height, NEAR, FAR, camera.projectionMatrix);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      active.group.matrix.copy(pose.matrix);
      active.group.matrixWorldNeedsUpdate = true;
      if (studio) {
        rig.matrix.multiplyMatrices(pose.matrix, studio.fromCard);
        rig.matrixWorldNeedsUpdate = true;
        // The sky turned as the studio is: three.js negates environmentRotation's angles for its
        // look-ups, keeping their order, so angles read in XYZ order and given in ZYX order make it
        // look up by exactly the inverse turn (the sky's own direction, from the camera's).
        turned.matrix.extractRotation(rig.matrix).multiply(studio.sky);
        turned.euler.setFromRotationMatrix(turned.matrix, 'XYZ');
        scene.environmentRotation.set(turned.euler.x, turned.euler.y, turned.euler.z, 'ZYX');
      }
      // The video, faded in over the page's screen.
      const mix = texture ? videoMix.get() : 0;
      const glass = active.glass.material as THREE.MeshBasicMaterial;
      if (glass.map !== texture) {
        glass.map = texture;
        glass.needsUpdate = true;
      }
      glass.opacity = mix;
      active.glass.visible = mix > 0.001;
      // The page's screen, on the glass.
      const el = screen();
      if (el && design) {
        el.style.width = `${design.width}px`;
        el.style.height = `${design.height}px`;
        el.style.setProperty('--s', String(design.width / SCREEN_SIZE[kind].width));
        el.style.transform = quadTransform(design.width, design.height, glassQuad(model, pose));
      }
      // What was in front of it on its card covers it until it comes nearer (its glass's centre).
      const front = cover();
      if (front) {
        const depth = -glassAt.copy(path.pivot).applyMatrix4(pose.matrix).z;
        for (const child of Array.from(front.children) as HTMLElement[]) {
          child.style.visibility = depth > Number(child.dataset.depth) ? 'visible' : 'hidden';
        }
      }
      gl.toneMapping = THREE.AgXToneMapping;
      gl.toneMappingExposure = WORLD.exposure;
      advance(ms / 1000);
      if (shownFor.current !== session.id) {
        shownFor.current = session.id;
        onShown(session.id);
      }
    },
    [path, kind, parts, session, progress, pose, size.width, size.height, camera, rig, studio, turned, scene, texture, videoMix, screen, cover, glassAt, design, gl, advance, onShown]
  );

  // Drawn at once for a new flight (or size), then as it moves; while a video plays, every frame.
  useLayoutEffect(() => {
    dirty.current = true;
  }, [draw]);
  useEffect(() => {
    if (!session) {
      draw(performance.now());
      return;
    }
    const marks = [progress.on('change', () => (dirty.current = true)), videoMix.on('change', () => (dirty.current = true))];
    const tick = ({ timestamp }: FrameData) => {
      const playing = !!video && !video.paused && !video.ended;
      if (!dirty.current && !playing) return;
      dirty.current = false;
      draw(timestamp);
    };
    frame.render(tick, true);
    return () => {
      cancelFrame(tick);
      marks.forEach((off) => off());
    };
  }, [session, draw, progress, videoMix, video]);

  // Hit-testing: a ray through the point, against the device as it now stands.
  useEffect(() => {
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    onApi({
      hits(x, y) {
        const active = kind ? parts[kind].group : null;
        if (!active?.visible) return false;
        ndc.set((x / size.width) * 2 - 1, -(y / size.height) * 2 + 1);
        camera.updateMatrixWorld();
        ray.setFromCamera(ndc, camera);
        active.updateMatrixWorld(true);
        return ray.intersectObject(active, true).length > 0;
      },
    });
    return () => onApi(null);
  }, [onApi, kind, parts, size.width, size.height, camera]);

  return (
    <>
      <Environment frames={1} resolution={64}>
        <Sky />
      </Environment>
      <primitive object={rig} />
      <primitive object={parts.laptop.group} />
      <primitive object={parts.phone.group} />
    </>
  );
}

export default function FocusStage(props: FocusStageProps) {
  const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  // The camera at the origin, looking down -z: its projection is the flight's (projectionFor), never R3F's.
  const camera = useMemo(() => {
    const c = new THREE.PerspectiveCamera(30, 1, NEAR, FAR) as THREE.PerspectiveCamera & { manual?: boolean };
    c.manual = true;
    return c;
  }, []);
  return (
    <Canvas
      frameloop="never"
      camera={camera}
      dpr={[1, coarse ? 1.5 : 2]}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      resize={{ scroll: false }}
      style={{ pointerEvents: 'none' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.AgXToneMapping;
        gl.toneMappingExposure = WORLD.exposure;
        gl.setClearColor(0x000000, 0);
      }}
    >
      <Suspense fallback={null}>
        <Devices {...props} camera={camera} />
      </Suspense>
    </Canvas>
  );
}
