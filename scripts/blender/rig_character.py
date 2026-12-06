"""
Makes the hero's character one rigged model: the standing model's mesh with a skeleton, and the clips
the website plays (Idle_Loop, Idle_To_Arise, Arise_Loop, Arise_To_System, System_Loop, System_To_Idle).
It replaces showing a second model for ARISE: he moves into each pose on his own skeleton.

  blender -b --factory-startup --python scripts/blender/rig_character.py -- STANDING.glb ARISE.glb OUT_DIR [review] [surgery] [poster]
  node scripts/models/pack-rig.mjs OUT_DIR/jinwoo.glb public/models/jinwoo-rig.glb

STANDING  the standing model as stand_pose.py writes it (its OUT_DIR/jinwoo.glb), or sources/models/jinwoo.glb.
ARISE     the ARISE pose (sources/models/jinwoo-arise.glb, from pose.py): only its left hand is used, and
          its pose is the one his ARISE recreates.

Why the mesh needs work first (audit_character.py measures it): the standing model is one fused
surface. His left upper arm is joined to the coat's side by a thin neck of surface from the armpit to
the shoulder, his forearm runs into the coat's pocket and is fused with it there, and inside the
pocket there is no hand at all. So, before rigging:

  1. the dagger's tip and the coat's hem are cut free of the coat and the trousers, as in the summon
     scene (summon_scene.free_parts);
  2. the neck between his left upper arm and the coat is cut through (a plane through its narrowest
     points, slice by slice), and each side is closed: the sleeve's inner side, and the coat's side;
  3. his forearm is cut off just before it touches the pocket; the pocket's hole is closed;
  4. a hand is grafted on: the ARISE model's open left hand (five free fingers), scaled to a hand of
     his size, carried on a short new length of forearm to where his wrist is. It is placed so that
     in the ARISE pose it is exactly where the ARISE model's hand is.

Then the skeleton (summon_scene's for the body, the left arm from the mesh, two forearm twist bones,
three bones in each finger), the weights (bone heat, then rules: the arm moves apart from the coat, the hand
by its finger bones, the dagger rigid in his right hand), the poses and the clips.

Writes OUT_DIR/jinwoo.glb (skinned, uncompressed: pack-rig.mjs quantises and compresses it for the
website), with `review` renders of the poses and close-ups in the website's look to OUT_DIR/review/,
with `surgery` also of the surgery, and with `poster` the website's poster, OUT_DIR/jinwoo-poster.png:
his first frame there (Idle_Loop at 0 s), so the live model takes over from it in the same pose. The
log ends with the PALM line for HERO.character.system (where his palm is at rest, and the way it
faces), and with `poster` the FITS line: the poster's window fitted round him, against the page's
(POSTER_FRAME, kept).
Coordinates: metres, Blender's axes (x his left, -y toward the viewer, z up), feet on z = 0.
"""
import bmesh, bpy, math, os, sys
import numpy as np
from collections import defaultdict
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

sys.dont_write_bytecode = True   # no __pycache__ beside the scripts
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import summon_scene as SS   # noqa: E402  (its cuts and weight rules; it runs nothing on import)
import wanderer as WD       # noqa: E402  (its crease ink and the website's look; nor does it)

# ----------------------------------------------------------------------------- the surgery
NECK_Z = (1.26, 1.49)       # where to look for the neck between his left upper arm and the coat
NECK_STEP = 0.004           # metres between the slices
NECK_MAX = 0.105            # a pinch wider than this is the shoulder, not the neck
LOBE = (0.14, 0.62)         # the arm's part of a slice: at least, at most (metres of contour)
CUT_REACH = 0.022           # the cut reaches this far around the neck's narrowest line
CAP_GAP = 0.0005            # the two closed sides are kept this far apart (they touch at rest)
FOREARM_BOX = ((0.0, 0.25), (-0.32, -0.05), (0.90, 1.20))   # x, y, z: where his bare left forearm is
FOREARM_SPARE = 0.006       # the forearm is cut this far before it first touches the pocket
FUSE_R = 0.046              # beyond the cut, what lies this close to the forearm's axis goes with it
FUSE_END = 0.012            # ... up to this far past where its skin ends (into the pocket)
HAND_LENGTH = 0.19          # the hand's cut (just short of the wrist) to its farthest fingertip, metres
FOREARM_LENGTH = 0.255      # elbow to wrist (metres)
ELBOW_T = -0.125            # the elbow, on his forearm's axis: metres from the middle of its bare skin
ARISE_ARM_Y = (-0.45, -0.80)                 # the ARISE sleeve's straight run (y), where its forearm's axis is measured
ARISE_ARM_BOX = ((-0.20, 0.06), (1.38, 1.65))   # x, z: where that sleeve is
WRIST_SKIN = 0.95           # the ARISE hand begins where a ring round its wrist is this much skin ...
WRIST_PAST = 0.002          # ... and is cut this far past that (the ARISE model's metres)
WRIST_IN = 0.012            # the wrist's pivot lies this far into the hand from the cut (metres, life size)
HAND_TWIST = 90.0           # degrees of supination the hand is grafted with, from its ARISE turn: half way
                            # to palm up, so neither ARISE nor the System turns the forearm more than 90
STRIP_ROWS = (128, 192, 256)   # texture rows added for the hand's own pixels: the first that fits
STRIP_PAD = 3               # texels kept round each of the hand's UV islands
LOFT_STEP = 0.012           # metres between the rings of the new forearm
LOFT_POINTS = 48            # points round each of them

SKIN_MIN, SKIN_G, SKIN_B = 0.55, (0.78, 0.96), (0.62, 0.90)   # as audit_character.py


def log(*a):
    print(*a, flush=True)


# ----------------------------------------------------------------------------- loading
def import_mesh(path, name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o != ob and o.name in bpy.data.objects:
            bpy.data.objects.remove(o)
    ob.name = ob.data.name = name
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)   # UV seams split the surface
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    log('LOADED', name, len(ob.data.vertices), 'vertices', len(ob.data.polygons), 'faces')
    return ob


def texture(ob):
    """The base colour image, and its pixels as stored (sRGB), (h, w, 4)."""
    img = next(n.image for m in ob.data.materials for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image)
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    return img, px.reshape(h, w, 4)


def sample(px, uv):
    h, w = px.shape[:2]
    x = np.clip((uv[:, 0] % 1.0) * w, 0, w - 1).astype(int)
    y = np.clip((uv[:, 1] % 1.0) * h, 0, h - 1).astype(int)
    return px[y, x, :3]


def skin_mask(c):
    r = np.maximum(c[:, 0], 1e-3)
    g, b = c[:, 1] / r, c[:, 2] / r
    return (c[:, 0] > SKIN_MIN) & (g > SKIN_G[0]) & (g < SKIN_G[1]) & (b > SKIN_B[0]) & (b < SKIN_B[1]) & (c[:, 1] > c[:, 2])


def colour_layer(bm):
    """The colour attribute the website reads as COLOR_0 (ink in RGB, the wind's weight in alpha), as
    (layer, per-vertex?)."""
    for layers, per_vertex in ((bm.verts.layers.float_color, True), (bm.verts.layers.color, True),
                               (bm.loops.layers.float_color, False), (bm.loops.layers.color, False)):
        if len(layers):
            return layers.active or layers[0], per_vertex
    raise RuntimeError('no colour attribute')


def bm_arrays(bm):
    fresh(bm)
    co = np.array([v.co[:] for v in bm.verts])
    tri = np.array([[v.index for v in f.verts] for f in bm.faces if len(f.verts) == 3])
    return co, tri


def fresh(bm):
    """Index tables brought up to date (they go stale as geometry is added or removed)."""
    for seq in (bm.verts, bm.edges, bm.faces):
        seq.index_update()
        seq.ensure_lookup_table()


def face_skin(bm, px):
    """Per face: is the texture skin there (sampled at the middle of its UVs)."""
    fresh(bm)
    uvl = bm.loops.layers.uv.active
    uv = np.array([np.mean([l[uvl].uv[:] for l in f.loops], axis=0) for f in bm.faces])
    return skin_mask(sample(px, uv)), uv


# ----------------------------------------------------------------------------- slices
def slice_loops(co, tri, axis, at, tris=None, field=None):
    """The surface cut where co[axis] (or `field`, a value per vertex) = at, as polylines of points in
    space: (points, edge keys, closed) each, longest first. `tris`, if given, limits it to those
    triangles (a mask)."""
    f = co[:, axis] if field is None else field
    T = tri if tris is None else tri[tris]
    d = f[T] - at
    above = d > 0
    cross = above.any(1) & ~above.all(1)
    pts, segs = {}, []
    for t in np.nonzero(cross)[0]:
        ks = []
        for a, b in ((0, 1), (1, 2), (2, 0)):
            if above[t, a] != above[t, b]:
                va, vb = T[t, a], T[t, b]
                k = (min(va, vb), max(va, vb))
                if k not in pts:
                    da, db = f[va] - at, f[vb] - at
                    pts[k] = co[va] + da / (da - db) * (co[vb] - co[va])
                ks.append(k)
        if len(ks) == 2:
            segs.append(ks)
    adj = defaultdict(list)
    for i, (a, b) in enumerate(segs):
        adj[a].append(i)
        adj[b].append(i)
    used, loops = set(), []
    for i in range(len(segs)):
        if i in used:
            continue
        used.add(i)
        chain = list(segs[i])
        closed = False
        while True:
            nxt = [j for j in adj[chain[-1]] if j not in used]
            if not nxt:
                closed = chain[0] in [k for j in adj[chain[-1]] for k in segs[j]] and len(chain) > 2
                break
            used.add(nxt[0])
            a, b = segs[nxt[0]]
            k = b if a == chain[-1] else a
            if k == chain[0]:
                closed = True
                break
            chain.append(k)
        loops.append((np.array([pts[k] for k in chain]), chain, closed))
    loops.sort(key=lambda L: -arc(L[0])[-1])
    return loops


def arc(P):
    """Cumulative length along a closed polyline: arc[i] to point i, arc[-1] the whole."""
    seg = np.linalg.norm(np.roll(P, -1, 0) - P, axis=1)
    return np.concatenate([[0.0], np.cumsum(seg)])


def pinch(P):
    """The neck of the arm's lobe on a slice of torso and arm: the two points (one either side of the
    arm's outermost point) closest together whose stretch of contour round the arm is a limb's.
    Returns (i, j, chord, lobe length) or None."""
    n = len(P)
    s = arc(P)
    total = s[-1]
    k = int(np.argmax(P[:, 0]))
    rel = (s[:n] - s[k] + total / 2) % total - total / 2
    before = np.nonzero((rel < -0.02) & (rel > -LOBE[1] / 2 - 0.05))[0]
    after = np.nonzero((rel > 0.02) & (rel < LOBE[1] / 2 + 0.05))[0]
    if not len(before) or not len(after):
        return None
    D = np.linalg.norm(P[before][:, None] - P[after][None], axis=2)
    L = rel[after][None] - rel[before][:, None]
    D[(L < LOBE[0]) | (L > LOBE[1])] = np.inf
    i, j = np.unravel_index(np.argmin(D), D.shape)
    if not np.isfinite(D[i, j]):
        return None
    return int(before[i]), int(after[j]), float(D[i, j]), float(L[i, j])


def neck_points(co, tri):
    """Down his left side: where the upper arm's lobe is joined to the coat, slice by slice. Returns the
    pinch points (front, back) per height, and the heights the arm is a loop of its own."""
    rows, free = [], []
    for z in np.arange(NECK_Z[0], NECK_Z[1], NECK_STEP):
        loops = slice_loops(co, tri, 2, float(z))
        torso = next((P for P, _, _ in loops if P[:, 0].min() < SS_BODY_X < P[:, 0].max()), None)
        if torso is None:
            continue
        tx = torso[:, 0].max()
        arm = [P for P, _, _ in loops if P[:, 0].min() > tx - 0.005 and LOBE[0] * 0.5 < arc(P)[-1] < LOBE[1]]
        if arm:
            free.append(float(z))
            continue
        p = pinch(torso)
        if p is None:
            continue
        i, j, chord, lobe = p
        a, b = torso[i], torso[j]
        front, back = (a, b) if a[1] < b[1] else (b, a)
        rows.append((float(z), front, back, chord, lobe))
    return rows, free


SS_BODY_X = -0.111   # the line between his soles (pose.py STAND_SOLES)


def fit_plane(points):
    c = points.mean(0)
    _, _, vt = np.linalg.svd(points - c)
    n = vt[2]
    if n[0] < 0:      # pointing out to his left, toward the arm
        n = -n
    return c, n


# ----------------------------------------------------------------------------- 2. the upper arm
def free_upper_arm(bm, px, navy):
    """Cuts the neck between his left upper arm and the coat, and closes both sides. Returns the cut's
    plane and the neck's top (where the arm stays joined to the shoulder) for the weights."""
    co, tri = bm_arrays(bm)
    rows, free = neck_points(co, tri)
    for z, f, b, chord, lobe in rows:
        log(f'  neck z {z:.3f}: chord {chord * 100:4.1f} cm  lobe {lobe:.3f} m  front {f.round(3)}  back {b.round(3)}')
    log('  arm free at', [round(z, 3) for z in free[-4:]], '...')
    neck = [r for r in rows if r[3] < NECK_MAX and r[4] > LOBE[0] + 0.005]
    # the neck runs up from where the arm last is a loop of its own, without a break
    z_free = max([z for z in free if z < 1.4], default=NECK_Z[0])
    neck = [r for r in neck if r[0] > z_free]
    top = z_free
    for r in neck:
        if r[0] - top > NECK_STEP * 2.5:
            break
        top = r[0]
    neck = [r for r in neck if r[0] <= top]
    if len(neck) < 5:
        raise RuntimeError(f'no neck found between {NECK_Z}')
    pts = np.array([p for r in neck for p in (r[1], r[2])])
    plane_co, plane_no = fit_plane(pts)
    resid = np.abs((pts - plane_co) @ plane_no)
    log(f'NECK z {z_free:.3f}..{top:.3f}: {len(neck)} slices, chord {min(r[3] for r in neck) * 100:.1f}..'
        f'{max(r[3] for r in neck) * 100:.1f} cm; plane at {plane_co.round(3)} facing {plane_no.round(3)}, '
        f'points off it by {resid.max() * 1000:.1f} mm at most')

    # The faces around the neck's narrowest line, slice by slice: those the plane may cut.
    zs = np.array([r[0] for r in neck])
    fr = np.array([r[1] for r in neck])
    bk = np.array([r[2] for r in neck])

    lo, hi = z_free - 0.012, top + 0.001
    zc = np.clip(co[:, 2], zs[0], zs[-1])
    F = np.stack([np.interp(zc, zs, fr[:, k]) for k in range(3)], 1)
    B = np.stack([np.interp(zc, zs, bk[:, k]) for k in range(3)], 1)
    fb = B - F
    t = np.clip(((co - F) * fb).sum(1) / np.maximum((fb * fb).sum(1), 1e-12), 0, 1)
    to_line = np.linalg.norm(co - (F + t[:, None] * fb), axis=1)
    ok = (co[:, 2] > lo) & (co[:, 2] < hi) & (np.abs((co - plane_co) @ plane_no) < CUT_REACH) & (to_line < CUT_REACH)
    region = [f for f in bm.faces if all(ok[v.index] for v in f.verts)]
    geom = list({e for f in region for e in f.edges}) + list({v for f in region for v in f.verts}) + region
    cut = bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-7, plane_co=Vector(plane_co), plane_no=Vector(plane_no))
    edges = [e for e in cut['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
    log('  cut through', len(region), 'faces:', len(edges), 'edges on the plane')
    bmesh.ops.split_edges(bm, edges=edges)

    # The cut's two sides: the arm's (+plane_no) and the coat's. Both are open along the cut, from
    # one end of it at the top round under the armpit to the other end.
    def side(v):
        d = [(np.array(f.calc_center_median()[:]) - plane_co) @ plane_no for f in v.link_faces]
        return 1 if np.mean(d) > 0 else -1

    on_plane = lambda v: abs((np.array(v.co[:]) - plane_co) @ plane_no) < 1e-5
    boundary = [e for e in bm.edges if len(e.link_faces) == 1 and on_plane(e.verts[0]) and on_plane(e.verts[1])]
    ends = [v for e in boundary for v in e.verts
            if len({side_of_face(f, plane_co, plane_no) for f in v.link_faces}) == 2]
    ends = list({v.index: v for v in ends}.values())
    log('  open edges along the cut:', len(boundary), '| ends', [tuple(round(c, 3) for c in v.co) for v in ends])
    if len(ends) != 2:
        raise RuntimeError(f'the cut should end at two points, not {len(ends)}')
    arm_edges = [e for e in boundary if side_of_face(e.link_faces[0], plane_co, plane_no) > 0]
    coat_edges = [e for e in boundary if side_of_face(e.link_faces[0], plane_co, plane_no) < 0]
    # Apart by a hair, so they do not lie in each other.
    for edges_, sign in ((arm_edges, 1), (coat_edges, -1)):
        for v in {v for e in edges_ for v in e.verts if v not in ends}:
            v.co += Vector(plane_no) * (CAP_GAP / 2 * sign)
    end_points = [np.array(v.co[:]) for v in ends]
    chord = bm.edges.new(ends)
    caps = {}
    for name, edges_, sign in (('arm', arm_edges, 1), ('coat', coat_edges, -1)):
        made = bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=edges_ + [chord])
        faces = [f for f in made['geom'] if isinstance(f, bmesh.types.BMFace)]
        for f in faces:
            # each side faces away from the other: the arm's toward the coat, the coat's toward the arm
            if (Vector(f.normal) @ Vector(plane_no)) * -sign < 0:
                f.normal_flip()
        kind = ARM_CAP if name == 'arm' else COAT_CAP
        mark(bm, faces, kind)   # before the closing is split up: what it splits into keeps both
        paint(bm, faces, navy)
        caps[name] = dome(bm, kind, Vector(plane_no) * -sign)
        log(f'  closed the {name} side: {len(caps[name])} faces')
    return {'plane_co': plane_co, 'plane_no': plane_no, 'top': top, 'bottom': z_free, 'caps': caps,
            'ends': end_points}


def side_of_face(f, plane_co, plane_no):
    return 1 if (np.array(f.calc_center_median()[:]) - plane_co) @ plane_no > 0 else -1


# ----------------------------------------------------------------------------- 3. the forearm
def free_forearm(bm, px, navy):
    """Cuts his bare left forearm off just before it touches the pocket, and closes the pocket.
    Returns the forearm's open end (its ring of vertices, in order), its axis, and the cut's place."""
    skin, _ = face_skin(bm, px)
    (x0, x1), (y0, y1), (z0, z1) = FOREARM_BOX
    inside = lambda c: x0 < c.x < x1 and y0 < c.y < y1 and z0 < c.z < z1
    cand = [f for f in bm.faces if skin[f.index] and inside(f.calc_center_median())]
    # the largest connected stretch of skin there: the forearm
    pool = set(cand)
    best = []
    while pool:
        seed = pool.pop()
        comp, stack = [seed], [seed]
        while stack:
            f = stack.pop()
            for e in f.edges:
                for g in e.link_faces:
                    if g in pool:
                        pool.discard(g)
                        comp.append(g)
                        stack.append(g)
        if len(comp) > len(best):
            best = comp
    fore = set(best)
    pts = np.array([v.co[:] for f in fore for v in f.verts])
    c = pts.mean(0)
    _, _, vt = np.linalg.svd(pts - c)
    axis = vt[0] if vt[0][2] < 0 else -vt[0]          # down, toward the pocket
    t_skin = (pts - c) @ axis
    # Across the forearm every 3 mm, from the cuff down: while the plane meets it as a ring of its own
    # it is free; the first time it does not, it has reached the pocket.
    co, tri = bm_arrays(bm)
    t_all = (co - c) @ axis
    r_all = np.linalg.norm(co - c - np.outer(t_all, axis), axis=1)
    near = np.all(r_all[tri] < 0.075, axis=1)
    t_free, rows = None, []
    for t in np.arange(t_skin.min() - 0.03, t_skin.max(), 0.003):
        ring = None
        for P, _, closed in slice_loops(co, tri, 0, float(t), tris=near, field=t_all):
            m = P.mean(0)
            if closed and dist_axis(m, c, axis) < 0.025 and arc(P)[-1] < 0.30:
                ring = arc(P)[-1]
                break
        rows.append((t, ring))
        if ring is not None:
            t_free = t
        elif t_free is not None and t > t_skin.min():
            break
    log('  across the forearm:', ' '.join(f'{t:+.3f}:{"-" if r is None else f"{r:.3f}"}' for t, r in rows[-12:]))
    t_cut = t_free - FOREARM_SPARE
    t_cuff = t_skin.min()
    log(f'FOREARM {len(fore)} faces of skin, axis {axis.round(3)} from {c.round(3)}: bare from {t_cuff:+.3f}, '
        f'free to {t_free:+.3f}, cut at {t_cut:+.3f}; its skin reaches on to {t_skin.max():+.3f}')

    # Across the forearm there, along the mesh's own edges: the loop the plane meets it in crosses a
    # ring of edges; their ends on this side of it, joined, are a closed ring round the forearm.
    plane_co = c + axis * t_cut
    loop = None
    for P, keys, closed in slice_loops(co, tri, 0, float(t_cut), tris=near, field=t_all):
        if closed and dist_axis(P.mean(0), c, axis) < 0.025 and arc(P)[-1] < 0.30:
            loop = keys
            break
    if loop is None:
        raise RuntimeError('no ring round the forearm at the cut')
    ends = [a if t_all[a] < t_cut else b for a, b in loop]
    ring_ids = [v for i, v in enumerate(ends) if v != ends[i - 1]]
    fresh(bm)
    ring = [bm.verts[i] for i in ring_ids] + [bm.verts[ring_ids[0]]]
    ring_edges = loop_edges(bm, ring)
    if len(ring_edges) != len(ring) - 1:
        raise RuntimeError('the ring round the forearm is not joined by edges')
    log('  the cut: a ring of', len(ring_edges), 'edges round the forearm')
    bmesh.ops.split_edges(bm, edges=ring_edges)
    # Beyond the cut: the rest of the forearm, on into the pocket, and what of the pocket's edge it is
    # fused with (within FUSE_R of its axis): it goes, from the ring on.
    ring_at = np.array([v.co[:] for v in ring[:-1]])
    fresh(bm)
    co2 = np.array([v.co[:] for v in bm.verts])
    t2 = (co2 - c) @ axis
    r2 = np.linalg.norm(co2 - c - np.outer(t2, axis), axis=1)
    on_ring = np.zeros(len(co2), bool)
    kd = KDTree(len(ring_at))
    for i, p in enumerate(ring_at):
        kd.insert(p, i)
    kd.balance()
    for v in bm.verts:
        if r2[v.index] < 0.06 and kd.find(v.co)[2] < 1e-6:
            on_ring[v.index] = True
    t_end = t_skin.max() + FUSE_END   # past the skin's end the axis runs on down the coat's edge: not there
    beyond_ok = lambda f: (all(r2[v.index] < FUSE_R for v in f.verts)
                           and t_cut < np.mean([t2[v.index] for v in f.verts]) < t_end)
    seeds = [f for f in bm.faces if beyond_ok(f) and any(on_ring[v.index] for v in f.verts)]
    beyond, stack = set(seeds), list(seeds)
    while stack:
        f = stack.pop()
        for e in f.edges:
            for g in e.link_faces:
                if g not in beyond and beyond_ok(g):
                    beyond.add(g)
                    stack.append(g)
    border = {e for f in beyond for e in f.edges}
    bmesh.ops.delete(bm, geom=list(beyond), context='FACES_ONLY')
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context='EDGES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    drop_specks(bm, near=plane_co, radius=0.2, below=80)
    # the forearm's end: the open edges along the ring whose face is on this side of it
    fresh(bm)
    end = [e for e in bm.edges if len(e.link_faces) == 1 and all(kd.find(v.co)[2] < 1e-6 for v in e.verts)
           and t_of_face(e.link_faces[0], c, axis) < t_cut]
    end_loops = [l for l in edge_loops(end) if l[0] == l[-1]]
    end_loops.sort(key=len, reverse=True)
    if not end_loops:
        raise RuntimeError('the forearm\'s end is not a closed ring')
    end_set = set(loop_edges(bm, end_loops[0]))
    end_at = [v.co.copy() for v in end_loops[0][:-1]]   # by place: closing the pocket voids the vertices held
    hole = [e for e in bm.edges if e.is_valid and len(e.link_faces) == 1 and e in border and e not in end_set]
    hole_loops = [l for l in edge_loops(hole) if l[0] == l[-1]]
    hole_loops.sort(key=len, reverse=True)
    log('  removed', len(beyond), 'faces beyond the cut; the pocket\'s hole:', [len(l) - 1 for l in hole_loops])
    patch = []
    for l in hole_loops:
        made = bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=loop_edges(bm, l))
        patch += [f for f in made['geom'] if isinstance(f, bmesh.types.BMFace)]
    mark(bm, patch, POCKET)   # before the closing is split up: what it splits into keeps both
    paint(bm, patch, navy)
    patch, _ = relax_patch(bm, POCKET)
    ring_end = verts_at(bm, end_at)
    log('  the forearm\'s open end:', len(ring_end), 'vertices; pocket closed with', len(patch), 'faces')
    return {'ring': ring_end, 'axis': axis, 'centre': c, 't_cut': t_cut, 't_cuff': t_cuff, 'patch': patch}


def verts_at(bm, places):
    """The vertices at these places (exactly), in that order."""
    fresh(bm)
    kd = KDTree(len(bm.verts))
    for v in bm.verts:
        kd.insert(v.co, v.index)
    kd.balance()
    out = []
    for p in places:
        _, i, dist = kd.find(p)
        if dist > 1e-7:
            raise RuntimeError(f'no vertex at {tuple(p)}')
        out.append(bm.verts[i])
    return out


def t_of_face(f, c, axis):
    return (np.array(f.calc_center_median()[:]) - c) @ axis


def dist_axis(p, c, axis):
    d = np.array(p[:]) - c
    return np.linalg.norm(d - (d @ axis) * axis)


def edge_loops(edges):
    """Chains of edges as lists of vertices; a closed chain repeats its first vertex at the end."""
    adj = defaultdict(list)
    for e in edges:
        a, b = e.verts
        adj[a].append(b)
        adj[b].append(a)
    seen, out = set(), []
    starts = [v for v in adj if len(adj[v]) == 1] + list(adj)
    for s in starts:
        if s in seen:
            continue
        chain = [s]
        seen.add(s)
        while True:
            nxt = [w for w in adj[chain[-1]] if w not in seen]
            if not nxt:
                if len(chain) > 2 and chain[0] in adj[chain[-1]]:
                    chain.append(chain[0])
                break
            seen.add(nxt[0])
            chain.append(nxt[0])
        out.append(chain)
    return out


def loop_edges(bm, loop):
    out = []
    for a, b in zip(loop[:-1], loop[1:]):
        e = bm.edges.get((a, b))
        if e:
            out.append(e)
    return out


def components(faces):
    """Connected groups of faces (through shared edges)."""
    pool, out = set(faces), []
    while pool:
        seed = pool.pop()
        comp, stack = [seed], [seed]
        while stack:
            f = stack.pop()
            for e in f.edges:
                for g in e.link_faces:
                    if g in pool:
                        pool.discard(g)
                        comp.append(g)
                        stack.append(g)
        out.append(comp)
    return out


def drop_specks(bm, near, radius, below):
    """Drops pieces of fewer than `below` faces lying within `radius` of `near` (what a cut left loose)."""
    near = Vector(near)
    specks = [f for comp in components(bm.faces) if len(comp) < below
              and all((f.calc_center_median() - near).length < radius for f in comp) for f in comp]
    if specks:
        bmesh.ops.delete(bm, geom=specks, context='FACES')
        log('  dropped', len(specks), 'faces of specks')


def patch_of(bm, kind):
    """The faces marked `kind`, and the vertices inside them (not shared with any other face)."""
    layer = bm.faces.layers.int['surgery']
    faces = [f for f in bm.faces if f[layer] == kind]
    verts = {v for f in faces for v in f.verts}
    return faces, {v for v in verts if all(g[layer] == kind for g in v.link_faces)}


def relax_patch(bm, kind, rounds=12, passes=2):
    """Gives the flat closing of a hole (the faces marked `kind`) points inside, and lets them settle
    between its edges (each the mean of its neighbours), so it follows the cloth around it. The faces
    are found by their mark each time: a split or a triangulation carries the mark (and the corners'
    UVs and colours, interpolated) on to the faces it makes, which the operators' own lists of what
    they made do not always hold. Returns the patch's faces and the points inside it."""
    for _ in range(passes):
        patch, _ = patch_of(bm, kind)
        ps = set(patch)
        inner = list({e for f in patch for e in f.edges if len(e.link_faces) == 2 and all(g in ps for g in e.link_faces)})
        log(f'    patch: {len(patch)} faces, {len(inner)} inner edges to split')
        if not inner:
            break
        bmesh.ops.subdivide_edges(bm, edges=inner, cuts=1, use_grid_fill=False, use_single_edge=True)
        patch, _ = patch_of(bm, kind)
        bmesh.ops.triangulate(bm, faces=[f for f in patch if len(f.verts) > 3], quad_method='BEAUTY', ngon_method='BEAUTY')
    patch, new = patch_of(bm, kind)
    for _ in range(rounds):
        for v in new:
            nb = [e.other_vert(v).co for e in v.link_edges]
            v.co = sum(nb, Vector()) / len(nb)
    return patch, new


def dome(bm, kind, push, rise=0.45, passes=2):
    """Rounds a flat closing (the faces marked `kind`): points inside it settled between its edges,
    then each pushed along `push` by `rise` times its distance from the edge (a closing 10 cm across
    rises about 2 cm in its middle, about as a sleeve 13 cm round would). Returns its faces."""
    faces, new = relax_patch(bm, kind, passes=passes)
    rim = np.array([v.co[:] for f in faces for v in f.verts if v not in new])
    push = Vector(push).normalized()
    lift = {}
    for v in new:
        d = np.sqrt(((rim - np.array(v.co[:])) ** 2).sum(1).min())
        lift[v] = rise * d
    for _ in range(4):   # soften the ridge a linear rise leaves
        lift = {v: 0.5 * lift[v] + 0.5 * np.mean([lift.get(e.other_vert(v), 0.0) for e in v.link_edges]) for v in new}
    for v in new:
        v.co += push * lift[v]
    return faces


# ----------------------------------------------------------------------------- 4. the hand
def arise_hand(path):
    """The ARISE model's left hand, cut off at the wrist just past the cuff: its vertices, faces (each
    with its corners' UVs and ink colours), the cut's ring of vertices in order, its forearm's axis, the
    wrist's pivot, how much it is scaled to be life size, and its texture's pixels. ARISE metres."""
    ob = import_mesh(path, 'arise')
    img, px = texture(ob)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    co, tri = bm_arrays(bm)
    (x0, x1), (z0, z1) = ARISE_ARM_BOX
    cent = []
    for y in np.arange(ARISE_ARM_Y[0], ARISE_ARM_Y[1], -0.025):
        sleeve = [P for P, _, closed in slice_loops(co, tri, 1, float(y))
                  if closed and x0 < P[:, 0].mean() < x1 and z0 < P[:, 2].mean() < z1 and arc(P)[-1] < 0.5]
        if sleeve:
            cent.append(max(sleeve, key=lambda P: arc(P)[-1]).mean(0))
    cent = np.array(cent)
    c0 = cent.mean(0)
    _, _, vt = np.linalg.svd(cent - c0)
    d = vt[0] if vt[0][1] < 0 else -vt[0]          # toward the hand (the viewer)
    off = np.linalg.norm(cent - c0 - np.outer((cent - c0) @ d, d), axis=1)
    log(f'ARISE forearm: {len(cent)} rings, axis {d.round(4)} through {c0.round(3)}, rings off it by {off.max() * 1000:.1f} mm at most')

    # Where the cuff ends: the first ring round the wrist that is (almost) all skin.
    skin, _ = face_skin(bm, px)
    vs, vc = np.zeros(len(co)), np.zeros(len(co))
    for f in bm.faces:
        for v in f.verts:
            vs[v.index] += skin[f.index]
            vc[v.index] += 1
    vskin = vs / np.maximum(vc, 1)
    t_all = (co - c0) @ d
    r_all = np.linalg.norm(co - c0 - np.outer(t_all, d), axis=1)
    near = np.all(r_all[tri] < 0.09, axis=1)
    t_w = None
    for t in np.arange(0.10, 0.40, 0.0025):
        rings = [(P, keys) for P, keys, closed in slice_loops(co, tri, 0, float(t), tris=near, field=t_all)
                 if closed and np.linalg.norm(P.mean(0) - c0 - t * d) < 0.03]
        if len(rings) == 1 and np.mean([max(vskin[a], vskin[b]) for a, b in rings[0][1]]) >= WRIST_SKIN:
            t_w = float(t) + WRIST_PAST
            break
    if t_w is None:
        raise RuntimeError('no wrist found past the ARISE cuff')
    plane_co = c0 + t_w * d
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-7,
                           plane_co=Vector(plane_co), plane_no=Vector(d), clear_inner=True)
    fresh(bm)
    comps = components(bm.faces)
    keep = max(comps, key=len)
    bmesh.ops.delete(bm, geom=[f for comp in comps if comp is not keep for f in comp], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    fresh(bm)
    on_plane = lambda v: abs((np.array(v.co[:]) - plane_co) @ d) < 1e-5
    rim = [e for e in bm.edges if len(e.link_faces) == 1 and on_plane(e.verts[0]) and on_plane(e.verts[1])]
    loops = [l for l in edge_loops(rim) if l[0] == l[-1]]
    if not loops:
        raise RuntimeError('the ARISE hand\'s cut is not a closed ring')
    ring = max(loops, key=len)[:-1]
    uvl = bm.loops.layers.uv.active
    cl, per_vertex = colour_layer(bm)
    fresh(bm)
    hco = np.array([v.co[:] for v in bm.verts])
    faces = [([v.index for v in f.verts], [tuple(l[uvl].uv) for l in f.loops],
              [tuple(v[cl]) if per_vertex else tuple(l[cl]) for v, l in zip(f.verts, f.loops)]) for f in bm.faces]
    ring_ids = [v.index for v in ring]
    centre = hco[ring_ids].mean(0)
    reach = np.linalg.norm(hco - centre, axis=1).max()
    scale = HAND_LENGTH / reach
    pivot = centre + d * (WRIST_IN / scale)
    log(f'ARISE hand: cut {t_w:.4f} along the forearm (at {plane_co.round(3)}), {len(faces)} faces, a ring of '
        f'{len(ring_ids)} round {arc(hco[ring_ids])[-1]:.3f} m; fingertips {reach:.3f} m from the cut: scaled by {scale:.3f}')
    bm.free()
    me, mats = ob.data, list(ob.data.materials)
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    for m in mats:
        bpy.data.materials.remove(m)
    bpy.data.images.remove(img)
    return {'co': hco, 'faces': faces, 'ring': ring_ids, 'axis': d, 'centre': centre, 'pivot': pivot,
            'scale': scale, 'px': px}


def uv_islands(faces):
    """Groups of faces joined by edges whose two sides have the same UVs: (face indices) per island."""
    parent = list(range(len(faces)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    seen = {}
    for fi, (vi, uv, _) in enumerate(faces):
        for k in range(len(vi)):
            a, b = vi[k], vi[(k + 1) % len(vi)]
            ua, ub = uv[k], uv[(k + 1) % len(vi)]
            if a > b:
                a, b, ua, ub = b, a, ub, ua
            key = (a, b, round(ua[0], 6), round(ua[1], 6), round(ub[0], 6), round(ub[1], 6))
            if key in seen:
                parent[find(fi)] = find(seen[key])
            else:
                seen[key] = fi
    groups = defaultdict(list)
    for fi in range(len(faces)):
        groups[find(fi)].append(fi)
    return list(groups.values())


def hand_texture(body_px, hand):
    """A texture for both: his own on the bottom rows, and above them a strip with the hand's UV islands
    from the ARISE texture, texel for texel (each moved, none scaled). Returns the pixels, the rows the
    old texture's UVs are now squeezed into (its v times old/new height), and the hand faces' new UVs."""
    H, W = body_px.shape[:2]
    ah, aw = hand['px'].shape[:2]
    if (ah, aw) != (H, W):
        raise RuntimeError(f'the two textures differ in size: {aw}x{ah} and {W}x{H}')
    faces = hand['faces']
    blocks = []
    for isl in uv_islands(faces):
        uv = np.array([u for fi in isl for u in faces[fi][1]])
        x0, y0 = np.floor(uv.min(0) * (W, H)).astype(int) - STRIP_PAD
        x1, y1 = np.ceil(uv.max(0) * (W, H)).astype(int) + STRIP_PAD
        blocks.append((isl, x0, y0, x1 - x0, y1 - y0))
    blocks.sort(key=lambda b: -b[4])
    for rows in STRIP_ROWS:
        placed, x, y, shelf = [], 0, 2, 0   # two rows left between his texture and the strip
        for isl, x0, y0, w, h in blocks:
            if x + w > W:
                x, y, shelf = 0, y + shelf, 0
            if y + h > rows or w > W:
                break
            placed.append((isl, x0, y0, w, h, x, y))
            x += w
            shelf = max(shelf, h)
        if len(placed) == len(blocks):
            break
    else:
        raise RuntimeError('the hand\'s UV islands do not fit in the texture strip')
    out = np.zeros((H + rows, W, 4), np.float32)
    out[:H] = body_px
    out[H:H + 2] = body_px[H - 1]                       # his top row, repeated: no bleeding across
    uv_new = [None] * len(faces)
    fill = []
    for isl, x0, y0, w, h, x, y in placed:
        src_r = np.clip(np.arange(y0, y0 + h), 0, H - 1)
        src_c = np.clip(np.arange(x0, x0 + w), 0, W - 1)
        block = hand['px'][np.ix_(src_r, src_c)]
        out[H + y:H + y + h, x:x + w] = block
        fill.append(block.reshape(-1, 4).mean(0))
        for fi in isl:
            uv_new[fi] = [((u * W - x0 + x) / W, (v * H - y0 + y + H) / (H + rows)) for u, v in faces[fi][1]]
    used = sum(w * h for _, _, _, w, h, _, _ in placed)
    log(f'TEXTURE {W}x{H} + {rows} rows: {len(placed)} UV islands of the hand, {used} texels ({used / (W * rows):.0%} of the strip)')
    return out, H / (H + rows), uv_new


def polar(P, c, ax, e1, e2):
    d = P - c
    h = d @ ax
    q = d - np.outer(h, ax)
    return np.arctan2(q @ e2, q @ e1), np.linalg.norm(q, axis=1), h


def unwrap(t):
    """Angles along a ring, made to run on (increasing) round it once."""
    return t[0] + np.concatenate([[0.0], np.cumsum((np.diff(t) + np.pi) % (2 * np.pi) - np.pi)])


def zip_rings(bm, P, tP, Q, tQ):
    """Triangles between two closed rings of vertices round one axis (P toward A, Q toward B), each
    given in order with its angles increasing (unwrapped). Returns the faces."""
    def start(R, t):
        k = int(np.argmin(np.mod(t, 2 * np.pi)))
        R = R[k:] + R[:k]
        t = unwrap(np.concatenate([t[k:], t[:k]]))
        return R + [R[0]], np.append(t, t[0] + 2 * np.pi)
    P, tP = start(P, tP)
    Q, tQ = start(Q, tQ)
    shift = tQ[0] - tP[0]                       # line the two up (they start within a turn of each other)
    tQ = tQ - 2 * np.pi * np.round(shift / (2 * np.pi))
    i = j = 0
    faces = []
    while i < len(P) - 1 or j < len(Q) - 1:
        if j == len(Q) - 1 or (i < len(P) - 1 and tP[i + 1] <= tQ[j + 1]):
            tri = (P[i], P[i + 1], Q[j])
            i += 1
        else:
            tri = (P[i], Q[j + 1], Q[j])
            j += 1
        if len(set(tri)) == 3:
            faces.append(bm.faces.new(tri))
    return faces


def loft(bm, ring_a, ring_b, axis):
    """A tube from one ring of vertices to another round the same axis: rings of LOFT_POINTS points
    LOFT_STEP apart, each the two rings' shapes blended (smoothly in width, their own unevenness fading
    out between them), zipped to A's and B's own vertices at the ends. Returns its faces."""
    ax = np.array(axis, float) / np.linalg.norm(axis)
    e1 = np.cross(ax, (0, 0, 1) if abs(ax[2]) < 0.9 else (1, 0, 0))
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(ax, e1)
    A = np.array([v.co[:] for v in ring_a])
    B = np.array([v.co[:] for v in ring_b])
    ca, cb = A.mean(0), B.mean(0)
    ta, ra, ha = polar(A, ca, ax, e1, e2)
    tb, rb, hb = polar(B, cb, ax, e1, e2)
    # each ring in the order of its angles (its own edge order, turned round if that runs backward)
    if unwrap(ta)[-1] < ta[0]:
        ring_a, ta, ra, ha = ring_a[::-1], ta[::-1], ra[::-1], ha[::-1]
    if unwrap(tb)[-1] < tb[0]:
        ring_b, tb, rb, hb = ring_b[::-1], tb[::-1], rb[::-1], hb[::-1]
    th = np.linspace(-np.pi, np.pi, LOFT_POINTS, endpoint=False)

    def resample(t, r, h):
        t = unwrap(t)
        t = np.concatenate([t - 2 * np.pi, t, t + 2 * np.pi])
        o = np.argsort(t)
        k = lambda x: np.tile(x, 3)[o]
        tt = np.mod(th - t[o][0], 2 * np.pi) + t[o][0]
        return np.interp(tt, t[o], k(r)), np.interp(tt, t[o], k(h))
    rA, hA = resample(ta, ra, ha)
    rB, hB = resample(tb, rb, hb)
    n = max(2, int(round(((cb - ca) @ ax) / LOFT_STEP)))
    rings = []
    for j in range(1, n):
        f = j / n
        g = f * f * (3 - 2 * f)
        c = ca + f * (cb - ca)
        r = (1 - g) * rA + g * rB
        h = (1 - f) ** 2 * hA + f ** 2 * hB
        pts = c + np.outer(r * np.cos(th), e1) + np.outer(r * np.sin(th), e2) + np.outer(h, ax)
        rings.append([bm.verts.new(p) for p in pts])
    faces = zip_rings(bm, list(ring_a), ta, rings[0], th.copy())
    for R0, R1 in zip(rings, rings[1:]):
        for k in range(LOFT_POINTS):
            q = (R0[k], R0[(k + 1) % LOFT_POINTS], R1[(k + 1) % LOFT_POINTS], R1[k])
            faces.append(bm.faces.new((q[0], q[1], q[2])))
            faces.append(bm.faces.new((q[0], q[2], q[3])))
    faces += zip_rings(bm, rings[-1], th.copy(), list(ring_b), tb)
    # outward, as the skin round it
    f = faces[len(faces) // 2]
    mid = np.array(f.calc_center_median()[:])
    out = mid - ca - ((mid - ca) @ ax) * ax
    if np.array(f.normal[:]) @ out < 0:
        for f in faces:
            f.normal_flip()
    log(f'  the new forearm: {n - 1} rings of {LOFT_POINTS} between {len(ring_a)} and {len(ring_b)} vertices, {len(faces)} faces')
    return faces


def graft_hand(bm, hand, fore, uv_new, skin_uv):
    """Puts the hand on his forearm: life size, its wrist FOREARM_LENGTH from his elbow down his
    forearm's axis, turned as the ARISE forearm is turned onto his (the least turn, then HAND_TWIST of
    supination about it), and a new length of forearm between his cut and the hand's. Returns the
    elbow, the wrist and the turn (ARISE hand to his, as a matrix with the scale in it)."""
    axis, c = fore['axis'], fore['centre']
    elbow = c + ELBOW_T * axis
    wrist = elbow + FOREARM_LENGTH * axis
    d = Vector(hand['axis'])
    twist = Quaternion(d, math.radians(-HAND_TWIST))   # supination of a left forearm: negative about its distal axis
    turn = (d.rotation_difference(Vector(axis)) @ twist).to_matrix()
    M = np.array(turn) * hand['scale']
    P = (hand['co'] - hand['pivot']) @ M.T + wrist
    uvl = bm.loops.layers.uv.active
    cl, per_vertex = colour_layer(bm)
    surgery = bm.faces.layers.int['surgery']
    verts = [bm.verts.new(p) for p in P]
    made, failed = [], 0
    for fi, (vi, _, cols) in enumerate(hand['faces']):
        try:
            f = bm.faces.new([verts[i] for i in vi])
        except ValueError:
            failed += 1
            continue
        for l, uv, col in zip(f.loops, uv_new[fi], cols):
            l[uvl].uv = uv
            if per_vertex:
                l.vert[cl] = (col[0], col[1], col[2], 0.0)
            else:
                l[cl] = (col[0], col[1], col[2], 0.0)   # no wind in the hand
        f[surgery] = HAND
        made.append(f)
    log(f'HAND grafted: {len(made)} faces ({failed} doubles skipped); wrist at {wrist.round(3)}, elbow at {elbow.round(3)}')
    # the new forearm: skin, inked as the cut's ring is (on average), no wind
    cols = [v[cl] for v in fore['ring']] if per_vertex else [l[cl] for v in fore['ring'] for l in v.link_loops]
    ink = tuple(np.array([c[:3] for c in cols]).mean(0))
    ring_b = [verts[i] for i in hand['ring']]
    tube = loft(bm, fore['ring'], ring_b, axis)
    for f in tube:
        f[surgery] = EXTENSION
        for l in f.loops:
            l[uvl].uv = skin_uv
            if per_vertex:
                l.vert[cl] = (*ink, 0.0)
            else:
                l[cl] = (*ink, 0.0)
    return {'elbow': elbow, 'wrist': wrist, 'turn': M, 'pivot': hand['pivot'], 'hand_faces': made, 'tube': tube}


# ----------------------------------------------------------------------------- marks, swatches
OTHER, ARM_CAP, COAT_CAP, POCKET, EXTENSION, HAND = 0, 1, 2, 3, 4, 5
MARK_NAMES = {ARM_CAP: 'arm cap', COAT_CAP: 'coat cap', POCKET: 'pocket patch', EXTENSION: 'forearm', HAND: 'hand'}


def mark(bm, faces, kind):
    layer = bm.faces.layers.int['surgery']   # made before any surgery (making it voids the faces held)
    for f in faces:
        if f.is_valid:
            f[layer] = kind


def marks(me):
    a = me.attributes.get('surgery')
    out = np.zeros(len(me.polygons), np.int32)
    if a:
        a.data.foreach_get('value', out)
    return out


def swatch(bm, px, faces, want):
    """A UV point in the middle of an even patch of one colour of the texture (`want`: 'navy' or 'skin'),
    found among `faces`: everything a closing paints with that colour samples it there."""
    uvl = bm.loops.layers.uv.active
    h, w = px.shape[:2]
    best, score = None, np.inf
    for f in faces:
        uv = np.mean([l[uvl].uv[:] for l in f.loops], axis=0)
        x, y = int((uv[0] % 1) * w), int((uv[1] % 1) * h)
        if not (4 <= x < w - 4 and 4 <= y < h - 4):
            continue
        patch = px[y - 4:y + 5, x - 4:x + 5, :3].reshape(-1, 3)
        if want == 'skin' and not skin_mask(patch).all():
            continue
        if want == 'navy' and not SS.is_navy(patch).all():
            continue
        spread = patch.std(0).sum()
        if spread < score:
            best, score = uv, spread
    if best is None:
        raise RuntimeError(f'no even {want} in the texture there')
    log(f'  {want} swatch at uv {best.round(4)}: {px[int((best[1] % 1) * h), int((best[0] % 1) * w), :3].round(3)}')
    return best


def paint(bm, faces, uv):
    uvl = bm.loops.layers.uv.active
    for f in faces:
        if f.is_valid:
            for l in f.loops:
                l[uvl].uv = uv


# ----------------------------------------------------------------------------- 4b. the coat where the arm lay
SCAR_REACH = 0.07    # metres round the faces the surgery made where the coat's texture is looked over
SCAR_DARK = 0.6      # a face this dark (its darkest texel, as a share of the navy's luminance) ...
SCAR_ISLAND = 150    # ... in a dark patch of at most this many faces ...
SCAR_RING = 0.6      # ... with this much of the faces round it navy, is a scar
SCAR_EDGE = 0.85     # the faces along a scar this dark go with it (the ink's soft edge)
HEAL_REACH = 0.05    # metres round the faces the surgery made over which the old join's crease ink is lifted


def luminance(c):
    return np.asarray(c) @ np.array([0.2126, 0.7152, 0.0722])


def scars(bm, px, navy_uv):
    """Where his arm lay against the coat, the texture has the arm's shadow and outline painted on the
    coat: black blotches beside the pocket and under the arm, hidden while the arm was there, showing
    once it moves away. The coat's faces near the surgery (the closed sides and the pocket's patch)
    that are that black, in small patches ringed by navy, take the navy as the patch does. The trousers' and the shirt's dark folds
    are large patches, or not ringed by navy, and stay."""
    fresh(bm)
    uvl = bm.loops.layers.uv.active
    kind = bm.faces.layers.int['surgery']
    h, w = px.shape[:2]
    navy_lum = luminance(px[int((navy_uv[1] % 1) * h), int((navy_uv[0] % 1) * w), :3])
    around = [f for f in bm.faces if f[kind] in (ARM_CAP, COAT_CAP, POCKET)]
    pts = list({v.co.copy().freeze() for f in around for v in f.verts})
    kd = KDTree(len(pts))
    for i, p in enumerate(pts):
        kd.insert(p, i)
    kd.balance()
    near = [f for f in bm.faces if f[kind] == OTHER and kd.find(f.calc_center_median())[2] < SCAR_REACH]
    # each face sampled at its middle and toward each corner (not at the corner: an island's rim)
    uvs, starts = [], [0]
    for f in near:
        u = np.array([l[uvl].uv[:] for l in f.loops])
        c = u.mean(0)
        uvs.append(np.vstack([c, 0.7 * u + 0.3 * c]))
        starts.append(starts[-1] + len(uvs[-1]))
    rgb = sample(px, np.vstack(uvs))
    lum = luminance(rgb)
    darkest = np.array([lum[a:b].min() for a, b in zip(starts[:-1], starts[1:])])
    is_navy = SS.is_navy(rgb[starts[:-1]])
    at = {f: i for i, f in enumerate(near)}
    dark = darkest < SCAR_DARK * navy_lum
    navy_like = lambda g: is_navy[at[g]] if g in at else g[kind] in (ARM_CAP, COAT_CAP, POCKET)
    seen, scar, kept = set(), [], []
    for i, f in enumerate(near):
        if not dark[i] or f in seen:
            continue
        comp, stack = [f], [f]
        seen.add(f)
        while stack:
            g = stack.pop()
            for e in g.edges:
                for n in e.link_faces:
                    if n in at and dark[at[n]] and n not in seen:
                        seen.add(n)
                        comp.append(n)
                        stack.append(n)
        inside = set(comp)
        ring = {n for g in comp for e in g.edges for n in e.link_faces if n not in inside}
        share = np.mean([navy_like(n) for n in ring]) if ring else 0.0
        (scar if len(comp) <= SCAR_ISLAND and share >= SCAR_RING else kept).append(comp)
    scar = [f for comp in scar for f in comp]
    for _ in range(2):   # the ink's soft edge
        inside = set(scar)
        scar += list({n for g in scar for e in g.edges for n in e.link_faces
                      if n not in inside and n in at and darkest[at[n]] < SCAR_EDGE * navy_lum})
    paint(bm, scar, navy_uv)
    log(f'SCARS near the surgery: {int(dark.sum())} dark faces of {len(near)}; {len(scar)} faces painted navy, '
        f'dark patches left as they are: {sorted((len(c) for c in kept), reverse=True)[:8]}')
    return scar


def shading(bm):
    """Every face smooth, as the website's models are. A face bmesh makes is flat: the grafted hand
    would show its facets in the cel shading, and the exporter would split every corner of a flat face
    into a vertex of its own. The closed sides' rims stay sharp edges: they meet the sleeve and the
    coat at an angle, and a smooth rim would bend the normals of the cloth beside it."""
    kind = bm.faces.layers.int['surgery']
    caps = (ARM_CAP, COAT_CAP)
    for f in bm.faces:
        f.smooth = True
    sharp = 0
    for e in bm.edges:
        e.smooth = len({f[kind] in caps for f in e.link_faces}) < 2
        sharp += not e.smooth
    log('SHADING smooth everywhere;', sharp, 'sharp edges round the closed sides')


def drop_custom_normals(ob):
    """The imported normals (custom, per corner) are the uncut mesh's: round the cuts they still lean
    toward the arm that has gone. Without them the normals are the mesh's own, smooth."""
    me = ob.data
    if not me.has_custom_normals:
        return
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    log('NORMALS the imported custom normals dropped:', not me.has_custom_normals)


def heal(me):
    """Ink and wind for the faces the surgery made (the closed sides, the pocket's patch). Blender fills
    a hole with corners of white and a wind's weight of 1: on the website the patch would flap in the
    wind, apart from the coat round it. They take the coat's colours instead, carried in from their
    rims. And the join that was cut was a crease, inked as one: within HEAL_REACH of the new faces the
    ink is measured again on the mesh as it now is (wanderer.ink's measure), where that is lighter."""
    col = me.color_attributes.active_color
    assert col.domain == 'CORNER', col.domain
    kinds = marks(me)
    nl, nv = len(me.loops), len(me.vertices)
    rgba = np.empty(nl * 4, np.float32)
    col.data.foreach_get('color', rgba)
    rgba = rgba.reshape(-1, 4).astype(float)
    lv = np.empty(nl, np.int64)
    me.loops.foreach_get('vertex_index', lv)
    totals = np.empty(len(me.polygons), np.int64)
    me.polygons.foreach_get('loop_total', totals)
    made_l = np.isin(kinds, (ARM_CAP, COAT_CAP, POCKET))[np.repeat(np.arange(len(totals)), totals)]
    ed = np.empty(len(me.edges) * 2, np.int64)
    me.edges.foreach_get('vertices', ed)
    ed = ed.reshape(-1, 2)
    acc, cnt = np.zeros((nv, 4)), np.zeros(nv)
    np.add.at(acc, lv[~made_l], rgba[~made_l])
    np.add.at(cnt, lv[~made_l], 1)
    val = acc / np.maximum(cnt, 1)[:, None]
    made_v = np.unique(lv[made_l])
    unknown = made_v[cnt[made_v] == 0]
    if len(unknown):   # carried in from the rims (each new vertex the mean of its neighbours)
        val[unknown] = val[made_v[cnt[made_v] > 0]].mean(0)
        e = ed[np.isin(ed[:, 0], unknown) | np.isin(ed[:, 1], unknown)]
        for _ in range(400):
            s, c = np.zeros((nv, 4)), np.zeros(nv)
            np.add.at(s, e[:, 0], val[e[:, 1]])
            np.add.at(s, e[:, 1], val[e[:, 0]])
            np.add.at(c, e[:, 0], 1)
            np.add.at(c, e[:, 1], 1)
            val[unknown] = s[unknown] / c[unknown, None]
    # the crease ink again, round the new faces: lighter where the join was
    co = positions(me)
    no = np.empty(nv * 3)
    me.vertex_normals.foreach_get('vector', no)
    curv = WD.creases(co, no.reshape(-1, 3), ed)
    for _ in range(2):   # widened by a ring of vertices, as wanderer.ink does
        s, c = np.zeros(nv), np.zeros(nv)
        np.add.at(s, ed[:, 0], curv[ed[:, 1]])
        np.add.at(s, ed[:, 1], curv[ed[:, 0]])
        np.add.at(c, ed[:, 0], 1)
        np.add.at(c, ed[:, 1], 1)
        curv = 0.5 * curv + 0.5 * s / np.maximum(c, 1)
    shade = 1.0 - WD.INK * np.clip((curv - 0.03) / 0.16, 0, 1)
    kd = KDTree(len(made_v))
    for i, v in enumerate(made_v):
        kd.insert(co[v], i)
    kd.balance()
    reach = 1 - ss(0.6 * HEAL_REACH, HEAL_REACH, np.array([kd.find(p)[2] for p in co]))
    out = rgba.copy()
    out[made_l] = val[lv[made_l]]
    lifted = np.maximum(out[:, :3], shade[lv][:, None])
    before = out[:, :3].min(1)
    out[:, :3] += reach[lv][:, None] * (lifted - out[:, :3])
    col.data.foreach_set('color', out.astype(np.float32).ravel())
    me.update()
    wind = out[made_l, 3]
    log(f'HEALED {made_l.sum()} corners of the new faces (wind there {wind.min():.2f}..{wind.max():.2f}, was 1); '
        f'{int(((out[:, :3].min(1) - before) > 0.05).sum())} corners round them lose a crease\'s ink')


# ----------------------------------------------------------------------------- review: the surgery
def look(image):
    """Flat materials for the review: the texture as it is, and a colour for each mark."""
    def flat(name, colour=None):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        em = nt.nodes.new('ShaderNodeEmission')
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(em.outputs[0], out.inputs[0])
        if colour is None:
            tex = nt.nodes.new('ShaderNodeTexImage')
            tex.image = image
            nt.links.new(tex.outputs['Color'], em.inputs['Color'])
        else:
            em.inputs['Color'].default_value = (*colour, 1)
        return m
    return [flat('tex'), flat('arm cap', (0.9, 0.15, 0.1)), flat('coat cap', (0.1, 0.8, 0.2)),
            flat('pocket', (0.95, 0.8, 0.1)), flat('forearm', (0.2, 0.5, 1.0)), flat('hand', (0.9, 0.3, 0.9))]


def camera(sc):
    cam = bpy.data.objects.new('review', bpy.data.cameras.new('review'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    return cam


def shoot(sc, cam, path, target, direction, ortho):
    d = Vector(direction).normalized()
    cam.data.type, cam.data.ortho_scale = 'ORTHO', ortho
    cam.location = Vector(target) + d * 4
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def setup_render(sc, w=520, h=620):
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.film_transparent = False
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_x, sc.render.resolution_y = w, h
    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.16, 0.16, 0.19, 1)
    sc.world = world


def review_surgery(body, image, out, arm, graft):
    """The surgery, marked in colour (red the sleeve's closed side, green the coat's, yellow the
    pocket, blue the new forearm, violet the hand), and the arm swung forward on its own, stiffly
    (no skeleton yet): the cut must let it go, and show what then shows."""
    os.makedirs(out, exist_ok=True)
    sc = bpy.context.scene
    setup_render(sc)
    cam = camera(sc)
    me = body.data
    saved = list(me.materials)
    saved_index = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get('material_index', saved_index)
    mats = look(image)
    me.materials.clear()
    for m in mats:
        me.materials.append(m)
    k = marks(me)
    me.polygons.foreach_set('material_index', k)
    files = []
    views = {'front': (0, -1, 0.05), 'left': (1, -0.15, 0.05), 'back-left': (0.7, 0.7, 0.1), 'below-left': (0.6, -0.5, -0.6)}
    for name, d in views.items():
        files.append(os.path.join(out, f'surgery-{name}.png'))
        shoot(sc, cam, files[-1], (0.1, -0.17, 1.2), d, 0.75)
    for name, d in {'hand-front': (0, -1, 0.05), 'hand-left': (1, -0.15, 0.05), 'hand-below': (0.3, -0.5, -0.8)}.items():
        files.append(os.path.join(out, f'surgery-{name}.png'))
        shoot(sc, cam, files[-1], tuple(graft['wrist']), d, 0.4)
    # the same, in his texture alone
    me.polygons.foreach_set('material_index', np.zeros(len(me.polygons), np.int32))
    for name, d in {'tex-front': (0, -1, 0.05), 'tex-left': (1, -0.15, 0.05), 'tex-hand-front': (0, -1, 0.05),
                    'tex-hand-left': (1, -0.15, 0.05)}.items():
        files.append(os.path.join(out, f'surgery-{name}.png'))
        close = 'hand' in name
        shoot(sc, cam, files[-1], tuple(graft['wrist']) if close else (0.1, -0.17, 1.2), d, 0.4 if close else 0.75)
    me.polygons.foreach_set('material_index', k)
    # the arm alone: what is joined to his elbow below the neck's top, swung forward 75 degrees
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    elbow = min(bm.verts, key=lambda v: (v.co - Vector((0.13, -0.18, 1.2))).length)
    seen, stack = {elbow}, [elbow]
    while stack:
        v = stack.pop()
        for e in v.link_edges:
            w = e.other_vert(v)
            if w not in seen and w.co.z < min(e[2] for e in arm['ends']) - 0.003:
                seen.add(w)
                stack.append(w)
    idx = np.array([v.index for v in seen])
    bm.free()
    torso_hit = (co[idx, 0] < -0.05).sum()
    log(f'REVIEW the arm below the neck\'s top: {len(idx)} vertices, {torso_hit} of them across his chest (should be none)')
    pivot = np.array([0.12, -0.17, 1.42])
    R = np.array(Matrix.Rotation(math.radians(-75), 3, 'X'))
    moved = co.copy()
    moved[idx] = (co[idx] - pivot) @ R.T + pivot
    me.vertices.foreach_set('co', moved.ravel())
    me.update()
    for name, d in {'raised-front': (0, -1, 0.05), 'raised-left': (1, -0.15, 0.05), 'raised-below': (0.3, -0.6, -0.75)}.items():
        files.append(os.path.join(out, f'surgery-{name}.png'))
        shoot(sc, cam, files[-1], (0.1, -0.35, 1.3), d, 0.95)
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    sheet = os.path.join(out, 'surgery.png')
    os.system(f'montage {" ".join(files)} -tile 4x -geometry +3+3 -background "#111" {sheet}')
    me.materials.clear()
    for m in saved:
        me.materials.append(m)
    me.polygons.foreach_set('material_index', saved_index)
    log('REVIEW', sheet)


# ----------------------------------------------------------------------------- 5. the skeleton
SKELETON = ['root', 'pelvis', 'spine', 'chest', 'neck', 'head', 'clavicle_R', 'upperarm_R', 'forearm_R', 'hand_R',
            'clavicle_L', 'thigh_R', 'shin_R', 'thigh_L', 'shin_L']   # summon_scene's, without its hair and coat
SHOULDER_Z = 1.45           # his left shoulder's joint: on his upper arm's line, at this height
UPPER_ARM_Z = (1.20, 1.37)  # where that line is measured (the sleeve, free of the coat since the cut)
TWISTS = ['forearmTwist1_L', 'forearmTwist2_L']   # each turns a third of the forearm's twist; the hand the last
FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky']
JOINTS = {'thumb': (0.50, 0.78), 'finger': (0.45, 0.75)}   # a chain's two middle joints, as parts of its length
MCP_IN = {'thumb': 0.0, 'finger': 0.0}     # a chain's base lies this much of its free length back from where the web is found
WEB_GROWTH = 1.3            # (found a little past the web itself, where the ring round the finger has grown this much)
FINGER_REACH = {'thumb': 0.025, 'finger': 0.012}   # past its web, a finger still moves the palm this far (fading)
TWIST_BLEND = 0.035         # metres either side of a forearm bone's end over which the skin passes to the next
WRIST_BLEND = 0.025         # metres into the hand from its cut over which the skin passes from forearm to hand
JOINT_BLEND = 0.004         # metres either side of a finger's joint
PALM_LIFT = 0.012           # the palm's surface, this far from its middle plane (metres)
HEAT_MIN_PIECE = 100        # loose pieces smaller than this (faces) are left out of the bone heat (one no bone
                            # is seen from makes its solve fail, for every bone)


def ss(e0, e1, x):
    t = np.clip((np.asarray(x, float) - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def dijkstra(adj, sources, limit=np.inf):
    import heapq
    D = np.full(len(adj), np.inf)
    heap = []
    for s in sources:
        D[s] = 0.0
        heap.append((0.0, s))
    heapq.heapify(heap)
    while heap:
        d, u = heapq.heappop(heap)
        if d > D[u] or d > limit:
            continue
        for v, w in adj[u]:
            if d + w < D[v]:
                D[v] = d + w
                heapq.heappush(heap, (d + w, v))
    return D


def frame(y, z):
    """A bone's orientation (columns X, Y, Z) with Y along `y` and Z toward `z`."""
    y = Vector(y).normalized()
    z = Vector(z)
    z = (z - z.dot(y) * y).normalized()
    x = y.cross(z)
    return Matrix((x, y, z)).transposed()


def upper_arm_line(bm):
    """His left upper arm's line, through the middles of the sleeve's slices (free of the coat): a point
    on it and its direction (up)."""
    co, tri = bm_arrays(bm)
    pts = []
    for z in np.arange(UPPER_ARM_Z[0], UPPER_ARM_Z[1], 0.01):
        loops = slice_loops(co, tri, 2, float(z))
        arm = [P for P, _, closed in loops if closed and not (P[:, 0].min() < SS_BODY_X < P[:, 0].max())
               and P[:, 0].mean() > 0.0 and LOBE[0] * 0.5 < arc(P)[-1] < LOBE[1]]
        if arm:
            pts.append(max(arm, key=lambda P: arc(P)[-1]).mean(0))
    pts = np.array(pts)
    c = pts.mean(0)
    _, _, vt = np.linalg.svd(pts - c)
    u = vt[0] if vt[0][2] > 0 else -vt[0]
    off = np.linalg.norm(pts - c - np.outer((pts - c) @ u, u), axis=1)
    log(f'UPPER ARM {len(pts)} slices of the sleeve: line through {c.round(3)} up {u.round(3)}, middles off it by {off.max() * 1000:.0f} mm at most')
    return c, u


def hand_layout(co, polys, kinds, wrist, palm_n):
    """The grafted hand's fingers, from its surface alone: the five points farthest (over the surface)
    from its cut are the fingertips; going back from each, the middles of the rings at one distance
    from the tip are its line, until the ring spills onto the palm (the web). The finger nearest the
    wrist is the thumb; the others are named in order of their webs' distance from the thumb's."""
    hand_faces = [p for p, k in zip(polys, kinds) if k == HAND]
    ext = {i for p, k in zip(polys, kinds) if k == EXTENSION for i in p}
    hv = sorted({i for p in hand_faces for i in p})
    loc = {v: k for k, v in enumerate(hv)}
    P = co[hv]
    adj = [[] for _ in hv]
    seen = set()
    for p in hand_faces:
        for a, b in zip(p, p[1:] + p[:1]):
            key = (min(a, b), max(a, b))
            if key not in seen:
                seen.add(key)
                w = float(np.linalg.norm(co[a] - co[b]))
                adj[loc[a]].append((loc[b], w))
                adj[loc[b]].append((loc[a], w))
    ring = [loc[i] for i in hv if i in ext]
    Dw = dijkstra(adj, ring)
    free = np.isfinite(Dw)
    tips = []
    while len(tips) < 5:
        cand = np.where(free, Dw, -1.0)
        t = int(np.argmax(cand))
        if cand[t] < 0.05:
            raise RuntimeError(f'only {len(tips)} fingertips found')
        Dt = dijkstra(adj, [t])
        tips.append((t, Dt))
        free &= ~((Dt + Dw < Dw[t] + 0.015) | (Dt < 0.03))
    fingers = []
    for t, Dt in tips:
        # Past the web the ring round it grows into the palm (a ring round the finger's base, widening
        # as it goes): the web is where it has grown WEB_GROWTH times the finger's own width, twice.
        line, spreads, web, over = [], [], None, 0
        for s in np.arange(0.003, 0.17, 0.003):
            band = np.nonzero(np.abs(Dt - s) < 0.0015)[0]
            if len(band) < 3:
                continue
            c = P[band].mean(0)
            spread = np.linalg.norm(P[band] - c, axis=1).max()
            body_ = [x for x, ss_ in zip(spreads, np.arange(0.003, 0.17, 0.003)) if ss_ >= 0.015]
            if s >= 0.03 and body_ and spread > WEB_GROWTH * np.median(body_):
                over += 1
                if over == 2:
                    web = s - 0.003
                    line = line[:-1]
                    break
            else:
                over = 0
            line.append(c)
            spreads.append(spread)
        log(f'  tip {P[t].round(3)} ({Dw[t] * 100:.1f} cm from the cut): ring widths (mm)',
            ' '.join(f'{x * 1000:.0f}' for x in spreads), '| web at', web)
        if web is None or len(line) < 4:
            raise RuntimeError('a finger without a web')
        fingers.append({'tip': P[t], 'line': np.array(line), 'web': web, 'radius': float(np.median(spreads)), 'Dt': Dt})
    thumb = min(fingers, key=lambda f: np.linalg.norm(f['line'][-1] - wrist))
    rest = sorted((f for f in fingers if f is not thumb), key=lambda f: np.linalg.norm(f['line'][-1] - thumb['line'][-1]))
    named = dict(zip(FINGERS, [thumb] + rest))
    for name, f in named.items():
        kind = 'thumb' if name == 'thumb' else 'finger'
        line = f['line']
        u = line[-1] - line[len(line) // 2]
        u /= np.linalg.norm(u)                       # from the finger toward the palm
        base = line[-1] + MCP_IN[kind] * f['web'] * u
        chain = np.vstack([[base], line[::-1], [f['tip']]])
        seg = np.linalg.norm(np.diff(chain, axis=0), axis=1)
        s_ = np.concatenate([[0.0], np.cumsum(seg)])
        at = lambda frac: np.array([np.interp(frac * s_[-1], s_, chain[:, k]) for k in range(3)])
        j1, j2 = (at(x) for x in JOINTS[kind])
        f['joints'] = [base, j1, j2, f['tip']]
        f['kind'] = kind
        log(f'  {name}: tip {np.round(f["tip"], 3)}, free {f["web"] * 100:.1f} cm from its web, '
            f'{f["radius"] * 1000:.1f} mm round its middle, chain {s_[-1] * 100:.1f} cm')
    named['thumb']['joints'][0] = wrist + 0.25 * (named['thumb']['joints'][0] - wrist)   # the thumb's chain starts by the wrist
    base = {n: named[n]['joints'][0] for n in FINGERS[1:]}
    mcp = np.mean(list(base.values()), 0)
    n = np.cross(base['index'] - base['pinky'], base['middle'] - wrist)   # the palm's plane: knuckles and wrist
    n /= np.linalg.norm(n)
    if n @ palm_n < 0:
        n = -n
    log(f'  palm facing {n.round(3)} ({math.degrees(math.acos(np.clip(n @ palm_n, -1, 1))):.0f} degrees from the ARISE forearm\'s line, turned)')
    palm = 0.4 * wrist + 0.6 * mcp + PALM_LIFT * n
    return {'fingers': named, 'hv': np.array(hv), 'Dw': Dw, 'palm': palm, 'palm_n': n, 'mcp_middle': named['middle']['joints'][0]}


def build_rig(info):
    """The armature: summon_scene's body bones set down by BODY_DROP, and his left arm as measured."""
    arm = bpy.data.armatures.new('rig')
    rig = bpy.data.objects.new('rig', arm)
    bpy.context.scene.collection.objects.link(rig)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.edit_bones

    def add(name, head, tail, parent=None, roll=None, connect=False, deform=True):
        b = eb.new(name)
        b.head, b.tail = Vector(head), Vector(tail)
        if roll is not None:
            b.align_roll(Vector(roll))
        if parent:
            b.parent = eb[parent]
            b.use_connect = connect
        b.use_deform = deform
    for name, head, tail, parent, deform in SS.BONES:
        if name in SKELETON:
            dz = 0.0 if name == 'root' else SS.BODY_DROP
            if name == 'clavicle_L':
                tail = tuple(info['shoulder'] + (0, 0, dz))
            add(name, (head[0], head[1], head[2] - dz), (tail[0], tail[1], tail[2] - dz), parent, deform=deform)
    a = info['axis']
    n = info['palm_n']
    roll = perp(a, info['hand']['mcp_middle'] - info['wrist'])   # the palm faces down the forearm at rest: not that
    E, L = info['elbow'], FOREARM_LENGTH
    add('upperarm_L', info['shoulder'], E, 'clavicle_L', roll=roll, connect=True)
    add('forearm_L', E, E + a * L / 3, 'upperarm_L', roll=roll, connect=True)
    add(TWISTS[0], E + a * L / 3, E + a * 2 * L / 3, 'forearm_L', roll=roll, connect=True)
    add(TWISTS[1], E + a * 2 * L / 3, info['wrist'], TWISTS[0], roll=roll, connect=True)
    add('hand_L', info['wrist'], info['hand']['mcp_middle'], TWISTS[1], roll=n, connect=True)
    palm_mid = info['hand']['palm']
    for name, f in info['hand']['fingers'].items():
        J = f['joints']
        for k in range(3):
            if name == 'thumb':   # its nail faces round the palm: it bends across it
                z = (palm_mid - (J[k] + J[k + 1]) / 2)
                z = z / np.linalg.norm(z) + n
            else:
                z = n
            add(f'{name}{k + 1}_L', J[k], J[k + 1], 'hand_L' if k == 0 else f'{name}{k}_L', roll=z, connect=k > 0)
    bpy.ops.object.mode_set(mode='OBJECT')
    for b in arm.bones:
        b.use_deform = b.use_deform and b.name != 'root'
    log('RIG', len(arm.bones), 'bones:', ', '.join(b.name for b in arm.bones))
    return rig


# ----------------------------------------------------------------------------- 6. the weights
def heat(body, reference, rig, skip):
    """Bone heat for every deforming bone but `skip` (the fingers, weighted by hand). Per vertex x bone.
    Blender's solver fails on the mesh once his arm is cut from the coat (on the whole of it, every
    bone), so it is solved on `reference`, the mesh before the cut (the arm still joined to the coat:
    the rules in weights() part them), and each vertex takes the weights of its nearest there."""
    for nm in skip:
        rig.data.bones[nm].use_deform = False
    names = [b.name for b in rig.data.bones if b.use_deform]
    copy = bpy.data.objects.new('heat', reference)
    bpy.context.scene.collection.objects.link(copy)
    bm = bmesh.new()
    bm.from_mesh(copy.data)
    before = (len(bm.verts), len(bm.faces))
    log(f'HEAT on the mesh before the cut: {before[0]} vertices, {before[1]} faces')
    specks = [f for comp in components(bm.faces) if len(comp) < HEAT_MIN_PIECE for f in comp]
    if specks:   # (a piece no bone is seen from makes the whole solve fail)
        bmesh.ops.delete(bm, geom=specks, context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    log(f'  {len(specks)} faces of small loose pieces left out (they take their nearest neighbour\'s weights)')
    bm.to_mesh(copy.data)
    bm.free()
    bpy.ops.object.select_all(action='DESELECT')
    copy.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    cco = positions(copy.data)
    Wc = np.zeros((len(cco), len(names)))
    col_of = {copy.vertex_groups[nm].index: k for k, nm in enumerate(names) if nm in copy.vertex_groups}
    for v in copy.data.vertices:
        for g in v.groups:
            k = col_of.get(g.group)
            if k is not None:
                Wc[v.index, k] = g.weight
    missing = int((Wc.sum(1) < 1e-6).sum())
    log(f'  bone heat left {missing} of {len(cco)} vertices unweighted')
    kd = KDTree(len(cco))
    for i, p in enumerate(cco):
        kd.insert(p, i)
    kd.balance()
    near = np.array([kd.find(p)[1] for p in positions(body.data)])
    bpy.data.objects.remove(copy)
    bpy.data.meshes.remove(reference)
    for nm in skip:
        rig.data.bones[nm].use_deform = True
    return Wc[near], names


def arm_part(me, elbow, top):
    """His left arm below where it stays joined to the shoulder: the vertices joined to his elbow without
    going above `top` (the cut's top)."""
    n = len(me.vertices)
    co = positions(me)
    ed = np.empty(len(me.edges) * 2, np.int64)
    me.edges.foreach_get('vertices', ed)
    ed = ed.reshape(-1, 2)
    adj = [[] for _ in range(n)]
    for a, b in ed:
        adj[a].append(b)
        adj[b].append(a)
    start = int(np.argmin(np.linalg.norm(co - elbow, axis=1)))
    seen = np.zeros(n, bool)
    seen[start] = True
    stack = [start]
    while stack:
        v = stack.pop()
        for w in adj[v]:
            if not seen[w] and co[w, 2] < top:
                seen[w] = True
                stack.append(w)
    return seen, ed


def positions(me):
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def chain_split(tau, L):
    """Along the forearm (metres from the elbow): forearm_L, then the two twist bones, a third each."""
    a = ss(L / 3 - TWIST_BLEND, L / 3 + TWIST_BLEND, tau)
    b = ss(2 * L / 3 - TWIST_BLEND, 2 * L / 3 + TWIST_BLEND, tau)
    return np.stack([1 - a, a - b, b], 1)


def chain_weights(p, J):
    """For points p on a finger: weights on its three bones, from where along its joints J they lie."""
    best = np.full(len(p), np.inf)
    s_at = np.zeros(len(p))
    cum = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(J, axis=0), axis=1))])
    for k in range(3):
        a, b = J[k], J[k + 1]
        ab = b - a
        t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
        d = np.linalg.norm(p - (a + t[:, None] * ab), axis=1)
        closer = d < best
        best[closer] = d[closer]
        s_at[closer] = cum[k] + t[closer] * np.linalg.norm(ab)
    w1 = 1 - ss(cum[1] - JOINT_BLEND, cum[1] + JOINT_BLEND, s_at)
    w3 = ss(cum[2] - JOINT_BLEND, cum[2] + JOINT_BLEND, s_at)
    return np.stack([w1, np.clip(1 - w1 - w3, 0, 1), w3], 1)


def weights(body, rig, info, W_heat, heat_names):
    me = body.data
    co = positions(me)
    n = len(co)
    names = [b.name for b in rig.data.bones if b.use_deform]
    K = {nm: k for k, nm in enumerate(names)}
    W = np.zeros((n, len(names)))
    for k, nm in enumerate(heat_names):
        W[:, K[nm]] = W_heat[:, k]
    kinds = marks(me)
    polys = [list(p.vertices) for p in me.polygons]
    hand_v = np.zeros(n, bool)
    ext_v = np.zeros(n, bool)
    for p, k in zip(polys, kinds):
        if k == HAND:
            hand_v[p] = True
        elif k == EXTENSION:
            ext_v[p] = True
    ext_v &= ~hand_v
    arm, ed = arm_part(me, info['elbow'], info['top'])
    # summon_scene's parts (in its frame): the dagger, rigid in his right hand
    me.transform(Matrix.Translation((0, 0, SS.BODY_DROP)))
    part = SS.part_mask(body)
    me.transform(Matrix.Translation((0, 0, -SS.BODY_DROP)))
    part[hand_v | ext_v] = SS.OTHER
    sword = part == SS.SWORD
    W[sword] = 0
    W[sword, K['hand_R']] = 1
    # the arm and the coat apart: his left arm takes its own bones only (and the chest's near the
    # shoulder); the coat, none of the arm's below the shoulder.
    chain = [K[nm] for nm in names if nm.endswith('_L') and nm not in ('clavicle_L', 'thigh_L', 'shin_L')]
    own = np.zeros(len(names), bool)
    own[chain] = True
    own[[K['clavicle_L'], K['chest']]] = True
    top = info['top']
    W[np.ix_(arm, ~own)] = 0
    low = arm & (co[:, 2] < top - 0.04)
    W[np.ix_(low, [K['clavicle_L'], K['chest']])] = 0
    torso = ~arm & ~sword
    W[np.ix_(torso, chain)] *= ss(top - 0.01, top + 0.05, co[torso, 2])[:, None]
    # what the rules emptied takes its neighbours' weights (as summon_scene does)
    empty = W.sum(1) < 1e-6
    emptied = int(empty.sum())
    for _ in range(200):
        if not empty.any():
            break
        acc = np.zeros_like(W)
        cnt = np.zeros(n)
        for a, b in ((0, 1), (1, 0)):
            ok = ~empty[ed[:, b]] & empty[ed[:, a]]
            np.add.at(acc, ed[ok, a], W[ed[ok, b]] / W[ed[ok, b]].sum(1, keepdims=True))
            np.add.at(cnt, ed[ok, a], 1)
        got = cnt > 0
        W[got] = acc[got] / cnt[got, None]
        empty &= ~got
    if empty.any():
        W[empty, K['spine']] = 1
    W /= W.sum(1, keepdims=True)
    deg = np.zeros(n)
    np.add.at(deg, ed[:, 0], 1)
    np.add.at(deg, ed[:, 1], 1)
    for _ in range(SS.SMOOTH_STEPS):
        acc = np.zeros_like(W)
        np.add.at(acc, ed[:, 0], W[ed[:, 1]])
        np.add.at(acc, ed[:, 1], W[ed[:, 0]])
        W = np.where(deg[:, None] > 0, 0.5 * W + 0.5 * acc / np.maximum(deg, 1)[:, None], W)
        W[sword] = 0
        W[sword, K['hand_R']] = 1
        W[np.ix_(arm, ~own)] = 0
        W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    # the forearm: what it gives to forearm_L, the twists and the hand, shared out along it
    fc = [K['forearm_L'], K[TWISTS[0]], K[TWISTS[1]], K['hand_L']]
    tau = (co - info['elbow']) @ info['axis']
    below = arm & (tau > 0) & ~hand_v
    total = W[np.ix_(below, fc)].sum(1)
    W[np.ix_(below, fc)] = 0
    W[np.ix_(below, fc[:3])] = chain_split(tau[below], FOREARM_LENGTH) * total[:, None]
    # the new forearm: the forearm's bones only
    W[ext_v] = 0
    W[np.ix_(ext_v, fc[:3])] = chain_split(tau[ext_v], FOREARM_LENGTH)
    # the hand: its fingers by where along them each point lies, the palm on hand_L, the wrist passing
    # from the last twist to the hand
    hv, Dw = info['hand']['hv'], info['hand']['Dw']
    ph = co[hv]
    share = np.zeros(len(hv))
    Wh = np.zeros((len(hv), len(names)))
    for name, f in info['hand']['fingers'].items():
        m = ss(f['web'] + FINGER_REACH[f['kind']], f['web'] - 0.003, f['Dt'])
        cw = chain_weights(ph, np.array(f['joints']))
        for k in range(3):
            Wh[:, K[f'{name}{k + 1}_L']] += m * cw[:, k]
        share += m
    over = share > 1
    Wh[over] /= share[over, None]
    share = np.minimum(share, 1)
    h = ss(0.0, WRIST_BLEND, Dw)
    Wh[:, K['hand_L']] += (1 - share) * h
    Wh[:, K[TWISTS[1]]] += (1 - share) * (1 - h)
    W[hv] = Wh
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    W[W < 0.01] = 0
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    # one weight per place (vertices split where parts were cut free share it)
    _, seam, counts = np.unique(co.round(6), axis=0, return_inverse=True, return_counts=True)
    seam = seam.ravel()
    acc = np.zeros((len(counts), len(names)))
    np.add.at(acc, seam, W)
    W = (acc / counts[:, None])[seam]
    # four bones a vertex at most, as the website's skinning takes them (the exporter would drop the
    # rest itself, and the renders here would not show what the website does)
    over = int(((W > 0).sum(1) > 4).sum())
    keep = np.zeros(W.shape, bool)
    np.put_along_axis(keep, np.argsort(-W, axis=1)[:, :4], True, axis=1)
    W = np.where(keep, W, 0)
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    log(f'  {over} vertices had more than four bones: their four largest kept')
    log('WEIGHTS', {nm: int((W[:, k] > 0).sum()) for k, nm in enumerate(names)},
        f'| arm {int(arm.sum())}, hand {int(hand_v.sum())}, new forearm {int(ext_v.sum())}, dagger {int(sword.sum())}, refilled {emptied}')
    Q = np.round(W * 1000).astype(int)   # to a thousandth: one call per bone and weight
    for k, nm in enumerate(names):
        vg = body.vertex_groups.get(nm) or body.vertex_groups.new(name=nm)
        col = Q[:, k]
        for q in np.unique(col[col > 0]):
            vg.add(np.nonzero(col == q)[0].tolist(), q / 1000, 'REPLACE')
    body.parent = rig
    mod = body.modifiers.new('rig', 'ARMATURE')
    mod.object = rig
    return W, names


# ----------------------------------------------------------------------------- 7. poses
FPS = 30
AXES = {'X': Vector((1, 0, 0)), 'Y': Vector((0, 1, 0)), 'Z': Vector((0, 0, 1))}


def update():
    bpy.context.view_layer.update()


def reset(rig):
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector()
    update()


def turn(rig, name, rotations):
    """As jinwoo_rig.pose: rotations about the model's axes (X his left, Y behind him, Z up) as the
    bone's parent carries them, in order; 'T' about the bone's own length, first."""
    pb = rig.pose.bones[name]
    rest = pb.bone.matrix_local.to_3x3()
    q = Quaternion()
    for axis, degrees in sorted(rotations, key=lambda r: r[0] != 'T'):
        a = rest.col[1].normalized() if axis == 'T' else AXES[axis]
        q = Quaternion(a, math.radians(degrees)) @ q
    rq = rest.to_quaternion()
    pb.rotation_quaternion = rq.inverted() @ q @ rq


def carried(pb):
    """The bone's orientation (armature space) as its parent carries it, its own turn left out."""
    rest = pb.bone.matrix_local.to_3x3()
    if pb.parent is None:
        return rest
    return pb.parent.matrix.to_3x3() @ pb.parent.bone.matrix_local.to_3x3().transposed() @ rest


def orient(rig, name, R):
    pb = rig.pose.bones[name]
    pb.rotation_quaternion = (carried(pb).transposed() @ R).to_quaternion()
    update()


def aim(rig, name, direction, twist=0.0):
    """Turns the bone the least way to lie along `direction` (armature space), then `twist` degrees
    about its own length."""
    N = carried(rig.pose.bones[name])
    d = Vector(direction).normalized()
    R = N.col[1].normalized().rotation_difference(d).to_matrix() @ N
    if twist:
        R = Quaternion(d, math.radians(twist)).to_matrix() @ R
    orient(rig, name, R)


def hand_to(rig, y, z):
    """The hand along `y`, its palm facing `z`; what that turns about the forearm is shared out: a
    third by each twist bone, the last third by the hand. Returns that turn (degrees)."""
    for nm in TWISTS:
        rig.pose.bones[nm].rotation_quaternion = Quaternion()
    update()
    H = frame(y, z)
    D = (H @ carried(rig.pose.bones['hand_L']).transposed()).to_quaternion()
    ax = rig.pose.bones['forearm_L'].matrix.to_3x3().col[1].normalized()
    phi = 2 * math.atan2(Vector((D.x, D.y, D.z)).dot(ax), D.w)
    phi = (phi + math.pi) % (2 * math.pi) - math.pi
    for nm in TWISTS:
        rig.pose.bones[nm].rotation_quaternion = Quaternion((0, 1, 0), phi / 3)
    update()
    orient(rig, 'hand_L', H)
    return math.degrees(phi)


def fingers(rig, spec):
    """Each finger: (base, middle, end) bend toward the palm and the base's spread, degrees."""
    for name, (a, b, c, spread) in spec.items():
        for k, deg in enumerate((a, b, c)):
            q = Quaternion((1, 0, 0), math.radians(deg))
            if k == 0 and spread:
                q = q @ Quaternion((0, 0, 1), math.radians(spread))
            rig.pose.bones[f'{name}{k + 1}_L'].rotation_quaternion = q


def apply_pose(rig, P):
    """A pose: 'body' bone -> rotations (turn); 'clavicle' rotations; 'upper', 'fore' directions;
    'upper_twist' degrees; 'hand' (y, z); 'fingers' (spec)."""
    reset(rig)
    for name, rots in P.get('body', {}).items():
        turn(rig, name, rots)
    update()
    aim(rig, 'upperarm_L', P['upper'], float(P.get('upper_twist', 0.0)))
    aim(rig, 'forearm_L', P['fore'])
    phi = hand_to(rig, P['hand'][0], P['hand'][1])
    fingers(rig, P.get('fingers', {}))
    update()
    return phi


def perp(v, to):
    """`to`, made square to `v` (and unit)."""
    v, to = np.asarray(v, float), np.asarray(to, float)
    v = v / np.linalg.norm(v)
    w = to - (to @ v) * v
    return w / np.linalg.norm(w)


def unit(*v):
    v = np.array(v, float)
    return v / np.linalg.norm(v)


def key_poses(info):
    """The poses the clips are made of (armature space: X his left, -Y toward the viewer, Z up).
    ARISE is the ARISE model's: his forearm along its forearm, his hand turned as its hand is (every
    finger as modelled). The System: forearm toward the viewer, palm up, fingers easing."""
    a = info['axis']
    u0 = info['elbow'] - info['shoulder']
    u0 /= np.linalg.norm(u0)
    R = info['turn'] / np.linalg.norm(info['turn'][:, 0])        # ARISE hand -> his, at rest (no scale)
    hand_y = info['hand']['mcp_middle'] - info['wrist']
    arise_hand = (R.T @ hand_y, R.T @ info['palm_n'])               # as the ARISE model holds it
    curled = {f: (38, 60, 38, 0) for f in FINGERS[1:]} | {'thumb': (12, 24, 18, 0)}
    half = {f: (20, 30, 18, 0) for f in FINGERS[1:]} | {'thumb': (6, 12, 8, 0)}
    eased = {f: (10, 16, 10, 0) for f in FINGERS[1:]} | {'thumb': (4, 8, 6, 0)}
    open_ = {f: (0, 0, 0, 0) for f in FINGERS}
    idle = {'body': {}, 'upper': u0, 'fore': a, 'hand': (a, perp(a, (-0.45, 0.89, 0.0))), 'fingers': curled}
    lean = {'spine': [('X', 2)], 'chest': [('X', 3), ('Z', -9)], 'neck': [('X', -1)], 'head': [('X', -4), ('Z', 7)],
            'clavicle_L': [('Y', -7), ('Z', -8)], 'upperarm_R': [('X', 9)]}
    arise_fore = info['arise_axis']
    arise = {'body': lean, 'upper': unit(-0.08, -1.0, 0.03), 'fore': arise_fore, 'hand': arise_hand, 'fingers': open_}
    out = {'body': {'chest': [('Z', -3)], 'clavicle_L': [('Y', -3)]},
           'upper': unit(*(u0 + (0.12, 0.22, 0.0))), 'fore': unit(-0.10, -0.55, -0.62),
           'hand': (unit(-0.10, -0.55, -0.62), perp(unit(-0.10, -0.55, -0.62), (-0.2, 0.2, -0.95))), 'fingers': half}
    reach = {'body': {'spine': [('X', 1.5)], 'chest': [('X', 2), ('Z', -7)], 'head': [('X', -3), ('Z', 5)],
                      'clavicle_L': [('Y', -5), ('Z', -6)], 'upperarm_R': [('X', 6)]},
             'upper': unit(-0.06, -0.92, -0.25), 'fore': unit(-0.05, -1.0, 0.0), 'hand': arise_hand,
             'fingers': {f: (12, 18, 10, 0) for f in FINGERS}}
    sys_fore = unit(-0.16, -0.97, 0.16)
    system = {'body': {'spine': [('X', 1)], 'chest': [('Z', -5)], 'head': [('X', 7), ('Z', 3)],
                       'clavicle_L': [('Z', -5)], 'upperarm_R': [('X', 4)]},
              'upper': unit(0.10, -0.55, -0.83), 'fore': sys_fore,
              'hand': (unit(*(sys_fore + (0, 0, 0.12))), (0.0, 0.0, 1.0)), 'fingers': eased}
    turning = {'body': {'spine': [('X', 1.5)], 'chest': [('X', 1), ('Z', -7)], 'head': [('X', 2), ('Z', 5)],
                        'clavicle_L': [('Y', -3), ('Z', -6)], 'upperarm_R': [('X', 6)]},
               'upper': unit(0.02, -0.80, -0.55), 'fore': unit(-0.12, -0.99, 0.08),
               'hand': (unit(-0.12, -0.99, 0.35), perp(unit(-0.12, -0.99, 0.35), (-0.9, 0.0, 0.45))), 'fingers': half}
    lowering = {'body': {'chest': [('Z', -2)]}, 'upper': unit(*(u0 + (0.08, 0.10, 0.0))), 'fore': unit(-0.15, -0.45, -0.85),
                'hand': (unit(-0.15, -0.45, -0.85), perp(unit(-0.15, -0.45, -0.85), (-0.45, 0.89, 0.0))), 'fingers': half}
    return {'idle': idle, 'out': out, 'reach': reach, 'arise': arise, 'turning': turning, 'system': system,
            'lowering': lowering}


def breathing(P, t, period, amount=1.0, arm=0.0):
    """P with a breath at phase t of `period` seconds: the chest rising, the head drifting, the
    shoulders lifting a little; `arm` moves the left arm with it (metres of the forearm's tip)."""
    tau = 2 * math.pi
    b = (1 - math.cos(tau * t / period)) / 2
    drift = math.sin(tau * t / period + 1.1)
    Q = {k: v for k, v in P.items()}
    body = {k: list(v) for k, v in P['body'].items()}
    add = lambda bone, rots: body.__setitem__(bone, body.get(bone, []) + rots)
    add('chest', [('X', -1.2 * b * amount)])
    add('spine', [('X', 0.5 * b * amount)])
    add('head', [('Z', 1.5 * drift * amount), ('X', 0.8 * math.sin(tau * t / period + 2.3) * amount)])
    add('clavicle_L', [('Y', -1.2 * b * amount)])
    add('clavicle_R', [('Y', 1.2 * b * amount)])
    Q['body'] = body
    if arm:
        Q['fore'] = unit(*(np.asarray(P['fore']) + (0, 0, arm * (b - 0.5))))
    return Q


def fcurves(action):
    try:
        return list(action.fcurves)
    except AttributeError:   # layered actions
        return [fc for layer in action.layers for strip in layer.strips for bag in strip.channelbags for fc in bag.fcurves]


CLIP_TIMES = {   # seconds, whole frames at FPS; the website's choreography.ts (RIG) times its effects to these
    'Idle_Loop': 4.0, 'Idle_To_Arise': 1.3, 'Arise_Loop': 3.0, 'Arise_To_System': 1.2, 'System_Loop': 3.0,
    'System_To_Idle': 1.3,
}
ARISE_APEX = 1.0   # Idle_To_Arise: his hand open at the end of the thrust (the shout's word)


def clips(rig, P):
    sc = bpy.context.scene
    sc.render.fps, sc.render.fps_base = FPS, 1.0   # the exporter's seconds are frames at the scene's rate (24 by default)
    T = CLIP_TIMES
    loop = lambda base, period, step, amount=1.0, arm=0.0: [
        (t, breathing(base, t, period, amount, arm)) for t in np.arange(0, period + 1e-6, step)]
    spec = {
        'Idle_Loop': (loop(P['idle'], T['Idle_Loop'], 0.5), True),
        'Idle_To_Arise': ([(0.0, P['idle']), (0.40, P['out']), (0.78, P['reach']), (ARISE_APEX, P['arise']),
                           (T['Idle_To_Arise'], P['arise'])], False),
        'Arise_Loop': (loop(P['arise'], T['Arise_Loop'], 0.375, 1.0, 0.012), True),
        'Arise_To_System': ([(0.0, P['arise']), (0.5, P['turning']), (1.0, P['system']), (T['Arise_To_System'], P['system'])], False),
        'System_Loop': (loop(P['system'], T['System_Loop'], 0.375, 1.0, 0.015), True),
        'System_To_Idle': ([(0.0, P['system']), (0.6, P['lowering']), (T['System_To_Idle'], P['idle'])], False),
    }
    ad = rig.animation_data_create()
    made = {}
    for name, (keys, cyclic) in spec.items():
        action = bpy.data.actions.new(name)
        ad.action = action
        prev = {}
        twists = []
        for sec, pose in keys:
            twists.append(apply_pose(rig, pose))
            f = round(sec * FPS)
            for pb in rig.pose.bones:
                q = pb.rotation_quaternion.copy()
                if pb.name in prev and q.dot(prev[pb.name]) < 0:
                    q.negate()
                    pb.rotation_quaternion = q
                prev[pb.name] = q
                pb.keyframe_insert('rotation_quaternion', frame=f)
        for fc in fcurves(action):
            for k in fc.keyframe_points:
                k.interpolation = 'BEZIER'
                k.handle_left_type = k.handle_right_type = 'AUTO_CLAMPED'
            if cyclic:
                fc.modifiers.new('CYCLES')
            fc.update()
        made[name] = (action, round(T[name] * FPS))
        log(f'CLIP {name}: {T[name]} s, {len(keys)} keys, forearm twist {min(twists):+.0f}..{max(twists):+.0f} degrees')
    ad.action = None
    reset(rig)
    for name, (action, end) in made.items():   # one NLA track per clip: each becomes a glTF animation of that name
        track = ad.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 0, action)
        strip.action_frame_start, strip.action_frame_end = 0, end
        track.mute = True
    return made, P


# ----------------------------------------------------------------------------- his hand in the pocket
IDLE_LOOKS = {   # from his hip toward the website's camera: ahead, as he turns toward the pointer, above and below
    'ahead': (0.0, -1.0, 0.05), 'his left': (0.27, -0.96, 0.05), 'his right': (-0.27, -0.96, 0.05),
    'above': (0.0, -0.98, 0.18), 'below': (0.0, -0.99, -0.17)}
IDLE_TILT = (0, 5, 10)             # degrees the forearm may lean into the coat (about the elbow)
IDLE_FLEX = (30, 45, 60)           # degrees the wrist may bend toward the palm
IDLE_SIDE = (-30, -15, 0)          # and sideways
IDLE_CURLS = {                     # the fingers: curled, then into a loose fist
    'curled': {f: (55, 78, 52, 0) for f in FINGERS[1:]} | {'thumb': (22, 34, 26, 0)},
    'fist': {f: (72, 95, 68, 0) for f in FINGERS[1:]} | {'thumb': (32, 42, 32, 0)}}
IDLE_REACH = 0.5                   # metres round his wrist where anything may hide the hand


def hand_seen(body, polys, hand_face, hand_verts, looks):
    """For each direction: how many of the hand's vertices a camera that way sees (a ray from the
    vertex toward it meets nothing but the hand itself). The posed mesh, as the Armature modifier
    leaves it."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = body.evaluated_get(dg)
    m = ev.to_mesh()
    co = np.empty(len(m.vertices) * 3)
    m.vertices.foreach_get('co', co)
    ev.to_mesh_clear()
    co = co.reshape(-1, 3)
    bvh = BVHTree.FromPolygons(co.tolist(), polys)
    counts = []
    for d in looks:
        d = Vector(d).normalized()
        n = 0
        for i in hand_verts:
            o = Vector(co[i]) + d * 1e-4
            for _ in range(16):
                hit, _, fi, _ = bvh.ray_cast(o, d)
                if hit is None:
                    n += 1
                    break
                if not hand_face[fi]:
                    break
                o = hit + d * 1e-4
        counts.append(n)
    return counts


def fit_idle(body, rig, P):
    """His idle left hand is in the coat's pocket: none of it may show from the website's camera.
    The forearm goes into the pocket as the standing model's did, along the coat's front, so a hand
    held straight on comes out of it again. The forearm leans a little into the coat (along the
    pocket's patch's inward normal), the wrist is bent and the fingers curled: the least of those that
    hides the hand from the most directions in IDLE_LOOKS (the search is in the log). From straight on,
    his left, above and below, none of it shows; from his right, a dozen of the wrist's vertices, where
    it joins the new forearm at the coat's surface (that look is 15.6 degrees round: the website turns
    him 12 at most)."""
    me = body.data
    kinds = marks(me)
    co = positions(me)
    wrist = np.array(rig.data.bones['hand_L'].head_local[:])
    polys, hand_face = [], []
    for p, k in zip(me.polygons, kinds):
        vs = tuple(p.vertices)
        if np.linalg.norm(co[vs[0]] - wrist) < IDLE_REACH:
            polys.append(vs)
            hand_face.append(k == HAND)
    hand_verts = sorted({v for p, h in zip(polys, hand_face) if h for v in p})
    looks = list(IDLE_LOOKS.values())
    # into the coat: the pocket's patch's normal, turned away from his middle
    pocket = [p for p, k in zip(me.polygons, kinds) if k == POCKET]
    n = Vector(np.mean([p.normal[:] for p in pocket], 0)).normalized()
    at = np.mean([p.center[:] for p in pocket], 0)
    if n.dot(Vector((at[0] - SS_BODY_X, at[1] + 0.05, 0.0))) < 0:
        n = -n
    base = P['idle']
    a = Vector(base['fore']).normalized()
    lean_axis = a.cross(-n).normalized()
    tried = []
    for tilt in IDLE_TILT:
        T = Matrix.Rotation(math.radians(tilt), 3, lean_axis)
        y0, z0 = (T @ Vector(base['hand'][0])).normalized(), (T @ Vector(base['hand'][1])).normalized()
        x0 = y0.cross(z0).normalized()
        for rank, (curl, spec) in enumerate(IDLE_CURLS.items()):
            for flex in IDLE_FLEX:
                for side in IDLE_SIDE:
                    R = Matrix.Rotation(math.radians(side), 3, z0) @ Matrix.Rotation(math.radians(flex), 3, x0)
                    pose = dict(base, fore=np.array(T @ a), hand=(np.array(R @ y0), np.array(R @ z0)), fingers=spec)
                    apply_pose(rig, pose)
                    seen = hand_seen(body, polys, hand_face, hand_verts, looks)
                    cost = 2 * tilt + abs(flex) + abs(side) + 15 * rank
                    tried.append((sum(seen), cost, curl, tilt, flex, side, seen, pose))
    tried.sort(key=lambda t: t[:2])
    log(f'IDLE the hand in the pocket: {len(hand_verts)} vertices of the hand; into the coat {np.round(-np.array(n), 2)}; '
        f'seen ({", ".join(IDLE_LOOKS)}) for the best:')
    for total, cost, curl, tilt, flex, side, seen, _ in tried[:8]:
        log(f'  forearm {tilt:+3d} into the coat, wrist {flex:+3d} toward the palm, {side:+3d} sideways, fingers {curl:7s}: seen {seen}')
    if tried[0][0]:
        log('  WARNING: no pose tried hides the whole hand')
    reset(rig)
    return tried[0][-1]


def show(rig, made, name, seconds):
    ad = rig.animation_data
    ad.action = made[name][0] if name else None
    if not name:
        reset(rig)
    bpy.context.scene.frame_set(round(seconds * FPS))
    update()


# ----------------------------------------------------------------------------- 8. export
def export(body, rig, path, quality):
    """The skinned model and its clips (one NLA track each), uncompressed, the clips sampled at every
    frame: pack-rig.mjs quantises and compresses it for the website."""
    for track in rig.animation_data.nla_tracks:
        track.mute = False
    rig.animation_data.action = None
    reset(rig)
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_yup=True,
        export_materials='EXPORT', export_image_format='WEBP', export_image_quality=quality, export_texcoords=True,
        export_normals=True, export_vertex_color='ACTIVE', export_all_vertex_colors=False,
        export_skins=True, export_influence_nb=4, export_def_bones=True,
        export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_frame_step=1,
        export_optimize_animation_size=False, export_meshopt_compression_enable=False)
    for track in rig.animation_data.nla_tracks:
        track.mute = True
    log('EXPORTED', path, os.path.getsize(path), 'bytes')


# ----------------------------------------------------------------------------- review: the poses
REVIEW_POSES = [('rest', None, 0.0), ('idle', 'Idle_Loop', 0.0), ('pulling out', 'Idle_To_Arise', 0.4),
                ('reaching', 'Idle_To_Arise', 0.78), ('ARISE', 'Arise_Loop', 0.0), ('turning', 'Arise_To_System', 0.5),
                ('System', 'System_Loop', 0.0), ('lowering', 'System_To_Idle', 0.6)]


def site_look(body, image):
    """The website's look on him (wanderer.setup_look: his texture times the ink in 'Color', one hard
    step to the tinted shadow, the ink line round him), on a transparent film."""
    WD.setup_look(body, image)
    for m in body.data.materials:
        for n in m.node_tree.nodes:
            if n.type == 'ATTRIBUTE':
                n.attribute_name = body.data.color_attributes.active_color.name


def wind_look(body):
    """The wind's weights (the colour's alpha): white where the website's wind moves him."""
    m, nt, em = WD.emission_material('wind')
    attr = nt.nodes.new('ShaderNodeAttribute')
    attr.attribute_name = body.data.color_attributes.active_color.name
    nt.links.new(attr.outputs['Alpha'], em.inputs['Color'])
    return m


def bone_head(rig, name):
    return np.array((rig.matrix_world @ rig.pose.bones[name].head)[:])


def flatten(files, sheet, tile, geometry):
    """A contact sheet of transparent renders, on the hero's dusk grey."""
    os.system(f'montage {" ".join(files)} -tile {tile} -geometry {geometry} -background "#5b5e6b" {sheet}')


def review_poses(body, rig, made, image, arise_path, out):
    """In the website's look: each pose from the front (as the website shows him) and from his left;
    close-ups of the idle hand in the pocket (from IDLE_LOOKS' directions), of the coat where the arm
    lay and of the armpit in ARISE, and of the System's palm; the wind's weights at rest; and the
    ARISE model beside his ARISE, from the front."""
    os.makedirs(out, exist_ok=True)
    sc = bpy.context.scene
    cam = sc.camera or camera(sc)
    site_look(body, image)
    sc.render.resolution_x, sc.render.resolution_y = 560, 760
    files = []
    for label, clip, t in REVIEW_POSES:
        show(rig, made, clip, t)
        for view, d in (('front', (0, -1, 0.05)), ('left', (1, -0.25, 0.05))):
            files.append(os.path.join(out, f'pose-{label.replace(" ", "-")}-{view}.png'))
            shoot(sc, cam, files[-1], (-0.08, 0, 1.0), d, 2.3)
    sheet = os.path.join(out, 'poses.png')
    flatten(files, sheet, '4x', '280x380+2+2')
    # close-ups
    sc.render.resolution_x = sc.render.resolution_y = 520
    close = []
    show(rig, made, 'Idle_Loop', 0.0)
    wrist = bone_head(rig, 'hand_L')
    for view, d in list(IDLE_LOOKS.items()) + [('side', (1, -0.15, 0.05))]:
        close.append(os.path.join(out, f'close-idle-{view.replace(" ", "-")}.png'))
        shoot(sc, cam, close[-1], wrist + (0, 0, -0.03), d, 0.45)
    show(rig, made, 'Arise_Loop', 0.0)
    for view, d, at in (('coat-front', (0, -1, 0.05), (0.08, -0.2, 1.02)), ('coat-left', (1, -0.25, 0.05), (0.1, -0.15, 1.02)),
                        ('armpit-front', (0.2, -1, -0.1), (0.1, -0.15, 1.3)), ('armpit-below', (0.6, -0.5, -0.6), (0.1, -0.15, 1.3))):
        close.append(os.path.join(out, f'close-arise-{view}.png'))
        shoot(sc, cam, close[-1], at, d, 0.5)
    show(rig, made, 'System_Loop', 0.0)
    palm = bone_head(rig, 'middle1_L')
    for view, d in (('front', (0, -1, 0.05)), ('above', (0.2, -0.6, 0.8)), ('left', (1, -0.25, 0.05))):
        close.append(os.path.join(out, f'close-system-{view}.png'))
        shoot(sc, cam, close[-1], palm, d, 0.45)
    flatten(close, os.path.join(out, 'close.png'), '4x', '390x390+2+2')
    # the same places in ARISE, the surgery in colour (as review_surgery marks it)
    saved = list(body.data.materials)
    saved_index = np.empty(len(body.data.polygons), np.int32)
    body.data.polygons.foreach_get('material_index', saved_index)
    body.data.materials.clear()
    for m in look(image):
        body.data.materials.append(m)
    body.data.polygons.foreach_set('material_index', marks(body.data))
    ink = body.modifiers.get('ink')   # the outline shell takes the next material: not for this
    if ink:
        ink.show_render = False
    show(rig, made, 'Arise_Loop', 0.0)
    marked = []
    for view, d, at in (('coat-front', (0, -1, 0.05), (0.08, -0.2, 1.02)), ('coat-left', (1, -0.25, 0.05), (0.1, -0.15, 1.02)),
                        ('armpit-front', (0.2, -1, -0.1), (0.1, -0.15, 1.3)), ('armpit-below', (0.6, -0.5, -0.6), (0.1, -0.15, 1.3))):
        marked.append(os.path.join(out, f'marks-arise-{view}.png'))
        shoot(sc, cam, marked[-1], at, d, 0.5)
    flatten(marked, os.path.join(out, 'marks.png'), '4x', '390x390+2+2')
    if ink:
        ink.show_render = True
    body.data.materials.clear()
    for m in saved:
        body.data.materials.append(m)
    body.data.polygons.foreach_set('material_index', saved_index)
    # the wind's weights, at rest
    saved = list(body.data.materials)
    body.data.materials.clear()
    body.data.materials.append(wind_look(body))
    show(rig, made, None, 0)
    sc.render.resolution_x, sc.render.resolution_y = 560, 760
    wind = []
    for view, d in (('front', (0, -1, 0.05)), ('left', (1, -0.25, 0.05)), ('back', (0, 1, 0.05))):
        wind.append(os.path.join(out, f'wind-{view}.png'))
        shoot(sc, cam, wind[-1], (-0.08, 0, 1.0), d, 2.3)
    flatten(wind, os.path.join(out, 'wind.png'), '3x', '280x380+2+2')
    body.data.materials.clear()
    for m in saved:
        body.data.materials.append(m)
    # his ARISE beside the ARISE model's
    show(rig, made, 'Arise_Loop', 0.0)
    a = os.path.join(out, 'arise-rig.png')
    shoot(sc, cam, a, (-0.08, 0, 1.2), (0, -1, 0.05), 1.6)
    body.hide_render = True
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=arise_path)
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.type == 'MESH':
            m = look(next(n.image for mm in o.data.materials for n in mm.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image))[0]
            o.data.materials.clear()
            o.data.materials.append(m)
    b = os.path.join(out, 'arise-model.png')
    shoot(sc, cam, b, (-0.08, 0, 1.2), (0, -1, 0.05), 1.6)
    for o in new:
        bpy.data.objects.remove(o)
    body.hide_render = False
    flatten([a, b], os.path.join(out, 'arise-compare.png'), '2x', '560x760+2+2')
    show(rig, made, None, 0)
    log('REVIEW', sheet, 'close.png wind.png arise-compare.png')


# ----------------------------------------------------------------------------- the website's poster
# The poster's window round him: HERO.character.frame (src/app/components/dragon/hero.ts), which the
# page's layout is built on (where the dragon stands, how thick his outline is). The poster keeps it;
# the log's FITS line is the window fitted round this pose, for comparison.
POSTER_FRAME = {'left': -0.7064, 'right': 0.6314, 'bottom': -0.1133, 'top': 2.1638}


def poster(body, rig, made, image, out):
    """src/assets/jinwoo-poster.webp, shown until the page draws him: his first frame there (Idle_Loop
    at 0 s), as wanderer.poster renders a still model (the hero camera's view, the website's look), on a
    copy of the posed mesh. Then the scene is as it was, for the review."""
    show(rig, made, 'Idle_Loop', 0.0)
    sc = bpy.context.scene
    before, camera_was = set(bpy.data.objects), sc.camera
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(body.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    me.transform(body.matrix_world)
    still = bpy.data.objects.new('poster', me)
    sc.collection.objects.link(still)
    body.hide_render = True
    site_look(still, image)
    WD.poster(still, os.path.join(out, 'jinwoo-poster.png'), frame=POSTER_FRAME)
    body.hide_render = False
    for o in set(bpy.data.objects) - before:   # the copy, the light and the camera it brought
        bpy.data.objects.remove(o)
    bpy.data.meshes.remove(me)
    sc.camera = camera_was
    show(rig, made, None, 0)


# ----------------------------------------------------------------------------- main
def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(args) < 3:
        print(__doc__)
        sys.exit(2)
    standing, arise_path, out = (os.path.abspath(a) for a in args[:3])
    review = 'review' in args[3:]   # renders of the poses and clips ('surgery' also of the surgery)
    os.makedirs(out, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = import_mesh(standing, 'jinwoo')
    img, px = texture(body)

    # 1. the dagger's tip and the coat's hem, free (summon_scene works in the sculpt's frame: up by BODY_DROP)
    body.data.transform(Matrix.Translation((0, 0, SS.BODY_DROP)))
    part = SS.free_parts(body, SS.part_mask(body))
    body.data.transform(Matrix.Translation((0, 0, -SS.BODY_DROP)))
    reference = body.data.copy()   # for the bone heat (see heat())

    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.faces.layers.int.new('surgery')
    # where to sample the coat's navy: round his left armpit, before it is cut
    near_arm = [f for f in bm.faces if (f.calc_center_median() - Vector((0.08, -0.16, 1.32))).length < 0.08]
    navy = swatch(bm, px, near_arm, 'navy')
    near_fore = [f for f in bm.faces if (f.calc_center_median() - Vector((0.11, -0.22, 1.12))).length < 0.06]
    skin = swatch(bm, px, near_fore, 'skin')
    arm = free_upper_arm(bm, px, navy)   # (each closing marked and painted navy as it is made)
    fore = free_forearm(bm, px, navy)
    scars(bm, px, navy)

    # 4. the hand, its pixels in a strip added to his texture (his own UVs squeezed into the rest)
    hand = arise_hand(arise_path)
    tex_px, squeeze, uv_new = hand_texture(px, hand)
    uvl = bm.loops.layers.uv.active
    for f in bm.faces:
        for l in f.loops:
            l[uvl].uv = (l[uvl].uv[0], l[uvl].uv[1] * squeeze)
    graft = graft_hand(bm, hand, fore, uv_new, (skin[0], skin[1] * squeeze))
    line_c, line_u = upper_arm_line(bm)
    open_edges = [e for e in bm.edges if len(e.link_faces) == 1]
    loops = sorted((l for l in edge_loops(open_edges)), key=len, reverse=True)
    log('OPEN EDGES after the surgery:', len(open_edges), '| loops', [(len(l) - 1, tuple(np.round(np.mean([v.co[:] for v in l], 0), 3))) for l in loops[:12]])
    shading(bm)
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()
    drop_custom_normals(body)
    heal(body.data)
    log('MARKS', {MARK_NAMES.get(int(k), 'other'): int(n) for k, n in zip(*np.unique(marks(body.data), return_counts=True))})
    img = bpy.data.images.new('jinwoo', tex_px.shape[1], tex_px.shape[0], alpha=False)
    img.pixels.foreach_set(tex_px.ravel())
    img.pack()
    for m in body.data.materials:
        for n in m.node_tree.nodes:
            if n.type == 'TEX_IMAGE':
                n.image = img
    if 'surgery' in args[3:]:
        review_surgery(body, img, os.path.join(out, 'review'), arm, graft)

    # 5. the skeleton
    me = body.data
    co = positions(me)
    kinds = marks(me)
    polys = [list(p.vertices) for p in me.polygons]
    a = fore['axis']
    shoulder = line_c + line_u * ((SHOULDER_Z - line_c[2]) / line_u[2])
    # where the upper arm's line passes closest to the forearm's: the elbow, as the sleeve has it
    w0 = line_c - fore['centre']
    b_ = line_u @ a
    d_, e_ = line_u @ w0, a @ w0
    sc = (b_ * e_ - d_) / (1 - b_ * b_)
    tc = (e_ - b_ * d_) / (1 - b_ * b_)
    near_elbow = (line_c + sc * line_u + fore['centre'] + tc * a) / 2
    log(f'SHOULDER {shoulder.round(3)}; ELBOW {graft["elbow"].round(3)} (the sleeve\'s line passes '
        f'{np.linalg.norm(near_elbow - graft["elbow"]) * 100:.1f} cm from it)')
    R = graft['turn'] / hand['scale']
    info = {'axis': a, 'elbow': graft['elbow'], 'wrist': graft['wrist'], 'shoulder': shoulder, 'turn': graft['turn'],
            'arise_axis': hand['axis'], 'top': min(e[2] for e in arm['ends']) - 0.003}
    info['hand'] = hand_layout(co, polys, kinds, graft['wrist'], R @ hand['axis'])
    info['palm_n'] = info['hand']['palm_n']
    rig = build_rig(info)

    # 6. the weights
    finger_bones = [f'{nm}{k}_L' for nm in FINGERS for k in (1, 2, 3)]
    W_heat, heat_names = heat(body, reference, rig, finger_bones)
    weights(body, rig, info, W_heat, heat_names)

    # 7. the clips, 8. the file
    P = key_poses(info)
    P['idle'] = fit_idle(body, rig, P)
    made, P = clips(rig, P)
    path = os.path.join(out, 'jinwoo.glb')
    export(body, rig, path, quality=90)
    palm = info['hand']['palm']
    n = info['palm_n']
    site = lambda v: [round(float(v[0]), 4), round(float(v[2]), 4), round(float(-v[1]), 4)]
    log(f'PALM palm: {site(palm)}, facing: {site(n)}  (at rest, on hand_L: HERO.character.system)')
    if 'poster' in args[3:]:   # before the review: it bakes his pose, and the review's look adds the ink shell
        poster(body, rig, made, img, out)
    if review:
        review_poses(body, rig, made, img, arise_path, os.path.join(out, 'review'))


if __name__ == '__main__':
    main()
