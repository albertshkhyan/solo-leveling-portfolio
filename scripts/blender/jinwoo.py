"""
Prepares the hero's Sung Jinwoo model for the website from the Sketchfab download
("Sung Jinwoo" by pgmugo1998, CC-BY-4.0 — see ATTRIBUTIONS.md).

The source is one fused, uncoloured sculpt (430k triangles, no UVs, no materials). Its head is
replaced by a head generated with Meshy AI (a GLB, untextured: see ATTRIBUTIONS.md). This script
  1. welds the sculpt and drops stray fragments,
  2. paints it: each region (hair, skin, coat, ...) grows over the surface from the seed points in
     SEEDS and stops in the creases between the parts,
  3. cuts the arms and hands free of the coat, takes its head off and puts the generated one on,
     painted the same way (HEAD, HEAD_SEEDS),
  4. darkens the creases, like inked lines, and reduces it to a web-sized mesh,
  5. stands it on z = 0 facing -Y and exports a GLB with the colours in COLOR_0 (no textures),
  6. renders a transparent poster through the hero camera (the page shows it until WebGL starts).

  blender -b --factory-startup --python scripts/blender/jinwoo.py -- path/to/sung_jinwoo/scene.gltf path/to/head.glb OUT_DIR

Writes OUT_DIR/jinwoo.glb, OUT_DIR/jinwoo-poster.png, and for checking the painting
OUT_DIR/jinwoo-painted.blend (full resolution) and jinwoo-seeds.json (where each seed landed). Views used for seeds: `front` looks at his face, `back`
from behind, `left` / `right` from his left / right side; the first number is x (front, back) or
y (left, right), the second is z, both in the source model's own units (it is about 1.9 tall,
centred on the origin, z up, facing -y).
"""
import bpy, bmesh, heapq, json, math, os, sys
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

# ----------------------------------------------------------------------------- the paint
PALETTE = {
    'hair': '#17171f',
    'skin': '#f1c5a3',
    'coat': '#181d33',
    'stole': '#2a3556',
    'shirt': '#e6e8f2',
    'silver': '#7b88ad',
    'armor': '#253352',
    'belt': '#0d0d13',
    'trousers': '#151926',
    'boots': '#0d0d12',
}

# Whole boxes that can only be one thing: label, (x0, x1), (y0, y1), (z0, z1).
BOXES = [
    ('hair', (-1, 1), (-1, 1), (0.835, 1.0)),
    ('hair', (-0.11, 0.11), (0.035, 1), (0.775, 0.835)),
    ('boots', (-1, 1), (-1, 1), (-1.0, -0.875)),
    ('skin', (-0.29, -0.225), (0.08, 0.21), (-0.10, -0.02)),    # right hand, hanging behind the hip
    ('skin', (0.205, 0.285), (-0.16, -0.06), (-0.11, -0.02)),   # left hand, in front of it
]


# Where a colour may go at all (same box format); a colour not listed here may go anywhere.
LIMITS = {
    'armor': [((0.13, 1), (-1, 1), (0.385, 0.56)), ((0.165, 1), (-1, 1), (0.56, 0.70)),   # pauldron, upper-arm plates
              ((-0.125, 0.165), (0.04, 1), (0.235, 0.47)),                                # back plate
              ((-1, -0.17), (-1, 1), (0.025, 0.13)), ((0.17, 1), (-1, 1), (0.025, 0.13))],   # cuffs
    'silver': [((-0.18, -0.10), (-1, 0), (0.40, 0.58)), ((0.02, 0.125), (-1, 0), (0.35, 0.60)),   # chest filigree
               ((-0.07, 0.06), (-1, 0), (-0.06, 0.165))],                                         # belt chain
    'skin': [((-0.10, 0.10), (-1, 0.07), (0.60, 0.80)), ((-0.30, -0.21), (0.06, 0.22), (-0.13, 0.045)),
             ((0.19, 0.29), (-0.17, -0.05), (-0.13, 0.045))],
    'shirt': [((-0.10, 0.03), (-1, 0), (0.19, 0.625))],
    'belt': [((-0.20, 0.10), (-1, 0), (0.09, 0.20))],
    'hair': [((-1, 1), (-1, 1), (0.72, 1.0))],
    'boots': [((-1, 1), (-1, 1), (-1.0, -0.84))],
}


def grid(xs, zs):
    return [(x, z) for x in xs for z in zs]


def span(a, b, step):
    n = int(round((b - a) / step))
    return [round(a + i * step, 4) for i in range(n + 1)]


# Points picked on the orthographic views: label -> view -> [(x or y, z), ...].
SEEDS = {
    'hair': {
        'front': [(-0.06, 0.78), (0.03, 0.775), (-0.02, 0.80), (0.05, 0.80), (-0.09, 0.80), (0.075, 0.81), (-0.12, 0.83)],
        'left': [(0.0, 0.81), (-0.05, 0.82), (0.06, 0.80)],
        'right': [(0.0, 0.81), (-0.05, 0.82), (0.06, 0.80)],
        'back': [(0.0, 0.79), (0.05, 0.78), (-0.05, 0.78)],
    },
    'skin': {
        'front': [(-0.03, 0.735), (0.01, 0.72), (-0.045, 0.745), (0.02, 0.74), (-0.012, 0.705), (-0.012, 0.735),
                  (-0.02, 0.66), (-0.035, 0.635), (0.005, 0.655), (-0.01, 0.68)],
    },
    'shirt': {
        'front': [(-0.05, 0.56), (-0.05, 0.45), (-0.04, 0.35), (-0.06, 0.26), (-0.03, 0.215), (-0.04, 0.60),
                  (-0.03, 0.50), (-0.025, 0.52), (-0.02, 0.45), (-0.02, 0.35), (-0.07, 0.40), (-0.075, 0.30)],
    },
    'stole': {
        'front': [(-0.108, 0.50), (-0.106, 0.40), (-0.108, 0.32), (0.0, 0.50), (0.004, 0.40), (0.006, 0.32),
                  (0.13, 0.48), (0.15, 0.42), (0.155, 0.37)],
    },
    'silver': {
        'front': [(-0.14, 0.52), (-0.135, 0.47), (-0.14, 0.44), (0.06, 0.53), (0.07, 0.49), (0.09, 0.45), (0.085, 0.42),
                  (-0.04, 0.13), (-0.01, 0.10), (0.01, 0.06), (0.025, 0.01), (0.035, -0.03)],
    },
    'armor': {
        'front': [(0.20, 0.64), (0.22, 0.60), (0.23, 0.56), (0.22, 0.52), (0.20, 0.49), (0.21, 0.44), (0.22, 0.40),
                  (0.23, 0.09), (0.24, 0.06), (0.22, 0.12)],
        'back': [(0.0, 0.40), (0.07, 0.42), (-0.07, 0.42), (0.0, 0.33), (0.08, 0.35), (-0.08, 0.35), (0.12, 0.30),
                 (-0.07, 0.29), (0.24, 0.08), (0.22, 0.06), (-0.22, 0.08), (-0.23, 0.05), (0.22, 0.55), (0.24, 0.50),
                 (0.24, 0.45), (0.25, 0.40)],
        'left': [(-0.03, 0.55), (-0.03, 0.50), (-0.10, 0.09), (-0.10, 0.06)],
        'right': [(0.13, 0.09), (0.13, 0.06), (0.13, 0.12)],
    },
    'belt': {
        'front': [(-0.13, 0.165), (-0.10, 0.13), (-0.08, 0.165), (-0.12, 0.14)],
    },
    'trousers': {
        'front': [(-0.10, 0.03), (-0.03, 0.02), (-0.09, -0.60), (-0.10, -0.75), (0.10, -0.70), (0.11, -0.78),
                  (-0.10, -0.83), (0.10, -0.84), (0.10, -0.55), (-0.10, -0.42), (-0.10, -0.20), (0.06, -0.15)],
        'back': [(-0.10, -0.70), (0.12, -0.70), (-0.10, -0.83), (0.12, -0.83)],
        'left': [(0.0, -0.70), (0.0, -0.83)],
        'right': [(0.0, -0.70), (0.0, -0.83)],
    },
    'boots': {
        'front': [(-0.10, -0.89), (0.10, -0.89)],
    },
    'coat': {
        'front': [(-0.19, 0.55), (-0.185, 0.40), (-0.18, 0.30), (-0.19, 0.20), (-0.17, 0.62), (-0.20, 0.0), (-0.21, -0.20),
                  (-0.24, -0.40), (0.10, 0.20), (0.12, 0.0), (0.14, -0.20), (0.18, -0.40), (0.20, -0.50), (0.08, 0.66),
                  (0.10, 0.70), (-0.15, 0.64), (0.04, 0.50), (0.06, 0.30), (0.0, -0.30), (0.0, -0.50), (-0.03, -0.45),
                  (-0.17, 0.25), (-0.19, 0.12),
                  # inside of the collar, the embossed chest, the front edges
                  (0.115, 0.71), (0.09, 0.705), (-0.075, 0.70), (-0.07, 0.66), (0.06, 0.63), (0.10, 0.60), (0.12, 0.56),
                  (0.08, 0.58), (-0.19, 0.50), (-0.175, 0.58), (-0.15, 0.38), (0.22, 0.32), (0.24, 0.28), (0.21, 0.22),
                  (0.23, 0.18), (0.035, 0.15), (0.035, 0.22), (0.03, 0.10), (-0.135, 0.22), (0.07, 0.0), (0.07, -0.05),
                  (0.065, 0.06), (0.15, 0.64), (0.17, 0.66), (0.13, 0.62), (0.16, 0.61), (0.045, 0.42), (0.05, 0.38),
                  (0.175, -0.06), (0.17, -0.10), (0.18, -0.02)],
        'back': grid(span(-0.20, 0.20, 0.05), span(-0.40, 0.20, 0.10)) + grid(span(-0.15, 0.15, 0.05), (0.54, 0.60, 0.66, 0.70))
        + [(-0.15, 0.45), (-0.14, 0.38), (-0.16, 0.30), (0.19, 0.27), (0.0, 0.52), (0.08, 0.52), (-0.08, 0.52), (0.0, 0.24),
           (-0.19, 0.40), (-0.20, 0.30), (-0.20, 0.20), (0.24, 0.28), (0.24, 0.20), (0.24, 0.17), (-0.21, 0.17)],
        'left': [(0.0, 0.30), (0.0, 0.20), (0.10, 0.0), (0.0, -0.30), (-0.05, -0.20), (0.10, -0.40), (0.10, 0.60), (0.12, 0.45),
                 (-0.03, -0.03), (0.0, -0.06), (0.0, -0.12), (0.04, -0.08), (-0.04, -0.14), (0.03, -0.02)],
        'right': [(0.0, 0.30), (0.0, 0.20), (0.0, 0.50), (0.0, 0.58), (0.10, 0.0), (0.0, -0.30), (-0.05, -0.20), (0.10, -0.40),
                  (0.10, 0.60), (0.12, 0.45), (-0.05, 0.40), (0.12, 0.25), (0.11, 0.35), (0.13, 0.17)],
    },
}

CREASE_COST = 60.0     # how much harder it is for a colour to cross a crease than flat surface
TARGET_FACES = 140000  # triangles in the exported model
SILVER_SUNK = -0.0012  # source units: silver sunk deeper than this below its surroundings is a hole in the openwork
INK = 0.5              # how dark the creases are inked (0 = not at all)
SCALE = 0.9797         # metres per source unit: the sculpt stood 1.86 tall with its own head on
HEADROOM = 0.10         # empty space above his head in the poster, as a share of his height
POSTER_ASPECT = 819 / 1394   # width / height of the poster: the box the page's layout is built around
HERO_FOV = 38.0        # HERO.camera.fovDeg: he fills its height on a desktop screen


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


VIEWS = {  # ray origin for (h, z) and direction
    'front': (lambda h, z: Vector((h, -5, z)), Vector((0, 1, 0))),
    'back': (lambda h, z: Vector((h, 5, z)), Vector((0, -1, 0))),
    'left': (lambda h, z: Vector((5, h, z)), Vector((-1, 0, 0))),
    'right': (lambda h, z: Vector((-5, h, z)), Vector((1, 0, 0))),
    'top': (lambda h, z: Vector((h, z, 5)), Vector((0, 0, -1))),
}


# ----------------------------------------------------------------------------- steps
def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in list(bpy.data.objects):
        if o != ob:
            bpy.data.objects.remove(o)
    ob.name = ob.data.name = 'jinwoo'
    ob.data.materials.clear()

    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)
    # keep only the figure: the download has a few loose crumbs
    bm.verts.ensure_lookup_table()
    seen, islands = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, isle = [v], []
        seen.add(v.index)
        while stack:
            u = stack.pop()
            isle.append(u)
            for e in u.link_edges:
                w = e.other_vert(u)
                if w.index not in seen:
                    seen.add(w.index)
                    stack.append(w)
        islands.append(isle)
    islands.sort(key=len, reverse=True)
    for isle in islands[1:]:
        bmesh.ops.delete(bm, geom=isle, context='VERTS')
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    return ob


def arrays(me):
    n = len(me.vertices)
    co = np.empty(n * 3)
    me.vertices.foreach_get('co', co)
    no = np.empty(n * 3)
    me.vertices.foreach_get('normal', no)
    ed = np.empty(len(me.edges) * 2, dtype=np.int32)
    me.edges.foreach_get('vertices', ed)
    return co.reshape(-1, 3), no.reshape(-1, 3), ed.reshape(-1, 2)


def creases(co, no, ed):
    """Per vertex: > 0 in a valley, < 0 on a ridge (how far the neighbours sit above the tangent plane)."""
    d = co[ed[:, 1]] - co[ed[:, 0]]
    ln = np.linalg.norm(d, axis=1) + 1e-12
    c = np.zeros(len(co))
    cnt = np.zeros(len(co))
    np.add.at(c, ed[:, 0], np.einsum('ij,ij->i', no[ed[:, 0]], d) / ln)
    np.add.at(c, ed[:, 1], np.einsum('ij,ij->i', no[ed[:, 1]], -d) / ln)
    np.add.at(cnt, ed[:, 0], 1)
    np.add.at(cnt, ed[:, 1], 1)
    return c / np.maximum(cnt, 1), ln


def walls(co, no, ed):
    """The creases as walls between the regions: per vertex, how much of a wall it is (0..1), and
    per edge, the cost of crossing it."""
    curv, ln = creases(co, no, ed)
    wall = np.clip((np.where(curv > 0, curv, -0.5 * curv) - 0.05) / 0.28, 0, 1)
    return wall, ln * (1 + CREASE_COST * np.maximum(wall[ed[:, 0]], wall[ed[:, 1]]))


def cast(me, co, seeds):
    """Shoots each seed's ray at the mesh: [(vertex, label)] for the faces hit, and where each landed."""
    bvh = BVHTree.FromPolygons([tuple(p) for p in co], [tuple(p.vertices) for p in me.polygons])
    labels = list(PALETTE)
    hits, placed, missed = [], [], []
    for name, views in seeds.items():
        k = labels.index(name)
        for view, pts in views.items():
            origin, direction = VIEWS[view]
            for h, z in pts:
                loc, _, face, _ = bvh.ray_cast(origin(h, z), direction)
                placed.append([name, view, h, z, loc is not None])
                if loc is None:
                    missed.append((name, view, h, z))
                    continue
                hits += [(int(i), k) for i in me.polygons[face].vertices]
    if missed:
        print('SEEDS THAT MISSED THE MODEL:', missed)
    return hits, placed


def grow(n, ed, cost, seeded, allowed=None):
    """Grows every label at once from its seeds [(vertex, label)] along the edges, paying `cost` to
    cross each; a label only spreads where allowed[label] is true. Returns the label per vertex
    (-1 where none arrived)."""
    lab = np.full(n, -1, dtype=np.int64)
    dist = np.full(n, np.inf)
    heap = []
    for i, k in seeded:
        if dist[i] > 0:
            dist[i] = 0.0
            lab[i] = k
            heap.append((0.0, i))
    adj = [[] for _ in range(n)]
    for (a, b), c in zip(ed.tolist(), cost.tolist()):
        adj[a].append((b, c))
        adj[b].append((a, c))
    heapq.heapify(heap)
    while heap:
        d, i = heapq.heappop(heap)
        if d > dist[i]:
            continue
        ok = allowed[lab[i]] if allowed is not None else None
        for j, c in adj[i]:
            nd = d + c
            if nd < dist[j] and (ok is None or ok[j]):
                dist[j] = nd
                lab[j] = lab[i]
                heapq.heappush(heap, (nd, j))
    return lab


def tidy(lab, ed, wall, allowed=None, times=3):
    """A vertex takes the label most of its neighbours across flat surface have."""
    n, m = len(lab), len(PALETTE)
    w = 1.0 - 0.95 * np.maximum(wall[ed[:, 0]], wall[ed[:, 1]])
    for _ in range(times):
        votes = np.zeros((n, m))
        np.add.at(votes, (ed[:, 0], lab[ed[:, 1]]), w)
        np.add.at(votes, (ed[:, 1], lab[ed[:, 0]]), w)
        votes[np.arange(n), lab] += 1.2
        if allowed is not None:
            for k in range(m):
                votes[~allowed[k], k] = 0
        lab = votes.argmax(axis=1)
    return lab


def paint(ob):
    me = ob.data
    co, no, ed = arrays(me)
    n = len(co)
    wall, cost = walls(co, no, ed)
    labels = list(PALETTE)

    def in_box(bx, by, bz):
        return ((co[:, 0] >= bx[0]) & (co[:, 0] <= bx[1]) & (co[:, 1] >= by[0]) & (co[:, 1] <= by[1])
                & (co[:, 2] >= bz[0]) & (co[:, 2] <= bz[1]))
    allowed = []
    for name in labels:
        if name in LIMITS:
            ok = np.zeros(n, dtype=bool)
            for box in LIMITS[name]:
                ok |= in_box(*box)
            allowed.append(ok)
        else:
            allowed.append(np.ones(n, dtype=bool))
    seeded = []
    for name, bx, by, bz in BOXES:
        k = labels.index(name)
        seeded += [(int(i), k) for i in np.nonzero(in_box(bx, by, bz))[0]]
    hits, placed = cast(me, co, SEEDS)
    lab = grow(n, ed, cost, seeded + hits, allowed)
    lab = tidy(lab, ed, wall, allowed)

    # The silver is openwork (filigree, chain): what lies sunk between its bars is the cloth behind it.
    deg = np.zeros(n)
    np.add.at(deg, ed[:, 0], 1)
    np.add.at(deg, ed[:, 1], 1)

    def smooth(a, times):
        for _ in range(times):
            acc = np.zeros_like(a)
            np.add.at(acc, ed[:, 0], a[ed[:, 1]])
            np.add.at(acc, ed[:, 1], a[ed[:, 0]])
            a = acc / np.maximum(deg, 1)[:, None]
        return a
    relief = np.einsum('ij,ij->i', co - smooth(co, 30), no)
    relief -= smooth(relief[:, None], 60)[:, 0]
    sunk = (lab == labels.index('silver')) & (relief < SILVER_SUNK)
    lab[sunk & (co[:, 2] >= 0.3)] = labels.index('coat')
    lab[sunk & (co[:, 2] < 0.3)] = labels.index('trousers')

    colors = np.array([srgb(PALETTE[name]) for name in labels])
    rgba = np.ones((n, 4))
    rgba[:, :3] = colors[lab]
    col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    col.data.foreach_set('color', rgba.ravel())
    me.color_attributes.active_color = col
    print('PAINTED', {name: int((lab == k).sum()) for k, name in enumerate(labels)})
    return {'palette': PALETTE, 'seeds': placed}, lab


# ----------------------------------------------------------------------------- arms
# The sculpt's arms are fused into the coat from the armpit to below the elbow. Each list is a sheet
# along that join, in source units: rows ((x, y), (x, y), z) from the bottom up, each the join at
# that height from its front end to its back end (the sheet reaches CUT_OVERHANG past both ends).
ARM_CUTS = [
    # (slot width, rows of (front end xy, back end xy, z)), source units
    (0.003, [((0.166, -0.070), (0.168, 0.030), 0.20), ((0.158, -0.085), (0.170, 0.055), 0.48)]),   # his left
    (0.003, [((-0.158, 0.103), (-0.123, 0.137), 0.19), ((-0.158, 0.103), (-0.123, 0.137), 0.22),   # his right
             ((-0.158, 0.100), (-0.122, 0.136), 0.26), ((-0.160, 0.089), (-0.107, 0.147), 0.30),
             ((-0.150, 0.083), (-0.097, 0.147), 0.36), ((-0.152, 0.077), (-0.091, 0.164), 0.40),
             ((-0.150, 0.075), (-0.091, 0.183), 0.44), ((-0.150, 0.074), (-0.091, 0.185), 0.48)]),
    # At the bottom of the right slot a skin of coat is left between the slot and the open crease, and
    # the arm has grown onto it higher up: this takes that skin out.
    (0.004, [((-0.1493, 0.1156), (-0.1422, 0.1226), 0.188), ((-0.1493, 0.1156), (-0.1422, 0.1226), 0.212)]),
]
CUT_OVERHANG = 0.03


def nearest(points, queries):
    """For each query point, the index of the nearest of `points`."""
    kd = KDTree(len(points))
    for i, p in enumerate(points):
        kd.insert(p, i)
    kd.balance()
    return np.array([kd.find(q)[1] for q in queries], dtype=np.int64)


def free_arms(ob, lab):
    """Cuts a slot along each ARM_CUTS sheet, so an arm can move away from the body
    without dragging the coat along. Returns the paint labels of the new mesh."""
    me = ob.data
    old_co = arrays(me)[0]
    old_rgba = np.empty(len(old_co) * 4)
    me.color_attributes['Col'].data.foreach_get('color', old_rgba)
    old_rgba = old_rgba.reshape(-1, 4)

    # Each sheet as a thin closed box, cut out one after the other. A sheet is twisted (the join turns
    # as it climbs), so it is built in rows of triangles with the same diagonal on both faces: as two
    # big quads the faces would pass through each other, and the boolean would leave material inside.
    for width, sheet in ARM_CUTS:
        bm = bmesh.new()
        ring = []
        for (a0, b0, z0), (a1, b1, z1) in zip(sheet[:-1], sheet[1:]):
            steps = max(1, round((z1 - z0) / 0.02))
            for k in range(steps + (z1 == sheet[-1][2])):
                t = k / steps
                a = Vector((*a0, z0)).lerp(Vector((*a1, z1)), t)
                b = Vector((*b0, z0)).lerp(Vector((*b1, z1)), t)
                along = (b - a).normalized() * CUT_OVERHANG
                a, b = a - along, b + along
                n = Vector((a.y - b.y, b.x - a.x, 0)).normalized() * (width / 2)
                ring.append([bm.verts.new(q) for q in (a + n, b + n, b - n, a - n)])
        for lo, hi in zip(ring[:-1], ring[1:]):
            for i in range(4):
                j = (i + 1) % 4
                bm.faces.new((lo[i], lo[j], hi[j]))
                bm.faces.new((lo[i], hi[j], hi[i]))
        bm.faces.new(ring[0][::-1])
        bm.faces.new(ring[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        cm = bpy.data.meshes.new('cutter')
        bm.to_mesh(cm)
        bm.free()
        cutter = bpy.data.objects.new('cutter', cm)
        bpy.context.scene.collection.objects.link(cutter)

        mod = ob.modifiers.new('cut', 'BOOLEAN')
        mod.operation, mod.solver, mod.object = 'DIFFERENCE', 'MANIFOLD', cutter   # EXACT leaves open edges here
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.data.objects.remove(cutter)

    # the walls of the slots take the colour and label of the surface next to them
    co = arrays(me)[0]
    idx = nearest(old_co, co)
    col = me.color_attributes.get('Col')
    if col is None or col.domain != 'POINT' or len(col.data) != len(co):
        if col is not None:
            me.color_attributes.remove(col)
        col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    col.data.foreach_set('color', old_rgba[idx].ravel())
    me.color_attributes.active_color = col
    lab = free_hands(ob, lab[idx])
    print('ARMS FREED', len(old_co), '->', len(me.vertices), 'verts')
    return lab


HAND_TOP = -0.045   # source units: below this (the wrists are above it) skin that runs into cloth is cut loose
STUB_REACH = 0.012  # how far around a cut the coat is smoothed


def free_hands(ob, lab):
    """The fingertips are fused to the coat they rest against. The mesh is split where the hands' skin
    meets cloth, and both openings are closed, so a hand can leave the coat."""
    me = ob.data
    labels = list(PALETTE)
    skin, coat = labels.index('skin'), labels.index('coat')
    bm = bmesh.new()
    bm.from_mesh(me)
    part = bm.verts.layers.int.new('part')
    col = bm.verts.layers.float_color['Col']
    for v in bm.verts:
        v[part] = int(lab[v.index])
    # A fingertip the painter could not place (it falls back to the first label) belongs to its finger.
    flesh = (*srgb(PALETTE['skin']), 1.0)
    front = [v for v in bm.verts if v[part] == skin and v.co.z < HAND_TOP]
    while front:
        v = front.pop()
        for e in v.link_edges:
            w = e.other_vert(v)
            if w[part] == 0 and w.co.z < HAND_TOP:
                w[part], w[col] = skin, flesh
                front.append(w)
    hand = set(f for f in bm.faces if all(v[part] == skin for v in f.verts))
    seam = [e for e in bm.edges if len(e.link_faces) == 2 and (e.link_faces[0] in hand) != (e.link_faces[1] in hand)
            and max(v.co.z for v in e.verts) < HAND_TOP]
    bmesh.ops.split_edges(bm, edges=seam)
    open_edges = [e for e in bm.edges if e.is_boundary]
    cloth = (*srgb(PALETTE['coat']), 1.0)
    stubs = set()
    for e in open_edges:
        if e.link_faces[0] not in hand:   # the cloth's side of the cut: no skin colour left behind
            for v in e.verts:
                v[part], v[col] = coat, cloth
                stubs.add(v)
    filled = bmesh.ops.holes_fill(bm, edges=open_edges, sides=0)['faces']
    bmesh.ops.triangulate(bm, faces=filled)
    # what is left of the fingertips on the coat is smoothed back into the cloth
    if stubs:
        kd = KDTree(len(stubs))
        for i, v in enumerate(stubs):
            kd.insert(v.co, i)
        kd.balance()
        near = [v for v in bm.verts if v[part] != skin and v.co.z < HAND_TOP and kd.find(v.co)[2] < STUB_REACH]
        for _ in range(30):
            bmesh.ops.smooth_vert(bm, verts=near, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.verts.ensure_lookup_table()
    lab = np.array([v[part] for v in bm.verts], dtype=np.int64)
    bm.verts.layers.int.remove(part)
    bm.to_mesh(me)
    bm.free()
    print('HANDS FREED', len(seam), 'seam edges,', len(filled), 'caps')
    return lab


# ----------------------------------------------------------------------------- the head
# The sculpt's head is replaced (its own has no face under the fringe): its hair and the skin above
# HEAD['cut'] go, and the generated head, HEAD['scale'] times its size, is set down with its origin
# (about between the eyes) at HEAD['at'], its chin where the sculpt's was and its neck reaching
# into the coat's collar. The generated bust is many shells: its collar and shoulders (the wide
# shells that stay below z = 0, and the two running down the chest) and crumbs under HEAD['crumb']
# vertices are dropped, the rest is reduced to HEAD['faces'] triangles and painted hair / skin the
# way the body is, from HEAD_SEEDS through its creases (in the bust's own units: it is about 1.9
# tall, eyes near z = 0, facing -y); a shell no seed reaches takes the label most of its vertices'
# nearest painted neighbours have. Skin below HEAD['neck'] (source units) is cut off, inside the
# collar.
HEAD = dict(scale=0.2, at=(-0.005, -0.02, 0.731), cut=0.59, neck=0.60, faces=300000, crumb=300)
HEAD_SEEDS = {
    'skin': {
        'front': [(0.03, -0.12), (0.0, -0.33), (0.0, -0.24), (-0.25, -0.1), (0.3, -0.1), (0.3, -0.3), (-0.15, -0.2),
                  (0.15, -0.2), (0.0, -0.55), (-0.15, -0.5), (0.15, -0.5)],
        'left': [(-0.1, -0.55), (0.0, -0.5), (-0.05, 0.0), (0.0, 0.05)],
        'right': [(-0.1, -0.55), (0.0, -0.5), (-0.05, 0.0), (0.0, 0.05)],
        'back': [(0.0, -0.5), (0.15, -0.45), (-0.15, -0.45)],
    },
    'hair': {
        'front': [(0.0, 0.85), (0.0, 0.6), (-0.3, 0.6), (0.3, 0.6), (-0.45, 0.3), (0.45, 0.3), (0.0, 0.3), (-0.15, 0.25),
                  (0.15, 0.25), (-0.55, 0.15), (0.55, 0.15), (-0.25, 0.4), (0.25, 0.4)],
        'top': [(0.0, 0.0), (0.2, 0.1), (-0.2, 0.1), (0.0, -0.2), (0.0, 0.25), (0.3, 0.3), (-0.3, 0.3)],
        'back': [(0.0, 0.5), (0.0, 0.1), (0.3, 0.3), (-0.3, 0.3), (0.0, 0.8), (0.2, 0.0), (-0.2, 0.0)],
        'left': [(0.2, 0.5), (0.3, 0.2), (0.0, 0.7), (-0.3, 0.6), (0.4, 0.0), (0.1, 0.1)],
        'right': [(0.2, 0.5), (0.3, 0.2), (0.0, 0.7), (-0.3, 0.6), (0.4, 0.0), (0.1, 0.1)],
    },
}
DEBRIS = 20   # pieces of the reduced mesh with fewer vertices than this are crumbs, and are deleted


def components(n, ed):
    """The connected piece each vertex belongs to (the index of its lowest vertex)."""
    lab = np.arange(n)
    while True:
        old = lab
        m = np.minimum(lab[ed[:, 0]], lab[ed[:, 1]])
        np.minimum.at(lab, ed[:, 0], m)
        np.minimum.at(lab, ed[:, 1], m)
        for _ in range(3):
            lab = lab[lab]
        if np.array_equal(old, lab):
            return lab


def graft_head(ob, lab, path):
    """Takes the sculpt's head off and joins the generated head (`path`, a GLB) on in its place.
    Returns the paint labels of the joined mesh."""
    me = ob.data
    labels = list(PALETTE)
    hair, skin = labels.index('hair'), labels.index('skin')
    co = arrays(me)[0]
    gone = ((lab == hair) | (lab == skin)) & (co[:, 2] > HEAD['cut'])
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.flatnonzero(gone)], context='VERTS')
    bm.to_mesh(me)
    bm.free()
    lab = lab[~gone]

    bpy.ops.import_scene.gltf(filepath=path)
    head = [o for o in bpy.data.objects if o.type == 'MESH' and o is not ob][0]
    hm = head.data
    bpy.ops.object.select_all(action='DESELECT')
    head.select_set(True)
    bpy.context.view_layer.objects.active = head
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    hm.materials.clear()
    co, no, ed = arrays(hm)
    comp = components(len(co), ed)
    sizes = np.bincount(comp)
    drop = np.zeros(len(co), dtype=bool)
    for c in np.flatnonzero(sizes):
        k = comp == c
        lo, hi = co[k].min(axis=0), co[k].max(axis=0)
        if sizes[c] < HEAD['crumb'] or (hi[0] - lo[0] > 1.0 and hi[2] < 0.0) or lo[2] < -0.7:
            drop |= k
    bm = bmesh.new()
    bm.from_mesh(hm)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.flatnonzero(drop)], context='VERTS')
    bm.to_mesh(hm)
    bm.free()
    mod = head.modifiers.new('reduce', 'DECIMATE')
    mod.ratio = min(1.0, HEAD['faces'] / len(hm.polygons))
    bpy.ops.object.modifier_apply(modifier=mod.name)
    hm.validate()

    co, no, ed = arrays(hm)
    n = len(co)
    wall, cost = walls(co, no, ed)
    hits, _ = cast(hm, co, HEAD_SEEDS)
    hl = grow(n, ed, cost, hits)
    if (hl < 0).any():
        comp = components(n, ed)
        done = np.flatnonzero(hl >= 0)
        kd = KDTree(len(done))
        for i, v in enumerate(done):
            kd.insert(co[v], i)
        kd.balance()
        for c in np.unique(comp[hl < 0]):
            k = np.flatnonzero(comp == c)
            near = [hl[done[kd.find(co[i])[1]]] for i in k[::max(1, len(k) // 200)]]
            hl[k] = np.bincount(near, minlength=len(labels)).argmax()
    hl = tidy(hl, ed, wall)

    co = co * HEAD['scale'] + np.array(HEAD['at'])
    hm.vertices.foreach_set('co', co.ravel())
    low = (hl == skin) & (co[:, 2] < HEAD['neck'])
    bm = bmesh.new()
    bm.from_mesh(hm)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.flatnonzero(low)], context='VERTS')
    bm.to_mesh(hm)
    bm.free()
    hl = hl[~low]
    colors = np.array([srgb(PALETTE[name]) for name in labels])
    rgba = np.ones((len(hl), 4))
    rgba[:, :3] = colors[hl]
    col = hm.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    col.data.foreach_set('color', rgba.ravel())
    print('HEAD', int(gone.sum()), 'verts of the sculpt off,', int(drop.sum()), 'of the bust dropped,', len(hl), 'on:',
          {name: int((hl == k).sum()) for k, name in enumerate(labels) if (hl == k).any()},
          'top z', round(float(co[:, 2].max()), 3))

    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    head.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.join()   # the head's vertices follow the body's
    me.color_attributes.active_color = me.color_attributes['Col']
    return np.concatenate([lab, hl])


def drop_debris(ob):
    """Deletes the small pieces left floating (crumbs of the generated head, slivers of the cuts),
    which the rig's bone heat cannot solve."""
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    seen = set()
    doomed = []
    for v in bm.verts:
        if v in seen:
            continue
        piece, stack = [v], [v]
        seen.add(v)
        while stack:
            w = stack.pop()
            for e in w.link_edges:
                o = e.other_vert(w)
                if o not in seen:
                    seen.add(o)
                    stack.append(o)
                    piece.append(o)
        if len(piece) < DEBRIS:
            doomed += piece
    if doomed:
        bmesh.ops.delete(bm, geom=doomed, context='VERTS')
        bm.to_mesh(me)
    bm.free()
    print('DEBRIS', len(doomed), 'verts dropped')


def ink(ob):
    """Darken the valleys of the full-resolution sculpt, so the folds still read as drawn lines
    under flat cel shading once the mesh has been reduced."""
    me = ob.data
    co, no, ed = arrays(me)
    curv, _ = creases(co, no, ed)
    for _ in range(2):   # widen each line by a ring of vertices
        s = np.zeros(len(co))
        cnt = np.zeros(len(co))
        np.add.at(s, ed[:, 0], curv[ed[:, 1]])
        np.add.at(s, ed[:, 1], curv[ed[:, 0]])
        np.add.at(cnt, ed[:, 0], 1)
        np.add.at(cnt, ed[:, 1], 1)
        curv = 0.5 * curv + 0.5 * s / np.maximum(cnt, 1)
    shade = 1.0 - INK * np.clip((curv - 0.03) / 0.16, 0, 1)
    col = me.color_attributes['Col']
    rgba = np.empty(len(co) * 4)
    col.data.foreach_get('color', rgba)
    rgba = rgba.reshape(-1, 4)
    rgba[:, :3] *= shade[:, None]
    col.data.foreach_set('color', rgba.ravel())


def reduce(ob, lab):
    co = arrays(ob.data)[0]
    mod = ob.modifiers.new('reduce', 'DECIMATE')
    mod.ratio = min(1.0, TARGET_FACES / len(ob.data.polygons))
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier=mod.name)
    ob.data.validate()   # the collapse can leave a couple of doubled faces
    # ... and doubled vertices and slivers along the seams, which stop the rig's bone heat: the faces
    # on a non-manifold edge are deleted and the hole that leaves (only that one: the mesh has open
    # edges of its own, the neck's end and the hair's) filled, until none is left
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges[:], dist=1e-5)
    repaired = 0
    for _ in range(4):
        bad = [e for e in bm.edges if not e.is_manifold and not e.is_boundary]
        if not bad:
            break
        repaired += len(bad)
        faces = list({f for e in bad for f in e.link_faces})
        bm.verts.index_update()
        rim = {v.index for f in faces for v in f.verts}
        bmesh.ops.delete(bm, geom=faces, context='FACES')
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary and all(v.index in rim for v in e.verts)], sides=0)
    bm.to_mesh(ob.data)
    bm.free()
    print('REPAIRED', repaired, 'non-manifold edges')
    drop_debris(ob)
    for p in ob.data.polygons:
        p.use_smooth = True
    # what each vertex is (index into PALETTE), for the rig's skin weights
    part = ob.data.attributes.new('part', 'INT', 'POINT')
    part.data.foreach_set('value', lab[nearest(co, arrays(ob.data)[0])].astype(np.int32))
    print('REDUCED', len(ob.data.vertices), 'verts', len(ob.data.polygons), 'faces')


def stand(ob):
    """Feet on z = 0, centred, in metres."""
    me = ob.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    lo, hi = co.min(axis=0), co.max(axis=0)
    co[:, 0] -= (lo[0] + hi[0]) / 2
    co[:, 1] -= (lo[1] + hi[1]) / 2
    co[:, 2] -= lo[2]
    co *= SCALE
    me.vertices.foreach_set('co', co.ravel())
    me.update()


def export(ob, path):
    for o in bpy.data.objects:
        o.select_set(o == ob)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_vertex_color='ACTIVE',
                              export_all_vertex_colors=False, export_materials='NONE', export_yup=True,
                              export_texcoords=False, export_animations=False,
                              export_meshopt_compression_enable=True)


# ----------------------------------------------------------------------------- poster
SHADE = (0.52, 0.50, 0.68)                        # shadow tint, as HERO.character.shade on the website
LIGHT_DIR = Vector((-0.35, -0.80, 0.50)).normalized()   # toward the light: in front, above, to his right


def emission_material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(em.outputs[0], out.inputs[0])
    return m, nt, em


def setup_look(ob):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.0
    sc.world = world
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.0
    sun.data.use_shadow = False
    sun.rotation_euler = LIGHT_DIR.to_track_quat('Z', 'Y').to_euler()
    sc.collection.objects.link(sun)

    toon, nt, em = emission_material('toon')
    attr = nt.nodes.new('ShaderNodeAttribute')
    attr.attribute_name = 'Col'
    diff = nt.nodes.new('ShaderNodeBsdfDiffuse')
    s2r = nt.nodes.new('ShaderNodeShaderToRGB')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.interpolation = 'CONSTANT'
    ramp.color_ramp.elements[0].color = (*SHADE, 1)
    ramp.color_ramp.elements[1].position = 0.22
    ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
    mul = nt.nodes.new('ShaderNodeMix')
    mul.data_type = 'RGBA'
    mul.blend_type = 'MULTIPLY'
    mul.inputs[0].default_value = 1.0
    nt.links.new(diff.outputs[0], s2r.inputs[0])
    nt.links.new(s2r.outputs[0], ramp.inputs[0])
    nt.links.new(attr.outputs['Color'], mul.inputs[6])
    nt.links.new(ramp.outputs[0], mul.inputs[7])
    nt.links.new(mul.outputs[2], em.inputs['Color'])

    ink, _, em = emission_material('ink')
    em.inputs['Color'].default_value = (0.012, 0.012, 0.03, 1)
    ink.use_backface_culling = True
    ob.data.materials.clear()
    ob.data.materials.append(toon)
    ob.data.materials.append(ink)
    mod = ob.modifiers.new('ink', 'SOLIDIFY')   # the outline: the body again, inflated and inside out
    mod.thickness = 0.0025
    mod.offset = 1.0
    mod.use_flip_normals = True
    mod.use_rim = False
    mod.material_offset = 1


def poster(ob, path, height=1394, margin=0.012, headroom=HEADROOM):
    """Straight on from mid-height, at the distance where he spans the hero camera's field of view."""
    sc = bpy.context.scene
    co = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    lo, hi = co.min(axis=0), co.max(axis=0)
    c = (lo + hi) / 2
    dist = (hi[2] - lo[2]) * (1 + headroom) / 2 / math.tan(math.radians(HERO_FOV / 2))
    eye = np.array([c[0], c[1] - dist, c[2]])
    depth = co[:, 1] - eye[1]
    sx, sz = (co[:, 0] - eye[0]) / depth, (co[:, 2] - eye[2]) / depth
    x0, x1, z0, z1 = sx.min() - margin, sx.max() + margin, sz.min() - margin * 0.4, sz.max() + margin
    z1 += headroom * (z1 - z0)   # empty space above his head, where the page's navigation bar sits
    pad = max(0.0, POSTER_ASPECT * (z1 - z0) - (x1 - x0)) / 2   # empty space either side, to fill the layout's box
    x0, x1 = x0 - pad, x1 + pad
    w, h = x1 - x0, z1 - z0
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.location = eye
    cam.rotation_euler = (math.radians(90), 0, 0)
    cam.data.sensor_fit = 'VERTICAL'
    cam.data.angle_y = 2 * math.atan(h / 2)
    cam.data.shift_x = (x0 + x1) / 2 / h
    cam.data.shift_y = (z0 + z1) / 2 / h
    sc.render.resolution_x, sc.render.resolution_y = round(height * w / h), height
    sc.render.resolution_percentage = 100
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print(f'POSTER {sc.render.resolution_x}x{height}')
    # The window of the poster in the model's own plane (metres from the point between his feet):
    # copy into HERO.character.frame (src/app/components/dragon/hero.ts) so the live model lines up with it.
    print('FRAME', {'left': round(float(c[0] + x0 * dist), 4), 'right': round(float(c[0] + x1 * dist), 4),
                    'bottom': round(float(c[2] + z0 * dist), 4), 'top': round(float(c[2] + z1 * dist), 4)})


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(args) < 3:
        raise SystemExit('usage: blender -b --factory-startup --python jinwoo.py -- scene.gltf head.glb OUT_DIR [paint]')
    src, head, out = (os.path.abspath(a) for a in args[:3])
    only_paint = len(args) > 3 and args[3] == 'paint'
    os.makedirs(out, exist_ok=True)
    ob = load(src)
    seeds, lab = paint(ob)
    with open(os.path.join(out, 'jinwoo-seeds.json'), 'w') as f:   # where each seed landed, for review overlays
        json.dump(seeds, f)
    lab = free_arms(ob, lab)   # before the head is on: its shells are not manifold, and the cuts need the sculpt to be
    lab = graft_head(ob, lab, head)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'jinwoo-painted.blend'))
    if only_paint:
        return
    ink(ob)
    reduce(ob, lab)
    stand(ob)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'jinwoo-web.blend'))   # what jinwoo_rig.py starts from
    export(ob, os.path.join(out, 'jinwoo.glb'))
    setup_look(ob)
    poster(ob, os.path.join(out, 'jinwoo-poster.png'))


main()
