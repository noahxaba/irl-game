"""Rend une image de contrôle du personnage (face et profil). Usage : render_pose.py in.blend out_prefix [pose.py]"""
import sys, bpy, math, mathutils
src, prefix = sys.argv[1], sys.argv[2]
bpy.ops.wm.open_mainfile(filepath=src, load_ui=False, use_scripts=False)
scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.render.resolution_x = 360; scene.render.resolution_y = 480
scene.display.shading.light = 'STUDIO'; scene.display.shading.color_type = 'MATERIAL'
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
if len(sys.argv) > 3:
    exec(open(sys.argv[3]).read(), {'bpy': bpy, 'rig': rig, 'math': math, 'mathutils': mathutils, 'scene': scene})
cam = next((o for o in bpy.data.objects if o.type == 'CAMERA'), None)
if cam is None:
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')); scene.collection.objects.link(cam)
scene.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.2
frames = [int(f) for f in (sys.argv[4].split(',') if len(sys.argv) > 4 else ['1'])]
for f in frames:
    scene.frame_set(f)
    for name, loc, rot in [('face', (0, -6, 0.95), (math.radians(90), 0, 0)), ('profil', (6, 0, 0.95), (math.radians(90), 0, math.radians(90)))]:
        cam.location = loc; cam.rotation_euler = rot
        scene.render.filepath = f"{prefix}_{name}_{f}.png"
        bpy.ops.render.render(write_still=True)
print('ok')
