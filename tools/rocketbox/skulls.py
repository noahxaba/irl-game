"""Mesure le crâne de chaque personne (sommets de la tête au-dessus des yeux) et écrit src/characters/skulls.ts.
À lancer depuis la racine du dépôt : python3 tools/rocketbox/skulls.py"""
import json,struct,glob,os
import numpy as np
res={}
shell=[]
painted=[]
for f in sorted(glob.glob('public/models/people/*.glb')):
    d=open(f,'rb').read(); l=struct.unpack('<I',d[12:16])[0]; j=json.loads(d[20:20+l])
    bin_off=20+l+8; B=d[bin_off:]
    def acc(i):
        a=j['accessors'][i]; v=j['bufferViews'][a['bufferView']]
        n={'SCALAR':1,'VEC3':3,'MAT4':16}[a['type']]
        off=v.get('byteOffset',0)+a.get('byteOffset',0); st=v.get('byteStride',n*4)
        return np.ndarray((a['count'],n),dtype=np.float32,buffer=B,offset=off,strides=(st,4)).copy()
    mats=[m['name'] for m in j['materials']]
    prims=j['meshes'][0]['primitives']
    hs=[p for p in prims if mats[p['material']]=='head']
    if not hs: continue
    head=hs[0]
    pos=acc(head['attributes']['POSITION'])
    skin=j['skins'][0]; ib=acc(skin['inverseBindMatrices'])
    names=[j['nodes'][n]['name'] for n in skin['joints']]
    m=ib[names.index('face_LEye')].reshape(4,4).T
    eyeY=np.linalg.inv(m)[1,3]
    sk=pos[pos[:,1]>eyeY+0.015]
    if len(sk)==0: print('vide',f,eyeY,pos[:,1].min(),pos[:,1].max(), j['bufferViews'][j['accessors'][head['attributes']['POSITION']]['bufferView']].get('byteStride')); continue
    pid=os.path.basename(f)[:-4]
    res[pid]=(sk.max(0)-sk.min(0)).round(3).tolist()
    # Cheveux modelés dans la tête elle-même (carré, cheveux longs dans le dos) : sommets de la tête sous le menton
    # plus larges que le cou ou loin derrière.
    e=np.linalg.inv(ib[names.index('face_LEye')].reshape(4,4).T)[:3,3]
    r=pos-np.array([0,e[1],e[2]])
    band=r[(r[:,1]<-0.07)&(r[:,1]>-0.13)]
    if np.abs(band[:,0]).max()>0.085 or band[:,2].min()<-0.2: shell.append(pid)
    elif 'opacity' not in mats: painted.append(pid)
lines = ['// Généré par tools/rocketbox/skulls.py : taille du crâne (x, y, z en m) au-dessus des yeux, pour proposer',
         '// seulement les coiffures qui tiennent sur un visage donné (même critère que hairFits).',
         'export const SKULLS: Record<string, [number, number, number]> = {']
for k, v in res.items():
    lines.append('  %s: [%s],' % (k, ', '.join('%.3f' % x for x in v)))
lines.append('};')
lines.append('')
lines.append('// Coiffures modelées dans la tête (on ne peut ni les enlever ni les donner).')
lines.append('export const HAIR_IN_HEAD = new Set([%s]);' % ', '.join("'%s'" % x for x in shell))
lines.append('// Cheveux courts peints sur la tête : ce visage peut porter une autre coiffure, mais n\'en donne pas.')
lines.append('export const HAIR_PAINTED = new Set([%s]);' % ', '.join("'%s'" % x for x in painted))
open('src/characters/skulls.ts', 'w').write('\n'.join(lines) + '\n')
