"""Convertit un fichier MPFB (MakeHuman pour Blender) en GLB pour le jeu.
Usage : python export_glb.py entree.blend sortie.glb"""
import sys, bpy, bmesh

src, out = sys.argv[1], sys.argv[2]
bpy.context.preferences.filepaths.use_scripts_auto_execute = False
bpy.ops.wm.open_mainfile(filepath=src, load_ui=False, use_scripts=False)

for o in list(bpy.data.objects):
    if o.type in {'CAMERA', 'LIGHT'}:
        bpy.data.objects.remove(o)

rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
meshes = [o for o in bpy.data.objects if o.type == 'MESH']

def first_image(mat):
    if not mat or not mat.use_nodes:
        return None
    imgs = [n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image]
    # La texture "diffuse" de préférence.
    imgs.sort(key=lambda i: (0 if 'diffuse' in i.name.lower() or 'eye' in i.name.lower() else 1))
    if imgs:
        return imgs[0]
    for n in mat.node_tree.nodes:
        if n.type == 'GROUP' and n.node_tree:
            for m in n.node_tree.nodes:
                if m.type == 'TEX_IMAGE' and m.image:
                    return m.image
    return None

def simple_material(name, img, alpha):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = 0.8
    if img:
        if max(img.size) > 1024:
            img.scale(1024, 1024) if img.size[0] == img.size[1] else img.scale(1024, int(1024 * img.size[1] / img.size[0]))
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = img
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        if alpha:
            nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
            m.blend_method = 'HASHED' if hasattr(m, 'blend_method') else None
    return m

for o in meshes:
    bpy.context.view_layer.objects.active = o
    # Corps : on garde seulement le groupe "body" (supprime les aides MakeHuman cachées par le modificateur Mask).
    # Modificateurs Mask : aides MakeHuman cachées, et peau cachée sous les vêtements. On supprime ces sommets.
    for mask in [m for m in o.modifiers if m.type == 'MASK']:
        if mask.vertex_group not in o.vertex_groups:
            continue
        gi = o.vertex_groups[mask.vertex_group].index
        bm = bmesh.new(); bm.from_mesh(o.data)
        deform = bm.verts.layers.deform.active
        if deform:
            inside = lambda v: gi in v[deform] and v[deform][gi] > 0.0
            kill = [v for v in bm.verts if (inside(v) if mask.invert_vertex_group else not inside(v))]
            bmesh.ops.delete(bm, geom=kill, context='VERTS')
            bm.to_mesh(o.data)
            print(o.name, 'masque', mask.vertex_group, 'sommets supprimés :', len(kill))
        bm.free()
    for m in list(o.modifiers):
        if m.type != 'ARMATURE':
            o.modifiers.remove(m)
    # Matériau simple, compatible glTF (le jeu ajoute le style illustré).
    old = o.data.materials[0] if o.data.materials else None
    lower = o.name.lower()
    alpha = any(k in lower for k in ('eyebrow', 'eyelash', 'hair', 'bob', 'afro', 'long', 'braid', 'ponytail', 'short'))
    o.data.materials.clear()
    o.data.materials.append(simple_material(o.name.replace('Human.', '') , first_image(old), alpha))
    # Petits groupes de sommets inutiles au jeu.
    keep = {b.name for b in rig.data.bones}
    for vg in list(o.vertex_groups):
        if vg.name not in keep:
            o.vertex_groups.remove(vg)
    print(o.name, 'sommets', len(o.data.vertices), 'formes', len(o.data.shape_keys.key_blocks) if o.data.shape_keys else 0)

import math, mathutils
if len(sys.argv) > 3:
    exec(open(sys.argv[3]).read(), {'bpy': bpy, 'rig': rig, 'math': math, 'mathutils': mathutils, 'scene': bpy.context.scene})

bpy.ops.export_scene.gltf(
    filepath=out, export_format='GLB', use_selection=False,
    export_skins=True, export_morph=True, export_morph_normal=False,
    export_animations=len(sys.argv) > 3, export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_optimize_animation_size=True, export_apply=False, export_yup=True,
    export_image_format='JPEG', export_jpeg_quality=85,
)
print('OK', out)
