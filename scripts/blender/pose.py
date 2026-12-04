"""
Prepares the character's other poses from Meshy AI generations of the same character, textured:
one fused mesh of about 1.1M triangles with a base colour, normal and roughness texture, no rig
(see ATTRIBUTIONS.md). The same steps as the standing model's (wanderer.py): weld and drop crumbs,
ink the creases into COLOR_0, bake the wind's weights into its alpha, reduce, export with only the
base colour texture. Each is stood with the point between his soles where the standing model's is
(STAND_SOLES), so the website can change the one into the other in place: a sweep of shadow passes
up him, and behind it he is in the next pose.

  arise   "Shadow Summoner": his arm out, commanding. Shown at ARISE.
  system  "Shadow Developer": holding his phone out, the System's status on it. Shown when he is
          clicked after ARISE; the website draws its own status window over the phone's screen.

  blender -b --factory-startup --python scripts/blender/pose.py -- path/to/generation.glb OUT_DIR POSE [review]
  blender -b --factory-startup --python scripts/blender/pose.py -- OUT_DIR/jinwoo-POSE.glb OUT_DIR POSE probe

Writes OUT_DIR/jinwoo-POSE.glb (then shrink its texture and compress it with gltf-transform: see
README.md), and with `review` four views in the website's look and four of the wind's weights to
OUT_DIR/review/. The log ends with HEAD, where his head and face are, for choosing the pose's EYES
below; `probe` then loads the written file and prints the EYES line for HERO.character.<pose>.eyes
(src/app/components/dragon/hero.ts) and, for `system`, the SCREEN line for HERO.character.system.screen:
where the phone's screen is. Coordinates: metres, feet on z = 0, facing -y (Blender's axes; the
printed lines are in the website's: x to his left, y up, z toward the viewer).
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
    'arise': {'eyes': {'left': (-0.10, 1.76), 'right': (-0.188, 1.75)}, 'screen': False},
    # The phone in his left hand, held out: its screen faces the viewer.
    'system': {'eyes': {'left': (-0.008, 1.745), 'right': (-0.081, 1.748)}, 'screen': True},
}
# Where the phone is looked for (metres, Blender's axes): out in front of him (y), to his left (x).
PHONE_REGION = {'x': (0.0, 0.5), 'y': (-1.2, -0.55), 'z': (0.8, 1.7)}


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
    """Depth of each eye on the model, for HERO.character.<pose>.eyes: a little inside the surface."""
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


def screen(ob):
    """The phone's screen, for HERO.character.system.screen: the flat face toward the viewer out in
    front of him (PHONE_REGION), fitted with a plane through its faces (weighted by area: the reduced
    mesh keeps a flat screen as a few big triangles), its centre and axes and size (metres). The
    fingers curled over its edge are left out: what is off the plane, and the outermost 1%."""
    me = ob.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    n_poly = len(me.polygons)
    cen = np.empty(n_poly * 3)
    me.polygons.foreach_get('center', cen)
    cen = cen.reshape(-1, 3)
    nor = np.empty(n_poly * 3)
    me.polygons.foreach_get('normal', nor)
    nor = nor.reshape(-1, 3)
    area = np.empty(n_poly)
    me.polygons.foreach_get('area', area)
    R = PHONE_REGION
    pick = ((cen[:, 0] > R['x'][0]) & (cen[:, 0] < R['x'][1]) & (cen[:, 1] > R['y'][0]) & (cen[:, 1] < R['y'][1])
            & (cen[:, 2] > R['z'][0]) & (cen[:, 2] < R['z'][1]) & (nor[:, 1] < -0.8))
    if pick.sum() < 10:
        print('SCREEN not found:', int(pick.sum()), 'faces toward the viewer in PHONE_REGION')
        return
    P, A = cen[pick], area[pick]

    def fit(P, A):
        c = (P * A[:, None]).sum(axis=0) / A.sum()
        cov = ((P - c) * A[:, None]).T @ (P - c)
        _, vec = np.linalg.eigh(cov)     # ascending: the normal first, the long axis last
        n = vec[:, 0] if vec[:, 0][1] < 0 else -vec[:, 0]
        return c, n, vec

    # Seeded by the biggest face (the screen keeps the biggest flat faces), then refitted to what
    # lies on its plane, so the chest or the fingers cannot tilt it.
    seed = A.argmax()
    c, n = P[seed], nor[pick][seed]
    for _ in range(3):
        on = np.abs((P - c) @ n) < 0.015
        c, n, vec = fit(P[on], A[on])
    on = np.abs((P - c) @ n) < 0.015
    up = vec[:, 2] if vec[:, 2][2] > 0 else -vec[:, 2]
    right = np.cross(up, n)
    right = right if right[0] > 0 else -right
    # The corners: the vertices of the faces on the plane.
    idx = np.flatnonzero(pick)[on]
    loops = np.empty(len(me.loops), dtype=np.int64)
    me.loops.foreach_get('vertex_index', loops)
    starts = np.empty(n_poly, dtype=np.int64)
    me.polygons.foreach_get('loop_start', starts)
    totals = np.empty(n_poly, dtype=np.int64)
    me.polygons.foreach_get('loop_total', totals)
    verts = np.unique(np.concatenate([loops[starts[i]:starts[i] + totals[i]] for i in idx]))
    pts = co[verts]
    pts = pts[np.abs((pts - c) @ n) < 0.02]
    u = (pts - c) @ up
    r = (pts - c) @ right
    u0, u1 = np.percentile(u, [1, 99])
    r0, r1 = np.percentile(r, [1, 99])
    centre = c + up * (u0 + u1) / 2 + right * (r0 + r1) / 2
    print('SCREEN', {'center': site(centre), 'up': site(up), 'right': site(right), 'normal': site(n),
                     'width': round(float(r1 - r0), 3), 'height': round(float(u1 - u0), 3)},
          '| from', int(on.sum()), 'faces,', round(float(A[on].sum()), 4), 'm2')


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
        if pose['screen']:
            screen(ob)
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
