/** Shared GLSL snippets. */

/** 2D value noise + 4-octave fbm. */
export const NOISE_GLSL = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return v;
}
`;

export const UV_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/**
 * The wind: each vertex sways by COLOR_0's alpha (baked by the Blender scripts: the hem of the
 * character's coat and his hair; Igris's plume and cape). Sideways in the breeze; a gust, from the
 * dragon behind or the power gathered, lifts it toward the viewer and flutters it. In metres, from
 * between the figure's feet (uToRoot, and uToMesh back).
 */
export const WIND_GLSL = /* glsl */ `
uniform mat4 uToRoot;
uniform mat3 uToMesh;
uniform float uTime;
uniform float uBreeze;
uniform float uGust;
vec3 windDisplace(vec3 p, float w) {
  if (w < 0.002) return p;
  vec3 r = (uToRoot * vec4(p, 1.0)).xyz;
  float phase = r.y * 2.4 + r.x * 1.6;
  float sway = sin(uTime * 1.9 + phase) * 0.6 + sin(uTime * 3.1 + phase * 1.7 + 1.0) * 0.4;
  float flutter = sin(uTime * 6.3 + phase * 3.0) * 0.5 + 0.5;
  vec3 d = vec3(sway * (uBreeze + uGust * 0.4), 0.0, uBreeze * 0.3 * (flutter - 0.5) + uGust * (0.6 + 0.4 * flutter));
  return p + uToMesh * (d * w * w);
}`;

/**
 * The sweep of shadow that changes a figure from one pose to the next. Over its band the body it leaves
 * (uKeep > 0) dissolves away, bottom to top, as the next dissolves in beneath it, a little ahead
 * (uMargin) so no pixel is left with neither: each pixel takes one body or the other by a dither
 * that is the same for both. A band of shadow lies around the sweep, with a line of light at its
 * middle. Far below him, it does nothing. A body already left (uKeep 0) is not drawn at all.
 */
export const SWEEP_GLSL = /* glsl */ `
${NOISE_GLSL}
uniform float uSweep;
uniform float uKeep;
uniform float uBand;
uniform float uMargin;
uniform float uRagged;
uniform vec3 uEdge;
varying vec3 vRoot;
float dither(vec2 p) { return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y)); }
float sweepHeight() {
  return vRoot.y - uSweep - (vnoise(vec2(vRoot.x, vRoot.z) * 9.0 + vRoot.y * 2.0) - 0.5) * uRagged;
}
bool sweepKeeps(float y) {
  if (uKeep == 0.0) return false;
  float hb = uBand * 0.5;
  float d = dither(gl_FragCoord.xy);
  return uKeep > 0.0 ? smoothstep(-hb, hb, y) > d : smoothstep(-hb, hb, y - uMargin) <= d;
}
vec3 sweepShade(vec3 col, float y) {
  col *= 1.0 - 0.9 * (1.0 - smoothstep(0.0, uBand * 0.5, abs(y)));
  return col + uEdge * (1.0 - smoothstep(0.0, 0.05, abs(y)));
}`;
