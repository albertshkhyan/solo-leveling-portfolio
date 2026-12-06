"""
Audits the hero's character models for rigging: can they become one animation-ready character?

  blender -b --factory-startup --python scripts/blender/audit_character.py -- OUT_DIR STANDING.glb ARISE.glb

STANDING is the idle model (sources/models/jinwoo.glb, from wanderer.py and stand_pose.py), ARISE the
summoning pose (sources/models/jinwoo-arise.glb, from pose.py). Both stand on the same spot, so their
measurements compare directly. For each it reports, to the log and OUT_DIR/audit.json:

  file      the glTF inside: meshes, vertex attributes, materials, textures (pixels), skins, animations;
  surface   welded as the pipeline welds it (UV seams split vertices): vertices, triangles, pieces,
            open edges (holes) and edges shared by more than two triangles (non-manifold);
  texture   the share of the atlas its UVs cover (sum of UV triangle areas: Meshy's atlas does not overlap);
  body      height, and the torso's width and depth at the knees, hips, waist, chest, shoulders and neck;
  skin      where the texture is skin-coloured on his left side below the shoulder: a forearm, a hand?
  left arm  STANDING: slice by slice from the shoulder to the hip, whether the arm is a limb of its
            own there or one surface with the coat or trousers (fused);
            ARISE: slice by slice from the shoulder to the fingertips along the outstretched arm,
            whether it stands free of the body, and how many separate fingers the hand has.

and a sheet of close views (textured and as clay) of both models' left arms and hands, OUT_DIR/audit.png.
Coordinates: metres, Blender's axes (x his left, -y toward the viewer, z up).
"""
import bpy, bmesh, json, math, os, struct, subprocess, sys
import numpy as np
from mathutils import Vector

WELD = 1e-5            # what the rig welds before bone heat (UV seams split the surface)
SKIN_MIN = 0.55        # skin in the texture (sRGB): bright enough, and its green and blue
SKIN_G = (0.78, 0.96)  # this share of its red (measured on the hands and face of both models)
SKIN_B = (0.62, 0.90)
BODY_X = -0.111        # the line between his soles (pose.py STAND_SOLES)
BODY_Y = -0.27
LEVELS = {'knees': 0.50, 'hips': 0.95, 'waist': 1.10, 'chest': 1.30, 'shoulders': 1.45, 'neck': 1.60}


# ----------------------------------------------------------------------------- the file
def glb_json(path):
    with open(path, 'rb') as f:
        data = f.read()
    magic, version, length = struct.unpack_from('<4sII', data, 0)
    assert magic == b'glTF', 'not a GLB'
    clen, ctype = struct.unpack_from('<I4s', data, 12)
    return json.loads(data[20:20 + clen]), len(data)


def file_report(path):
    g, size = glb_json(path)
    prims = [p for m in g.get('meshes', []) for p in m['primitives']]
    images = []
    for img in g.get('images', []):
        images.append({'mime': img.get('mimeType'), 'bytes': g['bufferViews'][img['bufferView']]['byteLength']})
    return {
        'bytes': size,
        'generator': g.get('asset', {}).get('generator'),
        'meshes': len(g.get('meshes', [])),
        'primitives': len(prims),
        'attributes': sorted({a for p in prims for a in p['attributes']}),
        'morph_targets': sum(len(p.get('targets', [])) for p in prims),
        'materials': len(g.get('materials', [])),
        'images': images,
        'skins': len(g.get('skins', [])),
        'joints': sum(len(s['joints']) for s in g.get('skins', [])),
        'animations': [a.get('name') for a in g.get('animations', [])],
        'extensions': g.get('extensionsUsed', []),
    }


# ----------------------------------------------------------------------------- the surface
def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    for o in bpy.data.objects:
        o.select_set(o in meshes)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in list(bpy.data.objects):
        if o != ob:
            bpy.data.objects.remove(o)
    return ob


def texture(ob):
    """The base colour image as an (h, w, 4) array of its stored (sRGB) values."""
    img = next(n.image for m in ob.data.materials for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image)
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    return img, px.reshape(h, w, 4)


def vertex_colours(me, px):
    """Each vertex's texture colour (from its first corner's UV)."""
    uv = np.empty(len(me.loops) * 2)
    me.uv_layers.active.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    lv = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get('vertex_index', lv)
    first = np.full(len(me.vertices), -1, np.int64)
    first[lv[::-1]] = np.arange(len(lv))[::-1]
    h, w = px.shape[:2]
    u = uv[first]
    x = np.clip((u[:, 0] % 1.0) * w, 0, w - 1).astype(int)
    y = np.clip((u[:, 1] % 1.0) * h, 0, h - 1).astype(int)
    return px[y, x, :3]


def uv_cover(me):
    me.calc_loop_triangles()
    lt = np.empty(len(me.loop_triangles) * 3, np.int64)
    me.loop_triangles.foreach_get('loops', lt)
    uv = np.empty(len(me.loops) * 2)
    me.uv_layers.active.data.foreach_get('uv', uv)
    t = uv.reshape(-1, 2)[lt.reshape(-1, 3)]
    a = 0.5 * np.abs((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 2, 0] - t[:, 0, 0]) * (t[:, 1, 1] - t[:, 0, 1]))
    return float(a.sum())


def weld_report(ob):
    me = ob.data
    raw_v, raw_t = len(me.vertices), sum(len(p.vertices) - 2 for p in me.polygons)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=WELD)
    bm.verts.ensure_lookup_table()
    seen, islands = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, n = [v], 0
        seen.add(v.index)
        while stack:
            u = stack.pop()
            n += 1
            for e in u.link_edges:
                w = e.other_vert(u)
                if w.index not in seen:
                    seen.add(w.index)
                    stack.append(w)
        islands.append(n)
    islands.sort(reverse=True)
    open_edges = sum(1 for e in bm.edges if len(e.link_faces) == 1)
    nonmanifold = sum(1 for e in bm.edges if len(e.link_faces) > 2)
    tiny = sum(1 for f in bm.faces if f.calc_area() < 1e-10)
    rep = {
        'vertices': raw_v, 'triangles': raw_t, 'welded_vertices': len(bm.verts),
        'pieces': len(islands), 'largest_pieces': islands[:8],
        'open_edges': open_edges, 'nonmanifold_edges': nonmanifold, 'degenerate_faces': tiny,
    }
    bm.to_mesh(me)
    bm.free()
    me.update()
    return rep


def arrays(me):
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    me.calc_loop_triangles()
    tri = np.empty(len(me.loop_triangles) * 3, np.int64)
    me.loop_triangles.foreach_get('vertices', tri)
    return co.reshape(-1, 3), tri.reshape(-1, 3)


# ----------------------------------------------------------------------------- slices
def contours(co, tri, axis, at, keep=None):
    """The surface cut by the plane co[axis] = at: its closed contours, longest first, each as
    (points, length). `keep`, if given, limits it to triangles whose vertices all pass it."""
    d = co[tri, axis] - at
    cross = (d > 0).any(axis=1) & (d <= 0).any(axis=1)
    if keep is not None:
        cross &= keep[tri].all(axis=1)
    segs, keys = [], []
    for t in np.nonzero(cross)[0]:
        pts, ks = [], []
        for a, b in ((0, 1), (1, 2), (2, 0)):
            va, vb = tri[t, a], tri[t, b]
            da, db = co[va, axis] - at, co[vb, axis] - at
            if (da > 0) != (db > 0):
                s = da / (da - db)
                pts.append(co[va] + s * (co[vb] - co[va]))
                ks.append((min(va, vb), max(va, vb)))
        if len(pts) == 2:
            segs.append(pts)
            keys.append(ks)
    parent = {}

    def find(k):
        while parent.setdefault(k, k) != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k

    for ka, kb in keys:
        ra, rb = find(ka), find(kb)
        if ra != rb:
            parent[ra] = rb
    groups = {}
    for i, (ka, _) in enumerate(keys):
        groups.setdefault(find(ka), []).append(i)
    out = []
    for idx in groups.values():
        p = np.array([q for i in idx for q in segs[i]])
        length = float(sum(np.linalg.norm(segs[i][1] - segs[i][0]) for i in idx))
        out.append((p, length))
    out.sort(key=lambda r: -r[1])
    return out


def box(p):
    lo, hi = p.min(axis=0), p.max(axis=0)
    return [round(float(v), 3) for v in (*lo, *hi)]


def body(co, tri):
    """The torso at each level: the longest contour around the line between his soles."""
    rep = {'height': round(float(co[:, 2].max()), 3)}
    for name, h in LEVELS.items():
        cs = contours(co, tri, 2, h)
        torso = next((p for p, _ in cs if p[:, 0].min() < BODY_X < p[:, 0].max()), cs[0][0])
        b = box(torso)
        rep[name] = {'width': round(b[3] - b[0], 3), 'depth': round(b[4] - b[1], 3)}
    return rep


def standing_arm(co, tri):
    """Down his left side, every 2.5 cm from 1.55 m to 0.85 m: is the left arm a contour of its own?
    The arm, where free, is a closed loop on his left whose whole box lies beyond the torso's."""
    rows = []
    for h in np.arange(1.55, 0.849, -0.025):
        cs = contours(co, tri, 2, float(h))
        torso = next((p for p, _ in cs if p[:, 0].min() < BODY_X < p[:, 0].max()), cs[0][0])
        tx = torso[:, 0].max()
        arm = [(p, n) for p, n in cs if p[:, 0].min() > tx - 0.005 and 0.08 < n < 0.5]
        rows.append({
            'z': round(float(h), 3),
            'arm': 'free' if arm else 'fused',
            'torso_x_max': round(float(tx), 3),
            'arm_box': box(arm[0][0]) if arm else None,
            'arm_round': round(arm[0][1], 3) if arm else None,
        })
    return rows


def arise_arm(co, tri, colours):
    """Along the outstretched arm (toward the viewer, -y) from the shoulder to the fingertips: the
    contours above chest height on his left in each plane y = const. Then across the fingers."""
    front = co[:, 1].min()
    hand = co[:, 1] < front + 0.22
    skin = skin_mask(colours)
    rows = []
    for y in np.arange(BODY_Y + 0.15, front - 0.001, -0.025):
        keep = (co[:, 2] > 1.25) & (co[:, 0] > BODY_X - 0.15)
        cs = [(p, n) for p, n in contours(co, tri, 1, float(y), keep) if n > 0.02]
        rows.append({'y': round(float(y), 3), 'contours': len(cs),
                     'boxes': [box(p) for p, _ in cs[:6]], 'rounds': [round(n, 3) for _, n in cs[:6]]})
    # The hand: skin within 22 cm of the front. Its fingers, cut across them.
    hs = hand & skin
    pts = co[hs]
    rep = {'arm_slices': rows, 'front_y': round(float(front), 3)}
    if len(pts):
        centre = pts.mean(axis=0)
        # the direction the fingers run: the hand's longest extent, over its skin
        u, s, vt = np.linalg.svd(pts - centre, full_matrices=False)
        long_axis = vt[0]
        if long_axis[2] < 0:
            long_axis = -long_axis
        rep['hand'] = {'skin_vertices': int(hs.sum()), 'centre': [round(float(v), 3) for v in centre],
                       'box': box(pts), 'long_axis': [round(float(v), 3) for v in long_axis],
                       'extent': [round(float(v), 3) for v in s / math.sqrt(len(pts)) * 2]}
        # cut across the fingers: planes along the long axis, from the palm out
        t = (co - centre) @ long_axis
        tmax = float(((pts - centre) @ long_axis).max())
        cuts = []
        for frac in (0.25, 0.4, 0.55, 0.7, 0.85):
            at = tmax * frac
            keep = hand
            # contours of the plane t = at: slice on a rotated copy
            q = np.stack([co[:, 0], co[:, 1], t], axis=1)
            cs = [(p, n) for p, n in contours(q, tri, 2, at, keep) if n > 0.01]
            cuts.append({'from_centre': round(at, 3), 'loops': len(cs), 'rounds': [round(n, 3) for _, n in cs[:8]]})
        rep['hand']['finger_cuts'] = cuts
    return rep


def skin_mask(c):
    """Skin in the texture (sRGB): light and peach. The cream shirt is too grey (green as red), the
    gold of the dagger's hilt too orange (green well under red)."""
    r = np.maximum(c[:, 0], 1e-3)
    g, b = c[:, 1] / r, c[:, 2] / r
    return (c[:, 0] > SKIN_MIN) & (g > SKIN_G[0]) & (g < SKIN_G[1]) & (b > SKIN_B[0]) & (b < SKIN_B[1]) & (c[:, 1] > c[:, 2])


def skin_report(co, colours, side, low=0.8, high=1.45):
    """Skin on one side of him (+1 his left, -1 his right) between two heights: how much, where, and
    its size along its three main directions (metres: twice the spread)."""
    s = skin_mask(colours) & (side * (co[:, 0] - BODY_X) > 0.12) & (co[:, 2] > low) & (co[:, 2] < high)
    if not s.any():
        return {'vertices': 0}
    p = co[s]
    sv = np.linalg.svd(p - p.mean(axis=0), compute_uv=False)
    return {'vertices': int(s.sum()), 'box': box(p), 'size': [round(float(v), 3) for v in sv / math.sqrt(len(p)) * 4]}


# ----------------------------------------------------------------------------- views
def views(ob, image, out, tag, target, ortho, dirs):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.film_transparent = False
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_x, sc.render.resolution_y = 520, 600
    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.16, 0.16, 0.19, 1)
    sc.world = world
    for o in [o for o in bpy.data.objects if o.type in ('CAMERA', 'LIGHT')]:
        bpy.data.objects.remove(o)
    flat = bpy.data.materials.new('flat')
    flat.use_nodes = True
    nt = flat.node_tree
    nt.nodes.clear()
    em = nt.nodes.new('ShaderNodeEmission')
    o = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(em.outputs[0], o.inputs[0])
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = image
    nt.links.new(tex.outputs['Color'], em.inputs['Color'])
    clay = bpy.data.materials.new('clay')
    clay.use_nodes = True
    clay.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.75, 0.72, 0.68, 1)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 4
    sun.rotation_euler = (math.radians(50), 0, math.radians(30))
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = ortho
    files = []
    for mode, mat in (('tex', flat), ('clay', clay)):
        ob.data.materials.clear()
        ob.data.materials.append(mat)
        for name, d in dirs.items():
            d = Vector(d).normalized()
            cam.location = Vector(target) + d * 3
            cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
            path = os.path.join(out, f'{tag}-{mode}-{name}.png')
            sc.render.filepath = path
            bpy.ops.render.render(write_still=True)
            files.append(path)
    return files


# ----------------------------------------------------------------------------- main
def audit(path, kind, out):
    rep = {'path': path, 'file': file_report(path)}
    ob = load(path)
    image, px = texture(ob)
    rep['texture'] = {'pixels': list(image.size)}
    me = ob.data
    rep['texture']['uv_cover'] = round(uv_cover(me), 3)
    rep['surface'] = weld_report(ob)
    co, tri = arrays(me)
    colours = vertex_colours(me, px)
    rep['body'] = body(co, tri)
    rep['skin_left'] = skin_report(co, colours, 1, 0.8, 1.7 if kind == 'arise' else 1.45)
    rep['skin_right'] = skin_report(co, colours, -1)
    if kind == 'standing':
        rep['left_arm'] = standing_arm(co, tri)
        target, ortho = (0.12, -0.12, 1.20), 0.62
        dirs = {'front': (0, -1, 0), 'left': (1, 0, 0), 'below-front': (0.25, -0.8, -0.55)}
    else:
        rep['left_arm'] = arise_arm(co, tri, colours)
        h = rep['left_arm'].get('hand', {}).get('centre') or (0.0, -0.9, 1.55)
        target, ortho = (h[0], h[1] + 0.25, h[2] - 0.05), 0.75
        dirs = {'front': (0, -1, 0), 'left': (1, 0, 0), 'above': (0.2, -0.3, 1)}
    rep['views'] = views(ob, image, out, kind, target, ortho, dirs)
    if kind == 'standing':
        # his right hand, round the dagger's hilt: the size a hand of his should be
        r = rep['skin_right'].get('box') or [-0.35, -0.3, 0.95, -0.25, -0.1, 1.1]
        rep['views'] += views(ob, image, out, 'right-hand', ((r[0] + r[3]) / 2, (r[1] + r[4]) / 2, (r[2] + r[5]) / 2),
                              0.45, {'front': (0, -1, 0), 'right': (-1, 0, 0)})
    return rep


def main():
    args = sys.argv[sys.argv.index('--') + 1:]
    if len(args) < 3:
        print(__doc__)
        sys.exit(2)
    out = os.path.abspath(args[0])
    os.makedirs(out, exist_ok=True)
    report = {}
    for kind, path in (('standing', args[1]), ('arise', args[2])):
        report[kind] = audit(os.path.abspath(path), kind, out)
    with open(os.path.join(out, 'audit.json'), 'w') as f:
        json.dump(report, f, indent=1)
    for kind, rep in report.items():
        print(f'\n== {kind}: {rep["path"]}')
        for key in ('file', 'texture', 'surface', 'body', 'skin_left', 'skin_right'):
            print(f'  {key}: {json.dumps(rep[key])}')
        arm = rep['left_arm']
        if kind == 'standing':
            for r in arm:
                print(f'  left arm z {r["z"]:.3f}: {r["arm"]:5s} torso to x {r["torso_x_max"]:+.3f}'
                      + (f'  arm box {r["arm_box"]} round {r["arm_round"]}' if r['arm_box'] else ''))
        else:
            for r in arm['arm_slices']:
                print(f'  arm y {r["y"]:+.3f}: {r["contours"]} loops {r["rounds"]}  {r["boxes"][:3]}')
            if 'hand' in arm:
                print(f'  hand: {json.dumps({k: v for k, v in arm["hand"].items() if k != "finger_cuts"})}')
                for c in arm['hand']['finger_cuts']:
                    print(f'    across the fingers at {c["from_centre"]:.3f} m: {c["loops"]} loops {c["rounds"]}')
    try:
        tiles = [p for rep in report.values() for p in rep['views']]
        subprocess.run(['montage', *tiles, '-tile', '5x', '-geometry', '+4+4', '-background', '#111',
                        os.path.join(out, 'audit.png')], check=True)
        print('SHEET', os.path.join(out, 'audit.png'))
    except (OSError, subprocess.CalledProcessError) as e:
        print('no sheet:', e)


main()
