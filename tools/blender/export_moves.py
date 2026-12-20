import bpy, sys
src, out = sys.argv[-2], sys.argv[-1]
KEEP = ['Idle_Loop','Walk_Loop','Jog_Fwd_Loop','Sprint_Loop','Jump_Start','Jump_Loop','Jump_Land','Dance_Loop','Idle_Talking_Loop','Interact','Crouch_Idle_Loop','Crouch_Fwd_Loop','Roll','PickUp_Table']
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=src)
for o in list(bpy.data.objects):
    if o.type != 'ARMATURE': bpy.data.objects.remove(o)
arm = [o for o in bpy.data.objects if o.type=='ARMATURE'][0]
arm.animation_data_create()
for a in list(bpy.data.actions):
    short = a.name.split('|')[-1]
    if short not in KEEP:
        bpy.data.actions.remove(a); continue
    a.name = short
    a.use_fake_user = True
    tr = arm.animation_data.nla_tracks.new(); tr.name = short
    tr.strips.new(short, int(a.frame_range[0]), a)
arm.animation_data.action = None
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=True, export_animation_mode='NLA_TRACKS', export_skins=True, export_def_bones=False, export_optimize_animation_size=True, export_force_sampling=True, export_frame_step=1)
print('OK')
