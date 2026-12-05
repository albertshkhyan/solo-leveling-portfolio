import { useGLTF } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import type { SoldierModelName } from '@/types';
import { CEL_GLSL, OUTLINE_FRAG, celUniforms, findBody } from '../dragon/cel';
import { SOLDIER_MODELS, linear, type CardLook } from './soldierLooks';

/**
 * A soldier's own model on his card, live, in place of his picture once he has risen. The model and
 * its look are the picture's (scripts/blender/shadow.py): the texture times the inked creases (COLOR_0),
 * one hard step to a tinted shadow under a light fixed in front of him, his texture's light parts
 * glowing, his sharp edges lit (COLOR_0's alpha), a rim of light along his outline and the ink line.
 * While his card is on screen he turns slowly from side to side, so he reads as a figure in the
 * round rather than a picture; he turns toward the pointer over his card instead, and a little
 * with the page as it scrolls.
 *
 * Drawn only when asked (frameloop "demand"): a frame when he loads or his card changes size, and
 * frames while he turns (at most 30 a second on a touch screen). Off screen, his card costs nothing.
 */

const CARD = {
  /** The picture's lens (shadow.py CARD_FOV), and how far back: his height fills it, and a tenth more. */
  fov: 14,
  distance: 1.1,
  /** Room around his outline, as the picture leaves: a share of his height at the sides, and above him. */
  side: 0.015,
  above: 0.02,
  /** The picture's light (wanderer.py LIGHT_DIR: in front, above, to his right), fixed to the camera. */
  light: [-0.35, 0.5, 0.8] as [number, number, number],
  /** Where the lit side steps into shadow (the picture's ramp at 0.22 of the sun's light, the world's added). */
  shadeAt: 0.2,
  /**
   * The picture's bloom spreads and brightens what glows; live there is none, so what glows (the
   * texture's light parts, the lit edges, the rim) is brighter by this much, and a halo is drawn
   * around him (CSS, in his rim's colour: tight, then wide).
   */
  glow: 1.4,
  halo: [
    [3, '88'],
    [10, '40'],
  ] as const,
  /** The ink line, in metres as the picture's (wanderer.py), and never thinner than this many pixels. */
  ink: 0.0025,
  inkMinPx: 0.8,
  inkColor: '#04050b',
  /** How far he turns (radians): toward the pointer across his card, and with the page as it scrolls. */
  pointerYaw: 0.45,
  scrollYaw: 0.22,
  /** By himself, while on screen: this far to each side (radians), once every this many seconds. */
  sway: 0.32,
  swayPeriod: 10,
  /** Frames a second while he sways on a touch screen (a desktop draws every display frame). */
  touchFps: 30,
  /** How quickly he turns to where he is drawn (per second), and when he is close enough to stop. */
  turnRate: 6,
  settled: 0.0005,
} as const;

const VERT = /* glsl */ `
varying vec3 vColor;
varying float vEdge;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vColor = color.rgb;
  #ifdef USE_COLOR_ALPHA
  vEdge = color.a;
  #else
  vEdge = 0.0;
  #endif
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

/** The cel step (CEL_GLSL, its own rim off), then the picture's glow, lit edges and rim. */
const FRAG = /* glsl */ `
${CEL_GLSL}
uniform float uBody;
uniform float uGlow;
uniform vec3 uLift;
uniform vec3 uBright;
uniform vec3 uEdge;
uniform vec3 uCardRim;
uniform vec2 uCardRimAt;
varying vec3 vColor;
varying float vEdge;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec3 tex = texture2D(uMap, vUv).rgb;
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vView);
  vec3 col = celShade(tex * vColor * uBody, n, v);
  float lum = dot(tex, vec3(0.2126, 0.7152, 0.0722));
  vec3 glow = tex * smoothstep(uLift.x, uLift.y, lum) * uLift.z;
  glow += tex * smoothstep(uBright.x, uBright.y, lum) * uBright.z;
  glow += uEdge * vEdge;
  float facing = 1.0 - abs(dot(n, v));
  glow += uCardRim * smoothstep(uCardRimAt.x, uCardRimAt.y, facing);
  col += glow * uGlow;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** The ink line: the body again, pushed out along its normals, back faces only. */
const INK_VERT = /* glsl */ `
uniform float uThickness;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  mv.xyz += normalize(normalMatrix * normal) * uThickness;
  gl_Position = projectionMatrix * mv;
}`;

function bodyMaterial(look: CardLook) {
  const uniforms = celUniforms(
    { light: CARD.light, shadeAt: CARD.shadeAt, shade: '#ffffff', sheen: '#000000', sheenAmount: 0, rim: 0, rimFlash: 0 },
    new THREE.Color(0, 0, 0)
  );
  // celShade gives base × mix(uShade, 1, lit): with base already × body, the shadow side is base × shade.
  uniforms.uShade.value = linear(look.shade).multiplyScalar(1 / look.body);
  const band = (term: CardLook['lift']) => (term ? new THREE.Vector3(term[0][0], term[0][1], term[1]) : new THREE.Vector3(0, 1, 0));
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    vertexColors: true,
    uniforms: {
      ...uniforms,
      uBody: { value: look.body },
      uGlow: { value: CARD.glow },
      uLift: { value: band(look.lift) },
      uBright: { value: band(look.bright) },
      uEdge: { value: linear(look.edge).multiplyScalar(look.edgeStrength) },
      uCardRim: { value: linear(look.rim).multiplyScalar(look.rimStrength) },
      uCardRimAt: { value: new THREE.Vector2(...look.rimAt) },
    },
  });
}

function inkMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: INK_VERT,
    fragmentShader: OUTLINE_FRAG,
    uniforms: { uThickness: { value: CARD.ink }, uColor: { value: new THREE.Color(CARD.inkColor) } },
    side: THREE.BackSide,
  });
}

/**
 * His outline as the picture's camera sees it (straight on, from mid-height, CARD.distance back):
 * the eye, and the window around him in tangent units (x, y left to right, bottom to top). The
 * picture is cut to this window with his soles on its bottom edge.
 */
interface Outline {
  eye: THREE.Vector3;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

const _p = new THREE.Vector3();

function outlineOf(body: THREE.Mesh): Outline {
  body.updateWorldMatrix(true, false);
  const position = body.geometry.getAttribute('position');
  const box = new THREE.Box3();
  for (let i = 0; i < position.count; i++) box.expandByPoint(_p.fromBufferAttribute(position, i).applyMatrix4(body.matrixWorld));
  const center = box.getCenter(new THREE.Vector3());
  const height = box.max.y - box.min.y;
  const eye = center.clone().setZ(center.z + (height / 2 / Math.tan(THREE.MathUtils.degToRad(CARD.fov / 2))) * CARD.distance);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < position.count; i++) {
    _p.fromBufferAttribute(position, i).applyMatrix4(body.matrixWorld).sub(eye);
    const depth = -_p.z;
    const sx = _p.x / depth;
    const sy = _p.y / depth;
    x0 = Math.min(x0, sx);
    x1 = Math.max(x1, sx);
    y0 = Math.min(y0, sy);
    y1 = Math.max(y1, sy);
  }
  const h = y1 - y0;
  return { eye, x0: x0 - CARD.side * h, x1: x1 + CARD.side * h, y0, y1: y1 + CARD.above * h };
}

interface Turn {
  /** Where the pointer over his card turns him (radians), while it is there. */
  pointer: number | null;
  /** Where his card's place on screen turns him. */
  scroll: number;
  /** He is on screen and may move: he sways by himself, frames this many ms apart (0: every frame). */
  sway: boolean;
  frameMs: number;
}

/** His model, dressed in the card's look, framed as the picture is, turning toward `turn.target`. */
function Figure({ name, turn, onReady }: { name: SoldierModelName; turn: RefObject<Turn>; onReady: () => void }) {
  const { url, look } = SOLDIER_MODELS[name];
  const { scene } = useGLTF(url, false, true);
  const camera = useThree((s) => s.camera as THREE.PerspectiveCamera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const turntable = useRef<THREE.Group>(null);
  const yaw = useRef(0);

  const materials = useMemo(() => ({ body: bodyMaterial(look), ink: inkMaterial() }), [look]);
  useEffect(() => () => {
    materials.body.dispose();
    materials.ink.dispose();
  }, [materials]);

  // Dress his body in the card's look and give it the ink line, on a copy (the loaded scene is cached).
  const { figure, outline } = useMemo(() => {
    const figure = scene.clone(true);
    const body = findBody(figure);
    if (!body) return { figure, outline: null };
    materials.body.uniforms.uMap.value = (body.material as THREE.MeshStandardMaterial).map ?? null;
    body.material = materials.body;
    const ink = new THREE.Mesh(body.geometry, materials.ink);
    ink.position.copy(body.position);
    ink.quaternion.copy(body.quaternion);
    ink.scale.copy(body.scale);
    body.parent?.add(ink);
    return { figure, outline: outlineOf(body) };
  }, [scene, materials]);

  // Frame him as the picture is, in a box of this size: his whole height, soles on its bottom edge,
  // centred on his outline; narrower than him, his width fills it instead.
  useLayoutEffect(() => {
    if (!outline || size.width === 0 || size.height === 0) return;
    const aspect = size.width / size.height;
    const { x0, x1, y0, y1 } = outline;
    const height = Math.max(y1 - y0, (x1 - x0) / aspect);
    const width = height * aspect;
    const cx = (x0 + x1) / 2;
    const near = 0.1;
    camera.position.copy(outline.eye);
    camera.rotation.set(0, 0, 0);
    camera.near = near;
    camera.far = outline.eye.z + 50;
    camera.updateMatrixWorld();
    camera.projectionMatrix.makePerspective((cx - width / 2) * near, (cx + width / 2) * near, (y0 + height) * near, y0 * near, near, camera.far);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    // The ink line in metres, but at least CARD.inkMinPx wide in the canvas's pixels.
    const metresPerPx = (height * outline.eye.z) / (size.height * Math.min(window.devicePixelRatio, 2));
    materials.ink.uniforms.uThickness.value = Math.max(CARD.ink, CARD.inkMinPx * metresPerPx);
    invalidate();
  }, [outline, size.width, size.height, camera, materials, invalidate]);

  // He is in: show him once this first frame is drawn.
  useEffect(() => {
    if (!outline) return;
    const id = requestAnimationFrame(() => requestAnimationFrame(onReady));
    return () => cancelAnimationFrame(id);
  }, [outline, onReady]);

  // The next frame while he sways, when frames are spaced out (touch screens).
  const next = useRef(0);
  useEffect(() => () => clearTimeout(next.current), []);

  useFrame((state, dt) => {
    const t = turntable.current;
    const own = turn.current;
    if (!t || !own) return;
    const sway = own.sway ? Math.sin((state.clock.elapsedTime * Math.PI * 2) / CARD.swayPeriod) * CARD.sway : 0;
    const target = own.pointer ?? own.scroll + sway;
    yaw.current += (target - yaw.current) * (1 - Math.exp(-Math.min(dt, 0.1) * CARD.turnRate));
    const moving = Math.abs(target - yaw.current) >= CARD.settled;
    if (!moving) yaw.current = target;
    t.rotation.y = yaw.current;
    if (own.sway && own.frameMs > 0) {
      if (!next.current) next.current = window.setTimeout(() => ((next.current = 0), invalidate()), own.frameMs);
    } else if (own.sway || moving) invalidate();
  });

  return (
    <group ref={turntable}>
      <primitive object={figure} />
    </group>
  );
}

/** The halo around him (CSS drop shadows in his rim's colour), under the picture's own shadow. */
function halo(look: CardLook) {
  const colour = `#${linear(look.rim).getHexString()}`;
  return [...CARD.halo.map(([px, alpha]) => `drop-shadow(0 0 ${px}px ${colour}${alpha})`), 'drop-shadow(0 10px 30px rgba(0, 0, 0, 0.8))'].join(' ');
}

interface SoldierModelProps {
  name: SoldierModelName;
  /** His card: he turns toward the pointer over it, and with it as the page scrolls. */
  card: RefObject<HTMLElement>;
  /** No turning: he stands as the picture does. */
  still: boolean;
  /** Called once he is drawn. */
  onReady: () => void;
}

export default function SoldierModel({ name, card, still, onReady }: SoldierModelProps) {
  const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  const turn = useRef<Turn>({ pointer: null, scroll: 0, sway: false, frameMs: coarse ? 1000 / CARD.touchFps : 0 });
  const invalidateRef = useRef<() => void>(() => {});

  useEffect(() => {
    const el = card.current;
    if (!el || still) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      const off = (r.top + r.height / 2 - window.innerHeight / 2) / (window.innerHeight / 2);
      turn.current.scroll = THREE.MathUtils.clamp(off, -1, 1) * CARD.scrollYaw;
      invalidateRef.current();
    };
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const onMove = (e: PointerEvent) => {
      if (!fine || e.pointerType !== 'mouse') return;
      const r = el.getBoundingClientRect();
      turn.current.pointer = THREE.MathUtils.clamp(((e.clientX - r.left) / r.width - 0.5) * 2, -1, 1) * CARD.pointerYaw;
      update();
    };
    const onLeave = () => {
      turn.current.pointer = null;
      update();
    };
    // Only while his card is on screen: there he sways, and follows the scroll.
    const seen = new IntersectionObserver(([entry]) => {
      turn.current.sway = entry.isIntersecting;
      if (entry.isIntersecting) {
        window.addEventListener('scroll', onScroll, { passive: true });
        update();
      } else window.removeEventListener('scroll', onScroll);
    });
    seen.observe(el);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    return () => {
      seen.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, [card, still]);

  const look = SOLDIER_MODELS[name].look;
  return (
    <Canvas
      frameloop="demand"
      flat
      dpr={[1, coarse ? 1.5 : 2]}
      camera={{ manual: true, fov: CARD.fov }}
      gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
      resize={{ scroll: false }}
      onCreated={({ invalidate }) => {
        invalidateRef.current = invalidate;
      }}
      style={{
        pointerEvents: 'none',
        filter: halo(look),
      }}
    >
      <Suspense fallback={null}>
        <Figure name={name} turn={turn} onReady={onReady} />
      </Suspense>
    </Canvas>
  );
}
