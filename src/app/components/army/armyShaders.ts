import { NOISE_GLSL } from '../dragon/glsl';
import { CEL_GLSL } from '../dragon/cel';

/**
 * The shaders of the army (ShadowArmy.tsx): the summoning circles on the ground, the symbols over
 * them, the light columns, the particles, the shockwave, and the summons' bodies as they rise.
 *
 * The circles lie in each summon's own ground plane, which faces the camera as the character's does
 * (it leans toward the camera like the pool Igris rises from), so they read as rings rather than as
 * slivers under this low camera. Leaning, their near half dips under the floor: wherever a point of
 * them is under it, FLOOR_CLAMP draws it at the floor's depth instead (just in front of it), so the
 * floor never hides them and whatever stands on the floor in front of them still does.
 */

/** A circle's plane reaches this far (its rim is at 1): the glow on the wet ground around it. */
export const HALO = 1.6;

/** Where `world` is under the floor (y < uFloorY), the floor's depth there, as clip z for `clip`. */
export const FLOOR_CLAMP_GLSL = /* glsl */ `
uniform float uFloorY;
uniform float uDepthBias;
vec4 floorClamp(vec3 world, vec4 clip) {
  vec3 dir = world - cameraPosition;
  if (dir.y < -1e-5) {
    float t = (uFloorY - cameraPosition.y) / dir.y;
    if (t < 1.0) {
      vec4 f = projectionMatrix * viewMatrix * vec4(cameraPosition + dir * t, 1.0);
      clip.z = (f.z / f.w - uDepthBias) * clip.w;
    }
  }
  return clip;
}`;

/**
 * Per instance: aState (reveal, glow, flare, settle: armyTimeline's CircleState), aTint (its colour,
 * and its symbol's cell in the atlas), aMisc (a seed, the pointer's focus on it, kind: 0 a summon's,
 * 1 the character's own).
 */
export const SIGIL_VERT = /* glsl */ `
${FLOOR_CLAMP_GLSL}
attribute vec4 aState;
attribute vec4 aTint;
attribute vec4 aMisc;
varying vec2 vP;
varying vec4 vState;
varying vec4 vTint;
varying vec4 vMisc;
void main() {
  vState = aState;
  vTint = aTint;
  vMisc = aMisc;
  vP = position.xz;
  float grow = mix(0.6, 1.0, smoothstep(0.0, 1.0, aState.x)) * (1.0 + 0.05 * aState.z);
  vec4 world = modelMatrix * instanceMatrix * vec4(position * grow, 1.0);
  gl_Position = floorClamp(world.xyz, projectionMatrix * viewMatrix * world);
}`;

/**
 * The circle: concentric rings, a ring of runes and a seven-pointed star turning against each other,
 * ticks on the inner ring, the skill's symbol inside it; a dark pool under it all (its alpha darkens
 * the ground) and the glow it casts on the wet ground around it. Light is added (its colour), the
 * pool darkens (its alpha): blending One, OneMinusSrcAlpha. Once its summon has risen it burns down
 * (settle) to a smaller pool of shadow with a faint rim, which brightens under the pointer.
 */
export const SIGIL_FRAG = /* glsl */ `
#define TAU 6.2831853
uniform sampler2D uSymbols;
uniform float uTime;
varying vec2 vP;
varying vec4 vState;
varying vec4 vTint;
varying vec4 vMisc;
float hash11(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
float band(float x, float at, float w, float aa) { return 1.0 - smoothstep(w, w + aa, abs(x - at)); }
float segment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
void main() {
  float reveal = vState.x;
  float glow = vState.y;
  float flare = vState.z;
  float settle = vState.w;
  float seed = vMisc.x;
  float focus = vMisc.y;
  vec2 p = vP;
  float r = length(p);
  if (reveal <= 0.002 || r > ${HALO.toFixed(2)}) discard;
  float aa = max(fwidth(r) * 1.3, 0.002);
  float ang = atan(p.y, p.x);
  float spin = uTime * 0.11 * (hash11(seed) < 0.5 ? 1.0 : -1.0) + seed * 6.0;

  float rings = band(r, 0.965, 0.011, aa) + 0.5 * band(r, 0.905, 0.0035, aa) + 0.8 * band(r, 0.745, 0.006, aa) + 0.75 * band(r, 0.43, 0.006, aa);

  // Runes in the band between the outer rings, turning.
  float cells = 30.0;
  float u = fract((ang + spin) / TAU) * cells;
  float cell = floor(u);
  vec2 q = vec2(fract(u), (r - 0.775) / 0.105);
  float rune = 0.0;
  if (q.y > 0.0 && q.y < 1.0) {
    float w = 0.07 + aa / 0.105;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float h1 = hash11(cell * 3.17 + fi * 11.3 + seed * 7.1);
      float h2 = hash11(cell * 5.41 + fi * 2.9 + seed * 3.3);
      float h3 = hash11(cell * 1.93 + fi * 6.7 + seed * 9.7);
      if (h3 > 0.85) continue;
      vec2 a = vec2(0.2 + 0.6 * h1, 0.15 + 0.7 * h2);
      vec2 b = h3 < 0.42 ? vec2(a.x, 1.0 - a.y) : vec2(1.0 - a.x, a.y);
      rune = max(rune, 1.0 - smoothstep(w * 0.5, w, segment(q, a, b)));
    }
  }

  // A seven-pointed star {7/3} between the middle rings, turning the other way.
  float star = 0.0;
  if (r > 0.43 && r < 0.76) {
    float rot = -spin * 0.6;
    for (int i = 0; i < 7; i++) {
      float a0 = rot + float(i) * TAU / 7.0;
      float a1 = rot + float(i + 3) * TAU / 7.0;
      star = max(star, 1.0 - smoothstep(0.004, 0.004 + aa, segment(p, 0.745 * vec2(cos(a0), sin(a0)), 0.745 * vec2(cos(a1), sin(a1)))));
    }
  }

  // Ticks around the inner ring.
  float tu = fract((ang - spin * 1.7) / TAU * 48.0);
  float ticks = (1.0 - smoothstep(0.12, 0.3, abs(tu - 0.5))) * band(r, 0.475, 0.018, aa);

  // The skill's symbol in the middle: top of the icon away from the camera, so it reads upright.
  float symbol = 0.0;
  if (r < 0.42 && vTint.w >= 0.0) {
    vec2 c = p / 0.33 * 0.5 + 0.5;
    if (c.x > 0.0 && c.x < 1.0 && c.y > 0.0 && c.y < 1.0) {
      float idx = vTint.w;
      vec2 uv = vec2((mod(idx, 4.0) + c.x) / 4.0, 1.0 - (floor(idx / 4.0) + c.y) / 2.0);
      symbol = texture2D(uSymbols, uv).a;
    }
  }

  float shimmer = 0.92 + 0.08 * sin(uTime * 3.1 + seed * 17.0);
  float light = reveal * (glow * shimmer + flare * 1.5);
  float pattern = (rings + rune * 0.85 + star * 0.7 + ticks * 0.55) * (1.0 - settle);
  vec3 tint = vTint.rgb;
  vec3 col = tint * pattern * light * 1.5;
  col += mix(tint, vec3(1.0), 0.55) * symbol * light * (1.0 - settle) * 1.25;
  // A wash of light inside it, and its glow on the wet ground around it.
  col += tint * (1.0 - smoothstep(0.0, 0.95, r)) * light * 0.1 * (1.0 - settle);
  float halo = (1.0 - smoothstep(0.75, ${HALO.toFixed(2)}, r)) * smoothstep(0.55, 0.95, r);
  col += tint * halo * light * (0.16 + 0.35 * flare) * (1.0 - 0.7 * settle);
  // Burnt down: a pool of shadow with a faint rim, brighter under the pointer.
  float poolEdge = mix(1.0, 0.68, settle);
  col += tint * band(r, poolEdge * 0.9, 0.025, aa) * settle * reveal * (0.22 + 0.9 * focus);
  col += tint * (1.0 - smoothstep(0.0, 0.7, r)) * settle * reveal * focus * 0.25;
  float pool = (1.0 - smoothstep(poolEdge * 0.45, poolEdge, r)) * reveal * mix(0.5, 0.78, settle);
  gl_FragColor = vec4(col, pool);
}`;

/**
 * The skill's symbol, standing over its circle while it is called (a hologram facing the camera), with
 * a thread of light down to the circle. Per instance: aState (strength, height of the symbol in the
 * quad 0..1, its cell in the atlas, unused) and aTint (its colour).
 */
export const SYMBOL_VERT = /* glsl */ `
attribute vec4 aState;
attribute vec4 aTint;
varying vec2 vUv;
varying vec4 vState;
varying vec4 vTint;
void main() {
  vUv = uv;
  vState = aState;
  vTint = aTint;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}`;

export const SYMBOL_FRAG = /* glsl */ `
uniform sampler2D uSymbols;
uniform float uTime;
varying vec2 vUv;
varying vec4 vState;
varying vec4 vTint;
void main() {
  float strength = vState.x;
  if (strength <= 0.002) discard;
  // The icon in the quad's top part (a square), the thread below it.
  float iconBottom = 1.0 - vState.y;
  vec3 tint = vTint.rgb;
  float alpha = 0.0;
  vec3 col = vec3(0.0);
  if (vUv.y > iconBottom) {
    vec2 c = vec2(vUv.x, (vUv.y - iconBottom) / vState.y);
    float idx = vState.z;
    vec2 uv = vec2((mod(idx, 4.0) + c.x) / 4.0, 1.0 - (floor(idx / 4.0) + 1.0 - c.y) / 2.0);
    float s = texture2D(uSymbols, uv).a;
    float scan = 0.85 + 0.15 * sin(vUv.y * 160.0 - uTime * 6.0);
    col = mix(tint, vec3(1.0), 0.45) * s * scan * 1.6;
    // A soft disc of light behind it.
    float d = length(c - 0.5);
    col += tint * (1.0 - smoothstep(0.1, 0.5, d)) * 0.18;
  } else {
    float x = abs(vUv.x - 0.5);
    float thread = (1.0 - smoothstep(0.0, 0.035, x)) * smoothstep(0.0, iconBottom, vUv.y);
    col = tint * thread * 0.7;
  }
  gl_FragColor = vec4(col * strength, 1.0);
}`;

/**
 * A column of light standing up from a circle (a quad facing the camera, its bottom at the circle):
 * bright in its middle, soft at its sides, fading up. aState: strength, how far up it has reached (0..1).
 */
export const COLUMN_FRAG = /* glsl */ `
${NOISE_GLSL}
uniform float uTime;
varying vec2 vUv;
varying vec4 vState;
varying vec4 vTint;
void main() {
  float strength = vState.x;
  if (strength <= 0.002) discard;
  float reach = vState.y;
  float x = abs(vUv.x - 0.5) * 2.0;
  float core = exp(-x * x * 40.0);
  float body = exp(-x * x * 5.0);
  float up = vUv.y / max(reach, 0.001);
  if (up > 1.0) discard;
  float fade = (1.0 - smoothstep(0.55, 1.0, up)) * smoothstep(0.0, 0.04, vUv.y);
  float flicker = 0.75 + 0.25 * vnoise(vec2(vUv.x * 6.0, vUv.y * 3.0 - uTime * 4.0));
  vec3 tint = vTint.rgb;
  vec3 col = (mix(tint, vec3(1.0), 0.7) * core * 2.4 + tint * body * 0.7 * flicker) * fade;
  gl_FragColor = vec4(col * strength, 1.0);
}`;

/**
 * The particles: one point each, its whole life computed here from its seed and the circle it
 * belongs to. Per circle (uniform arrays, index aKind.x): its frame (metres from between the
 * summon's feet to the world), its state (CircleState), its rising (progress, seconds since it
 * started, style, height in metres) and its colour with the world's units per metre.
 *
 * Kinds (aKind.y), light (added): 0 motes rising from the circle, 1 sparks thrown up at ARISE, 2 sparks
 * drawn in to rebuild a summon (style particles), 3 embers in a column of light (style column), 9 motes
 * rising around the character while Summon is charged. Dark (laid over): 4 mist low on the circle, 5
 * smoke thrown up at ARISE, 6 smoke a summon thickens out of (style smoke), 7 dark energy pouring down
 * a summon (style dark energy), 8 smoke rising out of the pool (style pool), 10 shadow flowing up around
 * the character while Summon is charged.
 */
export const PARTICLE_VERT = /* glsl */ `
#define TAU 6.2831853
#define CIRCLES 8
uniform float uTime;
uniform float uArmyT;
uniform float uAriseAt;
uniform float uProj;
uniform float uCharge;
uniform mat4 uFrames[CIRCLES];
uniform vec4 uState[CIRCLES];
uniform vec4 uRise[CIRCLES];
uniform vec4 uTint[CIRCLES];
attribute vec4 aSeed;
attribute vec2 aKind;
varying vec4 vColor;
varying float vSoft;
float ease(float x) { return x * x * (3.0 - 2.0 * x); }
void main() {
  int ci = int(aKind.x + 0.5);
  float kind = aKind.y;
  mat4 frame = uFrames[ci];
  vec4 st = uState[ci];
  vec4 rise = uRise[ci];
  vec3 tint = uTint[ci].rgb;
  float perMetre = uTint[ci].w;
  float reveal = st.x;
  float glow = st.y;
  float flare = st.z;
  float settle = st.w;
  float H = max(rise.w, 0.5);
  float since = rise.y;
  vec4 s = aSeed;
  vec3 p = vec3(0.0);
  float alpha = 0.0;
  float size = 0.03;
  vec3 col = tint;
  vSoft = 0.0;

  if (kind < 0.5) {
    // Motes rising off the circle, round and round, while it is lit.
    float period = 2.4 + s.w * 1.2;
    float age = mod(uTime + s.x * period, period);
    float k = age / period;
    float ang = s.z * TAU;
    float rad = sqrt(s.y) * 0.85;
    p = vec3(cos(ang) * rad, 0.03 + age * (0.3 + 0.45 * s.w) * (1.0 + flare), sin(ang) * rad * 0.9);
    p.x += sin(age * 2.0 + s.x * 9.0) * 0.05;
    alpha = sin(3.14159 * k) * reveal * (0.25 + 0.75 * glow + 1.5 * flare) * (1.0 - settle * 0.85);
    size = 0.022 + 0.02 * s.y;
    col = mix(tint, vec3(1.0), 0.35) * 1.8;
  } else if (kind < 1.5) {
    // Sparks thrown up from every circle at the word.
    float age = uArmyT - uAriseAt - s.x * 0.12;
    float life = 0.9 + s.y * 0.7;
    if (age > 0.0 && age < life) {
      float k = age / life;
      float ang = s.z * TAU;
      float rad = sqrt(s.w) * 0.8;
      float v = 1.6 + 2.2 * s.y;
      p = vec3(cos(ang) * rad * (1.0 + age), v * (1.0 - exp(-2.2 * age)) / 2.2, sin(ang) * rad * 0.9);
      alpha = (1.0 - k) * (1.0 - k) * 1.6;
      size = 0.03 + 0.025 * s.w;
      col = mix(tint, vec3(1.0), 0.5) * 2.2;
    }
  } else if (kind < 2.5) {
    // Sparks drawn in from around the circle to points of the body they rebuild.
    float age = since + 0.25 - s.x * 0.45;
    float life = 1.1;
    if (rise.z > 2.5 && rise.z < 3.5 && age > 0.0 && age < life) {
      float k = age / life;
      float a0 = s.z * TAU;
      vec3 from = vec3(cos(a0) * (1.4 + 1.1 * s.y), 0.2 + 2.2 * s.w, sin(a0) * (1.2 + 0.9 * s.y));
      float a1 = a0 + 1.3;
      vec3 to = vec3(cos(a1) * 0.22 * s.y, H * (0.05 + 0.9 * fract(s.w * 7.3)), sin(a1) * 0.16);
      float e = ease(k);
      p = mix(from, to, e);
      p.x += sin(k * 6.0 + s.x * 20.0) * 0.12 * (1.0 - e);
      alpha = smoothstep(0.0, 0.15, k) * (1.0 - smoothstep(0.8, 1.0, k)) * 1.8;
      size = 0.026;
      col = mix(tint, vec3(1.0), 0.6) * 2.2;
    }
  } else if (kind < 3.5) {
    // Embers streaming up the column of light.
    float age = since - s.x * 0.8;
    float life = 0.7 + 0.4 * s.y;
    if (rise.z > 3.5 && age > 0.0 && age < life && since < 1.6) {
      float k = age / life;
      float ang = s.z * TAU;
      p = vec3(cos(ang) * 0.28 * s.w, age * (2.6 + 1.6 * s.y), sin(ang) * 0.2 * s.w);
      alpha = (1.0 - k) * 1.5;
      size = 0.024;
      col = mix(tint, vec3(1.0), 0.7) * 2.4;
    }
  } else if (kind < 4.5) {
    // A little mist lying on the circle, drifting.
    float period = 7.0 + s.w * 4.0;
    float age = mod(uTime + s.x * period, period);
    float k = age / period;
    float ang = s.z * TAU + age * 0.15;
    float rad = 0.35 + 0.6 * s.y;
    p = vec3(cos(ang) * rad, 0.08 + 0.12 * s.w, sin(ang) * rad * 0.8);
    alpha = sin(3.14159 * k) * reveal * (0.18 + 0.12 * glow) * (1.0 - settle * 0.6);
    size = 0.55 + 0.4 * s.w;
    col = mix(vec3(0.03, 0.04, 0.09), tint * 0.25, 0.35);
    vSoft = 1.0;
  } else if (kind < 5.5) {
    // Black smoke thrown up from every circle at the word.
    float age = uArmyT - uAriseAt - s.x * 0.2;
    float life = 1.4 + s.y * 0.8;
    if (age > 0.0 && age < life) {
      float k = age / life;
      float ang = s.z * TAU;
      float rad = sqrt(s.w) * 0.7;
      p = vec3(cos(ang) * rad * (1.0 + 0.6 * age), 0.1 + (0.9 + 0.7 * s.y) * (1.0 - exp(-1.5 * age)), sin(ang) * rad * 0.8);
      alpha = pow(1.0 - k, 1.4) * smoothstep(0.0, 0.08, age) * 0.75;
      size = 0.35 + 0.6 * k + 0.2 * s.w;
      col = vec3(0.012, 0.01, 0.03);
      vSoft = 1.0;
    }
  } else if (kind < 6.5) {
    // The smoke a summon thickens out of: gathers, swirls round him, thins as he comes.
    float age = since + 0.35 - s.x * 0.3;
    float life = 1.9;
    if (rise.z > 0.5 && rise.z < 1.5 && age > 0.0 && age < life) {
      float k = age / life;
      float ang = s.z * TAU + age * (0.9 + s.y);
      float rad = 0.25 + 0.45 * s.w * (1.0 - 0.4 * k);
      p = vec3(cos(ang) * rad, H * (0.05 + 0.85 * s.y) * (0.4 + 0.6 * ease(min(1.0, k * 1.6))), sin(ang) * rad * 0.8);
      alpha = smoothstep(0.0, 0.15, k) * (1.0 - smoothstep(0.55, 1.0, k)) * 0.85;
      size = 0.3 + 0.35 * s.w;
      col = vec3(0.015, 0.012, 0.035);
      vSoft = 1.0;
    }
  } else if (kind < 7.5) {
    // Dark energy pouring down onto him from above, spiralling in.
    float age = since + 0.15 - s.x * 0.6;
    float life = 0.85;
    if (rise.z > 1.5 && rise.z < 2.5 && age > 0.0 && age < life) {
      float k = age / life;
      float e = ease(k);
      float ang = s.z * TAU + e * 2.5;
      float rad = mix(0.7 + 0.4 * s.y, 0.12, e);
      p = vec3(cos(ang) * rad, mix(H * 1.35 + 0.4 * s.w, H * (0.1 + 0.8 * s.y), e), sin(ang) * rad * 0.8);
      alpha = smoothstep(0.0, 0.2, k) * (1.0 - smoothstep(0.75, 1.0, k)) * 0.9;
      size = 0.12 + 0.12 * s.w;
      col = mix(vec3(0.02, 0.015, 0.05), tint * 0.6, 0.25);
      vSoft = 1.0;
    }
  } else if (kind < 8.5) {
    // Smoke rising out of the pool as he rises (style pool).
    float age = since + 0.2 - s.x * 1.0;
    float life = 1.0 + 0.4 * s.y;
    if (rise.z < 0.5 && age > 0.0 && age < life) {
      float k = age / life;
      float ang = s.z * TAU;
      float rad = sqrt(s.w) * 0.65;
      p = vec3(cos(ang) * rad, 0.04 + (0.5 + 0.5 * s.y) * (1.0 - exp(-0.6 * age)) / 0.6, sin(ang) * rad * 0.8);
      alpha = pow(1.0 - k, 1.3) * smoothstep(0.0, 0.2, age) * 0.8;
      size = 0.3 + 0.35 * k;
      col = vec3(0.02, 0.012, 0.05);
      vSoft = 1.0;
    }
  } else if (kind < 9.5) {
    // Motes rising around the character while Summon is charged.
    float period = 1.6 + s.w;
    float age = mod(uTime + s.x * period, period);
    float k = age / period;
    float ang = s.z * TAU;
    float rad = 0.25 + 0.4 * s.y;
    p = vec3(cos(ang) * rad, age * (0.6 + 0.6 * s.w), sin(ang) * rad * 0.6);
    alpha = sin(3.14159 * k) * uCharge * 1.4;
    size = 0.014 + 0.012 * s.y;
    col = mix(tint, vec3(1.0), 0.5) * 2.0;
  } else {
    // Shadow flowing up around the character while Summon is charged.
    float period = 1.8 + 0.8 * s.w;
    float age = mod(uTime + s.x * period, period);
    float k = age / period;
    float ang = s.z * TAU + k * 2.2;
    float rad = 0.32 + 0.18 * s.y - 0.12 * k;
    p = vec3(cos(ang) * rad, k * (1.4 + 0.5 * s.w), sin(ang) * rad * 0.55);
    alpha = sin(3.14159 * k) * uCharge * 0.55;
    size = 0.1 + 0.08 * s.y;
    col = vec3(0.025, 0.02, 0.06);
    vSoft = 1.0;
  }

  vec4 world = frame * vec4(p, 1.0);
  vec4 mv = viewMatrix * world;
  gl_Position = projectionMatrix * mv;
  vColor = vec4(col, clamp(alpha, 0.0, 2.0));
  gl_PointSize = alpha > 0.001 ? size * perMetre * uProj / -mv.z : 0.0;
}`;

export const PARTICLE_LIGHT_FRAG = /* glsl */ `
varying vec4 vColor;
varying float vSoft;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = 1.0 - smoothstep(0.0, 1.0, d);
  gl_FragColor = vec4(vColor.rgb * a * a * vColor.a, 1.0);
}`;

export const PARTICLE_DARK_FRAG = /* glsl */ `
varying vec4 vColor;
varying float vSoft;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = 1.0 - smoothstep(0.2, 1.0, d);
  gl_FragColor = vec4(vColor.rgb, a * min(vColor.a, 1.0));
}`;

/** The shockwave at the word: a ring racing out over the floor from the character's feet. */
export const SHOCK_VERT = /* glsl */ `
${FLOOR_CLAMP_GLSL}
varying vec2 vP;
void main() {
  vP = position.xz;
  vec4 world = modelMatrix * vec4(position, 1.0);
  gl_Position = floorClamp(world.xyz, projectionMatrix * viewMatrix * world);
}`;

export const SHOCK_FRAG = /* glsl */ `
uniform float uRadius;
uniform float uWidth;
uniform float uStrength;
uniform vec3 uColor;
varying vec2 vP;
void main() {
  float r = length(vP);
  float d = (r - uRadius) / uWidth;
  float front = exp(-d * d * 2.0);
  float wake = d < 0.0 ? exp(d * 0.8) * 0.25 : 0.0;
  float a = (front + wake) * uStrength;
  if (a < 0.002) discard;
  gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.4 * front) * a, 1.0);
}`;

/**
 * A summon's body: the card's look (SoldierModel.tsx: cel step, its texture's glow, lit edges, rim),
 * sunk `uSinkLocal` into the ground as it rises from a pool. vRoot is metres from between its feet.
 */
export const BODY_VERT = /* glsl */ `
uniform mat4 uToRoot;
uniform vec3 uSinkLocal;
varying vec3 vColor;
varying float vEdge;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vRoot;
void main() {
  vColor = color.rgb;
  #ifdef USE_COLOR_ALPHA
  vEdge = color.a;
  #else
  vEdge = 0.0;
  #endif
  vUv = uv;
  vec3 p = position - uSinkLocal;
  vRoot = (uToRoot * vec4(p, 1.0)).xyz;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

/**
 * How much of a summon has formed as it rises (uStyle, uProgress 0..1), shared by its body and its
 * ink line: whether this fragment is drawn, how bright its forming edge is, and how much of it is
 * still shadow. Pool: nothing below the ground (it is sunk), the band near the surface swallowed.
 * Smoke: it thickens out of noise. Dark energy: it is built head first. Particles: grain by grain.
 * Column: it fades in, out of the light (a dither, so the body stays opaque).
 */
export const EMERGE_GLSL = /* glsl */ `
${NOISE_GLSL}
uniform float uStyle;
uniform float uProgress;
uniform float uHeight;
varying vec3 vRoot;
float emergeDither(vec2 p) { return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y)); }
bool emerge(out float edge, out float shade) {
  edge = 0.0;
  shade = 0.0;
  if (vRoot.y < -0.004) return false;
  float prog = uProgress;
  if (prog >= 1.0) return true;
  float h = vRoot.y / uHeight;
  if (uStyle < 0.5) {
    shade = (1.0 - smoothstep(0.0, 0.45, vRoot.y)) * (1.0 - smoothstep(0.75, 1.0, prog));
    edge = (1.0 - smoothstep(0.0, 0.05, vRoot.y)) * (1.0 - smoothstep(0.8, 1.0, prog));
  } else if (uStyle < 1.5) {
    float n = fbm(vRoot.xy * 3.4 + vec2(vRoot.z * 2.3, 1.7));
    float th = prog * 1.3 - 0.12;
    if (n > th) return false;
    edge = 1.0 - smoothstep(0.0, 0.07, th - n);
    shade = 1.0 - smoothstep(0.25, 1.0, prog);
  } else if (uStyle < 2.5) {
    float front = (1.0 - prog) * 1.18 - 0.06;
    float y = h - front + (vnoise(vRoot.xz * 9.0 + vRoot.y * 3.0) - 0.5) * 0.1;
    if (y < 0.0) return false;
    edge = 1.0 - smoothstep(0.0, 0.045, y);
    shade = (1.0 - smoothstep(0.0, 0.3, y)) * (1.0 - smoothstep(0.85, 1.0, prog));
  } else if (uStyle < 3.5) {
    vec3 cell = floor(vRoot * 40.0);
    float g = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float th = prog * 1.1;
    if (g > th) return false;
    edge = 1.0 - smoothstep(0.0, 0.14, th - g);
    shade = 1.0 - smoothstep(0.45, 1.0, prog);
  } else {
    if (emergeDither(gl_FragCoord.xy) > smoothstep(0.05, 0.6, prog)) return false;
  }
  return true;
}`;

export const BODY_FRAG = /* glsl */ `
${CEL_GLSL}
${EMERGE_GLSL}
uniform float uBody;
uniform float uGlow;
uniform vec3 uLift;
uniform vec3 uBright;
uniform vec3 uEdgeLight;
uniform vec3 uCardRim;
uniform vec2 uCardRimAt;
uniform vec3 uAura;
uniform float uFocus;
uniform float uHaze;
uniform vec3 uHazeColor;
uniform float uPlaceholder;
varying vec3 vColor;
varying float vEdge;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float edge;
  float shade;
  if (!emerge(edge, shade)) discard;
  vec3 tex = texture2D(uMap, vUv).rgb;
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vView);
  vec3 col = celShade(tex * vColor * uBody, n, v);
  float lum = dot(tex, vec3(0.2126, 0.7152, 0.0722));
  vec3 glow = tex * smoothstep(uLift.x, uLift.y, lum) * uLift.z;
  glow += tex * smoothstep(uBright.x, uBright.y, lum) * uBright.z;
  glow += uEdgeLight * vEdge;
  float facing = 1.0 - abs(dot(n, v));
  glow += uCardRim * smoothstep(uCardRimAt.x, uCardRimAt.y, facing);
  col += glow * uGlow;
  if (uPlaceholder > 0.5) {
    // The placeholder: plainly not a character, a dark mannequin under a hologram's grid.
    vec2 g = abs(fract(vec2(vRoot.y * 9.0, (vRoot.x + vRoot.z) * 9.0)) - 0.5);
    float line = 1.0 - smoothstep(0.0, 0.06, min(g.x, g.y));
    col = vec3(0.025, 0.035, 0.07) + uAura * line * 0.55 + uAura * smoothstep(0.55, 0.95, facing) * 0.8;
  }
  // Hovered: its rim of electric blue.
  col += vec3(0.32, 0.62, 1.0) * smoothstep(0.5, 0.92, facing) * uFocus * 1.5;
  col += uAura * uFocus * 0.06;
  // Rising: what has not formed is shadow, with a line of light where it forms.
  col = mix(col, uAura * 0.03, shade * 0.9);
  col += mix(uAura, vec3(1.0), 0.35) * edge * 2.4;
  // Out of the column's light: hot, then cooling to himself.
  if (uStyle > 3.5) col = mix(col, mix(uAura, vec3(1.0), 0.65) * 2.2, 1.0 - smoothstep(0.3, 1.0, uProgress));
  col = mix(col, uHazeColor, uHaze);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** The ink line: the body again, pushed out along its normals, back faces only; it forms with him. */
export const INK_VERT = /* glsl */ `
uniform mat4 uToRoot;
uniform vec3 uSinkLocal;
uniform float uThickness;
varying vec3 vRoot;
void main() {
  vec3 p = position - uSinkLocal;
  vRoot = (uToRoot * vec4(p, 1.0)).xyz;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  mv.xyz += normalize(normalMatrix * normal) * uThickness;
  gl_Position = projectionMatrix * mv;
}`;

export const INK_FRAG = /* glsl */ `
${EMERGE_GLSL}
uniform vec3 uColor;
void main() {
  float edge;
  float shade;
  if (!emerge(edge, shade)) discard;
  gl_FragColor = vec4(uColor, 1.0);
  #include <colorspace_fragment>
}`;
