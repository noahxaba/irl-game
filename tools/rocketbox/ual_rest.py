"""
Lit la pose de repos du squelette des clips de mouvement (public/models/ual_moves.glb) et écrit la
position monde de chaque os (repère du jeu : +Y en haut, le personnage regarde vers +Z) dans ual_rest.json.
convert.py s'en sert pour mettre chaque avatar Rocketbox dans la même pose de repos (bras, jambes, doigts).
  python3 ual_rest.py ../../public/models/ual_moves.glb ual_rest.json
"""
import json, struct, sys

def qmul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return [aw*bx + ax*bw + ay*bz - az*by, aw*by - ax*bz + ay*bw + az*bx, aw*bz + ax*by - ay*bx + az*bw, aw*bw - ax*bx - ay*by - az*bz]

def qrot(q, v):
    x, y, z, w = q
    p = qmul(qmul(q, [v[0], v[1], v[2], 0]), [-x, -y, -z, w])
    return p[:3]

d = open(sys.argv[1], 'rb').read()
n = struct.unpack('<I', d[12:16])[0]
j = json.loads(d[20:20 + n])
nodes = j['nodes']
parent = {}
for i, nd in enumerate(nodes):
    for c in nd.get('children', []):
        parent[c] = i
out = {}
def world(i):
    nd = nodes[i]
    t = nd.get('translation', [0, 0, 0]); r = nd.get('rotation', [0, 0, 0, 1]); s = nd.get('scale', [1, 1, 1])
    # Le nœud au-dessus de « root » est retourné d'un demi-tour à l'export : on l'ignore (comme mocap.ts).
    if nd.get('name') == 'root' or i not in parent:
        return [0, 0, 0], [0, 0, 0, 1], s if nd.get('name') == 'root' else [1, 1, 1]
    pp, pq, ps = world(parent[i])
    lt = [t[k] * ps[k] for k in range(3)]
    p = qrot(pq, lt)
    return [pp[k] + p[k] for k in range(3)], qmul(pq, r), [ps[k] * s[k] for k in range(3)]
for i, nd in enumerate(nodes):
    if 'name' in nd and nd['name'] not in ('root', 'Armature'):
        out[nd['name']] = [round(v, 5) for v in world(i)[0]]
json.dump(out, open(sys.argv[2], 'w'), indent=0)
print(len(out), out['upperarm_l'], out['lowerarm_l'], out['hand_l'], out['thigh_l'], out['foot_l'], out['Head'])
