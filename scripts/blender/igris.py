"""
Prepares Igris, the shadow knight who rises at ARISE, from the Meshy AI generation "Azure
Dreadknight", textured (a GLB: one fused mesh of 1.45M triangles with a base colour, normal and
roughness texture, no rig — see ATTRIBUTIONS.md). The same steps as the character's
(wanderer.py): weld and drop crumbs, ink the creases into COLOR_0, reduce, export with only the
base colour texture. He is stood with the point between his soles at the origin (not the middle
of his bounds: his sword and cape sweep out to his left), facing -Y, scaled to SCALE.

  blender -b --factory-startup --python scripts/blender/igris.py -- path/to/dreadknight.glb OUT_DIR [review]

Writes OUT_DIR/igris.glb (then shrink its texture and compress it with gltf-transform: see
README.md), and with `review` four views in the website's look to OUT_DIR/review/. The log ends
with the EYES line for HERO.igris.eyes (src/app/components/dragon/hero.ts). Coordinates in this
file are the source model's own: 1.9 tall with the plume, centred on the origin, z up, facing -y.
"""
import bpy, os, sys
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.dont_write_bytecode = True   # no __pycache__ beside the scripts
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wanderer as W   # noqa: E402  (its steps; it runs nothing on import)

TARGET_FACES = 120000  # triangles in the exported model
INK = 0.45             # how dark the creases are inked (0 = not at all)
# Metres per source unit. The source stands 1.64 to the top of the helmet (1.9 with the plume),
# shorter than the character: this makes him a head taller than his master.
SCALE = 1.2
# The eye slits in the visor, in source units: (x, z) on the front view, probed for depth.
# Printed in metres for HERO.igris.eyes.
EYES = {'left': (-0.396, 0.515), 'right': (-0.438, 0.515)}


def stand(ob):
    """The point between his soles to the origin (the soles are what lies within 3 cm of the
    lowest point: the sword's tip stops 12 cm above the ground), then scaled to metres."""
    me = ob.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    low = co[:, 2].min()
    soles = co[co[:, 2] < low + 0.03]
    moved = np.array([soles[:, 0].mean(), soles[:, 1].mean(), low])
    co -= moved
    co *= SCALE
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    lo, hi = co.min(axis=0), co.max(axis=0)
    print('STOOD between the soles at', moved.round(3), '| bounds (m) x', lo[0].round(3), hi[0].round(3),
          'y', lo[1].round(3), hi[1].round(3), 'height', hi[2].round(3))
    return moved


def probe_eyes(ob, points, ahead=0.01):
    """Eye anchors on a model stood in metres (z up, facing -Y): `points` maps a name to (x, z) on
    the front view; each is probed for depth by a ray from in front, and returned in the website's
    axes (x to his left, y up, z toward the viewer), `ahead` metres in front of the surface. A ray
    that misses the model gives depth None."""
    me = ob.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    bvh = BVHTree.FromPolygons([tuple(p) for p in co], [tuple(p.vertices) for p in me.polygons])
    out = {}
    for name, (x, z) in points.items():
        loc, _, _, _ = bvh.ray_cast(Vector((x, -5, z)), Vector((0, 1, 0)))
        depth = round(float(-loc.y + ahead), 3) if loc else None
        out[name] = [round(float(x), 3), round(float(z), 3), depth]
    return out


def eyes(ob, moved):
    """Where the eye slits are on the standing model, in metres for HERO.igris.eyes: x to his left,
    y up, z toward the viewer (the glTF axes), just in front of the visor."""
    points = {name: ((x - moved[0]) * SCALE, (z - moved[2]) * SCALE) for name, (x, z) in EYES.items()}
    out = {k: [x, y, d if d is not None else 0.0] for k, (x, y, d) in probe_eyes(ob, points).items()}
    print('EYES', out)


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(args) < 2:
        raise SystemExit('usage: blender -b --factory-startup --python igris.py -- dreadknight.glb OUT_DIR [review]')
    src, out = (os.path.abspath(a) for a in args[:2])
    os.makedirs(out, exist_ok=True)
    ob = W.load(src, 'igris')
    image = W.base_colour(ob, 'igris')
    W.ink(ob, INK)
    W.reduce(ob, TARGET_FACES)
    moved = stand(ob)
    W.export(ob, os.path.join(out, 'igris.glb'))
    eyes(ob, moved)
    if len(args) > 2 and args[2] == 'review':
        W.setup_look(ob, image)
        W.review(ob, os.path.join(out, 'review'))
    # Blender can take minutes to free a mesh this size on the way out: nothing is left to save.
    sys.stdout.flush()
    os._exit(0)


if __name__ == '__main__':   # prepare_figure.py imports the steps above
    main()
