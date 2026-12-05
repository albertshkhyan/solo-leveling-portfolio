#!/usr/bin/env node
/* global process, console, Buffer */
/**
 * Checks that a still figure GLB fits the hero's character system (Igris.tsx, Character.tsx,
 * SoldierModel.tsx): one mesh with one triangle primitive; POSITION, NORMAL, TEXCOORD_0 and an RGBA
 * COLOR_0 (inked creases in the colour, the wind's weights in the alpha); a base colour texture; no
 * skeleton or animation; stood on the ground (y = 0) with its origin under it; in budget. Reads
 * Meshopt-compressed and quantised files (pack-glb.mjs output) as well as Blender's raw exports.
 *
 * With --pair it also checks that a kneeling and a standing model can be swapped by the sweep of
 * shadow (same texture size and attributes, the kneel lower than the stand, both on the same spot,
 * both in the wind). With --reference it compares the figure with a production model of the same pose.
 *
 *   node scripts/models/validate-figure.mjs FIGURE.glb [--pose stand|kneel] [--faces N]
 *        [--eyes report.json] [--pair OTHER.glb] [--reference REF.glb] [--json OUT.json]
 *
 * With --kind dragon it checks the hero's dragon instead (Dragon.tsx), a skinned model: one skin, the
 * clips and bones the page drives, the bone count, and the download and texture sizes.
 *
 *   node scripts/models/validate-figure.mjs public/models/red-dragon.glb --kind dragon
 *
 * Exit code 1 if any check fails (warnings do not fail). Nothing is written except --json.
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const require = createRequire(import.meta.url);
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function loadMeshopt() {
  try {
    return require('meshoptimizer');
  } catch {
    const store = join(REPO, 'node_modules', '.pnpm');
    const dir = readdirSync(store).find((d) => d.startsWith('meshoptimizer@'));
    if (!dir) throw new Error('meshoptimizer not found: run pnpm install');
    return require(join(store, dir, 'node_modules', 'meshoptimizer'));
  }
}

const COMPONENT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535, 5125: 1, 5126: 1 };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** Limits the website expects of a figure. */
export const LIMITS = {
  /** Heights (metres) a figure may stand, by pose. */
  height: { stand: [1.4, 3.0], kneel: [0.8, 2.4] },
  /** How far below the ground the lowest point may be (m): the page hides a little under the pool. */
  sink: 0.06,
  /** How far above the ground the lowest point may float (m) before he looks like he hovers. */
  hover: 0.02,
  /** A shipped figure's size (MB), warned above. */
  megabytes: 1.6,
  /** Largest texture side (px) worth shipping. */
  texture: 2048,
  /** Share of vertices in the wind (alpha > 0.3) below which the wind reads as absent, and above which the armour would sway too. */
  wind: [0.01, 0.6],
  /** Kneel height as a share of the stand's. */
  kneelShare: [0.45, 0.9],
};

// ----------------------------------------------------------------------------- reading
function readGlb(path) {
  const buf = readFileSync(path);
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${path}: not a GLB`);
  let offset = 12;
  let json = null;
  let bin = null;
  while (offset < buf.length) {
    const length = buf.readUInt32LE(offset);
    const type = buf.readUInt32LE(offset + 4);
    const chunk = buf.subarray(offset + 8, offset + 8 + length);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'));
    else if (type === 0x004e4942) bin = chunk;
    offset += 8 + length;
  }
  if (!json) throw new Error(`${path}: no JSON chunk`);
  return { json, bin, bytes: buf.length };
}

function makeViews(json, bin, decoder) {
  const cache = new Map();
  return (index) => {
    if (cache.has(index)) return cache.get(index);
    const view = json.bufferViews[index];
    const ext = view.extensions?.EXT_meshopt_compression;
    let bytes;
    if (ext) {
      if ((json.buffers[ext.buffer].uri ?? null) !== null) throw new Error('external buffers are not supported');
      const source = bin.subarray(ext.byteOffset || 0, (ext.byteOffset || 0) + ext.byteLength);
      bytes = new Uint8Array(ext.count * ext.byteStride);
      decoder.decodeGltfBuffer(bytes, ext.count, ext.byteStride, new Uint8Array(source), ext.mode, ext.filter || 'NONE');
    } else {
      if ((json.buffers[view.buffer].uri ?? null) !== null) throw new Error('external buffers are not supported');
      bytes = new Uint8Array(bin.buffer, bin.byteOffset + (view.byteOffset || 0), view.byteLength);
    }
    const out = { bytes, stride: view.byteStride || ext?.byteStride || 0 };
    cache.set(index, out);
    return out;
  };
}

/** An accessor's values as floats (normalised integers scaled), tightly packed. */
function readAccessor(json, views, index) {
  const acc = json.accessors[index];
  const Type = COMPONENT[acc.componentType];
  const n = SIZE[acc.type];
  const out = new Float32Array(acc.count * n);
  if (acc.bufferView === undefined) return { data: out, count: acc.count, size: n };
  const { bytes, stride: viewStride } = views(acc.bufferView);
  const stride = viewStride || Type.BYTES_PER_ELEMENT * n;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const norm = acc.normalized ? NORM[acc.componentType] : 1;
  const get = {
    5120: (o) => dv.getInt8(o),
    5121: (o) => dv.getUint8(o),
    5122: (o) => dv.getInt16(o, true),
    5123: (o) => dv.getUint16(o, true),
    5125: (o) => dv.getUint32(o, true),
    5126: (o) => dv.getFloat32(o, true),
  }[acc.componentType];
  for (let i = 0; i < acc.count; i++) {
    const at = (acc.byteOffset || 0) + i * stride;
    for (let k = 0; k < n; k++) {
      const v = get(at + k * Type.BYTES_PER_ELEMENT);
      out[i * n + k] = acc.normalized ? Math.max(-1, v / norm) : v;
    }
  }
  return { data: out, count: acc.count, size: n };
}

/** The node's matrix (column-major 4x4), parents included. */
function worldMatrix(json, nodeIndex) {
  const parent = new Map();
  (json.nodes || []).forEach((n, i) => (n.children || []).forEach((c) => parent.set(c, i)));
  const local = (n) => {
    if (n.matrix) return n.matrix.slice();
    const [tx, ty, tz] = n.translation || [0, 0, 0];
    const [x, y, z, w] = n.rotation || [0, 0, 0, 1];
    const [sx, sy, sz] = n.scale || [1, 1, 1];
    return [
      (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
      2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
      2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
      tx, ty, tz, 1,
    ];
  };
  const mul = (a, b) => {
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o;
  };
  let m = local(json.nodes[nodeIndex]);
  for (let p = parent.get(nodeIndex); p !== undefined; p = parent.get(p)) m = mul(local(json.nodes[p]), m);
  return m;
}

/** Width and height of a PNG, JPEG or WebP. */
function imageSize(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let o = 2;
    while (o < b.length) {
      const marker = b[o + 1];
      const len = b.readUInt16BE(o + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: b.readUInt16BE(o + 7), height: b.readUInt16BE(o + 5) };
      o += 2 + len;
    }
  }
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') {
      const v = b.readUInt32LE(21);
      return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  }
  return null;
}

/** Everything the checks look at, from one GLB. Positions in metres in the website's axes (y up, facing +z). */
export async function inspect(path) {
  const { MeshoptDecoder } = loadMeshopt();
  await MeshoptDecoder.ready;
  const { json, bin, bytes } = readGlb(path);
  const views = makeViews(json, bin, MeshoptDecoder);
  const meshNodes = (json.nodes || []).map((n, i) => [n, i]).filter(([n]) => n.mesh !== undefined);
  const info = {
    path: resolve(path),
    megabytes: +(bytes / 1e6).toFixed(3),
    generator: json.asset?.generator ?? null,
    extensions: json.extensionsUsed ?? [],
    meshes: json.meshes?.length ?? 0,
    primitives: json.meshes?.[0]?.primitives.length ?? 0,
    meshNodes: meshNodes.length,
    skins: json.skins?.length ?? 0,
    animations: json.animations?.length ?? 0,
    materials: json.materials?.length ?? 0,
    images: (json.images || []).map((img) => {
      const v = json.bufferViews[img.bufferView];
      const b = bin ? Buffer.from(bin.buffer, bin.byteOffset + (v?.byteOffset || 0), v?.byteLength || 0) : null;
      return { mimeType: img.mimeType ?? null, ...(b ? imageSize(b) : {}), bytes: v?.byteLength ?? 0 };
    }),
  };
  const prim = json.meshes?.[0]?.primitives?.[0];
  if (!prim) return info;
  const A = prim.attributes;
  info.mode = prim.mode ?? 4;
  info.attributes = Object.keys(A).sort();
  const mat = json.materials?.[prim.material ?? 0];
  const baseTex = mat?.pbrMetallicRoughness?.baseColorTexture;
  info.baseColour = baseTex
    ? (() => {
        const tex = json.textures[baseTex.index];
        const src = tex.source ?? tex.extensions?.EXT_texture_webp?.source;
        return { texture: baseTex.index, image: src, ...(info.images[src] || {}) };
      })()
    : null;
  info.extraMaps = mat ? ['normalTexture', 'occlusionTexture', 'emissiveTexture'].filter((k) => mat[k]).concat(mat.pbrMetallicRoughness?.metallicRoughnessTexture ? ['metallicRoughnessTexture'] : []) : [];

  const pos = readAccessor(json, views, A.POSITION);
  const m = worldMatrix(json, meshNodes[0][1]);
  const P = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.data[i * 3], pos.data[i * 3 + 1], pos.data[i * 3 + 2]];
    for (let r = 0; r < 3; r++) P[i * 3 + r] = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
  }
  info.vertices = pos.count;
  info.triangles = prim.indices !== undefined ? json.accessors[prim.indices].count / 3 : pos.count / 3;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.count; i++)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], P[i * 3 + k]);
      max[k] = Math.max(max[k], P[i * 3 + k]);
    }
  const r3 = (v) => v.map((x) => +x.toFixed(3));
  info.bounds = { min: r3(min), max: r3(max) };
  info.top = +max[1].toFixed(3);
  // What touches the ground: within 3 cm of the lowest point; and the lower third's middle.
  const touch = [];
  let lowX = 0, lowZ = 0, lowN = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = P[i * 3 + 1];
    if (y < min[1] + 0.03) touch.push([P[i * 3], P[i * 3 + 2]]);
    if (y < min[1] + (max[1] - min[1]) / 3) {
      lowX += P[i * 3];
      lowZ += P[i * 3 + 2];
      lowN++;
    }
  }
  const tx = touch.map((t) => t[0]);
  const tz = touch.map((t) => t[1]);
  info.ground = {
    lowest: +min[1].toFixed(3),
    contacts: touch.length,
    x: r3([Math.min(...tx), Math.max(...tx)]),
    z: r3([Math.min(...tz), Math.max(...tz)]),
    lowerMiddle: r3([lowX / lowN, lowZ / lowN]),
  };

  if (A.COLOR_0 !== undefined) {
    const col = readAccessor(json, views, A.COLOR_0);
    info.colour = { components: col.size, type: json.accessors[A.COLOR_0].componentType };
    let inked = 0, windy = 0, wmax = 0, groundWind = 0, wSum = 0, wY = 0;
    for (let i = 0; i < col.count; i++) {
      const c = col.data.subarray(i * col.size, i * col.size + col.size);
      if ((c[0] + c[1] + c[2]) / 3 < 0.9) inked++;
      const w = col.size === 4 ? c[3] : 0;
      if (w > 0.3) windy++;
      if (w > 0.05 && P[i * 3 + 1] < min[1] + 0.03) groundWind++;
      wmax = Math.max(wmax, w);
      wSum += w;
      wY += w * P[i * 3 + 1];
    }
    info.colour.inkedShare = +(inked / col.count).toFixed(4);
    info.colour.windShare = +(windy / col.count).toFixed(4);
    info.colour.windMax = +wmax.toFixed(3);
    info.colour.windOnGround = groundWind;
    info.colour.windCentreHeight = wSum > 0 ? +(wY / wSum).toFixed(3) : null;
  }
  return info;
}

/** What the page's dragon (Dragon.tsx) needs of its model, and what is worth shipping. */
export const DRAGON = {
  /** Clips the page plays or poses from (scripts/blender/wings.py, guard_pose.py): failed if missing. */
  clips: ['flap', 'stand', 'guard'],
  /** Clips it uses when present (it builds a stand-in otherwise): warned if missing. */
  optionalClips: ['base', 'flare', 'glide'],
  /** Bone names (patterns) it finds by name: the chest (its pivot), head, neck, tail and wings. */
  bones: [/^chest_\d+$/, /^head_\d+$/, /^neck1_\d+$/, /^tail\d+_\d+$/, /^upperWing\.L_\d+$/, /^upperWing\.R_\d+$/],
  /** Bones above this are warned: each is skinned on every vertex shader run. */
  maxBones: 300,
  /** Download (MB) warned above; texture side (px) warned above: far back, 1024 is enough. */
  megabytes: 2.5,
  texture: 1024,
};

/** The dragon's checks (see DRAGON): reads the GLB's JSON only, plus the inspected sizes. */
export function checkDragon(info, json) {
  const out = [];
  const add = (level, id, message) => out.push({ level, id, message });
  const clips = (json.animations || []).map((a) => a.name);
  const missing = DRAGON.clips.filter((c) => !clips.includes(c));
  add(missing.length ? 'fail' : 'pass', 'clips', missing.length ? `missing clip(s) ${missing.join(', ')} (has ${clips.join(', ') || 'none'})` : `has ${DRAGON.clips.join(', ')}`);
  const optional = DRAGON.optionalClips.filter((c) => !clips.includes(c));
  if (optional.length) add('warn', 'clips-optional', `no ${optional.join(', ')}: the page builds stand-ins`);
  const skins = json.skins || [];
  add(skins.length ? 'pass' : 'fail', 'skin', skins.length ? `${skins.length} skinned mesh(es)` : 'no skin: the dragon must be rigged');
  const joints = new Set(skins.flatMap((sk) => sk.joints));
  const names = [...joints].map((i) => json.nodes[i]?.name ?? '');
  const bones = joints.size;
  add(bones > DRAGON.maxBones ? 'warn' : 'pass', 'bones', `${bones} bones${bones > DRAGON.maxBones ? ` (over ${DRAGON.maxBones}: skinning costs more)` : ''}`);
  const lost = DRAGON.bones.filter((re) => !names.some((n) => re.test(n)));
  add(lost.length ? 'fail' : 'pass', 'bone-names', lost.length ? `no bone matching ${lost.map(String).join(', ')}` : 'chest, head, neck, tail and both wings found');
  add(info.megabytes > DRAGON.megabytes ? 'warn' : 'pass', 'size', `${info.megabytes} MB${info.megabytes > DRAGON.megabytes ? ` (over ${DRAGON.megabytes} MB)` : ''}`);
  const big = info.images.filter((im) => Math.max(im.width || 0, im.height || 0) > DRAGON.texture);
  add(big.length ? 'warn' : 'pass', 'textures',
    `${info.images.map((im) => `${im.width}x${im.height} ${(im.bytes / 1e3).toFixed(0)} kB`).join(', ')}${big.length ? ` (over ${DRAGON.texture} px: halve them, it stands far back)` : ''}`);
  const compressed = (info.extensions || []).includes('EXT_meshopt_compression');
  add(compressed ? 'pass' : 'warn', 'compression', compressed ? 'Meshopt-compressed' : 'not Meshopt-compressed');
  return out;
}

/** Eye anchors from HERO in hero.ts (production values), if they can be read. */
export function productionEyes() {
  try {
    const src = readFileSync(join(REPO, 'src/app/components/dragon/hero.ts'), 'utf8');
    const igris = src.slice(src.indexOf('  igris: {'));
    const pair = (block) => {
      const l = /left:\s*\[([^\]]+)\]/.exec(block);
      const r = /right:\s*\[([^\]]+)\]/.exec(block);
      return l && r ? { left: l[1].split(',').map(Number), right: r[1].split(',').map(Number) } : null;
    };
    const eyesAt = igris.indexOf('eyes: {');
    const kneelAt = igris.indexOf('kneel: {');
    return { stand: pair(igris.slice(eyesAt, eyesAt + 300)), kneel: pair(igris.slice(kneelAt, kneelAt + 300)) };
  } catch {
    return { stand: null, kneel: null };
  }
}

// ----------------------------------------------------------------------------- checks
export function checkFigure(info, { pose = 'stand', faces = null, eyes = null } = {}) {
  const out = [];
  const add = (id, level, message) => out.push({ id, level, message });
  add('single-mesh', info.meshes === 1 && info.primitives === 1 && info.meshNodes === 1 ? 'pass' : 'fail',
    `${info.meshes} mesh(es), ${info.primitives} primitive(s), ${info.meshNodes} mesh node(s): pack-glb.mjs and the cel material take exactly one`);
  if (info.mode !== undefined) add('triangles-mode', info.mode === 4 ? 'pass' : 'fail', `primitive mode ${info.mode} (4 = triangles)`);
  const need = ['COLOR_0', 'NORMAL', 'POSITION', 'TEXCOORD_0'];
  const missing = need.filter((a) => !info.attributes?.includes(a));
  add('attributes', missing.length ? 'fail' : 'pass', missing.length ? `missing ${missing.join(', ')}` : `has ${need.join(', ')}`);
  if (info.colour) add('colour-rgba', info.colour.components === 4 ? 'pass' : 'fail', `COLOR_0 has ${info.colour.components} components (the alpha carries the wind)`);
  add('no-rig', info.skins === 0 && info.animations === 0 ? 'pass' : 'warn', `${info.skins} skin(s), ${info.animations} animation(s): the site's figures are stills`);
  add('base-colour', info.baseColour ? 'pass' : 'fail', info.baseColour ? `base colour ${info.baseColour.mimeType} ${info.baseColour.width}x${info.baseColour.height}` : 'no base colour texture');
  if (info.baseColour?.width) {
    const { width: w, height: h } = info.baseColour;
    const pow2 = (n) => (n & (n - 1)) === 0;
    add('texture-size', w <= LIMITS.texture && h <= LIMITS.texture && pow2(w) && pow2(h) ? 'pass' : 'warn', `${w}x${h} (power of two, at most ${LIMITS.texture})`);
  }
  if (info.extraMaps?.length) add('extra-maps', 'warn', `also carries ${info.extraMaps.join(', ')}: the cel shader reads only the base colour`);
  if (info.images.length > 1) add('images', 'warn', `${info.images.length} images: pack-glb.mjs keeps only the first`);
  if (faces) add('triangle-budget', info.triangles <= faces * 1.02 ? 'pass' : 'fail', `${info.triangles} triangles (budget ${faces})`);
  const [hmin, hmax] = LIMITS.height[pose] || LIMITS.height.stand;
  add('height', info.top >= hmin && info.top <= hmax ? 'pass' : 'warn', `${info.top} m tall (${pose}: ${hmin}–${hmax} m expected)`);
  const low = info.ground?.lowest ?? 0;
  add('grounded', low >= -LIMITS.sink && low <= LIMITS.hover ? 'pass' : 'fail', `lowest point at y = ${low} m (allowed ${-LIMITS.sink} to ${LIMITS.hover})`);
  if (info.ground) {
    const [x0, x1] = info.bounds ? [info.bounds.min[0], info.bounds.max[0]] : [0, 0];
    const [z0, z1] = info.bounds ? [info.bounds.min[2], info.bounds.max[2]] : [0, 0];
    const inside = x0 <= 0 && x1 >= 0 && z0 <= 0 && z1 >= 0;
    const [mx, mz] = info.ground.lowerMiddle;
    const off = Math.hypot(mx, mz);
    add('origin', inside && off < 0.6 ? 'pass' : 'warn', `origin ${inside ? 'inside' : 'OUTSIDE'} the figure's footprint; lower third centred ${off.toFixed(2)} m from it`);
  }
  const ext = info.extensions || [];
  const packed = ext.includes('EXT_meshopt_compression') && ext.includes('KHR_mesh_quantization');
  add('compressed', packed ? 'pass' : 'warn', packed ? 'Meshopt-compressed, quantised' : 'not compressed: run pack-glb.mjs before shipping');
  add('file-size', info.megabytes <= LIMITS.megabytes ? 'pass' : packed ? 'warn' : 'info', `${info.megabytes} MB`);
  if (info.colour) {
    const ws = info.colour.windShare;
    add('wind', ws >= LIMITS.wind[0] && ws <= LIMITS.wind[1] ? 'pass' : 'warn', `${(ws * 100).toFixed(1)}% of vertices in the wind (alpha > 0.3), max ${info.colour.windMax}`);
    add('wind-ground', info.colour.windOnGround === 0 ? 'pass' : 'warn', `${info.colour.windOnGround} vertices on the ground carry wind (they would slide)`);
    add('ink', info.colour.inkedShare > 0.01 ? 'pass' : 'warn', `${(info.colour.inkedShare * 100).toFixed(1)}% of vertices inked`);
  }
  if (eyes) {
    for (const side of ['left', 'right']) {
      const e = eyes[side];
      if (!e) {
        add(`eye-${side}`, 'warn', `no ${side} eye anchor`);
        continue;
      }
      const [x, y, z] = e;
      const inBox = info.bounds && x >= info.bounds.min[0] && x <= info.bounds.max[0] && y >= 0 && y <= info.top && z !== null;
      add(`eye-${side}`, inBox && y > info.top * 0.4 ? 'pass' : 'warn', `${side} eye at [${e.join(', ')}]${z === null ? ' (the probe missed the model)' : ''}`);
    }
    if (eyes.left && eyes.right) {
      const gap = Math.hypot(eyes.left[0] - eyes.right[0], eyes.left[2] - eyes.right[2]);
      add('eye-gap', gap > 0.02 && gap < 0.16 ? 'pass' : 'warn', `eyes ${gap.toFixed(3)} m apart`);
    }
  }
  return out;
}

/** Can `kneel` and `stand` be swapped by the sweep (Igris.tsx)? */
export function checkPair(kneel, stand, { kneelEyes = null, standEyes = null } = {}) {
  const out = [];
  const add = (id, level, message) => out.push({ id, level, message });
  const tk = kneel.baseColour, ts = stand.baseColour;
  add('pair-texture', tk && ts && tk.width === ts.width && tk.height === ts.height ? 'pass' : 'warn',
    `textures ${tk?.width}x${tk?.height} and ${ts?.width}x${ts?.height}: the same size keeps the sweep's seam invisible`);
  const same = JSON.stringify(kneel.attributes) === JSON.stringify(stand.attributes);
  add('pair-attributes', same ? 'pass' : 'fail', `attributes ${kneel.attributes?.join(',')} / ${stand.attributes?.join(',')}`);
  const share = kneel.top / stand.top;
  const [s0, s1] = LIMITS.kneelShare;
  add('pair-height', share >= s0 && share <= s1 ? 'pass' : 'warn', `kneel ${kneel.top} m is ${(share * 100).toFixed(0)}% of the stand's ${stand.top} m (expected ${s0 * 100}–${s1 * 100}%)`);
  const d = Math.hypot(kneel.ground.lowerMiddle[0] - stand.ground.lowerMiddle[0], kneel.ground.lowerMiddle[1] - stand.ground.lowerMiddle[1]);
  add('pair-spot', d < 0.5 ? 'pass' : 'warn', `their lower thirds are ${d.toFixed(2)} m apart: the sweep changes one into the other in place`);
  const windBoth = (kneel.colour?.windShare ?? 0) > 0 && (stand.colour?.windShare ?? 0) > 0;
  add('pair-wind', windBoth ? 'pass' : 'warn', windBoth ? 'both carry wind weights' : 'only one carries wind weights: the plume and cape would stop moving at the sweep');
  if (kneelEyes?.left && standEyes?.left) {
    add('pair-eyes', kneelEyes.left[1] < standEyes.left[1] ? 'pass' : 'warn', `eyes at ${kneelEyes.left[1]} m kneeling, ${standEyes.left[1]} m standing`);
  }
  return out;
}

/** The figure beside a production model of the same pose. */
export function compareReference(info, ref, { eyes = null, refEyes = null } = {}) {
  const out = [];
  const add = (id, level, message) => out.push({ id, level, message });
  const ratio = info.top / ref.top;
  add('ref-height', ratio > 0.85 && ratio < 1.15 ? 'pass' : 'warn', `${info.top} m against ${ref.top} m (${(ratio * 100).toFixed(0)}%): HERO.igris.place.scale assumes the reference's size`);
  add('ref-triangles', 'info', `${info.triangles} triangles against ${ref.triangles}`);
  add('ref-size', 'info', `${info.megabytes} MB against ${ref.megabytes} MB`);
  if (info.colour && ref.colour) add('ref-wind', 'info', `${(info.colour.windShare * 100).toFixed(1)}% in the wind against ${(ref.colour.windShare * 100).toFixed(1)}%`);
  if (eyes?.left && refEyes?.left) {
    const dy = eyes.left[1] - refEyes.left[1];
    add('ref-eyes', Math.abs(dy) < 0.05 ? 'pass' : 'warn', `eyes ${dy >= 0 ? '+' : ''}${dy.toFixed(3)} m from the reference's (${refEyes.left[1]} m)`);
  }
  return out;
}

export const ICON = { pass: '✅', warn: '⚠️', fail: '❌', info: 'ℹ️' };

// ----------------------------------------------------------------------------- CLI
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      pose: { type: 'string', default: 'stand' },
      faces: { type: 'string' },
      eyes: { type: 'string' },
      pair: { type: 'string' },
      'pair-pose': { type: 'string' },
      'pair-eyes': { type: 'string' },
      reference: { type: 'string' },
      json: { type: 'string' },
      kind: { type: 'string', default: 'figure' },
    },
  });
  const file = positionals[0];
  if (!file) {
    console.error('usage: node scripts/models/validate-figure.mjs FIGURE.glb [--pose stand|kneel] [--faces N] [--eyes report.json] [--pair OTHER.glb] [--reference REF.glb] [--json OUT.json]');
    process.exit(2);
  }
  if (values.kind === 'dragon') {
    const info = await inspect(file);
    const checks = checkDragon(info, readGlb(file).json);
    for (const c of checks) console.log(`${ICON[c.level]} ${c.id.padEnd(16)} ${c.message}`);
    if (values.json) writeFileSync(values.json, JSON.stringify({ info, checks }, null, 2));
    const failed = checks.filter((c) => c.level === 'fail').length;
    console.log(failed ? `\n${failed} check(s) failed` : '\nno check failed');
    process.exit(failed ? 1 : 0);
  }
  const readEyes = (p) => (p && existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')).eyes ?? null : null);
  const info = await inspect(file);
  const eyes = readEyes(values.eyes);
  const checks = checkFigure(info, { pose: values.pose, faces: values.faces ? +values.faces : null, eyes });
  if (values.pair) {
    const other = await inspect(values.pair);
    const otherPose = values['pair-pose'] || (values.pose === 'kneel' ? 'stand' : 'kneel');
    const otherEyes = readEyes(values['pair-eyes']) || productionEyes()[otherPose];
    const [k, s, ke, se] = values.pose === 'kneel' ? [info, other, eyes, otherEyes] : [other, info, otherEyes, eyes];
    checks.push(...checkPair(k, s, { kneelEyes: ke, standEyes: se }));
  }
  if (values.reference) {
    const ref = await inspect(values.reference);
    checks.push(...compareReference(info, ref, { eyes, refEyes: productionEyes()[values.pose] }));
  }
  for (const c of checks) console.log(`${ICON[c.level]} ${c.id.padEnd(16)} ${c.message}`);
  if (values.json) writeFileSync(values.json, JSON.stringify({ info, checks }, null, 2));
  const failed = checks.filter((c) => c.level === 'fail').length;
  console.log(failed ? `\n${failed} check(s) failed` : '\nno check failed');
  process.exit(failed ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});

