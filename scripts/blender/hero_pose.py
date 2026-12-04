"""
Hero pose for the red dragon: symmetric, half-folded raised wings, head lowered over someone in
front of it, an 80-frame idle loop, web optimisation and a Draco .glb export.

Run inside Blender (Scripting workspace → Text Editor → Open → Run Script) with the dragon in the
scene and the .blend saved (the .glb is written next to it). Or headless, on a model file:
    blender -b --python scripts/blender/hero_pose.py -- path/to/scene.gltf path/to/dragon_hero.blend

Everything you'd want to tweak by hand is in SETTINGS below. Bone names are matched by pattern,
so the numeric suffixes the Sketchfab export adds (head_049, upperWing.L_084 ...) don't matter.
"""
import math
import os
import re
import sys

import bpy
from mathutils import Matrix, Quaternion, Vector

# ---- SETTINGS ---------------------------------------------------------------------------------
STANCE_ACTION = "test"        # imported clip used as the standing base pose (legs, body)
MIRROR_FROM = "L"             # which wing is posed and then pasted flipped onto the other side
WING_ELEVATION_DEG = 40.0     # upper wing bone angle above horizontal ("raised")
WING_OPEN = 0.60              # wing tip reach as a fraction of the fully spread reach
NECK_DOWN_DEG = 8.0           # spread over the neck bones: head comes forward and down
HEAD_DOWN_DEG = 6.0           # extra tilt on the head bone itself
IDLE_FRAMES = (1, 40, 80)     # base, breathe-in, base
BREATH_SCALE = 1.02           # chest scale at the breath peak
IDLE_WING_RAISE_DEG = 4.0     # wings lift at the breath peak (mirrored)
IDLE_HEAD_RAISE_DEG = 2.5
DECIMATE_ABOVE_TRIS = 100_000
DECIMATE_RATIO = 0.4
MAX_TEXTURE = 2048
FALLBACK_TEXTURE = 1024       # used if the .glb is still larger than LARGE_FILE_MB
LARGE_FILE_MB = 10.0
EXPORT_NAME = "dragon_hero.glb"
ACTION_NAME = "HeroIdle"

S = Matrix.Diagonal((-1.0, 1.0, 1.0, 1.0))  # mirror across the armature's X (left/right) plane


def log(msg):
    print(f"[hero_pose] {msg}")


def base_name(name):
    """'upperWing.L_084' → 'upperWing.L'."""
    return re.sub(r"_\d+$", "", name)


# ---- 1. Inspect --------------------------------------------------------------------------------
GROUPS = {
    "wings": re.compile(r"^(upperWing|lowerWing|wingHand|wing(Pointer|Middle|Ring|Pinky|Thumb))", re.I),
    "neck": re.compile(r"^neck\d", re.I),
    "head": re.compile(r"^head$", re.I),
    "chest": re.compile(r"^(chest|spine\d|sternum)", re.I),
    "jaw": re.compile(r"^jaw$", re.I),
}


def inspect():
    log("Objects: " + ", ".join(f"{o.name} ({o.type})" for o in bpy.data.objects))
    arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if not arms:
        log("No Armature in the scene. Stopping: the pose and idle loop need a rig.")
        return None
    arm = max(arms, key=lambda a: len(a.data.bones))
    log(f"Armature '{arm.name}': {len(arm.data.bones)} bones")
    log("Bones: " + ", ".join(b.name for b in arm.data.bones))
    for group, rx in GROUPS.items():
        names = [b.name for b in arm.data.bones if rx.search(base_name(b.name)) and not base_name(b.name).endswith("_end")]
        shown = names if len(names) <= 12 else names[:12] + [f"... {len(names) - 12} more"]
        log(f"{group:6s}: {', '.join(shown) or 'none'}")
    return arm


def bone(arm, pattern):
    rx = re.compile(pattern)
    return next((pb for pb in arm.pose.bones if rx.search(base_name(pb.name))), None)


def pairs(arm):
    """(source, target) pose bones for every left/right pair, source on the MIRROR_FROM side."""
    by_base = {base_name(pb.name): pb for pb in arm.pose.bones}
    src, dst = f".{MIRROR_FROM}", ".R" if MIRROR_FROM == "L" else ".L"
    out = []
    for b, pb in by_base.items():
        if src in b and b.replace(src, dst) in by_base:
            out.append((pb, by_base[b.replace(src, dst)]))
    return out


def depth(pb):
    d = 0
    while pb.parent:
        pb, d = pb.parent, d + 1
    return d


def update():
    bpy.context.view_layer.update()


def rotate_about(arm, pb, axis, angle, pivot=None):
    """Rotates a pose bone by `angle` around an armature-space axis through `pivot` (its head)."""
    p = pivot if pivot is not None else pb.head.copy()
    R = Matrix.Translation(p) @ Matrix.Rotation(angle, 4, axis) @ Matrix.Translation(-p)
    pb.matrix = R @ pb.matrix
    update()


def snapshot_matrices(arm):
    return {pb.name: pb.matrix.copy() for pb in arm.pose.bones}


def restore_matrices(arm, mats):
    for pb in sorted(arm.pose.bones, key=depth):  # parents first
        pb.matrix = mats[pb.name]
        update()


# ---- 2. Symmetric pose ---------------------------------------------------------------------
def fix_wing_parenting(arm):
    """The source rig parents the wing membrane (wingHand) to the root via constraints glTF drops;
    re-parent it under the forearm so folding the wing carries the membrane (keeps the pose)."""
    mats = snapshot_matrices(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones
    changed = []
    for side in ("L", "R"):
        hand = next((b for b in eb if base_name(b.name) == f"wingHand.{side}"), None)
        lower = next((b for b in eb if base_name(b.name) == f"lowerWing.{side}"), None)
        if hand and lower and hand.parent != lower:
            hand.use_connect = False
            hand.parent = lower
            changed.append(hand.name)
    bpy.ops.object.mode_set(mode="POSE")
    restore_matrices(arm, mats)
    if changed:
        log(f"Re-parented {', '.join(changed)} under the forearms")


def apply_stance(arm):
    ad = arm.animation_data
    act = next((a for a in bpy.data.actions if a.name.endswith(STANCE_ACTION)), None)
    if ad and act:
        # Clips key only some bones; the rest would keep the previous clip's pose (stilt legs,
        # sheet-like membranes). Start from the rest pose so unkeyed bones sit at rest.
        ad.action = None
        for pb in arm.pose.bones:
            pb.matrix_basis = Matrix.Identity(4)
        update()
        ad.action = act
        bpy.context.scene.frame_set(int(act.frame_range[0]))
        update()
        mats = snapshot_matrices(arm)
        ad.action = None  # keep the evaluated pose as the editable base
        restore_matrices(arm, mats)
        log(f"Base stance from '{act.name}'")
    else:
        log("No stance clip found; posing from the current pose")


def tip_bones(arm, side):
    return [pb for pb in arm.pose.bones
            if GROUPS["wings"].search(base_name(pb.name)) and base_name(pb.name).endswith(f".{side}")]


def wing_reach(arm, side):
    """Lateral reach of the wing (armature X distance of the farthest wing bone tail)."""
    return max(abs(pb.tail.x) for pb in tip_bones(arm, side))


def pose_wing(arm, side):
    upper = bone(arm, rf"^upperWing\.{side}$")
    lower = bone(arm, rf"^lowerWing\.{side}$")
    hand = bone(arm, rf"^wingHand\.{side}$")
    if not (upper and lower):
        log("Wing bones not found; skipping the wing pose")
        return
    out = 1.0 if upper.tail.x >= upper.head.x else -1.0
    forward = Vector((0, 1, 0))

    # Raise: swing the upper wing about the body's long axis to the target elevation.
    def elevation():
        d = (upper.tail - upper.head).normalized()
        return math.degrees(math.atan2(d.z, abs(d.x)))
    for _ in range(3):
        delta = math.radians(WING_ELEVATION_DEG - elevation())
        rotate_about(arm, upper, forward, -out * delta)

    # Fold: close the elbow (and half as much at the wrist) until the tip reach is WING_OPEN of full.
    # Fully spread reach: shoulder offset + arm bones + the longest finger chain, laid out straight.
    chains = {}
    for b in tip_bones(arm, side):
        m = re.match(r"^wing(Pointer|Middle|Ring|Pinky|Thumb)\d", base_name(b.name))
        if m:
            chains[m.group(1)] = chains.get(m.group(1), 0.0) + b.length
    full = abs(upper.head.x) + sum(b.length for b in (upper, lower) if b) + max(chains.values(), default=0.0)
    target = full * WING_OPEN
    base = snapshot_matrices(arm)
    shoulder_y = upper.head.y

    def behind():
        # Folded wings tuck back along the body: no wing bone may reach ahead of the shoulder.
        return max(pb.tail.y for pb in tip_bones(arm, side)) <= shoulder_y + 0.05 * upper.length

    best = (abs(wing_reach(arm, side) - target) + (0 if behind() else 1e9), 0.0)
    for step in range(-50, 51):
        angle = math.radians(step * 2)
        restore_matrices(arm, base)
        u = (upper.tail - upper.head).normalized()
        l = (lower.tail - lower.head).normalized()
        n = u.cross(l)
        n = n.normalized() if n.length > 1e-6 else forward
        rotate_about(arm, lower, n, angle)
        if hand:
            rotate_about(arm, hand, n, angle * 0.5)
        err = abs(wing_reach(arm, side) - target) + (0 if behind() else 1e9)
        if err < best[0]:
            best = (err, angle)
    restore_matrices(arm, base)
    u = (upper.tail - upper.head).normalized()
    l = (lower.tail - lower.head).normalized()
    n = u.cross(l)
    n = n.normalized() if n.length > 1e-6 else forward
    rotate_about(arm, lower, n, best[1])
    if hand:
        rotate_about(arm, hand, n, best[1] * 0.5)
    log(f"Wing .{side}: elevation {elevation():.0f}°, elbow {math.degrees(best[1]):+.0f}°, "
        f"reach {wing_reach(arm, side) / full * 100:.0f}% of full")


def lower_head(arm):
    neck = sorted((pb for pb in arm.pose.bones if GROUPS["neck"].search(base_name(pb.name))),
                  key=lambda pb: base_name(pb.name))
    head = bone(arm, r"^head$")
    if not head:
        return
    lateral = Vector((1, 0, 0))

    def down_sign(pb):
        z0 = head.tail.z
        rotate_about(arm, pb, lateral, math.radians(1))
        dz = head.tail.z - z0
        rotate_about(arm, pb, lateral, math.radians(-1))
        return 1.0 if dz < 0 else -1.0

    for pb in neck:
        rotate_about(arm, pb, lateral, down_sign(pb) * math.radians(NECK_DOWN_DEG / max(1, len(neck))))
    rotate_about(arm, head, lateral, down_sign(head) * math.radians(HEAD_DOWN_DEG))
    log(f"Neck lowered {NECK_DOWN_DEG:.0f}° over {len(neck)} bones, head {HEAD_DOWN_DEG:.0f}°")


def mirror_pose(arm):
    """Pastes the MIRROR_FROM side flipped onto the other side, and makes the centre line symmetric."""
    flipped = set()
    for src, dst in sorted(pairs(arm), key=lambda p: depth(p[0])):
        dst.matrix_basis = S @ src.matrix_basis @ S
        flipped.add(dst.name)
        flipped.add(src.name)
    for pb in arm.pose.bones:
        if pb.name in flipped:
            continue
        m = S @ pb.matrix_basis @ S
        loc, rot, scl = pb.matrix_basis.decompose()
        mloc, mrot, mscl = m.decompose()
        pb.matrix_basis = Matrix.LocRotScale((loc + mloc) / 2, rot.slerp(mrot, 0.5), (scl + mscl) / 2)
    update()
    log(f"Mirrored {len(flipped) // 2} bone pairs from .{MIRROR_FROM}; centre bones symmetrised")


def face_front(arm):
    """Turns the armature so the head faces -Y (Blender's front view looks along +Y)."""
    head, pelvis = bone(arm, r"^head$"), bone(arm, r"^pelvis$")
    fwd = arm.matrix_world.to_3x3() @ (head.tail - pelvis.head)
    yaw = math.atan2(fwd.x, -fwd.y)  # angle from -Y
    arm.matrix_world = Matrix.Rotation(-yaw, 4, "Z") @ arm.matrix_world
    update()
    log(f"Rotated {math.degrees(-yaw):+.0f}° about Z to face -Y")


# ---- 3. Idle loop ------------------------------------------------------------------------------
def action_fcurves(action):
    if hasattr(action, "fcurves"):
        return list(action.fcurves)
    return [fc for layer in action.layers for strip in layer.strips
            for bag in strip.channelbags for fc in bag.fcurves]


def key_pose(arm, frame, bones=None):
    for pb in bones or arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        for path in ("location", "rotation_quaternion", "scale"):
            pb.keyframe_insert(path, frame=frame, group=pb.name)


def idle_loop(arm):
    ad = arm.animation_data or arm.animation_data_create()
    old = bpy.data.actions.get(ACTION_NAME)
    if old:
        bpy.data.actions.remove(old)
    ad.action = bpy.data.actions.new(ACTION_NAME)
    ad.action.use_fake_user = True
    first, mid, last = IDLE_FRAMES
    base = {pb.name: pb.matrix_basis.copy() for pb in arm.pose.bones}
    key_pose(arm, first)
    key_pose(arm, last)

    chest = bone(arm, r"^chest$")
    head = bone(arm, r"^head$")
    upper = bone(arm, rf"^upperWing\.{MIRROR_FROM}$")
    moved = []
    if chest:
        chest.scale = chest.scale * BREATH_SCALE
        moved.append(chest)
    if upper:
        out = 1.0 if upper.tail.x >= upper.head.x else -1.0
        rotate_about(arm, upper, Vector((0, 1, 0)), -out * math.radians(IDLE_WING_RAISE_DEG))
        twin = next(d for s, d in pairs(arm) if s == upper)
        twin.matrix_basis = S @ upper.matrix_basis @ S
        moved += [upper, twin]
    if head:
        z0 = head.tail.z
        rotate_about(arm, head, Vector((1, 0, 0)), math.radians(IDLE_HEAD_RAISE_DEG))
        if head.tail.z < z0:
            rotate_about(arm, head, Vector((1, 0, 0)), -2 * math.radians(IDLE_HEAD_RAISE_DEG))
        moved.append(head)
    key_pose(arm, mid, moved)
    for pb in arm.pose.bones:
        pb.matrix_basis = base[pb.name]

    for fc in action_fcurves(ad.action):
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
            kp.easing = "EASE_IN_OUT"
            kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"
        if not any(m.type == "CYCLES" for m in fc.modifiers):
            fc.modifiers.new("CYCLES")
        fc.update()
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = first, last
    scene.frame_set(first)
    log(f"Idle loop '{ACTION_NAME}': frames {first}-{last}, breath peak at {mid} "
        f"(chest ×{BREATH_SCALE}, wings +{IDLE_WING_RAISE_DEG}°, head +{IDLE_HEAD_RAISE_DEG}°)")


# ---- 4. Optimise -------------------------------------------------------------------------------
def skinned(arm):
    # Skinned to this rig: an Armature modifier *and* vertex groups named after its bones
    # (the Sketchfab file also carries a stray, unweighted 'Icosphere' helper).
    names = {b.name for b in arm.data.bones}
    return [o for o in bpy.data.objects if o.type == "MESH"
            and any(m.type == "ARMATURE" and m.object == arm for m in o.modifiers)
            and any(g.name in names for g in o.vertex_groups)]


def triangles(meshes):
    total = 0
    for ob in meshes:
        ob.data.calc_loop_triangles()
        total += len(ob.data.loop_triangles)
    return total


def decimate(meshes):
    before = triangles(meshes)
    if before <= DECIMATE_ABOVE_TRIS:
        log(f"Triangles: {before:,} (under {DECIMATE_ABOVE_TRIS:,}, no decimation)")
        return
    for ob in meshes:
        mod = ob.modifiers.new("Decimate", "DECIMATE")
        mod.decimate_type, mod.ratio = "COLLAPSE", DECIMATE_RATIO
        while ob.modifiers[0] != mod:  # before the Armature modifier, so it decimates the rest shape
            with bpy.context.temp_override(object=ob, active_object=ob):
                bpy.ops.object.modifier_move_up(modifier=mod.name)
        with bpy.context.temp_override(object=ob, active_object=ob):
            bpy.ops.object.modifier_apply(modifier=mod.name)
    log(f"Triangles: {before:,} → {triangles(meshes):,} (Decimate collapse {DECIMATE_RATIO})")


def resize_textures(limit):
    for img in bpy.data.images:
        w, h = img.size
        if max(w, h) > limit:
            k = limit / max(w, h)
            img.scale(max(1, round(w * k)), max(1, round(h * k)))
            log(f"Texture {img.name}: {w}×{h} → {img.size[0]}×{img.size[1]}")


def apply_transforms(arm, meshes):
    """Unparents the rig from the import's empties, puts the bottom centre between the feet at the
    origin and applies location/rotation/scale."""
    scene = bpy.context.scene
    scene.frame_set(IDLE_FRAMES[0])
    update()
    mw = arm.matrix_world.copy()
    arm.parent = None
    arm.matrix_world = mw
    update()

    feet = [bone(arm, r"^foot\.L$"), bone(arm, r"^foot\.R$")]
    mid = sum((arm.matrix_world @ f.head for f in feet if f), Vector()) / max(1, sum(1 for f in feet if f))
    dg = bpy.context.evaluated_depsgraph_get()
    bottom = min((ob.evaluated_get(dg).matrix_world @ v.co).z
                 for ob in meshes for v in ob.evaluated_get(dg).to_mesh().vertices)
    for ob in meshes:
        ob.evaluated_get(dg).to_mesh_clear()
    origin = Vector((mid.x, mid.y, bottom))
    arm.matrix_world = Matrix.Translation(-origin) @ arm.matrix_world
    update()

    scale = arm.matrix_world.to_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    for ob in [arm, *meshes]:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Blender scales the bones' rest lengths but not their animated/posed offsets: scale those too.
    k = (scale.x + scale.y + scale.z) / 3
    if abs(k - 1) > 1e-6:
        for pb in arm.pose.bones:
            pb.location = pb.location * k
        for fc in action_fcurves(arm.animation_data.action):
            if fc.data_path.endswith(".location"):
                for kp in fc.keyframe_points:
                    kp.co.y *= k
                    kp.handle_left.y *= k
                    kp.handle_right.y *= k
                fc.update()
    log(f"Applied transforms (scale ×{k:.4f}); origin at the bottom centre between the feet")


# ---- 5. Export ---------------------------------------------------------------------------------
def export(arm, meshes):
    folder = os.path.dirname(bpy.data.filepath) if bpy.data.filepath else os.path.expanduser("~")
    path = os.path.join(folder, EXPORT_NAME)
    bpy.ops.object.select_all(action="DESELECT")
    for ob in [arm, *meshes]:
        ob.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_animations=True,
        export_animation_mode="ACTIVE_ACTIONS",  # only the idle loop, not every imported clip
        export_skins=True,
        export_draco_mesh_compression_enable=True,
    )
    mb = os.path.getsize(path) / 1e6
    log(f"Exported {path} ({mb:.1f} MB)")
    return path, mb


def main():
    arm = inspect()
    if arm is None:
        return
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    arm.pose.use_mirror_x = True

    apply_stance(arm)
    fix_wing_parenting(arm)
    pose_wing(arm, MIRROR_FROM)
    lower_head(arm)
    mirror_pose(arm)
    face_front(arm)
    idle_loop(arm)

    bpy.ops.object.mode_set(mode="OBJECT")
    meshes = skinned(arm)
    decimate(meshes)
    resize_textures(MAX_TEXTURE)
    apply_transforms(arm, meshes)
    path, mb = export(arm, meshes)
    if mb > LARGE_FILE_MB:
        log(f"Still over {LARGE_FILE_MB:.0f} MB: textures down to {FALLBACK_TEXTURE}px and exporting again")
        resize_textures(FALLBACK_TEXTURE)
        export(arm, meshes)
    log("Done.")


if bpy.app.background and "--" in sys.argv:
    args = sys.argv[sys.argv.index("--") + 1:]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args[0], guess_original_bind_pose=False)
    if len(args) > 1:
        bpy.ops.wm.save_as_mainfile(filepath=args[1])  # so the .glb lands next to it
    main()
    if len(args) > 1:
        bpy.ops.wm.save_mainfile()
else:
    main()
