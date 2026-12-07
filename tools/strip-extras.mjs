// Remove metadata Blender copies onto materials / textures / images / meshes (e.g. asset-library info, which can
// carry signed download links). Only node extras are kept: the site reads control data from those.
// Rewrites the GLB's JSON chunk in place; the binary chunk is untouched (no re-encoding).
// Usage: node tools/strip-extras.mjs public/models
import fs from 'node:fs'; import path from 'node:path'
const dir = process.argv[2]
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.glb'))) {
  const p = path.join(dir, f), b = fs.readFileSync(p)
  const jlen = b.readUInt32LE(12), json = JSON.parse(b.subarray(20, 20 + jlen).toString('utf8'))
  let n = 0
  for (const k of ['materials', 'textures', 'images', 'meshes', 'samplers', 'scenes', 'accessors', 'bufferViews']) {
    for (const item of json[k] ?? []) if (item.extras) { delete item.extras; n++ }
  }
  if (json.extras) { delete json.extras; n++ }
  for (const node of json.nodes ?? []) {          // keep control data, drop anything else Blender attached
    if (!node.extras) continue
    const keep = ['node', 'type', 'pivot_mm', 'rest', 'sweep_deg', 'range_mm', 'travel_mm', 'axis', 'throw_deg', 'decalTint']
    for (const key of Object.keys(node.extras)) if (!keep.includes(key)) { delete node.extras[key]; n++ }
    if (!Object.keys(node.extras).length) delete node.extras
  }
  let js = Buffer.from(JSON.stringify(json), 'utf8')
  const pad = (4 - (js.length % 4)) % 4; js = Buffer.concat([js, Buffer.alloc(pad, 0x20)])
  const rest = b.subarray(20 + jlen)                       // BIN chunk header + data, unchanged
  const out = Buffer.alloc(12 + 8 + js.length + rest.length)
  out.write('glTF', 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(js.length, 12); out.writeUInt32LE(0x4e4f534a, 16); js.copy(out, 20); rest.copy(out, 20 + js.length)
  fs.writeFileSync(p, out)
  console.log(f, `removed ${n} metadata entries`, `${(b.length / 1024).toFixed(0)} KB -> ${(out.length / 1024).toFixed(0)} KB`)
}
