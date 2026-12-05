"""
Igris's poses: the website's own model, public/models/igris.glb (scripts/blender/igris.py, a still
figure with no skeleton), given a skeleton here (BONES: automatic bone-heat weights on a welded
copy, then corrected by region: the sword rigid in his left hand, the cape on its own chains, the
plume on its own, the legs never following the cape), posed KNEELING, one knee on the ground, the
fist on the raised one, head bowed, the sword planted beside him, and exported as a second still
model that the website changes into the standing one with a sweep of shadow (Igris.tsx,
IGRIS_STAND in choreography.ts). Also writes into both models' COLOR_0 alpha how much the wind moves each vertex
(the plume and the cape; nothing of the armour), as wanderer.py does for the character.

  blender -b --factory-startup --python scripts/blender/igris_kneel.py -- OUT_DIR probe
  blender -b --factory-startup --python scripts/blender/igris_kneel.py -- OUT_DIR rig [review]
  blender -b --factory-startup --python scripts/blender/igris_kneel.py -- OUT_DIR kneel [review]
  blender -b --factory-startup --python scripts/blender/igris_kneel.py -- OUT_DIR stand [review]

  probe   prints the model's regions (where the parts below land) and renders them, PARTS_*.png.
  rig     builds the skeleton and the weights, saves OUT_DIR/igris_rig.blend; `review` renders
          stress poses to OUT_DIR/rig_review/.
  kneel   poses the rig (KNEEL), writes OUT_DIR/igris-kneel.glb (uncompressed: pack it with
          scripts/models/pack-glb.mjs), prints the kneeling model's EYES line (for
          HERO.igris.kneel.eyes and IGRIS_EYES in summon.py) and GROUND (what touches it);
          `review` renders four views and a three-quarter one to OUT_DIR/kneel_review/.
  stand   writes OUT_DIR/igris-stand.glb: the standing model again, with the wind's weights, and
          renders his portrait for the System's window, OUT_DIR/igris-portrait.png.

Metres, standing, z up, facing -Y, the point between his soles at the origin: as igris.glb is.
His right is -X (the screen's left).
"""
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector, Matrix
from mathutils.kdtree import KDTree

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wanderer as W   # noqa: E402  (its export and look; it runs nothing on import)

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
IGRIS_GLB = os.path.join(REPO, 'public', 'models', 'igris.glb')
RIG = 'IgrisRig'
SMOOTH_STEPS = 10

# ----------------------------------------------------------------------------- the skeleton
# name, head, tail, parent, deforms. Read off orthographic renders of the model with a metre grid.
BONES = [
    ('root',        (0.00, 0.00, 0.00), (0.00, 0.00, 0.20), None, False),
    ('pelvis',      (0.00, 0.00, 0.98), (0.00, 0.00, 1.14), 'root', True),
    ('spine',       (0.00, 0.00, 1.14), (0.00, 0.00, 1.36), 'pelvis', True),
    ('chest',       (0.00, 0.00, 1.36), (0.01, -0.01, 1.62), 'spine', True),
    ('neck',        (0.02, -0.02, 1.63), (0.03, -0.03, 1.72), 'chest', True),
    ('head',        (0.03, -0.03, 1.72), (0.04, -0.04, 1.98), 'neck', True),
    # The plume: up out of the helmet, curling back, then falling.
    ('plume_1',     (0.02, 0.02, 1.95), (0.00, 0.08, 2.22), 'head', True),
    ('plume_2',     (0.00, 0.08, 2.22), (0.08, 0.17, 2.00), 'plume_1', True),
    ('plume_3',     (0.08, 0.17, 2.00), (0.40, 0.14, 1.55), 'plume_2', True),
    ('clavicle_R',  (-0.04, -0.02, 1.60), (-0.20, -0.02, 1.60), 'chest', True),
    ('upperarm_R',  (-0.22, -0.02, 1.58), (-0.29, -0.02, 1.24), 'clavicle_R', True),
    ('forearm_R',   (-0.29, -0.02, 1.24), (-0.27, -0.05, 0.99), 'upperarm_R', True),
    ('hand_R',      (-0.27, -0.05, 0.99), (-0.26, -0.07, 0.86), 'forearm_R', True),
    ('clavicle_L',  (0.04, -0.02, 1.60), (0.22, -0.02, 1.60), 'chest', True),
    ('upperarm_L',  (0.24, -0.02, 1.58), (0.26, -0.03, 1.24), 'clavicle_L', True),
    ('forearm_L',   (0.26, -0.03, 1.24), (0.28, -0.06, 0.99), 'upperarm_L', True),
    ('hand_L',      (0.28, -0.06, 0.99), (0.30, -0.08, 0.90), 'forearm_L', True),
    ('thigh_R',     (-0.12, 0.00, 0.98), (-0.13, -0.02, 0.58), 'pelvis', True),
    ('shin_R',      (-0.13, -0.02, 0.58), (-0.15, 0.00, 0.12), 'thigh_R', True),
    ('foot_R',      (-0.15, 0.00, 0.12), (-0.15, -0.16, 0.02), 'shin_R', True),
    ('thigh_L',     (0.10, 0.00, 0.98), (0.10, -0.02, 0.58), 'pelvis', True),
    ('shin_L',      (0.10, -0.02, 0.58), (0.10, 0.00, 0.12), 'thigh_L', True),
    ('foot_L',      (0.10, 0.00, 0.12), (0.10, -0.16, 0.02), 'shin_L', True),
    # The cape: hanging on his right and his back, and the long tail streaming out to his left.
    ('cape_R1',     (-0.22, 0.12, 1.66), (-0.42, 0.20, 1.32), 'chest', True),
    ('cape_R2',     (-0.42, 0.20, 1.32), (-0.48, 0.28, 0.96), 'cape_R1', True),
    ('cape_R3',     (-0.48, 0.28, 0.96), (-0.42, 0.36, 0.60), 'cape_R2', True),
    ('cape_B1',     (0.00, 0.14, 1.62), (0.00, 0.26, 1.26), 'chest', True),
    ('cape_B2',     (0.00, 0.26, 1.26), (0.02, 0.38, 0.90), 'cape_B1', True),
    ('cape_B3',     (0.02, 0.38, 0.90), (0.06, 0.48, 0.50), 'cape_B2', True),
    ('cape_L1',     (0.24, 0.12, 1.66), (0.55, 0.30, 1.42), 'chest', True),
    ('cape_L2',     (0.55, 0.30, 1.42), (0.95, 0.44, 1.26), 'cape_L1', True),
    ('cape_L3',     (0.95, 0.44, 1.26), (1.35, 0.50, 1.02), 'cape_L2', True),
    ('cape_L4',     (1.35, 0.50, 1.02), (1.66, 0.46, 0.74), 'cape_L3', True),
]
DEFORM = [b[0] for b in BONES if b[4]]
CAPE_BONES = [b for b in DEFORM if b.startswith('cape_')]
PLUME_BONES = [b for b in DEFORM if b.startswith('plume_')]
ARM_BONES = [b for b in DEFORM if b.endswith(('arm_R', 'arm_L', 'hand_R', 'hand_L'))]
LEG_BONES = [b for b in DEFORM if b.startswith(('thigh_', 'shin_', 'foot_'))]
# How far along the plume (0 at the helmet) and the cape (0 at the shoulders) each bone is: the
# wind moves the far ends most.
WIND_ALONG = {'plume_1': 0.25, 'plume_2': 0.65, 'plume_3': 1.0,
              'cape_R1': 0.2, 'cape_R2': 0.5, 'cape_R3': 0.85, 'cape_B1': 0.2, 'cape_B2': 0.5, 'cape_B3': 0.85,
              'cape_L1': 0.3, 'cape_L2': 0.6, 'cape_L3': 0.85, 'cape_L4': 1.0}
# The sword's centre line, pommel, grip, guard, blade, tip (it is held in his left hand, and fused
# to the cape where the blade crosses its hem: that is cut).
SWORD_LINE = [(0.22, 0.05, 0.95), (0.33, 0.04, 0.96), (0.42, 0.02, 0.93), (0.80, -0.10, 0.70), (1.20, -0.21, 0.45), (1.66, -0.34, 0.16)]
# Where the sword is cut free of the cape and the body (below this height, along the blade), and
# the cape of the legs and the belt (below this: above it, it hangs from the shoulders).
SWORD_CUT_BELOW = 0.95
CAPE_CUT_BELOW = 1.35
OTHER, SWORD, CAPE, PLUME, LEG = 0, 1, 2, 3, 4

# The eye slits of the standing model, metres (the website's axes: x to his left, y up, z toward
# the viewer): HERO.igris.eyes. The kneeling model's are these, carried by the head.
EYES = {'left': (0.082, 1.759, 0.07), 'right': (0.032, 1.759, 0.106)}

# ----------------------------------------------------------------------------- the kneel
# Degrees about the world's axes, through each bone's head, from its rest direction (its parents'
# turns do not add up: each bone is given the direction it ends with). +X bows forward (he faces
# -Y); +Z turns him toward his left; 'twist' is about the bone's own length. 'drop' lowers the
# root (metres): the whole figure with it.
KNEEL = {
    'drop': 0.55,
    # Leaning over the front knee, the head bowed.
    'pelvis':   [('X', 18)],
    'spine':    [('X', 28)],
    'chest':    [('X', 36)],
    'neck':     [('X', 48)],
    'head':     [('X', 58)],
    'plume_1':  [('X', 45)],
    'plume_2':  [('X', 20)],
    'plume_3':  [('X', 5)],
    # His right leg: the thigh straight down to the knee on the ground, the shin lying back along
    # it, the foot behind, sole up.
    'thigh_R':  [('X', 2), ('Z', -3)],
    'shin_R':   [('X', 90)],
    'foot_R':   [('X', 178)],
    # His left leg: the thigh out ahead and a little up, the shin upright, the foot flat.
    'thigh_L':  [('X', -110), ('Y', -4)],
    'shin_L':   [('X', 2)],
    'foot_L':   [('X', 0)],
    # His right arm across his body, the fist resting on the raised knee (the model's arms are too
    # short to reach the ground without laying his chest on his thigh).
    'clavicle_R': [('X', 16)],
    'upperarm_R': [('Y', -35), ('X', -18)],
    'forearm_R':  [('Y', -60), ('X', 10)],
    'hand_R':     [('Y', -60), ('X', 0)],
    # His left arm down and out, the sword held at the grip, its point resting on the ground to his left.
    'clavicle_L': [('X', 16)],
    'upperarm_L': [('Y', -20), ('X', -10)],
    'forearm_L':  [('Y', -25), ('X', -12)],
    'hand_L':     [('Y', -17), ('Z', 0)],
    # The cape: on his right and his back it hangs from the leaning shoulders and drapes back along
    # the ground; the tail still streams out to his left.
    'cape_R1':  [('X', 4)],
    'cape_R2':  [('X', 30)],
    'cape_R3':  [('X', 75)],
    'cape_B1':  [('X', 4)],
    'cape_B2':  [('X', 30)],
    'cape_B3':  [('X', 80)],
    'cape_L1':  [('X', 8), ('Z', 10)],
    'cape_L2':  [('X', 6), ('Z', 6)],
    'cape_L3':  [('X', 4)],
    'cape_L4':  [('X', 2)],
}
# What lies on the ground in the kneel: the fist, the knee, the foot, and the sword's point, each
# a height to aim for (metres above the ground; the knee and fist have armour under them).
GROUND_AIM = {'fist': 0.03, 'knee': 0.0, 'foot': 0.0, 'sword': 0.0}

STRESS = {
    'bow':      {'spine': [('X', 25)], 'chest': [('X', 35)], 'head': [('X', 45)]},
    'kneel_legs': {'thigh_R': [('X', 10)], 'shin_R': [('X', 90)], 'thigh_L': [('X', -85)], 'shin_L': [('X', 5)]},
    'arms':     {'upperarm_R': [('X', -40)], 'forearm_R': [('X', -70)], 'upperarm_L': [('X', -30), ('Z', -20)]},
    'cape':     {'cape_R1': [('X', 40)], 'cape_R2': [('X', 70)], 'cape_B1': [('X', 35)], 'cape_B2': [('X', 70)],
                 'cape_L1': [('X', 20), ('Z', 10)], 'plume_1': [('X', 30)], 'plume_2': [('X', 30)]},
}


# ----------------------------------------------------------------------------- helpers
def log(*a):
    print('IGRIS', *a, flush=True)


def positions(me):
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def edges(me):
    ed = np.empty(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get('vertices', ed)
    return ed.reshape(-1, 2)


def seg_dist(p, a, b):
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1), t


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def load():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=IGRIS_GLB)
    body = next(o for o in bpy.data.objects if o.type == 'MESH')
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)   # the quantisation's transform
    for o in list(bpy.data.objects):
        if o is not body:
            bpy.data.objects.remove(o)
    body.name = body.data.name = 'igris'
    body.data.color_attributes[0].name = 'Col'   # as wanderer.py names it (its look reads it by name)
    co = positions(body.data)
    log('loaded', len(co), 'verts', len(body.data.polygons), 'faces; bounds x', co[:, 0].min().round(3), co[:, 0].max().round(3),
        'y', co[:, 1].min().round(3), co[:, 1].max().round(3), 'z', co[:, 2].min().round(3), co[:, 2].max().round(3))
    return body


def texture_image(body):
    mat = body.data.materials[0]
    return next(n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image).image


def vertex_colours(body):
    """The base colour under each vertex (sRGB 0..1), averaged over the vertices at one position
    (the model is split along its UV seams)."""
    me = body.data
    img = texture_image(body)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    uv = np.empty(len(me.loops) * 2)
    me.uv_layers.active.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    lv = np.empty(len(me.loops), dtype=np.int64)
    me.loops.foreach_get('vertex_index', lv)
    xi = np.clip((uv[:, 0] % 1.0) * (w - 1), 0, w - 1).astype(int)
    yi = np.clip((uv[:, 1] % 1.0) * (h - 1), 0, h - 1).astype(int)
    acc = np.zeros((len(me.vertices), 3))
    cnt = np.zeros(len(me.vertices))
    np.add.at(acc, lv, px[yi, xi, :3])
    np.add.at(cnt, lv, 1)
    rgb = acc / np.maximum(cnt, 1)[:, None]
    co = positions(me)
    _, seam, counts = np.unique(co.round(5), axis=0, return_inverse=True, return_counts=True)
    seam = seam.ravel()
    avg = np.zeros((len(counts), 3))
    np.add.at(avg, seam, rgb)
    return (avg / counts[:, None])[seam]


def is_red(rgb):
    return (rgb[:, 0] > 0.3) & (rgb[:, 0] - rgb[:, 2] > 0.15) & (rgb[:, 0] - rgb[:, 1] > 0.12)


def is_navy(rgb):
    """The cape's cloth: blue over red, and not the pale steel of the blade and the chest plate."""
    return (rgb[:, 2] - rgb[:, 0] > 0.05) & (rgb[:, 2] < 0.6) & (rgb.sum(1) > 0.12)


def is_pale(rgb):
    return rgb.min(1) > 0.35


def part_mask(body):
    """Per vertex: SWORD (out to his left, in front of the cape, below the pauldron, and the grip
    in his hand), CAPE (the cloth hanging behind him, down his right side, and streaming out to
    his left), PLUME (red, above the helmet's brim), LEG (the trousers and boots) or OTHER. The
    cape and the armour are the same navy, so the cape is told by where it hangs."""
    co = positions(body.data)
    rgb = vertex_colours(body)
    x, y, z = co[:, 0], co[:, 1], co[:, 2]
    grip, _ = seg_dist(co, np.array(SWORD_LINE[0]), np.array(SWORD_LINE[1]))
    blade = (x > 0.36) & (z > 0.05) & (z < 1.1) & (y < 0.06 - 0.2 * (x - 0.42))
    sword = (blade | (grip < 0.08)) & ~is_red(rgb)
    plume = is_red(rgb) & (z > 1.72)
    leg = (z < 0.95) & (np.abs(x) < 0.28) & (y > -0.25) & (y < np.where(z < 0.4, 0.33, 0.19)) & ~sword
    behind = (y > 0.19) & (z < 1.75)
    right = (x < -0.34) & (z > 0.25) & (z < 1.5)
    right |= is_navy(rgb) & (x < -0.38) & (z < 1.78)
    tail = (x > 0.42) & (z > 0.5) & (z < 1.5) & (y > 0.0)
    cape = (behind | right | tail) & ~sword & ~plume & ~leg
    part = np.full(len(co), OTHER)
    part[cape] = CAPE
    part[leg] = LEG
    part[plume] = PLUME
    part[sword] = SWORD
    return part, rgb


def free_sword(body, part):
    """The model is one fused surface: the blade is joined to the cape's hem where it crosses it,
    and the cape's inner side to the backs of his legs and his belt. Cut along those joins (the
    sword below SWORD_CUT_BELOW, the cape below CAPE_CUT_BELOW), so the sword moves with his hand
    and the cape with its chains. Nothing moves at rest."""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    face_part = np.array([np.bincount([part[v.index] for v in f.verts], minlength=5).argmax() for f in bm.faces])
    cut = []
    for e in bm.edges:
        if len(e.link_faces) != 2:
            continue
        a, b = face_part[e.link_faces[0].index], face_part[e.link_faces[1].index]
        top = max(e.verts[0].co.z, e.verts[1].co.z)
        if {a, b} in ({SWORD, CAPE}, {SWORD, LEG}, {SWORD, OTHER}) and top < SWORD_CUT_BELOW:
            cut.append(e)
        elif {a, b} in ({CAPE, LEG}, {CAPE, OTHER}) and top < CAPE_CUT_BELOW:
            cut.append(e)
    bmesh.ops.split_edges(bm, edges=cut)
    bm.verts.ensure_lookup_table()
    out = np.full(len(bm.verts), OTHER)
    for v in bm.verts:
        kinds = {int(face_part[f.index]) for f in v.link_faces}
        if len(kinds) == 1:
            out[v.index] = kinds.pop()
        elif SWORD in kinds and v.co.z < SWORD_CUT_BELOW:
            out[v.index] = SWORD
        elif CAPE in kinds and v.co.z < CAPE_CUT_BELOW:
            out[v.index] = CAPE
        else:
            out[v.index] = OTHER
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()
    log('sword and cape cut free along', len(cut), 'edges; parts:', {n: int((out == k).sum()) for n, k in
        (('sword', SWORD), ('cape', CAPE), ('plume', PLUME), ('leg', LEG), ('other', OTHER))})
    return out


# ----------------------------------------------------------------------------- the rig
def build_rig():
    arm = bpy.data.armatures.new(RIG)
    rig = bpy.data.objects.new(RIG, arm)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for name, head, tail, parent, deform in BONES:
        eb = arm.edit_bones.new(name)
        eb.head, eb.tail = Vector(head), Vector(tail)
        eb.roll = 0.0
        eb.use_deform = deform
        if parent:
            eb.parent = arm.edit_bones[parent]
            eb.use_connect = (Vector(arm.edit_bones[parent].tail) - eb.head).length < 1e-4
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    return rig


def heat_weights(body, rig):
    """Bone heat on a welded copy (the model's vertices are split along its UV seams, which heat
    cannot cross), read back by position."""
    copy = body.copy()
    copy.data = body.data.copy()
    bpy.context.scene.collection.objects.link(copy)
    bm = bmesh.new()
    bm.from_mesh(copy.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bm.to_mesh(copy.data)
    bm.free()
    bpy.ops.object.select_all(action='DESELECT')
    copy.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    cco = positions(copy.data)
    Wc = np.zeros((len(cco), len(DEFORM)))
    col_of = {copy.vertex_groups[nm].index: k for k, nm in enumerate(DEFORM) if nm in copy.vertex_groups}
    for v in copy.data.vertices:
        for g in v.groups:
            k = col_of.get(g.group)
            if k is not None:
                Wc[v.index, k] = g.weight
    log('welded', len(cco), 'verts; unweighted by bone heat', int((Wc.sum(1) < 1e-6).sum()))
    kd = KDTree(len(cco))
    for i, p in enumerate(cco):
        kd.insert(p, i)
    kd.balance()
    near = np.array([kd.find(p)[1] for p in positions(body.data)])
    bpy.data.objects.remove(copy)
    return Wc[near]


def bone_mids():
    return {nm: (np.array(h) + np.array(t)) / 2 for nm, h, t, p, d in BONES if d}


def nearest_of(co, names):
    """For each point, the nearest of the named bones (by distance to its segment)."""
    segs = {nm: (np.array(h), np.array(t)) for nm, h, t, p, d in BONES if nm in names}
    d = np.stack([seg_dist(co, a, b)[0] for a, b in segs.values()], 1)
    return np.array(list(segs))[d.argmin(1)]


def fix_weights(body, Wt, part):
    co = positions(body.data)
    n = len(co)
    K = {nm: k for k, nm in enumerate(DEFORM)}
    z = co[:, 2]
    Wt = Wt.copy()
    sword, cape, plume, leg = part == SWORD, part == CAPE, part == PLUME, part == LEG

    # 1. The sword, and the hand around its grip: rigid on the left hand.
    Wt[sword] = 0
    Wt[sword, K['hand_L']] = 1
    # 2. The cape follows only its chains, and nothing else follows them.
    for nm in CAPE_BONES:
        Wt[~cape, K[nm]] = 0
    for nm in DEFORM:
        if nm not in CAPE_BONES:
            Wt[cape, K[nm]] = 0
    # 3. The plume on its own bones, which move nothing else.
    for nm in PLUME_BONES:
        Wt[~plume, K[nm]] = 0
    for nm in DEFORM:
        if nm not in PLUME_BONES:
            Wt[plume, K[nm]] = 0
    # 4. The legs never follow the arms, and the arms never the legs; nothing above the hips follows the legs.
    for nm in ARM_BONES:
        Wt[leg, K[nm]] = 0
        Wt[~sword, K[nm]] *= smoothstep(0.90, 1.02, z)[~sword]
    for nm in LEG_BONES:
        Wt[(z > 1.08) & ~leg, K[nm]] = 0
    # 5. The helmet and the face are the head's alone; the pauldrons stay on the shoulders.
    helmet = (z > 1.70) & ~plume & ~cape
    Wt[helmet] = 0
    Wt[helmet, K['head']] = smoothstep(1.70, 1.76, z)[helmet]
    Wt[helmet, K['neck']] = 1 - Wt[helmet, K['head']]

    # What the rules emptied takes its neighbours' weights, over the surface.
    ed = edges(body.data)
    empty = Wt.sum(1) < 1e-6
    emptied = int(empty.sum())
    for _ in range(300):
        if not empty.any():
            break
        acc = np.zeros_like(Wt)
        cnt = np.zeros(n)
        for a, b in ((0, 1), (1, 0)):
            ok = ~empty[ed[:, b]] & empty[ed[:, a]] & (part[ed[:, a]] == part[ed[:, b]])
            np.add.at(acc, ed[ok, a], Wt[ed[ok, b]] / Wt[ed[ok, b]].sum(1, keepdims=True))
            np.add.at(cnt, ed[ok, a], 1)
        got = cnt > 0
        Wt[got] = acc[got] / cnt[got, None]
        empty &= ~got
    if empty.any():   # islands: the nearest bone of the part's own
        for mask, names in ((cape, CAPE_BONES), (plume, PLUME_BONES), (leg, LEG_BONES), (~(cape | plume | leg | sword), [b for b in DEFORM if b not in CAPE_BONES + PLUME_BONES])):
            m = empty & mask
            if m.any():
                for i, nm in zip(np.nonzero(m)[0], nearest_of(co[m], names)):
                    Wt[i, K[nm]] = 1
    # Smooth over the surface (not across the parts), the rules kept.
    Wt /= np.maximum(Wt.sum(1, keepdims=True), 1e-9)
    same = part[ed[:, 0]] == part[ed[:, 1]]
    ed_s = ed[same]
    deg = np.zeros(n)
    np.add.at(deg, ed_s[:, 0], 1)
    np.add.at(deg, ed_s[:, 1], 1)
    for _ in range(SMOOTH_STEPS):
        acc = np.zeros_like(Wt)
        np.add.at(acc, ed_s[:, 0], Wt[ed_s[:, 1]])
        np.add.at(acc, ed_s[:, 1], Wt[ed_s[:, 0]])
        Wt = np.where(deg[:, None] > 0, 0.5 * Wt + 0.5 * acc / np.maximum(deg, 1)[:, None], Wt)
        Wt[sword] = 0
        Wt[sword, K['hand_L']] = 1
        Wt /= np.maximum(Wt.sum(1, keepdims=True), 1e-9)
    Wt[Wt < 0.01] = 0
    Wt /= np.maximum(Wt.sum(1, keepdims=True), 1e-9)
    # One weight per position (seam duplicates must move together), the cut parts kept apart.
    _, seam, counts = np.unique(np.c_[co.round(5), part], axis=0, return_inverse=True, return_counts=True)
    seam = seam.ravel()
    acc = np.zeros((len(counts), Wt.shape[1]))
    np.add.at(acc, seam, Wt)
    Wt = (acc / counts[:, None])[seam]
    log('weights', {nm: int((Wt[:, k] > 0).sum()) for k, nm in enumerate(DEFORM)}, 'refilled', emptied)
    return Wt


def apply_weights(body, rig, Wt):
    for nm in DEFORM:
        body.vertex_groups.new(name=nm)
    for k, nm in enumerate(DEFORM):
        vg = body.vertex_groups[nm]
        for i in np.nonzero(Wt[:, k])[0]:
            vg.add([int(i)], float(Wt[i, k]), 'REPLACE')
    body.parent = rig
    mod = body.modifiers.new('Armature', 'ARMATURE')
    mod.object = rig


def rig_body(body):
    part, rgb = part_mask(body)
    part = free_sword(body, part)
    attr = body.data.attributes.new('part', 'INT', 'POINT')
    attr.data.foreach_set('value', part.astype(np.int32))
    rig = build_rig()
    Wt = heat_weights(body, rig)
    Wt = fix_weights(body, Wt, part)
    apply_weights(body, rig, Wt)
    return rig, part


# ----------------------------------------------------------------------------- posing
def rest_matrices(rig):
    return {pb.name: pb.bone.matrix_local.copy() for pb in rig.pose.bones}


def reset_pose(rig):
    for pb in rig.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()


def pose(rig, turns, drop=0.0):
    """Each bone turned from its rest direction about the world's axes (through its head, where its
    parents have put it); parents first."""
    reset_pose(rig)
    rest = rest_matrices(rig)
    if drop:
        pb = rig.pose.bones['root']
        M = rest['root'].copy()
        M.translation = M.translation + Vector((0, 0, -drop))
        pb.matrix = M
        bpy.context.view_layer.update()
    depth = {}
    for name, head, tail, parent, deform in BONES:
        depth[name] = 0 if parent is None else depth[parent] + 1
    for name in sorted(turns, key=lambda b: depth[b]):
        pb = rig.pose.bones[name]
        R3 = rest[name].to_3x3()
        for axis, deg in turns[name]:
            if axis == 'twist':
                R3 = Matrix.Rotation(math.radians(deg), 3, R3.col[1].normalized()) @ R3
            else:
                R3 = Matrix.Rotation(math.radians(deg), 3, axis) @ R3
        M = R3.to_4x4()
        M.translation = pb.matrix.translation
        pb.matrix = M
        bpy.context.view_layer.update()


def posed_mesh(body):
    """The body as the rig has it now: a new mesh (positions only, in metres)."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = body.evaluated_get(dg)
    me = ev.to_mesh()
    co = positions(me)
    ev.to_mesh_clear()
    return co


def ground_report(body, part, rig):
    co = posed_mesh(body)
    z = co[:, 2]
    out = {}
    for nm, m in (('body', (part != CAPE) & (part != SWORD)), ('cape', part == CAPE), ('sword', part == SWORD)):
        if m.any():
            i = np.nonzero(m)[0][z[m].argmin()]
            out[nm] = (round(float(z[i]), 3), 'at', tuple(round(float(v), 2) for v in co[i]))
    rest = rest_matrices(rig)
    hl = rig.pose.bones['hand_L']
    tip = hl.matrix @ rest['hand_L'].inverted() @ Vector(SWORD_LINE[-1])
    out['fist_R'] = tuple(round(float(v), 2) for v in rig.pose.bones['hand_R'].tail)
    out['hand_L'] = tuple(round(float(v), 2) for v in hl.tail)
    out['sword_tip'] = tuple(round(float(v), 2) for v in tip)
    out['knee_R'] = round(float(rig.pose.bones['shin_R'].head.z), 3)
    out['foot_L'] = round(float(rig.pose.bones['foot_L'].tail.z), 3)
    out['below_ground'] = int((z < -0.01).sum())
    log('GROUND', out)
    return co


def wind_weights(body, part, Wt, posed):
    """COLOR_0's alpha: how much the wind moves each vertex: the plume and the cape by how far along
    them each vertex lies, nothing of the armour; nothing that lies on the ground."""
    me = body.data
    K = {nm: k for k, nm in enumerate(DEFORM)}
    w = np.zeros(len(me.vertices))
    for nm, along in WIND_ALONG.items():
        w += Wt[:, K[nm]] * along
    w *= (part == CAPE) | (part == PLUME)
    w = np.clip(w, 0, 1)
    w *= smoothstep(0.04, 0.3, posed[:, 2])
    ed = edges(me)
    for _ in range(3):
        s = np.zeros(len(w))
        cnt = np.zeros(len(w))
        np.add.at(s, ed[:, 0], w[ed[:, 1]])
        np.add.at(s, ed[:, 1], w[ed[:, 0]])
        np.add.at(cnt, ed[:, 0], 1)
        np.add.at(cnt, ed[:, 1], 1)
        w = 0.5 * w + 0.5 * s / np.maximum(cnt, 1)
    w *= (part == CAPE) | (part == PLUME)
    col = me.color_attributes[0]
    rgba = np.empty(len(col.data) * 4)
    col.data.foreach_get('color', rgba)
    rgba = rgba.reshape(-1, 4)
    if col.domain == 'POINT':
        rgba[:, 3] = w
    else:   # per corner: by the corner's vertex
        lv = np.empty(len(me.loops), dtype=np.int64)
        me.loops.foreach_get('vertex_index', lv)
        rgba[:, 3] = w[lv]
    col.data.foreach_set('color', rgba.ravel())
    me.color_attributes.active_color = col
    log('wind', int((w > 0.3).sum()), 'of', len(w), 'vertices in the wind')


def bake_pose(body, part):
    """A copy of the body with the pose applied (a still mesh), its cape pressed up out of the
    ground where it would hang through it. The rigged body is left as it is."""
    still = body.copy()
    still.data = body.data.copy()
    still.name = still.data.name = 'igris_kneel'
    bpy.context.scene.collection.objects.link(still)
    bpy.ops.object.select_all(action='DESELECT')
    still.select_set(True)
    bpy.context.view_layer.objects.active = still
    still.parent = None
    still.matrix_world = Matrix.Identity(4)
    bpy.ops.object.modifier_apply(modifier='Armature')
    for vg in list(still.vertex_groups):
        still.vertex_groups.remove(vg)
    co = positions(still.data)
    floor = 0.012
    low = (co[:, 2] < floor) & (part != SWORD)
    co[low, 2] = floor
    still.data.vertices.foreach_set('co', co.ravel())
    still.data.update()
    log('baked', len(co), 'verts; pressed up out of the ground', int(low.sum()))
    return still


def export(ob, path):
    for o in bpy.data.objects:
        o.select_set(o == ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_vertex_color='ACTIVE',
                              export_all_vertex_colors=False, export_materials='EXPORT', export_yup=True,
                              export_texcoords=True, export_normals=True, export_animations=False,
                              export_image_format='WEBP', export_image_quality=85, export_apply=True)
    log('wrote', path, round(os.path.getsize(path) / 1e6, 2), 'MB')


def eyes_posed(rig):
    rest = rest_matrices(rig)
    M = rig.pose.bones['head'].matrix @ rest['head'].inverted()
    out = {}
    for name, (x, y, z) in EYES.items():
        p = M @ Vector((x, -z, y))
        out[name] = [round(p.x, 3), round(p.z, 3), round(-p.y, 3)]
    log('EYES', out)


def review_views(ob, image, out, prefix=''):
    W.setup_look(ob, image)
    W.review(ob, out, prefix)
    # and a three-quarter view from the camera's side
    sc = bpy.context.scene
    co = positions(ob.data)
    c = (co.min(axis=0) + co.max(axis=0)) / 2
    cam = bpy.data.objects.new('threequarter', bpy.data.cameras.new('threequarter'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.lens = 50
    d = (co.max(axis=0) - co.min(axis=0)).max() * 2.2
    at = Vector((c[0] - d * 0.45, c[1] - d * 0.85, c[2] + d * 0.25))
    cam.location = at
    cam.rotation_euler = (Vector(c) - at).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(out, prefix + 'threequarter.png')
    bpy.ops.render.render(write_still=True)


def stress_review(body, rig, out):
    image = texture_image(body)
    W.setup_look(body, image)
    os.makedirs(out, exist_ok=True)
    sc = bpy.context.scene
    cam = bpy.data.objects.new('ReviewCam', bpy.data.cameras.new('ReviewCam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.lens = 50
    sc.render.resolution_x = sc.render.resolution_y = 900
    for name, turns in [('rest', {})] + list(STRESS.items()):
        pose(rig, turns)
        for view, at in [('front', (0.3, -5.0, 1.1)), ('side', (-5.0, -0.5, 1.1))]:
            cam.location = at
            cam.rotation_euler = (Vector((0.1, 0.0, 1.0)) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
            sc.render.filepath = os.path.join(out, f'{name}_{view}.png')
            bpy.ops.render.render(write_still=True)
    reset_pose(rig)


def parts_review(body, part, out):
    """Each part in its own colour, four views."""
    me = body.data
    colours = np.array([[0.5, 0.5, 0.5, 1], [1, 1, 0.2, 1], [0.2, 0.3, 1, 1], [1, 0.2, 0.2, 1], [0.2, 1, 0.3, 1]])
    col = me.color_attributes.new('parts', 'FLOAT_COLOR', 'POINT')
    col.data.foreach_set('color', colours[part].ravel())
    m, nt, em = W.emission_material('partsview')
    attr = nt.nodes.new('ShaderNodeAttribute')
    attr.attribute_name = 'parts'
    nt.links.new(attr.outputs['Color'], em.inputs['Color'])
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.film_transparent = True
    world = bpy.data.worlds.new('w')
    sc.world = world
    me.materials.clear()
    me.materials.append(m)
    W.review(body, out, 'PARTS_')


def portrait(ob, image, path):
    """His helmet from in front and a little to his right, in the website's look, square, transparent."""
    W.setup_look(ob, image)
    sc = bpy.context.scene
    cam = bpy.data.objects.new('portrait', bpy.data.cameras.new('portrait'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.lens = 85
    look = Vector((0.04, -0.06, 1.74))
    at = look + Vector((-0.55, -1.25, 0.18))
    cam.location = at
    cam.rotation_euler = (look - at).to_track_quat('-Z', 'Y').to_euler()
    sc.render.resolution_x = sc.render.resolution_y = 640
    sc.render.resolution_percentage = 100
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    log('wrote', path)


# ----------------------------------------------------------------------------- modes
def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(args) < 2:
        raise SystemExit('usage: blender -b --factory-startup --python igris_kneel.py -- OUT_DIR probe|rig|kneel|stand [review]')
    out = os.path.abspath(args[0])
    mode = args[1]
    review = len(args) > 2 and args[2] == 'review'
    os.makedirs(out, exist_ok=True)
    rig_blend = os.path.join(out, 'igris_rig.blend')

    if mode == 'probe':
        body = load()
        part, rgb = part_mask(body)
        co = positions(body.data)
        for nm, k in (('sword', SWORD), ('cape', CAPE), ('plume', PLUME), ('leg', LEG), ('other', OTHER)):
            m = part == k
            if m.any():
                log(nm, int(m.sum()), 'colour', rgb[m].mean(0).round(3), 'x', co[m, 0].min().round(2), co[m, 0].max().round(2),
                    'z', co[m, 2].min().round(2), co[m, 2].max().round(2))
        navy = is_navy(rgb)
        log('navy', int(navy.sum()), 'pale', int(is_pale(rgb).sum()), 'red', int(is_red(rgb).sum()))
        parts_review(body, part, out)

    elif mode == 'rig':
        body = load()
        rig, part = rig_body(body)
        bpy.ops.file.pack_all()
        bpy.ops.wm.save_as_mainfile(filepath=rig_blend)
        log('saved', rig_blend)
        if review:
            stress_review(body, rig, os.path.join(out, 'rig_review'))

    elif mode == 'kneel':
        bpy.ops.wm.open_mainfile(filepath=rig_blend)
        body = bpy.data.objects['igris']
        rig = bpy.data.objects[RIG]
        part = np.empty(len(body.data.vertices), dtype=np.int32)
        body.data.attributes['part'].data.foreach_get('value', part)
        K = {nm: k for k, nm in enumerate(DEFORM)}
        Wt = np.zeros((len(part), len(DEFORM)))
        for v in body.data.vertices:
            for g in v.groups:
                nm = body.vertex_groups[g.group].name
                if nm in K:
                    Wt[v.index, K[nm]] = g.weight
        turns = {k: v for k, v in KNEEL.items() if k != 'drop'}
        pose(rig, turns, KNEEL['drop'])
        posed = ground_report(body, part, rig)
        eyes_posed(rig)
        wind_weights(body, part, Wt, posed)
        still = bake_pose(body, part)
        export(still, os.path.join(out, 'igris-kneel.glb'))
        if review:
            body.hide_render = True
            rig.hide_render = True
            review_views(still, texture_image(still), os.path.join(out, 'kneel_review'))

    elif mode == 'stand':
        bpy.ops.wm.open_mainfile(filepath=rig_blend)
        body = bpy.data.objects['igris']
        rig = bpy.data.objects[RIG]
        part = np.empty(len(body.data.vertices), dtype=np.int32)
        body.data.attributes['part'].data.foreach_get('value', part)
        K = {nm: k for k, nm in enumerate(DEFORM)}
        Wt = np.zeros((len(part), len(DEFORM)))
        for v in body.data.vertices:
            for g in v.groups:
                nm = body.vertex_groups[g.group].name
                if nm in K:
                    Wt[v.index, K[nm]] = g.weight
        reset_pose(rig)
        wind_weights(body, part, Wt, positions(body.data))
        still = bake_pose(body, part)
        still.name = still.data.name = 'igris'
        export(still, os.path.join(out, 'igris-stand.glb'))
        body.hide_render = True
        rig.hide_render = True
        image = texture_image(still)
        if review:
            review_views(still, image, os.path.join(out, 'stand_review'))
            W.review_wind(still, os.path.join(out, 'stand_review'))
        portrait(still, image, os.path.join(out, 'igris-portrait.png'))
    else:
        raise SystemExit('unknown mode ' + mode)
    sys.stdout.flush()
    os._exit(0)


if __name__ == '__main__':   # prepare_figure.py imports the steps above
    main()
