"""
Prepares any compatible textured GLB (one figure, base colour texture, no rig: a Meshy AI
generation, say) as a still figure for the hero scene, with the same steps the shipped figures
were built with, imported from their scripts rather than copied:

  wanderer.load / base_colour   weld, drop crumbs, keep only the base colour texture
  wanderer.ink                  the creases inked into COLOR_0 (full-resolution mesh)
  shadow.stand / shadow.place   the origin between the soles (or under the hem, or the torso), metres
  igris_kneel.vertex_colours    the texture under each vertex, for telling the parts apart
  wanderer.reduce               decimated to the triangle budget, UVs kept
  igris_kneel.export            one GLB, base colour as WebP
  igris.probe_eyes              the eye anchors, probed for depth
  igris_kneel.review_views, wanderer.review_wind, igris_kneel.parts_review   the previews

What is new here is only what was hand-written per figure before: the orientation, the scale to a
height, the cape and plume found by where they hang (and the plume by colour) rather than by
Igris's coordinates, and the wind's weights from them (as igris_kneel.wind_weights: further along
moves more, nothing on the ground).

Run it through scripts/models/prepare-figure.mjs, which also packs and validates the result. By hand:

  blender -b --factory-startup --python scripts/blender/prepare_figure.py -- \
      --input SOURCE.glb --out OUT_DIR --name NAME [--pose stand|kneel] [options]

Writes OUT_DIR/NAME.raw.glb (uncompressed), OUT_DIR/blender-report.json and, unless --no-review,
OUT_DIR/preview/*.png. It never writes anywhere else. Axes in this file are Blender's (z up, the
figure facing -Y); eye anchors on the command line and in the report are the website's (x to his
left, y up, z toward the viewer), in metres from the origin.
"""
import argparse, json, math, os, sys, time
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wanderer as W        # noqa: E402
import shadow as S          # noqa: E402
import igris as IG          # noqa: E402
import igris_kneel as K     # noqa: E402

AXES = {'+x': (1, 0, 0), '-x': (-1, 0, 0), '+y': (0, 1, 0), '-y': (0, -1, 0), '+z': (0, 0, 1), '-z': (0, 0, -1)}
OTHER, PALE, CAPE, PLUME = K.OTHER, K.SWORD, K.CAPE, K.PLUME   # parts_review's colours: grey, yellow, blue, red
REPORT = {}


def log(*a):
    print('FIGURE', *a, flush=True)


def parse():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    p = argparse.ArgumentParser(prog='prepare_figure.py')
    p.add_argument('--input', required=True)
    p.add_argument('--out', required=True)
    p.add_argument('--name', required=True)
    p.add_argument('--pose', choices=('stand', 'kneel'), default='stand')
    p.add_argument('--faces', type=int, default=120000, help='triangle budget')
    p.add_argument('--scale', type=float, help='metres per source unit')
    p.add_argument('--height', type=float, help='height in metres, plume included (instead of --scale)')
    p.add_argument('--up', choices=AXES, default='+z', help="the source's up, after Blender's glTF import (a normal glTF: +z)")
    p.add_argument('--forward', choices=AXES, default='-y', help="where the source faces, after import (a normal glTF: -y)")
    p.add_argument('--yaw', type=float, default=0.0, help='degrees about up, + turns him toward his left')
    p.add_argument('--origin', default='auto', help='soles | hem | torso | bounds | X,Y (source units, after orienting); auto: soles standing, torso kneeling')
    p.add_argument('--torso-band', default=None, help='lo,hi share of body height where the torso is (default 0.45,0.7 standing, 0.3,0.6 kneeling)')
    p.add_argument('--tuck-right', help='X,K,Z: pull whatever lies more than X m to his right and below Z m in toward X, to K of its reach (shortens a trailing cape)')
    p.add_argument('--tuck-left', help='X,K,Z: the same on his left')
    p.add_argument('--ink', type=float, default=0.45)
    p.add_argument('--wind', choices=('on', 'off'), default='on')
    p.add_argument('--wind-strength', type=float, default=1.0)
    p.add_argument('--plume', choices=('red', 'any', 'none'), default='red', help='how the plume is told: red (by colour, above --plume-above), any (everything above it), none')
    p.add_argument('--plume-above', type=float, default=0.6, help='share of the body height above which the plume may be')
    p.add_argument('--cape-top', type=float, default=0.82, help='share of the body height the cape hangs from (shoulders)')
    p.add_argument('--cape-behind', type=float, default=0.07, help='share of the body height behind the torso where the cape starts')
    p.add_argument('--cape-side', type=float, default=0.17, help='share of the body height beside the torso where the cape starts')
    p.add_argument('--ground-fade', default='0.04,0.3', help='metres: no wind below the first, full wind above the second')
    p.add_argument('--eye-left', help='x,y in metres (website axes) of his left eye on the front view')
    p.add_argument('--eye-right', help='x,y of his right eye')
    p.add_argument('--eye-ahead', type=float, default=0.01, help='metres the anchors sit in front of the surface')
    p.add_argument('--texture', type=int, default=1024, help='base colour texture size (px)')
    p.add_argument('--no-review', action='store_true')
    a = p.parse_args(args)
    a.input, a.out = os.path.abspath(a.input), os.path.abspath(a.out)
    if a.torso_band is None:
        a.torso_band = '0.3,0.6' if a.pose == 'kneel' else '0.45,0.7'
    a.torso_band = tuple(float(v) for v in a.torso_band.split(','))
    a.ground_fade = tuple(float(v) for v in a.ground_fade.split(','))
    if a.origin == 'auto':
        a.origin = 'torso' if a.pose == 'kneel' else 'soles'
    return a


# ----------------------------------------------------------------------------- the source
def only_base_colour(ob, image, size):
    """Drops the image nodes other than the base colour's (wanderer.base_colour unlinks them), and
    brings the texture to `size`, which is what is exported and what the parts are told by."""
    mat = ob.data.materials[0]
    for n in list(mat.node_tree.nodes):
        if n.type == 'TEX_IMAGE' and n.image != image:
            mat.node_tree.nodes.remove(n)
    for img in list(bpy.data.images):
        if img != image and img.users == 0:
            bpy.data.images.remove(img)
    src = tuple(image.size)
    if max(image.size) > size:
        image.scale(size, size)
    REPORT['texture'] = {'source': list(src), 'exported': list(image.size)}
    log('texture', src, '->', tuple(image.size))


def orient(ob, up, forward, yaw):
    u, f = np.array(AXES[up], float), np.array(AXES[forward], float)
    if abs(u @ f) > 1e-6:
        raise SystemExit(f'--up {up} and --forward {forward} must be perpendicular')
    R = Matrix(np.vstack([np.cross(u, f), -f, u]).tolist())   # u -> +Z, f -> -Y
    R = Matrix.Rotation(math.radians(yaw), 3, 'Z') @ R
    if R != Matrix.Identity(3):
        ob.data.transform(R.to_4x4())
        ob.data.update()
    REPORT['orientation'] = {'up': up, 'forward': forward, 'yaw': yaw}


def ground(ob, a):
    """Scale and origin. Returns (moved, scale): the source point moved to the origin, and metres per source unit."""
    co = K.positions(ob.data)
    span = co[:, 2].max() - co[:, 2].min()
    if a.scale:
        scale = a.scale
    elif a.height:
        scale = a.height / span
    else:
        scale = 1.0
        REPORT.setdefault('warnings', []).append('no --scale or --height: kept the source units as metres')
    if a.origin in ('soles', 'hem'):
        moved = S.stand(ob, scale, a.origin)
    else:
        low = co[:, 2].min()
        if a.origin == 'torso':
            lo, hi = a.torso_band
            band = co[(co[:, 2] > low + lo * span) & (co[:, 2] < low + hi * span)]
            at = np.median(band[:, :2], axis=0)
        elif a.origin == 'bounds':
            at = (co[:, :2].min(axis=0) + co[:, :2].max(axis=0)) / 2
        else:
            at = np.array([float(v) for v in a.origin.split(',')])
        moved = S.place(ob.data, co, np.array([at[0], at[1], low]), scale)
    REPORT['ground'] = {'origin': a.origin, 'scale': round(float(scale), 5), 'source_point': [round(float(v), 4) for v in moved]}
    return moved, scale


def tuck(ob, spec, side):
    """Shortens what trails out to one side near the ground (a cape's tail): every vertex more than X
    metres out on that side and below Z metres is pulled in toward X, to K of how far past it it
    reached; faded in over the 5 cm under Z so nothing tears. The surface keeps its shape, only
    shorter, and no hole is cut. Metres, stood; his right is -x."""
    X, k, Z = (float(v) for v in spec.split(','))
    me = ob.data
    co = K.positions(me)
    s = -1.0 if side == 'right' else 1.0
    out = s * co[:, 0] - X                       # how far past X, on that side
    t = (1 - K.smoothstep(Z - 0.05, Z, co[:, 2])) * (out > 0)
    co[:, 0] -= s * out.clip(min=0) * (1 - k) * t
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    moved = int((t > 0).sum())
    REPORT.setdefault('tuck', {})[side] = {'beyond_m': X, 'keep': k, 'below_m': Z, 'vertices': moved}
    log('tucked', side, moved, 'vertices; widest now', round(float(co[:, 0].min() if side == 'right' else co[:, 0].max()), 3))


# ----------------------------------------------------------------------------- the parts and the wind
def regions(ob, a):
    """Per vertex: PALE (steel: a blade, plate highlights; never in the wind), PLUME, CAPE or OTHER.
    The cape and the armour are often the same colour, so the cape is told by where it hangs:
    behind the torso or out beside it, below the shoulders. Metres, stood."""
    co = K.positions(ob.data)
    rgb = K.vertex_colours(ob)
    z = co[:, 2]
    pale, red = K.is_pale(rgb), K.is_red(rgb)
    H = z.max()
    if a.plume == 'red':
        plume = red & (z > a.plume_above * H)
    elif a.plume == 'any':
        plume = z > a.plume_above * H
    else:
        plume = np.zeros(len(co), bool)
    Hb = z[~plume].max() if (~plume).any() else H        # the body's height, without the plume
    lo, hi = a.torso_band
    band = (z > lo * Hb) & (z < hi * Hb) & ~pale & ~plume
    cx, cy = np.median(co[band, 0]), np.median(co[band, 1])
    dx, dy = co[:, 0] - cx, co[:, 1] - cy
    top = a.cape_top * Hb
    behind = (dy > a.cape_behind * Hb) & (z < top)
    side = (np.abs(dx) > a.cape_side * Hb) & (dy > -0.05 * Hb) & (z < top)
    cape = (behind | side) & ~pale & ~plume
    part = np.full(len(co), OTHER)
    part[pale] = PALE
    part[cape] = CAPE
    part[plume] = PLUME
    geo = {'body_height': float(Hb), 'height': float(H), 'axis': (float(cx), float(cy)), 'top': float(top)}
    return part, geo


def wind(ob, part, geo, a):
    """COLOR_0's alpha: how far the wind moves each vertex. The cape more the further it hangs below
    the shoulders or out from him, the plume more the further from where it leaves the helmet;
    smoothed over the surface, nothing of the armour, nothing on the ground."""
    me = ob.data
    co = K.positions(me)
    z = co[:, 2]
    cx, cy = geo['axis']
    Hb = geo['body_height']
    w = np.zeros(len(co))
    cape, plume = part == CAPE, part == PLUME
    if cape.any():
        down = np.clip((geo['top'] - z) / max(geo['top'], 1e-6), 0, 1)
        out = np.maximum(np.abs(co[:, 0] - cx) - a.cape_side * Hb, co[:, 1] - cy - a.cape_behind * Hb)
        out = np.clip(out / (0.4 * Hb), 0, 1)
        w[cape] = (0.2 + 0.8 * np.maximum(down, out))[cape]
    if plume.any():
        pz = z[plume]
        root = co[plume][pz < pz.min() + 0.1 * (pz.max() - pz.min())].mean(axis=0)
        d = np.linalg.norm(co - root, axis=1)
        w[plume] = (0.1 + 0.9 * np.clip(d / d[plume].max(), 0, 1))[plume]
    ed = K.edges(me)
    for _ in range(3):
        s = np.zeros(len(w))
        cnt = np.zeros(len(w))
        np.add.at(s, ed[:, 0], w[ed[:, 1]])
        np.add.at(s, ed[:, 1], w[ed[:, 0]])
        np.add.at(cnt, ed[:, 0], 1)
        np.add.at(cnt, ed[:, 1], 1)
        w = 0.5 * w + 0.5 * s / np.maximum(cnt, 1)
    w *= cape | plume
    w *= K.smoothstep(a.ground_fade[0], a.ground_fade[1], z)
    w = np.clip(w * a.wind_strength, 0, 1)
    col = me.color_attributes['Col']
    rgba = np.empty(len(col.data) * 4)
    col.data.foreach_get('color', rgba)
    rgba = rgba.reshape(-1, 4)
    rgba[:, 3] = w
    col.data.foreach_set('color', rgba.ravel())
    me.color_attributes.active_color = col
    REPORT['wind'] = {'cape_vertices': int(cape.sum()), 'plume_vertices': int(plume.sum()),
                      'in_wind': int((w > 0.3).sum()), 'of': len(w)}
    log('wind', REPORT['wind'])


def no_wind(ob):
    col = ob.data.color_attributes['Col']
    rgba = np.empty(len(col.data) * 4)
    col.data.foreach_get('color', rgba)
    rgba[3::4] = 0.0
    col.data.foreach_set('color', rgba)
    REPORT['wind'] = {'in_wind': 0, 'of': len(col.data)}


# ----------------------------------------------------------------------------- the eyes
def head_estimate(ob, part):
    """A first guess at the eyes, only to start from: the front of the head, a little below the top
    of the body (not the plume). Check it on preview/eyes.png and pass --eye-left/--eye-right."""
    co = K.positions(ob.data)
    z = co[:, 2]
    plume = part == PLUME
    if plume.any():
        # Where the plume leaves the helmet: its lowest strands near the body's axis are the crown.
        pz = z[plume]
        root = co[plume][pz < pz.min() + 0.1 * (pz.max() - pz.min())]
        crown = float(np.median(root[:, 2]))
        x = float(np.median(root[:, 0]))
    else:
        keep = (part == OTHER)
        crown = float(z[keep].max())
        x = float(np.median(co[keep & (z > crown - 0.1 * crown), 0]))
    ez = crown - 0.11   # a helmet's eyes are about this far under its crown
    return {'left': (x + 0.025, ez), 'right': (x - 0.025, ez)}


def eyes(ob, part, a):
    given = a.eye_left and a.eye_right
    if given:
        points = {'left': tuple(float(v) for v in a.eye_left.split(',')),
                  'right': tuple(float(v) for v in a.eye_right.split(','))}
    else:
        points = head_estimate(ob, part)
    out = IG.probe_eyes(ob, points, a.eye_ahead)
    REPORT['eyes'] = out
    REPORT['eyes_source'] = 'given' if given else 'estimate'
    log('EYES', out, '(given)' if given else '(estimate: check preview/eyes.png)')
    return out


def eyes_preview(ob, eyes_at, out):
    """The head from in front, orthographic, with a grid every 5 cm (brighter every 10 cm, the
    origin's vertical in cyan) and the anchors as magenta dots: read eye positions off it."""
    sc = bpy.context.scene
    co = K.positions(ob.data)
    ys = [e[1] for e in eyes_at.values()]
    cz = float(np.mean(ys))
    cx = float(np.mean([e[0] for e in eyes_at.values()]))
    span = 0.6
    markers = []
    m, _, em = W.emission_material('eyemark')
    em.inputs['Color'].default_value = (1, 0, 1, 1)
    em.inputs['Strength'].default_value = 4
    for e in eyes_at.values():
        depth = e[2] if e[2] is not None else -co[:, 1].min()
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.008, location=(e[0], -depth - 0.02, e[1]))
        s = bpy.context.active_object
        s.data.materials.append(m)
        markers.append(s)
    cam = bpy.data.objects.new('eyecam', bpy.data.cameras.new('eyecam'))
    sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = span
    cam.location = (cx, -10, cz)
    cam.rotation_euler = (math.radians(90), 0, 0)
    keep = sc.camera
    sc.camera = cam
    px = 900
    sc.render.resolution_x = sc.render.resolution_y = px
    path = os.path.join(out, 'eyes.png')
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    sc.camera = keep
    for s in markers:
        bpy.data.objects.remove(s)
    # The grid, drawn into the image: x0..x1, z0..z1 in metres across its pixels.
    img = bpy.data.images.load(path)
    a = np.array(img.pixels[:], dtype=np.float32).reshape(px, px, 4)   # rows bottom to top
    x0, z0 = cx - span / 2, cz - span / 2
    per = px / span
    for k in range(int(math.floor(x0 / 0.05)), int(math.ceil((x0 + span) / 0.05)) + 1):
        v = k * 0.05
        c = int(round((v - x0) * per))
        if 0 <= c < px:
            colour = (0.2, 1, 1, 1) if k == 0 else ((0.9, 0.9, 0.9, 1) if k % 2 == 0 else (0.45, 0.45, 0.5, 1))
            a[:, c] = a[:, c] * 0.3 + np.array(colour) * 0.7
    for k in range(int(math.floor(z0 / 0.05)), int(math.ceil((z0 + span) / 0.05)) + 1):
        v = k * 0.05
        r = int(round((v - z0) * per))
        if 0 <= r < px:
            colour = (0.9, 0.9, 0.9, 1) if k % 2 == 0 else (0.45, 0.45, 0.5, 1)
            a[r, :] = a[r, :] * 0.3 + np.array(colour) * 0.7
    img.pixels[:] = a.ravel()
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    REPORT['eyes_preview'] = {'file': 'preview/eyes.png', 'x_range_m': [round(x0, 3), round(x0 + span, 3)],
                              'y_range_m': [round(z0, 3), round(z0 + span, 3)], 'grid_m': 0.05,
                              'note': 'bright lines every 0.10 m; cyan is x = 0; magenta dots are the anchors'}


# ----------------------------------------------------------------------------- previews
def contact_sheet(out, names, path, cell=420):
    tiles = []
    for n in names:
        p = os.path.join(out, n)
        if not os.path.exists(p):
            continue
        img = bpy.data.images.load(p)
        w, h = img.size
        a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
        step = max(1, int(math.ceil(max(w, h) / cell)))
        a = a[::step, ::step]
        t = np.zeros((cell, cell, 4), np.float32)
        t[..., :3] = (0.16, 0.16, 0.19)
        t[..., 3] = 1
        hh, ww = min(cell, a.shape[0]), min(cell, a.shape[1])
        al = a[:hh, :ww, 3:4]
        t[:hh, :ww, :3] = a[:hh, :ww, :3] * al + t[:hh, :ww, :3] * (1 - al)
        tiles.append(t)
        bpy.data.images.remove(img)
    if not tiles:
        return
    cols = 4
    rows = int(math.ceil(len(tiles) / cols))
    sheet = np.zeros((rows * cell, cols * cell, 4), np.float32)
    sheet[..., 3] = 1
    for i, t in enumerate(tiles):
        r = rows - 1 - i // cols   # Blender's rows run bottom to top
        sheet[r * cell:(r + 1) * cell, (i % cols) * cell:(i % cols + 1) * cell] = t
    img = bpy.data.images.new('sheet', cols * cell, rows * cell, alpha=True)
    img.pixels[:] = sheet.ravel()
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()


def stats(ob):
    co = K.positions(ob.data)
    lo, hi = co.min(axis=0), co.max(axis=0)
    # In the website's axes: x, y = z, z = -y.
    return {'vertices': len(co), 'triangles': len(ob.data.polygons),
            'bounds_m': {'x': [round(float(lo[0]), 3), round(float(hi[0]), 3)], 'y': [round(float(lo[2]), 3), round(float(hi[2]), 3)],
                         'z': [round(float(-hi[1]), 3), round(float(-lo[1]), 3)]}}


# ----------------------------------------------------------------------------- run
def main():
    a = parse()
    t0 = time.time()
    os.makedirs(a.out, exist_ok=True)
    REPORT.update({'name': a.name, 'pose': a.pose, 'input': a.input, 'blender': bpy.app.version_string,
                   'args': {k: v for k, v in vars(a).items() if k not in ('input', 'out')}})
    ob = W.load(a.input, a.name)
    REPORT['source'] = {'vertices': len(ob.data.vertices), 'triangles_after_weld': len(ob.data.polygons)}
    image = W.base_colour(ob, a.name)
    only_base_colour(ob, image, a.texture)
    orient(ob, a.up, a.forward, a.yaw)
    W.ink(ob, a.ink)
    moved, scale = ground(ob, a)
    for side in ('right', 'left'):
        spec = getattr(a, 'tuck_' + side)
        if spec:
            tuck(ob, spec, side)
    part, geo = regions(ob, a)
    REPORT['parts'] = {'body_height_m': round(geo['body_height'], 3), 'height_m': round(geo['height'], 3),
                       'torso_axis_m': [round(v, 3) for v in geo['axis']],
                       'counts': {n: int((part == k).sum()) for n, k in (('pale', PALE), ('cape', CAPE), ('plume', PLUME), ('other', OTHER))}}
    if a.wind == 'on':
        wind(ob, part, geo, a)
    else:
        no_wind(ob)
    W.reduce(ob, a.faces)
    REPORT['output'] = stats(ob)
    raw = os.path.join(a.out, a.name + '.raw.glb')
    K.export(ob, raw)
    part, _ = regions(ob, a)   # again, on the reduced mesh, for the eyes and the previews
    eye = eyes(ob, part, a)
    REPORT['files'] = {'raw': os.path.basename(raw)}
    if not a.no_review:
        prev = os.path.join(a.out, 'preview')
        K.review_views(ob, image, prev)       # front, back, left, right, threequarter in the site's look
        eyes_preview(ob, eye, prev)
        W.review_wind(ob, prev)               # wind-*.png: white where the wind moves him
        K.parts_review(ob, part, prev)        # PARTS_*.png: yellow steel, blue cape, red plume
        contact_sheet(prev, ['front.png', 'threequarter.png', 'left.png', 'back.png', 'wind-front.png', 'wind-left.png',
                             'PARTS_front.png', 'eyes.png'], os.path.join(prev, 'sheet.png'))
        REPORT['files']['preview'] = sorted(os.listdir(prev))
    REPORT['seconds'] = round(time.time() - t0, 1)
    with open(os.path.join(a.out, 'blender-report.json'), 'w') as f:
        json.dump(REPORT, f, indent=2)
    log('report', os.path.join(a.out, 'blender-report.json'))
    sys.stdout.flush()
    os._exit(0)   # Blender can take minutes to free a mesh this size on the way out


if __name__ == '__main__':
    main()
