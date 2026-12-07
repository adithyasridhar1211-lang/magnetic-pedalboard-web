# Run inside Blender (via MCP). Exports one web-ready GLB per pedal with named control nodes.
# Control nodes:  knob_<param> (rotate about up axis), slider_<param> (translate along depth),
#                 button_<param> (press), toggle_<param> (lever), led_<name>, screen_<name>
# A manifest.json describes every control (pivot, travel, rest value) for the web app.
import bpy, bmesh, math, os, json
from mathutils import Vector, Matrix

OUT = r'C:\Users\Evicted pelican\Documents\coding projects\technical projects\magnetic-pedalboard-web\blender-export'
MM = 0.1  # 1 BU = 10 mm

PEDALS = {
  'od1': {'scene': 'overdrive', 'controls': [
      {'node': 'knob_drive', 'type': 'knob', 'pivot': (-12.8, 47.0, 19.4), 'pointer': 'OD · drive pointer',
       'parts': ['OD · drive knob', 'OD · drive cap', 'OD · drive pointer', 'OD · drive collar']},
      {'node': 'knob_tone', 'type': 'knob', 'pivot': (-18.3, 6.5, 19.4), 'pointer': 'OD · tone pointer',
       'parts': ['OD · tone knob', 'OD · tone cap', 'OD · tone pointer', 'OD · tone collar']},
      {'node': 'knob_level', 'type': 'knob', 'pivot': (18.3, 6.5, 19.4), 'pointer': 'OD · level pointer',
       'parts': ['OD · level knob', 'OD · level cap', 'OD · level pointer', 'OD · level collar']},
      {'node': 'button_bypass', 'type': 'button', 'pivot': (0, -40.3, 25.0), 'travel': 1.6,
       'parts': ['OD · stomp key', 'OD · label bypass']},
      {'node': 'led_bypass', 'type': 'led', 'pivot': (24.0, 57.5, 20.3), 'parts': ['OD · led']},
  ]},
  'ef1': {'scene': 'envelope', 'controls': [
      {'node': 'knob_sensitivity', 'type': 'knob', 'pivot': (-12, -8, 20), 'pointer': 'Env · SENSITIVITY pointer',
       'parts': ['Env · SENSITIVITY knob skirt', 'Env · SENSITIVITY knob cap', 'Env · SENSITIVITY pointer']},
      {'node': 'knob_range', 'type': 'knob', 'pivot': (22, 6, 20), 'pointer': 'Env · RANGE pointer',
       'parts': ['Env · RANGE knob skirt', 'Env · RANGE knob cap', 'Env · RANGE pointer']},
      {'node': 'knob_attack', 'type': 'knob', 'pivot': (22, -24, 20), 'pointer': 'Env · ATTACK pointer',
       'parts': ['Env · ATTACK knob skirt', 'Env · ATTACK knob cap', 'Env · ATTACK pointer']},
      {'node': 'button_bypass', 'type': 'button', 'pivot': (-20, -57, 20), 'travel': 1.0,
       'parts': ['Env · key on-off', 'Env · key label on'],
       'children': [{'node': 'led_bypass', 'type': 'led', 'parts': ['Env · key light on']}]},
      {'node': 'button_bass', 'type': 'button', 'pivot': (20, -57, 20), 'travel': 1.0,
       'parts': ['Env · key bass', 'Env · key label bass'],
       'children': [{'node': 'led_bass', 'type': 'led', 'parts': ['Env · key light bass']}]},
      {'node': 'led_env', 'type': 'led', 'pivot': (-22, 39.5, 20), 'parts': ['Env · envelope LED']},
  ]},
  'fp173': {'scene': 'fuzz', 'controls': [
      {'node': 'knob_volume', 'type': 'knob', 'pivot': (-35, 23.8, 20), 'parts': ['knob - volume']},
      {'node': 'knob_sustain', 'type': 'knob', 'pivot': (-9, 23.8, 20), 'parts': ['knob - sustain']},
      {'node': 'knob_tone', 'type': 'knob', 'pivot': (-35, -2.2, 20), 'parts': ['knob - tone']},
      {'node': 'knob_mids', 'type': 'knob', 'pivot': (-9, -2.2, 20), 'parts': ['knob - mids']},
      {'node': 'toggle_toneBypass', 'type': 'toggle', 'pivot': (-35.5, -23.0, 20.0), 'axis': 'x', 'throw': 18,
       'parts': [('tone bypass switch', 'lever')]},
      {'node': 'button_bypass', 'type': 'button', 'pivot': (0, -50, 19.5), 'travel': 1.2, 'parts': ['footswitch']},
      {'node': 'button_page1', 'type': 'button', 'pivot': None, 'travel': 0.6, 'parts': [('display switches', 0)]},
      {'node': 'button_page2', 'type': 'button', 'pivot': None, 'travel': 0.6, 'parts': [('display switches', 1)]},
      {'node': 'button_page3', 'type': 'button', 'pivot': None, 'travel': 0.6, 'parts': [('display switches', 2)]},
      {'node': 'led_page1', 'type': 'led', 'pivot': None, 'parts': ['display light 1']},
      {'node': 'led_page2', 'type': 'led', 'pivot': None, 'parts': ['display light 2']},
      {'node': 'led_page3', 'type': 'led', 'pivot': None, 'parts': ['display light 3']},
      {'node': 'screen_main', 'type': 'screen', 'pivot': None, 'parts': ['screen']},
  ]},
  'dl1': {'scene': 'delay v2', 'controls': [
      # slider caps live in one object; island index chosen by x position
      {'node': 'slider_time', 'type': 'slider', 'pivot': None, 'parts': [('Cylinder.001', 'x<-16')], 'range': (-30, 26)},
      {'node': 'slider_repeats', 'type': 'slider', 'pivot': None, 'parts': [('Cylinder.001', '-16<x<0')], 'range': (-30, 26)},
      {'node': 'slider_mix', 'type': 'slider', 'pivot': None, 'parts': [('Cylinder.001', '0<x<16')], 'range': (2, 58)},
      {'node': 'slider_depth', 'type': 'slider', 'pivot': None, 'parts': [('Cylinder.001', 'x>16')], 'range': (2, 58)},
      {'node': 'button_bypass', 'type': 'button', 'pivot': (-16, -51, 24), 'travel': 1.2, 'parts': ['DLv2 · on-off stomp plunger']},
      {'node': 'button_vibrato', 'type': 'button', 'pivot': (16, -51, 24), 'travel': 1.2, 'parts': ['DLv2 · vibrato stomp plunger']},
      {'node': 'button_chorus', 'type': 'button', 'pivot': (16, -19, 19.5), 'travel': 0.8,
       'parts': ['DLv2 · chorus pad', 'Decal · chorus2.001']},
  ]},
  'io_input': {'scene': 'io modules', 'side': 1, 'controls': [
      {'node': 'led_power', 'type': 'led', 'pivot': (57.5, 53.0, 20.0), 'parts': ['input module LED']},
  ]},
  'io_output': {'scene': 'io modules', 'side': -1, 'controls': []},
}


def world_bbox_center(me, M):
    cs = [M @ v.co for v in me.vertices]
    return sum(cs, Vector()) / max(1, len(cs))


def islands_of(me):
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    seen = set(); comps = []
    for v in bm.verts:
        if v.index in seen: continue
        stack = [v]; comp = []
        while stack:
            x = stack.pop()
            if x.index in seen: continue
            seen.add(x.index); comp.append(x.index)
            for e in x.link_edges: stack.append(e.other_vert(x))
        comps.append(comp)
    bm.free(); return comps


def keep_verts(me, keep):
    keep = set(keep)
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in keep], context='VERTS')
    bm.to_mesh(me); bm.free()


def web_material(mat, obj):
    """Decal materials multiply the image by Object Info colour, which glTF can't express.
    Rebuild them as image->base colour + image alpha; the tint goes into extras."""
    if not mat or not mat.use_nodes or 'DecalImage' not in mat.node_tree.nodes:
        return mat, None
    key = 'WEB · ' + mat.name
    wm = bpy.data.materials.get(key)
    if wm is None:
        wm = bpy.data.materials.new(key); wm.use_nodes = True
        nt = wm.node_tree; b = nt.nodes['Principled BSDF']
        img = nt.nodes.new('ShaderNodeTexImage'); img.image = mat.node_tree.nodes['DecalImage'].image
        nt.links.new(img.outputs['Color'], b.inputs['Base Color'])
        nt.links.new(img.outputs['Alpha'], b.inputs['Alpha'])
        src = mat.node_tree.nodes['DecalBSDF']
        b.inputs['Roughness'].default_value = src.inputs['Roughness'].default_value
        try: wm.surface_render_method = 'BLENDED'
        except Exception: pass
    tint = tuple(obj.color[:3])
    return wm, (None if all(abs(c - 1) < 1e-3 for c in tint) else list(tint))


def pointer_rest_value(pointer_obj, pivot_mm):
    """Value (0..1) the knob currently shows, from where its pointer sits. 300 deg travel, 0.5 at 12 o'clock."""
    c = world_bbox_center(pointer_obj.data, pointer_obj.matrix_world)
    dx, dy = c.x / MM - pivot_mm[0], c.y / MM - pivot_mm[1]
    ang = math.degrees(math.atan2(dx, dy))   # clockwise from 12 o'clock
    return max(0.0, min(1.0, 0.5 + ang / 300.0))


def part_filter(spec, centers):
    if isinstance(spec, int):
        order = sorted(range(len(centers)), key=lambda i: -centers[i].y)   # top (far) first
        return [order[spec]]
    if spec == 'lever':
        return [i for i, c in enumerate(centers) if c.z / MM > 23]
    out = []
    for i, c in enumerate(centers):
        x = c.x / MM
        ok = {'x<-16': x < -16, '-16<x<0': -16 < x < 0, '0<x<16': 0 < x < 16, 'x>16': x > 16}[spec]
        if ok: out.append(i)
    return out


def export_pedal(tag, spec, tmp, dg_scene):
    src = bpy.data.scenes[spec['scene']]; vl = src.view_layers[0]
    dg = vl.depsgraph; dg.update()
    side = spec.get('side')
    objs = [o for o in src.objects if o.type in ('MESH', 'FONT', 'CURVE') and not o.hide_render and o.visible_get(view_layer=vl)]
    if side:
        objs = [o for o in objs if (world_bbox_center(o.data, o.matrix_world).x if o.type == 'MESH' else o.matrix_world.translation.x) * side > 0]
    # module offset (I/O modules are re-centred on their own body)
    offset = Vector((0, 0, 0))
    if side:
        body = bpy.data.objects['input module' if side > 0 else 'output module']
        cs = [body.matrix_world @ Vector(c) for c in body.bound_box]
        offset = Vector(((min(c.x for c in cs) + max(c.x for c in cs)) / 2, 0, 0))
    T = Matrix.Translation(-offset)

    root = bpy.data.objects.new('pedal_' + tag, None); tmp.collection.objects.link(root)
    mine = [root]   # every object this export creates (the temp scene may also hold add-on objects)
    manifest = {'id': tag, 'controls': [], 'offset_mm': [offset.x / MM, 0, 0]}
    claimed = {}   # obj name -> list of island indices claimed (None = whole)
    made = []

    def mesh_copy(o, name, island_idx=None):
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        me.transform(o.matrix_world); me.transform(T)
        if island_idx is not None:
            comps = islands_of(me)
            keep = [v for i in island_idx for v in comps[i]]
            keep_verts(me, keep)
        tints = []
        for i, m in enumerate(me.materials):
            wm, tint = web_material(m, o)
            if wm is not m: me.materials[i] = wm
            if tint: tints.append(tint)
        me.name = name
        ob = bpy.data.objects.new(name, me); tmp.collection.objects.link(ob)
        if tints: ob['decalTint'] = tints[0]
        made.append(ob); return ob

    def add_group(c, parent):
        parts = []
        for p in c['parts']:
            if isinstance(p, tuple):
                o = bpy.data.objects[p[0]]
                me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg); me.transform(o.matrix_world)
                comps = islands_of(me)
                centers = [sum((me.vertices[v].co for v in comp), Vector()) / len(comp) for comp in comps]
                bpy.data.meshes.remove(me)
                idx = part_filter(p[1], centers)
                claimed.setdefault(p[0], []).extend(idx)
                parts.append(mesh_copy(o, c['node'] + '_part', idx))
            else:
                o = bpy.data.objects[p]; claimed[p] = None
                parts.append(mesh_copy(o, c['node'] + '_' + p.split('·')[-1].strip().replace(' ', '_')))
        # pivot: given, or the parts' centre (top surface)
        if c.get('pivot'):
            piv = (Vector(c['pivot']) * MM) - offset
        else:
            cs = [v.co for ob in parts for v in ob.data.vertices]
            piv = Vector(((min(v.x for v in cs) + max(v.x for v in cs)) / 2, (min(v.y for v in cs) + max(v.y for v in cs)) / 2, max(v.z for v in cs)))
        node = bpy.data.objects.new(c['node'], None); tmp.collection.objects.link(node); mine.append(node)
        node.location = piv; node.parent = parent
        if parent is not root:
            node.location = piv - parent.location   # parent is an unrotated empty
        for ob in parts:
            ob.data.transform(Matrix.Translation(-piv)); ob.parent = node
        info = {'node': c['node'], 'type': c['type'], 'pivot_mm': [piv.x / MM, piv.y / MM, piv.z / MM]}
        if c['type'] == 'knob':
            info['rest'] = pointer_rest_value(bpy.data.objects[c['pointer']], c['pivot']) if c.get('pointer') else 0.5
            info['sweep_deg'] = 300
        if c['type'] == 'slider':
            lo, hi = c['range']; info['range_mm'] = [lo, hi]
            info['rest'] = max(0, min(1, (piv.y / MM - lo) / (hi - lo)))
        if c['type'] in ('button',): info['travel_mm'] = c.get('travel', 1.0)
        if c['type'] == 'toggle': info['axis'] = c.get('axis', 'x'); info['throw_deg'] = c.get('throw', 18)
        for k, v in info.items(): node[k] = v
        manifest['controls'].append(info)
        for ch in c.get('children', []):
            add_group(ch, node)

    for c in spec['controls']:
        add_group(c, root)
    # everything else is static body
    for o in objs:
        if o.name in claimed and claimed[o.name] is None: continue
        idx = None
        if o.name in claimed:
            me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)
            n = len(islands_of(me)); bpy.data.meshes.remove(me)
            idx = [i for i in range(n) if i not in claimed[o.name]]
            if not idx: continue
        ob = mesh_copy(o, 'body_' + o.name.replace(' ', '_'), idx)
        ob.parent = root
    for ob in made:
        if ob.parent is None: ob.parent = root

    os.makedirs(OUT, exist_ok=True)
    fp = os.path.join(OUT, tag + '.glb')
    mine.extend(made)
    for o in tmp.objects: o.select_set(False)
    for o in mine: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=fp, export_format='GLB', use_selection=True, export_extras=True,
                              export_yup=True, export_apply=False, export_cameras=False, export_lights=False,
                              export_animations=False)
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in made if o.type == 'MESH')
    manifest['tris'] = tris
    # clean the temp scene
    for o in mine:
        d = o.data; bpy.data.objects.remove(o)
        if isinstance(d, bpy.types.Mesh) and d.users == 0: bpy.data.meshes.remove(d)
    return manifest, fp


def run(tags=None):
    win = bpy.context.window; prev = win.scene
    tmp = bpy.data.scenes.get('__web_export') or bpy.data.scenes.new('__web_export')
    win.scene = tmp
    results = {}
    try:
        for tag, spec in PEDALS.items():
            if tags and tag not in tags: continue
            m, fp = export_pedal(tag, spec, tmp, None)
            m['bytes'] = os.path.getsize(fp)
            results[tag] = m
    finally:
        win.scene = prev
        extra = [o for o in tmp.objects if len(o.users_scene) == 1]   # e.g. a sun an add-on drops into new scenes
        bpy.data.scenes.remove(tmp)
        for o in extra:
            d = o.data; bpy.data.objects.remove(o)
            if d is not None and d.users == 0:
                coll = {bpy.types.Mesh: bpy.data.meshes, bpy.types.Light: bpy.data.lights}.get(type(d).__mro__[1]) or \
                       (bpy.data.lights if isinstance(d, bpy.types.Light) else bpy.data.meshes if isinstance(d, bpy.types.Mesh) else None)
                if coll is not None: coll.remove(d)
        for m in [m for m in bpy.data.materials if m.name.startswith('WEB · ') and m.users == 0]:
            bpy.data.materials.remove(m)
    old = {}
    mp = os.path.join(OUT, 'manifest.json')
    if os.path.exists(mp): old = json.load(open(mp))
    old.update(results)
    json.dump(old, open(mp, 'w'), indent=1)
    return results
