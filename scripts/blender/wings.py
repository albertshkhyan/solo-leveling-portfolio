"""
Red Dragon wing rig fix + physically-motivated flap cycle.

1. Re-parent wingHand.L/R (membrane fingers) under lowerWing.L/R — the source rig had them on
   the root, driven by Blender constraints that glTF drops.
2. Author 'flap' (1 s loop) and 'glide' clips on the wing chain, plus a one-frame 'base'
   flight pose for the whole body. Motion is authored in world space on top of the flight pose:
     downstroke (55% of cycle): wing fully extended, swept forward, leading edge pronated,
                                finger tips bend up under air load (camber);
     upstroke   (45%):          elbow + wrist flex, fingers fan closed so the membrane goes
                                slack and folds, wing sweeps back, leading edge supinated.
   Finger curl lags the arm (secondary motion) so the membrane follows through.
"""
import sys, math
sys.path.insert(0, sys.argv[-3]); from common import *
OUT_DIR, SRC, GLB = sys.argv[-3], sys.argv[-2], sys.argv[-1]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC, guess_original_bind_pose=False)
for o in list(bpy.data.objects):
    if o.name == 'Icosphere': bpy.data.objects.remove(o)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
MW = arm.matrix_world; MWi = MW.inverted()
deg = math.radians

# ---- 1. key poses, recorded in armature space (before re-parenting) ---------------------
apply_action(arm, 'angryFlightPose')
base_mats = {pb.name: pb.matrix.copy() for pb in arm.pose.bones}
apply_action(arm, 'test')  # standing: four-legged stance, wings partly open, head raised
stand_mats = {pb.name: pb.matrix.copy() for pb in arm.pose.bones}
arm.animation_data.action = None

# ---- 2. re-parent wing hands under the forearms ------------------------------------------
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
def ebone(prefix): return next(b for b in eb if b.name.startswith(prefix + '_'))
for s in 'LR':
    hand, fore = ebone(f'wingHand.{s}'), ebone(f'lowerWing.{s}')
    print(f'GAP {s}: forearm tail → wrist head', round((fore.tail - hand.head).length, 4), 'bone len', round(fore.length, 4))
    hand.use_connect = False
    hand.parent = fore
bpy.ops.object.mode_set(mode='POSE')

def depth(pb):
    d = 0
    while pb.parent: pb = pb.parent; d += 1
    return d
ordered = sorted(arm.pose.bones, key=depth)

def restore(mats):
    for pb in ordered:
        pb.rotation_mode = 'QUATERNION'
        pb.matrix = mats[pb.name]
        bpy.context.view_layer.update()
    return {pb.name: (pb.location.copy(), pb.rotation_quaternion.copy(), pb.scale.copy()) for pb in arm.pose.bones}

stand_basis = restore(stand_mats)
base_basis = restore(base_mats)

def apply_basis(basis):
    for pb in arm.pose.bones:
        l, r, s = basis[pb.name]
        pb.location, pb.rotation_quaternion, pb.scale = l, r, s
    bpy.context.view_layer.update()

# ---- helpers: rotate a pose bone about a WORLD axis through a world pivot ------------------
def world_head(pb): return MW @ pb.head
def world_tail(pb): return MW @ pb.tail
def rotate_world(pb, axis, angle, pivot=None):
    if abs(angle) < 1e-6: return
    pivot = world_head(pb) if pivot is None else pivot
    R = Matrix.Translation(pivot) @ Matrix.Rotation(angle, 4, Vector(axis).normalized()) @ Matrix.Translation(-pivot)
    pb.matrix = MWi @ (R @ (MW @ pb.matrix))
    bpy.context.view_layer.update()

def pb_(prefix): return bone(arm, prefix)
F = Vector((0, 1, 0)); UP = Vector((0, 0, 1))  # dragon faces +Y in Blender world
FINGERS = ['wingPointer', 'wingMiddle', 'wingRing', 'wingPinky']
FAN_CLOSE = {'wingPointer': 26, 'wingMiddle': 18, 'wingRing': 10, 'wingPinky': 4}

def finger_chain(name, s):
    chain, i = [], 1
    while True:
        try: chain.append(pb_(f'{name}{i}.{s}'))
        except KeyError: break
        i += 1
    return chain

def pose_wing(s, elev, sweep, pitch, fold, curl):
    upper, lower, hand = pb_(f'upperWing.{s}'), pb_(f'lowerWing.{s}'), pb_(f'wingHand.{s}')
    side = 1.0 if world_tail(upper).x > world_head(upper).x else -1.0
    # shoulder: elevation (about forward axis), sweep (about up), pitch (about the arm itself)
    rotate_world(upper, F, -side * deg(elev))
    rotate_world(upper, UP, side * deg(sweep))
    out = (world_tail(upper) - world_head(upper)).normalized()
    rotate_world(upper, out, -deg(pitch))
    # wing-plane normal (points up on both sides) for folding inside the plane
    out = (world_tail(upper) - world_head(upper)).normalized()
    n = out.cross(F).normalized()
    n_up = n if n.z >= 0 else -n
    fold_axis = n * 1.0  # rotating by -angle about n sweeps the part backwards on both sides
    rotate_world(lower, fold_axis, -deg(20 * fold))
    rotate_world(hand, fold_axis, -deg(30 * fold), pivot=world_head(hand))
    for f in FINGERS:
        chain = finger_chain(f, s)
        if not chain: continue
        rotate_world(chain[0], fold_axis, -deg(FAN_CLOSE[f] * fold))
        # camber: bend every joint out of the wing plane; cumulative toward the tip
        for seg in chain[1:]:
            d = (world_tail(seg) - world_head(seg)).normalized()
            a = d.cross(n_up)
            if a.length < 1e-4: continue
            rotate_world(seg, a, deg(curl))
    # thumb tucks a little when folding
    try: rotate_world(pb_(f'wingThumb1.{s}'), fold_axis, -deg(12 * fold))
    except KeyError: pass

def cycle(p):
    """Wing parameters at phase p in [0,1). Downstroke takes 55% of the cycle."""
    q = 0.5 * p / 0.55 if p < 0.55 else 0.5 + 0.5 * (p - 0.55) / 0.45
    w = 2 * math.pi * q
    elev = 10 + 36 * math.cos(w)              # +46° top … -26° bottom
    sweep = 9 * math.sin(w)                   # forward on the downstroke, back on the up
    pitch = 9 * math.sin(w)                   # pronate down, supinate up
    fold = max(0.0, -math.sin(w)) ** 1.6      # only during the upstroke, brief
    ql = 2 * math.pi * (q - 0.07)             # air load lags the arm
    curl = 3.2 * math.sin(ql) - 1.0 * fold    # tips up under downstroke load, droop when slack
    return elev, sweep, pitch, fold, curl

WING_PREFIXES = ('upperWing', 'lowerWing', 'wingHand', 'wingPointer', 'wingMiddle', 'wingRing', 'wingPinky', 'wingThumb')
wing_bones = [pb for pb in arm.pose.bones if pb.name.startswith(WING_PREFIXES)]

def new_action(name):
    act = bpy.data.actions.new(name); arm.animation_data_create(); arm.animation_data.action = act
    return act

def key(bones, frame):
    for pb in bones:
        pb.keyframe_insert('rotation_quaternion', frame=frame)
        pb.keyframe_insert('location', frame=frame)
        pb.keyframe_insert('scale', frame=frame)

for a in list(bpy.data.actions): bpy.data.actions.remove(a)
sc = bpy.context.scene; sc.render.fps = 24

# base: whole-body flight pose
new_action('base'); apply_basis(base_basis); key(arm.pose.bones, 0); key(arm.pose.bones, 1)

# flap: 24 frames + closing key equal to frame 0 for a seamless loop
act = new_action('flap')
FRAMES = 24
for f in range(FRAMES + 1):
    apply_basis(base_basis)
    params = cycle((f % FRAMES) / FRAMES)
    for s in 'LR': pose_wing(s, *params)
    key(wing_bones, f)

# glide: wings held out with slight dihedral and a little camber
new_action('glide'); apply_basis(base_basis)
for s in 'LR': pose_wing(s, 10, 2, 2, 0, 1.6)
key(wing_bones, 0); key(wing_bones, 1)

# stand: landed, wings partly open, head raised (whole body)
new_action('stand'); apply_basis(stand_basis); key(arm.pose.bones, 0); key(arm.pose.bones, 1)

# flare: landing brake — stand body/legs reaching for the ground, wings fully spread from the
# flight pose, raised and swept forward with the leading edge up (back-winging)
flare_basis = {n: (base_basis[n] if n.startswith(WING_PREFIXES) else stand_basis[n]) for n in stand_basis}
new_action('flare'); apply_basis(flare_basis)
for s in 'LR': pose_wing(s, 34, 24, -16, 0, 5)
key(arm.pose.bones, 0); key(arm.pose.bones, 1)

for a in bpy.data.actions: a.use_fake_user = True
arm.animation_data.action = None
print('ACTIONS', [a.name for a in bpy.data.actions])

# ---- review filmstrip -------------------------------------------------------------------
cam = setup_render((520, 330))
def show(action, frame):
    arm.animation_data.action = bpy.data.actions[action]
    sc.frame_set(frame); bpy.context.view_layer.update()
apply_basis(base_basis)
mn, mx = mesh_bounds(); c = (mn + mx) / 2; size = (mx - mn).length
views = {'front': Vector((0.35, 1, 0.25)), 'side': Vector((1, 0.15, 0.12))}
for act_name in ('stand', 'flare'):
    for vname, vdir in {'front': Vector((0.2, 1, 0.05)), 'side': Vector((1, 0.3, 0.15))}.items():
        show(act_name, 0)
        frame_camera(cam, c, vdir, size * 0.95)
        render(f'{OUT_DIR}/{act_name}_{vname}.png')
for vname, vdir in views.items():
    for i, fr in enumerate([0, 4, 8, 12, 15, 18, 21]):
        show('flap', fr)
        frame_camera(cam, c, vdir, size * 0.95)
        render(f'{OUT_DIR}/flap_{vname}_{i}.png')

# ---- export ------------------------------------------------------------------------------
arm.animation_data.action = None
apply_basis(base_basis)
bpy.ops.export_scene.gltf(
    filepath=GLB, export_format='GLB', export_animation_mode='ACTIONS',
    export_force_sampling=True, export_frame_range=False, export_reset_pose_bones=True,
    export_def_bones=False, export_yup=True, export_skins=True, export_morph=False,
    export_cameras=False, export_lights=False, use_selection=False,
)
print('EXPORTED', GLB)
