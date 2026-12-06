"""
Prepares a third-party environment model (a Meshy GLB: one textured mesh, often millions of
triangles and 4K maps) for the website, in one of two ways:

  mesh    one mesh for the 3D hero scene: joined, welded, reduced to --faces, put on the ground
          (lowest point at 0, centred), scaled so its largest dimension is 1, and only the base
          colour kept, at --texture px, as WebP. Loose parts (ruins, floating rocks) are kept.
          --bake-normal SIZE also bakes the detail the reduction took away (a Meshy download's
          facets and folds are in its millions of triangles, not in its near-flat normal map) from
          the full mesh onto the reduced one, as a tangent-space normal map of SIZE px.
          Writes OUT/NAME.raw.glb, packed afterwards by scripts/models/pack-glb.mjs.
  sprite  a flat picture of it, unlit (the base colour as it is), on a transparent background,
          from the front or from above, orthographic, --size px on its long side. For what is only
          ever seen from one side and far away (a moon, a castle on the horizon), for page
          sections, and (from above) for a floor texture. --channel emission renders its emission
          map instead, for glow. Writes OUT/NAME.png (converted to WebP by scripts/models/prepare-env.mjs).

  blender -b --factory-startup --python scripts/blender/prepare_prop.py -- \
      --input SRC.glb --out DIR --name NAME --mode mesh|sprite [--faces 15000] [--texture 1024]
      [--bake-normal 1024 [--bake-extrusion 0.01] [--bake-ray 0.03]] [--view front|top|threequarter] [--size 1024] [--yaw 0] [--channel base|emission]

Writes OUT/NAME.json with what came in and what went out. Never writes into the repository.
"""
import argparse, json, math, os, sys, time
import bpy, bmesh
import numpy as np
from mathutils import Vector


def log(*a):
    print('[prop]', *a)
    sys.stdout.flush()


def parse():
    p = argparse.ArgumentParser()
    p.add_argument('--input', required=True)
    p.add_argument('--out', required=True)
    p.add_argument('--name', required=True)
    p.add_argument('--mode', choices=('mesh', 'sprite'), required=True)
    p.add_argument('--faces', type=int, default=15000)
    p.add_argument('--texture', type=int, default=1024)
    p.add_argument('--bake-normal', type=int, default=0, help='px; 0: no normal map')
    p.add_argument('--bake-extrusion', type=float, default=0.01, help='how far out the rays start (the model is 1 across)')
    p.add_argument('--bake-ray', type=float, default=0.03, help='how far in they reach: short for thin layers (cloth)')
    p.add_argument('--view', choices=('front', 'top', 'threequarter'), default='front')
    p.add_argument('--size', type=int, default=1024)
    p.add_argument('--yaw', type=float, default=0.0, help='degrees about the up axis, before anything else')
    p.add_argument('--channel', choices=('base', 'emission'), default='base')
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    return p.parse_args(argv)


def load(path, name, yaw):
    """Every mesh of the file joined into one, transforms applied, doubles welded. Nothing dropped."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    if not meshes:
        raise SystemExit('no mesh in ' + path)
    for o in bpy.data.objects:
        o.select_set(o in meshes)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    ob.rotation_euler.z += math.radians(yaw)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in list(bpy.data.objects):
        if o != ob:
            bpy.data.objects.remove(o)
    ob.name = ob.data.name = name
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def positions(me):
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def normalise(ob):
    """Lowest point on z = 0, centred in x and y, largest dimension 1. Returns the source size."""
    me = ob.data
    co = positions(me)
    lo, hi = co.min(axis=0), co.max(axis=0)
    size = hi - lo
    co -= np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])
    co /= size.max()
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    return size


def image_of(ob, socket):
    """The image feeding the material's `socket` (Base Color, Emission Color), or None."""
    mat = ob.data.materials[0]
    bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    stack = [l.from_node for l in mat.node_tree.links if l.to_socket == bsdf.inputs[socket]]
    while stack:
        n = stack.pop()
        if n.type == 'TEX_IMAGE':
            return n.image
        stack += [l.from_node for l in mat.node_tree.links if l.to_node == n]
    return None


def base_colour_only(ob, size):
    """A material with the base colour texture and nothing else (the site's shader lights it)."""
    image = image_of(ob, 'Base Color')
    mat = ob.data.materials[0]
    for m in list(ob.data.materials[1:]):
        log('extra material ignored:', m.name)
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    for n in list(nt.nodes):
        if n.type == 'TEX_IMAGE' and n.image != image:
            nt.nodes.remove(n)
    for name in ('Normal', 'Roughness', 'Metallic', 'Emission Color', 'Alpha'):
        for l in list(nt.links):
            if l.to_socket == bsdf.inputs[name]:
                nt.links.remove(l)
    bsdf.inputs['Metallic'].default_value = 0.0
    bsdf.inputs['Roughness'].default_value = 1.0
    src = list(image.size)
    if max(image.size) > size:
        image.scale(size, size)
    return src, list(image.size)


def reduce(ob, faces):
    before = len(ob.data.polygons)
    if before > faces:
        mod = ob.modifiers.new('reduce', 'DECIMATE')
        mod.ratio = faces / before
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.modifier_apply(modifier=mod.name)
        ob.data.validate()
    for p in ob.data.polygons:
        p.use_smooth = True
    return before, len(ob.data.polygons)


def full_copy(ob):
    """A copy of the whole mesh, with data and a material of its own, to bake from."""
    hi = ob.copy()
    hi.data = ob.data.copy()
    hi.data.materials[0] = ob.data.materials[0].copy()
    bpy.context.scene.collection.objects.link(hi)
    hi.name = ob.name + '-full'
    return hi


def bake_normal(hi, lo, size, path, extrusion=0.01, ray=0.03):
    """
    The whole mesh's surface baked onto the reduced one's own UVs, as a tangent-space normal map
    (Cycles, selected to active: rays cast inward from the reduced surface, pushed out by
    `extrusion`, up to `ray` long; the model is 1 across), and wired into its material.
    """
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 1
    img = bpy.data.images.new(lo.name + '-normal', size, size, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    nt = lo.data.materials[0].node_tree
    node = nt.nodes.new('ShaderNodeTexImage')
    node.image = img
    for n in nt.nodes:
        n.select = False
    node.select = True
    nt.nodes.active = node
    for o in bpy.data.objects:
        o.select_set(o in (hi, lo))
    bpy.context.view_layer.objects.active = lo
    t0 = time.time()
    bpy.ops.object.bake(type='NORMAL', use_selected_to_active=True, cage_extrusion=extrusion,
                        max_ray_distance=ray, normal_space='TANGENT', margin=8, margin_type='EXTEND')
    log(f'normal map baked in {time.time() - t0:.1f} s')
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nm.space = 'TANGENT'
    nm.uv_map = lo.data.uv_layers.active.name
    nt.links.new(node.outputs['Color'], nm.inputs['Color'])
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    return [size, size]


def export(ob, path):
    for o in bpy.data.objects:
        o.select_set(o == ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_materials='EXPORT',
                              export_yup=True, export_texcoords=True, export_normals=True, export_animations=False,
                              export_vertex_color='NONE', export_image_format='WEBP', export_image_quality=82)


def sprite(ob, a, path):
    """Unlit, orthographic, transparent: the chosen map exactly as painted."""
    image = image_of(ob, 'Base Color' if a.channel == 'base' else 'Emission Color')
    if image is None:
        raise SystemExit(f'no {a.channel} texture')
    mat = ob.data.materials[0]
    nt = mat.node_tree
    tex = next(n for n in nt.nodes if n.type == 'TEX_IMAGE' and n.image == image)
    for n in list(nt.nodes):
        if n not in (tex,):
            nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(tex.outputs['Color'], em.inputs['Color'])
    nt.links.new(em.outputs[0], out.inputs['Surface'])

    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    sc.eevee.taa_render_samples = 16
    co = positions(ob.data)
    lo, hi = co.min(axis=0), co.max(axis=0)
    c = Vector(((lo + hi) / 2).tolist())
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = 'ORTHO'
    d = float((hi - lo).max()) * 4
    if a.view == 'top':
        w, h = hi[0] - lo[0], hi[1] - lo[1]
        cam.location = c + Vector((0, 0, d))
        cam.rotation_euler = (0, 0, 0)
    elif a.view == 'front':
        w, h = hi[0] - lo[0], hi[2] - lo[2]
        cam.location = c + Vector((0, -d, 0))
        cam.rotation_euler = (math.radians(90), 0, 0)
    else:
        w = h = float(np.linalg.norm(hi - lo))
        at = c + Vector((-d * 0.5, -d * 0.82, d * 0.22))
        cam.location = at
        cam.rotation_euler = (c - at).to_track_quat('-Z', 'Y').to_euler()
    cam.data.clip_end = d * 4
    cam.data.ortho_scale = float(max(w, h)) * 1.02
    if a.view == 'top':   # a floor tile: exactly its square, nothing round it
        cam.data.ortho_scale = float(max(w, h))
    sc.render.resolution_x = a.size if w >= h else max(8, round(a.size * w / h))
    sc.render.resolution_y = a.size if h >= w else max(8, round(a.size * h / w))
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return [sc.render.resolution_x, sc.render.resolution_y]


def main():
    a = parse()
    t0 = time.time()
    os.makedirs(a.out, exist_ok=True)
    ob = load(a.input, a.name, a.yaw)
    report = {'name': a.name, 'mode': a.mode, 'input': os.path.basename(a.input), 'blender': bpy.app.version_string}
    if a.mode == 'mesh':
        report['source_size'] = [round(float(v), 4) for v in normalise(ob)]
        report['texture_source'], report['texture'] = base_colour_only(ob, a.texture)
        hi = full_copy(ob) if a.bake_normal else None
        report['faces_source'], report['faces'] = reduce(ob, a.faces)
        if hi:
            # Left in the scene (freeing it takes minutes): the export takes only the reduced mesh.
            report['normal'] = bake_normal(hi, ob, a.bake_normal, os.path.join(a.out, a.name + '-normal.png'),
                                           a.bake_extrusion, a.bake_ray)
        co = positions(ob.data)
        # glTF is y-up: what the site sees as width, height, depth
        dim = co.max(axis=0) - co.min(axis=0)
        report['size'] = [round(float(dim[0]), 4), round(float(dim[2]), 4), round(float(dim[1]), 4)]
        path = os.path.join(a.out, a.name + '.raw.glb')
        export(ob, path)
    else:
        normalise(ob)
        path = os.path.join(a.out, a.name + '.png')
        report['pixels'] = sprite(ob, a, path)
    report['file'] = os.path.basename(path)
    report['seconds'] = round(time.time() - t0, 1)
    with open(os.path.join(a.out, a.name + '.json'), 'w') as f:
        json.dump(report, f, indent=2)
    log('wrote', path, json.dumps(report))
    os._exit(0)   # freeing a multi-million-triangle mesh on exit takes minutes


if __name__ == '__main__':
    main()
