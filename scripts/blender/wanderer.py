"""
Prepares the hero's character model for the website from the Meshy AI generation
"Shadowblade Wanderer", textured (a GLB: one fused mesh of 850k triangles with a base colour,
normal and roughness texture, no rig — see ATTRIBUTIONS.md). It stands in for Sung Jinwoo.
This script
  1. welds the mesh and drops stray fragments,
  2. darkens the creases in COLOR_0, like inked lines, so folds still read as drawn lines under
     flat cel shading (the website multiplies the texture by it),
  3. stands it on z = 0 facing -Y (that is +Z, toward the viewer, in the browser),
  4. writes into COLOR_0's alpha how much the wind moves each vertex (the hem of his coat, his hair),
  5. reduces it to a web-sized mesh, keeping the UVs, and exports a GLB with only the base colour texture,
  6. renders a transparent poster through the hero camera (the page shows it until WebGL starts).

  blender -b --factory-startup --python scripts/blender/wanderer.py -- path/to/wanderer.glb OUT_DIR [review]

Writes OUT_DIR/jinwoo.glb (then shrink its texture and compress it with gltf-transform: see
README.md) and OUT_DIR/jinwoo-poster.png, and with `review` four views to OUT_DIR/review/ (and four
of the wind's weights, wind-*.png). The log ends with the FRAME line for HERO.character.frame, the
EYES line for HERO.character.eyes (src/app/components/dragon/hero.ts), and the SOLES line for
arise.py, which stands his other pose on the same spot. Coordinates in this file are the source model's own: it is
1.9 tall, centred on the origin, z up, facing -y.
"""
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

TARGET_FACES = 160000  # triangles in the exported model
INK = 0.45             # how dark the creases are inked (0 = not at all)
SCALE = 1.0            # metres per source unit: the generation stands 1.9 tall
WIND_SMOOTH = 3        # rings of vertices the wind's weights are smoothed over
HEADROOM = 0.10        # empty space above his head in the poster, as a share of his height
POSTER_ASPECT = 819 / 1394   # width / height of the poster: the box the page's layout is built around
HERO_FOV = 38.0        # HERO.camera.fovDeg: he fills its height on a desktop screen
# The eyes, in source units: (x, z) on the front view, probed for depth. Printed in metres for HERO.character.eyes.
EYES = {'left': (-0.118, 0.813), 'right': (-0.179, 0.799)}


# ----------------------------------------------------------------------------- steps
def load(path, name='jinwoo'):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in list(bpy.data.objects):
        if o != ob:
            bpy.data.objects.remove(o)
    ob.name = ob.data.name = name

    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)
    # keep the figure and what he holds; drop crumbs
    bm.verts.ensure_lookup_table()
    seen, islands = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, isle = [v], []
        seen.add(v.index)
        while stack:
            u = stack.pop()
            isle.append(u)
            for e in u.link_edges:
                w = e.other_vert(u)
                if w.index not in seen:
                    seen.add(w.index)
                    stack.append(w)
        islands.append(isle)
    islands.sort(key=len, reverse=True)
    print('ISLANDS', [len(i) for i in islands[:12]])
    for isle in islands:
        if len(isle) < 500:
            bmesh.ops.delete(bm, geom=isle, context='VERTS')
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    return ob


def base_colour(ob, name='jinwoo'):
    """The base colour image of the imported material, and a material that shows only it."""
    mat = ob.data.materials[0]
    bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    link = next(l for l in mat.node_tree.links if l.to_socket == bsdf.inputs['Base Color'])
    image = link.from_node.image
    image.name = name
    # Only the base colour goes to the web: the cel shader uses neither normals nor roughness maps.
    for name in ('Normal', 'Roughness', 'Metallic'):
        for l in list(mat.node_tree.links):
            if l.to_socket == bsdf.inputs[name]:
                mat.node_tree.links.remove(l)
    bsdf.inputs['Metallic'].default_value = 0.0
    bsdf.inputs['Roughness'].default_value = 1.0
    for img in list(bpy.data.images):
        if img != image and img.users == 0:
            bpy.data.images.remove(img)
    return image


def arrays(me):
    n = len(me.vertices)
    co = np.empty(n * 3)
    me.vertices.foreach_get('co', co)
    no = np.empty(n * 3)
    me.vertices.foreach_get('normal', no)
    ed = np.empty(len(me.edges) * 2, dtype=np.int32)
    me.edges.foreach_get('vertices', ed)
    return co.reshape(-1, 3), no.reshape(-1, 3), ed.reshape(-1, 2)


def creases(co, no, ed):
    """Per vertex: > 0 in a valley, < 0 on a ridge (how far the neighbours sit above the tangent plane)."""
    d = co[ed[:, 1]] - co[ed[:, 0]]
    ln = np.linalg.norm(d, axis=1) + 1e-12
    c = np.zeros(len(co))
    cnt = np.zeros(len(co))
    np.add.at(c, ed[:, 0], np.einsum('ij,ij->i', no[ed[:, 0]], d) / ln)
    np.add.at(c, ed[:, 1], np.einsum('ij,ij->i', no[ed[:, 1]], -d) / ln)
    np.add.at(cnt, ed[:, 0], 1)
    np.add.at(cnt, ed[:, 1], 1)
    return c / np.maximum(cnt, 1)


def ink(ob, amount=INK):
    """COLOR_0: white, darkened in the valleys of the full-resolution mesh, so the folds still read
    as drawn lines under flat cel shading once the mesh has been reduced."""
    me = ob.data
    co, no, ed = arrays(me)
    curv = creases(co, no, ed)
    for _ in range(2):   # widen each line by a ring of vertices
        s = np.zeros(len(co))
        cnt = np.zeros(len(co))
        np.add.at(s, ed[:, 0], curv[ed[:, 1]])
        np.add.at(s, ed[:, 1], curv[ed[:, 0]])
        np.add.at(cnt, ed[:, 0], 1)
        np.add.at(cnt, ed[:, 1], 1)
        curv = 0.5 * curv + 0.5 * s / np.maximum(cnt, 1)
    shade = 1.0 - amount * np.clip((curv - 0.03) / 0.16, 0, 1)
    rgba = np.ones((len(co), 4))
    rgba[:, :3] = shade[:, None]
    col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    col.data.foreach_set('color', rgba.ravel())
    me.color_attributes.active_color = col
    print('INKED', int((shade < 0.9).sum()), 'of', len(co), 'vertices')


def reduce(ob, faces=TARGET_FACES):
    mod = ob.modifiers.new('reduce', 'DECIMATE')
    mod.ratio = min(1.0, faces / len(ob.data.polygons))
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier=mod.name)
    ob.data.validate()   # the collapse can leave a couple of doubled faces
    for p in ob.data.polygons:
        p.use_smooth = True
    print('REDUCED', len(ob.data.vertices), 'verts', len(ob.data.polygons), 'faces')


def stand(ob):
    """Feet on z = 0, centred, in metres."""
    me = ob.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    lo, hi = co.min(axis=0), co.max(axis=0)
    moved = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])
    co -= moved
    co *= SCALE
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    print('SOLES', soles(co))
    return moved


def soles(co):
    """The point between the soles: the middle of what lies within 3 cm of the ground (metres, x and y)."""
    low = co[co[:, 2] < co[:, 2].min() + 0.03]
    return [round(float(low[:, 0].mean()), 4), round(float(low[:, 1].mean()), 4)]


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def wind(ob):
    """COLOR_0's alpha: how much the wind moves each vertex, 0 = fixed, 1 = the hem of his coat and
    the tips of his hair (the website's vertex shader sways them by it). The mesh is one fused
    surface, so the coat is told from the legs by where it hangs, beside and behind the body between
    the calves and the hips (a leg stepping forward is not the coat), and the hair by lying above his
    eyes. Metres, standing (after stand())."""
    me = ob.data
    co, _, ed = arrays(me)
    h = co[:, 2]
    H = h.max()   # the top of his head (his hand, raised, stays below it)
    # His axis: the middle of his hips, where the coat is close to him (his chest leans ahead of his legs).
    hips = co[(h > 0.45 * H) & (h < 0.55 * H)]
    cx, cy = hips[:, 0].mean(), hips[:, 1].mean()
    beside = smoothstep(0.08 * H, 0.14 * H, np.abs(co[:, 0] - cx))
    behind = smoothstep(0.07 * H, 0.12 * H, co[:, 1] - cy)   # the front faces -y
    # The coat's skirt: fullest at the hem (above the shoes), nothing by the hips.
    coat = smoothstep(0.1 * H, 0.22 * H, h) * (1 - smoothstep(0.32 * H, 0.5 * H, h)) * np.maximum(beside, behind)
    # The hair: above the eyes (0.15 m under the top of his head on this model), the back and top more than the fringe.
    eye_h = H - 0.15
    head = co[h > eye_h - 0.1]
    hy = head[:, 1].mean()
    hair = smoothstep(eye_h + 0.02, eye_h + 0.14, h) * (0.45 + 0.55 * smoothstep(-0.03, 0.03, co[:, 1] - hy))
    w = np.maximum(coat, hair)
    for _ in range(WIND_SMOOTH):   # smoothed over the surface, so nothing tears
        s = np.zeros(len(co))
        cnt = np.zeros(len(co))
        np.add.at(s, ed[:, 0], w[ed[:, 1]])
        np.add.at(s, ed[:, 1], w[ed[:, 0]])
        np.add.at(cnt, ed[:, 0], 1)
        np.add.at(cnt, ed[:, 1], 1)
        w = 0.5 * w + 0.5 * s / np.maximum(cnt, 1)
    col = me.color_attributes['Col']
    rgba = np.empty(len(co) * 4)
    col.data.foreach_get('color', rgba)
    rgba = rgba.reshape(-1, 4)
    rgba[:, 3] = w
    col.data.foreach_set('color', rgba.ravel())
    print('WIND', int((w > 0.3).sum()), 'of', len(co), 'vertices in the wind; eyes taken at', round(float(eye_h), 3))


def eyes(ob, moved):
    """Where the eyes are on the standing model, in metres for HERO.character.eyes: x to his left,
    y up, z toward the viewer, a little inside the surface."""
    me = ob.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    bvh = BVHTree.FromPolygons([tuple(p) for p in co], [tuple(p.vertices) for p in me.polygons])
    out = {}
    for name, (x, z) in EYES.items():
        x, z = (x - moved[0]) * SCALE, (z - moved[2]) * SCALE
        loc, _, _, _ = bvh.ray_cast(Vector((x, -5, z)), Vector((0, 1, 0)))
        depth = -loc.y - 0.012 if loc else 0.0
        out[name] = [round(float(x), 3), round(float(z), 3), round(float(depth), 3)]
    print('EYES', out)


def export(ob, path):
    for o in bpy.data.objects:
        o.select_set(o == ob)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_vertex_color='ACTIVE',
                              export_all_vertex_colors=False, export_materials='EXPORT', export_yup=True,
                              export_texcoords=True, export_normals=True, export_animations=False,
                              export_image_format='AUTO')


# ----------------------------------------------------------------------------- poster
SHADE = (0.52, 0.50, 0.68)                        # shadow tint, as HERO.character.shade on the website
LIGHT_DIR = Vector((-0.35, -0.80, 0.50)).normalized()   # toward the light: in front, above, to his right


def emission_material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(em.outputs[0], out.inputs[0])
    return m, nt, em


def setup_look(ob, image):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.0
    sc.world = world
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.0
    sun.data.use_shadow = False
    sun.rotation_euler = LIGHT_DIR.to_track_quat('Z', 'Y').to_euler()
    sc.collection.objects.link(sun)

    # The website's look: the texture times the inked creases, one hard step to a tinted shadow.
    toon, nt, em = emission_material('toon')
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = image
    attr = nt.nodes.new('ShaderNodeAttribute')
    attr.attribute_name = 'Col'
    diff = nt.nodes.new('ShaderNodeBsdfDiffuse')
    s2r = nt.nodes.new('ShaderNodeShaderToRGB')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.interpolation = 'CONSTANT'
    ramp.color_ramp.elements[0].color = (*SHADE, 1)
    ramp.color_ramp.elements[1].position = 0.22
    ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
    colour = nt.nodes.new('ShaderNodeMix')
    colour.data_type = 'RGBA'
    colour.blend_type = 'MULTIPLY'
    colour.inputs[0].default_value = 1.0
    mul = nt.nodes.new('ShaderNodeMix')
    mul.data_type = 'RGBA'
    mul.blend_type = 'MULTIPLY'
    mul.inputs[0].default_value = 1.0
    nt.links.new(tex.outputs['Color'], colour.inputs[6])
    nt.links.new(attr.outputs['Color'], colour.inputs[7])
    nt.links.new(diff.outputs[0], s2r.inputs[0])
    nt.links.new(s2r.outputs[0], ramp.inputs[0])
    nt.links.new(colour.outputs[2], mul.inputs[6])
    nt.links.new(ramp.outputs[0], mul.inputs[7])
    nt.links.new(mul.outputs[2], em.inputs['Color'])

    ink_m, _, em = emission_material('ink')
    em.inputs['Color'].default_value = (0.012, 0.012, 0.03, 1)
    ink_m.use_backface_culling = True
    ob.data.materials.clear()
    ob.data.materials.append(toon)
    ob.data.materials.append(ink_m)
    mod = ob.modifiers.new('ink', 'SOLIDIFY')   # the outline: the body again, inflated and inside out
    mod.thickness = 0.0025
    mod.offset = 1.0
    mod.use_flip_normals = True
    mod.use_rim = False
    mod.material_offset = 1


def review(ob, out, prefix=''):
    """Four views in the website's look (or in whatever material he wears)."""
    sc = bpy.context.scene
    os.makedirs(out, exist_ok=True)
    co = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    c = (co.min(axis=0) + co.max(axis=0)) / 2
    cam = bpy.data.objects.new('review', bpy.data.cameras.new('review'))
    sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = (co.max(axis=0) - co.min(axis=0)).max() * 1.1
    sc.render.resolution_x = sc.render.resolution_y = 1000
    keep = sc.camera
    sc.camera = cam
    for name, at, rot in [('front', (0, -10, 0), (90, 0, 0)), ('back', (0, 10, 0), (90, 0, 180)),
                          ('left', (10, 0, 0), (90, 0, 90)), ('right', (-10, 0, 0), (90, 0, -90))]:
        cam.location = c + Vector(at)
        cam.rotation_euler = [math.radians(r) for r in rot]
        sc.render.filepath = os.path.join(out, prefix + name + '.png')
        bpy.ops.render.render(write_still=True)
    sc.camera = keep


def review_wind(ob, out):
    """The same four views showing the wind's weights, white where the wind moves him."""
    m, nt, em = emission_material('windview')
    attr = nt.nodes.new('ShaderNodeAttribute')
    attr.attribute_name = 'Col'
    nt.links.new(attr.outputs['Alpha'], em.inputs['Color'])
    worn = [ob.data.materials[i] for i in range(len(ob.data.materials))]
    ob.data.materials[0] = m
    review(ob, out, 'wind-')
    for i, w in enumerate(worn):
        ob.data.materials[i] = w


def poster(ob, path, height=1394, margin=0.012, headroom=HEADROOM, frame=None):
    """Straight on from mid-height, at the distance where he spans the hero camera's field of view.
    With `frame` (a FRAME line, as HERO.character.frame holds it) it renders that window rather than
    one fitted round him, so a new render keeps the page's layout; FITS is then the fitted one."""
    sc = bpy.context.scene
    co = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    lo, hi = co.min(axis=0), co.max(axis=0)
    c = (lo + hi) / 2
    dist = (hi[2] - lo[2]) * (1 + headroom) / 2 / math.tan(math.radians(HERO_FOV / 2))
    eye = np.array([c[0], c[1] - dist, c[2]])
    depth = co[:, 1] - eye[1]
    sx, sz = (co[:, 0] - eye[0]) / depth, (co[:, 2] - eye[2]) / depth
    x0, x1, z0, z1 = sx.min() - margin, sx.max() + margin, sz.min() - margin * 0.4, sz.max() + margin
    z1 += headroom * (z1 - z0)   # empty space above his head, where the page's navigation bar sits
    pad = max(0.0, POSTER_ASPECT * (z1 - z0) - (x1 - x0)) / 2   # empty space either side, to fill the layout's box
    x0, x1 = x0 - pad, x1 + pad
    # a window on the screen (tangents) in the model's own plane (metres from the point between his feet)
    metres = lambda x0, x1, z0, z1: {'left': round(float(c[0] + x0 * dist), 4), 'right': round(float(c[0] + x1 * dist), 4),
                                     'bottom': round(float(c[2] + z0 * dist), 4), 'top': round(float(c[2] + z1 * dist), 4)}
    if frame is not None:
        print('FITS', metres(x0, x1, z0, z1))
        x0, x1 = (frame['left'] - c[0]) / dist, (frame['right'] - c[0]) / dist
        z0, z1 = (frame['bottom'] - c[2]) / dist, (frame['top'] - c[2]) / dist
    w, h = x1 - x0, z1 - z0
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.location = eye
    cam.rotation_euler = (math.radians(90), 0, 0)
    cam.data.sensor_fit = 'VERTICAL'
    cam.data.angle_y = 2 * math.atan(h / 2)
    cam.data.shift_x = (x0 + x1) / 2 / h
    cam.data.shift_y = (z0 + z1) / 2 / h
    sc.render.resolution_x, sc.render.resolution_y = round(height * w / h), height
    sc.render.resolution_percentage = 100
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print(f'POSTER {sc.render.resolution_x}x{height}')
    # The window of the poster in the model's own plane (metres from the point between his feet):
    # copy into HERO.character.frame (src/app/components/dragon/hero.ts) so the live model lines up with it.
    print('FRAME', metres(x0, x1, z0, z1))


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(args) < 2:
        raise SystemExit('usage: blender -b --factory-startup --python wanderer.py -- wanderer.glb OUT_DIR [review]')
    src, out = (os.path.abspath(a) for a in args[:2])
    os.makedirs(out, exist_ok=True)
    ob = load(src)
    image = base_colour(ob)
    ink(ob)
    moved = stand(ob)
    wind(ob)
    reduce(ob)
    export(ob, os.path.join(out, 'jinwoo.glb'))
    eyes(ob, moved)
    setup_look(ob, image)
    if len(args) > 2 and args[2] == 'review':
        review(ob, os.path.join(out, 'review'))
        review_wind(ob, os.path.join(out, 'review'))
    poster(ob, os.path.join(out, 'jinwoo-poster.png'))


if __name__ == '__main__':   # igris.py imports the steps above
    main()
