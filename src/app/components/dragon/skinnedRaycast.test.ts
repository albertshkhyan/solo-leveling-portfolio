import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { skinnedPositions, skinnedRaycast } from './skinnedRaycast';

/**
 * A strip of two quads up a two-bone chain (the top bent over), skinned with the bottom row on the
 * root, the middle shared, the top on the second bone: as a float mesh, and as the packer stores the
 * character (positions as interleaved, normalised 16-bit integers, their scale and offset in the
 * inverse bind matrices; joints and weights as bytes).
 */
function strip(quantised: boolean, side: THREE.Side = THREE.FrontSide) {
  const metres = [-0.5, 0, 0.1, 0.5, 0, 0.1, -0.5, 1, 0, 0.5, 1, 0, -0.5, 2, -0.1, 0.5, 2, -0.1];
  const joints = [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  const weights = [1, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.5, 0, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex([0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4]);
  const centre = new THREE.Vector3(0, 1, 0);
  const scale = 1.2;
  if (quantised) {
    const q = new Int16Array(6 * 4);
    for (let i = 0; i < 6; i++)
      for (let k = 0; k < 3; k++) q[i * 4 + k] = Math.round(((metres[i * 3 + k] - centre.getComponent(k)) / scale) * 32767);
    geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(q, 4), 3, 0, true));
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(joints), 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(weights.map((w) => Math.round(w * 255))), 4, true));
  } else {
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(metres), 3));
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(joints), 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(weights), 4));
  }
  const root = new THREE.Bone();
  const tip = new THREE.Bone();
  tip.position.y = 1;
  root.add(tip);
  const dequantise = new THREE.Matrix4().compose(centre, new THREE.Quaternion(), new THREE.Vector3(scale, scale, scale));
  const inverses = [new THREE.Matrix4(), new THREE.Matrix4().makeTranslation(0, -1, 0)];
  if (quantised) inverses.forEach((m) => m.multiply(dequantise));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial({ side }));
  const group = new THREE.Group();
  group.add(mesh, root);
  group.position.set(0.3, -0.2, 0.5);
  group.rotation.y = 0.4;
  group.scale.setScalar(1.7);
  mesh.bind(new THREE.Skeleton([root, tip], inverses), new THREE.Matrix4());
  tip.rotation.x = -0.6; // the top bent toward the viewer
  root.rotation.z = 0.1;
  group.updateMatrixWorld(true);
  return mesh;
}

function nearest(mesh: THREE.SkinnedMesh, raycaster: THREE.Raycaster, raycast: THREE.Object3D['raycast']) {
  const hits: THREE.Intersection[] = [];
  raycast.call(mesh, raycaster, hits);
  hits.sort((a, b) => a.distance - b.distance);
  return hits[0]?.distance ?? null;
}

describe('skinnedRaycast', () => {
  for (const quantised of [false, true]) {
    it(`finds what three.js finds, where it finds it (${quantised ? 'packed' : 'float'} mesh)`, () => {
      const mesh = strip(quantised);
      const builtIn = THREE.SkinnedMesh.prototype.raycast;
      let hits = 0;
      for (let ix = -6; ix <= 6; ix++)
        for (let iy = -2; iy <= 9; iy++) {
          const from = new THREE.Vector3(ix * 0.15, iy * 0.45, 8);
          const raycaster = new THREE.Raycaster(from, new THREE.Vector3(0.02, 0.03, -1).normalize());
          const theirs = nearest(mesh, raycaster, builtIn);
          const ours = nearest(mesh, raycaster, skinnedRaycast);
          if (theirs === null) expect(ours).toBeNull();
          else {
            hits++;
            expect(ours).not.toBeNull();
            expect(ours!).toBeCloseTo(theirs, 3);
          }
        }
      expect(hits).toBeGreaterThan(20);
    });
  }

  it('skins every vertex where three.js puts it', () => {
    const mesh = strip(true);
    const world = skinnedPositions(mesh);
    const v = new THREE.Vector3();
    for (let i = 0; i < 6; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      expect(world[i * 3]).toBeCloseTo(v.x, 4);
      expect(world[i * 3 + 1]).toBeCloseTo(v.y, 4);
      expect(world[i * 3 + 2]).toBeCloseTo(v.z, 4);
    }
  });

  it('sees only the faces its material draws', () => {
    const toward = new THREE.Raycaster(new THREE.Vector3(0.3, 0.6, 8), new THREE.Vector3(0, 0, -1));
    const away = new THREE.Raycaster(new THREE.Vector3(0.3, 0.6, -8), new THREE.Vector3(0, 0, 1));
    expect(nearest(strip(false), toward, skinnedRaycast)).not.toBeNull();
    expect(nearest(strip(false), away, skinnedRaycast)).toBeNull();
    expect(nearest(strip(false, THREE.BackSide), away, skinnedRaycast)).not.toBeNull();
    expect(nearest(strip(false, THREE.DoubleSide), away, skinnedRaycast)).not.toBeNull();
  });
});
