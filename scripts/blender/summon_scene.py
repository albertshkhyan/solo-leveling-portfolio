"""
Assembles the Blender scene for the SUMMON sequence (scripts/blender/summon.py) from the hero's
models. The website does not play that video: its summon is live, on the one rigged character
(rig_character.py, which takes this scene's cuts and weight rules for his body). The scene still
places the dragon and Igris for the page: summon.py prints their DRAGON and IGRIS lines.

  - the character, sources/models/jinwoo.glb (the Meshy "Shadowblade Wanderer", which ships without a
    skeleton): given a skeleton here, in this .blend only (BONES below; automatic weights, then
    corrected by region and by the texture's colours: the sword is rigid on the right hand, the
    legs never follow the coat). The file is not changed.
  - the dragon, public/models/red-dragon.glb, rig untouched, held in its 'guard' clip pose (the pose
    the page shows once it has landed), placed behind him and to the left.
  - Igris, public/models/igris.glb (scripts/blender/igris.py), standing behind him on the camera's
    side, unrigged: summon.py keys his rise out of the ground at ARISE. Left out if the file is missing.
  - the camera, the render settings, a key and a rim light, the world, and a storm-sky backdrop
    (only for previews: the final render has a transparent film and hides it).

  blender -b --factory-startup --python scripts/blender/summon_scene.py -- OUT_DIR [review]

Writes OUT_DIR/summon_scene.blend, and with `review` stress poses of the character's rig to
OUT_DIR/rig_review/.
"""
import bpy, math, os, sys
import numpy as np
from mathutils import Vector, Matrix

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CHARACTER_GLB = os.path.join(REPO, 'sources', 'models', 'jinwoo.glb')
DRAGON_GLB = os.path.join(REPO, 'public', 'models', 'red-dragon.glb')
IGRIS_GLB = os.path.join(REPO, 'public', 'models', 'igris.glb')
# He rises kneeling (scripts/blender/igris_kneel.py) and stands only when the System is called, on
# the page: the video has the kneeling model where it exists, else the standing one.
IGRIS_KNEEL_GLB = os.path.join(REPO, 'public', 'models', 'igris-kneel.glb')

CHARACTER_RIG = 'CharacterRig'
DRAGON_POSE_CLIP = 'guard'          # the dragon's pose on the page (HERO_POSE.clip)

# ----------------------------------------------------------------------------- placement
# The character stands at the origin facing -Y (the camera). The dragon stands far back, in the
# middle of the frame: a giant on the horizon rather than a beast at his shoulder. `summon.py build`
# prints where it stands as DRAGON, for HERO.layout.place (the page places it from that).
# Its feet are 0.8 m below this scene's ground (which only the previews show): there they meet the
# page's horizon, which the camera here sees a little higher up the frame than the page's does.
DRAGON_LOC = (-1.9, 16.0, -0.8)
DRAGON_SCALE = 10.0                 # metres per model unit: far back and low on all fours, it still towers over him
DRAGON_YAW_DEG = -35.0              # three-quarter, head toward the screen centre: shows the long low body

# Igris: behind him and toward the camera's side (his right, -X), facing the camera, so his sword and
# cape sweep in behind his master. The page places him from where this puts him in the frame
# (summon.py prints it as IGRIS: copy it into HERO.igris.place).
IGRIS_LOC = (-0.72, 1.0, 0.0)
IGRIS_YAW_DEG = -10.0               # + turns him toward his left (the screen's right); -10 draws his cape's tail back from the text

# Camera: about knee height, tilted up, 35 mm, placed so he stands in the right part of the frame
# and the left ~40 % stays free for the page's text.
CAMERA_LOC = (-1.15, -4.6, 0.5)
CAMERA_TILT_DEG = 9.0
CAMERA_LENS = 35.0

# ----------------------------------------------------------------------------- the character's skeleton
# name, head, tail, parent, deforms. Metres; he stands on z = 0 facing -Y, his right hand is at -X.
BONES = [
    ('root',        (-0.08, -0.08, 0.00), (-0.08, -0.08, 0.20), None, False),
    ('pelvis',      (-0.10, -0.13, 0.92), (-0.10, -0.13, 1.06), 'root', True),
    ('spine',       (-0.10, -0.13, 1.06), (-0.11, -0.13, 1.27), 'pelvis', True),
    ('chest',       (-0.11, -0.13, 1.27), (-0.12, -0.12, 1.52), 'spine', True),
    ('neck',        (-0.13, -0.12, 1.55), (-0.14, -0.14, 1.67), 'chest', True),
    ('head',        (-0.14, -0.14, 1.67), (-0.15, -0.14, 1.90), 'neck', True),
    ('hair',        (-0.15, -0.12, 1.84), (-0.14, -0.08, 1.95), 'head', True),
    ('clavicle_R',  (-0.14, -0.12, 1.50), (-0.25, -0.08, 1.51), 'chest', True),
    ('upperarm_R',  (-0.26, -0.08, 1.50), (-0.36, -0.08, 1.31), 'clavicle_R', True),
    ('forearm_R',   (-0.36, -0.08, 1.31), (-0.49, -0.19, 1.21), 'upperarm_R', True),
    ('hand_R',      (-0.49, -0.19, 1.21), (-0.56, -0.24, 1.17), 'forearm_R', True),
    ('clavicle_L',  (-0.10, -0.12, 1.50), (0.04, -0.08, 1.51), 'chest', True),
    ('upperarm_L',  (0.05, -0.08, 1.50), (0.14, -0.07, 1.27), 'clavicle_L', True),
    ('forearm_L',   (0.14, -0.07, 1.27), (0.11, -0.20, 1.10), 'upperarm_L', True),
    ('hand_L',      (0.11, -0.20, 1.10), (0.10, -0.24, 1.02), 'forearm_L', True),
    ('thigh_R',     (-0.15, -0.13, 0.92), (-0.127, -0.215, 0.554), 'pelvis', True),
    ('shin_R',      (-0.127, -0.215, 0.554), (-0.10, -0.18, 0.126), 'thigh_R', True),
    ('thigh_L',     (-0.03, -0.13, 0.92), (0.00, -0.18, 0.627), 'pelvis', True),
    ('shin_L',      (0.00, -0.18, 0.627), (0.05, -0.16, 0.127), 'thigh_L', True),
    # The coat below the waist: his right front panel, the back, and the long flap flying out to his left.
    ('coat_R1',     (-0.27, -0.06, 1.02), (-0.34, -0.02, 0.68), 'pelvis', True),
    ('coat_R2',     (-0.34, -0.02, 0.68), (-0.28, 0.00, 0.32), 'coat_R1', True),
    ('coat_B1',     (-0.10, 0.02, 1.02), (-0.08, 0.12, 0.72), 'pelvis', True),
    ('coat_B2',     (-0.08, 0.12, 0.72), (-0.02, 0.18, 0.45), 'coat_B1', True),
    ('coat_L1',     (0.10, 0.00, 1.00), (0.30, 0.14, 0.82), 'pelvis', True),
    ('coat_L2',     (0.30, 0.14, 0.82), (0.50, 0.16, 0.58), 'coat_L1', True),
    ('coat_L3',     (0.50, 0.16, 0.58), (0.48, 0.10, 0.32), 'coat_L2', True),
]
LEG_BONES = {'pelvis', 'thigh_R', 'shin_R', 'thigh_L', 'shin_L'}
# stand_pose.py stands the model on both feet by lowering his hips this far (its DROP line). The
# heights in this file (the bones above the legs, the sword's line, the pocket, the cut-offs) are
# the original sculpt's: the model is lifted by this much to be rigged, and the rig set down by it.
BODY_DROP = 0.045
COAT_BONES = {b[0] for b in BONES if b[0].startswith('coat_')}
# The sword's centre line, pommel to tip (the hand grips it between the first two points), and how
# far from it the blade, guard and gripping hand reach.
SWORD_LINE = [(-0.57, -0.25, 1.37), (-0.55, -0.25, 1.20), (-0.56, -0.22, 1.12), (-0.50, -0.20, 1.00),
              (-0.45, -0.17, 0.90), (-0.38, -0.12, 0.80)]
SWORD_RADIUS = 0.085
SWORD_CUT_BELOW = 1.0   # where the blade is joined to the coat (its tip), it is cut free below this height
COAT_CUT_BELOW = 1.0    # where the coat is joined to the trousers and shoes, it is cut free below this height
OTHER, SWORD, COAT, LEG = 0, 1, 2, 3
POCKET = ((0.10, -0.21, 1.05), 0.10, 0.10)
SMOOTH_STEPS = 12      # rounds of weight smoothing over the surface   # the left hand's pocket: centre, radius moving as one, fade


# ----------------------------------------------------------------------------- helpers
def link_new(obj, coll=None):
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:   # the importer's bone-shape sphere is not part of the model
        if o.type == 'MESH' and o.name.startswith('Icosphere') and o.parent is None:
            bpy.data.objects.remove(o)
    return [o for o in bpy.data.objects if o in set(new) and o.name in bpy.data.objects]


def vertex_colours(ob):
    """The base colour texture under each vertex (sRGB 0..1), from its UVs."""
    me = ob.data
    mat = me.materials[0]
    tex = next(n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image)
    img = tex.image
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
    col = px[yi, xi, :3]
    acc = np.zeros((len(me.vertices), 3))
    cnt = np.zeros(len(me.vertices))
    np.add.at(acc, lv, col)
    np.add.at(cnt, lv, 1)
    return acc / np.maximum(cnt, 1)[:, None]   # an 8-bit image's pixels are its stored sRGB values


# ----------------------------------------------------------------------------- the character
def build_character():
    new = import_glb(CHARACTER_GLB)
    body = next(o for o in new if o.type == 'MESH')
    for o in new:
        if o is not body and o.type == 'EMPTY' and not o.children:
            bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)   # the quantisation's scale
    body.name = 'Character'
    if BODY_DROP:
        body.data.transform(Matrix.Translation((0, 0, BODY_DROP)))
    part = free_parts(body, part_mask(body))
    attr = body.data.attributes.new('part', 'INT', 'POINT')   # kept for inspecting the rig: 0 other, 1 sword, 2 coat, 3 leg
    attr.data.foreach_set('value', part.astype(np.int32))

    arm_data = bpy.data.armatures.new(CHARACTER_RIG)
    rig = link_new(bpy.data.objects.new(CHARACTER_RIG, arm_data))
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for name, head, tail, parent, deform in BONES:
        eb = arm_data.edit_bones.new(name)
        eb.head, eb.tail = Vector(head), Vector(tail)
        eb.roll = 0.0
        eb.use_deform = deform
        if parent:
            eb.parent = arm_data.edit_bones[parent]
            eb.use_connect = (Vector(arm_data.edit_bones[parent].tail) - eb.head).length < 1e-4
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'

    # Automatic weights (bone heat) on a welded copy: the model's vertices are split along its UV
    # seams, which bone heat cannot cross. The copy's weights are then read back by position, so
    # the model itself is not changed, and corrected.
    names = [b[0] for b in BONES if b[4]]
    W = heat_weights(body, rig, names)
    W = fix_weights(body, W, names, part)
    for nm in names:
        body.vertex_groups.new(name=nm)
    for k, nm in enumerate(names):
        vg = body.vertex_groups[nm]
        for i in np.nonzero(W[:, k])[0]:
            vg.add([int(i)], float(W[i, k]), 'REPLACE')
    body.parent = rig
    rig.location.z = -BODY_DROP   # on the ground again, with the model it carries
    mod = body.modifiers.new('Armature', 'ARMATURE')
    mod.object = rig
    return body, rig


def positions(me):
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def heat_weights(body, rig, names):
    from mathutils.kdtree import KDTree
    import bmesh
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
    Wc = np.zeros((len(cco), len(names)))
    col_of = {copy.vertex_groups[nm].index: k for k, nm in enumerate(names) if nm in copy.vertex_groups}
    for v in copy.data.vertices:
        for g in v.groups:
            k = col_of.get(g.group)
            if k is not None:
                Wc[v.index, k] = g.weight
    print('WELDED', len(cco), 'verts; unweighted by bone heat', int((Wc.sum(1) < 1e-6).sum()))
    kd = KDTree(len(cco))
    for i, p in enumerate(cco):
        kd.insert(p, i)
    kd.balance()
    co = positions(body.data)
    near = np.array([kd.find(p)[1] for p in co])
    bpy.data.objects.remove(copy)
    return Wc[near]


def seam_colours(body):
    """Per vertex: its colour, and a seam group shared by the vertices at one position (the model's
    vertices are split along UV seams); the colour is averaged over the group, so every rule
    treats seam duplicates alike and the surface cannot crack along a seam."""
    co = positions(body.data)
    _, seam, counts = np.unique(co.round(6), axis=0, return_inverse=True, return_counts=True)
    seam = seam.ravel()
    rgb = vertex_colours(body)
    avg = np.zeros((len(counts), 3))
    np.add.at(avg, seam, rgb)
    return co, (avg / counts[:, None])[seam]


def is_navy(rgb):
    return (rgb[:, 2] - rgb[:, 0] > 0.06) & (rgb[:, 0] < 0.32)   # the coat (and the navy of the shoes)


def part_mask(body):
    """Per vertex, which part it is: SWORD (the sword and the hand around its grip: near the blade's
    line and not the coat's navy), COAT (navy, below the chest), LEG (trousers and shoes) or OTHER."""
    co, rgb = seam_colours(body)
    x, y, z = co[:, 0], co[:, 1], co[:, 2]
    navy = is_navy(rgb)
    skin = (rgb[:, 0] > 0.55) & (rgb[:, 0] - rgb[:, 2] > 0.1)
    d = np.min([seg_dist(co, np.array(SWORD_LINE[i]), np.array(SWORD_LINE[i + 1])) for i in range(len(SWORD_LINE) - 1)], axis=0)
    sword = (d < SWORD_RADIUS) & ~navy & ((z < 1.13) | (x < -0.50))
    shins = [b for b in BONES if b[0].startswith('shin_')]
    near_shin = np.min([seg_dist(co, np.array(h), np.array(t)) for _, h, t, _, _ in shins], axis=0) < 0.13
    shoe = navy & (z < 0.33) & near_shin
    leg = ((~navy & ~skin & (z < 1.0) & (x > -0.27) & (x < 0.14) & (y > -0.32) & (y < 0.20)) | shoe) & ~sword
    coat = navy & (z < 1.05) & ~shoe & ~sword
    part = np.full(len(co), OTHER)
    part[coat] = COAT
    part[leg] = LEG
    part[sword] = SWORD
    return part


def free_parts(body, part):
    """The model is one fused surface: the blade's tip is joined to the coat panel behind it, and the
    coat's hem and pocket to the trousers and shoes. Cut along those joins (the blade below its
    grip, the coat below the waist), so each can move on its own. Nothing moves at rest. Returns
    each vertex's part on the cut mesh (the part all its faces are, or OTHER)."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    face_part = [np.bincount([part[v.index] for v in f.verts], minlength=4).argmax() for f in bm.faces]
    below = {frozenset((SWORD, COAT)): SWORD_CUT_BELOW, frozenset((SWORD, LEG)): SWORD_CUT_BELOW,
             frozenset((COAT, LEG)): COAT_CUT_BELOW}
    cut = []
    for e in bm.edges:
        if len(e.link_faces) != 2:
            continue
        pair = frozenset((face_part[e.link_faces[0].index], face_part[e.link_faces[1].index]))
        if pair in below and max(e.verts[0].co.z, e.verts[1].co.z) < below[pair]:
            cut.append(e)
    bmesh.ops.split_edges(bm, edges=cut)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    out = np.full(len(bm.verts), OTHER)
    for v in bm.verts:
        kinds = {face_part[f.index] for f in v.link_faces}
        if len(kinds) == 1:
            out[v.index] = kinds.pop()
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()
    print('PARTS CUT FREE along', len(cut), 'edges:', {n: int((out == k).sum()) for n, k in (('sword', SWORD), ('coat', COAT), ('leg', LEG))})
    return out


def fix_weights(body, W, names, part):
    co, rgb = seam_colours(body)
    n = len(co)
    sword = part == SWORD
    # seam groups, kept apart where the parts were cut free (there the two sides must part)
    _, seam, counts = np.unique(np.c_[co.round(6), part], axis=0, return_inverse=True, return_counts=True)
    seam = seam.ravel()
    K = {nm: k for k, nm in enumerate(names)}
    x, z = co[:, 0], co[:, 2]
    navy = is_navy(rgb)

    # 1. The sword, and the hand around its grip: rigid on the hand.
    W[sword] = 0
    W[sword, K['hand_R']] = 1

    # 2. The legs never follow the coat, and the coat never follows the legs (bone heat reaches across
    # where the hem hangs against a shin).
    for nm in COAT_BONES:
        W[part == LEG, K[nm]] = 0
    for nm in ('thigh_R', 'shin_R', 'thigh_L', 'shin_L'):
        W[part == COAT, K[nm]] = 0
    legs = int((part == LEG).sum())

    # 3. Nothing below the hips follows the arms (but the sword), and the coat around the pockets
    # does not either. Ramps, not cut-offs, so no seam opens where a rule starts.
    left = x > -0.05
    below_hips = np.clip((z - 0.88) / 0.07, 0, 1)
    for nm in ('upperarm_R', 'forearm_R', 'hand_R', 'upperarm_L', 'forearm_L', 'hand_L'):
        k = K[nm]
        W[~sword, k] *= below_hips[~sword]
        side = left if nm.endswith('_L') else ~left
        lo = 1.12 if nm.endswith('_L') else 0.95   # the left hand's pocket reaches higher
        coat_ramp = np.clip((z - lo) / 0.12, 0, 1)
        m = navy & side & ~sword
        W[m, k] *= coat_ramp[m]

    # 5. The hair: only what is above the eyes.
    hair = z > 1.80
    W[~hair, K['hair']] = 0
    t = np.clip((z - 1.82) / 0.08, 0, 1)
    W[hair] *= (1 - t[hair])[:, None]
    W[hair, K['hair']] = t[hair]
    W[hair, K['head']] += 1e-3

    # What the rules above emptied takes its neighbours' weights, spreading over the surface (not
    # the nearest bone, which can be one the rules just took away).
    ed = np.empty(len(body.data.edges) * 2, dtype=np.int64)
    body.data.edges.foreach_get('vertices', ed)
    ed = ed.reshape(-1, 2)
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
    if empty.any():   # islands with no weighted neighbour: the nearest bone
        mids = np.array([(np.array(h) + np.array(tl)) / 2 for nm, h, tl, p, dd in BONES if dd])
        near = np.argmin(((co[empty, None, :] - mids[None]) ** 2).sum(-1), axis=1)
        W[np.nonzero(empty)[0], near] = 1
    # 4. The left hand is in its pocket, and the model fuses hand, pocket and trousers there into one
    # tangle: the whole pocket moves as one, with the coat's weights there (averaged), fading back
    # to each vertex's own weights over the next POCKET[2] metres.
    centre, inner, fade = np.array(POCKET[0]), POCKET[1], POCKET[2]
    r = np.linalg.norm(co - centre, axis=1)
    core = (r < inner) & navy & ~sword
    if core.any():
        target = W[core].mean(0)
        target /= target.sum()
        t = np.clip((inner + fade - r) / fade, 0, 1)[:, None]
        t[part == LEG] = 0   # the trousers stay on the legs (they were cut free of the coat)
        W = (1 - t) * W + t * target[None]
    # Smooth the weights over the surface (bone heat and the rules above leave sharp steps that
    # stretch at strong poses), keeping the sword rigid and the legs off the coat.
    W /= W.sum(1, keepdims=True)
    deg = np.zeros(n)
    np.add.at(deg, ed[:, 0], 1)
    np.add.at(deg, ed[:, 1], 1)
    for _ in range(SMOOTH_STEPS):
        acc = np.zeros_like(W)
        np.add.at(acc, ed[:, 0], W[ed[:, 1]])
        np.add.at(acc, ed[:, 1], W[ed[:, 0]])
        W = np.where(deg[:, None] > 0, 0.5 * W + 0.5 * acc / np.maximum(deg, 1)[:, None], W)
        W[sword] = 0
        W[sword, K['hand_R']] = 1
        for nm in COAT_BONES:
            W[part == LEG, K[nm]] = 0
        W /= W.sum(1, keepdims=True)
    W /= W.sum(1, keepdims=True)
    W[W < 0.01] = 0
    W /= W.sum(1, keepdims=True)
    # One weight per position (seam duplicates must move together).
    acc = np.zeros((len(counts), W.shape[1]))
    np.add.at(acc, seam, W)
    W = (acc / counts[:, None])[seam]
    print('WEIGHTS', {nm: int((W[:, k] > 0).sum()) for k, nm in enumerate(names)}, 'sword', int(sword.sum()), 'legs', legs,
          'refilled from neighbours', emptied)
    return W


def seg_dist(p, a, b):
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)


# ----------------------------------------------------------------------------- the dragon
def build_dragon():
    new = import_glb(DRAGON_GLB)
    rig = next(o for o in new if o.type == 'ARMATURE')
    top = rig
    while top.parent:
        top = top.parent
    root = link_new(bpy.data.objects.new('DragonRoot', None))
    root.location = DRAGON_LOC
    # The model faces +Y: turn it to face the camera (-Y), then the three-quarter turn.
    root.rotation_euler = (0, 0, math.radians(180 + DRAGON_YAW_DEG))
    root.scale = (DRAGON_SCALE,) * 3
    top.parent = root
    rig.name = 'DragonRig'
    act = bpy.data.actions.get(DRAGON_POSE_CLIP)
    rig.animation_data_create()
    rig.animation_data.action = act
    if act.slots:
        rig.animation_data.action_slot = act.slots[0]
    bpy.context.scene.frame_set(1)
    # Hold the clip's pose as the rig's own pose (the current pose), then free the rig of the clip.
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION' if pb.rotation_mode == 'QUATERNION' else pb.rotation_mode
    posed = {pb.name: (pb.location.copy(), pb.rotation_quaternion.copy(), pb.scale.copy()) for pb in rig.pose.bones}
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.location, pb.rotation_quaternion, pb.scale = posed[pb.name]
    return rig


# ----------------------------------------------------------------------------- Igris
def build_igris():
    """Igris, as the page has him (no rig): his own textured material, kneeling (or standing) at IGRIS_LOC."""
    glb = IGRIS_KNEEL_GLB if os.path.exists(IGRIS_KNEEL_GLB) else IGRIS_GLB
    if not os.path.exists(glb):
        print('NO IGRIS: missing', glb)
        return None
    print('IGRIS from', glb)
    new = import_glb(glb)
    body = next(o for o in new if o.type == 'MESH')
    for o in new:
        if o is not body and o.type == 'EMPTY' and not o.children:
            bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)   # the quantisation's scale
    for o in new:
        if o is not body and o.name in bpy.data.objects and o.type == 'EMPTY' and not o.children:
            bpy.data.objects.remove(o)
    body.name = 'Igris'
    body.location = IGRIS_LOC
    body.rotation_mode = 'XYZ'   # the glTF import leaves it in quaternions, where rotation_euler does nothing
    body.rotation_euler = (0, 0, math.radians(IGRIS_YAW_DEG))
    return body


# ----------------------------------------------------------------------------- the stage
def build_stage():
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
    sc.render.resolution_percentage = 100
    sc.render.fps = 30
    sc.frame_start, sc.frame_end = 1, 120
    sc.render.film_transparent = True
    sc.render.use_motion_blur = True
    sc.render.motion_blur_shutter = 0.5
    sc.eevee.taa_render_samples = 64
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'

    cam = link_new(bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera')))
    cam.location = CAMERA_LOC
    cam.rotation_euler = (math.radians(90 + CAMERA_TILT_DEG), 0, 0)
    cam.data.lens = CAMERA_LENS
    cam.data.clip_end = 200
    sc.camera = cam

    world = bpy.data.worlds.new('StormWorld')
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.09, 0.012, 0.01, 1)
    bg.inputs['Strength'].default_value = 1.0
    sc.world = world

    # The key light is a spot on him alone (from the front, above, the camera's left): the dragon
    # behind stays a dark silhouette with a red rim, like the page's dimmed, hazy dragon.
    key = link_new(bpy.data.objects.new('KeyLight', bpy.data.lights.new('KeyLight', 'SPOT')))
    key.data.energy = 900
    key.data.color = (1.0, 0.93, 0.9)
    key.data.spot_size = math.radians(34)
    key.data.spot_blend = 0.35
    key.data.shadow_soft_size = 0.4
    key.location = (-2.6, -3.6, 3.4)
    key.rotation_euler = (Vector((0.0, 0.0, 1.05)) - Vector(key.location)).to_track_quat('-Z', 'Y').to_euler()
    rim = link_new(bpy.data.objects.new('RimLight', bpy.data.lights.new('RimLight', 'AREA')))
    rim.data.energy = 900
    rim.data.color = (1.0, 0.16, 0.08)
    rim.data.size = 4
    rim.location = (1.5, 3.0, 4.0)
    rim.rotation_euler = (Vector((0.2, -0.6, 1.0)) - Vector(rim.location)).to_track_quat('-Z', 'Y').to_euler()

    # The storm sky, for previews only (the final render is transparent and hides it).
    coll = bpy.data.collections.new('SkyBackdrop')
    sc.collection.children.link(coll)
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 70, 16))
    sky = bpy.context.active_object
    sky.name = 'StormSky'
    sky.scale = (170, 80, 1)
    sky.rotation_euler = (math.radians(90), 0, 0)
    for c in sky.users_collection:
        c.objects.unlink(sky)
    coll.objects.link(sky)
    m = bpy.data.materials.new('StormSky')
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 3.2
    noise.inputs['Detail'].default_value = 8.0
    noise.inputs['Roughness'].default_value = 0.62
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.32
    ramp.color_ramp.elements[0].color = (0.006, 0.0, 0.0, 1)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (0.32, 0.03, 0.02, 1)
    emis = nt.nodes.new('ShaderNodeEmission')
    emis.name = 'CloudGlow'
    emis.inputs['Strength'].default_value = 1.0
    diff = nt.nodes.new('ShaderNodeBsdfDiffuse')   # so a light inside the clouds can light them
    add = nt.nodes.new('ShaderNodeAddShader')
    nt.links.new(tc.outputs['Generated'], noise.inputs['Vector'])
    nt.links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], emis.inputs['Color'])
    nt.links.new(ramp.outputs['Color'], diff.inputs['Color'])
    nt.links.new(emis.outputs[0], add.inputs[0])
    nt.links.new(diff.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], out.inputs['Surface'])
    sky.data.materials.append(m)
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 30, 0))   # ground, also previews only
    ground = bpy.context.active_object
    ground.name = 'StormGround'
    ground.scale = (200, 120, 1)
    for c in ground.users_collection:
        c.objects.unlink(ground)
    coll.objects.link(ground)
    gm = bpy.data.materials.new('StormGround')
    gm.use_nodes = True
    gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.03, 0.006, 0.005, 1)
    gm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.9
    ground.data.materials.append(gm)
    return cam


# ----------------------------------------------------------------------------- review
STRESS = {   # bone: (axis, degrees), about the bone's own axes
    'arm_forward': {'upperarm_R': ('X', -75), 'forearm_R': ('X', -10)},
    'arm_thrust': {'upperarm_R': ('X', -85), 'forearm_R': ('X', 15), 'chest': ('X', 6), 'spine': ('X', 4)},
    'coat_wind': {'coat_L1': ('X', 18), 'coat_L2': ('X', 15), 'coat_R1': ('X', 14), 'coat_B1': ('X', 14), 'hair': ('X', 15)},
    'lean_back': {'spine': ('X', -6), 'chest': ('X', -6), 'head': ('X', -8)},
}


def review(rig, out):
    sc = bpy.context.scene
    os.makedirs(out, exist_ok=True)
    for o in bpy.data.objects:   # the character alone
        if o.type == 'MESH' and o.name != 'Character':
            o.hide_render = True
    cam = bpy.data.objects.new('ReviewCam', bpy.data.cameras.new('ReviewCam'))
    sc.collection.objects.link(cam)
    keep = sc.camera
    sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = 900, 900
    sc.render.film_transparent = False
    sc.world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.5, 0.5, 0.55, 1)
    cam.data.lens = 50
    for pose, rot in [('rest', {})] + list(STRESS.items()):
        for pb in rig.pose.bones:
            pb.rotation_quaternion = (1, 0, 0, 0)
        for bone, (axis, deg) in rot.items():
            rig.pose.bones[bone].rotation_quaternion = Matrix.Rotation(math.radians(deg), 4, axis).to_quaternion()
        bpy.context.view_layer.update()
        for view, at in [('front', (0.25, -4.2, 1.1)), ('side', (-4.2, -0.4, 1.1))]:
            cam.location = at
            cam.rotation_euler = (Vector((-0.1, -0.1, 1.0)) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
            sc.render.filepath = os.path.join(out, f'{pose}_{view}.png')
            bpy.ops.render.render(write_still=True)
    for pb in rig.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)
    sc.camera = keep


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if not args:
        raise SystemExit('usage: blender -b --factory-startup --python summon_scene.py -- OUT_DIR [review]')
    out = os.path.abspath(args[0])
    os.makedirs(out, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body, rig = build_character()
    build_dragon()
    build_igris()
    build_stage()
    if len(args) > 1 and args[1] == 'review':
        review(rig, os.path.join(out, 'rig_review'))
        return
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'summon_scene.blend'))
    print('SAVED', os.path.join(out, 'summon_scene.blend'))


if __name__ == '__main__':   # Blender runs --python scripts as __main__; importing only defines
    main()
