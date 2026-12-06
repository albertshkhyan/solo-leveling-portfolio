"""
Stands the hero's model squarely on both feet, and bakes that into the mesh.

The Meshy sculpt (wanderer.py's jinwoo.glb: one still mesh, no skeleton) is
caught mid-step: his left leg crosses in behind the right, its shoe off the ground with the heel
up and the toe down, and the right heel is raised too. Here the model is given the summon scene's
skeleton for a moment (summon_scene.build_character: the same weights, the legs cut free of the
coat), with a foot bone added to each leg and the left leg's bones put where that leg really is,
and the legs are posed:

  - the hips lowered by PELVIS_DROP: the right leg is already straight, so its heel can only come
    down if the hips do. Everything above them moves down with them, unchanged;
  - the left foot set beside the right, FEET_APART between the ankles, LEFT_BACK behind, its toes
    turned out as much as the right's (mirrored);
  - each foot turned until the longest flat stretch of its sole is level front to back, then the leg
    solved (two-bone IK, the knee bending forward; a shin may lengthen up to MAX_STRETCH) until the
    sole meets z = 0.

Then the pose is applied to the mesh, the skeleton dropped, and the model exported as before, with
a new poster.

Run it on the model as wanderer.py makes it (the original, mid-step), never on its own output:

  blender -b --factory-startup --python scripts/blender/stand_pose.py -- SCULPT.glb OUT_DIR [review]

Writes OUT_DIR/jinwoo.glb (pack it: node scripts/models/pack-glb.mjs OUT_DIR/jinwoo.glb
sources/models/jinwoo.glb, the model rig_character.py rigs) and OUT_DIR/jinwoo-poster.png (the
website's poster is the rigged model's, from rig_character.py `poster`), and with `review`
front, side and back views of the legs before and after to OUT_DIR/review/. The log ends with:

  FRAME {...}       for HERO.character.frame
  DROP d            subtract it from the y of HERO.character.eyes; set BODY_DROP in summon_scene.py
  LEGS [...]        the posed leg bones, in summon_scene.py's space (lifted by BODY_DROP): copy into its BONES
"""
import bpy, importlib.util, math, os, sys
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))

# ---- SETTINGS ---------------------------------------------------------------------------------
PELVIS_DROP = 0.045   # metres the hips (and all above them) come down: room for both heels and soft knees
FEET_APART = 0.15     # metres between the ankles, side to side
LEFT_BACK = 0.02      # the left ankle this far behind the right (a natural, not a parade-ground, stance)

# The legs as they are in the sculpt (metres, z up, facing -y, x to his left). The summon scene's own
# left leg bones follow the lifted leg only roughly; these were measured from the trouser and shoe
# vertices: hip, knee and ankle down the middle of the leg, and the toe at the front of the shoe.
SCULPT_LEGS = {
    'thigh_R': ((-0.15, -0.13, 0.92), (-0.12, -0.19, 0.55)),
    'shin_R': ((-0.12, -0.19, 0.55), (-0.10, -0.18, 0.12)),
    'foot_R': ((-0.10, -0.18, 0.12), (-0.109, -0.30, 0.03)),
    # The left leg is bent: its knee is where the trousers' centre line turns (it runs down to about
    # z 0.70, then back toward the lifted shoe). Its ankle sits in its shoe as the right one does in
    # the right shoe: 9 cm in from the heel along the sole, 8 cm above it.
    'thigh_L': ((-0.03, -0.13, 0.92), (0.015, -0.225, 0.64)),
    'shin_L': ((0.015, -0.225, 0.64), (-0.01, 0.038, 0.237)),
    'foot_L': ((-0.01, 0.038, 0.237), (-0.013, -0.04, 0.111)),
}
SHOE_TOP = 0.34       # a shoe is the leg's surface below this height (metres, in the sculpt)
ANKLE_BLEND = 0.06    # the trousers' hem fades from the foot's hold to the shin's over this far from the shoe
MAX_STRETCH = 1.05    # a shin may lengthen this much to reach the ground (the sculpt's legs differ a little)
DEBUG = bool(os.environ.get('STAND_DEBUG'))
FORWARD = Vector((0.0, -1.0, 0.0))
UP = Vector((0.0, 0.0, 1.0))


def log(msg):
    print(f'[stand_pose] {msg}')


def load_scene_module():
    spec = importlib.util.spec_from_file_location('summon_scene', os.path.join(HERE, 'summon_scene.py'))
    ss = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ss)
    return ss


def update():
    bpy.context.view_layer.update()


def rotate_about(pb, axis_or_quat, angle=None, pivot=None):
    """Turns a pose bone (and what hangs off it) about a pivot (its head), in armature space."""
    p = pivot if pivot is not None else pb.head.copy()
    rot = axis_or_quat.to_matrix().to_4x4() if angle is None else Matrix.Rotation(angle, 4, axis_or_quat)
    pb.matrix = Matrix.Translation(p) @ rot @ Matrix.Translation(-p) @ pb.matrix
    update()


def weights(body, names):
    W = np.zeros((len(body.data.vertices), len(names)))
    col = {body.vertex_groups[n].index: k for k, n in enumerate(names) if n in body.vertex_groups}
    for v in body.data.vertices:
        for g in v.groups:
            k = col.get(g.group)
            if k is not None:
                W[v.index, k] = g.weight
    return W


def rigid_shoes(ss, body, part):
    """Each shoe moves as one piece on its foot bone (bone heat splits it between foot and shin, so
    turning the foot would bend the shoe). The shoe is told from the trousers by colour (the
    trousers are black; the shoe navy, white and grey); the trousers' hem fades from the foot to the
    shin over ANKLE_BLEND from the shoe. The foot moves nothing outside the leg (not the coat's hem).
    Returns each side's shoe (vertex mask)."""
    from mathutils.kdtree import KDTree
    co, rgb = ss.seam_colours(body)
    names = [g.name for g in body.vertex_groups]
    W = weights(body, names)
    K = {n: k for k, n in enumerate(names)}
    lum = rgb @ np.array([0.299, 0.587, 0.114])
    black = (lum < 0.13) & ~ss.is_navy(rgb)
    shoes = {}
    for side in 'RL':
        shin, foot = K[f'shin_{side}'], K[f'foot_{side}']
        ankle, toe = (np.array(v) for v in SCULPT_LEGS[f'foot_{side}'])
        mine = (part == ss.LEG) & (W[:, shin] + W[:, foot] > 0.5) & (co[:, 2] < SHOE_TOP + 0.12)
        # Strays the leg's part picked up away from this foot (a scrap of the hem by the other shin).
        mine &= ss.seg_dist(co, ankle + (ankle - toe) * 0.6, toe + (toe - ankle) * 0.6) < 0.12
        shoe = mine & ~black & (co[:, 2] < SHOE_TOP)
        tree = KDTree(int(shoe.sum()))
        for i, p in enumerate(co[shoe]):
            tree.insert(p, i)
        tree.balance()
        t = np.zeros(len(co))
        t[shoe] = 1
        for i in np.nonzero(mine & ~shoe)[0]:
            d = tree.find(co[i])[2]
            x = max(0.0, 1 - d / ANKLE_BLEND)
            t[i] = x * x * (3 - 2 * x)
        both = W[mine, shin] + W[mine, foot]
        W[mine, foot] = both * t[mine]
        W[mine, shin] = both * (1 - t[mine])
        W[part != ss.LEG, foot] = 0
        shoes[side] = shoe
        log(f'foot_{side}: {int(shoe.sum())} shoe vertices rigid on the foot, '
            f'{int((mine & ~shoe & (t > 0.01)).sum())} of the hem blending into the shin')
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    for n, k in K.items():
        vg = body.vertex_groups[n]
        vg.remove(list(range(len(co))))
        for i in np.nonzero(W[:, k] > 1e-4)[0]:
            vg.add([int(i)], float(W[i, k]), 'REPLACE')
    return shoes


def deformed(body):
    deps = bpy.context.evaluated_depsgraph_get()
    ev = body.evaluated_get(deps)
    me = ev.to_mesh()
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    ev.to_mesh_clear()
    return co.reshape(-1, 3)


def flat(v):
    return Vector((v.x, v.y, 0.0))


def lower_hull_slope(u, z):
    """The slope of the longest edge of the lower convex hull of the points (u, z): the flat stretch a
    sole would stand on."""
    order = np.argsort(u)
    pts = np.c_[u[order], z[order]]
    hull = []
    for p in pts:
        while len(hull) >= 2:
            (x1, y1), (x2, y2) = hull[-2], hull[-1]
            if (x2 - x1) * (p[1] - y1) - (y2 - y1) * (p[0] - x1) <= 0:
                hull.pop()
            else:
                break
        hull.append(p)
    best, slope = 0.0, 0.0
    for a, b in zip(hull, hull[1:]):
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        if length > best:
            best, slope = length, math.atan2(b[1] - a[1], b[0] - a[0])
    return slope


def two_bone_ik(thigh, shin, foot, target):
    """Thigh and shin turned so the ankle (shin's tail) is on `target`, the knee bending toward FORWARD.
    Out of reach, the shin lengthens (up to MAX_STRETCH; the foot does not inherit it)."""
    # Rest lengths: a pose bone's own head and tail ignore its scale (the mesh does not), so the
    # ankle is read from the foot's head, which follows the stretch.
    hip = thigh.head.copy()
    d_vec = target - hip
    l1, l2 = thigh.bone.length, shin.bone.length
    need = (d_vec.length / 0.995 - l1) / l2
    stretch = min(MAX_STRETCH, max(1.0, need))
    shin.scale = (1.0, stretch, 1.0)
    update()
    l2 *= stretch
    d = min(d_vec.length, (l1 + l2) * 0.9995)
    u = d_vec.normalized()
    a = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
    h = math.sqrt(max(0.0, l1 * l1 - a * a))
    pole = (FORWARD - u * FORWARD.dot(u)).normalized()
    knee = hip + u * a + pole * h
    rotate_about(thigh, (thigh.tail - thigh.head).rotation_difference(knee - hip))
    rotate_about(shin, (shin.tail - shin.head).rotation_difference(hip + u * d - shin.head))
    return math.degrees((knee - hip).angle(hip + u * d - knee)) if h > 1e-6 else 0.0   # 0 = straight


def heel_toe(body, shoe, heading):
    """Lowest points of the back and front 4 cm of a shoe, along the heading."""
    p = deformed(body)[shoe]
    u = p @ np.array(heading)
    return p[u < u.min() + 0.04][:, 2].min(), p[u > u.max() - 0.04][:, 2].min()


def level_foot(body, foot, shoe, heading, limit_deg=35.0):
    """Turns the foot about its ankle: toes toward `heading` (horizontal), then pitched so heel and toe
    stand at the same height. The pitch is searched within +-limit_deg, so the sole can never stand
    on its edge (a vertical sole also has a flat lower hull)."""
    h = flat(foot.tail - foot.head).normalized()
    yaw = h.angle(heading) if h.length > 0 else 0.0
    if abs(yaw) > 1e-4:
        rotate_about(foot, UP, (1.0 if h.cross(heading).z > 0 else -1.0) * yaw)
    side = UP.cross(heading)
    start = foot.matrix.copy()

    def cost(deg):
        foot.matrix = start
        update()
        rotate_about(foot, side, math.radians(deg))
        heel, toe = heel_toe(body, shoe, heading)
        return abs(heel - toe)

    best = min(range(-int(limit_deg), int(limit_deg) + 1, 5), key=cost)
    best = min((best + d * 0.5 for d in range(-10, 11)), key=cost)
    cost(best)
    if DEBUG:
        heel, toe = heel_toe(body, shoe, heading)
        log(f'  {foot.name} pitch {best:+.1f}°: heel {heel * 100:+.1f} cm, toe {toe * 100:+.1f} cm')


def sole_report(body, foot, shoe, name):
    p = deformed(body)[shoe]
    h = flat(foot.tail - foot.head).normalized()
    u = p @ np.array(h)
    heel = p[u < u.min() + 0.04][:, 2].min()
    toe = p[u > u.max() - 0.04][:, 2].min()
    centre = p[:, :2].mean(0)
    log(f'{name}: heel {heel * 100:+.1f} cm, toe {toe * 100:+.1f} cm off the ground; shoe centre '
        f'x {centre[0]:+.3f} y {centre[1]:+.3f}; toes {math.degrees(math.atan2(-h.x, -h.y)):+.0f}° out of straight ahead')


def views(body, folder, tag):
    os.makedirs(folder, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'
    sc.display.shading.color_type = 'TEXTURE'
    sc.render.resolution_x, sc.render.resolution_y = 500, 700
    cam = bpy.data.objects.get('LegCam') or bpy.data.objects.new('LegCam', bpy.data.cameras.new('LegCam'))
    if cam.name not in sc.collection.objects:
        sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 1.15
    c = Vector((-0.05, -0.05, 0.45))
    for name, d in (('front', Vector((0, -1, 0))), ('side', Vector((1, 0, 0))), ('back', Vector((0, 1, 0)))):
        cam.location = c + d * 5
        cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(folder, f'{tag}_{name}.png')
        bpy.ops.render.render(write_still=True)


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(args) < 2:
        raise SystemExit('usage: blender -b --factory-startup --python stand_pose.py -- SCULPT.glb OUT_DIR [review]')
    src, out = (os.path.abspath(a) for a in args[:2])
    review = len(args) > 2 and args[2] == 'review'
    os.makedirs(out, exist_ok=True)

    ss = load_scene_module()
    ss.CHARACTER_GLB = src
    ss.BODY_DROP = 0.0   # the sculpt as it is: the scene's body heights are its own
    # The legs (thigh, shin, and now a foot) where SCULPT_LEGS has them, each parent before its child.
    bones = []
    for b in ss.BONES:
        if b[0].startswith('thigh_'):
            side = b[0][-1]
            for name, parent in ((f'thigh_{side}', 'pelvis'), (f'shin_{side}', f'thigh_{side}'), (f'foot_{side}', f'shin_{side}')):
                bones.append((name, *SCULPT_LEGS[name], parent, True))
        elif b[0] not in SCULPT_LEGS:
            bones.append(b)
    ss.BONES = bones
    ss.LEG_BONES = set(ss.LEG_BONES) | {'foot_R', 'foot_L'}

    bpy.ops.wm.read_factory_settings(use_empty=True)
    body, rig = ss.build_character()
    part = np.array([d.value for d in body.data.attributes['part'].data])
    shoes = rigid_shoes(ss, body, part)
    log(f"shoes: right {int(shoes['R'].sum())} vertices, left {int(shoes['L'].sum())}")
    if review:
        views(body, os.path.join(out, 'review'), 'before')

    for side in 'RL':   # a shin's stretch stays in the shin: the shoe keeps its size
        rig.data.bones[f'foot_{side}'].inherit_scale = 'NONE'
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE')
    pb = rig.pose.bones
    for side in 'RL':
        sole_report(body, pb[f'foot_{side}'], shoes[side], f'{side} foot before')

    # The hips come down; the feet are posed from there.
    pelvis = pb['pelvis']
    pelvis.matrix = Matrix.Translation((0, 0, -PELVIS_DROP)) @ pelvis.matrix
    update()

    right_ankle = pb['foot_R'].head.copy()
    right_heading = flat(pb['foot_R'].tail - pb['foot_R'].head).normalized()
    plan = {
        'R': (right_ankle.copy(), right_heading),
        'L': (Vector((right_ankle.x + FEET_APART, right_ankle.y + LEFT_BACK, right_ankle.z)),
              Vector((-right_heading.x, right_heading.y, 0.0))),
    }
    bend = {}
    for side in 'RL':
        thigh, shin, foot = pb[f'thigh_{side}'], pb[f'shin_{side}'], pb[f'foot_{side}']
        target, heading = plan[side]
        reach = thigh.bone.length + shin.bone.length * MAX_STRETCH
        for _ in range(8):
            bend[side] = two_bone_ik(thigh, shin, foot, target)
            level_foot(body, foot, shoes[side], heading)
            low = float(deformed(body)[shoes[side]][:, 2].min())
            if DEBUG:
                log(f'  {side}: hip-target {(target - thigh.head).length:.3f}, thigh {thigh.bone.length:.3f}, '
                    f'shin {shin.bone.length:.3f} x{shin.scale.y:.3f}, ankle off target {(foot.head - target).length * 1000:.1f} mm, '
                    f'bend {bend[side]:.1f}°, sole {low * 100:+.1f} cm')
            if abs(low) < 5e-4:
                break
            target = target - UP * low
            if (target - thigh.head).length > reach:
                log(f'{side} leg: the ground is out of reach; raise PELVIS_DROP')
                break
        miss = (foot.head - target).length
        log(f'{side} leg: knee bent {bend[side]:.1f}°, shin lengthened {(shin.scale.y - 1) * 100:.1f}%, '
            f'ankle {miss * 1000:.1f} mm from its target')
    for side in 'RL':
        sole_report(body, pb[f'foot_{side}'], shoes[side], f'{side} foot after')

    legs = []
    for name in ('thigh_R', 'shin_R', 'thigh_L', 'shin_L'):
        b = pb[name]
        lift = Vector((0, 0, PELVIS_DROP))
        legs.append((name, tuple(round(v, 3) for v in b.head + lift), tuple(round(v, 3) for v in b.tail + lift)))
    bpy.ops.object.mode_set(mode='OBJECT')
    if review:
        views(body, os.path.join(out, 'review'), 'after')

    # Bake: the pose into the mesh, then the model alone, as wanderer.py exports it.
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.modifier_apply(modifier='Armature')
    body.parent = None
    body.vertex_groups.clear()
    if 'part' in body.data.attributes:
        body.data.attributes.remove(body.data.attributes['part'])
    bpy.data.objects.remove(rig)
    colours = body.data.color_attributes
    if colours.active_color is not None:
        colours.active_color.name = 'Col'   # the name wanderer.setup_look reads
    body.name = body.data.name = 'jinwoo'

    spec = importlib.util.spec_from_file_location('wanderer', os.path.join(HERE, 'wanderer.py'))
    wd = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(wd)
    image = next(n.image for n in body.data.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE' and n.image)
    wd.export(body, os.path.join(out, 'jinwoo.glb'))
    wd.setup_look(body, image)
    wd.poster(body, os.path.join(out, 'jinwoo-poster.png'))
    print('DROP', PELVIS_DROP)
    print('LEGS', legs)


if __name__ == '__main__':
    main()
