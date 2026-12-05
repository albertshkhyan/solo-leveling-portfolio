"""
Guardian pose for the red dragon. STANCE picks it:

    prowl   (default) a low four-legged predator's stance: body near level and lowered, hind legs
            bent, forelegs under the shoulders, all four feet on their marks from the source's
            stance, neck stretched forward with the head a little raised, tail out behind
    rear    reared up on the hind legs, tail on the ground, forelegs bent in front of the chest

In both the wings are raised and half folded and everything is mirrored left/right. Adds two
actions to the file:

    guard       the held pose (2 identical keys), for the website to capture as a pose
    guard_idle  an 80-frame breathing loop on top of it

Run inside Blender (Scripting workspace → Text Editor → Open → Run Script) with the dragon in the
scene, or headless on the output of wings.py:

    blender -b --factory-startup --python scripts/blender/guard_pose.py -- IN.glb OUT.glb [PREVIEW_DIR]

OUT.glb keeps every clip already in IN.glb and adds the two above. PREVIEW_DIR gets front / side /
three-quarter renders plus a ground-contact report, so the pose can be judged without opening Blender.

All angles are in SETTINGS. Bone names are matched by pattern, so the exporter's numeric suffixes
(head_049, upperWing.L_084 ...) don't matter.
"""
import math
import os
import re
import sys

import bpy
from mathutils import Matrix, Vector

# ---- SETTINGS ---------------------------------------------------------------------------------
STANCE = "prowl"                    # "prowl" (on all fours) or "rear" (on the hind legs)
STANCE_ACTIONS = ("stand", "test")  # first one found is the four-legged base pose
MIRROR_FROM = "L"                   # the side that is posed; the other is its mirror image

# Prowl (STANCE = "prowl"). Positive angles pitch "nose up". The feet and paws are root-level IK
# targets in this rig: they stay on their marks and the legs are solved to reach them.
PROWL_PITCH_DEG = -4.0   # whole body pitched at the hips: a little nose-down lowers the chest
PROWL_CROUCH = 0.16      # hips lowered, as a fraction of the hind leg length (bends the knees)
PROWL_CHEST_DROP = 0.10  # chest lowered further at the spine, as a fraction of the foreleg length
PROWL_NECK_REACH = 0.82  # head ahead of the chest, as a fraction of the neck's length...
PROWL_NECK_RISE = 0.42   # ...and above it (a forward, slightly raised neck, no swan curl)
PROWL_HEAD_UP_DEG = 8.0  # head raised from its stance angle (which looks down)
PROWL_TAIL_STRAIGHTEN = 0.5  # 0..1: how much of the stance's tail S-curve is taken out
PROWL_TAIL_TIP = 0.25    # then the tail swings so its tip is this high above the ground, as a
                         # fraction of the hips' height: streaming out behind, clear of the ground

# Rear (STANCE = "rear"). Positive angles pitch "nose up" (the way the chest rises when it rears).
REAR_DEG = 48.0          # whole body pitched up at the hips
CROUCH = 0.10            # hips lowered, as a fraction of the hind leg length (bends the knees)
TAIL_DEG = -44.0         # tail base, relative to the reared body: lays the tail back on the ground
TAIL_CURL_DEG = -1.0     # extra per tail bone (negative droops the tip toward the ground)

# Forelegs, relative to the reared body (they would otherwise stick straight out in front).
UPPER_ARM_DEG = -48.0    # upper arm swung back toward hanging
ELBOW_DEG = 0.0          # the short middle bone
FOREARM_DEG = 38.0       # forearm lifted forward
PAW_DEG = -62.0          # paw curled down at the wrist

# Neck and head.
NECK_DEG = -22.0         # neck arched forward, spread over the neck bones
HEAD_DOWN_DEG = -15.0    # head tilt relative to the stance (which already looks down): + lowers, - lifts

# Wings.
WING_ELEVATION_DEG = 86.0  # upper wing bone angle above horizontal (high: the body is low, the folded tips must clear the ground)
WING_OPEN = 0.36           # tip reach as a fraction of fully spread

# Idle loop.
IDLE_FRAMES = (1, 40, 80)
BREATH_SCALE = 1.02
IDLE_WING_RAISE_DEG = 4.0
IDLE_HEAD_RAISE_DEG = 2.5

S = Matrix.Diagonal((-1.0, 1.0, 1.0, 1.0))  # mirror across the armature's X (left/right) plane
X = Vector((1.0, 0.0, 0.0))                 # the lateral axis: every pitch is a rotation about it
UP = Vector((0.0, 0.0, 1.0))                # "up" in armature space; set from the armature in main()
WING_RX = re.compile(r"^(upperWing|lowerWing|wingHand|wing(Pointer|Middle|Ring|Pinky|Thumb))", re.I)


def log(msg):
    print(f"[guard_pose] {msg}")


def base_name(name):
    """'upperWing.L_084' → 'upperWing.L'."""
    return re.sub(r"_\d+$", "", name)


def bone(arm, pattern):
    rx = re.compile(pattern)
    return next((pb for pb in arm.pose.bones if rx.search(base_name(pb.name))), None)


def depth(pb):
    d = 0
    while pb.parent:
        pb, d = pb.parent, d + 1
    return d


def update():
    bpy.context.view_layer.update()


def rotate_about(pb, axis, angle, pivot=None):
    """Rotates a pose bone by `angle` around an armature-space axis through `pivot` (its head)."""
    p = pivot if pivot is not None else pb.head.copy()
    pb.matrix = Matrix.Translation(p) @ Matrix.Rotation(angle, 4, axis) @ Matrix.Translation(-p) @ pb.matrix
    update()


def snapshot(arm):
    return {pb.name: pb.matrix.copy() for pb in arm.pose.bones}


def restore(arm, mats):
    for pb in sorted(arm.pose.bones, key=depth):  # parents first
        pb.matrix = mats[pb.name]
        update()


def pairs(arm):
    """(source, target) pose bones for every left/right pair, source on the MIRROR_FROM side."""
    by_base = {base_name(pb.name): pb for pb in arm.pose.bones}
    src, dst = f".{MIRROR_FROM}", ".R" if MIRROR_FROM == "L" else ".L"
    return [(pb, by_base[b.replace(src, dst)]) for b, pb in by_base.items()
            if src in b and b.replace(src, dst) in by_base]


# ---- Base stance ---------------------------------------------------------------------------
def apply_stance(arm):
    ad = arm.animation_data or arm.animation_data_create()
    act = next((a for name in STANCE_ACTIONS for a in bpy.data.actions if a.name.endswith(name)), None)
    if not act:
        log("No stance clip found; posing from the current pose")
        return
    # Clips may key only some bones; start from rest so unkeyed bones don't keep an older pose.
    ad.action = None
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.matrix_basis = Matrix.Identity(4)
    update()
    ad.action = act
    bpy.context.scene.frame_set(int(act.frame_range[0]))
    update()
    mats = snapshot(arm)
    ad.action = None  # keep the evaluated pose as the editable base
    restore(arm, mats)
    log(f"Base stance from '{act.name}'")


def fix_wing_parenting(arm):
    """The source rig hangs the wing membrane (wingHand) off the root; put it under the forearm."""
    mats = snapshot(arm)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones
    changed = []
    for side in "LR":
        hand = next((b for b in eb if base_name(b.name) == f"wingHand.{side}"), None)
        lower = next((b for b in eb if base_name(b.name) == f"lowerWing.{side}"), None)
        if hand and lower and hand.parent != lower:
            hand.use_connect = False
            hand.parent = lower
            changed.append(hand.name)
    bpy.ops.object.mode_set(mode="POSE")
    restore(arm, mats)
    if changed:
        log(f"Re-parented {', '.join(changed)} under the forearms")


# ---- Body ----------------------------------------------------------------------------------
def frame_of(arm):
    """Forward (horizontal, toward the head) and the pitch sign that raises the chest."""
    pelvis, chest = bone(arm, r"^pelvis$"), bone(arm, r"^chest$")
    f = chest.head - pelvis.head
    forward = (f - UP * f.dot(UP) - X * f.dot(X)).normalized()
    z0 = chest.head.dot(UP)
    rotate_about(pelvis, X, math.radians(1))
    up = 1.0 if chest.head.dot(UP) > z0 else -1.0
    rotate_about(pelvis, X, math.radians(-1))
    return forward, up


def tip_of(arm, pb):
    """The joint at the far end of a bone: its '_end' helper if the rig has one, else its tail."""
    end = bone(arm, "^" + re.escape(base_name(pb.name)) + "_end$")
    return end.head.copy() if end else pb.tail.copy()


def reach(arm, chain, target, iterations=40):
    """Planar CCD: turns each bone of `chain` about the lateral axis so its tip meets `target`."""
    for _ in range(iterations):
        for pb in reversed(chain):
            tip = tip_of(arm, chain[-1])
            a, b = tip - pb.head, target - pb.head
            a, b = a - X * a.dot(X), b - X * b.dot(X)
            angle = math.atan2(X.dot(a.cross(b)), a.dot(b))  # signed, about the lateral axis
            rotate_about(pb, X, angle * 0.6)
        if (tip_of(arm, chain[-1]) - target).length < 1e-4:
            break
    return (tip_of(arm, chain[-1]) - target).length


def rear_up(arm, up):
    side = MIRROR_FROM
    pelvis = bone(arm, r"^pelvis$")
    hip, thigh = bone(arm, rf"^Hip\.{side}$"), bone(arm, rf"^thigh\.{side}$")
    shin, ankle = bone(arm, rf"^lowerLeg\.{side}$"), bone(arm, rf"^ankle\.{side}$")
    foot = bone(arm, rf"^foot\.{side}$")
    tail = sorted((pb for pb in arm.pose.bones if re.match(r"^tail\d+$", base_name(pb.name))),
                  key=lambda pb: int(base_name(pb.name)[4:]))
    leg = [b for b in (thigh, shin, ankle) if b]
    leg_length = sum(b.length for b in leg)
    target = foot.head.copy() if foot else tip_of(arm, ankle)

    rear = up * math.radians(REAR_DEG)
    rotate_about(pelvis, X, rear)
    pelvis.matrix = Matrix.Translation(-UP * CROUCH * leg_length) @ pelvis.matrix
    update()
    # The hind leg keeps its stance shape (undo the pitch at the hip), then its knee and ankle
    # bend just enough for the foot to stay where it was on the ground.
    rotate_about(hip or thigh, X, -rear)
    miss = reach(arm, leg, target)
    log(f"Reared {REAR_DEG:.0f}°, hips lowered {CROUCH * leg_length:.3f}; hind foot off its mark by {miss:.4f}")

    if tail:
        rotate_about(tail[0], X, up * math.radians(TAIL_DEG))
        for pb in tail[1:]:
            rotate_about(pb, X, up * math.radians(TAIL_CURL_DEG))


def prowl(arm, up, forward):
    """Low on all four feet: body lowered and near level, legs bent to keep every foot on its mark."""
    side = MIRROR_FROM
    pelvis, chest = bone(arm, r"^pelvis$"), bone(arm, r"^chest$")
    spine = sorted((pb for pb in arm.pose.bones if re.match(r"^spine\d+$", base_name(pb.name))),
                   key=lambda pb: -int(base_name(pb.name)[5:]))  # spine4 (at the hips) .. spine1
    hip, thigh = bone(arm, rf"^Hip\.{side}$"), bone(arm, rf"^thigh\.{side}$")
    shin, ankle = bone(arm, rf"^lowerLeg\.{side}$"), bone(arm, rf"^ankle\.{side}$")
    foot = bone(arm, rf"^foot\.{side}$")
    upper, elbow = bone(arm, rf"^upperArm\.{side}$"), bone(arm, rf"^elbow\.{side}$")
    fore, hand = bone(arm, rf"^forearm\.{side}$"), bone(arm, rf"^hand\.{side}$")
    hind = [b for b in (thigh, shin, ankle) if b]
    front = [b for b in (upper, elbow, fore) if b]
    hind_len = sum(b.length for b in hind)
    front_len = sum(b.length for b in front)
    # Where each leg meets its foot in the stance: the marks the solved legs must keep.
    hind_mark = tip_of(arm, ankle)
    front_mark = tip_of(arm, fore)
    hands = {pb.name: pb.matrix.copy() for pb in arm.pose.bones if re.match(r"^(hand|foot)\.", base_name(pb.name))}

    pitch = up * math.radians(PROWL_PITCH_DEG)
    rotate_about(pelvis, X, pitch)
    pelvis.matrix = Matrix.Translation(-UP * PROWL_CROUCH * hind_len) @ pelvis.matrix
    update()
    # The chest drops a little more than the hips: a slight bow along the spine, shoulders low.
    if spine and chest:
        drop = PROWL_CHEST_DROP * front_len
        run = (chest.head - spine[0].head).length
        bend = math.atan2(drop, max(run, 1e-6)) / len(spine)
        for pb in spine:
            z0 = chest.head.dot(UP)
            rotate_about(pb, X, bend)
            if chest.head.dot(UP) > z0:
                rotate_about(pb, X, -2 * bend)
    # Feet and paws are root-level: put them back exactly where they stood.
    for pb in arm.pose.bones:
        if pb.name in hands:
            pb.matrix = hands[pb.name]
    update()
    rotate_about(hip or thigh, X, -pitch)
    miss_hind = reach(arm, hind, hind_mark)
    miss_front = reach(arm, front, front_mark)
    log(f"Prowl: pitched {PROWL_PITCH_DEG:+.0f}°, hips down {PROWL_CROUCH * hind_len:.3f}, "
        f"chest down {PROWL_CHEST_DROP * front_len:.3f}; hind foot off its mark by {miss_hind:.4f}, "
        f"forefoot by {miss_front:.4f}")


def prowl_neck(arm, up, forward, head_level):
    """Neck stretched forward and a little up toward a point ahead of the chest; head raised a touch."""
    neck = sorted((pb for pb in arm.pose.bones if re.match(r"^neck\d+$", base_name(pb.name))),
                  key=lambda pb: base_name(pb.name))
    head, chest = bone(arm, r"^head$"), bone(arm, r"^chest$")
    if not (neck and head and chest):
        return
    length = sum(pb.length for pb in neck)
    start = neck[0].head.copy()
    target = start + forward * PROWL_NECK_REACH * length + UP * PROWL_NECK_RISE * length
    # Planar CCD: each neck bone turns about the lateral axis until the head meets the target.
    miss = reach(arm, neck, target, iterations=60)
    loc = head.matrix.to_translation()
    head.matrix = Matrix.Translation(loc) @ head_level.to_matrix().to_4x4()
    update()
    rotate_about(head, X, up * math.radians(PROWL_HEAD_UP_DEG))
    log(f"Neck forward {PROWL_NECK_REACH:.2f} and up {PROWL_NECK_RISE:.2f} of its length "
        f"(off by {miss:.3f}); head up {PROWL_HEAD_UP_DEG:.0f}°")


def prowl_tail(arm, up, ground):
    """Tail streaming out behind: part of its S-curve taken out, then swung so its tip is just
    above the ground (`ground`: the feet's height along UP)."""
    tail = sorted((pb for pb in arm.pose.bones if re.match(r"^tail\d+$", base_name(pb.name))),
                  key=lambda pb: int(base_name(pb.name)[4:]))
    if not tail:
        return
    # Each bone turned part-way back in line with its parent.
    for pb in tail[1:]:
        parent_dir = (pb.parent.tail - pb.parent.head).normalized()
        own = (pb.tail - pb.head).normalized()
        a, b = own - X * own.dot(X), parent_dir - X * parent_dir.dot(X)
        angle = math.atan2(X.dot(a.cross(b)), a.dot(b))
        rotate_about(pb, X, angle * PROWL_TAIL_STRAIGHTEN)
    base = tail[0].head.dot(UP) - ground
    goal = ground + PROWL_TAIL_TIP * base
    tip = lambda: tip_of(arm, tail[-1]).dot(UP)
    # Swing the whole tail at its base until the tip is at the goal height (bisection on the angle).
    lo, hi = math.radians(-60), math.radians(60)
    start = tail[0].matrix.copy()
    def at(angle):
        tail[0].matrix = start
        update()
        rotate_about(tail[0], X, angle)
        return tip()
    rising = at(math.radians(5)) > at(math.radians(-5))
    for _ in range(30):
        mid = (lo + hi) / 2
        if (at(mid) < goal) == rising:
            lo = mid
        else:
            hi = mid
    at((lo + hi) / 2)
    log(f"Tail: {PROWL_TAIL_STRAIGHTEN * 100:.0f}% of its curve out, swung {math.degrees((lo + hi) / 2):+.0f}°, "
        f"tip {(tip() - ground) / max(base, 1e-6):.2f} of the hips' height above the ground")


def pose_foreleg(arm, up, hand_offset):
    side = MIRROR_FROM
    upper, elbow = bone(arm, rf"^upperArm\.{side}$"), bone(arm, rf"^elbow\.{side}$")
    fore, hand = bone(arm, rf"^forearm\.{side}$"), bone(arm, rf"^hand\.{side}$")
    for pb, angle in ((upper, UPPER_ARM_DEG), (elbow, ELBOW_DEG), (fore, FOREARM_DEG)):
        if pb and angle:
            rotate_about(pb, X, up * math.radians(angle))
    if hand and fore:
        # The paw is a root-level bone (an IK target in the source rig): carry it with the forearm.
        hand.matrix = fore.matrix @ hand_offset
        update()
        rotate_about(hand, X, up * math.radians(PAW_DEG))


def pose_neck(arm, up, head_level):
    neck = sorted((pb for pb in arm.pose.bones if re.match(r"^neck\d+$", base_name(pb.name))),
                  key=lambda pb: base_name(pb.name))
    head = bone(arm, r"^head$")
    for pb in neck:
        rotate_about(pb, X, up * math.radians(NECK_DEG / max(1, len(neck))))
    if head:
        # Give the head its stance orientation back (the rearing tipped it skyward), then adjust.
        loc = head.matrix.to_translation()
        head.matrix = Matrix.Translation(loc) @ head_level.to_matrix().to_4x4()
        update()
        rotate_about(head, X, -up * math.radians(HEAD_DOWN_DEG))


# ---- Wings ---------------------------------------------------------------------------------
def wing_bones(arm, side):
    return [pb for pb in arm.pose.bones
            if WING_RX.search(base_name(pb.name)) and base_name(pb.name).endswith(f".{side}")]


def pose_wing(arm, forward):
    side = MIRROR_FROM
    upper, lower = bone(arm, rf"^upperWing\.{side}$"), bone(arm, rf"^lowerWing\.{side}$")
    hand = bone(arm, rf"^wingHand\.{side}$")
    if not (upper and lower):
        log("Wing bones not found; skipping the wing pose")
        return
    bones = wing_bones(arm, side)

    def elevation():
        d = (upper.tail - upper.head).normalized()
        return math.atan2(d.dot(UP), abs(d.x))

    # Raise: swing the upper wing about the body's long axis to the target elevation.
    for _ in range(4):
        delta = math.radians(WING_ELEVATION_DEG) - elevation()
        before = elevation()
        rotate_about(upper, forward, abs(delta))
        if (elevation() > before) != (delta > 0):
            rotate_about(upper, forward, -2 * abs(delta))

    # Fold at the elbow (half as much at the wrist) until the tip reach is WING_OPEN of full,
    # never letting the wing swing ahead of the shoulder.
    chains = {}
    for b in bones:
        m = re.match(r"^wing(Pointer|Middle|Ring|Pinky|Thumb)\d", base_name(b.name))
        if m:
            chains[m.group(1)] = chains.get(m.group(1), 0.0) + b.length
    full = abs(upper.head.x) + upper.length + lower.length + max(chains.values(), default=0.0)
    target = full * WING_OPEN
    base = snapshot(arm)
    shoulder = upper.head.dot(forward)

    def fold(angle):
        restore(arm, base)
        u = (upper.tail - upper.head).normalized()
        l = (lower.tail - lower.head).normalized()
        n = u.cross(l)
        n = n.normalized() if n.length > 1e-6 else forward
        rotate_about(lower, n, angle)
        if hand:
            rotate_about(hand, n, angle * 0.5)

    def error():
        span = max(abs(pb.tail.x) for pb in bones)
        ahead = max(pb.tail.dot(forward) for pb in bones) > shoulder + 0.05 * upper.length
        return abs(span - target) + (1e9 if ahead else 0.0)

    best = (float("inf"), 0.0)
    for step in range(-50, 51):
        fold(math.radians(step * 2))
        best = min(best, (error(), math.radians(step * 2)))
    fold(best[1])
    span = max(abs(pb.tail.x) for pb in bones)
    log(f"Wing .{side}: elevation {math.degrees(elevation()):.0f}°, elbow {math.degrees(best[1]):+.0f}°, "
        f"reach {span / full * 100:.0f}% of full")


def mirror_pose(arm):
    flipped = set()
    for src, dst in sorted(pairs(arm), key=lambda p: depth(p[0])):
        dst.matrix_basis = S @ src.matrix_basis @ S
        flipped.update((src.name, dst.name))
    for pb in arm.pose.bones:
        if pb.name in flipped:
            continue
        loc, rot, scl = pb.matrix_basis.decompose()
        mloc, mrot, mscl = (S @ pb.matrix_basis @ S).decompose()
        pb.matrix_basis = Matrix.LocRotScale((loc + mloc) / 2, rot.slerp(mrot, 0.5), (scl + mscl) / 2)
    update()
    log(f"Mirrored {len(flipped) // 2} bone pairs from .{MIRROR_FROM}")


# ---- Actions -------------------------------------------------------------------------------
def action_fcurves(action):
    if hasattr(action, "fcurves"):
        return list(action.fcurves)
    return [fc for layer in action.layers for strip in layer.strips
            for bag in strip.channelbags for fc in bag.fcurves]


def new_action(arm, name):
    old = bpy.data.actions.get(name)
    if old:
        bpy.data.actions.remove(old)
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    (arm.animation_data or arm.animation_data_create()).action = act
    return act


def key(bones, frame):
    for pb in bones:
        pb.rotation_mode = "QUATERNION"
        for path in ("location", "rotation_quaternion", "scale"):
            pb.keyframe_insert(path, frame=frame)


def write_actions(arm, forward, up):
    base = {pb.name: pb.matrix_basis.copy() for pb in arm.pose.bones}
    new_action(arm, "guard")
    key(arm.pose.bones, 0)
    key(arm.pose.bones, 1)

    first, mid, last = IDLE_FRAMES
    act = new_action(arm, "guard_idle")
    key(arm.pose.bones, first)
    key(arm.pose.bones, last)
    chest, head = bone(arm, r"^chest$"), bone(arm, r"^head$")
    upper = bone(arm, rf"^upperWing\.{MIRROR_FROM}$")
    moved = []
    if chest:
        chest.scale = chest.scale * BREATH_SCALE
        moved.append(chest)
    if upper:
        z0 = upper.tail.dot(UP)
        rotate_about(upper, forward, math.radians(IDLE_WING_RAISE_DEG))
        if upper.tail.dot(UP) < z0:
            rotate_about(upper, forward, -2 * math.radians(IDLE_WING_RAISE_DEG))
        twin = next(d for s, d in pairs(arm) if s == upper)
        twin.matrix_basis = S @ upper.matrix_basis @ S
        moved += [upper, twin]
    if head:
        rotate_about(head, X, up * math.radians(IDLE_HEAD_RAISE_DEG))
        moved.append(head)
    key(moved, mid)
    for pb in arm.pose.bones:
        pb.matrix_basis = base[pb.name]
    for fc in action_fcurves(act):
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
            kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"
        fc.update()
    update()
    log(f"Actions: 'guard' (held pose) and 'guard_idle' (frames {first}-{last}, peak at {mid})")


# ---- Checks and previews ------------------------------------------------------------------
def skinned(arm):
    return [o for o in bpy.data.objects if o.type == "MESH"
            and any(m.type == "ARMATURE" and m.object == arm for m in o.modifiers)]


def mesh_points(meshes, step=5):
    deps = bpy.context.evaluated_depsgraph_get()
    pts = []
    for ob in meshes:
        ev = ob.evaluated_get(deps)
        me = ev.to_mesh()
        pts += [ob.matrix_world @ me.vertices[i].co for i in range(0, len(me.vertices), step)]
        ev.to_mesh_clear()
    return pts


def report(arm, meshes, ground, stance_height):
    pts = mesh_points(meshes)
    low = min(pts, key=lambda p: p.z)
    lo = low.z
    hi = max(p.z for p in pts)
    names = {b: (arm.matrix_world @ b.head) for b in arm.pose.bones}
    near = min(names, key=lambda b: (names[b] - low).length)
    log(f"Lowest point is nearest the bone '{base_name(near.name)}'")
    wide = max(p.x for p in pts) - min(p.x for p in pts)
    head = bone(arm, r"^head$")
    head_z = (arm.matrix_world @ head.head).z
    log(f"Height {hi - ground:.2f} (stance was {stance_height:.2f}), width {wide:.2f}, "
        f"head at {head_z - ground:.2f}; lowest point {lo - ground:+.3f} from the ground")
    if lo < ground - 0.02 * (hi - ground):
        log("WARNING: something dips below the ground. Raise TAIL_DEG or lower CROUCH.")
    return lo, hi


def previews(arm, meshes, forward, folder):
    os.makedirs(folder, exist_ok=True)
    sc = bpy.context.scene
    cam = bpy.data.objects.new("GuardCam", bpy.data.cameras.new("GuardCam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = "ORTHO"
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "SINGLE"
    sc.display.shading.single_color = (0.75, 0.72, 0.7)
    sc.display.shading.show_cavity = True
    sc.render.resolution_x, sc.render.resolution_y = 720, 720
    pts = mesh_points(meshes)
    mn = Vector(tuple(min(p[i] for p in pts) for i in range(3)))
    mx = Vector(tuple(max(p[i] for p in pts) for i in range(3)))
    c, size = (mn + mx) / 2, (mx - mn).length
    cam.data.ortho_scale = max(mx - mn) * 1.15
    f = (arm.matrix_world.to_3x3() @ forward).normalized()
    side = Vector((0, 0, 1)).cross(f)
    views = {"front": f, "side": side, "three_quarter": (f + side * 0.8 + Vector((0, 0, 0.15))).normalized()}
    for name, d in views.items():
        cam.location = c + d * size * 3
        cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = os.path.join(folder, f"guard_{name}.png")
        bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)
    log(f"Previews in {folder}")


# ---- Main ----------------------------------------------------------------------------------
def main(preview_dir=None):
    arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if not arms:
        log("No Armature in the scene. Stopping: the pose needs the rig.")
        return None
    arm = max(arms, key=lambda a: len(a.data.bones))
    for o in list(bpy.data.objects):
        if o.type == "MESH" and o.name.startswith("Icosphere"):  # the glTF importer's bone shape
            bpy.data.objects.remove(o)
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")

    global UP
    UP = (arm.matrix_world.to_3x3().inverted() @ Vector((0.0, 0.0, 1.0))).normalized()

    apply_stance(arm)
    fix_wing_parenting(arm)
    meshes = skinned(arm)
    side = MIRROR_FROM
    foot = bone(arm, rf"^foot\.{side}$")
    ground = (arm.matrix_world @ foot.head).z if foot else min(p.z for p in mesh_points(meshes))
    stance = mesh_points(meshes)
    ground = min(ground, min(p.z for p in stance))
    stance_height = max(p.z for p in stance) - ground

    forward, up = frame_of(arm)
    head = bone(arm, r"^head$")
    head_level = head.matrix.to_quaternion() if head else None
    fore, hand = bone(arm, rf"^forearm\.{side}$"), bone(arm, rf"^hand\.{side}$")
    hand_offset = fore.matrix.inverted() @ hand.matrix if fore and hand else Matrix.Identity(4)

    # The ground along UP in armature space: the hind foot's mark.
    ground_up = tip_of(arm, bone(arm, rf"^ankle\.{side}$")).dot(UP)
    if STANCE == "prowl":
        prowl(arm, up, forward)
        prowl_neck(arm, up, forward, head_level)
        prowl_tail(arm, up, ground_up)
    else:
        rear_up(arm, up)
        pose_foreleg(arm, up, hand_offset)
        pose_neck(arm, up, head_level)
    pose_wing(arm, forward)
    mirror_pose(arm)
    report(arm, meshes, ground, stance_height)
    if preview_dir:
        previews(arm, meshes, forward, preview_dir)
    write_actions(arm, forward, up)
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def export(arm, path):
    arm.animation_data.action = None
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", export_animation_mode="ACTIONS",
        export_force_sampling=True, export_frame_range=False, export_reset_pose_bones=True,
        export_def_bones=False, export_yup=True, export_skins=True, export_morph=False,
        export_cameras=False, export_lights=False, use_selection=False,
    )
    log(f"Exported {path} ({os.path.getsize(path) / 1e6:.1f} MB) with clips: "
        + ", ".join(sorted(a.name for a in bpy.data.actions)))


if bpy.app.background and "--" in sys.argv:
    args = sys.argv[sys.argv.index("--") + 1:]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args[0], guess_original_bind_pose=False)
    for a in bpy.data.actions:
        a.use_fake_user = True
    rig = main(args[2] if len(args) > 2 else None)
    if rig and len(args) > 1 and args[1] != "-":  # "-" = pose and preview only
        export(rig, args[1])
else:
    rig = main()
    if rig and bpy.data.filepath:
        export(rig, os.path.join(os.path.dirname(bpy.data.filepath), "dragon_guard.glb"))
