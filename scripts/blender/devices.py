"""
The Projects section's devices, from two Meshy AI models (a laptop and a phone; see ATTRIBUTIONS.md):
the pictures the cards show, and the live models a device becomes when it is chosen.

  blender -b --factory-startup --python scripts/blender/devices.py -- \
      --laptop LAPTOP.glb --phone PHONE.glb --out DIR [--width 2000] [--samples 64] [--only laptop,phones,both]
  blender -b --factory-startup --python scripts/blender/devices.py -- \
      --laptop LAPTOP.glb --phone PHONE.glb --out DIR --models
  blender -b --factory-startup --python scripts/blender/devices.py -- \
      --laptop LAPTOP.glb --phone PHONE.glb --out DIR --probe

Sets: `laptop` (one laptop: a web app), `phones` (two phones: a mobile app), `both` (the laptop with a
phone in front: a product with both). Each set is framed once and drawn one device at a time, back
to front, on transparency, every screen's glass cut out (a holdout laid over it), so the page can
lift one device off its card while the others stay: DIR/<set>-<i>.png. With each, DIR/<set>-<i>-rim.png:
the device's edges (a mask the page lights in the project's colour when the device is pointed at).
DIR/devices.json, for src/assets/devices/devices.json: each set's camera (in the picture's pixels),
and for each device where its screen's corners and its outline are in the picture and where it
stands before the camera (the live model's matrix: the camera's view of it); and for each model, its
screen (corners, normal, corners' radius) and its bounds, in the live model's own coordinates
(glTF: y up).

Seen through a long lens, so the picture is near flat and the page's live model, flown from the card
to the viewer (src/app/components/projects/FocusStage.tsx), comes nearer with its perspective opening
up as it would, never wide-angle.

--models writes DIR/laptop.glb and DIR/phone.glb: the live models, reduced, with their base colour,
metal and roughness, and normal maps as WebP (pack them with scripts/models/pack-glb.mjs).

--probe writes DIR/probe-<device>.png instead: each screen straight on, unlit, which is where the
SCREENS rectangles below were measured (in the plane's own units: see screen_plane()).
"""
import argparse
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

# Each device's screen, in its screen plane (u across to the right, v up the glass, in the model's
# units), measured on the --probe renders. `rect` is the glass to cut out: the laptop's from rim to
# rim (its bezel and notch are drawn by the page), the phone's the lit screen inside its black
# bezel and a hair more (its island is drawn by the page). `radius`: the cut-out's corners, at the
# top and at the bottom. `lift`: how far in front of the glass the cut-out lies.
SCREENS = {
    'laptop': dict(match='Midnight_Laptop', rect=(-0.936, 0.937, -0.296, 0.851), radius=(0.03, 0.004), lift=0.002),
    'phone': dict(match='Pocket_Orbs', rect=(-0.4159, 0.4158, -0.9135, 0.9083), radius=(0.112, 0.112), lift=0.0015),
}

# The sets: each device placed (location, turn about the vertical in degrees, lean back in degrees,
# size), then the camera: from in front (azimuth 0), this far round to the right, this far above,
# through a lens this long (mm, on a 36 mm sensor). Long, so the picture is near flat: the page's
# live model starts from it and opens up in perspective only as it comes nearer.
# The laptop's base sits at z = -0.618; a phone stands from z = -0.951 to 0.949.
LENS = 200
SETS = {
    'laptop': dict(
        devices=[('laptop', dict(loc=(0, 0, 0), yaw=-24))],
        camera=dict(azimuth=0, elevation=17, lens=LENS),
    ),
    # The back phone made smaller, and the laptop's phone larger and further out, so the long lens
    # keeps the sizes and the overlap a nearer camera gave them.
    'phones': dict(
        devices=[
            ('phone', dict(loc=(0.58, 1.6, 0.2), yaw=-20, lean=4, scale=0.885)),
            ('phone', dict(loc=(-0.3, 0, 0), yaw=14, lean=4)),
        ],
        camera=dict(azimuth=0, elevation=8, lens=LENS),
    ),
    'both': dict(
        devices=[
            ('laptop', dict(loc=(0.22, 0.3, 0), yaw=-10)),
            ('phone', dict(loc=(-0.8, -0.7, -0.618 + 0.951 * 0.675), yaw=20, lean=5, scale=0.675)),
        ],
        camera=dict(azimuth=0, elevation=14, lens=LENS),
    ),
}

# Light: the devices are near black, so they are drawn by their edges: a soft key from the front
# left above, a faint fill, and two rims from behind in the page's blue and violet.
LIGHTS = [
    dict(name='key', at=(-2.6, -3.4, 3.0), energy=650, size=2.6, color=(1.0, 0.98, 0.96)),
    dict(name='fill', at=(3.2, -2.6, 0.4), energy=160, size=3.0, color=(0.85, 0.9, 1.0)),
    dict(name='top', at=(0.4, 0.6, 4.2), energy=420, size=5.0, color=(0.9, 0.93, 1.0)),
    dict(name='rim-blue', at=(-3.4, 2.8, 1.8), energy=900, size=1.6, color=(0.25, 0.62, 1.0)),
    dict(name='rim-violet', at=(3.4, 2.6, 2.2), energy=900, size=1.6, color=(0.6, 0.38, 1.0)),
]
# The world the metal reflects: dark below, a cool grey sky above.
WORLD = dict(below=(0.006, 0.007, 0.012), above=(0.09, 0.1, 0.15))
MARGIN = 0.02
# The camera stands this much further back than the closest fit, so the margin is inside the frame.
BACK_OFF = 1.07
EXPOSURE = 0.35
# The rim mask: the rim lights this many times stronger, alone; the mask then raised to this power.
RIM = dict(boost=4.0, gamma=1.3)
# A device's outline (where it can be pointed at): its picture's coverage above this, as a convex
# outline of at most this many corners, pushed out by this share of its size.
OUTLINE = dict(alpha=0.35, corners=18, pad=0.012)
# The live models: reduced to this many triangles, sharp where faces meet at more than `crease`
# degrees, their maps no larger than this (px).
MODELS = {
    'laptop': dict(faces=72000, crease=30, maps=dict(base=2048, normal=2048, mr=1024)),
    'phone': dict(faces=30000, crease=30, maps=dict(base=1024, normal=1024, mr=512)),
}
# Blender's axes from glTF's (y up, z toward the viewer): the live model is exported y up.
GLTF_TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def log(*a):
    print('[devices]', *a)
    sys.stdout.flush()


def parse():
    p = argparse.ArgumentParser()
    p.add_argument('--laptop', required=True)
    p.add_argument('--phone', required=True)
    p.add_argument('--out', required=True)
    p.add_argument('--width', type=int, default=2000, help='the square frame rendered before cropping')
    p.add_argument('--samples', type=int, default=64)
    p.add_argument('--only', default='')
    p.add_argument('--probe', action='store_true')
    p.add_argument('--models', action='store_true', help='export the live models instead of the pictures')
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    return p.parse_args(argv)


def import_device(path, name):
    """The model as one object, its transforms applied, its glow switched off (the page draws the screen)."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == 'MESH']
    for o in bpy.data.objects:
        o.select_set(o in meshes)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in new:
        if o != ob and o.name in bpy.data.objects:
            bpy.data.objects.remove(o)
    ob.name = name
    for mat in ob.data.materials:
        bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if bsdf:
            for link in list(mat.node_tree.links):
                if link.to_socket == bsdf.inputs['Emission Color']:
                    mat.node_tree.links.remove(link)
            bsdf.inputs['Emission Strength'].default_value = 0.0
    return ob


def screen_plane(ob, name):
    """
    The plane of the screen: the main direction of the faces that face the front (-y; the laptop's
    lid only, above its deck), and how far along it their front sheet lies. u runs across the glass
    to the right, v up it.
    """
    me = ob.data
    n = len(me.polygons)
    normals = np.empty(n * 3)
    me.polygons.foreach_get('normal', normals)
    normals = normals.reshape(-1, 3)
    centers = np.empty(n * 3)
    me.polygons.foreach_get('center', centers)
    centers = centers.reshape(-1, 3)
    areas = np.empty(n)
    me.polygons.foreach_get('area', areas)
    lo, hi = centers.min(axis=0), centers.max(axis=0)
    front = normals @ np.array([0, -1.0, 0])
    if name == 'laptop':
        cand = (front > 0.5) & (centers[:, 2] > lo[2] + 0.25 * (hi[2] - lo[2]))
    else:
        cand = front > 0.9
    nrm = (normals[cand] * areas[cand, None]).sum(axis=0)
    nrm /= np.linalg.norm(nrm)
    for _ in range(3):
        close = cand & (normals @ nrm > 0.995)
        nrm = (normals[close] * areas[close, None]).sum(axis=0)
        nrm /= np.linalg.norm(nrm)
    close = cand & (normals @ nrm > 0.995)
    depth = float((centers[close] @ nrm).max())
    u = np.cross(nrm, [0, 0, 1.0])
    u /= np.linalg.norm(u)
    if u[0] < 0:
        u = -u
    v = -np.cross(u, nrm)
    if v[2] < 0:
        v = -v
    v /= np.linalg.norm(v)
    return Vector(nrm.tolist()), depth, Vector(u.tolist()), Vector(v.tolist())


def rounded_rect(u0, u1, v0, v1, r_top, r_bottom, steps=12):
    """The outline of a rectangle with rounded corners, counter-clockwise from the bottom left."""
    pts = []
    corners = [((u0 + r_bottom, v0 + r_bottom), r_bottom, 180), ((u1 - r_bottom, v0 + r_bottom), r_bottom, 270),
               ((u1 - r_top, v1 - r_top), r_top, 0), ((u0 + r_top, v1 - r_top), r_top, 90)]
    for (cu, cv), r, start in corners:
        for i in range(steps + 1):
            a = math.radians(start + 90 * i / steps)
            pts.append((cu + r * math.cos(a), cv + r * math.sin(a)))
    return pts


def holdout_material():
    mat = bpy.data.materials.new('screen-cutout')
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    hold = nt.nodes.new('ShaderNodeHoldout')
    nt.links.new(hold.outputs[0], out.inputs['Surface'])
    return mat


def add_cutout(ob, name, mat):
    """
    The holdout over the glass, a child of the device. Returns the glass (device space): its four
    corners as the page lays its screen out (top left, top right, bottom right, bottom left), its
    plane's axes, its size and its corners' radius.
    """
    spec = SCREENS[name]
    nrm, depth, u, v = screen_plane(ob, name)
    u0, u1, v0, v1 = spec['rect']
    origin = nrm * (depth + spec['lift'])
    at = lambda a, b: origin + u * a + v * b  # noqa: E731
    me = bpy.data.meshes.new(name + '-cutout')
    bm = bmesh.new()
    verts = [bm.verts.new(at(a, b)) for a, b in rounded_rect(u0, u1, v0, v1, *spec['radius'])]
    bm.faces.new(verts)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    cut = bpy.data.objects.new(name + '-cutout', me)
    bpy.context.scene.collection.objects.link(cut)
    cut.parent = ob
    log(f'{name}: screen normal {tuple(round(x, 4) for x in nrm)} depth {depth:.4f}; glass {u1 - u0:.4f} x {v1 - v0:.4f}')
    return dict(corners=[at(u0, v1), at(u1, v1), at(u1, v0), at(u0, v0)], normal=nrm, right=u, up=v,
                size=(u1 - u0, v1 - v0), radius=spec['radius'])


def to_gltf(v, point=True):
    """A point (or a direction) of the device's, in the live model's own coordinates (y up)."""
    m = GLTF_TO_BLENDER.inverted()
    out = m @ Vector(v) if point else m.to_3x3() @ Vector(v)
    return [round(x, 5) for x in out]


def model_data(ob, cut):
    """The live model's screen and bounds, in its own coordinates."""
    co = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    gl = np.stack([co[:, 0], co[:, 2], -co[:, 1]], axis=1)
    return dict(
        screen=dict(
            corners=[to_gltf(c) for c in cut['corners']],
            normal=to_gltf(cut['normal'], False),
            right=to_gltf(cut['right'], False),
            up=to_gltf(cut['up'], False),
            size=[round(x, 5) for x in cut['size']],
            radius=list(cut['radius']),
        ),
        box=dict(min=[round(float(x), 4) for x in gl.min(axis=0)], max=[round(float(x), 4) for x in gl.max(axis=0)]),
    )


def place(ob, loc=(0, 0, 0), yaw=0.0, lean=0.0, scale=1.0):
    ob.matrix_world = (Matrix.Translation(loc) @ Matrix.Rotation(math.radians(yaw), 4, 'Z')
                       @ Matrix.Rotation(math.radians(-lean), 4, 'X') @ Matrix.Scale(scale, 4))


def setup_scene(samples):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.eevee.taa_render_samples = samples
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Base Contrast'
    sc.view_settings.exposure = EXPOSURE
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    world = bpy.data.worlds.new('world')
    sc.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes['Background']
    coords = nt.nodes.new('ShaderNodeTexCoord')
    xyz = nt.nodes.new('ShaderNodeSeparateXYZ')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(coords.outputs['Generated'], xyz.inputs[0])
    nt.links.new(xyz.outputs['Z'], ramp.inputs['Fac'])
    ramp.color_ramp.elements[0].position = 0.45
    ramp.color_ramp.elements[0].color = (*WORLD['below'], 1)
    ramp.color_ramp.elements[1].position = 0.85
    ramp.color_ramp.elements[1].color = (*WORLD['above'], 1)
    nt.links.new(ramp.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 1.0
    for spec in LIGHTS:
        data = bpy.data.lights.new(spec['name'], 'AREA')
        data.energy = spec['energy']
        data.size = spec['size']
        data.color = spec['color']
        light = bpy.data.objects.new(spec['name'], data)
        sc.collection.objects.link(light)
        light.location = spec['at']
        light.rotation_euler = (Vector((0, 0, 0)) - Vector(spec['at'])).to_track_quat('-Z', 'Y').to_euler()
    cam = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    return sc, cam


def world_points(obs, every=5):
    pts = []
    for ob in obs:
        co = np.empty(len(ob.data.vertices) * 3)
        ob.data.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)[::every]
        m = np.array(ob.matrix_world)
        pts.append(co @ m[:3, :3].T + m[:3, 3])
    return np.concatenate(pts)


def aim(sc, cam, pts, azimuth, elevation, lens):
    """The camera from (azimuth, elevation), at the distance that just fits every point."""
    cam.data.lens = lens
    cam.data.sensor_fit = 'AUTO'
    center = Vector(((pts.min(axis=0) + pts.max(axis=0)) / 2).tolist())
    az, el = math.radians(azimuth), math.radians(elevation)
    direction = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    cam.location = center + direction * 10
    cam.rotation_euler = (-direction).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    loc, _ = cam.camera_fit_coords(deps, [float(c) for c in pts.ravel()])
    cam.location = center + (loc - center) * BACK_OFF
    bpy.context.view_layer.update()


def project(sc, cam, points):
    """Points as the frame shows them: x right, y up, 0..1."""
    return [tuple(world_to_camera_view(sc, cam, Vector(p))[:2]) for p in points]


def show(ob, on):
    ob.hide_render = not on
    for child in ob.children:
        child.hide_render = not on


def read_rgba(path):
    """A picture's pixels, rows from the top, 0..1."""
    image = bpy.data.images.load(path)
    w, h = image.size
    px = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    bpy.data.images.remove(image)
    return px.reshape(h, w, 4)[::-1]


def write_mask(path, alpha):
    """White, `alpha` (rows from the top, 0..1) its coverage."""
    h, w = alpha.shape
    image = bpy.data.images.new('mask', w, h, alpha=True)
    px = np.ones((h, w, 4), dtype=np.float32)
    px[..., 3] = alpha
    image.pixels.foreach_set(px[::-1].ravel())
    image.filepath_raw = path
    image.file_format = 'PNG'
    image.save()
    bpy.data.images.remove(image)


def render_rim(sc, ob, path):
    """
    What the rim lights add to the device, made stronger and white, as a mask: white, its alpha how
    lit each edge is (its brightest at 1). The page lights it in the project's colour.
    """
    view = sc.view_settings
    bg = sc.world.node_tree.nodes['Background'].inputs['Strength']
    lights = [o for o in sc.objects if o.type == 'LIGHT']
    saved = (view.view_transform, view.look, view.exposure, bg.default_value,
             [(o.hide_render, o.data.energy, tuple(o.data.color)) for o in lights])
    for o in lights:
        rim = o.name.startswith('rim')
        o.hide_render = not rim
        if rim:
            o.data.energy *= RIM['boost']
            o.data.color = (1.0, 1.0, 1.0)
    view.view_transform, view.look, view.exposure, bg.default_value = 'Standard', 'None', 0.0, 0.0
    tmp = path[:-4] + '-light.png'
    sc.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    view.view_transform, view.look, view.exposure, bg.default_value, kept = saved
    for o, (hidden, energy, color) in zip(lights, kept):
        o.hide_render, o.data.energy, o.data.color = hidden, energy, color
    px = read_rgba(tmp)
    os.remove(tmp)
    rim = px[..., :3].max(axis=2) * px[..., 3]
    lit = rim[rim > 0.02]
    top = float(np.percentile(lit, 99.5)) if lit.size else 1.0
    write_mask(path, np.clip(rim / max(top, 1e-3), 0, 1) ** RIM['gamma'])


def convex_hull(points):
    """Andrew's monotone chain: the hull's corners, in order."""
    pts = sorted(set(map(tuple, points)))
    cross = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])  # noqa: E731
    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return np.array(lower[:-1] + upper[:-1], dtype=float)


def outline(px):
    """Where the device can be pointed at in its picture: its convex outline, shares of the picture from its top left."""
    h, w = px.shape[:2]
    mask = px[..., 3] > OUTLINE['alpha']
    rows = np.nonzero(mask.any(axis=1))[0]
    left = mask[rows].argmax(axis=1)
    right = w - mask[rows, ::-1].argmax(axis=1)
    pts = np.concatenate([np.stack([left, rows], 1), np.stack([right, rows], 1),
                          np.stack([left, rows + 1], 1), np.stack([right, rows + 1], 1)])
    hull = convex_hull(pts)
    # Fewer corners: drop the one that cuts the least off (Visvalingam), then push them all out.
    while len(hull) > OUTLINE['corners']:
        prev, nxt = np.roll(hull, 1, axis=0), np.roll(hull, -1, axis=0)
        area = np.abs((prev[:, 0] - hull[:, 0]) * (nxt[:, 1] - hull[:, 1]) - (nxt[:, 0] - hull[:, 0]) * (prev[:, 1] - hull[:, 1]))
        hull = np.delete(hull, int(area.argmin()), axis=0)
    centre = hull.mean(axis=0)
    away = hull - centre
    pad = OUTLINE['pad'] * float((hull.max(axis=0) - hull.min(axis=0)).max())
    hull = centre + away * (1 + pad / np.linalg.norm(away, axis=1, keepdims=True))
    return [[round(float(np.clip(x / w, 0, 1)), 4), round(float(np.clip(y / h, 0, 1)), 4)] for x, y in hull]


def camera_matrix(cam, ob):
    """Where the live model stands before the camera (the camera's own space: x right, y up, looking down -z)."""
    return cam.matrix_world.inverted() @ ob.matrix_world @ GLTF_TO_BLENDER


def column_major(m):
    """As three.js's Matrix4.fromArray reads it."""
    return [round(m[r][c], 6) for c in range(4) for r in range(4)]


def render_set(sc, cam, key, devices, cutouts, out, width):
    """
    One set: placed, framed and cropped to its devices, then drawn one device at a time, back to
    front, each with its rim mask; returns its camera and its devices.
    """
    spec = SETS[key]
    for ob in bpy.data.objects:
        if ob.type == 'MESH' and ob.parent is None:
            show(ob, False)
    shown = []
    for name, where in spec['devices']:
        ob = devices[name].pop(0)
        place(ob, **where)
        shown.append((name, ob))
    bpy.context.view_layer.update()
    pts = world_points([ob for _, ob in shown])
    sc.render.resolution_x = sc.render.resolution_y = width
    sc.render.resolution_percentage = 100
    aim(sc, cam, pts, **spec['camera'])
    # Crop to the devices: their outline in the frame, and a margin.
    xy = np.array(project(sc, cam, pts))
    x0, y0 = np.clip(xy.min(axis=0) - MARGIN, 0, 1)
    x1, y1 = np.clip(xy.max(axis=0) + MARGIN, 0, 1)
    sc.render.use_border = True
    sc.render.use_crop_to_border = True
    sc.render.border_min_x, sc.render.border_max_x = float(x0), float(x1)
    sc.render.border_min_y, sc.render.border_max_y = float(y0), float(y1)
    # The camera in the picture's pixels (sensor fit AUTO on a square frame: the sensor spans its width).
    f = cam.data.lens / cam.data.sensor_width * width
    pw, ph = (x1 - x0) * width, (y1 - y0) * width
    camera = dict(fx=round(f, 3), fy=round(f, 3), cx=round((0.5 - x0) * width, 3), cy=round((y1 - 0.5) * width, 3))
    # Back to front: the device whose glass is further from the camera first.
    depth = lambda ob: sum((cam.location - ob.matrix_world @ c).length for c in cutouts[ob.name]['corners']) / 4  # noqa: E731
    shown.sort(key=lambda d: -depth(d[1]))
    layers = []
    for i, (name, ob) in enumerate(shown):
        for _, other in shown:
            show(other, other is ob)
        path = os.path.join(out, f'{key}-{i}.png')
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
        px = read_rgba(path)
        h, w = px.shape[:2]
        render_rim(sc, ob, os.path.join(out, f'{key}-{i}-rim.png'))
        cut = cutouts[ob.name]
        world = [ob.matrix_world @ c for c in cut['corners']]
        flat = [((x - x0) / (x1 - x0), 1 - (y - y0) / (y1 - y0)) for x, y in project(sc, cam, world)]
        m = camera_matrix(cam, ob)
        # The live model, seen through this camera, must put its glass where the picture has it.
        err = 0.0
        for c, (fx_, fy_) in zip(cut['corners'], flat):
            p = m @ (GLTF_TO_BLENDER.inverted() @ Vector(c))
            err = max(err, abs(camera['cx'] + f * p.x / -p.z - fx_ * pw), abs(camera['cy'] - f * p.y / -p.z - fy_ * ph))
        log(f'{key}-{i}: {name}, {w} x {h}; the model\'s glass is {err:.3f} px from the picture\'s')
        layers.append(dict(kind=name, corners=[[round(x, 5), round(y, 5)] for x, y in flat], outline=outline(px),
                           model=column_major(m)))
    for _, ob in shown:
        show(ob, True)
    log(f'{key}: {w} x {h} (frame {pw:.1f} x {ph:.1f}), f {f:.1f} px')
    return dict(width=w, height=h, camera=camera, layers=layers, studio=studio(cam))


def studio(cam):
    """
    The lights and the world as this camera sees them (its own space), for the live model: each
    light where it is and what it faces, its size, its colour (linear) and its radiance (three.js's
    RectAreaLight intensity: the power over pi times its area); and the turn that takes the world's
    sky (drawn y up) into the camera's space.
    """
    to_cam = cam.matrix_world.inverted()
    lights = [dict(at=[round(x, 5) for x in to_cam @ Vector(spec['at'])], look=[round(x, 5) for x in to_cam @ Vector((0, 0, 0))],
                   size=spec['size'], color=list(spec['color']), intensity=round(spec['energy'] / (math.pi * spec['size'] ** 2), 4))
              for spec in LIGHTS]
    sky = to_cam.to_3x3() @ GLTF_TO_BLENDER.to_3x3()
    return dict(lights=lights, sky=[round(sky[r][c], 6) for c in range(3) for r in range(3)])


def probe(sc, cam, devices, out):
    """Each screen straight on, unlit, orthographic: where the SCREENS rectangles are measured."""
    for name, obs in devices.items():
        ob = obs[0]
        nrm, depth, u, v = screen_plane(ob, name)
        for mat in ob.data.materials:
            nt = mat.node_tree
            bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
            tex = next((l.from_node for l in nt.links if l.to_socket == bsdf.inputs['Base Color']), None)
            outn = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
            em = nt.nodes.new('ShaderNodeEmission')
            nt.links.new(tex.outputs['Color'], em.inputs['Color'])
            nt.links.new(em.outputs[0], outn.inputs['Surface'])
        for other in bpy.data.objects:
            if other.type == 'MESH':
                other.hide_render = other != ob
        cam.data.type = 'ORTHO'
        cam.data.ortho_scale = 2.4
        cam.location = nrm * (depth + 3)
        cam.rotation_euler = Matrix((u, v, nrm)).transposed().to_euler()
        sc.render.resolution_x, sc.render.resolution_y = 2048, 2048
        sc.render.use_border = False
        sc.render.filepath = os.path.join(out, f'probe-{name}.png')
        bpy.ops.render.render(write_still=True)
        log(f'probe {name}: u right {tuple(round(x, 4) for x in u)}, v up {tuple(round(x, 4) for x in v)}; '
            f'pixel (x, y) is u = (x / 2048 - 0.5) * 2.4, v = (0.5 - y / 2048) * 2.4')


def texture_of(mat, sockets):
    """The image feeding any of the material's `sockets`, through whatever nodes lie between."""
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    stack = [l.from_node for l in nt.links if l.to_node == bsdf and l.to_socket.name in sockets]
    while stack:
        n = stack.pop()
        if n.type == 'TEX_IMAGE':
            return n.image
        stack += [l.from_node for l in nt.links if l.to_node == n]
    return None


def export_models(a):
    """The live models: reduced, their maps made smaller, exported y up with WebP maps."""
    for name, path in (('laptop', a.laptop), ('phone', a.phone)):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        ob = import_device(path, name)
        spec = MODELS[name]
        before = len(ob.data.polygons)
        bpy.context.view_layer.objects.active = ob
        if before > spec['faces']:
            mod = ob.modifiers.new('reduce', 'DECIMATE')
            mod.ratio = spec['faces'] / before
            bpy.ops.object.modifier_apply(modifier=mod.name)
            ob.data.validate()
        # Shaded as hard-surface models are: the full model's normals, kept through the reduction,
        # are smeared across the reduced mesh's larger faces (a quarter of the laptop's triangles
        # bent 30 degrees or more), which its mirror-smooth metal shows as crumpled glints the
        # pictures do not have. So: sharp where faces meet at more than CREASE, and elsewhere each
        # corner's normal weighted by the faces' areas, so the flat parts stay flat.
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
        for poly in ob.data.polygons:
            poly.use_smooth = True
        ob.data.set_sharp_from_angle(angle=math.radians(spec['crease']))
        mod = ob.modifiers.new('shading', 'WEIGHTED_NORMAL')
        mod.mode = 'FACE_AREA'
        mod.keep_sharp = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
        mat = ob.data.materials[0]
        for key, sockets in (('base', ('Base Color',)), ('normal', ('Normal',)), ('mr', ('Metallic', 'Roughness'))):
            image = texture_of(mat, sockets)
            if image is None:
                log(f'{name}: no {key} map')
                continue
            w, h = image.size
            most = spec['maps'][key]
            if max(w, h) > most:
                image.scale(max(1, round(w * most / max(w, h))), max(1, round(h * most / max(w, h))))
            log(f'{name}: {key} map {w} x {h} -> {image.size[0]} x {image.size[1]}')
        for o in bpy.data.objects:
            o.select_set(o == ob)
        bpy.context.view_layer.objects.active = ob
        dst = os.path.join(a.out, name + '.glb')
        bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', use_selection=True, export_materials='EXPORT',
                                  export_yup=True, export_texcoords=True, export_normals=True, export_animations=False,
                                  export_vertex_color='NONE', export_image_format='WEBP', export_image_quality=84)
        log(f'{name}: {before} -> {len(ob.data.polygons)} faces -> {dst} ({os.path.getsize(dst) // 1024} KB)')


def main():
    a = parse()
    os.makedirs(a.out, exist_ok=True)
    if a.models:
        export_models(a)
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc, cam = setup_scene(a.samples)
    only = [s for s in a.only.split(',') if s] or list(SETS)
    need = {'laptop': 0, 'phone': 0}
    for key in only:
        for name, _ in SETS[key]['devices']:
            need[name] = max(need[name], sum(1 for n, _ in SETS[key]['devices'] if n == name))
    if a.probe:
        need = {'laptop': 1, 'phone': 1}
    cutout = holdout_material()
    devices = {}
    for name, path in (('laptop', a.laptop), ('phone', a.phone)):
        if not need[name]:
            continue
        if SCREENS[name]['match'] not in os.path.basename(path):
            log(f'warning: {path} is not the {SCREENS[name]["match"]} model the screen was measured on')
        first = import_device(path, name)
        obs = [first]
        for i in range(1, need[name]):
            twin = first.copy()
            twin.name = f'{name}-{i + 1}'
            sc.collection.objects.link(twin)
            obs.append(twin)
        devices[name] = obs
    if a.probe:
        probe(sc, cam, devices, a.out)
        return
    cutouts = {ob.name: add_cutout(ob, name, cutout) for name, obs in devices.items() for ob in obs}
    result = dict(sets={}, models={name: model_data(obs[0], cutouts[obs[0].name]) for name, obs in devices.items()})
    for key in only:
        pool = {name: list(obs) for name, obs in devices.items()}
        result['sets'][key] = render_set(sc, cam, key, pool, cutouts, a.out, a.width)
    with open(os.path.join(a.out, 'devices.json'), 'w') as f:
        json.dump(result, f, indent=1)
    log('wrote ' + os.path.join(a.out, 'devices.json'))


main()
