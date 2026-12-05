#!/usr/bin/env node
/* global process, console, Buffer */
/**
 * Copies named animation clips from one GLB (a Blender export) into another (a shipped, packed
 * model), matching the animated nodes by name. Everything else in the target (meshes, textures,
 * its other clips, its compression) is kept byte for byte; a clip of the same name is replaced.
 * The copied keys are stored uncompressed (a held pose is a few kilobytes).
 *
 *   node scripts/models/graft-clips.mjs TARGET.glb SOURCE.glb OUT.glb guard [more clip names...]
 *       [--drop name]   also remove a clip from the target (repeatable)
 *
 * Used for the dragon's landed pose: guard_pose.py writes the 'guard' clip into a Blender export
 * of public/models/red-dragon.glb, and this puts just that clip back into the shipped file, so its
 * textures are not re-encoded. The replaced clip's old keys stay in the binary, unreferenced.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const drop = [];
const positional = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--drop') drop.push(args[++i]);
  else positional.push(args[i]);
}
const [targetPath, sourcePath, outPath, ...names] = positional;
if (!targetPath || !sourcePath || !outPath || names.length === 0) {
  console.error('usage: node scripts/models/graft-clips.mjs TARGET.glb SOURCE.glb OUT.glb CLIP [CLIP...] [--drop CLIP]');
  process.exit(2);
}

function readGlb(path) {
  const b = readFileSync(path);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error(`${path}: not a GLB`);
  const jsonLength = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLength).toString('utf8'));
  const binAt = 20 + jsonLength;
  const bin = binAt < b.length ? b.subarray(binAt + 8, binAt + 8 + b.readUInt32LE(binAt)) : Buffer.alloc(0);
  return { json, bin };
}

const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

/** An accessor's elements, tightly packed (the source is a plain Blender export: no compression). */
function accessorBytes(glb, index) {
  const a = glb.json.accessors[index];
  const elem = SIZE[a.type] * BYTES[a.componentType];
  if (a.bufferView === undefined || a.sparse) throw new Error(`source accessor ${index}: sparse or empty, not supported`);
  const view = glb.json.bufferViews[a.bufferView];
  if (view.buffer !== 0 || view.extensions) throw new Error(`source accessor ${index}: not in the GLB's own buffer`);
  const stride = view.byteStride ?? elem;
  const out = Buffer.alloc(a.count * elem);
  const base = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  for (let i = 0; i < a.count; i++) glb.bin.copy(out, i * elem, base + i * stride, base + i * stride + elem);
  return out;
}

const target = readGlb(targetPath);
const source = readGlb(sourcePath);
const T = target.json;
const S = source.json;
const own = T.buffers.findIndex((b) => b.uri === undefined && !b.extensions);
if (own < 0) throw new Error('target: no GLB-stored buffer to append to');
if (T.buffers[own].byteLength !== target.bin.length) throw new Error('target: the GLB-stored buffer is not the binary chunk');

const nodeByName = new Map(T.nodes.map((n, i) => [n.name, i]));
const chunks = [target.bin];
let length = target.bin.length;
const append = (bytes) => {
  const pad = (4 - (length % 4)) % 4;
  if (pad) {
    chunks.push(Buffer.alloc(pad));
    length += pad;
  }
  const offset = length;
  chunks.push(bytes);
  length += bytes.length;
  return offset;
};
/** Copies a source accessor (once: inputs are shared by many samplers) into the target. */
const copied = new Map();
const copyAccessor = (index) => {
  if (copied.has(index)) return copied.get(index);
  const a = S.accessors[index];
  const bytes = accessorBytes(source, index);
  const view = T.bufferViews.push({ buffer: own, byteOffset: append(bytes), byteLength: bytes.length }) - 1;
  const accessor = { bufferView: view, componentType: a.componentType, count: a.count, type: a.type };
  if (a.normalized) accessor.normalized = true;
  if (a.min) accessor.min = a.min;
  if (a.max) accessor.max = a.max;
  const out = T.accessors.push(accessor) - 1;
  copied.set(index, out);
  return out;
};

const clipName = (a) => a.name.replace(/^.*\|/, '');
for (const name of drop) {
  const before = T.animations.length;
  T.animations = T.animations.filter((a) => clipName(a) !== name);
  console.log(before > T.animations.length ? `dropped '${name}'` : `no clip '${name}' to drop`);
}
for (const name of names) {
  const clip = S.animations?.find((a) => clipName(a) === name);
  if (!clip) throw new Error(`source has no clip '${name}' (it has: ${(S.animations ?? []).map(clipName).join(', ')})`);
  const samplers = [];
  const channels = [];
  const missing = new Set();
  for (const ch of clip.channels) {
    const nodeName = S.nodes[ch.target.node]?.name;
    const node = nodeByName.get(nodeName);
    if (node === undefined) {
      missing.add(nodeName);
      continue;
    }
    const s = clip.samplers[ch.sampler];
    const sampler = samplers.push({ input: copyAccessor(s.input), output: copyAccessor(s.output), interpolation: s.interpolation ?? 'LINEAR' }) - 1;
    channels.push({ sampler, target: { node, path: ch.target.path } });
  }
  T.animations = T.animations.filter((a) => clipName(a) !== name);
  T.animations.push({ name, channels, samplers });
  console.log(`'${name}': ${channels.length} channels copied${missing.size ? `; ${missing.size} nodes not in the target: ${[...missing].slice(0, 5).join(', ')}` : ''}`);
}

const bin = Buffer.concat(chunks);
const binPadded = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
T.buffers[own].byteLength = binPadded.length;
let jsonBytes = Buffer.from(JSON.stringify(T), 'utf8');
jsonBytes = Buffer.concat([jsonBytes, Buffer.alloc((4 - (jsonBytes.length % 4)) % 4, 0x20)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonBytes.length + 8 + binPadded.length, 8);
const chunk = (type, data) => {
  const h = Buffer.alloc(8);
  h.writeUInt32LE(data.length, 0);
  h.writeUInt32LE(type, 4);
  return Buffer.concat([h, data]);
};
writeFileSync(outPath, Buffer.concat([header, chunk(0x4e4f534a, jsonBytes), chunk(0x004e4942, binPadded)]));
console.log(`wrote ${outPath} (${(readFileSync(outPath).length / 1e6).toFixed(2)} MB)`);
