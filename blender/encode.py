"""Denoise the baked layers and pack them into the textures the site loads.

Run:  blender -b --factory-startup -P blender/encode.py -- <bake dir> <out dir> [--sizes 2048,1024]

For each group (shell, desk) it writes:
  <group>_albedo_<size>.webp  the surface colour, sRGB
  <group>_light_<size>.webp   three light layers, one per channel (R lamp, G window, B crt),
                              each stored as sqrt(L / (L + 1)) so 8 bits hold the range;
                              scene.js decodes x = c*c, L = x / (1 - x).
"""
import bpy, numpy as np, os, sys

args = sys.argv[sys.argv.index('--') + 1:]
src, dst = args[0], args[1]
sizes = [int(x) for x in args[args.index('--sizes') + 1].split(',')] if '--sizes' in args else [2048, 1024]
os.makedirs(dst, exist_ok=True)
scn = bpy.context.scene

def to_image(name, a, colorspace='Non-Color'):
    h, w, _ = a.shape
    img = bpy.data.images.get(name)
    if img and tuple(img.size) != (w, h):
        bpy.data.images.remove(img); img = None
    img = img or bpy.data.images.new(name, w, h, float_buffer=True, alpha=False)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(np.concatenate([a, np.ones((h, w, 1), np.float32)], 2).astype(np.float32).ravel())
    return img

def denoise(a, albedo=None):
    h, w, _ = a.shape
    img = to_image('dn_in', a)
    scn.render.engine = 'BLENDER_WORKBENCH'
    scn.render.resolution_x, scn.render.resolution_y, scn.render.resolution_percentage = w, h, 100
    scn.render.image_settings.file_format = 'OPEN_EXR'; scn.render.image_settings.color_depth = '32'
    scn.view_settings.view_transform = 'Standard'
    ng = bpy.data.node_groups.new('dn', 'CompositorNodeTree')
    ng.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    i = ng.nodes.new('CompositorNodeImage'); i.image = img
    d = ng.nodes.new('CompositorNodeDenoise'); d.inputs['HDR'].default_value = True
    o = ng.nodes.new('NodeGroupOutput')
    ng.links.new(i.outputs['Image'], d.inputs['Image']); ng.links.new(d.outputs[0], o.inputs[0])
    scn.compositing_node_group = ng
    path = os.path.join(dst, '_dn.exr'); scn.render.filepath = path
    bpy.ops.render.render(write_still=True)
    r = bpy.data.images.load(path, check_existing=False)
    b = np.array(r.pixels[:], np.float32).reshape(h, w, 4)[:, :, :3]
    bpy.data.images.remove(r); bpy.data.node_groups.remove(ng); os.remove(path)
    return np.maximum(b, 0)

def resize(a, n):
    h = a.shape[0]
    if n == h: return a
    f = h // n
    return a.reshape(n, f, n, f, 3).mean(axis=(1, 3))

def srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(a, 1 / 2.4) - 0.055)

def save_webp(a, path, quality):
    """a is display-encoded 0..1; Blender writes it as-is through a Non-Color image."""
    h, w, _ = a.shape
    img = to_image('out', a.astype(np.float32))
    img.filepath_raw = path; img.file_format = 'WEBP'
    scn.render.image_settings.quality = quality
    img.save(filepath=path, quality=quality)
    print('wrote', path, os.path.getsize(path) // 1024, 'KB', flush=True)

for group in ('shell', 'desk'):
    alb = np.load(os.path.join(src, f'{group}_albedo.npy')).astype(np.float32)
    layers = []
    for lay in ('lamp', 'window', 'crt'):
        L = np.load(os.path.join(src, f'{group}_{lay}.npy')).astype(np.float32)
        L = denoise(L)
        layers.append(L.mean(axis=2))  # the light layers are baked with white lights: grey
        print(group, lay, 'mean', float(layers[-1].mean()), 'p99', float(np.percentile(layers[-1], 99)), flush=True)
    light = np.stack(layers, 2)
    for n in sizes:
        a = resize(alb, n); l = resize(light, n)
        save_webp(srgb(a), os.path.join(dst, f'{group}_albedo_{n}.webp'), 88)
        save_webp(np.sqrt(l / (l + 1.0)), os.path.join(dst, f'{group}_light_{n}.webp'), 92)
