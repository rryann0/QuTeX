# Renders a QuTeX app icon in Blender from glyphs TeX typeset
# (scripts/brand/typeset.ts). The tile follows Apple's macOS icon grid: a
# 1024 px canvas holding an 824 px rounded square (continuous corners,
# approximated by a superellipse with exponent 5), with a soft shadow below.
#
#   Blender --background --factory-startup --python scripts/brand/icon.py -- \
#     --kind ket --svg ket-q-italic.svg --tile 2563eb --glyph ffffff --out icon.png
#   ... --kind page --svg ket-psi.svg --tile 2563eb --page ffffff --glyph 18181b --out icon.png
#
# Lighting is set so a surface facing the camera shows exactly its colour:
# a white world at 0.7 plus a sun adding 0.3, with the "Standard" view
# transform. Shadows take away part of the sun.

import argparse
import math
import sys

import addon_utils
import bpy
from mathutils import Vector

args = argparse.ArgumentParser()
args.add_argument("--kind", choices=["ket", "page"], required=True)
args.add_argument("--svg", required=True)
args.add_argument("--tile", required=True)
args.add_argument("--glyph", required=True)
args.add_argument("--page", default="ffffff")
args.add_argument("--glyph-height", type=float, default=0.5, help="share of the tile's height")
args.add_argument("--glyph-width", type=float, default=0.74, help="most of the tile's width it may take")
args.add_argument("--out", required=True)
args.add_argument("--size", type=int, default=1024)
args.add_argument("--full-bleed", action="store_true", help="square tile filling the canvas, no shadow; the system rounds it")
args.add_argument("--no-shadow", action="store_true", help="no shadow outside the tile")
args.add_argument("--samples", type=int, default=256)
opt = args.parse_args(sys.argv[sys.argv.index("--") + 1 :])

CANVAS = 10.24  # Blender units across the canvas: 1 unit = 100 px at 1024
BODY = 8.24  # Apple's 824 px body
TILE_THICK = 0.3
SUN_TILT = math.radians(25)
SUN_STRENGTH = 0.3 * math.pi / math.cos(SUN_TILT)


def linear(hex_colour):
    out = []
    for i in (0, 2, 4):
        c = int(hex_colour[i : i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


def material(name, hex_colour, roughness=0.6):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = linear(hex_colour)
    bsdf.inputs["Roughness"].default_value = roughness
    # No specular: it would reflect the white world and lighten the colour.
    bsdf.inputs["Specular IOR Level"].default_value = 0
    return m


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def superellipse(name, half_w, half_h, exponent=5.0, points=512):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "2D"
    curve.fill_mode = "BOTH"
    spline = curve.splines.new("POLY")
    spline.points.add(points - 1)
    for i, p in enumerate(spline.points):
        t = 2 * math.pi * i / points
        c, s = math.cos(t), math.sin(t)
        x = half_w * math.copysign(abs(c) ** (2 / exponent), c)
        y = half_h * math.copysign(abs(s) ** (2 / exponent), s)
        p.co = (x, y, 0, 1)
    spline.use_cyclic_u = True
    return link(bpy.data.objects.new(name, curve))


def box(name, w, h, thick):
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (w, h, thick)
    bpy.ops.object.transform_apply(scale=True)
    return obj


def world_bounds(objs):
    lo = Vector((math.inf,) * 3)
    hi = Vector((-math.inf,) * 3)
    for o in objs:
        for corner in o.bound_box:
            v = o.matrix_world @ Vector(corner)
            lo = Vector(map(min, lo, v))
            hi = Vector(map(max, hi, v))
    return lo, hi


def glyphs(svg_path, height, width, top_z, colour, extrude, bevel):
    """Imports TeX's glyphs, sizes them to `height` (no wider than `width`) and centres them."""
    addon_utils.enable("io_curve_svg", default_set=True)
    before = set(bpy.data.objects)
    bpy.ops.import_curve.svg(filepath=svg_path)
    objs = [o for o in bpy.data.objects if o not in before and o.type == "CURVE"]
    mat = material("glyph", colour, roughness=0.5)
    for o in objs:
        o.data.materials.clear()
        o.data.materials.append(mat)
    bpy.context.view_layer.update()
    lo, hi = world_bounds(objs)
    scale = min(height / (hi.y - lo.y), width / (hi.x - lo.x))
    centre = (lo + hi) / 2
    parent = link(bpy.data.objects.new("glyphs", None))
    for o in objs:
        o.parent = parent
    parent.scale = (scale, scale, 1)
    parent.location = (-centre.x * scale, -centre.y * scale, top_z)
    for o in objs:
        # Extrude and bevel are in the curve's own units, so undo the scale.
        o.data.extrude = extrude / scale
        o.data.bevel_depth = bevel / scale
        o.data.bevel_resolution = 4
        o.data.resolution_u = 24
        o.location.z = 0
    bpy.context.view_layer.update()
    # Lift so the glyphs' back face sits on the surface below.
    parent.location.z = top_z + extrude
    return parent


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = True
    scene.cycles.device = "GPU"
except Exception:
    scene.cycles.device = "CPU"
scene.cycles.samples = opt.samples
scene.cycles.use_denoising = True
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.render.resolution_x = opt.size
scene.render.resolution_y = opt.size
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.color_depth = "8"
scene.render.filepath = opt.out

world = bpy.data.worlds.new("light")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (1, 1, 1, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.7

sun_data = bpy.data.lights.new("sun", "SUN")
sun_data.energy = SUN_STRENGTH
sun_data.angle = math.radians(40)  # wide, so shadows fall off softly
sun = link(bpy.data.objects.new("sun", sun_data))
sun.rotation_euler = (-SUN_TILT, 0, 0)  # light from above, shadows fall down

cam_data = bpy.data.cameras.new("cam")
cam_data.type = "ORTHO"
cam_data.ortho_scale = CANVAS
cam = link(bpy.data.objects.new("cam", cam_data))
cam.location = (0, 0, 20)
scene.camera = cam

if opt.full_bleed:
    # The tile fills the canvas, edge to edge; macOS 26 and later round it.
    BODY = CANVAS
    tile = superellipse("tile", CANVAS, CANVAS, exponent=40)
else:
    if not opt.no_shadow:
        # The ground only catches the tile's shadow; it is transparent in the PNG.
        bpy.ops.mesh.primitive_plane_add(size=40)
        ground = bpy.context.active_object
        ground.is_shadow_catcher = True
    tile = superellipse("tile", BODY / 2, BODY / 2)
tile.data.extrude = TILE_THICK / 2
tile.location.z = TILE_THICK / 2
tile.data.materials.append(material("tile", opt.tile))
top = TILE_THICK

if opt.kind == "ket":
    glyphs(opt.svg, BODY * opt.glyph_height, BODY * opt.glyph_width, top, opt.glyph, extrude=0.1, bevel=0.012)
else:
    page_h = BODY * 0.7
    page_w = page_h / math.sqrt(2)  # A4 proportions
    page = box("page", page_w, page_h, 0.06)
    page.location = (0, 0, top + 0.03)
    page.data.materials.append(material("page", opt.page, roughness=0.8))
    g = glyphs(opt.svg, page_h * opt.glyph_height, page_w * 0.8, top + 0.06, opt.glyph, extrude=0.004, bevel=0)
    g.location.y += page_h * 0.08

bpy.ops.render.render(write_still=True)
print("wrote", opt.out)
