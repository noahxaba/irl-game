"""Fabrique les vrais vêtements (maillages séparés, avec épaisseur et ourlets nets) sur les corps UBC.

Usage : python -I build_clothes.py -- ubc_male.glb clothes_m.glb [apercu.blend]

Pour chaque vêtement : copie du corps, lissage (le tissu ne colle plus aux muscles), écart au corps
borné (ni collant ni flottant), découpe par une surface implicite (ourlets droits, col arrondi),
bords ramenés exactement sur la ligne de coupe, épaisseur, puis poids d'os repris du corps.
Les zones reprennent celles de src/characters/stylized.ts (mêmes repères d'os, coordonnées glTF :
x à gauche du perso, y en haut, z vers l'avant).
"""
import sys, math
import bpy, bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = argv[0], argv[1]
BLEND = argv[2] if len(argv) > 2 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
body = next(o for o in bpy.data.objects if o.type == 'MESH' and o.name.lower().startswith('superhero'))
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o is not body:
        bpy.data.objects.remove(o)


def g2b(x, y, z):
    """glTF (y en haut) -> Blender (z en haut)."""
    return Vector((x, -z, y))


def b2g(v):
    return (v.x, v.z, -v.y)


def bone(n):
    h = arm.matrix_world @ arm.data.bones[n].head_local
    return b2g(h)


M = {
    'pelvisY': bone('pelvis')[1], 'waistY': bone('spine_01')[1], 'neckY': bone('neck_01')[1],
    'shoulderX': bone('upperarm_l')[0], 'elbowX': bone('lowerarm_l')[0], 'wristX': bone('hand_l')[0],
    'armY': bone('upperarm_l')[1], 'kneeY': bone('calf_l')[1], 'ankleY': bone('foot_l')[1],
    'torsoZ': bone('spine_02')[2],
    'hipX': abs(bone('thigh_l')[0]), 'legZ': bone('calf_l')[2], 'armZ': bone('lowerarm_l')[2],
}
print('repères', {k: round(v, 3) for k, v in M.items()})


def ss(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


# Lignes de coupe partagées avec le shader (stylized.ts : GARMENT_LINES).
HEM_TOP = mix(M['pelvisY'], M['waistY'], 0.3)


def crew_neck(x, z, drop=0.0):
    """Col rond : remonte sur les épaules, descend devant."""
    ax = abs(x)
    return M['neckY'] - 0.03 - drop + 0.07 * ss(0.055, 0.13, ax) - 0.035 * (1 - ss(0.0, 0.09, ax)) * ss(-0.03, 0.03, z)


def f_tshirt(x, y, z):
    return min(y - HEM_TOP, crew_neck(x, z) - y, (M['shoulderX'] + M['elbowX']) / 2 - abs(x))


def f_long(x, y, z):
    return min(y - (HEM_TOP - 0.025), crew_neck(x, z, -0.008) - y, M['wristX'] - 0.03 - abs(x))


def f_tank(x, y, z):
    ax = abs(x)
    neck = M['neckY'] - 0.05 + 0.085 * ss(0.06, 0.11, ax) - 0.09 * (1 - ss(0.0, 0.085, ax)) * ss(-0.03, 0.03, z)
    # Emmanchure : le bord remonte en arrondi jusqu'à la bretelle.
    lim = mix(M['shoulderX'] - 0.025, 0.125, ss(M['armY'] - 0.17, M['armY'] - 0.05, y))
    return min(y - HEM_TOP, neck - y, lim - ax)


def f_jacket(x, y, z):
    ax = abs(x)
    neck = M['neckY'] + 0.01 + 0.05 * ss(0.05, 0.13, ax) - 0.07 * ss(M['torsoZ'] - 0.01, M['torsoZ'] + 0.06, z)
    open_w = (0.035 + 0.05 * ss(M['waistY'] + 0.25, M['neckY'], y)) * ss(M['torsoZ'] - 0.02, M['torsoZ'] + 0.03, z)
    return min(y - (M['pelvisY'] - 0.03), neck - y, M['wristX'] - 0.035 - ax, ax - open_w + (0.0 if z > M['torsoZ'] else 1.0))


def f_pants(x, y, z):
    return min(M['waistY'] + 0.02 - y, y - (M['ankleY'] + 0.06), 0.3 - abs(x))


def f_shorts(x, y, z):
    return min(M['waistY'] + 0.02 - y, y - (M['kneeY'] + 0.05), 0.3 - abs(x))


def active(o):
    for s in bpy.context.view_layer.objects.selected:
        s.select_set(False)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)


def apply_all(o):
    active(o)
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def copy_body(name):
    o = body.copy()
    o.data = body.data.copy()
    o.name = name
    o.data.name = name
    bpy.context.scene.collection.objects.link(o)
    o.shape_key_clear()
    o.modifiers.clear()
    return o


def weld(me, dist=2e-4):
    """Sommets confondus (coutures d'UV) : un même numéro, pour qu'ils bougent et se coupent ensemble."""
    kd = KDTree(len(me.vertices))
    for v in me.vertices:
        kd.insert(v.co, v.index)
    kd.balance()
    canon = [-1] * len(me.vertices)
    m = 0
    for v in me.vertices:
        if canon[v.index] >= 0:
            continue
        for _, j, _ in kd.find_range(v.co, dist):
            if canon[j] < 0:
                canon[j] = m
        m += 1
    return canon, m


def bvh_of(o):
    me = o.data
    return BVHTree.FromPolygons([v.co.copy() for v in me.vertices], [tuple(p.vertices) for p in me.polygons])


BODY_BVH = None


def hang_from(pos, rst, part, k):
    """Le tissu tombe : autour d'un axe (buste, jambe, bras), il ne se resserre pas sous le point le plus large
    au-dessus de lui (poitrine, cuisse, épaule). k = part du rayon gardée (1 = tombe droit)."""
    sh, wr = M['shoulderX'], M['wristX']
    items = []
    for i, r in enumerate(rst):
        x, y, z = r
        if part == 'buste':
            if not (abs(x) < sh - 0.04 and y < M['armY'] - 0.07 and y > M['pelvisY'] - 0.2):
                continue
            c = Vector((0.0, -M['torsoZ'], 0.0))
            p = pos[i]
            d = Vector((p.x - c.x, p.y - c.y))
            t = M['armY'] - 0.07 - p.z
            ang = math.atan2(d.y, d.x * 0.8)
        elif part == 'jambe':
            if not (y < M['pelvisY'] - 0.09 and y > M['ankleY'] + 0.02):
                continue
            sx = 1.0 if x > 0 else -1.0
            p = pos[i]
            hip, ank = Vector((sx * M['hipX'], -M['legZ'], M['pelvisY'] - 0.09)), Vector((sx * M['hipX'] * 0.95, -M['legZ'] + 0.01, M['ankleY']))
            ax = (ank - hip).normalized()
            t = (p - hip).dot(ax)
            q = p - (hip + ax * t)
            d = Vector((q.x, q.y))
            ang = math.atan2(d.y, d.x)
        else:
            if not (abs(x) > sh + 0.02 and abs(x) < wr):
                continue
            sx = 1.0 if x > 0 else -1.0
            p = pos[i]
            t = abs(p.x) - sh - 0.02
            d = Vector((p.y + M['armZ'], p.z - M['armY']))
            ang = math.atan2(d.y, d.x)
        items.append((i, ang, d, d.length, t, 1 if x > 0 else 0))
    if not items:
        return
    import numpy as np
    A = np.array([it[1] for it in items])
    R = np.array([it[3] for it in items])
    T = np.array([it[4] for it in items])
    S = np.array([it[5] for it in items])
    for i, ang, d, r, t, side in items:
        da = np.abs((A - ang + math.pi) % (2 * math.pi) - math.pi)
        sel = (da < 0.25) & (T <= t) & ((S == side) | (part == 'buste'))
        want = R[sel].max() * k if sel.any() else 0.0
        if r < want and r > 1e-4:
            g = d * (want / r - 1.0)
            if part == 'jambe':
                pos[i] = pos[i] + Vector((g.x, g.y, 0.0))
            elif part == 'buste':
                pos[i] = pos[i] + Vector((g.x, g.y, 0.0))
            else:
                pos[i] = pos[i] + Vector((0.0, g.x, g.y))


def drape(o, smooth, near, far, over=(), hang=(), planes=()):
    """Tissu lisse : lissage de Taubin (enlève les muscles sans rétrécir), puis écart au corps entre near et far
    (et au-dessus des vêtements portés dessous). Les sommets dédoublés aux coutures d'UV bougent ensemble."""
    me = o.data
    n = len(me.vertices)
    canon, m = weld(me)
    pos = [Vector() for _ in range(m)]
    for v in me.vertices:
        pos[canon[v.index]] = v.co.copy()
    nb = [set() for _ in range(m)]
    for e in me.edges:
        a, b = canon[e.vertices[0]], canon[e.vertices[1]]
        if a != b:
            nb[a].add(b)
            nb[b].add(a)
    nb = [list(x) for x in nb]
    # Bords (ourlets, col) : ils gardent leur hauteur (ou leur distance à l'épaule pour les manches),
    # sinon le lissage les fait glisser et l'ourlet se déforme.
    count = {}
    for poly in me.polygons:
        vs = [canon[i] for i in poly.vertices]
        for i in range(len(vs)):
            e = tuple(sorted((vs[i], vs[(i + 1) % len(vs)])))
            count[e] = count.get(e, 0) + 1
    lock = {}
    bnb = {}
    for (a, b), c in count.items():
        if c == 1:
            for i in (a, b):
                lock[i] = None
            bnb.setdefault(a, []).append(b)
            bnb.setdefault(b, []).append(a)
    for i in lock:
        lock[i] = None
    rst = [None] * m
    for v in me.vertices:
        rst[canon[v.index]] = b2g(v.co)

    for i in lock:
        p = pos[i]
        sleeve = any(ax == 'x' and abs(abs(p.x) - val) < 0.01 for ax, val in planes)
        lock[i] = ('x', p.x) if sleeve else ('z', p.z)

    def hold():
        for i, (ax, val) in lock.items():
            if ax == 'x':
                pos[i].x = val
            else:
                pos[i].z = val

    def step(k):
        avg = [sum((pos[j] for j in nb[i]), Vector()) / len(nb[i]) if nb[i] else pos[i] for i in range(m)]
        for i in range(m):
            pos[i] = pos[i] + (avg[i] - pos[i]) * k
        hold()

    def band(tree, lo, hi):
        for i in range(m):
            loc, nrm, _, d = tree.find_nearest(pos[i])
            if loc is None:
                continue
            side = (pos[i] - loc).dot(nrm)
            # Faces internes (bouche, oreilles) ou normales douteuses : on ne déplace jamais de plus de 4 cm.
            t = lo if side < lo else hi if hi is not None and side > hi else None
            if t is not None and abs(t - side) < 0.04:
                pos[i] = pos[i] + nrm * (t - side)
        hold()

    for it in range(int(30 * smooth)):
        step(0.5)
        step(-0.53)
        if it % 10 == 9:
            band(BODY_BVH, near, far)
    for h in hang:
        hang_from(pos, rst, *h)
    for it in range(12):
        step(0.5)
        step(-0.53)
        if it % 3 == 2:
            band(BODY_BVH, near, far)
        for t, off in over:
            band(t, off, None)
    # Bords bien réguliers : lissage le long de chaque boucle (col, emmanchures, ourlets).
    for _ in range(20):
        new = {}
        for i, ns in bnb.items():
            if len(ns) == 2:
                new[i] = pos[i] * 0.5 + (pos[ns[0]] + pos[ns[1]]) * 0.25
        for i, c in new.items():
            pos[i] = c
        hold()
        # La rangée juste derrière le bord suit, pour ne pas créer de pli.
        for i in bnb:
            for j in nb[i]:
                if j not in bnb:
                    pos[j] = pos[j] * 0.7 + sum((pos[k] for k in nb[j]), Vector()) / len(nb[j]) * 0.3
    # Sommets instables loin du vêtement (doigts, intérieur de la bouche) : jamais plus de 8 cm de leur place.
    for v in me.vertices:
        p = pos[canon[v.index]]
        if (p - v.co).length > 0.08:
            p = v.co + (p - v.co).normalized() * 0.08
        v.co = p
    me.update()


def cut(o, f, rest, planes=()):
    """Découpe exacte le long de f = 0 (calculée au repos) : chaque triangle traversé est recoupé sur la ligne,
    donc les ourlets et le col suivent la courbe voulue, sans escalier ni sommet déplacé."""
    me = o.data
    me.calc_loop_triangles()
    canon, _ = weld(me)
    P, F = {}, {}
    for v in me.vertices:
        c = canon[v.index]
        P[c] = v.co.copy()
        F[c] = f(*rest[v.index])
    verts, index = [], {}

    def vid(k):
        if k not in index:
            if k[0] == 'v':
                verts.append(P[k[1]])
            else:
                a, b = k[1], k[2]
                t = F[a] / (F[a] - F[b])
                verts.append(P[a].lerp(P[b], t))
            index[k] = len(verts) - 1
        return index[k]

    def edge(a, b):
        return ('e', a, b) if a < b else ('e', b, a)

    faces = []
    for tri in me.loop_triangles:
        c = [canon[i] for i in tri.vertices]
        if len(set(c)) < 3:
            continue
        ins = [F[i] >= 0 for i in c]
        n = sum(ins)
        if n == 0:
            continue
        if n == 3:
            faces.append([vid(('v', i)) for i in c])
            continue
        # On fait tourner le triangle pour que le sommet « seul » soit le premier.
        for r in range(3):
            cc = c[r:] + c[:r]
            ii = ins[r:] + ins[:r]
            if (n == 1 and ii[0]) or (n == 2 and not ii[0]):
                break
        a, b, d = cc
        if n == 1:
            faces.append([vid(('v', a)), vid(edge(a, b)), vid(edge(a, d))])
        else:
            eb, ed = vid(edge(a, b)), vid(edge(a, d))
            faces.append([eb, vid(('v', b)), vid(('v', d))])
            faces.append([eb, vid(('v', d)), ed])
    new = bpy.data.meshes.new(o.name)
    new.from_pydata([tuple(v) for v in verts], [], faces)
    new.validate()
    bm = bmesh.new()
    bm.from_mesh(new)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    # Fines lamelles créées par la coupe près d'un sommet : on les fond.
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=0.002)
    # Petits îlots isolés (bouts de doigts, etc.) : on ne garde que les grandes pièces.
    bm.faces.ensure_lookup_table()
    islands, seen = [], set()
    for fc in bm.faces:
        if fc in seen:
            continue
        stack, isl = [fc], []
        seen.add(fc)
        while stack:
            c = stack.pop()
            isl.append(c)
            for e in c.edges:
                for nf in e.link_faces:
                    if nf not in seen:
                        seen.add(nf)
                        stack.append(nf)
        islands.append(isl)
    big = max(len(i) for i in islands)
    bmesh.ops.delete(bm, geom=[fc for i in islands if len(i) < big * 0.05 for fc in i], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bmesh.ops.triangulate(bm, faces=bm.faces)
    # Bord un peu adouci le long de la boucle (garde la ligne, enlève les petites cassures).
    border = [v for v in bm.verts if v.is_boundary]
    # Ourlets droits : les bords proches d'un plan de coupe (ourlet du bas, manches) y sont posés exactement.
    for v in border:
        g = b2g(v.co)
        for axis, val in planes:
            c = abs(g[0]) if axis == 'x' else g[1]
            if abs(c - val) < 0.03:
                if axis == 'x':
                    v.co.x = math.copysign(val, v.co.x)
                else:
                    v.co.z = val
    for _ in range(6):
        new_co = {}
        for v in border:
            nb = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
            if len(nb) == 2:
                new_co[v] = v.co * 0.5 + (nb[0].co + nb[1].co) * 0.25
        for v, c in new_co.items():
            v.co = c
        for v in border:
            for axis, val in planes:
                c = abs(v.co.x) if axis == 'x' else v.co.z
                if abs(c - val) < 0.03:
                    if axis == 'x':
                        v.co.x = math.copysign(val, v.co.x)
                    else:
                        v.co.z = val
    bm.to_mesh(new)
    bm.free()
    old = o.data
    o.data = new
    bpy.data.meshes.remove(old)


def finish(o, thick):
    """Épaisseur vers l'intérieur, face intérieure marquée (uv.x = 1), poids des os repris du corps, rattaché au squelette."""
    m = o.modifiers.new('epaisseur', 'SOLIDIFY')
    m.thickness = thick
    m.offset = -1
    m.use_even_offset = False
    m.use_quality_normals = True
    m.shell_vertex_group = 'interieur'
    if 'interieur' not in o.vertex_groups:
        o.vertex_groups.new(name='interieur')
    apply_all(o)
    # Uv : x = 1 sur la face intérieure du tissu (plus sombre dans le shader).
    me = o.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    uv = me.uv_layers.new(name='UVMap')
    gi = o.vertex_groups['interieur'].index
    inner = [any(g.group == gi and g.weight > 0.5 for g in v.groups) for v in me.vertices]
    for loop in me.loops:
        uv.data[loop.index].uv = (1.0 if inner[loop.vertex_index] else 0.0, 0.0)
    o.vertex_groups.remove(o.vertex_groups['interieur'])
    # Poids des os : repris du corps (point de surface le plus proche, interpolés).
    for vg in list(o.vertex_groups):
        o.vertex_groups.remove(vg)
    for vg in body.vertex_groups:
        o.vertex_groups.new(name=vg.name)
    m = o.modifiers.new('poids', 'DATA_TRANSFER')
    m.object = body
    m.use_vert_data = True
    m.data_types_verts = {'VGROUP_WEIGHTS'}
    m.vert_mapping = 'POLYINTERP_NEAREST'
    m.layers_vgroup_select_src = 'ALL'
    m.layers_vgroup_select_dst = 'NAME'
    apply_all(o)
    # Au plus 4 os par sommet, poids normalisés (format glTF).
    for v in o.data.vertices:
        gs = sorted(((g.weight, g.group) for g in v.groups if g.weight > 0.001), reverse=True)
        for g in list(v.groups):
            o.vertex_groups[g.group].remove([v.index])
        gs = gs[:4]
        tot = sum(w for w, _ in gs) or 1.0
        for w, gi in gs:
            o.vertex_groups[gi].add([v.index], w / tot, 'REPLACE')
    for poly in o.data.polygons:
        poly.use_smooth = True
    a = o.modifiers.new('Armature', 'ARMATURE')
    a.object = arm


rest = [b2g(v.co) for v in body.data.vertices]
BODY_BVH = bvh_of(body)

# Corps « lisse » commun : sert de cible pour poser les vêtements les uns sur les autres.
GARMENTS = [
    # nom, zone, lissage, écart min, écart max, épaisseur, posé sur, tombé (partie, part du rayon)
    ('bas_long', f_pants, 1.2, 0.008, 0.09, 0.005, [], [('jambe', 0.82)]),
    ('bas_court', f_shorts, 1.2, 0.009, 0.09, 0.005, [], [('jambe', 0.93)]),
    ('haut_tshirt', f_tshirt, 1.6, 0.01, 0.09, 0.004, [('bas_long', 0.012)], [('buste', 0.96), ('bras', 0.9)]),
    ('haut_debardeur', f_tank, 1.4, 0.009, 0.09, 0.0035, [('bas_long', 0.012)], [('buste', 0.93)]),
    ('haut_long', f_long, 1.8, 0.013, 0.09, 0.007, [('bas_long', 0.014)], [('buste', 0.98), ('bras', 0.86)]),
    ('veste', f_jacket, 1.8, 0.022, 0.06, 0.007, [('bas_long', 0.014), ('haut_tshirt', 0.01)], [('buste', 0.98), ('bras', 0.72)]),
]
# Plans des ourlets droits (axe glTF, valeur).
PLANES = {
    'bas_long': [('y', M['ankleY'] + 0.06)],
    'bas_court': [('y', M['kneeY'] + 0.05)],
    'haut_tshirt': [('y', HEM_TOP), ('x', (M['shoulderX'] + M['elbowX']) / 2)],
    'haut_debardeur': [('y', HEM_TOP)],
    'haut_long': [('y', HEM_TOP - 0.025), ('x', M['wristX'] - 0.03)],
    'veste': [('y', M['pelvisY'] - 0.03), ('x', M['wristX'] - 0.035)],
}
made = {}
outer = {}
for name, f, sm, near, far, thick, over, hang in GARMENTS:
    o = copy_body(name)
    cut(o, f, rest, PLANES[name])
    drape(o, sm, near, far, [(bvh_of(outer[t]), off) for t, off in over], hang, PLANES[name])
    # Copie de la surface extérieure, cible des vêtements portés par-dessus.
    keep = o.copy()
    keep.data = o.data.copy()
    keep.name = name + '_surface'
    bpy.context.scene.collection.objects.link(keep)
    outer[name] = keep
    finish(o, thick)
    made[name] = o
    print(name, len(o.data.vertices), 'sommets', len(o.data.polygons), 'faces')

for k in outer.values():
    bpy.data.objects.remove(k)

if BLEND:
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)

# Export : squelette + vêtements (le corps n'est pas exporté).
bpy.data.objects.remove(body)
for s in bpy.context.view_layer.objects.selected:
    s.select_set(False)
for o in made.values():
    o.select_set(True)
arm.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', use_selection=True, export_skins=True, export_morph=False,
    export_animations=False, export_normals=True, export_texcoords=True, export_materials='NONE',
    export_yup=True,
)
print('ok', OUT)
