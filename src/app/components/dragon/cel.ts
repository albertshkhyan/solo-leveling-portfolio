import * as THREE from 'three';
import { fitPosterFrameTo, type PosterFrame, type Stage } from './layout';

/**
 * What the character and Igris share: the cel shading in their own colours, the ink line, and the
 * poster's frame (the plane the character stands in, fitted to where his image sits in the page).
 */

/** The look of a cel-shaded figure (see HERO.character for what each value does). */
export interface CelLook {
  light: readonly [number, number, number];
  shadeAt: number;
  shade: string;
  sheen: string;
  sheenAmount: number;
  rim: number;
  rimFlash: number;
}

/**
 * Cel shading in a figure's own colours (`base`: its texture times the inked creases): one hard
 * step from light to a tinted shadow, a cool sheen where dark cloth faces the light, and an edge
 * light from the storm behind (lightning, `uFlash`, makes it flare). The light is fixed to the
 * camera, not the world, so the figure stays readable against the dark sky.
 */
export const CEL_GLSL = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uLight;
uniform float uShadeAt;
uniform vec3 uShade;
uniform vec3 uSheen;
uniform vec3 uRimColor;
uniform float uRim;
uniform float uRimFlash;
uniform float uFlash;
vec3 celShade(vec3 base, vec3 n, vec3 v) {
  float ndl = dot(n, uLight);
  float lit = smoothstep(uShadeAt - 0.02, uShadeAt + 0.02, ndl);
  vec3 col = base * mix(uShade, vec3(1.0), lit);

  // Dark cloth and hair would be flat black: give what faces the light a band of cool sheen.
  float dark = 1.0 - smoothstep(0.03, 0.30, dot(base, vec3(0.299, 0.587, 0.114)));
  float band = smoothstep(0.66, 0.70, ndl) * 0.45 + smoothstep(0.86, 0.89, dot(n, normalize(uLight + v))) * 0.55;
  col += uSheen * band * dark;

  // Edge light from behind.
  float fres = 1.0 - max(dot(n, v), 0.0);
  float rim = smoothstep(0.70, 0.78, fres);
  col += uRimColor * rim * (uRim + uFlash * uRimFlash);
  return col * (1.0 + uFlash * 0.3);
}`;

export function celUniforms(look: CelLook, rimColor: THREE.Color) {
  return {
    uMap: { value: null as THREE.Texture | null },
    uLight: { value: new THREE.Vector3(...look.light).normalize() },
    uShadeAt: { value: look.shadeAt },
    uShade: { value: new THREE.Color(look.shade) },
    uSheen: { value: new THREE.Color(look.sheen).multiplyScalar(look.sheenAmount) },
    uRimColor: { value: rimColor.clone() },
    uRim: { value: look.rim },
    uRimFlash: { value: look.rimFlash },
    uFlash: { value: 0 },
  };
}

/** The ink line's colour (its vertex shader pushes the body out along its normals, back faces only). */
export const OUTLINE_FRAG = /* glsl */ `
uniform vec3 uColor;
void main() {
  gl_FragColor = vec4(uColor, 1.0);
  #include <colorspace_fragment>
}`;

/** A loaded figure's body: its skinned mesh if it has one, else its first mesh. */
export function findBody(scene: THREE.Object3D): THREE.Mesh | null {
  let skinned: THREE.SkinnedMesh | null = null;
  let plain: THREE.Mesh | null = null;
  scene.traverse((o) => {
    if (!skinned && (o as THREE.SkinnedMesh).isSkinnedMesh) skinned = o as THREE.SkinnedMesh;
    else if (!plain && (o as THREE.Mesh).isMesh) plain = o as THREE.Mesh;
  });
  return skinned ?? plain;
}

/**
 * From a figure's mesh space (quantised, in the compressed file, so not metres) to metres from
 * between its feet and back, and its height and how far it reaches to its right (the screen's left)
 * in those metres.
 */
export interface FigureSpace {
  toRoot: THREE.Matrix4;
  toMesh: THREE.Matrix3;
  height: number;
  left: number;
}

const _bounds = new THREE.Box3();

export function figureSpace(scene: THREE.Object3D, body: THREE.Mesh | null): FigureSpace {
  const toRoot = new THREE.Matrix4();
  const toMesh = new THREE.Matrix3();
  let height = 2;
  let left = -0.6;
  if (body) {
    scene.updateMatrixWorld(true);
    toRoot.copy(scene.matrixWorld).invert().multiply(body.matrixWorld);
    toMesh.setFromMatrix4(toRoot).invert();
    body.geometry.computeBoundingBox();
    _bounds.copy(body.geometry.boundingBox!).applyMatrix4(toRoot);
    height = _bounds.max.y;
    left = _bounds.min.x;
  }
  return { toRoot, toMesh, height, left };
}

export { createPosterFrame, type PosterFrame } from './layout';

/**
 * Fits the poster's window (HERO.character.frame, in the character's own plane) onto the DOM image's
 * box, using the unshaken camera: same centre, same height, facing the camera from where it stands.
 */
export function fitPosterFrame(stage: Stage, camera: THREE.PerspectiveCamera, out: PosterFrame): PosterFrame {
  return fitPosterFrameTo(stage.character, camera, out);
}
