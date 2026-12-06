"""
Prepares the character's other poses from Meshy AI generations of the same character, textured:
one fused mesh of about 1.1M triangles with a base colour, normal and roughness texture, no rig
(see ATTRIBUTIONS.md). The same steps as the standing model's (wanderer.py): weld and drop crumbs,
ink the creases into COLOR_0, bake the wind's weights into its alpha, reduce, export with only the
base colour texture. Each is stood with the point between his soles where the standing model's is
(STAND_SOLES), so the two measure alike. The website does not show them: rig_character.py grafts
the ARISE model's left hand on to the standing model, and gives him its pose on his own skeleton.

  arise   "Shadow Summoner": his arm out, commanding.

  blender -b --factory-startup --python scripts/blender/pose.py -- path/to/generation.glb OUT_DIR POSE [review]
  blender -b --factory-startup --python scripts/blender/pose.py -- OUT_DIR/jinwoo-POSE.glb OUT_DIR POSE probe

Writes OUT_DIR/jinwoo-POSE.glb (then shrink its texture and compress it with gltf-transform: see
README.md), and with `review` four views in the website's look and four of the wind's weights to
OUT_DIR/review/. The log ends with HEAD, where his head and face are, for choosing the pose's EYES
below; `probe` then loads the written file and prints the EYES line, where they are on the model
(the website's eye lights follow the rigged character's head bone instead, from HERO.character.eyes).
Coordinates: metres, feet on z = 0, facing -y (Blender's axes; the printed line is in the website's:
x to his left, y up, z toward the viewer).
"""
import bpy, os, sys
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.dont_write_bytecode = True   # no __pycache__ beside the scripts
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wanderer as W   # noqa: E402  (its steps; it runs nothing on import)

TARGET_FACES = 160000  # triangles in the exported model, as the standing model
INK = 0.45             # how dark the creases are inked (0 = not at all)
SCALE = 1.0            # metres per source unit: the generations stand 1.9 tall, like the other
# Where the standing model's soles are (metres): the SOLES line wanderer.py prints. His go there too.
STAND_SOLES = (-0.111, -0.2701)

# The eyes on each finished model, in metres: (x, z) on the front view, probed for depth (`probe`).
# From HEAD in the log: the eyes sit about 0.03 above the tip of the nose, either side of it.
POSES = {
    # His head is turned a little to his left, so they are not level.
    'arise': {'eyes': {'left': (-0.10, 1.76), 'right': (-0.188, 1.75)}},
}


def stand(ob):
    """The point between his soles (what lies within 3 cm of the ground) to STAND_SOLES, scaled to metres."""
    me = ob.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    low = co[:, 2].min()
    soles = co[co[:, 2] < low + 0.03]
    co -= np.array([soles[:, 0].mean(), soles[:, 1].mean(), low])
    co *= SCALE
    co[:, 0] += STAND_SOLES[0]
    co[:, 1] += STAND_SOLES[1]
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    lo, hi = co.min(axis=0), co.max(axis=0)
    print('STOOD on', STAND_SOLES, '| bounds (m) x', lo[0].round(3), hi[0].round(3), 'y', lo[1].round(3), hi[1].round(3),
          'height', hi[2].round(3))


def head(ob):
    """Where his head and face are, for choosing EYES: the head's box (what lies within 14 cm of the
    crown; a hand held up is further), and the tip of the nose, the frontmost point of the face (it faces -y)."""
    co = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    crown = co[co[:, 2].argmax()]
    top = crown[2]
    hd = co[(co[:, 2] > top - 0.28) & (np.hypot(co[:, 0] - crown[0], co[:, 1] - crown[1]) < 0.14)]
    face = hd[hd[:, 2] < top - 0.1]
    nose = face[face[:, 1].argmin()]
    print('HEAD x', hd[:, 0].min().round(3), hd[:, 0].max().round(3), 'z', (top - 0.28).round(3), top.round(3),
          '| nose at', nose.round(3), '| eyes about 0.03 above the nose and 0.03 either side')


def site(v):
    """Blender's axes to the website's: x to his left, y up, z toward the viewer."""
    return [round(float(v[0]), 4), round(float(v[2]), 4), round(float(-v[1]), 4)]


def eyes(ob, where):
    """Depth of each eye on the model: a little inside the surface."""
    me = ob.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    bvh = BVHTree.FromPolygons([tuple(p) for p in co], [tuple(p.vertices) for p in me.polygons])
    out = {}
    for name, (x, z) in where.items():
        loc, _, _, _ = bvh.ray_cast(Vector((x, -5, z)), Vector((0, 1, 0)))
        depth = -loc.y - 0.012 if loc else 0.0
        out[name] = [round(float(x), 3), round(float(z), 3), round(float(depth), 3)]
    print('EYES', out)


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(args) < 3 or args[2] not in POSES:
        raise SystemExit('usage: blender -b --factory-startup --python pose.py -- generation.glb OUT_DIR ' + '|'.join(POSES) + ' [review|probe]')
    src, out = (os.path.abspath(a) for a in args[:2])
    pose = POSES[args[2]]
    name = 'jinwoo-' + args[2]
    mode = args[3] if len(args) > 3 else ''
    if mode == 'probe':
        ob = W.load(src, name)
        eyes(ob, pose['eyes'])
    else:
        os.makedirs(out, exist_ok=True)
        ob = W.load(src, name)
        image = W.base_colour(ob, name)
        W.ink(ob, INK)
        stand(ob)
        W.wind(ob)
        W.reduce(ob, TARGET_FACES)
        W.export(ob, os.path.join(out, name + '.glb'))
        head(ob)
        if mode == 'review':
            W.setup_look(ob, image)
            W.review(ob, os.path.join(out, 'review'))
            W.review_wind(ob, os.path.join(out, 'review'))
    # Blender can take minutes to free a mesh this size on the way out: nothing is left to save.
    sys.stdout.flush()
    os._exit(0)


main()
