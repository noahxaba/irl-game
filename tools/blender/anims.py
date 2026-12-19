"""Crée les animations repos / marche / course sur le squelette MakeHuman (rig par défaut)."""
import math
pb = rig.pose.bones
FPS = 30
scene.render.fps = FPS

def set_rot(name, x=0, y=0, z=0):
    b = pb[name]; b.rotation_mode = 'XYZ'
    b.rotation_euler = (math.radians(x), math.radians(y), math.radians(z))
    b.keyframe_insert('rotation_euler')

ANIMATED = ['upperarm01.L', 'upperarm01.R', 'lowerarm01.L', 'lowerarm01.R', 'upperleg01.L', 'upperleg01.R',
            'lowerleg01.L', 'lowerleg01.R', 'foot.L', 'foot.R', 'spine03', 'spine01', 'neck01']

def pose(t, kind):
    """t = phase 0..2π"""
    s, c = math.sin(t), math.cos(t)
    if kind == 'idle':
        b = math.sin(t) * 1.5
        set_rot('upperarm01.L', z=-42 + b); set_rot('upperarm01.R', z=42 - b)
        set_rot('lowerarm01.L', x=-8); set_rot('lowerarm01.R', x=-8)
        for n in ['upperleg01.L', 'upperleg01.R', 'lowerleg01.L', 'lowerleg01.R', 'foot.L', 'foot.R']: set_rot(n)
        set_rot('spine03', x=b * 0.6); set_rot('spine01'); set_rot('neck01', x=-b * 0.4)
        return
    walk = kind == 'walk'
    thigh, knee, arm, elbow = (26, 38, 22, 12) if walk else (38, 75, 38, 70)
    set_rot('upperleg01.L', x=-thigh * s); set_rot('upperleg01.R', x=thigh * s)
    set_rot('lowerleg01.L', x=6 + knee * max(0.0, -math.sin(t - 0.9)))
    set_rot('lowerleg01.R', x=6 + knee * max(0.0, math.sin(t - 0.9)))
    set_rot('foot.L', x=-8 * c); set_rot('foot.R', x=8 * c)
    set_rot('upperarm01.L', x=-arm * s, z=-44); set_rot('upperarm01.R', x=arm * s, z=44)
    set_rot('lowerarm01.L', x=-elbow); set_rot('lowerarm01.R', x=-elbow)
    set_rot('spine03', y=(6 if walk else 10) * s); set_rot('spine01', y=-(4 if walk else 7) * s)
    set_rot('neck01', y=-(3 if walk else 5) * s)

def make_action(name, kind, frames):
    rig.animation_data_create()
    act = bpy.data.actions.new(name)
    rig.animation_data.action = act
    for f in range(0, frames + 1, 2):
        scene.frame_set(f + 1)
        pose(2 * math.pi * f / frames, kind)
    # Boucle parfaite : la dernière clé = la première.
    act.use_fake_user = True
    track = rig.animation_data.nla_tracks.new(); track.name = name
    track.strips.new(name, 1, act)
    rig.animation_data.action = None
    return act

make_action('idle', 'idle', 90)
make_action('walk', 'walk', 32)
make_action('run', 'run', 20)
# Pour le rendu de contrôle : jouer une animation.
if globals().get('TEST_ACTION'):
    rig.animation_data.action = bpy.data.actions[TEST_ACTION]
    for t in rig.animation_data.nla_tracks: t.mute = True
# Remettre la pose de repos (A-pose) pour l'export.
for b in pb:
    b.rotation_mode = 'XYZ'; b.rotation_euler = (0, 0, 0)
