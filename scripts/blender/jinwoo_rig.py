"""
Rigs, skins and animates the hero's Sung Jinwoo model, and exports it for the website.

Starts from OUT_DIR/jinwoo-web.blend, which jinwoo.py writes: the painted sculpt, reduced, standing on
z = 0 and facing -Y (x is his left), with the arms and hands cut free of the coat and a `part`
attribute saying what each vertex is.

  blender -b --factory-startup --python scripts/blender/jinwoo_rig.py -- OUT_DIR [review]

Writes OUT_DIR/jinwoo.glb (skinned mesh, skeleton, the clips `idle` and `arise`) and
OUT_DIR/jinwoo-rigged.blend (with the IK/FK controls, for working on the animation by hand). With
`review` it also renders OUT_DIR/review/*.png: the clips and a set of stress poses from three sides.

The skeleton: root, pelvis, three spine bones, neck, head; clavicle, upper arm, forearm, hand, a thumb
and one chain for the four fingers on each side (the sculpt's fingers are fused to each other, so they
bend together); thigh, shin, foot, toe; five two-bone chains for the coat's skirt and four hair bones.
Controls (not exported): IK targets and pole targets for the feet (on) and the hands (off: the arms are
animated FK; raise the `IK` constraint's influence on a forearm to switch).
"""
import bmesh, bpy, json, math, os, struct, sys
import numpy as np
from mathutils import Matrix, Quaternion, Vector

PARTS = ['hair', 'skin', 'coat', 'stole', 'shirt', 'silver', 'armor', 'belt', 'trousers', 'boots']   # as PALETTE in jinwoo.py
FPS = 30

# ----------------------------------------------------------------------------- skeleton
# name, head, tail, parent: metres, in the standing model's space.
BONES = [
    ('root', (0, 0, 0), (0, 0, 0.12), None),
    ('pelvis', (-0.005, 0.005, 0.94), (-0.005, 0.010, 1.08), 'root'),
    ('spine', (-0.005, 0.010, 1.08), (0.003, 0.030, 1.25), 'pelvis'),
    ('chest', (0.003, 0.030, 1.25), (0.008, 0.040, 1.40), 'spine'),
    ('chest2', (0.008, 0.040, 1.40), (0.004, 0.035, 1.545), 'chest'),
    ('neck', (0.004, 0.035, 1.545), (0.0, 0.0, 1.645), 'chest2'),
    ('head', (0.0, 0.0, 1.645), (-0.010, -0.030, 1.85), 'neck'),

    ('clavicle_L', (0.030, 0.015, 1.49), (0.175, -0.010, 1.505), 'chest2'),
    ('upperarm_L', (0.185, -0.012, 1.50), (0.216, -0.028, 1.225), 'clavicle_L'),
    ('forearm_L', (0.216, -0.028, 1.225), (0.229, -0.093, 0.955), 'upperarm_L'),
    ('hand_L', (0.229, -0.093, 0.955), (0.243, -0.110, 0.885), 'forearm_L'),
    ('fingers1_L', (0.245, -0.112, 0.880), (0.228, -0.105, 0.847), 'hand_L'),
    ('fingers2_L', (0.228, -0.105, 0.847), (0.205, -0.100, 0.818), 'fingers1_L'),
    ('thumb1_L', (0.205, -0.110, 0.915), (0.188, -0.119, 0.875), 'hand_L'),
    ('thumb2_L', (0.188, -0.119, 0.875), (0.193, -0.114, 0.822), 'thumb1_L'),

    ('clavicle_R', (-0.020, 0.060, 1.49), (-0.140, 0.115, 1.505), 'chest2'),
    ('upperarm_R', (-0.150, 0.120, 1.50), (-0.163, 0.152, 1.225), 'clavicle_R'),
    ('forearm_R', (-0.163, 0.152, 1.225), (-0.228, 0.146, 0.955), 'upperarm_R'),
    ('hand_R', (-0.228, 0.146, 0.955), (-0.246, 0.153, 0.885), 'forearm_R'),
    ('fingers1_R', (-0.250, 0.152, 0.878), (-0.236, 0.150, 0.848), 'hand_R'),
    ('fingers2_R', (-0.236, 0.150, 0.848), (-0.212, 0.152, 0.822), 'fingers1_R'),
    ('thumb1_R', (-0.238, 0.110, 0.900), (-0.229, 0.092, 0.872), 'hand_R'),
    ('thumb2_R', (-0.229, 0.092, 0.872), (-0.224, 0.089, 0.846), 'thumb1_R'),

    ('thigh_L', (0.088, -0.045, 0.93), (0.117, -0.048, 0.52), 'pelvis'),
    ('shin_L', (0.117, -0.048, 0.52), (0.137, -0.025, 0.09), 'thigh_L'),
    ('foot_L', (0.137, -0.025, 0.09), (0.127, -0.150, 0.02), 'shin_L'),
    ('toe_L', (0.127, -0.150, 0.02), (0.122, -0.215, 0.015), 'foot_L'),
    ('thigh_R', (-0.097, 0.050, 0.93), (-0.113, 0.072, 0.52), 'pelvis'),
    ('shin_R', (-0.113, 0.072, 0.52), (-0.121, 0.112, 0.09), 'thigh_R'),
    ('foot_R', (-0.121, 0.112, 0.09), (-0.195, 0.030, 0.02), 'shin_R'),
    ('toe_R', (-0.195, 0.030, 0.02), (-0.235, -0.020, 0.015), 'foot_R'),

    ('hair_F', (0.0, -0.090, 1.80), (0.0, -0.130, 1.70), 'head'),
    ('hair_B', (-0.010, 0.060, 1.80), (-0.010, 0.090, 1.68), 'head'),
    ('hair_L', (0.060, -0.020, 1.80), (0.085, -0.020, 1.70), 'head'),
    ('hair_R', (-0.080, -0.020, 1.80), (-0.100, -0.020, 1.70), 'head'),
]
# The coat's skirt: chains hanging from the pelvis, named by where they are around him, with the
# direction (x, y) from his centre.
COAT_CENTRE = (-0.01, 0.0)
COAT = [('FL', (0.60, -0.80)), ('L', (1.0, 0.10)), ('B', (0.10, 1.0)), ('R', (-1.0, 0.20)), ('FR', (-0.60, -0.80))]
COAT_Z = (1.00, 0.74, 0.46)
for _name, _d in COAT:
    _d = Vector(_d).normalized()
    _p = [(COAT_CENTRE[0] + _d.x * r, COAT_CENTRE[1] + _d.y * r, z) for r, z in zip((0.16, 0.18, 0.20), COAT_Z)]
    BONES += [(f'coat_{_name}1', _p[0], _p[1], 'pelvis'), (f'coat_{_name}2', _p[1], _p[2], f'coat_{_name}1')]

ARM = ['upperarm', 'forearm', 'hand', 'fingers1', 'fingers2', 'thumb1', 'thumb2']
SECONDARY = [b[0] for b in BONES if b[0].startswith(('coat_', 'hair_'))]
ARM_FREE_BELOW = 1.36   # below this height the arms are cut free of the coat (ARM_CUTS in jinwoo.py)
NECK_BLEND = (1.54, 1.60)   # the generated head goes from the neck bone to the head bone across these heights


def select(*objs):
    for o in bpy.data.objects:
        o.select_set(o in objs)
    bpy.context.view_layer.objects.active = objs[-1]


def build_armature(mesh_ob):
    data = bpy.data.armatures.new('jinwoo-rig')
    arm = bpy.data.objects.new('jinwoo-rig', data)
    bpy.context.scene.collection.objects.link(arm)
    select(arm)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = data.edit_bones
    for name, head, tail, parent in BONES:
        b = eb.new(name)
        b.head, b.tail, b.roll = head, tail, 0.0
        b.use_deform = True
        if parent:
            b.parent = eb[parent]

    def control(name, head, tail, like=None):
        b = eb.new(name)
        b.head, b.tail = head, tail
        b.roll = eb[like].roll if like else 0.0
        b.use_deform = False
        b.parent = eb['root']
        return b
    for s in 'LR':
        foot, shin, fore = eb[f'foot_{s}'], eb[f'shin_{s}'], eb[f'forearm_{s}']
        control(f'ik_foot_{s}', foot.head, foot.tail, f'foot_{s}')
        control(f'pole_knee_{s}', shin.head + Vector((0, -0.5, 0)), shin.head + Vector((0, -0.5, 0.08)))
        control(f'ik_hand_{s}', fore.tail, fore.tail + (eb[f'hand_{s}'].tail - eb[f'hand_{s}'].head), f'hand_{s}')
        control(f'pole_elbow_{s}', fore.head + Vector((0, 0.5, 0)), fore.head + Vector((0, 0.5, 0.08)))
    bpy.ops.object.mode_set(mode='OBJECT')

    for s in 'LR':
        pb = arm.pose.bones
        ik = pb[f'shin_{s}'].constraints.new('IK')
        ik.name, ik.target, ik.subtarget, ik.chain_count = 'IK', arm, f'ik_foot_{s}', 2
        ik.pole_target, ik.pole_subtarget = arm, f'pole_knee_{s}'
        ik.pole_angle = pole_angle(arm, f'thigh_{s}', f'shin_{s}', f'pole_knee_{s}')
        flat = pb[f'foot_{s}'].constraints.new('COPY_ROTATION')   # the foot keeps the control's angle: flat on the floor
        flat.name, flat.target, flat.subtarget = 'Flat', arm, f'ik_foot_{s}'
        ik = pb[f'forearm_{s}'].constraints.new('IK')
        ik.name, ik.target, ik.subtarget, ik.chain_count = 'IK', arm, f'ik_hand_{s}', 2
        ik.pole_target, ik.pole_subtarget = arm, f'pole_elbow_{s}'
        ik.pole_angle = pole_angle(arm, f'upperarm_{s}', f'forearm_{s}', f'pole_elbow_{s}')
        ik.influence = 0.0   # FK by default
    for b in arm.pose.bones:
        b.rotation_mode = 'QUATERNION'
    mesh_ob.parent = arm
    # The IK must leave the rest pose alone: a wrong pole angle rolls a limb about its own length,
    # which nothing shows until the skin is on it.
    arm_ik = [arm.pose.bones[f'forearm_{s}'].constraints['IK'] for s in 'LR']
    for c in arm_ik:
        c.influence = 1.0
    bpy.context.view_layer.update()
    for s in 'LR':
        for name in (f'thigh_{s}', f'shin_{s}', f'foot_{s}', f'upperarm_{s}', f'forearm_{s}'):
            off = math.degrees(arm.pose.bones[name].matrix.to_quaternion().rotation_difference(
                arm.data.bones[name].matrix_local.to_quaternion()).angle)
            if off > 1.0:
                raise SystemExit(f'IK moves {name} by {off:.1f} degrees at rest')
    for c in arm_ik:
        c.influence = 0.0   # FK by default
    return arm


def pole_angle(arm, base, tip, pole):
    """The IK pole angle that leaves the chain exactly as it is at rest."""
    b, t, p = (arm.data.bones[n] for n in (base, tip, pole))
    pole_normal = (t.tail_local - b.head_local).cross(p.head_local - b.head_local)
    projected = pole_normal.cross(b.tail_local - b.head_local)
    x_axis = b.matrix_local.to_3x3().col[0]
    angle = x_axis.angle(projected)
    return -angle if x_axis.cross(projected).angle(b.tail_local - b.head_local) < 1 else angle


# ----------------------------------------------------------------------------- skin weights
def ss(a, b, t):
    """smoothstep from a to b (a > b runs it backwards)."""
    t = np.clip((np.asarray(t, dtype=float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mesh_arrays(me):
    n = len(me.vertices)
    co = np.empty(n * 3)
    me.vertices.foreach_get('co', co)
    ed = np.empty(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get('vertices', ed)
    part = np.empty(n, dtype=np.int32)
    me.attributes['part'].data.foreach_get('value', part)
    return co.reshape(-1, 3), ed.reshape(-1, 2), part


def components(n, ed, keep):
    """Connected components of the mesh's vertices over the edges whose two ends are both in `keep`."""
    parent = np.arange(n)

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for a, b in ed[keep[ed[:, 0]] & keep[ed[:, 1]]].tolist():
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb
    return np.array([find(i) for i in range(n)])


def skin(mesh_ob, arm):
    """Automatic (bone heat) weights for the body, then corrected with what each vertex is: the arms and
    the body never share a bone below the armpit, the hair follows the head, cloth does not, and the
    coat's skirt hangs from its own chains."""
    me = mesh_ob.data
    co, ed, part = mesh_arrays(me)
    n = len(co)
    x, y, z = co.T
    names = [b[0] for b in BONES]
    col = {name: i for i, name in enumerate(names)}

    def is_part(*which):
        return np.isin(part, [PARTS.index(k) for k in which])

    # 1. bone heat for the body, without the secondary bones (they would steal the legs and the head)
    #    and without the head: the generated head (everything not joined to the body: its neck ends
    #    inside the collar) is many shells, some shut in behind others where no bone can see them,
    #    and the solver gives up on it. It is rigid anyway, and the hair follows it (3.).
    whole = components(n, ed, np.ones(n, dtype=bool))
    head = whole != whole[z.argmin()]
    body_only = bpy.data.objects.new('heat', me.copy())
    bpy.context.scene.collection.objects.link(body_only)
    bm = bmesh.new()
    bm.from_mesh(body_only.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.flatnonzero(head)], context='VERTS')
    bm.to_mesh(body_only.data)
    bm.free()
    for name in SECONDARY:
        arm.data.bones[name].use_deform = False
    select(body_only, arm)
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    for name in SECONDARY:
        arm.data.bones[name].use_deform = True
    W = np.zeros((n, len(names)))
    kept = np.flatnonzero(~head)
    index = {g.index: col[g.name] for g in body_only.vertex_groups if g.name in col}
    for v in body_only.data.vertices:
        for g in v.groups:
            if g.group in index:
                W[kept[v.index], index[g.group]] = g.weight
    heat_mesh = body_only.data
    bpy.data.objects.remove(body_only)
    bpy.data.meshes.remove(heat_mesh)
    if (W[kept].sum(axis=1) < 1e-6).mean() > 0.02:
        raise SystemExit('automatic weights failed: %d vertices without weights' % int((W[kept].sum(axis=1) < 1e-6).sum()))
    mesh_ob.parent = None
    select(mesh_ob, arm)
    bpy.ops.object.parent_set(type='ARMATURE_NAME')   # the armature modifier; the groups are written below
    # the head: on the head bone, its neck blending down to the neck bone
    up = ss(*NECK_BLEND, z)
    W[head, col['head']] = up[head]
    W[head, col['neck']] = 1 - up[head]

    def cols(*prefixes, side=None):
        return [i for i, nm in enumerate(names) if nm.startswith(prefixes) and (side is None or nm.endswith('_' + side))]

    # 2. arms and body. Below the armpit they are separate pieces of mesh: find them from the wrists.
    low = z < ARM_FREE_BELOW
    comp = components(n, ed, low)
    arm_side = np.zeros(n, dtype=int)   # 0 body, 1 his left arm, 2 his right arm
    for k, s in enumerate('LR'):
        wrist = np.array(next(b for b in BONES if b[0] == f'hand_{s}')[1])
        d = np.linalg.norm(co - wrist, axis=1)
        d[~low] = 9
        arm_side[(comp == comp[d.argmin()]) & low] = k + 1
    for k, s in enumerate('LR'):
        own = cols(*ARM, side=s)
        other = [i for i in range(len(names)) if i not in own]
        mine = arm_side == k + 1
        lost = W[np.ix_(mine, other)].sum(axis=1)
        W[np.ix_(mine, other)] = 0
        # an arm vertex that bone heat gave to the body goes to the arm bone nearest in height
        seg = np.array([col[f'upperarm_{s}'], col[f'forearm_{s}'], col[f'hand_{s}']])
        elbow, wrist_z = BONES[col[f'forearm_{s}']][1][2], BONES[col[f'hand_{s}']][1][2]
        nearest = seg[(z[mine] < elbow).astype(int) + (z[mine] < wrist_z).astype(int)]
        W[np.nonzero(mine)[0], nearest] += lost
        body = (arm_side == 0) & low
        W[np.ix_(body, own)] = 0
    W[W.sum(axis=1) < 1e-6, col['pelvis']] = 1   # nothing left: cannot happen above the feet, but never leave a hole

    # 3. head: the hair goes with it, cloth (hood, collar) does not
    hair = is_part('hair') & (z > 1.55)
    W[hair] = 0
    W[hair, col['head']] = 1
    tips = hair * ss(1.80, 1.69, z)
    strands = {'hair_F': tips * ss(-0.05, -0.10, y), 'hair_B': tips * ss(0.04, 0.08, y),
               'hair_L': tips * ss(0.05, 0.08, x) * ss(-0.10, -0.06, y), 'hair_R': tips * ss(-0.06, -0.09, x) * ss(-0.10, -0.06, y)}
    total = sum(strands.values())
    scale = np.where(total > 0.8, 0.8 / np.maximum(total, 1e-9), 1.0)
    for name, w in strands.items():
        W[:, col[name]] += w * scale
    W[:, col['head']] -= total * scale
    cloth = is_part('coat', 'stole', 'armor', 'shirt', 'silver')
    moved = W[cloth, col['head']] + 0.7 * W[cloth, col['neck']]
    W[cloth, col['chest2']] += moved
    W[cloth, col['head']] = 0
    W[cloth, col['neck']] *= 0.3

    # 4. the coat's skirt: its own chains below the waist, shared between the two nearest
    skirt = (is_part('coat', 'stole') & (arm_side == 0)) * ss(1.06, 0.93, z)
    angle = np.arctan2(y - COAT_CENTRE[1], x - COAT_CENTRE[0])
    chain_angle = np.array([math.atan2(d[1], d[0]) for _, d in COAT])
    order = np.argsort(chain_angle)
    ca = chain_angle[order]
    share = np.zeros((n, len(COAT)))
    for i in range(len(ca)):
        a0, a1 = ca[i], ca[(i + 1) % len(ca)]
        span = (a1 - a0) % (2 * math.pi)
        t = ((angle - a0) % (2 * math.pi)) / span
        inside = t < 1
        front_gap = span > math.pi * 0.6 and {COAT[order[i]][0], COAT[order[(i + 1) % len(ca)]][0]} == {'FL', 'FR'}
        tt = np.where(t < 0.5, 0.0, 1.0) if front_gap else ss(0, 1, t)   # the coat is open at the front: no sharing across it
        share[inside, order[i]] += (1 - tt)[inside]
        share[inside, order[(i + 1) % len(ca)]] += tt[inside]
    lower = ss(0.80, 0.62, z)
    W *= (1 - skirt)[:, None]
    for k, (name, _) in enumerate(COAT):
        W[:, col[f'coat_{name}1']] += skirt * share[:, k] * (1 - lower)
        W[:, col[f'coat_{name}2']] += skirt * share[:, k] * lower

    # 5. smooth over the mesh (arms and body are separate there, so nothing leaks between them),
    #    keep the four strongest bones per vertex, normalise
    deg = np.bincount(ed.ravel(), minlength=n)[:, None]
    for _ in range(3):
        acc = np.zeros_like(W)
        np.add.at(acc, ed[:, 0], W[ed[:, 1]])
        np.add.at(acc, ed[:, 1], W[ed[:, 0]])
        W = 0.5 * W + 0.5 * acc / np.maximum(deg, 1)
    for k, s in enumerate('LR'):   # the smoothing must not undo the separation
        own = cols(*ARM, side=s)
        W[np.ix_((arm_side == 0) & low, own)] = 0
    drop = np.argsort(-W, axis=1)[:, 4:]
    W[np.arange(n)[:, None], drop] = 0
    W[W < 0.01] = 0
    W /= np.maximum(W.sum(axis=1, keepdims=True), 1e-9)

    mesh_ob.vertex_groups.clear()
    q = np.round(W * 200).astype(int)
    for j, name in enumerate(names):
        vg = mesh_ob.vertex_groups.new(name=name)
        for v in np.unique(q[:, j]):
            if v > 0:
                vg.add(np.nonzero(q[:, j] == v)[0].tolist(), v / 200, 'REPLACE')
    print('SKIN', {'arm L': int((arm_side == 1).sum()), 'arm R': int((arm_side == 2).sum()), 'hair': int(hair.sum()),
                   'skirt': int((skirt > 0.5).sum())})
    return arm_side


# ----------------------------------------------------------------------------- animation
AXES = {'X': Vector((1, 0, 0)), 'Y': Vector((0, 1, 0)), 'Z': Vector((0, 0, 1))}


def pose(arm, rotations, moves=None):
    """Poses the rig. `rotations`: bone -> [(axis, degrees), ...] applied in that order about the model's
    axes (X: his left, Y: behind him, Z: up) as the bone's parent carries them. 'T' turns the bone about
    its own length (twist) and is always applied first, while the bone still lies along its rest
    direction. `moves`: bone -> (x, y, z) offset in metres along the model's axes."""
    for pb in arm.pose.bones:
        rest = pb.bone.matrix_local.to_3x3()
        q = Quaternion()
        for axis, degrees in sorted(rotations.get(pb.name, ()), key=lambda r: r[0] != 'T'):
            a = rest.col[1].normalized() if axis == 'T' else AXES[axis]
            q = Quaternion(a, math.radians(degrees)) @ q
        rq = rest.to_quaternion()
        pb.rotation_quaternion = rq.inverted() @ q @ rq
        pb.location = rest.transposed() @ Vector((moves or {}).get(pb.name, (0, 0, 0)))


def key(arm, frame):
    for pb in arm.pose.bones:
        pb.keyframe_insert('rotation_quaternion', frame=frame)
        if pb.name in ('pelvis', 'chest', 'ik_foot_L', 'ik_foot_R', 'ik_hand_L', 'ik_hand_R'):
            pb.keyframe_insert('location', frame=frame)


def fcurves(action):
    try:
        return list(action.fcurves)
    except AttributeError:   # layered actions
        return [fc for layer in action.layers for strip in layer.strips for bag in strip.channelbags for fc in bag.fcurves]


def add(*dicts):
    """Sums pose dictionaries: rotations are appended, bone by bone."""
    out = {}
    for d in dicts:
        for k, v in d.items():
            out[k] = out.get(k, []) + list(v)
    return out


def idle_pose(t):
    """The idle loop at phase t (0..1): two breaths, the head wandering, the upper body leaning a little
    from one side to the other, and the arms, fingers, coat and hair following late. From the hips down
    he stands still: his legs are almost straight, so the smallest move of the pelvis would make the
    knees work hard to keep the feet where they are."""
    tau = 2 * math.pi
    breath = (1 - math.cos(tau * 2 * t)) / 2   # 0 breathed out .. 1 breathed in
    shift = math.sin(tau * t)                  # leaning to his left (+) or right (-)
    drift = math.sin(tau * t + 1.3)
    late = lambda phase, n=1: math.sin(tau * n * t - phase)
    r = {
        'spine': [('Y', 0.5 * shift), ('X', -0.2 * breath)],
        'chest': [('X', -0.7 * breath), ('Y', -0.2 * shift)],
        'chest2': [('X', -0.5 * breath), ('Y', -0.2 * shift)],
        'neck': [('X', 0.6 * breath), ('Z', 1.2 * drift)],
        'head': [('X', 0.6 * breath + 0.6 * late(0.4)), ('Z', 2.0 * drift), ('Y', -0.3 * shift)],
        'clavicle_L': [('Y', -1.2 * breath)], 'clavicle_R': [('Y', 1.2 * breath)],
        'upperarm_L': [('X', 0.6 * breath + 0.7 * late(0.9)), ('Y', -0.4 * shift - 0.5 * breath)],
        'upperarm_R': [('X', 0.6 * breath + 0.7 * late(1.2)), ('Y', -0.4 * shift + 0.5 * breath)],
        'forearm_L': [('X', -0.8 * late(1.5))], 'forearm_R': [('X', -0.8 * late(1.8))],
        'hand_L': [('X', -1.2 * late(2.1))], 'hand_R': [('X', -1.2 * late(2.4))],
        'fingers1_L': [('Y', 2.5 * late(0.6, 2))], 'fingers2_L': [('Y', 2.0 * late(1.0, 2))],
        'fingers1_R': [('Y', -3.0 * late(0.3, 2))], 'fingers2_R': [('Y', -3.0 * late(0.7, 2))],
        'thumb1_R': [('X', 2.0 * late(0.5, 2))],
        'hair_F': [('X', 1.5 * late(0.7, 2))], 'hair_B': [('X', -1.2 * late(0.9, 2))],
        'hair_L': [('Y', 1.2 * late(0.5))], 'hair_R': [('Y', 1.2 * late(0.5))],
    }
    for name, _ in COAT:   # the skirt hangs from hips that do not move: it only stirs
        r[f'coat_{name}1'] = [('Y', 0.5 * late(0.7)), ('X', 0.4 * late(1.0, 2))]
        r[f'coat_{name}2'] = [('Y', 0.7 * late(1.3)), ('X', 0.5 * late(1.6, 2))]
    return r, {'chest': (0, -0.001 * breath, 0.002 * breath)}


# The ARISE gesture, by his right arm: (seconds, rotations, moves). Poses are built from these pieces.
ARISE_APEX = 1.0   # seconds into the clip at which the hand is up and opens: the website lines the shout up with it


def arise_poses():
    lift = lambda k: {   # the right arm coming up and out, the palm turning up: k = 0 hanging .. 1 raised
        'clavicle_R': [('Y', 6 * k), ('Z', -8 * k)],
        'upperarm_R': [('T', 25 * k), ('X', -45 * k), ('Y', 14 * k)],
        'forearm_R': [('T', 45 * k), ('X', -50 * k)],
        'hand_R': [('T', 20 * k)],
    }
    hand = lambda spread: {   # fingers opening (1) or closing into a grip (-1)
        'fingers1_R': [('Y', 28 * spread)], 'fingers2_R': [('Y', 30 * spread)],
        'thumb1_R': [('X', 16 * spread)], 'thumb2_R': [('X', 12 * spread)],
    }
    body = lambda k: {   # the body answering the arm: chest up and open, chin up and toward the hand
        'spine': [('X', -2.5 * k), ('Z', 3 * k)],   # from the waist up: the hips and legs stay planted
        'chest': [('X', -3.5 * k), ('Z', 4 * k)],
        'chest2': [('X', -2 * k)],
        'neck': [('X', -4 * k), ('Z', -3 * k)],
        'head': [('X', -9 * k), ('Z', -5 * k)],
        'clavicle_L': [('Y', 3 * k)],
        'upperarm_L': [('X', 7 * k), ('Y', -4 * k)],
        'forearm_L': [('X', -6 * k)],
        'fingers1_L': [('Y', -6 * k)], 'fingers2_L': [('Y', -6 * k)],
    }
    # the skirt of the coat thrown back and out (degrees), each panel away from the middle
    coat = lambda back, out: add(*({f'coat_{n}1': [('X', back), ('Y', out * (-1 if d[0] > 0 else 1))],
                                    f'coat_{n}2': [('X', back * 1.5), ('Y', out * 1.4 * (-1 if d[0] > 0 else 1))]} for n, d in COAT))
    hair = lambda k: {'hair_F': [('X', 6 * k)], 'hair_B': [('X', 5 * k)], 'hair_L': [('X', 4 * k)], 'hair_R': [('X', 4 * k)]}
    return [
        (0.00, add(), {}),
        (0.25, add(lift(-0.04), body(-0.35), hand(-0.4), coat(-2, 0), hair(0.5)), {}),   # gathering himself
        (0.70, add(lift(0.78), body(0.6), hand(-0.3), coat(3, 2), hair(-0.8)), {}),
        (ARISE_APEX, add(lift(1.06), body(1.05), hand(1.0), coat(8, 6), hair(-1.2)), {}),   # the hand opens
        (1.22, add(lift(1.00), body(0.97), hand(0.8), coat(3, 4), hair(-0.2)), {}),
        (1.90, add(lift(1.03), body(0.92), hand(0.45), coat(4, 3), hair(-0.5)), {}),   # drawing it up
        (2.50, add(lift(1.07), body(0.88), hand(-0.7), coat(5, 4), hair(-0.6)), {}),   # the hand closes
        (2.90, add(lift(1.02), body(0.8), hand(-0.75), coat(3, 2), hair(-0.3)), {}),
        (3.45, add(lift(0.42), body(0.35), hand(-0.4), coat(-3, 1), hair(0.4)), {}),
        (3.90, add(lift(0.04), body(0.03), hand(-0.1), coat(-1, 0), hair(0.2)), {}),
        (4.30, add(), {}),
    ]


def animate(arm):
    sc = bpy.context.scene
    sc.render.fps = FPS
    ad = arm.animation_data_create()
    clips = {}

    def new_action(name):
        action = bpy.data.actions.new(name)
        ad.action = action
        return action

    idle = new_action('idle')
    frames = 8 * FPS
    for f in range(0, frames + 1, 8):
        pose(arm, *idle_pose(f / frames))
        key(arm, f)
    for fc in fcurves(idle):
        for k in fc.keyframe_points:
            k.interpolation = 'BEZIER'
        fc.modifiers.new('CYCLES')   # loops, and makes the automatic handles wrap around the loop point
        fc.update()
    clips['idle'] = (idle, frames)

    arise = new_action('arise')
    for seconds, rotations, moves in arise_poses():
        pose(arm, rotations, moves)
        key(arm, round(seconds * FPS))
    for fc in fcurves(arise):
        for k in fc.keyframe_points:
            k.interpolation = 'BEZIER'
            k.handle_left_type = k.handle_right_type = 'AUTO_CLAMPED'
        fc.update()
    clips['arise'] = (arise, round(arise_poses()[-1][0] * FPS))

    ad.action = None
    pose(arm, {})
    for name, (action, end) in clips.items():   # one NLA track per clip: each becomes a glTF animation of that name
        track = ad.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 0, action)
        strip.action_frame_start, strip.action_frame_end = 0, end
        track.mute = True
    return clips


def show(arm, clips, name, frame):
    """Puts the rig in frame `frame` of clip `name` (None: the rest pose)."""
    ad = arm.animation_data
    ad.action = clips[name][0] if name else None
    if not name:
        pose(arm, {})
    bpy.context.scene.frame_set(frame)
    bpy.context.view_layer.update()


# ----------------------------------------------------------------------------- export, review
def read_glb(path):
    with open(path, 'rb') as f:
        data = f.read()
    n = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20 + n])
    m = struct.unpack_from('<I', data, 20 + n)[0]
    return doc, bytearray(data[28 + n:28 + n + m])


def write_glb(path, doc, binary):
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    binary = bytes(binary) + b'\0' * (-len(binary) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(binary)))
        f.write(struct.pack('<I4s', len(text), b'JSON') + text)
        f.write(struct.pack('<I4s', len(binary), b'BIN\0') + binary)


def restore_precision(path, plain):
    """The exporter's Meshopt compression keeps animated rotations to 8 bits: every bone then moves in
    steps of about 0.6 degrees, and the whole figure trembles. This puts the keys and the bind matrices of
    `plain` (the same export, uncompressed) into the compressed file at `path`, as plain floats."""
    doc, binary = read_glb(path)
    src, src_bin = read_glb(plain)
    size = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
    moved = {}

    def bring(index):
        if index not in moved:
            acc = dict(src['accessors'][index])
            view = src['bufferViews'][acc['bufferView']]
            assert acc['componentType'] == 5126 and 'byteStride' not in view
            start = view.get('byteOffset', 0) + acc.pop('byteOffset', 0)
            length = acc['count'] * size[acc['type']] * 4
            binary.extend(b'\0' * (-len(binary) % 4))
            doc['bufferViews'].append({'buffer': 0, 'byteOffset': len(binary), 'byteLength': length})
            binary.extend(src_bin[start:start + length])
            acc['bufferView'] = len(doc['bufferViews']) - 1
            doc['accessors'].append(acc)
            moved[index] = len(doc['accessors']) - 1
        return moved[index]

    name = lambda d, node: d['nodes'][node]['name']
    for anim in doc['animations']:
        other = next(a for a in src['animations'] if a['name'] == anim['name'])
        keys = {(name(src, c['target']['node']), c['target']['path']): other['samplers'][c['sampler']] for c in other['channels']}
        for c in anim['channels']:
            theirs = keys[name(doc, c['target']['node']), c['target']['path']]
            mine = anim['samplers'][c['sampler']]
            mine['input'], mine['output'] = bring(theirs['input']), bring(theirs['output'])
    for skin, other in zip(doc['skins'], src['skins']):
        assert [name(doc, j) for j in skin['joints']] == [name(src, j) for j in other['joints']]
        skin['inverseBindMatrices'] = bring(other['inverseBindMatrices'])
    doc['buffers'][0]['byteLength'] = len(binary) + (-len(binary) % 4)
    write_glb(path, doc, binary)


def export(mesh_ob, arm, path):
    for track in arm.animation_data.nla_tracks:
        track.mute = False
    arm.animation_data.action = None
    select(mesh_ob, arm)
    plain = path[:-4] + '-plain.glb'
    for target, compress in ((path, True), (plain, False)):
        bpy.ops.export_scene.gltf(
            filepath=target, export_format='GLB', use_selection=True, export_yup=True,
            export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_materials='NONE', export_texcoords=False,
            export_skins=True, export_influence_nb=4, export_def_bones=True,
            export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_frame_step=2,
            export_optimize_animation_size=True, export_meshopt_compression_enable=compress)
    restore_precision(path, plain)
    os.remove(plain)
    for track in arm.animation_data.nla_tracks:
        track.mute = True
    print('EXPORTED', path, os.path.getsize(path))


VIEWS = {'front': (0, -1, 0.12), 'side': (-1, -0.25, 0.1), 'back': (0.45, 1, 0.15)}


def review(mesh_ob, arm, clips, out):
    os.makedirs(out, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.light, sh.color_type, sh.show_cavity, sh.cavity_type = 'STUDIO', 'VERTEX', True, 'BOTH'
    sc.world = sc.world or bpy.data.worlds.new('w')
    sc.world.color = (0.32, 0.32, 0.34)
    sc.render.film_transparent = False
    sc.render.resolution_x, sc.render.resolution_y = 560, 900
    arm.hide_render = True
    cam = bpy.data.objects.new('review', bpy.data.cameras.new('review'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type, cam.data.ortho_scale = 'ORTHO', 2.15

    def shoot(tag):
        for view, d in VIEWS.items():
            d = Vector(d).normalized()
            cam.location = Vector((0, 0, 0.98)) + d * 6
            cam.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
            sc.render.filepath = os.path.join(out, f'{tag}-{view}.png')
            bpy.ops.render.render(write_still=True)

    show(arm, clips, None, 0)
    shoot('rest')
    for seconds in (0.25, 0.70, 1.0, 1.9, 2.5, 3.45):
        show(arm, clips, 'arise', round(seconds * FPS))
        shoot(f'arise-{seconds:.2f}')
    for phase in (0.25, 0.75):
        show(arm, clips, 'idle', round(phase * 8 * FPS))
        shoot(f'idle-{phase:.2f}')
    # stress poses: far beyond what the clips ask, to show where the skin breaks
    stress = {
        'arms-out': {'upperarm_L': [('Y', -70)], 'upperarm_R': [('Y', 70)]},
        'arms-forward': {'upperarm_L': [('X', -80)], 'upperarm_R': [('X', -80)], 'forearm_L': [('X', -40)], 'forearm_R': [('X', -40)]},
        'twist-bow': {'spine': [('Z', 15), ('X', -10)], 'chest': [('Z', 15), ('X', -10)], 'head': [('Z', 30), ('X', -15)]},
        'step': {'thigh_L': [('X', -35)], 'shin_L': [('X', 45)], 'coat_FL1': [('X', -20)], 'coat_FR1': [('X', -20)], 'coat_B1': [('X', 20)]},
    }
    for tag, rotations in stress.items():
        show(arm, clips, None, 0)
        if tag == 'step':
            arm.pose.bones['shin_L'].constraints['IK'].influence = 0
        pose(arm, rotations)
        bpy.context.view_layer.update()
        shoot(f'stress-{tag}')
        arm.pose.bones['shin_L'].constraints['IK'].influence = 1
    show(arm, clips, None, 0)
    arm.hide_render = False


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if not args:
        raise SystemExit('usage: blender -b --factory-startup --python jinwoo_rig.py -- OUT_DIR [review]')
    out = os.path.abspath(args[0])
    bpy.ops.wm.open_mainfile(filepath=os.path.join(out, 'jinwoo-web.blend'))
    mesh_ob = next(o for o in bpy.data.objects if o.type == 'MESH')
    for o in list(bpy.data.objects):
        if o != mesh_ob:
            bpy.data.objects.remove(o)
    mesh_ob.modifiers.clear()
    mesh_ob.data.materials.clear()
    arm = build_armature(mesh_ob)
    skin(mesh_ob, arm)
    clips = animate(arm)
    export(mesh_ob, arm, os.path.join(out, 'jinwoo.glb'))
    if 'review' in args[1:]:
        review(mesh_ob, arm, clips, os.path.join(out, 'review'))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'jinwoo-rigged.blend'))


main()
