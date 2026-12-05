"""
SUMMON: a 4-second sequence (frames 1-120, 30 fps) that starts and ends in the CURRENT poses of
the character and the dragon, so it can play in the middle of an idle loop. The rigs, weights,
rest poses, meshes and materials are not changed: the sequence is two new actions on the rigs,
plus new objects for the effects (glows, lights, rings, sparks, lightning, smoke) and keys on the
camera, the world and the sky.

Run it on the scene from scripts/blender/summon_scene.py:

  blender -b --factory-startup OUT_DIR/summon_scene.blend --python scripts/blender/summon.py -- inspect
  blender -b --factory-startup OUT_DIR/summon_scene.blend --python scripts/blender/summon.py -- build
  blender -b --factory-startup OUT_DIR/summon.blend       --python scripts/blender/summon.py -- preview
  blender -b --factory-startup OUT_DIR/summon.blend       --python scripts/blender/summon.py -- render

  inspect   prints every bone of both rigs, and what the bone variables below resolve to.
  build     saves a backup of the open .blend first, stores both rigs' current poses, builds the
            sequence, checks that frame 120 matches the stored poses exactly (and frame 1), checks
            for rotation jumps over 90 degrees between frames (and fixes them in the keys), checks
            that no mesh of the rigs crosses into the left LEFT_FREE of the frame, then saves
            OUT_DIR/summon.blend.
  check     prints how far left across the frame each mesh of the rigs reaches (as `build` does).
            Igris, if the scene has him, rises at ARISE and is counted with the rigs; `build` and
            `render` print where he stands as IGRIS, for HERO.igris.place on the page, and where
            the dragon stands as DRAGON, for HERO.layout.place. The dragon is reported but may
            cross LEFT_FREE: it stands far back, and the video is drawn under the text.
  preview   renders frames 15, 24, 46, 60 and 120 with the storm sky visible, to OUT_DIR/preview/
            (or the frames given after `preview`; SUMMON_QUICK=1 renders at half size).
  render    renders the PNG sequence (RGBA, transparent) to OUT_DIR/summon/, then encodes
            OUT_DIR/summon.webm (VP9 with alpha) and OUT_DIR/summon.mov (HEVC with alpha, Safari).
"""
import bpy, math, os, shutil, subprocess, sys, time
import numpy as np
from mathutils import Vector, Matrix, Quaternion, Euler

# ============================================================================= settings
OUT_DIR = os.path.expanduser(os.environ.get('SUMMON_OUT_DIR', '~/solo-leveling-summon'))
FRAME_START, FRAME_END = 1, 120

# --- the rigs and their bones (fill these in from `inspect`)
CHARACTER_ARMATURE = 'CharacterRig'
CHAR_HIPS = 'pelvis'
CHAR_SPINE = 'spine'
CHAR_CHEST = 'chest'
CHAR_NECK = 'neck'
CHAR_HEAD = 'head'
CHAR_SHOULDER_R, CHAR_ARM_R, CHAR_FOREARM_R, CHAR_HAND_R = 'clavicle_R', 'upperarm_R', 'forearm_R', 'hand_R'
CHAR_SHOULDER_L, CHAR_ARM_L, CHAR_FOREARM_L, CHAR_HAND_L = 'clavicle_L', 'upperarm_L', 'forearm_L', 'hand_L'
CHAR_COAT = [['coat_L1', 'coat_L2', 'coat_L3'], ['coat_B1', 'coat_B2'], ['coat_R1', 'coat_R2']]   # chains, root first
CHAR_HAIR = ['hair']
# The palm (the fist around the sword's grip), in metres in the rest pose: where the glow sits.
CHAR_PALM = (-0.545, -0.25, 1.19)

DRAGON_ARMATURE = 'DragonRig'
DRAGON_CHEST = 'chest_043'
DRAGON_SPINE = ['spine4_039', 'spine3_040', 'spine2_041', 'spine1_042']
DRAGON_NECK = ['neck1_044', 'neck2_045', 'neck3_046', 'neck4_047', 'neck5_048']   # base to head
DRAGON_HEAD = 'head_049'
DRAGON_JAW = 'jaw_050'
DRAGON_WING_ROOTS = {'L': 'upperWing.L_084', 'R': 'upperWing.R_090'}   # each wing is this bone and all below it
DRAGON_TAIL = ['tail1_099'] + [f'tail{i}_{98 + i:04d}' for i in range(2, 15)]   # tail1_099, tail2_0100 .. tail14_0112
DRAGON_WIDE_WINGS = ('flap', 0)  # an existing clip and frame whose wings are open wide and raised (read, not changed)
# For each wing: how far toward that pose it opens (1 = all the way, ~13 m across), and how far
# (degrees) it rises as it opens. R is the wing on the left of the frame: it opens less and rises
# into a tall V, so it stays out of the left LEFT_FREE (`build` prints how far left the dragon reaches).
DRAGON_WING_OPEN = {'L': 0.6, 'R': 0.5}
DRAGON_WING_RAISE = {'L': 32.0, 'R': 75.0}
# The dragon is not drawn in the video: the page keeps its live dragon on screen through the summon,
# so there is one dragon, lit the page's way, and the video's could only ever look different. Its
# rig is still built and posed, for the DRAGON line (HERO.layout.place) and where the lightning
# strikes. True draws it again, with its roar's mouth glow, embers and smoke.
VIDEO_DRAGON = False

# --- the timeline (frames)
CHARGE = (1, 20)
SHOCK = 20                      # the thrust: ring, sparks, wind, flash, first shake
STRIKES = (45, 52)              # lightning
ROAR = (45, 90)                 # the dragon's head up, wings open, jaw open
ROAR_PEAK = 58
SETTLE = (90, 120)

# --- the effects (the values to tweak)
# The left share of the frame kept empty for the page's text (clearLeft in summonVideo.ts): no
# mesh crosses it, and the effects fade in over LEFT_FADE to its right.
LEFT_FREE = 0.46
LEFT_FADE = 0.05
BOLT1_FRAME_X = (0.62, 0.57)    # where the first bolt's top and foot fall across the frame (0..1 from the left)
RING_START_SCALE, RING_END_SCALE, RING_FRAMES = 0.1, 8.0, 12
RING_RADIUS = 0.12              # metres at scale 1 (so about 2 m across at the end)
RING2_DELAY = 3
RING_TILT = 28.0                # degrees off square to the camera (0 = a circle, more = a flatter ellipse)
RING_GLOW = 6.0                 # the first ring's brightness (the second is a third of it)
SPARKS = 420                    # the burst from the hand
SPARK_SPEED = (3.0, 7.0)        # m/s
SPARK_DRAG = 3.2                # 1/s
SPARK_GLOW = 11.0
SPARK_LIFE = (17, 23)           # frames: they fade over about 20
FEET_EMBERS = 160
MOUTH_EMBERS = 90
SMOKE_PUFFS = 22
WIND_STRENGTH = 1.0             # scales the coat and hair whip
SHAKE_1 = (0.02, 0.4)           # camera shake at the thrust: metres, degrees
SHAKE_2 = (0.03, 0.6)           # at the roar
SHAKE_2_FRAMES = (50, 60)
LIGHTNING_CORE = 60.0           # emission strength of the bolt's core
LIGHTNING_GLOW = 9.0
FLASH_GAIN = 0.55               # compositor flash: brightness added on strike frames (0.55 = +55 %)
PALM_POWER = (0.0, 4.0, 30.0)   # palm light: off, charged, flash (W)
CLOUD_FLASH = 3.0e4             # the strike's light in the clouds (W)
RIM_FLASH = 8.0e3               # the strike's red rim light on both characters (W)
# The dragon's glow at the roar (W), and the mouth's glow sphere at its peak. Kept low: the dragon
# stands in the middle, behind the page's heading, and a bright roar there competes with it.
MOUTH_LIGHT, CHEST_LIGHT = 50.0, 35.0
MOUTH_GLOW = 3.0
SKY_DIM = 0.6                   # world and cloud brightness during the summon (1 = unchanged)
BLOOM = (0.8, 0.6, 0.55)        # threshold, strength, size 0-1 (compositor glare, Bloom)

# --- Igris (scripts/blender/igris.py, placed by summon_scene.py), who rises out of a pool of shadow
# at ARISE, kneeling, and is still kneeling at the end (he stands on the page, when the System is
# called). Left out if the scene has no object of this name.
IGRIS = 'Igris'
IGRIS_POOL = (22, 34)           # the pool spreads at his feet
IGRIS_RISE = (30, 74)           # he rises out of it (the page shows ARISE at frame 31, 1 s in)
IGRIS_SETTLE = 12               # frames after the rise for the shadow on him to drain away
IGRIS_EYES_AT = 70              # his eyes light
IGRIS_POOL_CLOSE = (86, 110)    # the pool closes again
IGRIS_POOL_RADIUS = 0.9         # metres (clear of the character's feet)
IGRIS_POOL_GLOW = 4.0           # its rim
IGRIS_BAND = 0.45               # metres above the pool's surface that are swallowed in shadow as he rises
IGRIS_EDGE_GLOW = 6.0           # the line of light where he comes out of the pool
IGRIS_SMOKE = 48                # dark puffs from the pool
IGRIS_MOTES = 160               # blue sparks rising from the pool
IGRIS_RIM = 500.0               # W: the blue light behind him once he is up
IGRIS_EYE_GLOW = (14.0, 4.0)    # his eyes: the flash, then steady
IGRIS_EYES_LIT = False          # he kneels throughout the video: his eyes stay dark (HERO.igris.kneel.eyesLit)
# His eye slits, metres from between his feet: the EYES line of the model he rises in (x, y, z there
# are x, z, -y here): igris_kneel.py's, since he rises kneeling (HERO.igris.kneel.eyes on the page).
IGRIS_EYES = ((0.05, -0.164, 1.03), (-0.008, -0.16, 1.016))
SHADOW_BLUE = (0.044, 0.37, 1.0)    # the page's #3BA4FF (linear)
SHADOW_VIOLET = (0.2, 0.107, 1.0)   # the page's #7b5cff (linear)
EYE_BLUE = (0.09, 0.56, 1.0)        # the page's #55c6ff (linear), as the character's eyes

# The site's poster window round the character (HERO.character.frame in src/app/components/dragon/hero.ts):
# metres from the point between his feet. `render` prints where it falls in the frame, for summonVideo.ts.
POSTER_WINDOW = (-0.7242, 0.65, -0.1193, 2.2198)   # left, right, bottom, top

RED = (1.0, 0.12, 0.05)
ORANGE = (1.0, 0.38, 0.08)
SEED = 7


# ============================================================================= helpers
def log(*a):
    print('SUMMON', *a, flush=True)


def resolve(rig, name):
    """A bone by name, or by its base name (the dragon's names carry numeric suffixes)."""
    if name in rig.pose.bones:
        return rig.pose.bones[name]
    for pb in rig.pose.bones:
        if pb.name.split('_0')[0] == name or pb.name.rsplit('_', 1)[0] == name:
            return pb
    raise KeyError(f'{rig.name}: no bone {name!r} (run with `inspect`)')


def left_mask(nt):
    """A shader value: 0 in the left LEFT_FREE of the frame, rising to 1 over LEFT_FADE right of it."""
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    mr = nt.nodes.new('ShaderNodeMapRange')
    mr.interpolation_type = 'SMOOTHSTEP'
    mr.inputs['From Min'].default_value = LEFT_FREE
    mr.inputs['From Max'].default_value = LEFT_FREE + LEFT_FADE
    nt.links.new(tc.outputs['Window'], sep.inputs[0])
    nt.links.new(sep.outputs['X'], mr.inputs['Value'])
    return mr.outputs['Result']


def mat_effect(name, color, strength, additive=True, soft=False, per_instance=False):
    """An emissive effect material: additive (transparent + emission), faded out toward the left
    LEFT_FREE of the frame (screen space), with a `Strength` value node to key. soft = brighter
    where it faces the camera (for glow spheres); per_instance = times each particle's `life`."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.surface_render_method = 'BLENDED'
    m.use_transparency_overlap = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (*color, 1)
    val = nt.nodes.new('ShaderNodeValue')
    val.name = val.label = 'Strength'
    val.outputs[0].default_value = strength
    mul = nt.nodes.new('ShaderNodeMath')
    mul.operation = 'MULTIPLY'
    nt.links.new(val.outputs[0], mul.inputs[0])
    nt.links.new(left_mask(nt), mul.inputs[1])
    last = mul
    if soft:
        lw = nt.nodes.new('ShaderNodeLayerWeight')
        lw.inputs['Blend'].default_value = 0.45
        inv = nt.nodes.new('ShaderNodeMath')
        inv.operation = 'SUBTRACT'
        inv.inputs[0].default_value = 1.0
        nt.links.new(lw.outputs['Facing'], inv.inputs[1])
        pw = nt.nodes.new('ShaderNodeMath')
        pw.operation = 'POWER'
        pw.inputs[1].default_value = 2.5
        nt.links.new(inv.outputs[0], pw.inputs[0])
        m2 = nt.nodes.new('ShaderNodeMath')
        m2.operation = 'MULTIPLY'
        nt.links.new(last.outputs[0], m2.inputs[0])
        nt.links.new(pw.outputs[0], m2.inputs[1])
        last = m2
    if per_instance:
        at = nt.nodes.new('ShaderNodeAttribute')
        at.attribute_type = 'INSTANCER'
        at.attribute_name = 'life'
        m3 = nt.nodes.new('ShaderNodeMath')
        m3.operation = 'MULTIPLY'
        nt.links.new(last.outputs[0], m3.inputs[0])
        nt.links.new(at.outputs['Fac'], m3.inputs[1])
        last = m3
    nt.links.new(last.outputs[0], em.inputs['Strength'])
    if additive:
        tr = nt.nodes.new('ShaderNodeBsdfTransparent')
        add = nt.nodes.new('ShaderNodeAddShader')
        nt.links.new(tr.outputs[0], add.inputs[0])
        nt.links.new(em.outputs[0], add.inputs[1])
        nt.links.new(add.outputs[0], out.inputs['Surface'])
    else:
        nt.links.new(em.outputs[0], out.inputs['Surface'])
    return m


def key_socket(sock, frames_values, interpolation=None):
    """Keys a node socket's value: [(frame, value), ...]."""
    for f, v in frames_values:
        sock.default_value = v
        sock.keyframe_insert('default_value', frame=f)
    if interpolation:
        tree = sock.id_data
        path = sock.path_from_id('default_value')
        for fc in channelbag_of(tree).fcurves:
            if fc.data_path == path:
                for kp in fc.keyframe_points:
                    kp.interpolation = interpolation


def key_prop(owner, prop, frames_values, interpolation=None):
    """Keys a property of a data-block (a light's energy, say): [(frame, value), ...]."""
    for f, v in frames_values:
        setattr(owner, prop, v)
        owner.keyframe_insert(prop, frame=f)
    if interpolation:
        for fc in channelbag_of(owner).fcurves:
            if fc.data_path == prop:
                for kp in fc.keyframe_points:
                    kp.interpolation = interpolation


def strength_node(mat):
    return mat.node_tree.nodes['Strength'].outputs[0]


def collection(name):
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(c)
    return c


def link(obj, coll):
    coll.objects.link(obj)
    return obj


# ============================================================================= the rigs
class Rig:
    """A rig, its own frame (right / forward / up, in world space), and its stored current pose."""

    def __init__(self, obj, right, forward, up=(0, 0, 1)):
        self.obj = obj
        self.right, self.forward, self.up = Vector(right).normalized(), Vector(forward).normalized(), Vector(up).normalized()
        self.base = {}
        self.base_matrix = {}
        self.keys = {}          # bone -> {frame: [(axis, degrees), ...]}

    def store(self):
        for pb in self.obj.pose.bones:
            self.base[pb.name] = (pb.location.copy(), pb.rotation_quaternion.copy(), pb.scale.copy())
            self.base_matrix[pb.name] = pb.matrix.copy()

    def axis(self, a):
        return {'right': self.right, 'forward': self.forward, 'up': self.up}[a]

    def turn_at(self, bone, frame, axis):
        """The turn about `axis` keyed on `bone` at `frame`, read linearly between its keys."""
        ks = sorted((f, sum(d for a, d in t if a == axis)) for f, t in self.keys.get(bone, {}).items())
        if not ks:
            return 0.0
        return float(np.interp(frame, [f for f, _ in ks], [v for _, v in ks]))

    def at(self, bone, frame, *turns):
        """At `frame`, `bone` is turned from its current pose by turns, applied in order:
        (axis, degrees)  about an axis of the rig's own frame ('right', 'forward', 'up'), through
                         the bone's head, its parents taken at their current pose;
        ('aim', (r, f, u)) swung (the shortest way) to point along a direction given in the rig's
                         own frame (right, forward, up), its parents where the action has them at
                         `frame` (so key the parents at the same frames);
        ('twist', degrees) about its own length."""
        self.keys.setdefault(bone, {})[frame] = list(turns)

    def world_dir(self, rfu):
        r, f, u = rfu
        return (self.right * r + self.forward * f + self.up * u).normalized()

    def turned(self, bone, M, turns):
        """The local rotation that takes `bone`, at pose-space matrix M, through `turns`."""
        pb = self.obj.pose.bones[bone]
        A = self.obj.matrix_world.to_3x3().normalized().inverted()
        R3 = M.to_3x3()
        for a, v in turns:
            if a == 'aim':
                d0 = R3.col[1].normalized()
                d1 = (A @ self.world_dir(v)).normalized()
                R3 = d0.rotation_difference(d1).to_matrix() @ R3
            elif a == 'twist':
                R3 = Matrix.Rotation(math.radians(v), 3, R3.col[1].normalized()) @ R3
            else:
                R3 = Matrix.Rotation(math.radians(v), 3, (A @ self.axis(a)).normalized()) @ R3
        N = R3.to_4x4()
        N.translation = M.translation
        return self.obj.convert_space(pose_bone=pb, matrix=N, from_space='POSE', to_space='LOCAL').to_quaternion()

    def local(self, bone, turns):
        if not turns:
            return self.base[bone][1].copy()
        return self.turned(bone, self.base_matrix[bone], turns)

    def depth(self, bone):
        d, p = 0, self.obj.pose.bones[bone].parent
        while p:
            d, p = d + 1, p.parent
        return d

    def bake(self, action_name):
        """Writes the keys as a new action (Bezier, auto-clamped: ease in and out), quaternion signs
        kept continuous so no key interpolates the long way round. Turns first, with every bone at
        its current pose; then aims, parents first, each from where the action has its parents."""
        rig = self.obj
        sc = bpy.context.scene
        self.restore()
        bpy.context.view_layer.update()
        aimed = lambda t: any(a == 'aim' for a, _ in t)
        quats = {b: {f: self.local(b, t) for f, t in fr.items() if not aimed(t)} for b, fr in self.keys.items()}
        act = bpy.data.actions.new(action_name)
        rig.animation_data_create()
        rig.animation_data.action = act

        def put(b, f, q):
            pb = rig.pose.bones[b]
            pb.rotation_quaternion = q
            pb.keyframe_insert('rotation_quaternion', frame=f, group=b)
        for b, fq in quats.items():
            for f, q in fq.items():
                put(b, f, q)
        for b in sorted(self.keys, key=self.depth):
            pb = rig.pose.bones[b]
            for f, t in sorted(self.keys[b].items()):
                if aimed(t):
                    sc.frame_set(f)
                    pb.rotation_quaternion = self.base[b][1]
                    bpy.context.view_layer.update()
                    quats[b][f] = self.turned(b, pb.matrix.copy(), t)
                    put(b, f, quats[b][f])
        fix_quaternion_signs(rig)
        self.restore_non_keyed()
        log(f'{action_name}: {sum(len(s) for s in quats.values())} keys on {len(quats)} bones')
        return act

    def restore(self):
        for pb in self.obj.pose.bones:
            loc, rot, sca = self.base[pb.name]
            pb.location, pb.rotation_quaternion, pb.scale = loc, rot, sca

    def restore_non_keyed(self):
        for pb in self.obj.pose.bones:
            if pb.name not in self.keys:
                loc, rot, sca = self.base[pb.name]
                pb.location, pb.rotation_quaternion, pb.scale = loc, rot, sca

    def check_end(self, frame):
        """Prints every bone whose pose at `frame` differs from the stored current pose."""
        bpy.context.scene.frame_set(frame)
        bad = []
        for pb in self.obj.pose.bones:
            loc, rot, sca = self.base[pb.name]
            q = pb.rotation_quaternion
            dq = min(max(abs(a - b) for a, b in zip(rot, q)), max(abs(a + b) for a, b in zip(rot, q)))
            dl = max(abs(a - b) for a, b in zip(loc, pb.location))
            ds = max(abs(a - b) for a, b in zip(sca, pb.scale))
            if max(dq, dl, ds) > 1e-6:
                bad.append((pb.name, f'rotation {degrees_between(rot, q):.4f} deg', f'location {dl:.6f}', f'scale {ds:.6f}'))
        if bad:
            log(f'{self.obj.name}: frame {frame} DIFFERS from the current pose in {len(bad)} bones:', bad[:20])
        else:
            log(f'{self.obj.name}: frame {frame} matches the current pose exactly ({len(self.obj.pose.bones)} bones)')
        return not bad

    def check_flips(self, fix=True):
        """Rotation jumps over 90 degrees between consecutive frames (bone flips). Fixed by keeping
        the keys' quaternion signs continuous, the rig untouched."""
        sc = bpy.context.scene
        prev = {}
        jumps = []
        for f in range(FRAME_START, FRAME_END + 1):
            sc.frame_set(f)
            for b in self.keys:
                m = self.obj.pose.bones[b].matrix.to_quaternion()
                if b in prev:
                    ang = degrees_between(prev[b], m)
                    if ang > 90:
                        jumps.append((b, f, round(ang, 1)))
                prev[b] = m
        if jumps:
            log(f'{self.obj.name}: rotation jumps over 90 degrees:', jumps[:20])
            if fix:
                fix_quaternion_signs(self.obj)
                return self.check_flips(fix=False)
        else:
            log(f'{self.obj.name}: no rotation jumps over 90 degrees between frames')
        return not jumps


def degrees_between(q1, q2):
    """The angle of the rotation from q1 to q2, the short way round (q and -q are one rotation)."""
    d = q1.rotation_difference(q2)
    return math.degrees(2 * math.atan2(Vector((d.x, d.y, d.z)).length, abs(d.w)))


def channelbag_of(idblock):
    """The F-curves of a data-block's action (Blender 5: actions hold slots and channel bags)."""
    from bpy_extras import anim_utils
    ad = idblock.animation_data
    return anim_utils.action_get_channelbag_for_slot(ad.action, ad.action_slot)


def fix_quaternion_signs(obj):
    cb = channelbag_of(obj)
    groups = {}
    for fc in cb.fcurves:
        if fc.data_path.endswith('rotation_quaternion'):
            groups.setdefault(fc.data_path, {})[fc.array_index] = fc
    for path, fcs in groups.items():
        if len(fcs) != 4:
            continue
        n = len(fcs[0].keyframe_points)
        prev = None
        for i in range(n):
            q = Quaternion([fcs[k].keyframe_points[i].co[1] for k in range(4)])
            if prev is not None and prev.dot(q) < 0:
                for k in range(4):
                    kp = fcs[k].keyframe_points[i]
                    kp.co[1] = -kp.co[1]
                    kp.handle_left[1] = -kp.handle_left[1]
                    kp.handle_right[1] = -kp.handle_right[1]
                q = -q
            prev = q
        for fc in fcs.values():
            fc.update()


# ============================================================================= the character
def animate_character(ch):
    W = WIND_STRENGTH
    c0, c1 = CHARGE
    # breath in, weight back, the arm lifts forward to chest height, the fist (palm) toward the camera
    for b in (CHAR_HIPS, CHAR_SPINE, CHAR_CHEST, CHAR_NECK, CHAR_HEAD, CHAR_SHOULDER_R, CHAR_ARM_R,
              CHAR_FOREARM_R, CHAR_HAND_R):
        ch.at(b, FRAME_START)
        ch.at(b, FRAME_END)
    ch.at(CHAR_SPINE, 12, ('right', 2.5))
    ch.at(CHAR_CHEST, 14, ('right', 4.0))
    ch.at(CHAR_HEAD, 14, ('right', -2.0))
    # The arm (aimed: right, forward, up in his own frame; rest is upper arm (0.47, 0, -0.88), forearm
    # (0.65, 0.55, -0.5)). Shoulder, upper arm, forearm and hand are keyed on the same frames.
    arm = [
        # frame  shoulder turns                       upper arm            forearm              hand turns
        (17,     [('forward', -2.0)],                 (0.35, 0.72, -0.60), (0.20, 0.97, 0.08),  []),
        (SHOCK,  [('forward', -1.0), ('up', 5.0)],    (0.25, 0.93, -0.27), (0.10, 0.99, 0.02),  []),
        (26,     [('forward', -1.0), ('up', 3.0)],    (0.27, 0.90, -0.33), (0.13, 0.98, 0.06),  []),
        (40,     [('forward', -1.0), ('up', 3.0)],    (0.28, 0.89, -0.36), (0.15, 0.98, 0.05),  []),
        (60,     [('up', 1.5)],                       (0.36, 0.70, -0.62), (0.35, 0.85, -0.25), []),
        (75,     [],                                  (0.45, 0.38, -0.80), (0.55, 0.62, -0.55), []),
        (90,     [],                                  (0.47, 0.08, -0.88), (0.63, 0.56, -0.52), []),
    ]
    for f, sh, up, fo, hd in arm:
        ch.at(CHAR_SHOULDER_R, f, *sh)
        ch.at(CHAR_ARM_R, f, ('aim', up))
        ch.at(CHAR_FOREARM_R, f, ('aim', fo))
        ch.at(CHAR_HAND_R, f, *hd)
    # 20: the thrust, a slight lean into it; then holding strong
    ch.at(CHAR_SPINE, SHOCK + 1, ('right', -3.0))
    ch.at(CHAR_CHEST, SHOCK + 1, ('right', -4.0))
    ch.at(CHAR_HEAD, SHOCK + 1, ('right', 1.0))
    ch.at(CHAR_SPINE, SHOCK + 8, ('right', -1.5))
    ch.at(CHAR_CHEST, SHOCK + 8, ('right', -2.0))
    # 40-90: the arm lowers slowly to his side (above); he looks up a little, toward the roar
    ch.at(CHAR_HEAD, 56, ('right', 6.0), ('up', -4.0))
    ch.at(CHAR_NECK, 56, ('right', 3.0), ('up', -3.0))
    ch.at(CHAR_HEAD, 88, ('right', 4.0), ('up', -2.0))
    ch.at(CHAR_NECK, 88, ('right', 2.0), ('up', -1.0))
    ch.at(CHAR_CHEST, 60, ('right', 2.0))
    ch.at(CHAR_SPINE, 60, ('right', 1.0))
    for b in (CHAR_SPINE, CHAR_CHEST, CHAR_NECK, CHAR_HEAD):
        ch.at(b, 92 if b in (CHAR_SPINE, CHAR_CHEST) else 96, *([('right', 0.5)] if b == CHAR_CHEST else []))

    # The wind from the palm: the coat and hair whip back, then settle; still moving in the wind
    # through the roar; at rest by 120. Each bone down a chain 2-4 frames behind the one above.
    # (Peaks stay under the angles the rig was stress-tested at: 18 degrees on coat_L1, 14 on the rest.)
    whip = [(10, 0.0), (15, -0.12), (SHOCK, 0.0), (SHOCK + 4, 1.0), (SHOCK + 10, -0.35), (SHOCK + 17, 0.45),
            (SHOCK + 26, 0.05), (48, 0.35), (58, -0.15), (68, 0.3), (80, -0.1), (92, 0.12), (104, -0.04)]
    amp = {'coat_L': (('right', -14), ('up', -6)), 'coat_B': (('right', -12),), 'coat_R': (('right', -11), ('up', 5))}
    for chain in CHAR_COAT:
        kind = chain[0][:6]
        for depth, b in enumerate(chain):
            lag = 3 * depth
            scale = W * (1.0 - 0.12 * depth)     # each bone turns on top of its parent's turn
            ch.at(b, FRAME_START)
            for f, v in whip:
                ch.at(b, min(f + lag, 112), *[(a, d * v * scale) for a, d in amp[kind]])
            ch.at(b, FRAME_END)
    for b in CHAR_HAIR:
        ch.at(b, FRAME_START)
        for f, v in whip:
            ch.at(b, min(f + 2, 112), ('right', 12 * v * W))
        ch.at(b, FRAME_END)


# ============================================================================= the dragon
def wing_bones(rig, root):
    """The wing: `root` and everything below it, with each bone's depth in the chain."""
    out = []

    def walk(b, d):
        out.append((b.name, d))
        for c in b.children:
            walk(c, d + 1)
    walk(rig.pose.bones[root], 0)
    return out


def wide_wing_pose(dr):
    """The wing bones' rotations in the clip DRAGON_WIDE_WINGS (read only), blended from the current
    pose by each wing's DRAGON_WING_OPEN, as local quaternions."""
    rig = dr.obj
    clip, frame = DRAGON_WIDE_WINGS
    act = bpy.data.actions.get(clip)
    if act is None:
        raise KeyError(f'no clip {clip!r}; clips here: {[a.name for a in bpy.data.actions]}')
    rig.animation_data_create()
    rig.animation_data.action = act
    if act.slots:
        rig.animation_data.action_slot = act.slots[0]
    bpy.context.scene.frame_set(frame)
    wide = {pb.name: pb.rotation_quaternion.copy() for pb in rig.pose.bones}
    rig.animation_data.action = None
    dr.restore()
    bpy.context.view_layer.update()
    out = {}
    for side, root in DRAGON_WING_ROOTS.items():
        for b, d in wing_bones(rig, root):
            base = dr.base[b][1]
            out[b] = base.slerp(wide[b] if base.dot(wide[b]) >= 0 else -wide[b], DRAGON_WING_OPEN[side])
    return out


def animate_dragon(dr):
    rig = dr.obj
    r0, r1 = ROAR
    pk = ROAR_PEAK
    body = [DRAGON_CHEST] + DRAGON_SPINE + DRAGON_NECK + [DRAGON_HEAD, DRAGON_JAW] + DRAGON_TAIL
    for b in body:
        dr.at(b, FRAME_START)
        dr.at(b, r0)
        dr.at(b, FRAME_END)
    # The head rises on an S-curved neck: the base of the neck back, the middle forward, the head up.
    neck_up = [8, 6, 2, -5, -6]
    for i, b in enumerate(DRAGON_NECK):
        lag = i   # the head follows the base
        dr.at(b, pk - 6 + lag, ('right', neck_up[i] * 0.8))
        dr.at(b, pk + lag, ('right', neck_up[i]))
        dr.at(b, 84 + lag, ('right', neck_up[i] * 0.85))
        dr.at(b, 104 + lag)
    dr.at(DRAGON_HEAD, pk - 2, ('right', 14))
    dr.at(DRAGON_HEAD, pk + 4, ('right', 18))
    dr.at(DRAGON_HEAD, 84, ('right', 15))
    dr.at(DRAGON_HEAD, 106)
    # The chest lifts with the breath before the roar.
    dr.at(DRAGON_CHEST, pk - 4, ('right', 5))
    dr.at(DRAGON_CHEST, 84, ('right', 4))
    dr.at(DRAGON_CHEST, 102)
    # The jaw opens wide for the roar, closes in the settle.
    dr.at(DRAGON_JAW, pk - 6, ('right', -6))
    dr.at(DRAGON_JAW, pk, ('right', -34))
    dr.at(DRAGON_JAW, 82, ('right', -30))
    dr.at(DRAGON_JAW, 94, ('right', -4))
    dr.at(DRAGON_JAW, 98)
    # A shake through the body while it roars.
    rng = np.random.default_rng(SEED + 1)
    for f in range(pk + 1, 82, 2):
        k = 1.0 - (f - pk) / (82 - pk)
        for b, a in ((DRAGON_CHEST, 1.6), (DRAGON_SPINE[-1], 1.0), (DRAGON_NECK[0], 1.2)):
            lift = dr.turn_at(b, f, 'right')   # on top of the lift keyed above
            dr.at(b, f, ('right', lift), ('forward', float(rng.uniform(-a, a) * k)), ('up', float(rng.uniform(-a, a) * k)))
    # The tail sweeps, its tip 2-4 frames behind its root.
    for i, b in enumerate(DRAGON_TAIL):
        lag = 2 + int(i * 0.25)
        dr.at(b, pk - 4 + lag, ('up', -3.0))
        dr.at(b, pk + 8 + lag, ('up', 4.0))
        dr.at(b, 80 + lag, ('up', -2.0))
        dr.at(b, min(100 + lag, 116))
    # The wings: open toward the wide pose, the tips 2-4 frames behind the roots; back to half open
    # in the settle (the current pose).
    wide = wide_wing_pose(dr)
    dr.wide = wide
    # The roots also rise (a V), which keeps the wings up, out of the left of the frame.
    for side, root in DRAGON_WING_ROOTS.items():
        sign = 1 if side == 'L' else -1      # + about the dragon's forward axis lowers its right side
        deg = DRAGON_WING_RAISE[side]
        for b, d in wing_bones(rig, root):
            lag = min(4, d)
            raise_ = (lambda k, deg=deg, sign=sign: [('forward', sign * deg * k)]) if d == 0 else (lambda k: [])
            dr.at(b, FRAME_START)
            dr.at(b, r0 + lag)
            dr.at(b, pk + 2 + lag, ('wide', 1.0), *raise_(1.0))
            dr.at(b, 84 + lag, ('wide', 0.92), *raise_(0.92))
            dr.at(b, 104 + lag, ('wide', 0.25), *raise_(0.25))
            dr.at(b, FRAME_END)


class DragonRig(Rig):
    """The dragon's turns can also start with ('wide', k): k of the way to the wide-wing pose."""

    def local(self, bone, turns):
        if not turns or turns[0][0] != 'wide':
            return super().local(bone, turns)
        base = self.base[bone][1]
        w = self.wide[bone]
        q = base.slerp(w if base.dot(w) >= 0 else -w, turns[0][1])
        if len(turns) == 1:
            return q
        pb = self.obj.pose.bones[bone]
        loc, _, sca = self.base[bone]
        M = self.obj.convert_space(pose_bone=pb, matrix=Matrix.LocRotScale(loc, q, sca), from_space='LOCAL', to_space='POSE')
        return self.turned(bone, M, turns[1:])


# ============================================================================= effects
def bone_child(obj, rig, bone):
    """Parents `obj` to a bone of `rig`, keeping where it is (the rig at its current pose)."""
    mw = obj.matrix_world.copy()
    obj.parent = rig
    obj.parent_type = 'BONE'
    obj.parent_bone = bone
    bpy.context.view_layer.update()
    obj.matrix_world = mw


def new_mesh(op, name, coll, **kw):
    op(**kw)
    o = bpy.context.active_object
    o.name = name
    for c in o.users_collection:
        c.objects.unlink(o)
    coll.objects.link(o)
    return o


def point_light(name, coll, color, location, radius=0.1):
    o = link(bpy.data.objects.new(name, bpy.data.lights.new(name, 'POINT')), coll)
    o.data.color = color
    o.data.shadow_soft_size = radius
    o.data.use_shadow = False
    o.data.energy = 0.0
    o.location = location
    return o


def palm_glow(ch):
    """The glow in the palm: an emissive sphere and a point light on the hand bone. It gathers
    through the charge, flashes at the thrust, and dies away by frame 40."""
    fx = collection('SummonFX')
    bpy.context.scene.frame_set(FRAME_START)
    s = new_mesh(bpy.ops.mesh.primitive_uv_sphere_add, 'PalmGlow', fx, radius=0.05, segments=24, ring_count=12,
                 location=CHAR_PALM)
    m = mat_effect('PalmGlow', ORANGE, 0.0, soft=True)
    s.data.materials.append(m)
    light = point_light('PalmLight', fx, RED, CHAR_PALM, 0.05)
    for o in (s, light):
        bone_child(o, ch.obj, CHAR_HAND_R)
    off, charged, flash = PALM_POWER
    c1 = CHARGE[1]
    key_socket(strength_node(m), [(1, 0.0), (6, 0.8), (c1 - 1, 8.0), (SHOCK, 40.0), (SHOCK + 4, 10.0), (SHOCK + 12, 1.5), (40, 0.0)])
    key_prop(light.data, 'energy', [(1, off), (6, charged * 0.1), (c1 - 1, charged), (SHOCK, flash), (SHOCK + 4, charged * 1.5),
                                    (SHOCK + 12, charged * 0.3), (40, off)])
    for f, k in [(1, 0.2), (c1 - 1, 1.0), (SHOCK, 1.8), (SHOCK + 6, 1.0), (40, 0.2)]:
        s.scale = (k,) * 3
        s.keyframe_insert('scale', frame=f)
    return s


def world_point(obj, frame):
    bpy.context.scene.frame_set(frame)
    return obj.matrix_world.translation.copy()


def shock_rings(palm, cam):
    """Two rings of red light expanding from the palm at the thrust (the second softer, 3 frames
    later), turned a little off square to the camera so they read as rings, not discs."""
    fx = collection('SummonFX')
    at = world_point(palm, SHOCK)
    to_cam = (cam.matrix_world.translation - at).normalized()
    facing = (Matrix.Rotation(math.radians(RING_TILT), 3, Vector((1, 0, 0))) @ to_cam).normalized()
    rot = facing.to_track_quat('Z', 'Y').to_euler()
    for i, (delay, minor, strength, color, name) in enumerate([(0, 0.004, RING_GLOW, ORANGE, 'ShockRing'),
                                                                (RING2_DELAY, 0.009, RING_GLOW * 0.35, RED, 'ShockRing2')]):
        ring = new_mesh(bpy.ops.mesh.primitive_torus_add, name, fx, major_radius=RING_RADIUS, minor_radius=minor,
                        major_segments=128, minor_segments=12, location=at, rotation=rot)
        m = mat_effect(name, color, 0.0)
        ring.data.materials.append(m)
        f0 = SHOCK + delay
        f1 = f0 + RING_FRAMES
        ring.scale = (RING_START_SCALE,) * 3
        ring.keyframe_insert('scale', frame=f0)
        ring.scale = (RING_END_SCALE,) * 3
        ring.keyframe_insert('scale', frame=f1)
        for fc in channelbag_of(ring).fcurves:   # fast out, slowing down
            for kp in fc.keyframe_points:
                kp.interpolation = 'CUBIC'
                kp.easing = 'EASE_OUT'
        ring.hide_render = False
        key_socket(strength_node(m), [(f0 - 1, 0.0), (f0, strength), (f0 + 3, strength * 0.75), (f1, 0.0)])
    return at


def bolt_path(a, b, rng, rough, depth=6):
    """A jagged line from a to b (midpoint displacement)."""
    pts = [a, b]
    disp = (b - a).length * 0.16 * rough
    for _ in range(depth):
        out = [pts[0]]
        for p, q in zip(pts, pts[1:]):
            mid = (p + q) / 2 + Vector((rng.normal(0, disp), rng.normal(0, disp * 0.4), rng.normal(0, disp * 0.3)))
            out += [mid, q]
        pts = out
        disp *= 0.55
    return pts


def world_x_for(frame_x, y, z, cam):
    """The world x at (y, z) that the camera sees `frame_x` (0..1 from the left) across the frame."""
    from bpy_extras.object_utils import world_to_camera_view
    sc = bpy.context.scene

    def miss(x):
        return world_to_camera_view(sc, cam, Vector((x, y, z))).x - frame_x
    a, b = 0.0, 1.0
    fa, fb = miss(a), miss(b)
    for _ in range(8):   # secant steps: across the frame the projection is nearly a straight line
        if abs(fb - fa) < 1e-12:
            break
        a, fa, b = b, fb, b - fb * (b - a) / (fb - fa)
        fb = miss(b)
    return b


def lightning(dragon_at, cam):
    """Two branching red bolts behind the dragon, from above the frame to the ground: a white-hot
    core and a soft red glow, on for 3 flickering frames, then fading over 5. The first falls at
    BOLT1_FRAME_X across the frame, clear of the left LEFT_FREE."""
    fx = collection('SummonFX')
    rng = np.random.default_rng(SEED + 2)
    d = dragon_at
    top1, foot1 = (d.y + 13, 16.0), (d.y + 9, 0.0)
    bolts = [   # frame, top, bottom, width, brightness, name
        (STRIKES[0], Vector((world_x_for(BOLT1_FRAME_X[0], *top1, cam), *top1)),
         Vector((world_x_for(BOLT1_FRAME_X[1], *foot1, cam), *foot1)), 1.0, 1.0, 'Bolt1'),
        (STRIKES[1], Vector((d.x + 6.5, d.y + 17, 16.0)), Vector((d.x + 5.4, d.y + 13, 0.0)), 0.6, 0.55, 'Bolt2'),
    ]
    out = []
    for frame, top, bottom, width, k, name in bolts:
        paths = [bolt_path(top, bottom, rng, 0.9)]
        for _ in range(3 if width > 0.8 else 2):   # branches off the upper half
            j = int(rng.integers(len(paths[0]) // 6, len(paths[0]) // 2))
            start = paths[0][j]
            end = start + Vector((rng.uniform(-3.5, 3.5), rng.uniform(-1, 1), -rng.uniform(3, 6)))
            paths.append(bolt_path(start, end, rng, 0.55, depth=5))
        for layer, bevel, strength, col, soft in (('Core', 0.035 * width, LIGHTNING_CORE * k, (1.0, 0.72, 0.66), False),
                                                  ('Glow', 0.25 * width, LIGHTNING_GLOW * k, RED, True)):
            cu = bpy.data.curves.new(f'{name}{layer}', 'CURVE')
            cu.dimensions = '3D'
            cu.bevel_depth = bevel
            cu.bevel_resolution = 2
            for pi, path in enumerate(paths):
                sp = cu.splines.new('POLY')
                sp.points.add(len(path) - 1)
                for i, p in enumerate(path):
                    sp.points[i].co = (p.x, p.y, p.z, 1.0)
                    sp.points[i].radius = (0.45 if pi else 1.0) * (1.0 - 0.6 * i / len(path))
            link(bpy.data.objects.new(f'{name}{layer}', cu), fx)
            m = mat_effect(f'{name}{layer}', col, 0.0, soft=soft)
            cu.materials.append(m)
            on = [(frame - 1, 0.0), (frame, 1.0), (frame + 1, 0.35), (frame + 2, 1.0), (frame + 3, 0.8),
                  (frame + 5, 0.3), (frame + 8, 0.0)]
            key_socket(strength_node(m), [(f, v * strength) for f, v in on], interpolation='LINEAR')
        out.append((frame, k))
    return out


def flash_lights(flashes, dragon_at):
    """With each strike: a red area light in the clouds (lights them from within) and one high
    behind both characters (a red rim on them)."""
    fx = collection('SummonFX')
    d = dragon_at
    cloud = link(bpy.data.objects.new('CloudFlash', bpy.data.lights.new('CloudFlash', 'AREA')), fx)
    cloud.data.shape = 'DISK'
    cloud.data.size = 30
    cloud.data.color = (1.0, 0.18, 0.1)
    cloud.location = (d.x + 3, 58, 20)
    cloud.rotation_euler = (Vector((d.x + 3, 75, 18)) - Vector(cloud.location)).to_track_quat('-Z', 'Y').to_euler()
    rim = link(bpy.data.objects.new('RimFlash', bpy.data.lights.new('RimFlash', 'AREA')), fx)
    rim.data.shape = 'DISK'
    rim.data.size = 8
    rim.data.color = (1.0, 0.1, 0.05)
    rim.location = (d.x + 2.5, d.y + 14, 12)
    rim.rotation_euler = (Vector((0, 0, 1.2)) - Vector(rim.location)).to_track_quat('-Z', 'Y').to_euler()
    keys_cloud, keys_rim = [(1, 0.0)], [(1, 0.0)]
    for frame, k in flashes:
        for df, v in ((-1, 0), (0, 1.0), (1, 0.4), (2, 0.9), (3, 0.6), (6, 0.15), (9, 0.0)):
            keys_cloud.append((frame + df, v * k * CLOUD_FLASH))
            keys_rim.append((frame + df, v * k * RIM_FLASH))
    key_prop(cloud.data, 'energy', keys_cloud, interpolation='LINEAR')
    key_prop(rim.data, 'energy', keys_rim, interpolation='LINEAR')


def mouth_point(dr):
    rig = dr.obj
    jaw = rig.pose.bones[DRAGON_JAW]
    M = rig.matrix_world
    # between the jaw hinge and the snout: a little ahead of the jaw bone, along the head's facing
    return M @ (jaw.head * 0.5 + jaw.tail * 0.5) + dr.forward * 0.25


def dragon_glows(dr):
    """The chest and mouth flare with the roar: a light before the chest, and a glow sphere and
    light in the mouth (on the jaw)."""
    fx = collection('SummonFX')
    rig = dr.obj
    bpy.context.scene.frame_set(FRAME_START)
    chest = rig.pose.bones[DRAGON_CHEST]
    mouth = mouth_point(dr)
    chest_front = rig.matrix_world @ chest.head + dr.forward * 0.9 + Vector((0, 0, 0.3))
    s = new_mesh(bpy.ops.mesh.primitive_uv_sphere_add, 'MouthGlow', fx, radius=0.09, segments=24, ring_count=12,
                 location=mouth)
    m = mat_effect('MouthGlow', ORANGE, 0.0, soft=True)
    s.data.materials.append(m)
    lm = point_light('MouthLight', fx, ORANGE, mouth, 0.15)
    lc = point_light('ChestLight', fx, (1.0, 0.3, 0.06), chest_front, 0.6)
    for o, bone in ((s, DRAGON_JAW), (lm, DRAGON_JAW), (lc, DRAGON_CHEST)):
        bone_child(o, rig, bone)
    pk = ROAR_PEAK
    key_socket(strength_node(m), [(1, 0.0), (pk - 8, 0.0), (pk - 1, MOUTH_GLOW * 0.45), (pk + 2, MOUTH_GLOW), (80, MOUTH_GLOW * 0.7), (92, 0.0)])
    for light, peak in ((lm, MOUTH_LIGHT), (lc, CHEST_LIGHT)):
        key_prop(light.data, 'energy', [(1, 0.0), (pk - 10, 0.0), (pk - 2, peak * 0.5), (pk + 2, peak), (80, peak * 0.7), (94, 0.0)])
    return s


# ----------------------------------------------------------------------------- sparks, embers, smoke
def particle_object(name, P, L, S, material, shape='ico'):
    """A particle system without a simulation: positions P [frames, n, 3] and life L [frames, n]
    (0 = not there, 1 = full) are stored in one mesh, frame by frame, and a geometry-nodes tree
    puts a small sphere at each particle for the current (sub)frame, sized by S [n] and its life,
    and passes `life` to the material. Deterministic: any frame renders on its own."""
    fx = collection('SummonFX')
    F, N, _ = P.shape
    me = bpy.data.meshes.new(name + 'Data')
    me.vertices.add(F * N)
    me.vertices.foreach_set('co', P.reshape(-1).astype(np.float32))
    a = me.attributes.new('life', 'FLOAT', 'POINT')
    a.data.foreach_set('value', L.reshape(-1).astype(np.float32))
    b = me.attributes.new('size', 'FLOAT', 'POINT')
    b.data.foreach_set('value', np.tile(S, F).astype(np.float32))
    ob = link(bpy.data.objects.new(name, me), fx)
    ng = bpy.data.node_groups.new(name + 'Nodes', 'GeometryNodeTree')
    ng.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    ng.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    nd, ln = ng.nodes, ng.links
    gi, go = nd.new('NodeGroupInput'), nd.new('NodeGroupOutput')
    pts = nd.new('GeometryNodePoints')
    pts.inputs['Count'].default_value = N
    t = nd.new('GeometryNodeInputSceneTime')

    def op(kind, a_, b_=None):
        m = nd.new('ShaderNodeMath')
        m.operation = kind
        for k, v in enumerate((a_, b_)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                m.inputs[k].default_value = v
            else:
                ln.new(v, m.inputs[k])
        return m.outputs[0]
    f = op('MAXIMUM', op('MINIMUM', op('SUBTRACT', t.outputs['Frame'], float(FRAME_START)), float(F - 1.001)), 0.0)
    f0 = op('FLOOR', f)
    fr = op('SUBTRACT', f, f0)
    f1 = op('MINIMUM', op('ADD', f0, 1.0), float(F - 1))
    idx = nd.new('GeometryNodeInputIndex').outputs[0]
    i0 = op('ADD', idx, op('MULTIPLY', f0, float(N)))
    i1 = op('ADD', idx, op('MULTIPLY', f1, float(N)))
    pos = nd.new('GeometryNodeInputPosition').outputs[0]

    def sample(value, index, dtype):
        si = nd.new('GeometryNodeSampleIndex')
        si.data_type = dtype
        si.domain = 'POINT'
        ln.new(gi.outputs[0], si.inputs['Geometry'])
        ln.new(value, si.inputs['Value'])
        ln.new(index, si.inputs['Index'])
        return si.outputs[0]

    def attr(nm):
        n = nd.new('GeometryNodeInputNamedAttribute')
        n.data_type = 'FLOAT'
        n.inputs['Name'].default_value = nm
        return n.outputs[0]
    p0, p1 = sample(pos, i0, 'FLOAT_VECTOR'), sample(pos, i1, 'FLOAT_VECTOR')
    l0, l1 = sample(attr('life'), i0, 'FLOAT'), sample(attr('life'), i1, 'FLOAT')
    sz = sample(attr('size'), i0, 'FLOAT')
    mixp = nd.new('ShaderNodeMix')
    mixp.data_type = 'VECTOR'
    ln.new(fr, mixp.inputs[0])            # Factor (float)
    ln.new(p0, mixp.inputs[4])            # A (vector)
    ln.new(p1, mixp.inputs[5])            # B (vector)
    life = op('ADD', op('MULTIPLY', l0, op('SUBTRACT', 1.0, fr)), op('MULTIPLY', l1, fr))
    setp = nd.new('GeometryNodeSetPosition')
    ln.new(pts.outputs[0], setp.inputs['Geometry'])
    ln.new(mixp.outputs[1], setp.inputs['Position'])   # Result (vector)
    store = nd.new('GeometryNodeStoreNamedAttribute')
    store.data_type = 'FLOAT'
    store.domain = 'POINT'
    store.inputs['Name'].default_value = 'life'
    ln.new(setp.outputs[0], store.inputs['Geometry'])
    ln.new(life, store.inputs['Value'])
    if shape == 'ico':
        sh = nd.new('GeometryNodeMeshIcoSphere')
        sh.inputs['Radius'].default_value = 1.0
        sh.inputs['Subdivisions'].default_value = 1
    else:
        sh = nd.new('GeometryNodeMeshUVSphere')
        sh.inputs['Radius'].default_value = 1.0
        sh.inputs['Segments'].default_value = 16
        sh.inputs['Rings'].default_value = 8
    setm = nd.new('GeometryNodeSetMaterial')
    setm.inputs['Material'].default_value = material
    ln.new(sh.outputs['Mesh'], setm.inputs['Geometry'])
    inst = nd.new('GeometryNodeInstanceOnPoints')
    ln.new(store.outputs[0], inst.inputs['Points'])
    ln.new(setm.outputs[0], inst.inputs['Instance'])
    ln.new(op('MULTIPLY', sz, op('POWER', life, 0.6)), inst.inputs['Scale'])
    alive = nd.new('FunctionNodeCompare')           # particles not alive are dropped
    alive.data_type = 'FLOAT'
    alive.operation = 'GREATER_THAN'
    ln.new(life, alive.inputs[0])
    alive.inputs[1].default_value = 0.002
    ln.new(alive.outputs[0], inst.inputs['Selection'])
    ln.new(inst.outputs[0], go.inputs[0])
    ob.modifiers.new('Particles', 'NODES').node_group = ng
    return ob


def noise3(p, t, seed):
    """A smooth, cheap turbulence field (sums of sines), per particle position and time."""
    k = np.array([[1.3, 2.1, 0.7], [0.6, 1.7, 2.3], [2.2, 0.5, 1.4]]) + seed * 0.13
    out = np.empty_like(p)
    for i in range(3):
        out[:, i] = np.sin(p @ k[i] * 2.2 + t * (1.7 + 0.3 * i) + seed) + 0.5 * np.sin(p @ k[(i + 1) % 3] * 4.1 - t * 2.3)
    return out


def simulate(birth, origin, vel, life_frames, drag, lift, turb, rng, wind=None, fade_in=0.0):
    """Positions [frames, n, 3] and life [frames, n]: each particle is born at `birth` (a frame,
    fractional) at `origin` with `vel`, slowed by drag (1/s), lifted (m/s2), stirred by turbulence;
    its life falls from 1 to 0 over `life_frames` (after rising over `fade_in` frames)."""
    F = FRAME_END - FRAME_START + 1
    N = len(origin)
    dt = 1.0 / 30
    P = np.zeros((F, N, 3))
    L = np.zeros((F, N))
    p = origin.astype(float).copy()
    v = vel.astype(float).copy()
    seed = float(rng.uniform(0, 10))
    for fi in range(F):
        frame = FRAME_START + fi
        age = frame - birth
        if fi:
            mov = age > 0
            acc = np.zeros_like(v)
            acc[:, 2] += lift
            acc += turb * noise3(p, frame * dt, seed)
            if wind is not None:
                acc += wind(p, frame)
            v[mov] = v[mov] * math.exp(-drag * dt) + acc[mov] * dt
            p[mov] += v[mov] * dt
        P[fi] = p
        life = np.clip(1 - age / life_frames, 0, 1) ** 1.3
        if fade_in:
            life = life * np.clip(age / fade_in, 0, 1)
        L[fi] = np.where((age >= 0) & (age <= life_frames), life, 0)
    return P, L


def unit(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def sparks_and_embers(ch, dr, palm_at, cam):
    rng = np.random.default_rng(SEED)
    to_cam = np.array((cam.matrix_world.translation - palm_at).normalized())
    fwd = np.array(ch.forward)
    palm = np.array(palm_at)

    # 1. The burst from the hand: emitted over 3 frames, outward and toward the camera, slowed by
    #    drag, stirred, fading over ~20 frames.
    N = SPARKS
    d = unit(unit(rng.normal(size=(N, 3))) * 0.9 + to_cam * 0.5 + fwd * 0.3)
    vel = d * rng.uniform(*SPARK_SPEED, size=(N, 1))
    origin = palm + rng.normal(0, 0.03, size=(N, 3))
    P, L = simulate(SHOCK + rng.uniform(0, 2.9, N), origin, vel, rng.uniform(*SPARK_LIFE, N), SPARK_DRAG, 0.5, 2.2, rng)
    particle_object('Sparks', P, L, rng.uniform(0.006, 0.013, N), mat_effect('Sparks', ORANGE, SPARK_GLOW, per_instance=True))

    # 2. Embers around his feet: rising slowly from the start, blown outward by the thrust,
    #    gone by the end.
    N = FEET_EMBERS
    ang = rng.uniform(0, 2 * math.pi, N)
    rad = rng.uniform(0.25, 1.1, N)
    origin = np.c_[np.cos(ang) * rad - 0.1, np.sin(ang) * rad * 0.7 - 0.1, rng.uniform(0.0, 0.15, N)]
    birth = np.concatenate([rng.uniform(1, 20, N // 2), rng.uniform(20, 90, N - N // 2)])
    life = np.minimum(rng.uniform(40, 70, N), FRAME_END - 2 - birth)
    vel = np.c_[rng.normal(0, 0.05, N), rng.normal(0, 0.05, N), rng.uniform(0.15, 0.45, N)]

    def push(p, frame):   # the shockwave's wind: outward from the palm for a few frames
        if not (SHOCK <= frame <= SHOCK + 6):
            return 0
        away = p - palm
        away[:, 2] *= 0.3
        dist = np.linalg.norm(away, axis=1, keepdims=True) + 1e-6
        return away / dist * (6.0 * WIND_STRENGTH * (1 - (frame - SHOCK) / 7) / (0.5 + dist))
    P, L = simulate(birth, origin, vel, life, 0.8, 0.12, 0.35, rng, wind=push, fade_in=6)
    particle_object('Embers', P, L * 0.8, rng.uniform(0.005, 0.011, N), mat_effect('Embers', ORANGE, 9.0, per_instance=True))

    # 3. From the dragon's mouth at the roar: embers, and a little smoke.
    if not VIDEO_DRAGON:
        return
    bpy.context.scene.frame_set(ROAR_PEAK)
    rig = dr.obj
    M = rig.matrix_world
    mouth = np.array(mouth_point(dr))
    head = rig.pose.bones[DRAGON_HEAD]
    snout = np.array((M.to_3x3() @ (head.tail - head.head)).normalized())
    out_dir = unit(snout * 0.5 + np.array(dr.forward) * 0.5 + np.array((0, 0, 0.7)))
    N = MOUTH_EMBERS
    vel = unit(rng.normal(size=(N, 3)) * 0.45 + out_dir) * rng.uniform(2.0, 5.0, size=(N, 1))
    origin = mouth + rng.normal(0, 0.12, size=(N, 3))
    P, L = simulate(ROAR_PEAK - 2 + rng.uniform(0, 16, N), origin, vel, rng.uniform(18, 30, N), 1.6, 0.8, 1.5, rng)
    particle_object('MouthEmbers', P, L, rng.uniform(0.012, 0.024, N), mat_effect('MouthEmbers', ORANGE, 14.0, per_instance=True))

    N = SMOKE_PUFFS
    vel = unit(rng.normal(size=(N, 3)) * 0.35 + out_dir) * rng.uniform(0.8, 1.8, size=(N, 1))
    origin = mouth + rng.normal(0, 0.15, size=(N, 3))
    P, L = simulate(ROAR_PEAK + rng.uniform(0, 12, N), origin, vel, rng.uniform(26, 34, N), 1.2, 0.4, 0.4, rng, fade_in=5)
    particle_object('MouthSmoke', P, L, rng.uniform(0.16, 0.34, N), smoke_material(), shape='uv')


def smoke_material(name='MouthSmoke', color=(0.05, 0.04, 0.04), density=0.4):
    """Soft dark puffs: thin at the edges, gone with each puff's life and in the left part."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.surface_render_method = 'BLENDED'
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    dif = nt.nodes.new('ShaderNodeBsdfDiffuse')
    dif.inputs['Color'].default_value = (*color, 1)
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    lw = nt.nodes.new('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = 0.5
    at = nt.nodes.new('ShaderNodeAttribute')
    at.attribute_type = 'INSTANCER'
    at.attribute_name = 'life'

    def op(kind, a, b):
        n = nt.nodes.new('ShaderNodeMath')
        n.operation = kind
        for k, v in enumerate((a, b)):
            if isinstance(v, (int, float)):
                n.inputs[k].default_value = v
            else:
                nt.links.new(v, n.inputs[k])
        return n.outputs[0]
    edge = op('POWER', op('SUBTRACT', 1.0, lw.outputs['Facing']), 2.0)
    fac = op('MULTIPLY', op('MULTIPLY', op('MULTIPLY', edge, at.outputs['Fac']), density), left_mask(nt))
    nt.links.new(fac, mix.inputs['Fac'])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(dif.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs['Surface'])
    return m


# ----------------------------------------------------------------------------- Igris
def node_math(nt, kind, a, b=None):
    """A math node in a shader tree, inputs being sockets or numbers."""
    n = nt.nodes.new('ShaderNodeMath')
    n.operation = kind
    for k, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            n.inputs[k].default_value = v
        else:
            nt.links.new(v, n.inputs[k])
    return n.outputs[0]


def node_ramp(nt, x, a, b):
    """0 at or below a, 1 at or above b, smoothly between."""
    mr = nt.nodes.new('ShaderNodeMapRange')
    mr.interpolation_type = 'SMOOTHSTEP'
    mr.inputs['From Min'].default_value = a
    mr.inputs['From Max'].default_value = b
    nt.links.new(x, mr.inputs['Value'])
    return mr.outputs['Result']


def igris_material(ig):
    """His own material, plus: nothing below the ground (world z < 0), and while `Swallow` is 1, the
    IGRIS_BAND above it swallowed in shadow, with a line of light where he comes out of the pool."""
    for mat in ig.data.materials:
        nt = mat.node_tree
        out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output)
        link = out.inputs['Surface'].links[0]
        surface = link.from_socket
        nt.links.remove(link)
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        sep = nt.nodes.new('ShaderNodeSeparateXYZ')
        nt.links.new(geo.outputs['Position'], sep.inputs[0])
        z = sep.outputs['Z']
        val = nt.nodes.new('ShaderNodeValue')
        val.name = val.label = 'Swallow'
        val.outputs[0].default_value = 1.0
        swallow = val.outputs[0]
        black = nt.nodes.new('ShaderNodeEmission')
        black.inputs['Color'].default_value = (0, 0, 0, 1)
        dark = nt.nodes.new('ShaderNodeMixShader')
        nt.links.new(node_math(nt, 'MULTIPLY', node_math(nt, 'SUBTRACT', 1.0, node_ramp(nt, z, 0.0, IGRIS_BAND)), swallow),
                     dark.inputs['Fac'])
        nt.links.new(surface, dark.inputs[1])
        nt.links.new(black.outputs[0], dark.inputs[2])
        edge = nt.nodes.new('ShaderNodeEmission')
        edge.inputs['Color'].default_value = (*SHADOW_VIOLET, 1)
        line = node_math(nt, 'MULTIPLY', node_math(nt, 'SUBTRACT', 1.0, node_ramp(nt, z, 0.0, 0.06)), swallow)
        nt.links.new(node_math(nt, 'MULTIPLY', line, IGRIS_EDGE_GLOW), edge.inputs['Strength'])
        add = nt.nodes.new('ShaderNodeAddShader')
        nt.links.new(dark.outputs[0], add.inputs[0])
        nt.links.new(edge.outputs[0], add.inputs[1])
        clip = nt.nodes.new('ShaderNodeMixShader')
        nt.links.new(node_math(nt, 'GREATER_THAN', z, -0.004), clip.inputs['Fac'])
        nt.links.new(nt.nodes.new('ShaderNodeBsdfTransparent').outputs[0], clip.inputs[1])
        nt.links.new(add.outputs[0], clip.inputs[2])
        nt.links.new(clip.outputs[0], out.inputs['Surface'])
        r1 = IGRIS_RISE[1]
        key_socket(swallow, [(FRAME_START, 1.0), (r1, 1.0), (r1 + IGRIS_SETTLE, 0.0)])


def igris_pool(at):
    """A disc of shadow on the ground at his feet, with a violet rim: it spreads before he rises
    and closes after."""
    fx = collection('SummonFX')
    R = IGRIS_POOL_RADIUS
    pool = new_mesh(bpy.ops.mesh.primitive_plane_add, 'IgrisPool', fx, size=2 * R, location=(at.x, at.y, 0.003))
    m = bpy.data.materials.new('IgrisPool')
    m.use_nodes = True
    m.surface_render_method = 'BLENDED'
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    ln = nt.nodes.new('ShaderNodeVectorMath')
    ln.operation = 'LENGTH'
    nt.links.new(tc.outputs['Object'], ln.inputs[0])
    r = node_math(nt, 'DIVIDE', ln.outputs['Value'], R)
    val = nt.nodes.new('ShaderNodeValue')
    val.name = val.label = 'Strength'
    val.outputs[0].default_value = 0.0
    strength = node_math(nt, 'MULTIPLY', val.outputs[0], left_mask(nt))
    core = node_math(nt, 'SUBTRACT', 1.0, node_ramp(nt, r, 0.45, 1.0))
    ring = node_math(nt, 'MULTIPLY', node_ramp(nt, r, 0.6, 0.85), node_math(nt, 'SUBTRACT', 1.0, node_ramp(nt, r, 0.85, 1.0)))
    black = nt.nodes.new('ShaderNodeEmission')
    black.inputs['Color'].default_value = (0, 0, 0, 1)
    dark = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(node_math(nt, 'MULTIPLY', node_math(nt, 'MULTIPLY', core, strength), 0.92), dark.inputs['Fac'])
    nt.links.new(nt.nodes.new('ShaderNodeBsdfTransparent').outputs[0], dark.inputs[1])
    nt.links.new(black.outputs[0], dark.inputs[2])
    glow = nt.nodes.new('ShaderNodeEmission')
    glow.inputs['Color'].default_value = (*SHADOW_VIOLET, 1)
    nt.links.new(node_math(nt, 'MULTIPLY', node_math(nt, 'MULTIPLY', ring, strength), IGRIS_POOL_GLOW), glow.inputs['Strength'])
    add = nt.nodes.new('ShaderNodeAddShader')
    nt.links.new(dark.outputs[0], add.inputs[0])
    nt.links.new(glow.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], out.inputs['Surface'])
    pool.data.materials.append(m)
    p0, p1 = IGRIS_POOL
    c0, c1 = IGRIS_POOL_CLOSE
    key_socket(strength_node(m), [(FRAME_START, 0.0), (p0, 0.0), (p0 + 3, 1.0), (c0, 1.0), (c1, 0.0)])
    for f, k in [(FRAME_START, 0.05), (p0, 0.05), (p1, 1.0), (c0, 1.0), (c1, 0.35)]:
        pool.scale = (k, k, 1)
        pool.keyframe_insert('scale', frame=f)
    return pool


def igris_particles(at):
    """Dark puffs and blue sparks rising out of the pool while he rises."""
    rng = np.random.default_rng(SEED + 5)
    R = IGRIS_POOL_RADIUS
    r0, r1 = IGRIS_RISE
    at = np.array(at)

    def on_pool(n, spread):
        ang = rng.uniform(0, 2 * math.pi, n)
        rad = np.sqrt(rng.uniform(0, 1, n)) * R * spread
        return at + np.c_[np.cos(ang) * rad, np.sin(ang) * rad * 0.8, rng.uniform(0.0, 0.08, n)]
    N = IGRIS_SMOKE
    vel = np.c_[rng.normal(0, 0.08, N), rng.normal(0, 0.08, N), rng.uniform(0.5, 1.1, N)]
    P, L = simulate(rng.uniform(r0 - 4, r1 + 8, N), on_pool(N, 0.75), vel, rng.uniform(28, 40, N), 0.6, 0.5, 0.5, rng,
                    fade_in=6)
    particle_object('IgrisSmoke', P, L, rng.uniform(0.18, 0.36, N),
                    smoke_material('IgrisSmoke', (0.02, 0.012, 0.05), 0.55), shape='uv')
    N = IGRIS_MOTES
    vel = np.c_[rng.normal(0, 0.15, N), rng.normal(0, 0.15, N), rng.uniform(0.8, 2.2, N)]
    P, L = simulate(rng.uniform(IGRIS_POOL[0], r1 + 14, N), on_pool(N, 0.9), vel, rng.uniform(18, 34, N), 0.5, 0.8, 1.2,
                    rng, fade_in=3)
    particle_object('IgrisMotes', P, L, rng.uniform(0.006, 0.013, N),
                    mat_effect('IgrisMotes', SHADOW_BLUE, 10.0, per_instance=True))


def igris_lights(ig, home):
    """A blue light behind him that comes up as he rises (on him alone, where light linking is
    available), and his eyes: two glows and a light that flash on at IGRIS_EYES_AT, then hold."""
    fx = collection('SummonFX')
    r0, r1 = IGRIS_RISE
    rim = link(bpy.data.objects.new('IgrisRim', bpy.data.lights.new('IgrisRim', 'AREA')), fx)
    rim.data.shape = 'DISK'
    rim.data.size = 2.5
    rim.data.color = SHADOW_BLUE
    rim.location = home + Vector((0.6, 2.2, 2.6))
    rim.rotation_euler = (home + Vector((0, 0, 1.3)) - rim.location).to_track_quat('-Z', 'Y').to_euler()
    key_prop(rim.data, 'energy', [(FRAME_START, 0.0), (r0 + 10, 0.0), (r1, IGRIS_RIM), (FRAME_END, IGRIS_RIM)])
    if hasattr(rim, 'light_linking'):
        only = bpy.data.collections.new('IgrisOnly')
        only.objects.link(ig)
        rim.light_linking.receiver_collection = only

    # The eyes, placed with him standing (at the end), then carried by him.
    if not IGRIS_EYES_LIT:
        return
    sc = bpy.context.scene
    sc.frame_set(FRAME_END)
    M = ig.matrix_world.copy()
    m = mat_effect('IgrisEyes', EYE_BLUE, 0.0, soft=True)
    flash, steady = IGRIS_EYE_GLOW
    e = IGRIS_EYES_AT
    key_socket(strength_node(m), [(FRAME_START, 0.0), (e - 1, 0.0), (e + 2, flash), (e + 10, steady), (FRAME_END, steady)])
    eyes = []
    for i, p in enumerate(IGRIS_EYES):
        s = new_mesh(bpy.ops.mesh.primitive_uv_sphere_add, f'IgrisEye{i}', fx, radius=0.009, segments=16, ring_count=8,
                     location=M @ Vector(p))
        s.data.materials.append(m)
        eyes.append(s)
    mid = M @ ((Vector(IGRIS_EYES[0]) + Vector(IGRIS_EYES[1])) / 2 + Vector((0, -0.05, 0)))
    light = point_light('IgrisEyeLight', fx, EYE_BLUE, mid, 0.03)
    key_prop(light.data, 'energy', [(FRAME_START, 0.0), (e - 1, 0.0), (e + 2, 4.0), (e + 10, 1.2), (FRAME_END, 1.2)])
    for o in eyes + [light]:
        o.parent = ig
        o.matrix_parent_inverse = M.inverted()


def igris_rise():
    """Igris: under the ground until the rise, then up out of the pool; standing at the end."""
    ig = bpy.data.objects.get(IGRIS)
    if ig is None:
        log('no Igris in the scene: left out')
        return None
    sc = bpy.context.scene
    sc.frame_set(FRAME_START)
    if ig.animation_data:
        ig.animation_data_clear()
    home = ig.location.copy()
    height = ig.dimensions.z
    r0, r1 = IGRIS_RISE
    for f, z in [(FRAME_START, -height * 1.03), (r0, -height * 1.03), (r1, 0.0), (FRAME_END, 0.0)]:
        ig.location = home + Vector((0, 0, z))
        ig.keyframe_insert('location', frame=f)
    for fc in channelbag_of(ig).fcurves:   # slow out of the pool, gathering speed, then settling
        for kp in fc.keyframe_points:
            kp.interpolation = 'SINE'
            kp.easing = 'EASE_IN_OUT'
    igris_material(ig)
    igris_pool(home)
    igris_particles(home)
    igris_lights(ig, home)
    sc.frame_set(FRAME_START)
    return ig


def igris_place():
    """Where Igris stands at the end, as the page places him (HERO.igris.place): his feet seen
    through the camera on the character's plane (y = 0, the plane of POSTER_WINDOW), in metres; how
    big a metre of him looks there; and how far behind the character he really is."""
    ig = bpy.data.objects.get(IGRIS)
    if ig is None:
        return
    sc = bpy.context.scene
    sc.frame_set(FRAME_END)
    C = sc.camera.matrix_world.translation.copy()
    feet = ig.matrix_world.translation.copy()

    def onto(p):
        return C + (p - C) * ((0.0 - C.y) / (p.y - C.y))
    f, u = onto(feet), onto(feet + Vector((0, 0, 1)))
    yaw = math.degrees(ig.rotation_euler.z)
    log(f'IGRIS (for HERO.igris.place in src/app/components/dragon/hero.ts): '
        f'{{ x: {f.x:.4f}, y: {f.z:.4f}, scale: {u.z - f.z:.4f}, behind: {feet.y:.3f}, yawDeg: {yaw:.1f} }}')


def dragon_place():
    """Where the dragon stands, as the page places it (HERO.layout.place), measured like Igris: the
    ground under its chest seen through the camera on the character's plane (y = 0), in metres; how
    big one of the model's own units looks there (plane metres per raw unit); how far behind the
    character it really is, and how many times further from the camera than his plane (`depth`: the
    page pushes it back that far along the line of sight); the height of its head bone seen on the
    plane (`headY`: the page sizes it so its head is there); and its turn."""
    rig = bpy.data.objects.get(DRAGON_ARMATURE)
    if rig is None:
        return
    sc = bpy.context.scene
    sc.frame_set(FRAME_END)
    C = sc.camera.matrix_world.translation.copy()
    chest = rig.matrix_world @ rig.pose.bones[DRAGON_CHEST].head
    root = rig.parent
    while root.parent:
        root = root.parent
    ground = Vector((chest.x, chest.y, root.matrix_world.translation.z))   # its feet's level
    raw = root.matrix_world.to_scale().x   # metres per unit of the glTF scene (the page's raw units)

    def onto(p):
        return C + (p - C) * ((0.0 - C.y) / (p.y - C.y))
    f, u = onto(ground), onto(ground + Vector((0, 0, 1)))
    h = onto(rig.matrix_world @ rig.pose.bones[DRAGON_HEAD].head)
    yaw = math.degrees(root.rotation_euler.z) - 180.0
    log(f'DRAGON (for HERO.layout.place in src/app/components/dragon/hero.ts): '
        f'{{ x: {f.x:.4f}, y: {f.z:.4f}, headY: {h.z:.4f}, scale: {(u.z - f.z) * raw:.4f}, behind: {ground.y:.3f}, '
        f'depth: {(ground.y - C.y) / (0.0 - C.y):.4f}, yawDeg: {yaw:.1f} }}')


# ----------------------------------------------------------------------------- camera, sky, compositor
def camera_shake(cam):
    """Two damped shakes: at the thrust (SHAKE_1) and, stronger, at the roar (SHAKE_2)."""
    rng = np.random.default_rng(SEED + 3)
    loc0, rot0 = cam.location.copy(), cam.rotation_euler.copy()

    def put(f, dl=(0, 0, 0), dr=(0, 0, 0)):
        cam.location = loc0 + Vector(dl)
        cam.rotation_euler = Euler([rot0[i] + math.radians(dr[i]) for i in range(3)])
        cam.keyframe_insert('location', frame=f)
        cam.keyframe_insert('rotation_euler', frame=f)
    put(FRAME_START)
    for (f0, f1), (amp_l, amp_r) in (((SHOCK, SHOCK + 6), SHAKE_1), (SHAKE_2_FRAMES, SHAKE_2)):
        put(f0 - 1)
        for f in range(f0, f1 + 1):
            k = (1 - (f - f0) / (f1 - f0 + 1)) ** 2   # damped
            put(f, rng.uniform(-amp_l, amp_l, 3) * k * np.array((1, 0.4, 1)), rng.uniform(-amp_r, amp_r, 3) * k)
        put(f1 + 1)
    put(FRAME_END)
    cam.location, cam.rotation_euler = loc0, rot0


def sky_keys():
    """The sky darkens through the charge (world light and the clouds' glow), stays dark through
    the summon, and comes back in the settle."""
    world = bpy.context.scene.world
    socks = [world.node_tree.nodes['Background'].inputs['Strength']]
    sky = bpy.data.materials.get('StormSky')
    if sky:
        socks.append(sky.node_tree.nodes['CloudGlow'].inputs['Strength'])
    for sock in socks:
        base = sock.default_value
        key_socket(sock, [(FRAME_START, base), (CHARGE[1], base * SKY_DIM), (96, base * SKY_DIM), (FRAME_END - 2, base),
                          (FRAME_END, base)])


def compositor(flashes):
    """Bloom; on the strike frames, brighter and redder (multiplied, so the transparent parts stay
    transparent); then the glow outside the characters is given alpha, so it shows over the page."""
    sc = bpy.context.scene
    ng = bpy.data.node_groups.new('SummonComp', 'CompositorNodeTree')
    ng.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    sc.compositing_node_group = ng
    nd, ln = ng.nodes, ng.links
    rl = nd.new('CompositorNodeRLayers')
    out = nd.new('NodeGroupOutput')
    glare = nd.new('CompositorNodeGlare')
    glare.inputs['Type'].default_value = 'Bloom'
    glare.inputs['Quality'].default_value = 'High'
    glare.inputs['Threshold'].default_value = BLOOM[0]
    glare.inputs['Strength'].default_value = BLOOM[1]
    glare.inputs['Size'].default_value = BLOOM[2]
    ln.new(rl.outputs['Image'], glare.inputs['Image'])
    sep = nd.new('CompositorNodeSeparateColor')
    ln.new(glare.outputs['Image'], sep.inputs['Image'])
    sep_a = nd.new('CompositorNodeSeparateColor')
    ln.new(rl.outputs['Image'], sep_a.inputs['Image'])

    def op(kind, a, b):
        m = nd.new('ShaderNodeMath')
        m.operation = kind
        for k, v in enumerate((a, b)):
            if isinstance(v, (int, float)):
                m.inputs[k].default_value = v
            else:
                ln.new(v, m.inputs[k])
        return m
    gains = []
    chans = []
    for c in ('Red', 'Green', 'Blue'):
        m = op('MULTIPLY', sep.outputs[c], 1.0)
        m.name = f'Flash{c}'
        gains.append(m.inputs[1])
        chans.append(m.outputs[0])
    lum = op('MINIMUM', op('MAXIMUM', op('MAXIMUM', chans[0], chans[1]).outputs[0], chans[2]).outputs[0], 1.0)
    alpha = op('MAXIMUM', sep_a.outputs['Alpha'], lum.outputs[0])
    comb = nd.new('CompositorNodeCombineColor')
    for c, ch in zip(('Red', 'Green', 'Blue'), chans):
        ln.new(ch, comb.inputs[c])
    ln.new(alpha.outputs[0], comb.inputs['Alpha'])
    ln.new(comb.outputs['Image'], out.inputs[0])
    keys = [(FRAME_START, 1.0)]
    for frame, k in flashes:
        g = 1 + FLASH_GAIN * k
        keys += [(frame - 1, 1.0), (frame, g), (frame + 1, g), (frame + 2, 1.0)]
    for sock, share in zip(gains, (1.0, 0.3, 0.25)):   # red most
        key_socket(sock, [(f, 1 + (g - 1) * share) for f, g in keys], interpolation='CONSTANT')


# ============================================================================= modes
def rigs():
    ch_obj = bpy.data.objects[CHARACTER_ARMATURE]
    dr_obj = bpy.data.objects[DRAGON_ARMATURE]
    root = dr_obj
    while root.parent:
        root = root.parent
    ch = Rig(ch_obj, right=(-1, 0, 0), forward=(0, -1, 0))   # he faces the camera (-Y)
    # the dragon's own facing, from its bones: pelvis to chest, level
    M = dr_obj.matrix_world
    fwd = M @ dr_obj.pose.bones[DRAGON_CHEST].head - M @ dr_obj.pose.bones[DRAGON_SPINE[0]].head
    fwd.z = 0
    fwd.normalize()
    dr = DragonRig(dr_obj, right=fwd.cross(Vector((0, 0, 1))), forward=fwd)
    return ch, dr, root


def left_extent(frames=None):
    """How far left across the frame (0..1) the rigged meshes (the character and the dragon) and
    Igris (what of him is above the ground) reach, over the sequence. The left LEFT_FREE is kept for
    the page's text, so none may cross it. Returns whether all stay clear."""
    sc = bpy.context.scene
    rigs_ = {bpy.data.objects[CHARACTER_ARMATURE], bpy.data.objects[DRAGON_ARMATURE]}
    meshes = [o for o in sc.objects if o.type == 'MESH' and not o.hide_render
              and any(m.type == 'ARMATURE' and m.object in rigs_ for m in o.modifiers)]
    igris = bpy.data.objects.get(IGRIS)
    if igris is not None and not igris.hide_render:
        meshes.append(igris)
    worst = {}
    for f in frames or range(FRAME_START, FRAME_END + 1):
        sc.frame_set(f)
        dg = bpy.context.evaluated_depsgraph_get()
        cam = sc.camera.evaluated_get(dg)
        proj = np.array(cam.calc_matrix_camera(dg, x=sc.render.resolution_x, y=sc.render.resolution_y,
                                               scale_x=sc.render.pixel_aspect_x, scale_y=sc.render.pixel_aspect_y))
        view_proj = proj @ np.array(cam.matrix_world.inverted())
        for o in meshes:
            ev = o.evaluated_get(dg)
            me = ev.to_mesh()
            co = np.empty(len(me.vertices) * 3, dtype=np.float64)
            me.vertices.foreach_get('co', co)
            ev.to_mesh_clear()
            w = np.c_[co.reshape(-1, 3), np.ones(len(co) // 3)] @ np.array(ev.matrix_world).T
            if o is igris:
                w = w[w[:, 2] >= 0]   # below the ground he is not drawn
            h = w @ view_proj.T
            h = h[h[:, 3] > 1e-6]
            x, y = (h[:, 0] / h[:, 3] + 1) / 2, (h[:, 1] / h[:, 3] + 1) / 2
            x = x[(y >= 0) & (y <= 1)]   # only what is inside the frame, top to bottom
            if len(x) and (o.name not in worst or x.min() < worst[o.name][0]):
                worst[o.name] = (float(x.min()), f)
    clear = True
    dragon = {o.name for o in meshes if any(m.type == 'ARMATURE' and m.object.name == DRAGON_ARMATURE for m in o.modifiers)}
    for name, (x, f) in sorted(worst.items()):
        ok = x >= LEFT_FREE
        # The dragon stands far back in the middle: its wings may pass behind the text (the video is
        # under the text column, as the live dragon is), so it is reported but not counted.
        if name in dragon:
            log(f'left edge of {name} (dragon, may pass behind the text): {x:.3f} of the frame, at frame {f}')
            continue
        clear &= ok
        log(f'left edge of {name}: {x:.3f} of the frame, at frame {f}' + ('' if ok else f'  CROSSES LEFT_FREE {LEFT_FREE}'))
    return clear


def inspect():
    for name in (CHARACTER_ARMATURE, DRAGON_ARMATURE):
        rig = bpy.data.objects.get(name)
        if rig is None:
            print(f'NO ARMATURE {name!r}; armatures here:', [o.name for o in bpy.data.objects if o.type == 'ARMATURE'])
            continue
        print(f'\n=== {name}: {len(rig.pose.bones)} bones')
        for pb in rig.pose.bones:
            print(f'  {pb.name:28s} parent={pb.parent.name if pb.parent else "-":28s} deform={pb.bone.use_deform}')
    ch, dr, _ = rigs()
    print('\n=== variables')
    for k, v in globals().items():
        if k.startswith(('CHAR_', 'DRAGON_')) and isinstance(v, (str, list, dict)):
            print(f'  {k} = {v}')
    for b in [DRAGON_CHEST, DRAGON_HEAD, DRAGON_JAW] + DRAGON_SPINE + DRAGON_NECK + DRAGON_TAIL + list(DRAGON_WING_ROOTS.values()):
        resolve(dr.obj, b)
    print('  all bone variables resolve')
    print('\n=== clips (read only):', [(a.name, tuple(a.frame_range)) for a in bpy.data.actions])


def build():
    sc = bpy.context.scene
    src = bpy.data.filepath
    os.makedirs(os.path.join(OUT_DIR, 'backup'), exist_ok=True)
    backup = os.path.join(OUT_DIR, 'backup', f'{os.path.splitext(os.path.basename(src))[0]}-{time.strftime("%Y%m%d-%H%M%S")}.blend')
    shutil.copy2(src, backup)
    log('backup saved:', backup)
    sc.frame_start, sc.frame_end = FRAME_START, FRAME_END
    sc.render.fps = 30
    sc.frame_set(FRAME_START)
    ch, dr, root = rigs()
    for r in (ch, dr):
        if r.obj.animation_data and r.obj.animation_data.action:
            r.obj.animation_data.action = None
    ch.store()
    dr.store()
    log('current poses stored:', len(ch.base), 'and', len(dr.base), 'bones')

    animate_character(ch)
    animate_dragon(dr)
    ch.bake('SUMMON_character')
    dr.bake('SUMMON_dragon')
    cam = sc.camera
    palm = palm_glow(ch)
    palm_at = shock_rings(palm, cam)
    flashes = lightning(root.matrix_world.translation, cam)
    flash_lights(flashes, root.matrix_world.translation)
    if VIDEO_DRAGON:
        dragon_glows(dr)
    show_dragon(VIDEO_DRAGON)
    sparks_and_embers(ch, dr, palm_at, cam)
    igris_rise()
    camera_shake(cam)
    sky_keys()
    compositor(flashes)

    ok = all([ch.check_end(FRAME_END), dr.check_end(FRAME_END), ch.check_end(FRAME_START), dr.check_end(FRAME_START)])
    flips = all([ch.check_flips(), dr.check_flips()])
    ok = all([ok, ch.check_end(FRAME_END), dr.check_end(FRAME_END)])   # again, after any fix
    clear = left_extent()
    igris_place()
    dragon_place()
    sc.frame_set(FRAME_START)
    path = os.path.join(OUT_DIR, 'summon.blend')
    bpy.ops.wm.save_as_mainfile(filepath=path)
    log('saved', path, '| end pose OK' if ok else '| END POSE DIFFERS', '| no flips' if flips else '| FLIPS LEFT',
        '| left clear' if clear else '| CROSSES THE LEFT')


def show_dragon(visible):
    """Draws the dragon in renders, or leaves it out (VIDEO_DRAGON): its rig and the meshes it deforms."""
    rig = bpy.data.objects.get(DRAGON_ARMATURE)
    if rig is None:
        return
    n = 0
    for o in bpy.data.objects:
        deformed = any(m.type == 'ARMATURE' and m.object == rig for m in getattr(o, 'modifiers', []))
        if o is rig or deformed or o.parent is rig:
            o.hide_render = not visible
            n += 1
    log(f'dragon {"drawn" if visible else "left out of the video"} ({n} objects)')


def set_backdrop(visible):
    sc = bpy.context.scene
    c = bpy.data.collections.get('SkyBackdrop')
    if c:
        c.hide_render = not visible
    sc.render.film_transparent = not visible


def preview():
    sc = bpy.context.scene
    set_backdrop(True)
    out = os.path.join(OUT_DIR, 'preview')
    os.makedirs(out, exist_ok=True)
    if os.environ.get('SUMMON_QUICK'):   # half size, fewer samples: for trying values
        sc.render.resolution_percentage = 50
        sc.eevee.taa_render_samples = 16
    frames = [int(a) for a in sys.argv[sys.argv.index('--') + 2:]] or [15, 24, 46, 60, 120]
    for f in frames:
        sc.frame_set(f)
        sc.render.filepath = os.path.join(out, f'preview_{f:04d}.png')
        sc.render.image_settings.file_format = 'PNG'
        sc.render.image_settings.color_mode = 'RGB'
        bpy.ops.render.render(write_still=True)
        log('preview', sc.render.filepath)


def poster_window():
    """Where the site's poster window falls in the frame (fractions from the top left), at frame 1."""
    from bpy_extras.object_utils import world_to_camera_view
    sc = bpy.context.scene
    sc.frame_set(FRAME_START)
    l, r, b, t = POSTER_WINDOW
    corners = [world_to_camera_view(sc, sc.camera, Vector((x, 0, z))) for x in (l, r) for z in (b, t)]
    center_x = sum(c.x for c in corners) / 4
    top = 1 - max(c.y for c in corners)
    bottom = 1 - min(c.y for c in corners)
    log(f'POSTER WINDOW (for src/app/components/summonVideo.ts): '
        f'{{ centerX: {center_x:.3f}, top: {top:.4f}, bottom: {bottom:.4f} }}')


def render():
    sc = bpy.context.scene
    poster_window()
    igris_place()
    dragon_place()
    show_dragon(VIDEO_DRAGON)
    set_backdrop(False)
    seq = os.path.join(OUT_DIR, 'summon')
    os.makedirs(seq, exist_ok=True)
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.color_depth = '8'
    sc.render.filepath = os.path.join(seq, 'frame_')
    bpy.ops.render.render(animation=True)
    frames = os.path.join(seq, 'frame_%04d.png')
    webm = os.path.join(OUT_DIR, 'summon.webm')
    mov = os.path.join(OUT_DIR, 'summon.mov')
    cmds = [
        ['ffmpeg', '-y', '-framerate', '30', '-start_number', str(FRAME_START), '-i', frames,
         '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '33', '-row-mt', '1',
         '-auto-alt-ref', '0', webm],
        ['ffmpeg', '-y', '-framerate', '30', '-start_number', str(FRAME_START), '-i', frames,
         '-c:v', 'hevc_videotoolbox', '-allow_sw', '1', '-alpha_quality', '0.9', '-tag:v', 'hvc1',
         '-b:v', '7M', '-movflags', '+faststart', mov],
    ]
    for c in cmds:
        log('$', ' '.join(c))
        subprocess.run(c, check=True)
    log('wrote', webm, 'and', mov)


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    mode = args[0] if args else 'inspect'
    {'inspect': inspect, 'build': build, 'preview': preview, 'render': render, 'check': left_extent}[mode]()
