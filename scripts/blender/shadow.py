"""
The shadow army's soldiers after Igris, from Meshy AI generations (see ATTRIBUTIONS.md): one fused
textured mesh each (base colour, normal and roughness maps), no rig. Each takes Igris's steps
(igris.py, wanderer.py): weld and drop crumbs, ink the creases into COLOR_0, stand him with the point
between his soles at the origin facing -Y, scale. Then, from the full-resolution mesh:

  - his picture for the Skills section's card (SHADOWS[name]['card']): straight on, feet on the
    bottom edge, transparent, in the website's cel look with the armour's edges glowing and a soft
    bloom, as the cards' painted soldiers are;
  - his portrait for the System's window, square and transparent.

And, reduced to `faces` triangles with only the base colour texture (1024² WebP), the model the
card shows live (src/app/components/army/SoldierModel.tsx), to be packed with
scripts/models/pack-glb.mjs: COLOR_0 is the inked creases, and its alpha where his edges are lit.

  blender -b --factory-startup --python scripts/blender/shadow.py -- NAME path/to/generation.glb OUT_DIR [review|model]

NAME is a key of SHADOWS. Writes OUT_DIR/NAME-card.png (and the two renders it is bloomed from),
OUT_DIR/NAME-portrait.png and OUT_DIR/NAME.glb; `review` adds four views in the
website's look to OUT_DIR/review/, and `model` writes NAME.glb alone. Coordinates in SHADOWS are
the source model's own: about 1.9 tall, centred on the origin, z up, facing -y.
"""
import bpy, math, os, sys
import numpy as np
from mathutils import Vector

sys.dont_write_bytecode = True   # no __pycache__ beside the scripts
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wanderer as W   # noqa: E402  (its steps; it runs nothing on import)

SHADOWS = {
    # Four wings, a crest on his helm, a tattered skirt: the commander of the "Frontend Engineering"
    # card (src/data/shadowArmy.ts, soldier 1), whose painting the generation was made from.
    'sovereign': {
        'faces': 50000,               # the card shows him about 300 px tall
        'ink': 0.45,
        'scale': 1.2,                  # metres per source unit: as tall as Igris
        'card': {
            'yaw': 0.0,                # degrees, turned to his left (the viewer's right)
            'body': 0.32,              # the lit side: the texture times this (the paintings' armour is near black)
            'shade': (0.06, 0.05, 0.13),   # the side away from the light: the texture times this
            # Where the texture is this light (linear luminance) it glows, by this much: its lightest
            # purple (the wings and cape, mostly), and the emblem and visor.
            'lift': ((0.05, 0.1), 0.45),
            'bright': ((0.10, 0.25), 1.8),
            'edge': (0.86, 0.76, 1.0), # the armour's sharp edges, lit like the paintings' lines
            'edge_strength': 1.3,
            'bloom': (1.0, 0.8),       # the glow around what is lit: tight, then wide (screened)
            'rim': (0.55, 0.38, 1.0),  # a thin line of light along his outline
            'rim_at': (0.86, 0.95),    # how side-on a surface must be to catch it (layer weight, facing)
            'rim_strength': 0.6,
        },
        'portrait': {'look': (0.05, 0.66), 'distance': 1.9},   # (x, z) on the front view: above his visor
    },
    # Hooded and masked, a collar of skulls, veins of fire down his robe, and the robe trailing into
    # tendrils of shadow: the "Performance & Scalability" card (soldier 5). He has no feet: he floats.
    'archmage': {
        'faces': 50000,
        'ink': 0.45,
        'scale': 1.2,
        'ground': 'hem',               # no soles: the point under the middle of his robe's hem
        'card': {
            'yaw': 0.0,
            'body': 0.32,
            'shade': (0.06, 0.05, 0.13),
            'lift': ((0.035, 0.07), 0.5),  # the lighter purple of his robe's folds and tendrils
            'bright': ((0.08, 0.3), 0.8),  # the veins, the mask, his hands and the collar of skulls: kept
                                           # below white, so the veins stay fire and the mask red
            'edge': (0.62, 0.45, 1.0),     # dimmer and more violet: his veins are ridges too
            'edge_strength': 0.7,
            'bloom': (0.7, 0.55),
            'rim': (0.55, 0.38, 1.0),
            'rim_at': (0.86, 0.95),
            'rim_strength': 0.6,
        },
        'portrait': {'look': (0.0, 0.72), 'distance': 1.7},   # his mask
    },
    # The Frostfire Warlord: horned, in navy plate lined with blue, a great shield bearing a pale
    # sigil of frost on his right arm and a mace in his left: the "System Architecture" card
    # (soldier 4), whose painting the generation was made from. His frost is pale already: lifted, it
    # goes white, so only his blue lines glow.
    'warlord': {
        'faces': 50000,
        'ink': 0.45,
        'scale': 1.2,
        'card': {
            'yaw': 0.0,
            'body': 0.36,
            'shade': (0.04, 0.05, 0.14),
            'lift': ((0.05, 0.2), 0.28),
            'bright': None,
            'edge': (0.55, 0.85, 1.0),
            'edge_strength': 1.2,
            'bloom': (0.6, 0.45),
            'rim': (0.35, 0.6, 1.0),
            'rim_at': (0.86, 0.95),
            'rim_strength': 0.9,
        },
        'portrait': {'look': (-0.03, 0.62), 'distance': 1.8},   # his helm, between the horns
    },
    # The Frostfang Colossus: a great bear standing upright, black fur veined with blue, ice
    # crystals over his forearms and fists, and a pale crest of frost-flame over his head and
    # shoulders. The sixth card, "AI Engineering". Cooler than the others' violet: his lines are cyan.
    'colossus': {
        'faces': 50000,
        'ink': 0.45,
        'scale': 1.2,
        'card': {
            'yaw': 0.0,
            'body': 0.44,
            'shade': (0.04, 0.05, 0.14),
            'lift': ((0.02, 0.1), 0.35),   # the blue veins in his fur, and his crystals
            'bright': None,                # his crest and scar are pale already: lifted, they go white
            'edge': (0.55, 0.85, 1.0),
            'edge_strength': 1.2,
            'bloom': (0.6, 0.45),
            'rim': (0.35, 0.6, 1.0),
            'rim_at': (0.86, 0.95),
            'rim_strength': 0.9,
        },
        'portrait': {'look': (0.1, 0.65), 'distance': 1.7},   # his head
    },
    # The Crimson Winged Reaper: horned and spined, in dark plate lined with crimson, red eyes, and
    # four long wings like an insect's, hovering with his toes pointed down: the "Mobile Engineering"
    # card (soldier 2). His crimson is darker than his plate, so no band of the texture can lift it
    # alone: his edges and rim are drawn in it instead, his shadow side is wine rather than violet,
    # and his wings, the lightest of him, glow. His wings make him wider than a card's box: it shows
    # him at about 70% of its height.
    'reaper': {
        'faces': 50000,
        'ink': 0.45,
        'scale': 1.2,
        'card': {
            'yaw': 0.0,
            'body': 0.28,
            'shade': (0.07, 0.03, 0.08),
            'lift': ((0.08, 0.22), 0.8),   # his wings, and the bone of his horns and claws
            'bright': None,
            'edge': (1.0, 0.1, 0.16),
            'edge_strength': 1.8,
            'bloom': (0.9, 0.7),
            'rim': (1.0, 0.15, 0.25),
            'rim_at': (0.86, 0.95),
            'rim_strength': 1.0,
        },
        'portrait': {'look': (0.03, 0.47), 'distance': 2.0},   # his eyes, and the horns over them
    },
    # The Voidflame Titan: a giant standing tall in black plate edged like scales, a pale horned skull
    # for a face with red eyes, under a crown of violet fire, more of it streaming from his shoulders
    # and forearms, and a lavender glow through his chest: the "Testing & Quality" card (soldier 7),
    # and its summon in the hero. Half his texture is that violet: only its lighter half is lifted, so
    # the fire glows and the plate between stays dark.
    'voidflame': {
        'faces': 50000,
        'ink': 0.45,
        'scale': 1.2,
        'card': {
            'yaw': 0.0,
            'body': 0.3,
            'shade': (0.06, 0.05, 0.13),
            'lift': ((0.15, 0.45), 0.3),   # his fire and his chest
            'bright': None,                # his skull is pale already: lifted, it goes white
            'edge': (0.75, 0.6, 1.0),
            'edge_strength': 0.9,
            'bloom': (0.6, 0.45),
            'rim': (0.55, 0.38, 1.0),
            'rim_at': (0.86, 0.95),
            'rim_strength': 0.6,
        },
        'portrait': {'look': (0.0, 0.69), 'distance': 1.7},   # his skull, under the fire
    },
    # The Azure Shadow Knight: a knight in near-black plate veined with blue light, a horned helm with
    # a long red plume streaming to his left, and a tattered cape spread behind him like wings: the
    # "Backend & APIs" card (soldier 3), whose summon in the hero is Igris, as the knight on its first
    # painting was. His texture's red (the plume) is lifted only a little, so it stays a deep red
    # rather than burning pink, and its brightest blue, the light in his chest and visor, glows.
    'knight': {
        'faces': 50000,
        'ink': 0.45,
        'scale': 1.2,
        'card': {
            'yaw': 0.0,
            'body': 0.32,
            'shade': (0.04, 0.05, 0.14),
            'lift': ((0.1, 0.2), 0.3),     # his plume (and the lightest of his plate)
            'bright': ((0.2, 0.35), 1.2),  # the light in his chest and visor
            'edge': (0.55, 0.85, 1.0),
            'edge_strength': 1.2,
            'bloom': (0.9, 0.7),
            'rim': (0.35, 0.6, 1.0),
            'rim_at': (0.86, 0.95),
            'rim_strength': 0.9,
        },
        'portrait': {'look': (0.0, 0.7), 'distance': 1.8},
    },
}

CARD_HEIGHT = 900            # px, as the cards' other pictures
CARD_MAX_ASPECT = 0.86       # width / height of a card's picture box on a wide screen
CARD_FOV = 14.0              # degrees: a long lens, near flat like the paintings
RIDGE = (0.06, 0.2)          # how sharp an edge must be to glow (see wanderer.creases: < 0 on a ridge)
RIDGE_RINGS = 2              # rings of vertices each edge's line is widened and smoothed over
BLOOM_PX = (4, 18)           # the bloom's two radii, in pixels of the card


def log(*a):
    print('SHADOW', *a, flush=True)


def positions(me):
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


HEM = 0.3                    # for a shadow who floats: the lowest share of his height that is his hem


def stand(ob, scale, ground='soles'):
    """The point between his soles to the origin, then scaled to metres. The soles are what lies
    within 8 cm of his lowest point, parted into his two feet at the widest gap across (one heel may
    stand a little higher than the other); the point is midway between them, at the lowest. With
    ground='hem' (he floats), it is under the middle of him (across: his tendrils trail to one side,
    so not the middle of the hem) and the middle of his lower HEM (front to back), at the lowest.
    Returns the source point moved to the origin."""
    me = ob.data
    co = positions(me)
    low = co[:, 2].min()
    if ground == 'hem':
        hem = co[co[:, 2] < low + HEM * (co[:, 2].max() - low)]
        mid_x = (co[:, 0].min() + co[:, 0].max()) / 2
        log('hem from', len(hem), 'vertices, x', hem[:, 0].min().round(3), hem[:, 0].max().round(3), '| middle x', mid_x.round(3))
        return place(me, co, np.array([mid_x, hem[:, 1].mean(), low]), scale)
    band = co[co[:, 2] < low + 0.08]
    xs = np.sort(band[:, 0])
    gaps = np.diff(xs)
    i = int(gaps.argmax()) if len(gaps) else 0
    if len(gaps) and gaps[i] > 0.05:
        split = (xs[i] + xs[i + 1]) / 2
        feet = [band[band[:, 0] < split], band[band[:, 0] >= split]]
    else:
        feet = [band]
    for f in feet:
        log('foot at x', f[:, 0].mean().round(3), 'y', f[:, 1].mean().round(3), 'lowest', f[:, 2].min().round(3),
            'from', len(f), 'vertices')
    mid = np.mean([f[:, :2].mean(axis=0) for f in feet], axis=0)
    return place(me, co, np.array([mid[0], mid[1], low]), scale)


def place(me, co, moved, scale):
    """`moved` to the origin, then scaled to metres."""
    co = (co - moved) * scale
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    lo, hi = co.min(axis=0), co.max(axis=0)
    log('origin at', moved.round(3), '(source units) | metres x', lo[0].round(3), hi[0].round(3),
        'y', lo[1].round(3), hi[1].round(3), 'height', hi[2].round(3))
    return moved


def ridges(ob):
    """COLOR_0's alpha, for the pictures only: how much each vertex lies on a sharp outward edge of
    the armour, where the cards' paintings draw a line of light."""
    me = ob.data
    co, no, ed = W.arrays(me)
    curv = -W.creases(co, no, ed)
    for _ in range(RIDGE_RINGS):   # widened and smoothed, so a line is drawn rather than dotted
        s = np.zeros(len(co))
        cnt = np.zeros(len(co))
        np.add.at(s, ed[:, 0], curv[ed[:, 1]])
        np.add.at(s, ed[:, 1], curv[ed[:, 0]])
        np.add.at(cnt, ed[:, 0], 1)
        np.add.at(cnt, ed[:, 1], 1)
        curv = 0.5 * curv + 0.5 * s / np.maximum(cnt, 1)
    glow = W.smoothstep(RIDGE[0], RIDGE[1], curv)
    col = me.color_attributes['Col']
    rgba = np.empty(len(co) * 4)
    col.data.foreach_get('color', rgba)
    rgba = rgba.reshape(-1, 4)
    rgba[:, 3] = glow
    col.data.foreach_set('color', rgba.ravel())
    log('ridges', int((glow > 0.5).sum()), 'of', len(co), 'vertices glow')


def shadow_look(ob, image, look):
    """The cards' look, in the website's cel manner: the texture times the inked creases, darkened
    to near black with one hard step to a deep violet shadow (as wanderer.setup_look, whose scene,
    light and ink outline this keeps); the texture's light parts glowing, the armour's sharp edges
    lit (COLOR_0's alpha, from ridges()), and a thin rim of light along his outline. Returns the
    cel step, whose colours card() turns black to render the glowing parts alone."""
    W.setup_look(ob, image)
    mat = bpy.data.materials.new('shadow')
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    node = nt.nodes.new
    link = nt.links.new

    def mix(blend, a, b, factor=1.0):
        m = node('ShaderNodeMix')
        m.data_type = 'RGBA'
        m.blend_type = blend
        if isinstance(factor, float):
            m.inputs[0].default_value = factor
        else:
            link(factor, m.inputs[0])
        for socket, value in ((m.inputs[6], a), (m.inputs[7], b)):
            if isinstance(value, tuple):
                socket.default_value = (*value, 1)
            else:
                link(value, socket)
        return m.outputs[2]

    def smooth(value, lo_hi, scale):
        r = node('ShaderNodeMapRange')
        r.interpolation_type = 'SMOOTHSTEP'
        link(value, r.inputs[0])
        r.inputs[1].default_value, r.inputs[2].default_value = lo_hi
        r.inputs[4].default_value = scale
        return r.outputs[0]

    tex = node('ShaderNodeTexImage')
    tex.image = image
    attr = node('ShaderNodeAttribute')
    attr.attribute_name = 'Col'
    base = mix('MULTIPLY', tex.outputs['Color'], attr.outputs['Color'])

    diff = node('ShaderNodeBsdfDiffuse')
    s2r = node('ShaderNodeShaderToRGB')
    step = node('ShaderNodeValToRGB')
    step.color_ramp.interpolation = 'CONSTANT'
    step.color_ramp.elements[0].color = (*look['shade'], 1)
    step.color_ramp.elements[1].position = 0.22
    step.color_ramp.elements[1].color = (look['body'],) * 3 + (1,)
    link(diff.outputs[0], s2r.inputs[0])
    link(s2r.outputs[0], step.inputs[0])
    colour = mix('MULTIPLY', base, step.outputs[0])

    bw = node('ShaderNodeRGBToBW')
    link(tex.outputs['Color'], bw.inputs[0])
    for term in (look['lift'], look['bright']):
        if term:
            band, strength = term
            colour = mix('ADD', colour, tex.outputs['Color'], smooth(bw.outputs[0], band, strength))

    edge = node('ShaderNodeMath')
    edge.operation = 'MULTIPLY'
    link(attr.outputs['Alpha'], edge.inputs[0])
    edge.inputs[1].default_value = look['edge_strength']
    colour = mix('ADD', colour, look['edge'], edge.outputs[0])

    facing = node('ShaderNodeLayerWeight')
    facing.inputs['Blend'].default_value = 0.5
    colour = mix('ADD', colour, look['rim'], smooth(facing.outputs['Facing'], look['rim_at'], look['rim_strength']))

    em = node('ShaderNodeEmission')
    out = node('ShaderNodeOutputMaterial')
    link(colour, em.inputs['Color'])
    link(em.outputs[0], out.inputs[0])
    ob.data.materials[0] = mat
    return step


def camera(name):
    sc = bpy.context.scene
    cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
    sc.collection.objects.link(cam)
    sc.camera = cam
    return cam


def card(ob, look, step, out, name):
    """Straight on (turned by look['yaw']) from mid-height through a long lens, framed to his
    outline with his feet on the bottom edge; then bloomed (shoot()) into OUT/NAME-card.png."""
    sc = bpy.context.scene
    co = positions(ob.data)
    lo, hi = co.min(axis=0), co.max(axis=0)
    c = (lo + hi) / 2
    yaw = math.radians(look['yaw'])
    fwd = Vector((-math.sin(yaw), math.cos(yaw), 0.0))   # from the camera toward him: he faces -y
    right = fwd.cross(Vector((0, 0, 1))).normalized()
    up = right.cross(fwd)
    dist = (hi[2] - lo[2]) / 2 / math.tan(math.radians(CARD_FOV / 2)) * 1.1
    eye = Vector(c) - fwd * dist
    v = co - np.array(eye)
    depth = v @ np.array(fwd)
    sx, sy = (v @ np.array(right)) / depth, (v @ np.array(up)) / depth
    h = sy.max() - sy.min()
    x0, x1 = sx.min() - 0.015 * h, sx.max() + 0.015 * h
    y0, y1 = sy.min(), sy.max() + 0.02 * h   # the soles on the bottom edge: the pool's surface
    h = y1 - y0
    if (x1 - x0) / h > CARD_MAX_ASPECT:   # wider than the card's box: the page will shrink him to fit its width
        log('wider than a card by', round((x1 - x0) / h / CARD_MAX_ASPECT, 3))
    w = x1 - x0
    cam = camera('card')
    cam.location = eye
    cam.rotation_euler = fwd.to_track_quat('-Z', 'Y').to_euler()
    cam.data.sensor_fit = 'VERTICAL'
    cam.data.angle_y = 2 * math.atan(h / 2)
    cam.data.shift_x = (x0 + x1) / 2 / h
    cam.data.shift_y = (y0 + y1) / 2 / h
    sc.render.resolution_x, sc.render.resolution_y = round(CARD_HEIGHT * w / h), CARD_HEIGHT
    sc.render.resolution_percentage = 100
    shoot(step, look['bloom'], os.path.join(out, name + '-card.png'))


def shoot(step, strength, path):
    """Renders through the scene's camera to PATH-raw.png, then the glowing parts alone (the cel
    step's colours black, so only what is lit is left) to PATH-glow.png, and blooms one with the
    other into PATH."""
    sc = bpy.context.scene
    stem = os.path.splitext(path)[0]
    raw, glow = stem + '-raw.png', stem + '-glow.png'
    sc.render.filepath = raw
    bpy.ops.render.render(write_still=True)
    keep = [tuple(e.color) for e in step.color_ramp.elements]
    for e in step.color_ramp.elements:
        e.color = (0, 0, 0, 1)
    sc.render.filepath = glow
    bpy.ops.render.render(write_still=True)
    for e, c in zip(step.color_ramp.elements, keep):
        e.color = c
    bloom(raw, glow, path, strength)


def pixels(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(h, w, 4)


def box_blur(img, r, axis):
    pad = [(0, 0)] * img.ndim
    pad[axis] = (r + 1, r)
    c = np.cumsum(np.pad(img, pad), axis=axis)
    n = img.shape[axis]
    return (np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis) - np.take(c, np.arange(n), axis=axis)) / (2 * r + 1)


def blur(img, r):
    """Near Gaussian: three box blurs each way."""
    for axis in (0, 1):
        for _ in range(3):
            img = box_blur(img, r, axis)
    return img


def bloom(raw, glow, path, strength):
    """The render with the glowing parts' light spread around them (BLOOM_PX, at `strength`),
    screened over it (so what is already bright keeps its detail rather than burning to white): the
    light also falls past his outline, where it becomes part of the picture (its alpha is the
    light's brightness there)."""
    base = pixels(raw)
    lit = pixels(glow)
    a = base[..., 3:4]
    lit_rgb = lit[..., :3] * lit[..., 3:4]
    light = np.clip(sum(blur(lit_rgb, r) * k for r, k in zip(BLOOM_PX, strength)), 0, 1)
    under = base[..., :3] * a
    rgb = under + light * (1 - under)
    halo = np.clip(light.max(axis=2, keepdims=True), 0, 1)
    alpha = np.clip(a + halo * (1 - a), 0, 1)
    out = np.concatenate([np.clip(rgb / np.maximum(alpha, 1e-4), 0, 1), alpha], axis=2)
    h, w = out.shape[:2]
    img = bpy.data.images.new('bloomed', w, h, alpha=True)
    img.pixels.foreach_set(out.astype(np.float32).ravel())
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    log('wrote', path, f'{w}x{h}')


def portrait(ob, spec, scale, moved, step, bloom_strength, path):
    """His head from in front and a little to his right, square, bloomed as the card is: as Igris's
    portrait (igris_kneel.py), from far enough back for a crest or horns (spec['distance'], metres)."""
    sc = bpy.context.scene
    x, z = spec['look']
    look = Vector(((x - moved[0]) * scale, 0.0, (z - moved[2]) * scale))
    co = positions(ob.data)
    near = co[(np.abs(co[:, 0] - look.x) < 0.08) & (np.abs(co[:, 2] - look.z) < 0.08)]
    if len(near):
        look.y = float(near[:, 1].mean())
    cam = camera('portrait')
    cam.data.lens = 85
    at = look + Vector((-0.55, -1.25, 0.18)).normalized() * spec['distance']
    cam.location = at
    cam.rotation_euler = (look - at).to_track_quat('-Z', 'Y').to_euler()
    sc.render.resolution_x = sc.render.resolution_y = 640
    sc.render.resolution_percentage = 100
    shoot(step, bloom_strength, path)


def web_model(ob, material, image, faces, path):
    """Back to the base colour material, no outline; reduced; the texture to 1024². COLOR_0 keeps
    the inked creases and, in its alpha, the lit edges (ridges()), for the card's shader."""
    if 'ink' in ob.modifiers:
        ob.modifiers.remove(ob.modifiers['ink'])
    ob.data.materials.clear()
    ob.data.materials.append(material)
    W.reduce(ob, faces)
    if image.size[0] > 1024:
        image.scale(1024, 1024)
    for o in bpy.data.objects:
        o.select_set(o == ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_vertex_color='ACTIVE',
                              export_all_vertex_colors=False, export_materials='EXPORT', export_yup=True,
                              export_texcoords=True, export_normals=True, export_animations=False,
                              export_image_format='WEBP', export_image_quality=85)
    log('wrote', path, round(os.path.getsize(path) / 1e6, 2), 'MB')


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(args) < 3 or args[0] not in SHADOWS:
        raise SystemExit('usage: blender -b --factory-startup --python shadow.py -- ' + '|'.join(SHADOWS) +
                         ' generation.glb OUT_DIR [review]')
    name, src, out = args[0], os.path.abspath(args[1]), os.path.abspath(args[2])
    spec = SHADOWS[name]
    os.makedirs(out, exist_ok=True)
    ob = W.load(src, name)
    image = W.base_colour(ob, name)
    material = ob.data.materials[0]
    W.ink(ob, spec['ink'])
    moved = stand(ob, spec['scale'], spec.get('ground', 'soles'))
    ridges(ob)
    mode = args[3] if len(args) > 3 else ''
    if mode != 'model':
        step = shadow_look(ob, image, spec['card'])
        card(ob, spec['card'], step, out, name)
        portrait(ob, spec['portrait'], spec['scale'], moved, step, spec['card']['bloom'],
                 os.path.join(out, name + '-portrait.png'))
    if mode == 'review':
        W.review(ob, os.path.join(out, 'review'))
    web_model(ob, material, image, spec['faces'], os.path.join(out, name + '.glb'))
    # Blender can take minutes to free a mesh this size on the way out: nothing is left to save.
    sys.stdout.flush()
    os._exit(0)


if __name__ == '__main__':   # prepare_figure.py imports the steps above
    main()
