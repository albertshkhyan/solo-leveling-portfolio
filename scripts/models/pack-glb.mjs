#!/usr/bin/env node
/* global process, console, Buffer */
/**
 * Packs a still model exported by Blender (a GLB: one mesh, one material and its textures) the way
 * the website's models are packed: positions quantised to 16 bits, normals to 8 (octahedral),
 * texture coordinates to 16, colours to 8 (KHR_mesh_quantization), the vertices reordered for the
 * cache, and everything Meshopt-compressed (EXT_meshopt_compression) with the project's own
 * meshoptimizer. The textures are kept as they are (WebP from Blender: EXT_texture_webp), and the
 * material as Blender wrote it (a figure's base colour; a device's base colour, metal and
 * roughness, and normal maps). What gltf-transform's `meshopt` step does, without a network install.
 *
 *   node scripts/models/pack-glb.mjs IN.glb OUT.glb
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
  console.error('usage: node scripts/models/pack-glb.mjs IN.glb OUT.glb');
  process.exit(2);
}

const COMPONENT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function readGlb(path) {
  const buf = readFileSync(path);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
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

/** An accessor's values as floats (normalised integers scaled to 0..1 / -1..1), tightly packed. */
function readAccessor(json, bin, index) {
  const acc = json.accessors[index];
  const view = json.bufferViews[acc.bufferView];
  const Type = COMPONENT[acc.componentType];
  const n = SIZE[acc.type];
  const stride = view.byteStride || Type.BYTES_PER_ELEMENT * n;
  const base = (view.byteOffset || 0) + (acc.byteOffset || 0);
  const out = new Float32Array(acc.count * n);
  const norm = acc.normalized ? (Type === Int8Array ? 127 : Type === Uint8Array ? 255 : Type === Int16Array ? 32767 : Type === Uint16Array ? 65535 : 1) : 1;
  for (let i = 0; i < acc.count; i++) {
    const at = bin.byteOffset + base + i * stride;
    const row = new Type(bin.buffer.slice(at, at + Type.BYTES_PER_ELEMENT * n));
    for (let k = 0; k < n; k++) out[i * n + k] = row[k] / norm;
  }
  return { data: out, count: acc.count, size: n };
}

function readIndices(json, bin, index) {
  const acc = json.accessors[index];
  const view = json.bufferViews[acc.bufferView];
  const Type = COMPONENT[acc.componentType];
  const at = bin.byteOffset + (view.byteOffset || 0) + (acc.byteOffset || 0);
  return Uint32Array.from(new Type(bin.buffer.slice(at, at + acc.count * Type.BYTES_PER_ELEMENT)));
}

function readImage(json, bin, index) {
  const img = json.images[index];
  const view = json.bufferViews[img.bufferView];
  const at = (view.byteOffset || 0);
  return { bytes: bin.subarray(at, at + view.byteLength), mimeType: img.mimeType, name: img.name };
}

const pad4 = (n) => (n + 3) & ~3;

async function main() {
  await MeshoptEncoder.ready;
  const { json, bin } = readGlb(input);
  const mesh = json.meshes[0];
  if (json.meshes.length !== 1 || mesh.primitives.length !== 1) throw new Error('expected one mesh with one primitive');
  const prim = mesh.primitives[0];
  const A = prim.attributes;
  const position = readAccessor(json, bin, A.POSITION);
  const normal = readAccessor(json, bin, A.NORMAL);
  const uv = readAccessor(json, bin, A.TEXCOORD_0);
  const color = A.COLOR_0 !== undefined ? readAccessor(json, bin, A.COLOR_0) : null;
  let indices = readIndices(json, bin, prim.indices);
  const count = position.count;

  // Reorder the vertices for the cache: `remap` says where each old vertex goes, and `indices` is
  // rewritten in place to the new numbering (reorderMesh does that itself).
  const [remap, unique] = MeshoptEncoder.reorderMesh(indices, true, true);
  if (unique !== count) console.warn(`reorder: ${unique} of ${count} vertices referenced`);
  const reorder = (src, size) => {
    const out = new Float32Array(unique * size);
    for (let i = 0; i < count; i++) {
      const j = remap[i];
      if (j === 0xffffffff) continue;
      for (let k = 0; k < size; k++) out[j * size + k] = src[i * size + k];
    }
    return out;
  };
  const pos = reorder(position.data, 3);
  const nor = reorder(normal.data, 3);
  const tex = reorder(uv.data, 2);
  const col = color ? reorder(color.data, color.size) : null;
  const vcount = unique;

  // Positions: 16-bit, centred and scaled to fill the range; the node carries the transform back.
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
  for (let i = 0; i < vcount; i++)
    for (let k = 0; k < 3; k++) {
      const q = Math.max(-32767, Math.min(32767, Math.round(((pos[i * 3 + k] - centre[k]) / scale) * 32767)));
      qpos[i * 4 + k] = q;
      qmin[k] = Math.min(qmin[k], q);
      qmax[k] = Math.max(qmax[k], q);
    }

  // Normals: octahedral 8-bit (the decoder's filter unpacks them to signed bytes, xyz + pad).
  const nor4 = new Float32Array(vcount * 4);
  for (let i = 0; i < vcount; i++) {
    const x = nor[i * 3], y = nor[i * 3 + 1], z = nor[i * 3 + 2];
    const l = Math.hypot(x, y, z) || 1;
    nor4.set([x / l, y / l, z / l, 0], i * 4);
  }
  const qnor = MeshoptEncoder.encodeFilterOct(nor4, vcount, 4, 8);

  // Texture coordinates: unsigned 16-bit where they fit 0..1, else floats.
  let uvInRange = true;
  for (let i = 0; i < vcount * 2; i++) if (tex[i] < 0 || tex[i] > 1) uvInRange = false;
  let quv, uvType, uvStride;
  if (uvInRange) {
    quv = new Uint16Array(vcount * 2);
    for (let i = 0; i < vcount * 2; i++) quv[i] = Math.round(tex[i] * 65535);
    uvType = 5123;
    uvStride = 4;
  } else {
    quv = tex;
    uvType = 5126;
    uvStride = 8;
  }

  // Colours: unsigned 8-bit RGBA (the alpha carries the wind's weights).
  let qcol = null;
  if (col) {
    qcol = new Uint8Array(vcount * 4);
    for (let i = 0; i < vcount; i++)
      for (let k = 0; k < 4; k++) qcol[i * 4 + k] = Math.round(Math.max(0, Math.min(1, color.size === 4 || k < 3 ? col[i * color.size + k] : 1)) * 255);
  }

  // Indices: 32-bit (the decoder wants the stride it was encoded with), already renumbered.
  const idx = indices;

  // Compress each stream.
  const streams = [];
  const compressed = [];
  const images = (json.images ?? []).map((_, i) => readImage(json, bin, i));
  let binLength = 0;
  const bufferViews = [];
  for (const image of images) {
    bufferViews.push({ buffer: 0, byteOffset: binLength, byteLength: image.bytes.length });
    compressed.push(image.bytes);
    binLength += pad4(image.bytes.length);
  }
  let fallbackOffset = 0;
  const addStream = (bytes, count, stride, mode, filter, target, withStride) => {
    const data = mode === 'TRIANGLES' ? MeshoptEncoder.encodeIndexBuffer(bytes, count, stride) : MeshoptEncoder.encodeVertexBuffer(bytes, count, stride);
    const view = {
      buffer: 1,
      byteOffset: fallbackOffset,
      byteLength: count * stride,
      target,
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: binLength, byteLength: data.length, mode, byteStride: stride, count } },
    };
    if (withStride) view.byteStride = stride;
    if (filter) view.extensions.EXT_meshopt_compression.filter = filter;
    fallbackOffset += count * stride;
    binLength += pad4(data.length);
    compressed.push(data);
    bufferViews.push(view);
    streams.push(view);
    return bufferViews.length - 1;
  };
  const bytesOf = (typed) => new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
  const vIndices = addStream(bytesOf(idx), idx.length, 4, 'TRIANGLES', null, 34963, false);
  const vNormal = addStream(qnor, vcount, 4, 'ATTRIBUTES', 'OCTAHEDRAL', 34962, true);
  const vPosition = addStream(bytesOf(qpos), vcount, 8, 'ATTRIBUTES', null, 34962, true);
  const vUv = addStream(bytesOf(quv), vcount, uvStride, 'ATTRIBUTES', null, 34962, true);
  const vColor = qcol ? addStream(qcol, vcount, 4, 'ATTRIBUTES', null, 34962, true) : -1;

  const accessors = [
    { type: 'SCALAR', componentType: 5125, count: idx.length, normalized: false, byteOffset: 0, bufferView: vIndices },
    { type: 'VEC3', componentType: 5120, count: vcount, normalized: true, byteOffset: 0, bufferView: vNormal },
    { type: 'VEC3', componentType: 5122, count: vcount, max: qmax, min: qmin, normalized: true, byteOffset: 0, bufferView: vPosition },
    { type: 'VEC2', componentType: uvType, count: vcount, normalized: uvType !== 5126, byteOffset: 0, bufferView: vUv },
  ];
  const attributes = { NORMAL: 1, POSITION: 2, TEXCOORD_0: 3 };
  if (qcol) {
    accessors.push({ type: 'VEC4', componentType: 5121, count: vcount, normalized: true, byteOffset: 0, bufferView: vColor });
    attributes.COLOR_0 = 4;
  }

  const name = json.nodes?.[0]?.name || mesh.name || 'mesh';
  const material = json.materials?.[prim.material ?? 0] ?? { name: 'Material_0' };
  delete material.extras;
  const webp = images.some((image) => image.mimeType === 'image/webp');
  // The material's own extensions (KHR_materials_*), as Blender declared them.
  const materialExtensions = (json.extensionsUsed ?? []).filter((e) => e.startsWith('KHR_materials_'));
  const out = {
    asset: { generator: 'solo-leveling-portfolio pack-glb (meshoptimizer)', version: '2.0' },
    extensionsUsed: ['EXT_meshopt_compression', 'KHR_mesh_quantization', ...(webp ? ['EXT_texture_webp'] : []), ...materialExtensions],
    extensionsRequired: ['EXT_meshopt_compression', 'KHR_mesh_quantization', ...(webp ? ['EXT_texture_webp'] : [])],
    accessors,
    bufferViews,
    buffers: [{ byteLength: binLength }, { byteLength: fallbackOffset, extensions: { EXT_meshopt_compression: { fallback: true } } }],
    materials: [material],
    meshes: [{ name, primitives: [{ attributes, mode: 4, material: 0, indices: 0 }] }],
    nodes: [{ name, translation: centre, scale: [scale, scale, scale], mesh: 0 }],
    scene: 0,
    scenes: [{ name: 'Scene', nodes: [0] }],
  };
  if (images.length) {
    out.images = images.map((image, i) => ({ name: image.name || `${name}-${i}`, mimeType: image.mimeType, bufferView: i }));
    out.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
    // Each texture as Blender wrote it (the material refers to them by number), on the one sampler.
    const textures = json.textures?.length ? json.textures : [{ source: 0 }];
    out.textures = textures.map((t) => {
      const source = t.source ?? t.extensions?.EXT_texture_webp?.source ?? 0;
      return images[source].mimeType === 'image/webp' ? { sampler: 0, extensions: { EXT_texture_webp: { source } } } : { sampler: 0, source };
    });
    if (!json.textures?.length) material.pbrMetallicRoughness = { ...(material.pbrMetallicRoughness || {}), baseColorTexture: { index: 0 } };
  }

  // The GLB: header, JSON chunk (padded with spaces), BIN chunk (padded with zeros).
  const jsonBytes = Buffer.from(JSON.stringify(out), 'utf8');
  const jsonPadded = Buffer.alloc(pad4(jsonBytes.length), 0x20);
  jsonBytes.copy(jsonPadded);
  const binBuf = Buffer.alloc(binLength);
  let at = 0;
  for (const chunk of compressed) {
    binBuf.set(chunk, at);
    at += pad4(chunk.length);
  }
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
  console.log(`${output}: ${vcount} vertices, ${idx.length / 3} triangles, ${mb(readFileSync(input).length)} MB -> ${mb(12 + 16 + jsonPadded.length + binBuf.length)} MB`);
  for (const s of streams) {
    const e = s.extensions.EXT_meshopt_compression;
    console.log(`  ${e.mode}${e.filter ? '/' + e.filter : ''} x${e.count}: ${mb(s.byteLength)} -> ${mb(e.byteLength)} MB`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
