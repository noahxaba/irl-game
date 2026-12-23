"""
Convertit un avatar Microsoft Rocketbox (licence MIT) en GLB léger pour le jeu.

Lancement (module Python de Blender, voir tools/blender/README.md) :
  python convert.py <Avatar>.fbx <dossier_textures_prepares> <sortie.glb>

- os « Bip01 … » renommés comme le squelette mannequin des clips de mouvement (pelvis, spine_01, thigh_l…),
  pour que src/characters/mocap.ts recible les clips sans table de correspondance ;
- personnage qui regarde vers +Z (comme nos autres corps), transformations appliquées (mètres) ;
- textures préparées par prep_textures.py (couleur, relief, rugosité, opacité), réduites pour le mobile.
"""
import bpy, sys, os, json
from mathutils import Matrix, Vector

fbx, texdir, out = sys.argv[-3:]
REST = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ual_rest.json')))

BONES = {
    'Bip01 Pelvis': 'pelvis', 'Bip01 Spine': 'spine_01', 'Bip01 Spine1': 'spine_02', 'Bip01 Spine2': 'spine_03',
    'Bip01 Neck': 'neck_01', 'Bip01 Head': 'Head',
}
for s, l in (('L', 'l'), ('R', 'r')):
    BONES.update({
        f'Bip01 {s} Clavicle': f'clavicle_{l}', f'Bip01 {s} UpperArm': f'upperarm_{l}', f'Bip01 {s} Forearm': f'lowerarm_{l}',
        f'Bip01 {s} Hand': f'hand_{l}', f'Bip01 {s} Thigh': f'thigh_{l}', f'Bip01 {s} Calf': f'calf_{l}',
        f'Bip01 {s} Foot': f'foot_{l}', f'Bip01 {s} Toe0': f'ball_{l}',
    })
    for i, f in enumerate(['thumb', 'index', 'middle', 'ring', 'pinky']):
        for k, suf in enumerate(['', '1', '2']):
            BONES[f'Bip01 {s} Finger{i}{suf}'] = f'{f}_0{k + 1}_{l}'

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx, automatic_bone_orientation=False)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for o in list(bpy.data.objects):
    # Le FBX anime aussi la position de l'armature : on retire toute animation (pose de repos seule).
    o.animation_data_clear()
    if o.type == 'ARMATURE':
        for pb in o.pose.bones:
            pb.matrix_basis.identity()
    if o.type == 'EMPTY':
        bpy.data.objects.remove(o)

for b in arm.data.bones:
    if b.name in BONES:
        b.name = BONES[b.name]
    else:
        # Os du visage : « Bip01 LEyeBlinkTop » -> « face_LEyeBlinkTop ».
        b.name = 'face_' + b.name.replace('Bip01 ', '').replace(' ', '')
arm.name = 'Armature'

# L'import FBX tourne déjà l'avatar vers -Y dans Blender (= +Z dans le jeu) ; échelle en mètres.
# Le maillage est enfant de l'armature avec des transformations inverses : on le détache (en gardant sa
# place), on applique les transformations de chacun, puis on le raccroche sans transformation.
def only(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
for m in meshes:
    only(m)
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
only(arm)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for m in meshes:
    m.parent = arm
    m.matrix_parent_inverse.identity()
    for mod in m.modifiers:
        if mod.type == 'ARMATURE':
            mod.object = arm

# Même pose de repos que le squelette des clips (bras à l'horizontale, doigts, jambes) : sinon le reciblage
# (rotations recopiées dans le repère du monde) décale les bras de l'écart entre les deux poses de repos.
CHAINS = []
for l in ('l', 'r'):
    CHAINS += [(f'clavicle_{l}', f'upperarm_{l}'), (f'upperarm_{l}', f'lowerarm_{l}'), (f'lowerarm_{l}', f'hand_{l}'),
               (f'hand_{l}', f'middle_01_{l}'), (f'thigh_{l}', f'calf_{l}'), (f'calf_{l}', f'foot_{l}'), (f'foot_{l}', f'ball_{l}')]
    for f in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        CHAINS += [(f'{f}_01_{l}', f'{f}_02_{l}'), (f'{f}_02_{l}', f'{f}_03_{l}')]
pose = arm.pose.bones
def rotate_about(pb, R):
    h = pb.head.copy()
    pb.matrix = Matrix.Translation(h) @ R.to_matrix().to_4x4() @ Matrix.Translation(-h) @ pb.matrix
    bpy.context.view_layer.update()
for a, b in CHAINS:
    if a not in pose or b not in pose or a not in REST or b not in REST:
        continue
    pa, pb_ = pose[a], pose[b]
    cur = (pb_.head - pa.head).normalized()
    ref = (Vector(REST[b]) - Vector(REST[a])).normalized()
    rotate_about(pa, cur.rotation_difference(ref))
    if a.startswith('hand_'):
        # Rotation de la main autour de son axe : le travers de la paume (index -> auriculaire) comme les clips.
        l = a[-1]
        axis = ref
        def across(get):
            v = get(f'index_01_{l}') - get(f'pinky_01_{l}')
            return (v - axis * v.dot(axis)).normalized()
        c = across(lambda n: pose[n].head)
        r = across(lambda n: Vector(REST[n]))
        rotate_about(pa, c.rotation_difference(r))
# La pose devient la pose de repos (maillage compris).
for m in meshes:
    only(m)
    mod = next(md for md in m.modifiers if md.type == 'ARMATURE')
    bpy.ops.object.modifier_apply(modifier=mod.name)
    nm = m.modifiers.new('Armature', 'ARMATURE')
    nm.object = arm
only(arm)
bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode='OBJECT')

def tex(name, colorspace='sRGB'):
    p = os.path.join(texdir, name)
    if not os.path.exists(p):
        return None
    img = bpy.data.images.load(p)
    img.colorspace_settings.name = colorspace
    return img

for o in meshes:
    o.name = 'corps'
    for slot in o.material_slots:
        m = slot.material
        part = m.name.split('_')[-1]  # body, head, opacity
        m.name = part
        nt = m.node_tree
        nt.nodes.clear()
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        outn = nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(bsdf.outputs['BSDF'], outn.inputs['Surface'])
        col = tex(f'{part}_color.png' if part == 'opacity' else f'{part}_color.jpg')
        if col:
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = col
            nt.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
            if part == 'opacity':
                nt.links.new(t.outputs['Alpha'], bsdf.inputs['Alpha'])
                m.surface_render_method = 'DITHERED'
        nrm = tex(f'{part}_normal.jpg', 'Non-Color')
        if nrm:
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = nrm
            nm = nt.nodes.new('ShaderNodeNormalMap')
            nt.links.new(t.outputs['Color'], nm.inputs['Color'])
            nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
        rough = tex(f'{part}_rough.jpg', 'Non-Color')
        if rough:
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = rough
            sep = nt.nodes.new('ShaderNodeSeparateColor')
            nt.links.new(t.outputs['Color'], sep.inputs['Color'])
            nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
        bsdf.inputs['Metallic'].default_value = 0.0

bpy.ops.export_scene.gltf(
    filepath=out, export_format='GLB', export_animations=False, export_morph=False,
    export_image_format='AUTO', export_yup=True, export_skins=True, export_def_bones=False,
)
print('OK', out)
