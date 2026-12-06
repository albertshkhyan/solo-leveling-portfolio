#!/usr/bin/env node
/* global process, console, Buffer */
/**
 * Packs a rigged figure exported by Blender (scripts/blender/rig_character.py: one skinned mesh with
 * one primitive, its skeleton, its clips, a WebP base colour texture) the way the website's models
 * are packed (pack-glb.mjs does it for still figures): positions quantised to 16 bits, normals to 8
 * (octahedral), texture coordinates to 16, colours to 8, the skin's joints and weights to 8, the
 * vertices reordered for the cache, and the mesh Meshopt-compressed with the project's own
 * meshoptimizer (no network install).
 *
 * A skinned mesh is not moved by its own node's transform, so the positions' dequantisation (their
 * offset and scale) goes into the skin's inverse bind matrices instead, as gltf-transform's quantize
 * does. The clips: a translation or scale channel that only ever holds its bone's rest value is
 * dropped (three.js keeps a bone no clip moves at its rest value); every rotation channel is kept,
 * so each clip holds every bone and a crossfade never falls back to the rest pose; rotations are
 * stored as normalised 16-bit integers.
 *
 *   node scripts/models/pack-rig.mjs IN.glb OUT.glb
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);

/** The meshoptimizer three.js already depends on (pnpm keeps it out of node_modules' top level). */
function loadMeshopt() {
  try {
    return require('meshoptimizer');
  } catch {
    const store = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'node_modules', '.pnpm');
    const dir = readdirSync(store).find((d) => d.startsWith('meshoptimizer@'));
    if (!dir) throw new Error('meshoptimizer not found: run pnpm install');
    return require(join(store, dir, 'node_modules', 'meshoptimizer'));
  }
}
const { MeshoptEncoder } = loadMeshopt();

const [, , input, output] = process.argv;
if (!input || !output) {
  console.error('usage: node scripts/models/pack-rig.mjs IN.glb OUT.glb');
  process.exit(2);
}

const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
/** A rest value a translation or scale channel may hold throughout and still be dropped. */
const REST_EPS = 1e-5;

function readGlb(path) {
  const buf = readFileSync(path);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${path}: not a GLB`);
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
  return { json, bin };
}

/** An accessor's values as numbers (normalised integers scaled to 0..1 / -1..1), tightly packed. */
function readAccessor(json, bin, index) {
  const acc = json.accessors[index];
  const view = json.bufferViews[acc.bufferView];
  if (view.extensions?.EXT_meshopt_compression) throw new Error('the input is already compressed: give the plain export');
  const n = SIZE[acc.type];
  const elem = BYTES[acc.componentType];
  const stride = view.byteStride || elem * n;
  const base = bin.byteOffset + (view.byteOffset || 0) + (acc.byteOffset || 0);
  const dv = new DataView(bin.buffer);
  const get = {
    5120: (o) => dv.getInt8(o),
    5121: (o) => dv.getUint8(o),
    5122: (o) => dv.getInt16(o, true),
    5123: (o) => dv.getUint16(o, true),
    5125: (o) => dv.getUint32(o, true),
    5126: (o) => dv.getFloat32(o, true),
  }[acc.componentType];
  const out = new Float64Array(acc.count * n);
  for (let i = 0; i < acc.count; i++)
    for (let k = 0; k < n; k++) {
      const v = get(base + i * stride + k * elem);
      out[i * n + k] = acc.normalized ? Math.max(-1, v / NORM[acc.componentType]) : v;
    }
  return out;
}

const pad4 = (n) => (n + 3) & ~3;
const bytesOf = (typed) => new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);

async function main() {
  await MeshoptEncoder.ready;
  const { json, bin } = readGlb(input);
  if (json.meshes.length !== 1 || json.meshes[0].primitives.length !== 1) throw new Error('expected one mesh with one primitive');
  if (json.skins?.length !== 1) throw new Error('expected one skin');
  const prim = json.meshes[0].primitives[0];
  const A = prim.attributes;
  for (const k of ['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0'])
    if (A[k] === undefined) throw new Error(`the mesh has no ${k}`);
  const meshNode = json.nodes.find((n) => n.mesh === 0);
  if (meshNode.matrix || meshNode.translation || meshNode.rotation || meshNode.scale)
    throw new Error('the skinned mesh\'s node has a transform of its own: export it without one');

  const position = readAccessor(json, bin, A.POSITION);
  const normal = readAccessor(json, bin, A.NORMAL);
  const uv = readAccessor(json, bin, A.TEXCOORD_0);
  const color = A.COLOR_0 !== undefined ? readAccessor(json, bin, A.COLOR_0) : null;
  const colorSize = A.COLOR_0 !== undefined ? SIZE[json.accessors[A.COLOR_0].type] : 0;
  const joints = readAccessor(json, bin, A.JOINTS_0);
  const weights = readAccessor(json, bin, A.WEIGHTS_0);
  const indices = Uint32Array.from(readAccessor(json, bin, prim.indices));
  const count = json.accessors[A.POSITION].count;

  // Reorder the vertices for the cache: `remap` says where each old vertex goes, and `indices` is
  // rewritten in place to the new numbering (reorderMesh does that itself).
  const [remap, unique] = MeshoptEncoder.reorderMesh(indices, true, true);
  if (unique !== count) console.warn(`reorder: ${unique} of ${count} vertices referenced`);
  const reorder = (src, size) => {
    const out = new Float64Array(unique * size);
    for (let i = 0; i < count; i++) {
      const j = remap[i];
      if (j === 0xffffffff) continue;
      for (let k = 0; k < size; k++) out[j * size + k] = src[i * size + k];
    }
    return out;
  };
  const pos = reorder(position, 3);
  const nor = reorder(normal, 3);
  const tex = reorder(uv, 2);
  const col = color ? reorder(color, colorSize) : null;
  const jnt = reorder(joints, 4);
  const wgt = reorder(weights, 4);
  const vcount = unique;

  // Positions: 16-bit, centred and scaled to fill the range; the inverse bind matrices carry it back.
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vcount; i++)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], pos[i * 3 + k]);
      max[k] = Math.max(max[k], pos[i * 3 + k]);
    }
  const centre = min.map((m, k) => (m + max[k]) / 2);
  const scale = Math.max(...max.map((m, k) => (m - min[k]) / 2));
  const qpos = new Int16Array(vcount * 4); // stride 8: xyz + pad
  const qmin = [32767, 32767, 32767];
  const qmax = [-32767, -32767, -32767];
  let posError = 0;
  for (let i = 0; i < vcount; i++)
    for (let k = 0; k < 3; k++) {
      const q = Math.max(-32767, Math.min(32767, Math.round(((pos[i * 3 + k] - centre[k]) / scale) * 32767)));
      qpos[i * 4 + k] = q;
      qmin[k] = Math.min(qmin[k], q);
      qmax[k] = Math.max(qmax[k], q);
      posError = Math.max(posError, Math.abs((q / 32767) * scale + centre[k] - pos[i * 3 + k]));
    }

  // Normals: octahedral 8-bit (the decoder's filter unpacks them to signed bytes, xyz + pad).
  const nor4 = new Float32Array(vcount * 4);
  for (let i = 0; i < vcount; i++) {
    const x = nor[i * 3], y = nor[i * 3 + 1], z = nor[i * 3 + 2];
    const l = Math.hypot(x, y, z) || 1;
    nor4.set([x / l, y / l, z / l, 0], i * 4);
  }
  const qnor = MeshoptEncoder.encodeFilterOct(nor4, vcount, 4, 8);

  // Texture coordinates: unsigned 16-bit (they must lie in 0..1).
  const quv = new Uint16Array(vcount * 2);
  for (let i = 0; i < vcount * 2; i++) {
    if (tex[i] < -1e-6 || tex[i] > 1 + 1e-6) throw new Error(`texture coordinate ${tex[i]} outside 0..1`);
    quv[i] = Math.round(Math.max(0, Math.min(1, tex[i])) * 65535);
  }

  // Colours: unsigned 8-bit RGBA (the alpha carries the wind's weights).
  let qcol = null;
  if (col) {
    qcol = new Uint8Array(vcount * 4);
    for (let i = 0; i < vcount; i++)
      for (let k = 0; k < 4; k++) qcol[i * 4 + k] = Math.round(Math.max(0, Math.min(1, k < colorSize ? col[i * colorSize + k] : 1)) * 255);
  }

  // The skin: joints as bytes, weights as normalised bytes that sum to exactly 255.
  const qjnt = new Uint8Array(vcount * 4);
  const qwgt = new Uint8Array(vcount * 4);
  let worstWeight = 0;
  for (let i = 0; i < vcount; i++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += wgt[i * 4 + k];
    const w = [0, 1, 2, 3].map((k) => (sum > 0 ? wgt[i * 4 + k] / sum : k === 0 ? 1 : 0));
    const q = w.map((x) => Math.round(x * 255));
    const largest = q.indexOf(Math.max(...q));
    q[largest] += 255 - q.reduce((a, b) => a + b, 0);
    for (let k = 0; k < 4; k++) {
      const j = jnt[i * 4 + k];
      if (j > 255) throw new Error('more than 256 joints');
      qjnt[i * 4 + k] = q[k] ? j : 0;
      qwgt[i * 4 + k] = q[k];
      worstWeight = Math.max(worstWeight, Math.abs(q[k] / 255 - w[k]));
    }
  }

  // The inverse bind matrices (column-major), each times the dequantisation D = T(centre) S(scale).
  const skin = json.skins[0];
  const ibm = readAccessor(json, bin, skin.inverseBindMatrices);
  const jointCount = skin.joints.length;
  const qibm = new Float32Array(jointCount * 16);
  for (let j = 0; j < jointCount; j++) {
    const M = ibm.subarray(j * 16, j * 16 + 16);
    const out = qibm.subarray(j * 16, j * 16 + 16);
    for (let r = 0; r < 4; r++) {
      out[r] = M[r] * scale;
      out[4 + r] = M[4 + r] * scale;
      out[8 + r] = M[8 + r] * scale;
      out[12 + r] = M[r] * centre[0] + M[4 + r] * centre[1] + M[8 + r] * centre[2] + M[12 + r];
    }
  }

  // The clips.
  const keptAnimations = [];
  const animData = []; // { bytes, accessor } for raw (uncompressed) views
  const inputOf = new Map();
  let dropped = 0;
  let keptChannels = 0;
  for (const anim of json.animations || []) {
    const samplers = [];
    const channels = [];
    for (const ch of anim.channels) {
      const s = anim.samplers[ch.sampler];
      if (s.interpolation && s.interpolation !== 'LINEAR' && s.interpolation !== 'STEP') throw new Error(`${anim.name}: ${s.interpolation} keys are not handled`);
      const node = json.nodes[ch.target.node];
      const out = readAccessor(json, bin, s.output);
      const path = ch.target.path;
      if (path === 'translation' || path === 'scale') {
        const rest = path === 'translation' ? node.translation || [0, 0, 0] : node.scale || [1, 1, 1];
        let still = true;
        for (let i = 0; i < out.length && still; i++) if (Math.abs(out[i] - rest[i % 3]) > REST_EPS) still = false;
        if (still) {
          dropped++;
          continue;
        }
      }
      if (!inputOf.has(s.input)) {
        const times = Float32Array.from(readAccessor(json, bin, s.input));
        inputOf.set(s.input, animData.length);
        animData.push({
          bytes: bytesOf(times),
          accessor: { type: 'SCALAR', componentType: 5126, count: times.length, min: [times[0]], max: [times[times.length - 1]] },
        });
      }
      let outData;
      if (path === 'rotation') {
        const q = new Int16Array(out.length);
        for (let i = 0; i < out.length; i++) q[i] = Math.round(Math.max(-1, Math.min(1, out[i])) * 32767);
        outData = { bytes: bytesOf(q), accessor: { type: 'VEC4', componentType: 5122, normalized: true, count: out.length / 4 } };
      } else {
        const f = Float32Array.from(out);
        outData = { bytes: bytesOf(f), accessor: { type: 'VEC3', componentType: 5126, count: f.length / 3 } };
      }
      animData.push(outData);
      samplers.push({ input: inputOf.get(s.input), output: animData.length - 1, interpolation: s.interpolation || 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: ch.target });
      keptChannels++;
    }
    keptAnimations.push({ name: anim.name, samplers, channels });
  }

  // The binary: the image, the compressed mesh streams, then the raw views (inverse bind matrices,
  // clips). Compressed views live in a fallback buffer that has no data of its own.
  const chunks = [];
  const bufferViews = [];
  let binLength = 0;
  let fallbackLength = 0;
  const addRaw = (bytes) => {
    bufferViews.push({ buffer: 0, byteOffset: binLength, byteLength: bytes.length });
    chunks.push({ at: binLength, bytes });
    binLength += pad4(bytes.length);
    return bufferViews.length - 1;
  };
  const addStream = (bytes, n, stride, mode, filter, target) => {
    const data = mode === 'TRIANGLES' ? MeshoptEncoder.encodeIndexBuffer(bytes, n, stride) : MeshoptEncoder.encodeVertexBuffer(bytes, n, stride);
    const view = {
      buffer: 1,
      byteOffset: fallbackLength,
      byteLength: n * stride,
      target,
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: binLength, byteLength: data.length, mode, byteStride: stride, count: n } },
    };
    if (mode === 'ATTRIBUTES') view.byteStride = stride;
    if (filter) view.extensions.EXT_meshopt_compression.filter = filter;
    fallbackLength += n * stride;
    chunks.push({ at: binLength, bytes: data });
    binLength += pad4(data.length);
    bufferViews.push(view);
    return bufferViews.length - 1;
  };

  const imageIndex = json.images?.[0]?.bufferView;
  let imageView = null;
  if (imageIndex !== undefined) {
    const v = json.bufferViews[imageIndex];
    imageView = addRaw(bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength));
  }
  const accessors = [];
  const add = (a) => accessors.push(a) - 1;
  const aIndices = add({ type: 'SCALAR', componentType: 5125, count: indices.length, bufferView: addStream(bytesOf(indices), indices.length, 4, 'TRIANGLES', null, 34963) });
  const attributes = {
    POSITION: add({ type: 'VEC3', componentType: 5122, normalized: true, count: vcount, min: qmin, max: qmax, bufferView: addStream(bytesOf(qpos), vcount, 8, 'ATTRIBUTES', null, 34962) }),
    NORMAL: add({ type: 'VEC3', componentType: 5120, normalized: true, count: vcount, bufferView: addStream(qnor, vcount, 4, 'ATTRIBUTES', 'OCTAHEDRAL', 34962) }),
    TEXCOORD_0: add({ type: 'VEC2', componentType: 5123, normalized: true, count: vcount, bufferView: addStream(bytesOf(quv), vcount, 4, 'ATTRIBUTES', null, 34962) }),
  };
  if (qcol) attributes.COLOR_0 = add({ type: 'VEC4', componentType: 5121, normalized: true, count: vcount, bufferView: addStream(qcol, vcount, 4, 'ATTRIBUTES', null, 34962) });
  attributes.JOINTS_0 = add({ type: 'VEC4', componentType: 5121, count: vcount, bufferView: addStream(qjnt, vcount, 4, 'ATTRIBUTES', null, 34962) });
  attributes.WEIGHTS_0 = add({ type: 'VEC4', componentType: 5121, normalized: true, count: vcount, bufferView: addStream(qwgt, vcount, 4, 'ATTRIBUTES', null, 34962) });
  const aIbm = add({ type: 'MAT4', componentType: 5126, count: jointCount, bufferView: addRaw(bytesOf(qibm)) });
  const animAccessor = animData.map((d) => add({ ...d.accessor, bufferView: addRaw(d.bytes) }));

  const used = new Set([...(json.extensionsUsed || []), 'EXT_meshopt_compression', 'KHR_mesh_quantization']);
  const required = new Set([...(json.extensionsRequired || []), 'EXT_meshopt_compression', 'KHR_mesh_quantization']);
  const out = {
    ...json,
    asset: { generator: 'solo-leveling-portfolio pack-rig (meshoptimizer)', version: '2.0' },
    extensionsUsed: [...used],
    extensionsRequired: [...required],
    accessors,
    bufferViews,
    buffers: [{ byteLength: binLength }, { byteLength: fallbackLength, extensions: { EXT_meshopt_compression: { fallback: true } } }],
    meshes: [{ ...json.meshes[0], primitives: [{ ...prim, attributes, indices: aIndices, mode: 4 }] }],
    skins: [{ ...skin, inverseBindMatrices: aIbm }],
    animations: keptAnimations.map((a) => ({
      name: a.name,
      samplers: a.samplers.map((s) => ({ input: animAccessor[s.input], output: animAccessor[s.output], interpolation: s.interpolation })),
      channels: a.channels,
    })),
  };
  if (imageView !== null) out.images = [{ ...json.images[0], bufferView: imageView }];

  // The GLB: header, JSON chunk (padded with spaces), BIN chunk (padded with zeros).
  const jsonBytes = Buffer.from(JSON.stringify(out), 'utf8');
  const jsonPadded = Buffer.alloc(pad4(jsonBytes.length), 0x20);
  jsonBytes.copy(jsonPadded);
  const binBuf = Buffer.alloc(binLength);
  for (const c of chunks) binBuf.set(c.bytes, c.at);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonPadded.length + 8 + binBuf.length, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonPadded.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBuf.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  writeFileSync(output, Buffer.concat([header, jsonHeader, jsonPadded, binHeader, binBuf]));
  const mb = (n) => (n / 1e6).toFixed(2);
  const size = 12 + 16 + jsonPadded.length + binBuf.length;
  console.log(`${output}: ${vcount} vertices, ${indices.length / 3} triangles, ${jointCount} joints, ${mb(readFileSync(input).length)} MB -> ${mb(size)} MB`);
  console.log(`  positions within ${(posError * 1000).toFixed(3)} mm, weights within ${worstWeight.toFixed(4)}`);
  console.log(`  clips: ${keptAnimations.map((a) => a.name).join(', ')}; ${keptChannels} channels kept, ${dropped} still at rest dropped; ${mb(animData.reduce((n, d) => n + d.bytes.length, 0))} MB of keys`);
  if (imageView !== null) console.log(`  texture ${mb(json.bufferViews[imageIndex].byteLength)} MB (${json.images[0].mimeType}, kept as it is)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
