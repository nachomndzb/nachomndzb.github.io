"""The room, modelled in Blender from code.

Run:  blender -b --factory-startup -P blender/room.py -- [--preview out.png] [--hero] [--bake] [--export]

Everything is authored in three.js coordinates (x right, y up, z towards the
viewer) under one ROOT empty that turns them into Blender's Z-up world, so the
numbers here match scene.js and the glTF comes out in the same space.
Euler angles use three's order ('XYZ' in three is 'ZYX' in Blender).
"""
import bpy, bmesh, math, os, sys, random
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
rng = random.Random(7)

# ---------------------------------------------------------------- scene setup
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene
ROOT = bpy.data.objects.new('ROOT', None)
scn.collection.objects.link(ROOT)
ROOT.rotation_euler = (math.pi / 2, 0, 0)

COLL = {}
def coll(name):
    if name not in COLL:
        c = bpy.data.collections.new(name); scn.collection.children.link(c); COLL[name] = c
    return COLL[name]

def link(ob, group='static', parent=None):
    coll(group).objects.link(ob)
    ob.parent = parent or ROOT
    ob.rotation_mode = 'ZYX'
    return ob

def hexcol(h, a=1.0):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return (*lin, a)

# ---------------------------------------------------------------- materials
MATS = {}
def node_mat(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs[0], out.inputs[0])
    MATS[name] = m
    return m, nt, bsdf

def simple(name, color, rough=0.5, metal=0.0, coat=0.0, spec=0.5, emit=None, emit_strength=0.0):
    m, nt, b = node_mat(name)
    b.inputs['Base Color'].default_value = hexcol(color)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    if emit:
        b.inputs['Emission Color'].default_value = hexcol(emit); b.inputs['Emission Strength'].default_value = emit_strength
    return m

def tex_coord(nt, scale=1.0):
    tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (scale, scale, scale)
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    return mp.outputs['Vector']

def ramp(nt, inp, stops):
    r = nt.nodes.new('ShaderNodeValToRGB'); el = r.color_ramp.elements
    el[0].position, el[0].color = stops[0][0], hexcol(stops[0][1])
    el[1].position, el[1].color = stops[-1][0], hexcol(stops[-1][1])
    for p, c in stops[1:-1]:
        e = el.new(p); e.color = hexcol(c)
    nt.links.new(inp, r.inputs[0])
    return r.outputs[0]

def bump(nt, b, height, strength, distance=0.002):
    bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = strength; bp.inputs['Distance'].default_value = distance
    nt.links.new(height, bp.inputs['Height']); nt.links.new(bp.outputs[0], b.inputs['Normal'])

def mat_beech():
    m, nt, b = node_mat('beech')
    v = tex_coord(nt, 1.0)
    sep = nt.nodes.new('ShaderNodeMapping'); sep.inputs['Scale'].default_value = (1.0, 22.0, 1.0)  # stretch along x: straight grain
    nt.links.new(v, sep.inputs['Vector'])
    n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 9; n.inputs['Detail'].default_value = 6; n.inputs['Distortion'].default_value = 0.4
    nt.links.new(sep.outputs[0], n.inputs['Vector'])
    w = nt.nodes.new('ShaderNodeTexWave'); w.wave_type = 'BANDS'; w.bands_direction = 'Y'; w.inputs['Scale'].default_value = 30; w.inputs['Distortion'].default_value = 6; w.inputs['Detail'].default_value = 3
    nt.links.new(v, w.inputs['Vector'])
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'FLOAT'; mix.inputs['Factor'].default_value = 0.35
    nt.links.new(n.outputs['Fac'], mix.inputs[2]); nt.links.new(w.outputs['Fac'], mix.inputs[3])
    col = ramp(nt, mix.outputs[0], [(0.25, '#b98a55'), (0.55, '#d6ae78'), (0.85, '#e7c896')])
    nt.links.new(col, b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.38; b.inputs['Coat Weight'].default_value = 0.25; b.inputs['Coat Roughness'].default_value = 0.2
    bump(nt, b, mix.outputs[0], 0.08)
    return m

def mat_plaster():
    m, nt, b = node_mat('plaster')
    v = tex_coord(nt, 1.0)
    vo = nt.nodes.new('ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 160; vo.feature = 'SMOOTH_F1'; vo.inputs['Smoothness'].default_value = 0.6
    nt.links.new(v, vo.inputs['Vector'])
    n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 3; n.inputs['Detail'].default_value = 4
    nt.links.new(v, n.inputs['Vector'])
    col = ramp(nt, n.outputs['Fac'], [(0.3, '#cdbf9f'), (0.7, '#ddd2b6')])
    nt.links.new(col, b.inputs['Base Color'])
    inv = nt.nodes.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1.0
    nt.links.new(vo.outputs['Distance'], inv.inputs[1])
    b.inputs['Roughness'].default_value = 0.95
    bump(nt, b, inv.outputs[0], 0.55, 0.004)
    return m

def mat_terrazzo():
    m, nt, b = node_mat('terrazzo')
    v = tex_coord(nt, 1.0)
    chips = []
    for sc, seedcol in ((55, 0), (120, 1), (260, 2)):
        vo = nt.nodes.new('ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = sc; vo.inputs['Randomness'].default_value = 1
        nt.links.new(v, vo.inputs['Vector'])
        chips.append(vo)
    base = hexcol('#cdbf9f')
    pal = ['#6e4123', '#9a5a2b', '#c98a45', '#3b2718', '#e2cfa6', '#a8713a', '#54301c', '#b58a4e', '#7d7468']
    cur = None
    for i, vo in enumerate(chips):
        # a chip where the cell's own distance is small; its colour from the cell colour
        sel = nt.nodes.new('ShaderNodeMath'); sel.operation = 'LESS_THAN'; sel.inputs[1].default_value = 0.28 - i * 0.04
        nt.links.new(vo.outputs['Distance'], sel.inputs[0])
        hue = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(vo.outputs['Color'], hue.inputs[0])
        cr = ramp(nt, hue.outputs[0], [(k / (len(pal) - 1), pal[(k + i * 3) % len(pal)]) for k in range(len(pal))])
        mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
        if cur is None: mix.inputs[6].default_value = base
        else: nt.links.new(cur, mix.inputs[6])
        nt.links.new(cr, mix.inputs[7]); nt.links.new(sel.outputs[0], mix.inputs['Factor'])
        cur = mix.outputs[2]
    # 40 cm tiles with a thin darker joint
    br = nt.nodes.new('ShaderNodeTexBrick'); br.inputs['Scale'].default_value = 2.5; br.offset = 0; br.inputs['Mortar Size'].default_value = 0.004
    br.inputs['Brick Width'].default_value = 1.0; br.inputs['Row Height'].default_value = 1.0
    nt.links.new(v, br.inputs['Vector'])
    joint = nt.nodes.new('ShaderNodeMix'); joint.data_type = 'RGBA'
    nt.links.new(cur, joint.inputs[6]); joint.inputs[7].default_value = hexcol('#7a6a52')
    nt.links.new(br.outputs['Fac'], joint.inputs['Factor'])
    nt.links.new(joint.outputs[2], b.inputs['Base Color'])
    n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 8; nt.links.new(v, n.inputs['Vector'])
    rr = ramp(nt, n.outputs['Fac'], [(0.3, '#2a2a2a'), (0.7, '#555555')])
    nt.links.new(rr, b.inputs['Roughness'])
    bump(nt, b, br.outputs['Fac'], 0.3, 0.001)
    return m

def mat_cloth(name, color):
    m, nt, b = node_mat(name)
    v = tex_coord(nt, 1.0)
    w = nt.nodes.new('ShaderNodeTexWave'); w.inputs['Scale'].default_value = 400; nt.links.new(v, w.inputs['Vector'])
    b.inputs['Base Color'].default_value = hexcol(color); b.inputs['Roughness'].default_value = 1.0
    b.inputs['Sheen Weight'].default_value = 0.6
    b.inputs['Transmission Weight'].default_value = 0.35
    bump(nt, b, w.outputs['Fac'], 0.15, 0.0005)
    return m

def mat_image(name, path, rough=0.8):
    m, nt, b = node_mat(name)
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(path)
    uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'UVMap'; nt.links.new(uvn.outputs[0], t.inputs['Vector'])
    nt.links.new(t.outputs['Color'], b.inputs['Base Color']); b.inputs['Roughness'].default_value = rough
    return m

def mat_pad():
    m, nt, b = node_mat('pad')
    tc = nt.nodes.new('ShaderNodeUVMap'); tc.uv_map = 'UVMap'
    ck = nt.nodes.new('ShaderNodeTexChecker'); ck.inputs['Scale'].default_value = 4
    ck.inputs['Color1'].default_value = hexcol('#c8322e'); ck.inputs['Color2'].default_value = hexcol('#2d7dd2')
    nt.links.new(tc.outputs[0], ck.inputs['Vector'])
    vo = nt.nodes.new('ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 4; vo.inputs['Randomness'].default_value = 0
    nt.links.new(tc.outputs[0], vo.inputs['Vector'])
    pal = ramp(nt, vo.outputs['Color'], [(0, '#c8322e'), (0.2, '#e8a02a'), (0.4, '#7b3fa0'), (0.6, '#2aa36b'), (0.8, '#f0e14a'), (1, '#1d3a8a')])
    nt.links.new(pal, b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.95
    return m

def build_materials():
    mat_beech(); mat_plaster(); mat_terrazzo()
    simple('beige', '#d8cba6', 0.5, coat=0.1)
    simple('beige_dark', '#bdb08c', 0.55)
    simple('keycap', '#ddd3b4', 0.55)
    simple('keycap_dark', '#a89c7c', 0.55)
    simple('navy', '#1d3a8a', 0.45)
    simple('plastic', '#16181d', 0.55)
    simple('rubber', '#0d0e10', 0.85)
    simple('dark_metal', '#25282e', 0.38, metal=0.85)
    simple('lamp_enamel', '#1f3b2e', 0.35, coat=0.6)
    simple('chrome', '#c9ced4', 0.18, metal=1.0)
    simple('white', '#e6e3da', 0.45)
    simple('paint_white', '#ece9e0', 0.6)
    simple('ceiling', '#efece4', 0.9)
    simple('marble', '#e9e4da', 0.22, coat=0.4)
    simple('vinyl', '#1e3f8f', 0.45, coat=0.4)
    simple('ceramic', '#f1ece0', 0.25, coat=0.8)
    simple('coffee', '#2a160b', 0.08, coat=1.0)
    simple('paper', '#f3f1ea', 0.9)
    simple('cardboard', '#b08a5a', 0.9)
    simple('frame_wood', '#2a211b', 0.55)
    simple('book_blue', '#3b4a6b', 0.8); simple('book_ochre', '#9b7a2d', 0.8); simple('book_red', '#6b3b3b', 0.8)
    simple('floppy_blue', '#2346a6', 0.35); simple('floppy_black', '#111216', 0.35); simple('floppy_red', '#a8282a', 0.35)
    simple('metal_shutter', '#b9bcc0', 0.5, metal=0.6)
    simple('nokia', '#1d2f5a', 0.35, coat=0.6)
    simple('screen_dark', '#0b0d0c', 0.2)
    simple('cable', '#cfc6a8', 0.6)
    simple('cable_black', '#141518', 0.6)
    simple('pen_blue', '#1f4fb0', 0.4)
    simple('label', '#f0f0ea', 0.9)
    simple('cd', '#b7bcc4', 0.12, metal=0.9)
    simple('jewel', '#0c0c0c', 0.25, coat=0.6)
    simple('led_green', '#000000', 0.5, emit='#3cff6a', emit_strength=6)
    simple('bulb', '#ffffff', 0.3, emit='#ffd2a0', emit_strength=60)
    simple('crt_screen', '#050706', 0.25, emit='#cfe3ff', emit_strength=1.2)
    mat_cloth('sheer', '#e6dcc6'); mat_cloth('bedspread', '#7a2e2a')
    mat_image('photo', os.path.join(REPO, 'photo.jpg'), 0.7)
    mat_pad()

# ---------------------------------------------------------------- geometry helpers
def mesh_ob(name, bm, mat, group='static', parent=None):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    if mat: me.materials.append(MATS[mat] if isinstance(mat, str) else mat)
    return link(ob, group, parent)

def place(ob, x, y, z, rot=None, scale=None):
    ob.location = (x, y, z)
    if rot: ob.rotation_euler = rot
    if scale: ob.scale = scale
    return ob

def bevel(ob, width, segs=3):
    if width <= 0: return ob
    m = ob.modifiers.new('bevel', 'BEVEL'); m.width = width; m.segments = segs; m.limit_method = 'ANGLE'; m.harden_normals = False
    return ob

def smooth(ob):
    for p in ob.data.polygons: p.use_smooth = True
    return ob

def box(name, w, h, d, mat, x, y, z, rad=0.0, rot=None, group='static', parent=None, segs=3):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(w, h, d), verts=bm.verts)
    ob = place(mesh_ob(name, bm, mat, group, parent), x, y, z, rot)
    return smooth(bevel(ob, rad, segs)) if rad else ob

def cyl(name, r1, r2, h, mat, x, y, z, segs=32, rot=None, group='static', parent=None, rad=0.0, cap=True):
    """Along three's +y, like THREE.CylinderGeometry (r1 top, r2 bottom)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, segments=segs, radius1=r2, radius2=r1, depth=h)
    bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi / 2, 3, 'X'), verts=bm.verts)  # z-axis cone -> y-axis
    ob = place(mesh_ob(name, bm, mat, group, parent), x, y, z, rot)
    smooth(ob)
    if rad: bevel(ob, rad, 2)
    return ob

def sphere(name, r, mat, x, y, z, scale=None, group='static', parent=None, segs=24):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=segs // 2, radius=r)
    return smooth(place(mesh_ob(name, bm, mat, group, parent), x, y, z, scale=scale))

def plane(name, w, h, mat, x, y, z, rot=None, group='static', parent=None, sub=0):
    """A w x h plane facing +z (three's PlaneGeometry)."""
    bm = bmesh.new(); bm.loops.layers.uv.new(); bmesh.ops.create_grid(bm, x_segments=sub + 1, y_segments=sub + 1, size=0.5, calc_uvs=True)
    bmesh.ops.scale(bm, vec=(w, h, 1), verts=bm.verts)
    for f in bm.faces: f.smooth = True
    return place(mesh_ob(name, bm, mat, group, parent), x, y, z, rot)

def torus(name, R, r, mat, x, y, z, rot=None, group='static', parent=None, arc=2 * math.pi):
    bm = bmesh.new(); n, m = 40, 12
    verts = []
    for i in range(n + 1):
        a = arc * i / n
        ring = []
        for j in range(m):
            b = 2 * math.pi * j / m
            ring.append(bm.verts.new(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b))))
        verts.append(ring)
    for i in range(n):
        for j in range(m):
            bm.faces.new((verts[i][j], verts[i + 1][j], verts[i + 1][(j + 1) % m], verts[i][(j + 1) % m]))
    if arc >= 2 * math.pi - 1e-6: bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    return smooth(place(mesh_ob(name, bm, mat, group, parent), x, y, z, rot))

def tube(name, pts, r, mat, group='static', parent=None):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 3; cu.resolution_u = 16
    sp = cu.splines.new('NURBS'); sp.points.add(len(pts) - 1)
    for p, co in zip(sp.points, pts): p.co = (*co, 1)
    sp.use_endpoint_u = True; sp.order_u = 4
    ob = bpy.data.objects.new(name, cu); cu.materials.append(MATS[mat])
    return link(ob, group, parent)

def text(name, body, size, mat, x, y, z, font, rot=None, align='LEFT', depth=0.0, group='static', parent=None, spacing=1.0):
    cu = bpy.data.curves.new(name, 'FONT'); cu.body = body; cu.size = size; cu.font = font; cu.extrude = depth
    cu.align_x = align; cu.space_character = spacing
    ob = bpy.data.objects.new(name, cu); cu.materials.append(MATS[mat])
    return place(link(ob, group, parent), x, y, z, rot)

LAMP_TARGET = (0.1, 0.76, -0.22)

def aim(ob, target, axis='-Y'):
    """Turn ob so its local axis points at a three-space target (keeps its location)."""
    bpy.context.view_layer.update()
    w = ob.matrix_world
    loc = w.translation.copy()
    d = (ROOT.matrix_world @ Vector(target)) - loc
    q = d.to_track_quat(axis, 'Z')
    ob.matrix_world = Matrix.LocRotScale(loc, q, w.to_scale())

def group(name, x, y, z, rot=None, parent=None):
    e = bpy.data.objects.new(name, None); link(e, 'static', parent); return place(e, x, y, z, rot)

# ---------------------------------------------------------------- the room
def build():
    build_materials()
    fb = bpy.data.fonts.load(os.path.join(HERE, 'fonts', 'BricolageGrotesque-VF.ttf'))
    fv = bpy.data.fonts.load(os.path.join(HERE, 'fonts', 'VT323-Regular.ttf'))

    # shell: a closed room 5.2 x 2.7, back wall (window) at z=-1.7, open wardrobe wall behind the camera
    X0, X1, ZB, ZF, H = -2.6, 2.6, -1.6, 2.6, 2.7
    floor = plane('floor', X1 - X0, ZF - ZB, 'terrazzo', 0, 0, (ZB + ZF) / 2, rot=(-math.pi / 2, 0, 0))
    plane('ceiling', X1 - X0, ZF - ZB, 'ceiling', 0, H, (ZB + ZF) / 2, rot=(math.pi / 2, 0, 0))
    plane('wall_l', ZF - ZB, H, 'plaster', X0, H / 2, (ZB + ZF) / 2, rot=(0, math.pi / 2, 0))
    plane('wall_r', ZF - ZB, H, 'plaster', X1, H / 2, (ZB + ZF) / 2, rot=(0, -math.pi / 2, 0))
    plane('wall_f', X1 - X0, H, 'plaster', 0, H / 2, ZF, rot=(0, math.pi, 0))
    # back wall with the window hole (x -0.4..1.1, y 1.02..2.08)
    WX0, WX1, WY0, WY1 = -0.4, 1.1, 1.02, 2.08
    T = 0.22
    box('wall_b1', WX0 - X0, H, T, 'plaster', (X0 + WX0) / 2, H / 2, ZB - T / 2)
    box('wall_b2', X1 - WX1, H, T, 'plaster', (WX1 + X1) / 2, H / 2, ZB - T / 2)
    box('wall_b3', WX1 - WX0, WY0, T, 'plaster', (WX0 + WX1) / 2, WY0 / 2, ZB - T / 2)
    box('wall_b4', WX1 - WX0, H - WY1, T, 'plaster', (WX0 + WX1) / 2, (WY1 + H) / 2, ZB - T / 2)
    # skirting all round
    for nm, w, x, z, ry in (('sk_b', X1 - X0, 0, ZB + 0.008, 0), ('sk_l', ZF - ZB, X0 + 0.008, (ZB + ZF) / 2, math.pi / 2), ('sk_r', ZF - ZB, X1 - 0.008, (ZB + ZF) / 2, math.pi / 2)):
        box(nm, w, 0.08, 0.014, 'terrazzo', x, 0.04, z, rad=0.003, rot=(0, ry, 0))
    # marble sill, aluminium sliding window, roller-shutter box and half-lowered slats (persiana)
    box('sill', WX1 - WX0 + 0.12, 0.03, 0.3, 'marble', (WX0 + WX1) / 2, WY0 - 0.015, ZB - 0.07, rad=0.004)
    fx, fy = (WX0 + WX1) / 2, (WY0 + WY1) / 2
    fw, fh, fz = WX1 - WX0, WY1 - WY0, ZB - 0.12
    for nm, w, h, x, y in (('wf_t', fw, 0.05, fx, WY1 - 0.025), ('wf_b', fw, 0.05, fx, WY0 + 0.025), ('wf_l', 0.05, fh, WX0 + 0.025, fy), ('wf_r', 0.05, fh, WX1 - 0.025, fy)):
        box(nm, w, h, 0.07, 'white', x, y, fz, rad=0.004)
    for i, (x, dz) in enumerate(((fx - fw / 4 + 0.01, 0.02), (fx + fw / 4 - 0.01, -0.02))):  # two sliding sashes
        sw, sh = fw / 2 + 0.01, fh - 0.08
        for nm, w, h, xx, yy in (('t', sw, 0.04, x, fy + sh / 2 - 0.02), ('b', sw, 0.04, x, fy - sh / 2 + 0.02), ('l', 0.04, sh, x - sw / 2 + 0.02, fy), ('r', 0.04, sh, x + sw / 2 - 0.02, fy)):
            box(f'sash{i}_{nm}', w, h, 0.035, 'white', xx, yy, fz + dz, rad=0.003)
    box('shutter_box', fw + 0.06, 0.24, 0.05, 'paint_white', fx, WY1 + 0.12, ZB + 0.012, rad=0.004)
    slat_h = 0.045
    for i in range(5):  # persiana lowered a little, slats in the top of the opening, outside the glass
        box(f'slat{i}', fw - 0.02, slat_h - 0.006, 0.012, 'metal_shutter', fx, WY1 - 0.02 - i * slat_h, ZB - 0.2, rad=0.003, rot=(0.12, 0, 0))
    box('shutter_strap', 0.02, 0.9, 0.003, 'paint_white', WX1 + 0.1, 1.45, ZB + 0.002)
    box('shutter_winder', 0.06, 0.14, 0.02, 'paint_white', WX1 + 0.1, 1.0, ZB + 0.01, rad=0.006)
    # radiator under the window: fins as a single array-modifier object
    fins = box('radiator', 0.045, 0.5, 0.07, 'paint_white', fx - 0.45, 0.46, ZB + 0.06, rad=0.008)
    ar = fins.modifiers.new('arr', 'ARRAY'); ar.count = 19; ar.relative_offset_displace = (1.12, 0, 0)
    fins.modifiers.move(1, 0)
    for xx in (fx - 0.47, fx + 0.47):
        cyl(f'rad_leg{xx:.2f}', 0.012, 0.012, 0.21, 'paint_white', xx, 0.105, ZB + 0.06, segs=12)
    cyl('rad_pipe', 0.011, 0.011, 1.05, 'paint_white', fx, 0.66, ZB + 0.06, segs=12, rot=(0, 0, math.pi / 2))
    # round Schuko outlet and a light switch
    cyl('outlet', 0.042, 0.042, 0.012, 'white', 0.25, 0.3, ZB + 0.006, rot=(math.pi / 2, 0, 0), rad=0.004)
    box('switch', 0.08, 0.08, 0.012, 'white', X0 + 0.006, 1.1, 1.9, rad=0.004, rot=(0, math.pi / 2, 0))
    # curtain on a rod at the right of the window: a folded sheet
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=60, y_segments=20, size=0.5)
    for v in bm.verts:
        x, y = v.co.x, v.co.y
        v.co.x = x * 0.55; v.co.y = y * 1.6
        v.co.z = math.sin(x * 34) * 0.028 + math.sin(x * 9 + 1) * 0.015 + (0.5 - y) * 0.01 * math.sin(x * 20)
    bmesh.ops.subdivide_edges(bm, edges=[], cuts=0)
    cur = mesh_ob('curtain', bm, 'sheer'); smooth(place(cur, WX1 + 0.05, 1.5, ZB + 0.08))
    cyl('curtain_rod', 0.009, 0.009, 1.9, 'chrome', fx + 0.15, 2.34, ZB + 0.08, segs=12, rot=(0, 0, math.pi / 2))
    # the timeline poster on the left of the window
    pg = group('poster', -1.3, 1.5, ZB + 0.012)
    box('poster_frame', 0.64, 0.86, 0.02, 'plastic', 0, 0, 0, rad=0.004, parent=pg)
    plane('poster_paper', 0.6, 0.82, 'paper', 0, 0, 0.0105, parent=pg)
    stops = (('2015', 'OVIEDO'), ('2020', 'MADRID'), ('2021', 'GENÈVE'), ('2026', 'ABU DHABI'))
    box('poster_line', 0.004, 0.6, 0.001, 'plastic', -0.21, -0.03, 0.0112, parent=pg)
    for i, (yr, city) in enumerate(stops):
        yy = 0.24 - i * 0.18
        cyl(f'poster_dot{i}', 0.012, 0.012, 0.002, 'navy', -0.21, yy, 0.0115, rot=(math.pi / 2, 0, 0), parent=pg)
        text(f'poster_y{i}', yr, 0.03, 'plastic', -0.17, yy + 0.022, 0.0112, fb, parent=pg)
        text(f'poster_c{i}', city, 0.07, 'plastic', -0.17, yy - 0.032, 0.0112, fb, parent=pg)
    text('poster_title', 'A MAP OF ME', 0.045, 'navy', -0.25, 0.33, 0.0112, fb, parent=pg)

    # ---- the beech desk
    box('desk_top', 1.9, 0.03, 0.8, 'beech', 0, 0.745, -0.45, rad=0.008)
    box('desk_side_l', 0.03, 0.73, 0.72, 'beech', -0.935, 0.365, -0.47, rad=0.004)
    box('desk_side_r', 0.03, 0.73, 0.72, 'beech', 0.935, 0.365, -0.47, rad=0.004)
    box('desk_shelf', 0.6, 0.025, 0.7, 'beech', -0.62, 0.3, -0.47, rad=0.004)
    box('desk_back', 1.86, 0.12, 0.018, 'beech', 0, 0.67, -0.83, rad=0.003)
    box('paper_box', 0.48, 0.25, 0.33, 'navy', -0.62, 0.4375, -0.45, rad=0.006)
    plane('paper_box_label', 0.4, 0.14, 'label', -0.62, 0.44, -0.2845)
    # a drawer pedestal at the right with three drawers
    box('pedestal', 0.42, 0.6, 0.66, 'beech', 0.68, 0.32, -0.45, rad=0.004)
    for i in range(3):
        y = 0.52 - i * 0.19
        box(f'drawer{i}', 0.4, 0.175, 0.018, 'beech', 0.68, y, -0.115, rad=0.003)
        box(f'handle{i}', 0.12, 0.012, 0.016, 'chrome', 0.68, y + 0.05, -0.1, rad=0.004)

    # ---- beige tower PC on the desk at the left
    tg = group('tower', -0.66, 0.76, -0.5)
    box('tower_case', 0.19, 0.42, 0.45, 'beige', 0, 0.21, 0, rad=0.008, parent=tg)
    box('tower_front', 0.18, 0.41, 0.012, 'beige_dark', 0, 0.21, 0.226, rad=0.004, parent=tg)
    box('tower_stripe', 0.014, 0.4, 0.004, 'navy', 0.078, 0.21, 0.233, parent=tg)
    for i, y in enumerate((0.365, 0.32)):  # 5.25" bays: CD-ROM with tray line and eject button
        box(f'bay{i}', 0.15, 0.04, 0.008, 'beige', -0.008, y, 0.234, rad=0.002, parent=tg)
        box(f'bay{i}_slot', 0.12, 0.003, 0.003, 'plastic', -0.012, y - 0.008, 0.238, parent=tg)
        box(f'bay{i}_btn', 0.012, 0.006, 0.004, 'beige_dark', 0.05, y - 0.012, 0.239, rad=0.001, parent=tg)
    box('floppy', 0.1, 0.024, 0.008, 'beige', -0.02, 0.268, 0.234, rad=0.002, parent=tg)
    box('floppy_slot', 0.08, 0.003, 0.003, 'plastic', -0.025, 0.266, 0.238, parent=tg)
    box('floppy_btn', 0.01, 0.006, 0.004, 'beige_dark', 0.04, 0.26, 0.238, parent=tg)
    cyl('power_btn', 0.013, 0.013, 0.008, 'beige_dark', -0.03, 0.12, 0.234, rot=(math.pi / 2, 0, 0), parent=tg, rad=0.002)
    cyl('reset_btn', 0.005, 0.005, 0.005, 'beige_dark', 0.0, 0.12, 0.234, rot=(math.pi / 2, 0, 0), parent=tg)
    for i in range(9):
        box(f'tower_vent{i}', 0.13, 0.004, 0.003, 'plastic', -0.01, 0.04 + i * 0.008, 0.2335, parent=tg)
    text('tower_badge', 'PENTIUM III', 0.012, 'navy', -0.06, 0.19, 0.2335, fb, parent=tg)

    # ---- the CRT monitor
    mg = group('monitor', 0.03, 0.76, -0.55)
    cyl('mon_foot', 0.12, 0.13, 0.025, 'beige', 0, 0.0125, 0.02, parent=mg, rad=0.004)
    box('mon_neck', 0.2, 0.04, 0.16, 'beige', 0, 0.04, 0.02, rad=0.012, parent=mg)
    box('mon_front', 0.42, 0.38, 0.1, 'beige', 0, 0.245, 0.13, rad=0.018, parent=mg)
    # tapered rear: a lofted box from the front block to the small back
    bm = bmesh.new()
    def rect(z, w, h, y=0.245):
        return [bm.verts.new((sx * w / 2, y + sy * h / 2, z)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    a, b2 = rect(0.08, 0.4, 0.36), rect(-0.24, 0.26, 0.24, 0.23)
    for i in range(4): bm.faces.new((a[i], a[(i + 1) % 4], b2[(i + 1) % 4], b2[i]))
    bm.faces.new(list(reversed(b2)))
    rear = bevel(smooth(mesh_ob('mon_rear', bm, 'beige', parent=mg)), 0.02, 3)
    for i in range(6):
        box(f'mon_vent{i}', 0.15, 0.003, 0.004, 'beige_dark', 0, 0.34 - i * 0.012, -0.235, parent=mg)
    # bezel lip and the slightly bulged tube
    bm = bmesh.new(); bm.loops.layers.uv.new(); bmesh.ops.create_grid(bm, x_segments=40, y_segments=30, size=0.5, calc_uvs=True)
    for v in bm.verts:
        x, y = v.co.x * 2, v.co.y * 2
        v.co.x *= 0.34; v.co.y *= 0.255; v.co.z = 0.012 * (1 - x * x * 0.85) * (1 - y * y * 0.85)
    tube_ob = mesh_ob('crt_screen', bm, 'crt_screen', group='dynamic', parent=mg); smooth(place(tube_ob, 0, 0.245, 0.181))
    # inset ring around the tube
    bm = bmesh.new()
    ow, oh, iw, ih = 0.375, 0.29, 0.342, 0.257
    outer = [bm.verts.new(c) for c in ((-ow / 2, -oh / 2, 0), (ow / 2, -oh / 2, 0), (ow / 2, oh / 2, 0), (-ow / 2, oh / 2, 0))]
    inner = [bm.verts.new(c) for c in ((-iw / 2, -ih / 2, -0.012), (iw / 2, -ih / 2, -0.012), (iw / 2, ih / 2, -0.012), (-iw / 2, ih / 2, -0.012))]
    for i in range(4): bm.faces.new((outer[i], outer[(i + 1) % 4], inner[(i + 1) % 4], inner[i]))
    place(mesh_ob('mon_bezel', bm, 'beige_dark', parent=mg), 0, 0.245, 0.181 + 0.0005)
    for i, x in enumerate((0.06, 0.08, 0.1, 0.12)):
        box(f'mon_btn{i}', 0.012, 0.008, 0.006, 'beige_dark', x, 0.07, 0.181, rad=0.002, parent=mg)
    cyl('mon_power', 0.009, 0.009, 0.008, 'beige_dark', 0.16, 0.07, 0.181, rot=(math.pi / 2, 0, 0), parent=mg, rad=0.002)
    text('mon_brand', 'SYNCMASTER', 0.012, 'beige_dark', -0.16, 0.066, 0.181, fb, parent=mg)

    # speakers flanking the monitor
    for i, sx in enumerate((-0.4, 0.31)):
        sg = group(f'spk{i}', sx, 0.76, -0.72)
        box(f'spk{i}_body', 0.08, 0.18, 0.12, 'beige', 0, 0.09, 0, rad=0.008, parent=sg)
        cyl(f'spk{i}_cone', 0.026, 0.026, 0.006, 'rubber', 0, 0.11, 0.06, rot=(math.pi / 2, 0, 0), parent=sg, rad=0.002)
        cyl(f'spk{i}_dust', 0.01, 0.01, 0.008, 'plastic', 0, 0.11, 0.062, rot=(math.pi / 2, 0, 0), parent=sg)
        cyl(f'spk{i}_port', 0.011, 0.011, 0.006, 'plastic', 0, 0.045, 0.06, rot=(math.pi / 2, 0, 0), parent=sg)
        cyl(f'spk{i}_vol', 0.008, 0.008, 0.01, 'beige_dark', 0.025, 0.02, 0.062, rot=(math.pi / 2, 0, 0), parent=sg)

    # ---- beige keyboard with real keys
    kg = group('keyboard', 0.03, 0.762, -0.16, rot=(0.06, 0, 0))
    box('kb_case', 0.47, 0.028, 0.18, 'beige', 0, 0.012, 0, rad=0.008, parent=kg)
    box('kb_well', 0.45, 0.006, 0.155, 'beige_dark', 0, 0.025, 0.004, parent=kg)
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:  # a keycap: tapered top
        v.co.x *= 0.0185 * (0.78 if v.co.y > 0 else 1); v.co.z *= 0.0185 * (0.78 if v.co.y > 0 else 1); v.co.y *= 0.011
    key_me = bpy.data.meshes.new('key'); bm.to_mesh(key_me); bm.free()
    P = 0.0215
    rows = [(15, 0), (15, 0), (14, 0.25), (13, 0.5), (12, 0.75)]
    keys = []
    for r, (n, off) in enumerate(rows):
        for i in range(n):
            keys.append((-0.205 + (i + off) * P, -0.055 + r * P, 'keycap' if 0 < i < n - 1 else 'keycap_dark'))
    keys.append((-0.205 + 4 * P, -0.055 + 5 * P, 'keycap'))  # space bar row handled below
    for i in range(12):
        keys.append((-0.205 + (i + 0.5) * P + (0.012 if i > 3 else 0) + (0.012 if i > 7 else 0), -0.055 - 1.25 * P, 'keycap_dark'))  # F row
    for r in range(5):
        for i in range(4):
            keys.append((0.13 + i * P, -0.055 + r * P, 'keycap'))
    for i, (x, z, m) in enumerate(keys):
        if z > -0.055 + 4.5 * P and x < 0.1:
            continue
        ob = bpy.data.objects.new(f'key{i}', key_me.copy()); ob.data.materials.append(MATS[m])
        bevel(link(ob, 'static', kg), 0.0025, 2); smooth(ob)
        place(ob, x, 0.032, z)
    space = box('space', 0.12, 0.011, 0.0185, 'keycap', -0.06, 0.032, -0.055 + 5 * P, rad=0.0025, parent=kg)
    for i, w in enumerate((0.03, 0.03, 0.03)):
        box(f'mod_l{i}', w, 0.011, 0.0185, 'keycap_dark', -0.19 + i * 0.033, 0.032, -0.055 + 5 * P, rad=0.0025, parent=kg)
        box(f'mod_r{i}', w, 0.011, 0.0185, 'keycap_dark', 0.03 + i * 0.033, 0.032, -0.055 + 5 * P, rad=0.0025, parent=kg)

    # mousepad, ball mouse and the cables to the tower
    plane('mousepad', 0.22, 0.18, 'pad', 0.42, 0.7625, -0.2, rot=(-math.pi / 2, 0, 0.1))
    ms = sphere('mouse', 1.0, 'beige', 0.42, 0.778, -0.2, scale=(0.03, 0.019, 0.05))
    ms.rotation_euler = (0, 0.15, 0)
    box('mouse_split', 0.001, 0.012, 0.03, 'beige_dark', 0.42, 0.792, -0.218, rot=(0, 0.15, 0))
    tube('mouse_cable', [(0.42, 0.775, -0.25), (0.4, 0.765, -0.5), (0.1, 0.765, -0.82), (-0.5, 0.765, -0.8), (-0.62, 0.8, -0.74)], 0.0028, 'cable')
    tube('kb_cable', [(0.03, 0.775, -0.25), (0.0, 0.765, -0.5), (-0.35, 0.765, -0.8), (-0.6, 0.78, -0.76), (-0.64, 0.86, -0.74)], 0.0028, 'cable')
    tube('mon_cable', [(0.03, 0.85, -0.79), (0.05, 0.765, -0.86), (0.08, 0.3, -0.9), (0.24, 0.3, -1.58)], 0.004, 'cable_black')
    tube('lamp_cable', [(0.88, 0.77, -0.8), (0.9, 0.765, -0.88), (0.94, 0.4, -0.9), (0.3, 0.02, -1.4), (0.25, 0.3, -1.59)], 0.003, 'cable_black')

    # ---- printer, CDs, floppies, mug, pen, books, the Nokia
    pr = group('printer', 0.58, 0.76, -0.7)
    box('pr_body', 0.36, 0.15, 0.26, 'beige_dark', 0, 0.075, 0, rad=0.014, parent=pr)
    box('pr_lid', 0.32, 0.04, 0.2, 'beige', 0, 0.165, -0.01, rad=0.01, parent=pr)
    box('pr_tray_out', 0.26, 0.004, 0.14, 'plastic', 0, 0.1, 0.16, rot=(0.12, 0, 0), parent=pr)
    box('pr_tray_in', 0.22, 0.006, 0.2, 'beige_dark', 0, 0.21, -0.14, rot=(-0.9, 0, 0), parent=pr)
    plane('pr_paper_in', 0.19, 0.24, 'paper', 0, 0.24, -0.135, rot=(-0.9, 0, 0), parent=pr)
    plane('pr_paper_out', 0.19, 0.12, 'paper', 0, 0.104, 0.16, rot=(-math.pi / 2 + 0.12, 0, 0), parent=pr)
    for i, c in enumerate(('led_green',)):
        box(f'pr_btn{i}', 0.014, 0.006, 0.01, 'beige', 0.13, 0.12, 0.13, rad=0.002, parent=pr)
    jc = group('cdcase', -0.3, 0.76, -0.13, rot=(0, -0.2, 0))
    box('jewel_base', 0.142, 0.01, 0.125, 'jewel', 0, 0.005, 0, rad=0.002, parent=jc)
    cyl('cd', 0.058, 0.058, 0.0012, 'cd', 0, 0.011, 0, segs=64, parent=jc)
    cyl('cd_hole', 0.0075, 0.0075, 0.0014, 'jewel', 0, 0.0112, 0, segs=24, parent=jc)
    for i, (m, dx, ry) in enumerate((('floppy_blue', 0, 0.1), ('floppy_black', 0.004, -0.05), ('floppy_red', -0.003, 0.2))):
        fg = group(f'floppy{i}', -0.05 + dx, 0.762 + i * 0.0035, -0.02, rot=(0, ry, 0))
        box(f'floppy{i}_body', 0.09, 0.0033, 0.094, m, 0, 0, 0, rad=0.001, parent=fg)
        box(f'floppy{i}_shutter', 0.05, 0.0036, 0.03, 'chrome', 0.0, 0.0, -0.032, parent=fg)
        box(f'floppy{i}_label', 0.07, 0.0036, 0.05, 'label', 0, 0, 0.018, parent=fg)
    mug = group('mug', -0.46, 0.76, -0.33)
    cyl('mug_body', 0.042, 0.038, 0.1, 'ceramic', 0, 0.05, 0, segs=48, parent=mug, cap=True)
    torus('mug_handle', 0.026, 0.007, 'ceramic', -0.045, 0.055, 0, rot=(0, 0, math.pi / 2), parent=mug, arc=math.pi * 1.15)
    cyl('coffee', 0.038, 0.038, 0.002, 'coffee', 0, 0.088, 0, segs=48, parent=mug)
    cyl('pen', 0.004, 0.004, 0.15, 'pen_blue', -0.2, 0.766, -0.06, rot=(0, 0.4, math.pi / 2), segs=12)
    for i, (m, w, h, dd, ry, y) in enumerate((('book_blue', 0.17, 0.03, 0.24, 0, 0.015), ('book_ochre', 0.16, 0.024, 0.23, 0.1, 0.042), ('book_red', 0.15, 0.022, 0.22, -0.08, 0.065))):
        box(f'book{i}', w, h, dd, m, -0.84, 0.76 + y, -0.78, rad=0.003, rot=(0, ry, 0))
        box(f'book{i}_pages', w - 0.008, h - 0.006, dd - 0.01, 'paper', -0.84 + 0.004, 0.76 + y, -0.78, rot=(0, ry, 0))
    nk = group('nokia', 0.3, 0.762, -0.03, rot=(0, -0.4, 0))
    box('nokia_body', 0.048, 0.02, 0.113, 'nokia', 0, 0.01, 0, rad=0.009, parent=nk)
    box('nokia_screen', 0.03, 0.002, 0.024, 'screen_dark', 0, 0.0205, -0.026, rad=0.002, parent=nk)
    box('nokia_keys', 0.034, 0.002, 0.045, 'keycap_dark', 0, 0.0205, 0.025, rad=0.004, parent=nk)
    # CD tower: a stack of jewel cases at the back right
    for i in range(7):
        box(f'cdstack{i}', 0.142, 0.01, 0.125, 'jewel', 0.86, 0.765 + i * 0.0105, -0.42, rad=0.002, rot=(0, (i % 3 - 1) * 0.04, 0))

    # ---- the portrait in a standing frame
    fg = group('frame', -0.8, 0.763, -0.16, rot=(-0.1, 0.5, 0))
    box('frame_border', 0.2, 0.2, 0.014, 'frame_wood', 0, 0.1, 0, rad=0.004, parent=fg)
    plane('frame_mat', 0.174, 0.174, 'paper', 0, 0.1, 0.0072, parent=fg)
    ph = plane('photo', 0.15, 0.15, 'photo', 0, 0.1, 0.0076, parent=fg, group='dynamic')
    box('frame_stand', 0.06, 0.16, 0.005, 'plastic', 0, 0.07, -0.035, rot=(0.4, 0, 0), parent=fg)

    # ---- articulated desk lamp leaning over the keyboard
    lg = group('lamp', 0.88, 0.76, -0.8, rot=(0, math.pi * 0.9, 0))
    cyl('lamp_base', 0.07, 0.078, 0.024, 'dark_metal', 0, 0.012, 0, parent=lg, rad=0.004)
    cyl('lamp_arm1', 0.007, 0.007, 0.34, 'dark_metal', 0.042, 0.185, 0, rot=(0, 0, -0.25), parent=lg)
    cyl('lamp_arm1b', 0.004, 0.004, 0.33, 'chrome', 0.05, 0.19, 0.012, rot=(0, 0, -0.25), parent=lg)
    tube('lamp_spring', [(0.88 + 0.0, 0.79, -0.8), (0.88, 0.9, -0.81), (0.87, 1.0, -0.82)], 0.004, 'chrome', parent=None)
    sphere('lamp_joint', 0.016, 'dark_metal', 0.084, 0.35, 0, parent=lg)
    cyl('lamp_arm2', 0.007, 0.007, 0.3, 'dark_metal', 0.205, 0.437, 0, rot=(0, 0, -0.95), parent=lg)
    sphere('lamp_joint2', 0.013, 'dark_metal', 0.325, 0.525, 0, parent=lg)
    # shade: a lathe so it has thickness and a rolled rim
    prof = [(0.018, 0.07), (0.022, 0.068), (0.04, 0.04), (0.09, -0.06), (0.1, -0.07), (0.098, -0.072), (0.088, -0.06), (0.036, 0.038), (0.016, 0.064)]
    bm = bmesh.new(); segs = 48; ring = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        ring.append([bm.verts.new((r * math.cos(a), y, r * math.sin(a))) for r, y in prof])
    for i in range(segs):
        for j in range(len(prof) - 1):
            bm.faces.new((ring[i][j], ring[(i + 1) % segs][j], ring[(i + 1) % segs][j + 1], ring[i][j + 1]))
    shade = smooth(mesh_ob('lamp_shade', bm, 'lamp_enamel', parent=lg)); place(shade, 0.33, 0.5, 0)
    aim(shade, LAMP_TARGET, '-Y')
    blb = sphere('lamp_bulb', 0.022, 'bulb', 0, -0.03, 0, parent=shade, group='dynamic'); blb.visible_shadow = False

    # ---- the stool and a bed corner at the left
    st = group('stool', 0.5, 0, 0.42, rot=(0, 0.3, 0))
    cyl('stool_seat', 0.17, 0.17, 0.05, 'vinyl', 0, 0.47, 0, parent=st, rad=0.012, segs=48)
    cyl('stool_ring', 0.16, 0.16, 0.02, 'plastic', 0, 0.435, 0, parent=st)
    for i in range(4):
        a = i * math.pi / 2 + math.pi / 4
        cyl(f'stool_leg{i}', 0.011, 0.011, 0.46, 'plastic', math.cos(a) * 0.14, 0.215, math.sin(a) * 0.14, rot=(math.sin(a) * 0.12, 0, -math.cos(a) * 0.12), parent=st)
    torus('stool_foot', 0.15, 0.007, 'chrome', 0, 0.18, 0, rot=(math.pi / 2, 0, 0), parent=st)
    box('bed', 0.95, 0.42, 1.95, 'beech', -2.1, 0.21, 0.6, rad=0.01)
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=30, y_segments=50, size=0.5)
    for v in bm.verts:
        x, y = v.co.x, v.co.y
        v.co.x *= 1.0; v.co.y *= 2.0; v.co.z = 0.012 * math.sin(x * 18 + y * 6) + 0.008 * math.sin(y * 23)
    bs = smooth(mesh_ob('bedspread', bm, 'bedspread')); place(bs, -2.1, 0.43, 0.6, rot=(-math.pi / 2, 0, 0))
    box('pillow', 0.6, 0.12, 0.35, 'paper', -2.1, 0.49, -0.2, rad=0.05)

    # ---- dynamic bits three.js keeps live: LEDs, the window glass
    box('led_power', 0.006, 0.004, 0.004, 'led_green', -0.66 + 0.03, 0.76 + 0.125, -0.5 + 0.235, group='dynamic')
    box('led_hdd', 0.006, 0.004, 0.004, 'led_green', -0.66 + 0.03, 0.76 + 0.11, -0.5 + 0.235, group='dynamic')
    box('led_mon', 0.006, 0.004, 0.004, 'led_green', 0.03 + 0.12, 0.76 + 0.07, -0.55 + 0.185, group='dynamic')

# ---------------------------------------------------------------- lights
LIGHTS = {}
def light(name, kind, layer, energy, color, x, y, z, look=None, size=None, size_y=None, spot=None):
    ld = bpy.data.lights.new(name, kind); ld.energy = energy; ld.color = hexcol(color)[:3]
    if kind == 'AREA':
        ld.shape = 'RECTANGLE'; ld.size = size; ld.size_y = size_y or size
    if kind in ('POINT', 'SPOT') and size: ld.shadow_soft_size = size
    if kind == 'SPOT' and spot: ld.spot_size, ld.spot_blend = spot
    ob = bpy.data.objects.new(name, ld); link(ob, 'lights')
    ob.location = (x, y, z)
    if look:  # point the light's -Z (in Blender local) at a three-space target
        world = lambda p: ROOT.matrix_world @ Vector(p)
        bpy.context.view_layer.update()
        d = world(look) - world((x, y, z))
        ob.rotation_mode = 'QUATERNION'
        ob.rotation_quaternion = (ROOT.matrix_world.to_quaternion().inverted() @ d.to_track_quat('-Z', 'Y'))
    LIGHTS.setdefault(layer, []).append((ob, energy))
    return ob

def build_lights():
    # the desk lamp: a soft spot from inside the shade, plus the glow around the bulb
    bpy.context.view_layer.update()
    bulb = bpy.data.objects['lamp_bulb']; bp = ROOT.matrix_world.inverted() @ bulb.matrix_world.translation
    light('lamp_spot', 'SPOT', 'lamp', 30.0, '#ffb46b', bp.x, bp.y, bp.z, look=LAMP_TARGET, size=0.02, spot=(math.radians(120), 0.5))
    light('lamp_pt', 'POINT', 'lamp', 2.0, '#ffc58a', bp.x, bp.y, bp.z, size=0.03)
    # outside: sodium streetlights below the window and the night sky above
    light('street', 'AREA', 'window', 55, '#ff8c2e', 0.35, 0.6, -3.0, look=(0.35, 1.7, -1.4), size=2.0, size_y=1.0)
    light('sky', 'AREA', 'window', 25, '#5a6c94', 0.35, 3.2, -2.8, look=(0.2, 0.6, -0.6), size=1.6, size_y=1.2)
    # the CRT is its own emitter (crt_screen's emission); this area light adds its reach
    light('crt', 'AREA', 'crt', 2.2, '#cfe3ff', 0.03, 1.005, -0.35, look=(0.03, 0.95, 2.0), size=0.33, size_y=0.25)

def world_setup(strength=0.04):
    w = bpy.data.worlds.new('night'); scn.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = hexcol('#1a2233'); bg.inputs[1].default_value = strength

def render_setup(samples=256, w=1600, h=1000):
    scn.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'METAL'; p.get_devices()
    for dv in p.devices: dv.use = True
    scn.cycles.device = 'GPU'
    scn.cycles.samples = samples; scn.cycles.use_denoising = True
    scn.render.resolution_x, scn.render.resolution_y = w, h
    scn.view_settings.view_transform = 'AgX'; scn.view_settings.look = 'AgX - Medium High Contrast'
    scn.view_settings.exposure = 0.8

def camera(pos, look, lens=32):
    cd = bpy.data.cameras.new('cam'); cd.lens = lens
    ob = bpy.data.objects.new('cam', cd); link(ob, 'lights')
    ob.location = pos
    bpy.context.view_layer.update()
    world = lambda p: ROOT.matrix_world @ Vector(p)
    d = world(look) - world(pos)
    ob.rotation_mode = 'QUATERNION'
    ob.rotation_quaternion = ROOT.matrix_world.to_quaternion().inverted() @ d.to_track_quat('-Z', 'Y')
    scn.camera = ob
    return ob


# ---------------------------------------------------------------- bake: albedo + three light layers per group
SHELL = ('floor', 'ceiling', 'wall_', 'sk_', 'sill', 'wf_', 'sash', 'shutter', 'slat', 'radiator', 'rad_', 'outlet', 'switch',
         'curtain', 'poster', 'bed', 'pillow', 'stool', 'desk_side', 'desk_shelf', 'desk_back', 'paper_box', 'pedestal', 'drawer', 'handle')
LAYERS = ('lamp', 'window', 'crt')

def realize():
    """Every static object becomes a plain mesh with its modifiers applied, parented to ROOT with transforms baked in."""
    bpy.context.view_layer.update()
    obs = [o for o in coll('static').objects]
    for o in obs:
        if o.type in ('CURVE', 'FONT'):
            bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
            bpy.ops.object.convert(target='MESH')
    for o in [o for o in coll('static').objects if o.type == 'MESH']:
        if o.data.users > 1: o.data = o.data.copy()
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
        o.modifiers.clear(); o.data = me
    return [o for o in coll('static').objects if o.type == 'MESH']

def join_group(name, obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:  # every part needs the same UV layer or the join drops the image mapping
        if 'UVMap' not in o.data.uv_layers:
            for u in list(o.data.uv_layers): o.data.uv_layers.remove(u)
            o.data.uv_layers.new(name='UVMap')
    for o in obs:
        o.select_set(True)
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    g = bpy.context.view_layer.objects.active; g.name = name; g.data.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return g

def unwrap(g, margin):
    bpy.ops.object.select_all(action='DESELECT'); g.select_set(True); bpy.context.view_layer.objects.active = g
    uv = g.data.uv_layers.new(name='bake'); g.data.uv_layers.active = uv
    g.data.uv_layers['UVMap'].active_render = True
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=margin, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=margin, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')

def set_target(img):
    for m in MATS.values():
        nt = m.node_tree
        n = nt.nodes.get('__bake__') or nt.nodes.new('ShaderNodeTexImage'); n.name = '__bake__'
        n.image = img; nt.nodes.active = n

def layer_only(layer):
    for lay, items in LIGHTS.items():
        for ob, e in items: ob.data.energy = e if lay == layer else 0.0
    emit = {'lamp': ('bulb',), 'crt': ('crt_screen',), 'window': ()}[layer] if layer else ()
    for nm in ('bulb', 'crt_screen'):
        MATS[nm].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = EMIT[nm] if nm in emit else 0.0
    scn.world.node_tree.nodes['Background'].inputs[1].default_value = WORLD if layer == 'window' else 0.0

def white_lights():
    for items in LIGHTS.values():
        for ob, _ in items: ob.data.color = (1, 1, 1)
    for nm in ('bulb', 'crt_screen'):
        MATS[nm].node_tree.nodes['Principled BSDF'].inputs['Emission Color'].default_value = (1, 1, 1, 1)
    scn.world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)

EMIT, WORLD = {}, 0.0

def bake_all(size, samples, outdir):
    global WORLD
    import numpy as np
    os.makedirs(outdir, exist_ok=True)
    for nm in ('bulb', 'crt_screen'):
        EMIT[nm] = MATS[nm].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value
    WORLD = scn.world.node_tree.nodes['Background'].inputs[1].default_value
    render_setup(samples)
    scn.render.bake.margin = 6
    obs = realize()
    groups = {'shell': [o for o in obs if o.name.startswith(SHELL)], 'desk': [o for o in obs if not o.name.startswith(SHELL)]}
    joined = {k: join_group(k, v) for k, v in groups.items()}
    for k, g in joined.items(): unwrap(g, 0.0015 if k == 'desk' else 0.001)
    white_lights()
    result = {}
    for k, g in joined.items():
        bpy.ops.object.select_all(action='DESELECT'); g.select_set(True); bpy.context.view_layer.objects.active = g
        px = {}
        for pas in ('albedo',) + LAYERS:
            img = bpy.data.images.new(f'{k}_{pas}', size[k], size[k], float_buffer=True, alpha=False)
            img.colorspace_settings.name = 'Non-Color' if pas != 'albedo' else 'Linear Rec.709'
            set_target(img)
            if pas == 'albedo':
                scn.cycles.samples = 16
                bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, use_clear=True, margin=6)
            else:
                scn.cycles.samples = samples
                layer_only(pas)
                bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, use_clear=True, margin=6)
            a = np.array(img.pixels[:], dtype=np.float32).reshape(size[k], size[k], 4)[:, :, :3]
            px[pas] = a
            np.save(os.path.join(outdir, f'{k}_{pas}.npy'), a.astype(np.float16))
            print('baked', k, pas, float(a.mean()), float(a.max()), flush=True)
        result[k] = px
    return joined

def export(joined, path):
    # the static groups keep only their bake UV; dynamic objects keep theirs and their materials
    for g in joined.values():
        for u in [u for u in g.data.uv_layers if u.name != 'bake']: g.data.uv_layers.remove(u)
        g.data.materials.clear()
    for o in coll('dynamic').objects:  # scene.js gives these their live materials
        o.data.materials.clear()
    bpy.ops.object.select_all(action='DESELECT')
    for g in joined.values(): g.select_set(True)
    for o in coll('dynamic').objects: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
                              export_materials='EXPORT', export_normals=True, export_texcoords=True, export_cameras=False, export_lights=False)

if __name__ == '__main__':
    build(); build_lights(); world_setup()
    if '--preview' in ARGS:
        out = ARGS[ARGS.index('--preview') + 1]
        samples = int(ARGS[ARGS.index('--samples') + 1]) if '--samples' in ARGS else 96
        res = [int(x) for x in ARGS[ARGS.index('--res') + 1].split('x')] if '--res' in ARGS else (1200, 750)
        render_setup(samples, *res)
        camera((0.55, 1.3, 1.35), (0, 0.95, -0.5), lens=30)
        scn.render.filepath = out
        bpy.ops.render.render(write_still=True)
    if '--bake' in ARGS:
        out = ARGS[ARGS.index('--bake') + 1]
        size = int(ARGS[ARGS.index('--size') + 1]) if '--size' in ARGS else 2048
        samples = int(ARGS[ARGS.index('--samples') + 1]) if '--samples' in ARGS else 256
        joined = bake_all({'shell': size, 'desk': size}, samples, out)
        export(joined, os.path.join(out, 'room.glb'))
    if '--save' in ARGS:
        bpy.ops.wm.save_as_mainfile(filepath=ARGS[ARGS.index('--save') + 1])
