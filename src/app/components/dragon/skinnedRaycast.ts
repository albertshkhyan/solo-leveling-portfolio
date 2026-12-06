import * as THREE from 'three';

/**
 * A quicker raycast for a skinned mesh, in its pose as last drawn: what three.js's own does, but
 * each vertex is skinned once (three.js skins the three corners of every triangle in turn: several
 * times as much work), from the skeleton's bone matrices, and the triangles are tested in a plain
 * loop. It honours the material's side, and reports only the nearest hit, which is all a pick needs.
 * For the character's clicks (the army's picker, DragonScene's hitTest): his body is over 170,000
 * triangles. Install it with `mesh.raycast = skinnedRaycast`.
 */

interface Stream {
  array: ArrayLike<number>;
  stride: number;
  offset: number;
  /** Multiplies the stored integers back to their values (1 for floats). */
  scale: number;
  signed: boolean;
}

function stream(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Stream {
  const interleaved = (attribute as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute === true;
  const array = interleaved ? (attribute as THREE.InterleavedBufferAttribute).data.array : (attribute as THREE.BufferAttribute).array;
  const max =
    array instanceof Int8Array ? 127 : array instanceof Uint8Array ? 255 : array instanceof Int16Array ? 32767 : array instanceof Uint16Array ? 65535 : 1;
  return {
    array,
    stride: interleaved ? (attribute as THREE.InterleavedBufferAttribute).data.stride : attribute.itemSize,
    offset: interleaved ? (attribute as THREE.InterleavedBufferAttribute).offset : 0,
    scale: attribute.normalized ? 1 / max : 1,
    signed: array instanceof Int8Array || array instanceof Int16Array,
  };
}

/** The skinned positions in world space, per mesh, reused from pick to pick. */
const WORLD = new WeakMap<THREE.SkinnedMesh, Float32Array>();
const _sphere = new THREE.Sphere();
const _toWorld = new THREE.Matrix4();

/** Every vertex of `mesh` where its skeleton puts it, in world space. */
export function skinnedPositions(mesh: THREE.SkinnedMesh): Float32Array {
  const geometry = mesh.geometry;
  const position = stream(geometry.attributes.position);
  const joints = stream(geometry.attributes.skinIndex);
  const weights = stream(geometry.attributes.skinWeight);
  const count = geometry.attributes.position.count;
  let out = WORLD.get(mesh);
  if (!out || out.length !== count * 3) {
    out = new Float32Array(count * 3);
    WORLD.set(mesh, out);
  }
  mesh.skeleton.update();
  const B = mesh.skeleton.boneMatrices!;
  const bind = mesh.bindMatrix.elements;
  // After the bones, back to the mesh (bindMatrixInverse) and out to the world: nothing at all for
  // a mesh bound as glTF binds it (attached), but any other binding is honoured too.
  const T = _toWorld.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse).elements;
  const P = position.array;
  const J = joints.array;
  const W = weights.array;
  for (let i = 0; i < count; i++) {
    const p = position.offset + i * position.stride;
    let x = P[p] * position.scale;
    let y = P[p + 1] * position.scale;
    let z = P[p + 2] * position.scale;
    if (position.signed && position.scale !== 1) {
      x = Math.max(x, -1);
      y = Math.max(y, -1);
      z = Math.max(z, -1);
    }
    const bx = bind[0] * x + bind[4] * y + bind[8] * z + bind[12];
    const by = bind[1] * x + bind[5] * y + bind[9] * z + bind[13];
    const bz = bind[2] * x + bind[6] * y + bind[10] * z + bind[14];
    let sx = 0;
    let sy = 0;
    let sz = 0;
    const jo = joints.offset + i * joints.stride;
    const wo = weights.offset + i * weights.stride;
    for (let k = 0; k < 4; k++) {
      const w = W[wo + k] * weights.scale;
      if (w === 0) continue;
      const m = J[jo + k] * 16;
      sx += w * (B[m] * bx + B[m + 4] * by + B[m + 8] * bz + B[m + 12]);
      sy += w * (B[m + 1] * bx + B[m + 5] * by + B[m + 9] * bz + B[m + 13]);
      sz += w * (B[m + 2] * bx + B[m + 6] * by + B[m + 10] * bz + B[m + 14]);
    }
    out[i * 3] = T[0] * sx + T[4] * sy + T[8] * sz + T[12];
    out[i * 3 + 1] = T[1] * sx + T[5] * sy + T[9] * sz + T[13];
    out[i * 3 + 2] = T[2] * sx + T[6] * sy + T[10] * sz + T[14];
  }
  return out;
}

export function skinnedRaycast(this: THREE.SkinnedMesh, raycaster: THREE.Raycaster, intersects: THREE.Intersection[]): void {
  const material = this.material as THREE.Material | THREE.Material[] | undefined;
  if (material === undefined) return;
  const side = Array.isArray(material) ? THREE.DoubleSide : material.side;
  if (this.boundingSphere === null) this.computeBoundingSphere();
  _sphere.copy(this.boundingSphere!).applyMatrix4(this.matrixWorld);
  const ray = raycaster.ray;
  if (!ray.intersectsSphere(_sphere)) return;

  const world = skinnedPositions(this);
  const index = this.geometry.index?.array ?? null;
  const count = index ? index.length : this.geometry.attributes.position.count;
  const ox = ray.origin.x;
  const oy = ray.origin.y;
  const oz = ray.origin.z;
  const dx = ray.direction.x;
  const dy = ray.direction.y;
  const dz = ray.direction.z;
  let best = Infinity;
  let bestFace = -1;
  for (let t = 0; t < count; t += 3) {
    const a = (index ? index[t] : t) * 3;
    const b = (index ? index[t + 1] : t + 1) * 3;
    const c = (index ? index[t + 2] : t + 2) * 3;
    const ax = world[a];
    const ay = world[a + 1];
    const az = world[a + 2];
    const e1x = world[b] - ax;
    const e1y = world[b + 1] - ay;
    const e1z = world[b + 2] - az;
    const e2x = world[c] - ax;
    const e2y = world[c + 1] - ay;
    const e2z = world[c + 2] - az;
    // Möller–Trumbore. det > 0: the triangle's front (counter-clockwise) faces the ray.
    const px = dy * e2z - dz * e2y;
    const py = dz * e2x - dx * e2z;
    const pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (side === THREE.FrontSide ? det <= 1e-12 : side === THREE.BackSide ? det >= -1e-12 : Math.abs(det) <= 1e-12) continue;
    const inv = 1 / det;
    const sx = ox - ax;
    const sy = oy - ay;
    const sz = oz - az;
    const u = (sx * px + sy * py + sz * pz) * inv;
    if (u < 0 || u > 1) continue;
    const qx = sy * e1z - sz * e1y;
    const qy = sz * e1x - sx * e1z;
    const qz = sx * e1y - sy * e1x;
    const v = (dx * qx + dy * qy + dz * qz) * inv;
    if (v < 0 || u + v > 1) continue;
    const distance = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (distance < raycaster.near || distance > raycaster.far || distance >= best) continue;
    best = distance;
    bestFace = t / 3;
  }
  if (bestFace < 0) return;
  intersects.push({ distance: best, point: ray.at(best, new THREE.Vector3()), object: this, faceIndex: bestFace, face: null });
}
