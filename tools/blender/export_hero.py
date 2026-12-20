"""Exporte le héros MakeHuman (fichier MPFB .blend) en GLB « réaliste » pour le jeu.

Usage : python export_hero.py entree.blend sortie.glb dossier_targets_mpfb

Par rapport à export_glb.py :
- textures 2048 px pour la peau et les vêtements, cartes de relief (normal maps) des vêtements ;
- la peau sous les vêtements est conservée (le jeu peut montrer les bras : tenue débardeur) ;
- forme « muscle » ajoutée au corps ET aux vêtements (le jeu règle la musculature en direct) ;
- pas d'animations enregistrées : le jeu anime le squelette lui-même (moteur de démarche).

Les targets viennent de MPFB 2 (licence CC0) : src/mpfb/data/targets/macrodetails.
"""
import sys, gzip, bpy, bmesh
from mathutils import Vector, kdtree

src, out, targets = sys.argv[-3], sys.argv[-2], sys.argv[-1]
bpy.context.preferences.filepaths.use_scripts_auto_execute = False
bpy.ops.wm.open_mainfile(filepath=src, load_ui=False, use_scripts=False)

for o in list(bpy.data.objects):
    if o.type in {'CAMERA', 'LIGHT'}:
        bpy.data.objects.remove(o)
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
body = bpy.data.objects['Human']
meshes = [o for o in bpy.data.objects if o.type == 'MESH']


def read_target(name):
    """Target MakeHuman → déplacements en coordonnées Blender (x, -z, y) × 0,1."""
    d = {}
    with gzip.open(f'{targets}/{name}.target.gz', 'rt') as f:
        for line in f:
            if line[:1].isdigit():
                i, x, y, z = line.split()
                d[int(i)] = Vector((float(x), -float(z), float(y))) * 0.1
    return d


def add_key(obj, name, deltas):
    if not obj.data.shape_keys:
        obj.shape_key_add(name='Basis')
    key = obj.shape_key_add(name=name, from_mix=False)
    basis = obj.data.shape_keys.key_blocks['Basis']
    for i, dv in deltas.items():
        key.data[i].co = basis.data[i].co + dv
    key.value = 0
    return key


# Musculature : écart entre « muscles max » et « muscles moyens » (homme jeune, poids moyen).
hi = read_target('universal-male-young-maxmuscle-averageweight')
mid = read_target('universal-male-young-averagemuscle-averageweight')
muscle = {i: hi.get(i, Vector()) - mid.get(i, Vector()) for i in set(hi) | set(mid)}
add_key(body, 'muscle', muscle)
print('forme muscle :', len(muscle), 'sommets')

# Les vêtements suivent : chaque sommet reprend le déplacement du point de peau le plus proche.
basis = body.data.shape_keys.key_blocks['Basis']
mw = body.matrix_world
tree = kdtree.KDTree(len(basis.data))
for i, p in enumerate(basis.data):
    tree.insert(mw @ p.co, i)
tree.balance()
for o in meshes:
    if o is body or not any(k in o.name.lower() for k in ('suit', 'shirt', 'pants', 'jeans', 'tshirt', 'jacket', 'dress', 'hoodie')):
        continue
    deltas = {}
    for i, v in enumerate(o.data.vertices):
        _, j, _ = tree.find(o.matrix_world @ v.co)
        if j in muscle:
            deltas[i] = muscle[j] * 1.03
    add_key(o, 'muscle', deltas)
    print(o.name, 'forme muscle transférée :', len(deltas))


def images(mat):
    found = []
    def walk(nt):
        for n in nt.nodes:
            if n.type == 'TEX_IMAGE' and n.image:
                found.append(n.image)
            elif n.type == 'GROUP' and n.node_tree:
                walk(n.node_tree)
    if mat and mat.use_nodes:
        walk(mat.node_tree)
    return found


def fit(img, size):
    if img and max(img.size) > size:
        img.scale(size, int(size * img.size[1] / img.size[0]))


def material(name, imgs, alpha, size, rough):
    diffuse = next((i for i in imgs if 'diffuse' in i.name.lower() or 'eye' in i.name.lower()), imgs[0] if imgs else None)
    normal = next((i for i in imgs if 'normal' in i.name.lower()), None)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = rough
    if diffuse:
        fit(diffuse, size)
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = diffuse
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        if alpha:
            nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    if normal:
        fit(normal, size)
        normal.colorspace_settings.name = 'Non-Color'
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = normal
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(tex.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def drop_cornea(o):
    """Yeux MakeHuman : la cornée (coque extérieure, UV dans un coin de la texture) cache l'iris en rendu opaque."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    uv = bm.loops.layers.uv.active
    seen, kill = set(), []
    for v in bm.verts:
        if v in seen:
            continue
        comp, stack = [], [v]
        seen.add(v)
        while stack:
            x = stack.pop(); comp.append(x)
            for e in x.link_edges:
                y = e.other_vert(x)
                if y not in seen:
                    seen.add(y); stack.append(y)
        if min(l[uv].uv.x for x in comp for l in x.link_loops) > 0.85:
            kill += comp
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    bm.to_mesh(o.data); bm.free()
    print(o.name, 'cornée retirée :', len(kill), 'sommets')


for o in meshes:
    if 'high-poly' in o.name or o.name.lower().endswith('eyes'):
        drop_cornea(o)
    # On retire les aides MakeHuman (yeux, dents… cachés), mais on garde la peau sous les vêtements.
    for mask in [m for m in o.modifiers if m.type == 'MASK']:
        if mask.invert_vertex_group or mask.vertex_group not in o.vertex_groups:
            continue
        gi = o.vertex_groups[mask.vertex_group].index
        bm = bmesh.new(); bm.from_mesh(o.data)
        deform = bm.verts.layers.deform.active
        kill = [v for v in bm.verts if not (gi in v[deform] and v[deform][gi] > 0)]
        bmesh.ops.delete(bm, geom=kill, context='VERTS')
        bm.to_mesh(o.data); bm.free()
    for m in list(o.modifiers):
        if m.type != 'ARMATURE':
            o.modifiers.remove(m)
    old = o.data.materials[0] if o.data.materials else None
    low = o.name.lower()
    hair = any(k in low for k in ('eyebrow', 'eyelash', 'hair', 'bob', 'afro', 'long', 'braid', 'ponytail', 'short'))
    big = o is body or 'suit' in low
    o.data.materials.clear()
    o.data.materials.append(material(o.name.replace('Human.', ''), images(old), hair, 2048 if big else 1024, 0.62 if o is body else 0.85))
    keep = {b.name for b in rig.data.bones}
    for vg in list(o.vertex_groups):
        if vg.name not in keep:
            o.vertex_groups.remove(vg)
    print(o.name, 'sommets', len(o.data.vertices))

for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
if rig.animation_data:
    rig.animation_data_clear()

bpy.ops.export_scene.gltf(
    filepath=out, export_format='GLB', use_selection=False,
    export_skins=True, export_morph=True, export_morph_normal=False, export_animations=False,
    export_apply=False, export_yup=True, export_image_format='JPEG', export_jpeg_quality=86,
)
print('OK', out)
