import bpy, math, mathutils, sys, os
from mathutils import Vector, Matrix, Quaternion

def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    for o in list(bpy.data.objects):
        if o.type == 'MESH' and o.name == 'Icosphere':
            bpy.data.objects.remove(o)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    return arm

def bone(arm, prefix):
    for b in arm.pose.bones:
        if b.name == prefix or b.name.startswith(prefix + '_'):
            return b
    raise KeyError(prefix)

def apply_action(arm, name):
    act = next(a for a in bpy.data.actions if a.name.endswith(name))
    arm.animation_data_create()
    arm.animation_data.action = act
    bpy.context.scene.frame_set(0)
    bpy.context.view_layer.update()
    return act

def setup_render(res=(900, 560)):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'
    sc.display.shading.color_type = 'SINGLE'
    sc.display.shading.single_color = (0.75, 0.72, 0.7)
    sc.display.shading.show_cavity = True
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.film_transparent = False
    sc.world = bpy.data.worlds.new('w') if not sc.world else sc.world
    cam = bpy.data.objects.get('RCam')
    if not cam:
        cam = bpy.data.objects.new('RCam', bpy.data.cameras.new('RCam'))
        sc.collection.objects.link(cam)
    cam.data.lens = 40
    sc.camera = cam
    return cam

def frame_camera(cam, target, direction, dist):
    d = Vector(direction).normalized()
    cam.location = Vector(target) + d * dist
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()

def mesh_bounds():
    deps = bpy.context.evaluated_depsgraph_get()
    mn = Vector((1e9,)*3); mx = Vector((-1e9,)*3)
    for o in bpy.data.objects:
        if o.type != 'MESH': continue
        ev = o.evaluated_get(deps); me = ev.to_mesh()
        for i in range(0, len(me.vertices), 7):
            v = me.vertices[i]
            w = o.matrix_world @ v.co
            mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
        ev.to_mesh_clear()
    return mn, mx

def render(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
