// Turn GLBs into single-file glTF JSON (binary chunk embedded as a data URI) for hosts that won't serve .glb.
// Usage: node tools/glb2json.mjs dist/models   (writes X.json next to each X.glb and removes the .glb)
import fs from 'node:fs'; import path from 'node:path'
const dir = process.argv[2]
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.glb'))) {
  const b = fs.readFileSync(path.join(dir, f))
  if (b.toString('ascii', 0, 4) !== 'glTF') throw new Error(f + ' is not a GLB')
  let o = 12, json, bin
  while (o < b.length) {
    const len = b.readUInt32LE(o), type = b.readUInt32LE(o + 4), chunk = b.subarray(o + 8, o + 8 + len)
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8').trim())
    else if (type === 0x004e4942) bin = chunk
    o += 8 + len
  }
  if (bin) json.buffers[0].uri = 'data:application/octet-stream;base64,' + bin.toString('base64')
  const out = path.join(dir, f.replace(/\.glb$/, '.json'))
  fs.writeFileSync(out, JSON.stringify(json)); fs.unlinkSync(path.join(dir, f))
  console.log(f, '->', path.basename(out), (fs.statSync(out).size / 1024).toFixed(0) + ' KB')
}
