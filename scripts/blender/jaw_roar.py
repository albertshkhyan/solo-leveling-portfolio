"""
Jaw open/close "roar" loop for the red dragon.

Run inside Blender (Scripting workspace → Text Editor → Open this file → Run Script), with the
dragon already in the scene. Or headless, on a model file:
    blender -b --python scripts/blender/jaw_roar.py -- path/to/scene.gltf [out.blend]

What it does
  1. Reports the armature, a jaw bone (jaw / Jaw / mouth / lower_jaw ...) and any mouth shape keys.
  2. Uses the existing jaw bone. If there is none, builds a root + jaw armature: the hinge is the
     3D cursor (put it at the back of the mouth first) and the jaw tip is an Empty named
     "JawTip" (put it at the tip of the lower jaw). Lower-jaw, lower-teeth and tongue vertices are
     found by which side of the mouth line they sit on, with a soft band at the mouth corners.
  3. Keys the jaw on its local X axis: frame 1 closed, 20 open (~38°), 40 closed. Bezier with
     clamped auto handles (ease in/out) and a Cycles modifier, so it loops.
  4. Lifts the head ~6° in sync, for a roar.
  5. Sets the timeline to 1–40, checks that the teeth and tongue follow the jaw and how much
     the mesh stretches, then starts playback (in the UI).
"""
import math
import re
import sys

import bpy
from mathutils import Quaternion, Vector
from mathutils.kdtree import KDTree

# ---- Settings --------------------------------------------------------------------------------
JAW_OPEN_DEG = 38.0
HEAD_LIFT_DEG = 6.0
FRAME_CLOSED, FRAME_OPEN, FRAME_END = 1, 20, 40
ACTION_NAME = "JawRoar"
# Closing past the point where the teeth first touch, so they interlock like a shut mouth.
CLOSE_OVERLAP_DEG = 10.0
# Fallback rig only: width (in metres) of the soft weight band along the mouth line.
CORNER_BLEND = 0.04

JAW_RE = re.compile(r"(lower[_ .]?jaw|jaw|mouth)", re.I)
HEAD_RE = re.compile(r"^head(?![a-z])|[_.]head(?![a-z])", re.I)
MOUTH_KEY_RE = re.compile(r"(jaw|mouth|open|roar)", re.I)


def log(msg):
    print(f"[jaw_roar] {msg}")


# ---- 1. Inspect the scene ------------------------------------------------------------------
def skinned_meshes(arm):
    return [o for o in bpy.data.objects if o.type == "MESH"
            and any(m.type == "ARMATURE" and m.object == arm for m in o.modifiers)]


def find_bone(arm, pattern, exclude=()):
    hits = [b for b in arm.data.bones if pattern.search(b.name) and not any(x in b.name.lower() for x in exclude)]
    # Prefer the shortest / plainest name: "jaw_050" over "jawEnd_051", "head" over "headTip".
    hits.sort(key=lambda b: (bool(re.search(r"(end|tip|top|nub)", b.name, re.I)), len(b.name)))
    return hits[0] if hits else None


def inspect():
    arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    log(f"Armatures: {[a.name for a in arms] or 'none'}")
    arm = max(arms, key=lambda a: len(a.data.bones)) if arms else None
    jaw = head = None
    if arm:
        jaw = find_bone(arm, JAW_RE, exclude=("upper",))
        head = find_bone(arm, HEAD_RE)
        log(f"Using armature '{arm.name}' ({len(arm.data.bones)} bones)")
        log(f"Jaw bone:  {jaw.name if jaw else 'NOT FOUND'}")
        log(f"Head bone: {head.name if head else 'NOT FOUND'}")
    for m in meshes:
        keys = m.data.shape_keys.key_blocks if m.data.shape_keys else []
        mouth = [k.name for k in keys if MOUTH_KEY_RE.search(k.name)]
        if keys:
            log(f"Shape keys on '{m.name}': {len(keys)} (mouth-related: {mouth or 'none'})")
    if not any(m.data.shape_keys for m in meshes):
        log("Shape keys: none on any mesh")
    return arm, jaw, head


# ---- 2b. Fallback: build a jaw rig -----------------------------------------------------------
def build_jaw_rig():
    scene = bpy.context.scene
    tip_obj = bpy.data.objects.get("JawTip")
    if tip_obj is None:
        raise RuntimeError("No jaw bone found. Put the 3D cursor at the jaw hinge (back of the mouth), "
                           "add an Empty named 'JawTip' at the tip of the lower jaw, and run again.")
    hinge = scene.cursor.location.copy()
    tip = tip_obj.matrix_world.translation.copy()
    meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.visible_get()]

    bpy.ops.object.mode_set(mode="OBJECT") if bpy.context.object else None
    arm_data = bpy.data.armatures.new("DragonJawRig")
    arm = bpy.data.objects.new("DragonJawRig", arm_data)
    scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    root = arm_data.edit_bones.new("head")  # root/head bone at the hinge, pointing up
    root.head = hinge
    root.tail = hinge + Vector((0, 0, (tip - hinge).length * 0.6))
    jaw = arm_data.edit_bones.new("jaw")
    jaw.head = hinge
    jaw.tail = tip
    jaw.parent = root
    # Roll so local X is the hinge axis (sideways): perpendicular to the jaw and to world up.
    jaw.align_roll((tip - hinge).cross(Vector((0, 0, 1))).cross(tip - hinge))
    bpy.ops.object.mode_set(mode="OBJECT")

    # Mouth line: the plane through hinge and tip that contains the sideways axis.
    fwd = (tip - hinge).normalized()
    side = fwd.cross(Vector((0, 0, 1))).normalized()
    normal = side.cross(fwd).normalized()  # points up, away from the lower jaw
    if normal.z < 0:
        normal.negate()
    reach = (tip - hinge).length * 1.15

    for ob in meshes:
        ob.parent = arm
        ob.matrix_parent_inverse = arm.matrix_world.inverted()
        mod = next((m for m in ob.modifiers if m.type == "ARMATURE"), None) or ob.modifiers.new("Armature", "ARMATURE")
        mod.object = arm
        g_root = ob.vertex_groups.get("head") or ob.vertex_groups.new(name="head")
        g_jaw = ob.vertex_groups.get("jaw") or ob.vertex_groups.new(name="jaw")
        mw = ob.matrix_world
        jaw_n = 0
        for v in ob.data.vertices:
            p = mw @ v.co
            rel = p - hinge
            along = rel.dot(fwd)
            # Below the mouth line, in front of the hinge, within the jaw's length.
            below = -rel.dot(normal)
            w = 0.0
            if -CORNER_BLEND < along < reach and abs(rel.dot(side)) < reach * 0.6:
                w = min(1.0, max(0.0, (below + CORNER_BLEND) / (2 * CORNER_BLEND)))
                # Fade out behind the hinge so the corners of the mouth don't tear.
                w *= min(1.0, max(0.0, (along + CORNER_BLEND) / (2 * CORNER_BLEND)))
                w = w * w * (3 - 2 * w)
            if w > 0:
                g_jaw.add([v.index], w, "REPLACE")
                jaw_n += 1
            if w < 1:
                g_root.add([v.index], 1 - w, "REPLACE")
        log(f"'{ob.name}': {jaw_n} vertices weighted to the jaw")
    log("Built rig 'DragonJawRig'. Check the weights in Weight Paint mode (Smooth/Blur brush at the corners).")
    return arm, arm.data.bones["jaw"], arm.data.bones["head"]


# ---- 3/4. Animation --------------------------------------------------------------------------
def world_tail(arm, pbone):
    bpy.context.view_layer.update()
    return arm.matrix_world @ pbone.tail


_base = {}  # pose bone name -> its starting rotation (quaternion)


def local_rotation(pbone, axis, angle):
    """Sets the pose bone to its base rotation followed by `angle` around a local axis."""
    q = _base[pbone.name] @ Quaternion(axis, angle)
    if pbone.rotation_mode == "QUATERNION":
        pbone.rotation_quaternion = q
    else:
        pbone.rotation_euler = q.to_euler(pbone.rotation_mode)


def pick_direction(arm, pbone, angle, away_from=None, lateral=None):
    """Sign of a local-X rotation. Jaw: the one whose tip moves away from `away_from` (the snout),
    so the mouth opens whichever way the bone points. Head: the one that lifts the snout."""
    base = world_tail(arm, pbone)
    results = {}
    for sign in (1, -1):
        local_rotation(pbone, (1, 0, 0), sign * angle)
        results[sign] = world_tail(arm, pbone)
    local_rotation(pbone, (1, 0, 0), 0)
    if away_from is not None:
        sign = max(results, key=lambda s: (results[s] - away_from).length)
    else:
        sign = max(results, key=lambda s: results[s].z)
    d = results[sign] - base
    if lateral is not None and d.length > 0 and abs(d.dot(lateral)) > 0.5 * d.length:
        log(f"Warning: rotating '{pbone.name}' on local X swings it sideways; its bone roll doesn't "
            f"match the hinge. Fix the roll in Edit Mode (Ctrl+R) and run again.")
    return sign


def action_fcurves(action):
    """F-curves of an action: Blender 5 keeps them in layers → strips → channel bags."""
    if hasattr(action, "fcurves"):
        return list(action.fcurves)
    return [fc for layer in action.layers for strip in layer.strips
            for bag in strip.channelbags for fc in bag.fcurves]


def teeth_mesh(arm, jaw_name):
    """The mesh that holds both upper and lower teeth: part of it follows the jaw, part doesn't."""
    best = None
    for ob in skinned_meshes(arm):
        g = ob.vertex_groups.get(jaw_name)
        if g is None or not ob.data.vertices:
            continue
        w = [0.0] * len(ob.data.vertices)
        for v in ob.data.vertices:
            for e in v.groups:
                if e.group == g.index:
                    w[v.index] = e.weight
        lower = sum(1 for x in w if x > 0.9)
        frac = lower / len(w)
        if 0.15 < frac < 0.85 and (best is None or lower > best[2]):
            best = (ob, w, lower)
    return best


def closing_offset(arm, pbone, close_sign):
    """Rotation (radians, local X) that closes the mouth from the current pose: the jaw turns until
    the lower teeth meet the upper teeth, then CLOSE_OVERLAP_DEG more so they interlock.
    Returns 0 if the mouth is already closed or there is no separate teeth mesh to measure."""
    found = teeth_mesh(arm, pbone.name)
    if found is None:
        log("No teeth mesh to measure; treating the current pose as closed.")
        return 0.0
    ob, w, _ = found

    def gap(offset):
        local_rotation(pbone, (1, 0, 0), offset)
        bpy.context.view_layer.update()
        ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
        me = ev.to_mesh()
        pts = [ev.matrix_world @ v.co for v in me.vertices]
        ev.to_mesh_clear()
        upper = [p for p, x in zip(pts, w) if x < 0.1]
        kd = KDTree(len(upper))
        for i, p in enumerate(upper):
            kd.insert(p, i)
        kd.balance()
        return min(kd.find(p)[2] for p, x in zip(pts, w) if x > 0.9)

    size = max(ob.dimensions) or 1.0
    touch = 0.001 * size
    start = gap(0.0)
    contact = None
    if start > touch:
        for step in range(1, 121):
            if gap(close_sign * math.radians(step)) <= touch:
                contact = step
                break
    local_rotation(pbone, (1, 0, 0), 0.0)
    if contact is None:
        return 0.0
    return close_sign * math.radians(contact + CLOSE_OVERLAP_DEG)


def key_bone(pbone, frame):
    path = "rotation_quaternion" if pbone.rotation_mode == "QUATERNION" else "rotation_euler"
    pbone.keyframe_insert(path, frame=frame, group=pbone.name)


def animate(arm, jaw_bone, head_bone):
    scene = bpy.context.scene
    ad = arm.animation_data or arm.animation_data_create()
    if ad.action:
        ad.action.use_fake_user = True  # keep any imported clip
        log(f"Previous action '{ad.action.name}' kept (fake user) and replaced by '{ACTION_NAME}'")
    old = bpy.data.actions.get(ACTION_NAME)
    if old:
        bpy.data.actions.remove(old)
    ad.action = bpy.data.actions.new(ACTION_NAME)
    ad.action.use_fake_user = True

    scene.frame_set(FRAME_CLOSED)
    bones = [(arm.pose.bones[jaw_bone.name], math.radians(JAW_OPEN_DEG), True)]
    if head_bone is not None and head_bone.name != jaw_bone.name and HEAD_LIFT_DEG:
        bones.append((arm.pose.bones[head_bone.name], math.radians(HEAD_LIFT_DEG), False))

    # Snout tip and the head's left-right axis, for choosing directions.
    bpy.context.view_layer.update()
    snout = lateral = None
    if head_bone is not None and head_bone.name != jaw_bone.name:
        hb = arm.pose.bones[head_bone.name]
        snout = arm.matrix_world @ hb.tail
        lateral = (snout - arm.matrix_world @ hb.head).cross(Vector((0, 0, 1)))
        lateral = lateral.normalized() if lateral.length > 1e-9 else None

    for pbone, angle, is_jaw in bones:
        base = pbone.rotation_quaternion.copy() if pbone.rotation_mode == "QUATERNION" \
            else pbone.rotation_euler.to_quaternion()
        _base[pbone.name] = base
        if is_jaw:
            # Without a head bone, "open" means the jaw tip moves down.
            ref = snout if snout is not None else world_tail(arm, pbone) + Vector((0, 0, 10))
            sign = pick_direction(arm, pbone, angle, away_from=ref, lateral=lateral)
            # The current pose isn't necessarily closed (an imported clip may hold the mouth open):
            # close it first, and animate open/closed from there.
            shut = closing_offset(arm, pbone, -sign)
            if shut:
                _base[pbone.name] = base @ Quaternion((1, 0, 0), shut)
                log(f"Mouth was open in the current pose: closed it by {math.degrees(shut):+.0f}° first")
        else:
            sign = pick_direction(arm, pbone, angle)
        for frame, a in ((FRAME_CLOSED, 0.0), (FRAME_OPEN, sign * angle), (FRAME_END, 0.0)):
            local_rotation(pbone, (1, 0, 0), a)
            key_bone(pbone, frame)
        local_rotation(pbone, (1, 0, 0), 0)
        log(f"Keyed '{pbone.name}': {math.degrees(sign * angle):+.0f}° on local X at frame {FRAME_OPEN}")

    for fc in action_fcurves(ad.action):
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
            kp.easing = "EASE_IN_OUT"
            kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"  # flat at the extremes: ease in/out
        if not any(m.type == "CYCLES" for m in fc.modifiers):
            fc.modifiers.new("CYCLES")
        fc.update()

    scene.frame_start = FRAME_CLOSED
    scene.frame_end = FRAME_END
    scene.frame_set(FRAME_CLOSED)


# ---- 5. Check --------------------------------------------------------------------------------
def evaluated_positions(ob, depsgraph):
    ev = ob.evaluated_get(depsgraph)
    me = ev.to_mesh()
    pts = [ev.matrix_world @ v.co for v in me.vertices]
    edges = [tuple(e.vertices) for e in me.edges]
    ev.to_mesh_clear()
    return pts, edges


def check(arm):
    scene = bpy.context.scene
    meshes = skinned_meshes(arm)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    scene.frame_set(FRAME_CLOSED)
    closed = {ob.name: evaluated_positions(ob, depsgraph) for ob in meshes}
    scene.frame_set(FRAME_OPEN)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for ob in meshes:
        pts1, edges = closed[ob.name]
        pts2, _ = evaluated_positions(ob, depsgraph)
        moved = sum(1 for a, b in zip(pts1, pts2) if (a - b).length > 1e-4)
        ratios = []
        for i, j in edges:
            l1 = (pts1[i] - pts1[j]).length
            if l1 > 1e-6:
                ratios.append((pts2[i] - pts2[j]).length / l1 - 1)
        ratios.sort()
        # The few edges along the lip seam have to lengthen as the mouth opens; judge the rest.
        p999 = ratios[int(len(ratios) * 0.999)] if ratios else 0.0
        torn = sum(1 for r in ratios if r > 1.0)
        flag = "" if p999 < 0.35 else "  <- check the weights at the corners of the mouth"
        log(f"'{ob.name}': {moved}/{len(pts1)} vertices move with the roar; 99.9% of edges stretch "
            f"under {p999 * 100:.0f}%, {torn} edges more than double (the lip seam){flag}")
    scene.frame_set(FRAME_CLOSED)


def main():
    arm, jaw, head = inspect()
    if jaw is None:
        arm, jaw, head = build_jaw_rig()
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    animate(arm, jaw, head)
    check(arm)
    # Leave the armature in Pose Mode and play, when running in the UI.
    if not bpy.app.background:
        bpy.context.view_layer.objects.active = arm
        arm.select_set(True)
        bpy.ops.object.mode_set(mode="POSE")
        try:
            bpy.ops.screen.animation_play()
        except RuntimeError:
            log("Press Space in the viewport to play.")
    log("Done.")


# Headless: blender -b --python jaw_roar.py -- model.gltf [out.blend]
if bpy.app.background and "--" in sys.argv:
    args = sys.argv[sys.argv.index("--") + 1:]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args[0], guess_original_bind_pose=False)
    main()
    if len(args) > 1:
        bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    main()
