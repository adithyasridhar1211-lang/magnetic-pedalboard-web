// Offline test of public/worklets/pedals.js: runs the real processor code in Node with tiny shims.
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm';
const SR = 48000;
const procs = {};
const ctx = { sampleRate: SR, Math, Float32Array, console,
  AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (m) => (this.lastMsg = m) }; } },
  registerProcessor: (n, c) => (procs[n] = c) };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('public/worklets/pedals.js', 'utf8'), ctx);

function readWav(f) {
  const b = fs.readFileSync(f); let o = 12; let data, fmt;
  while (o < b.length) { const id = b.toString('ascii', o, o + 4), sz = b.readUInt32LE(o + 4);
    if (id === 'fmt ') fmt = b.subarray(o + 8, o + 8 + sz); if (id === 'data') data = b.subarray(o + 8, o + 8 + sz); o += 8 + sz; }
  const n = data.length / 2, x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = data.readInt16LE(i * 2) / 32768; return x;
}
function writeWav(f, x) {
  const n = x.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  fs.writeFileSync(f, b);
}
function run(name, x, settings) {
  const C = procs[name], p = new C();
  const params = {}; for (const d of C.parameterDescriptors) params[d.name] = new Float32Array([settings[d.name] ?? d.defaultValue]);
  const y = new Float32Array(x.length);
  for (let o = 0; o < x.length; o += 128) {
    const inp = x.subarray(o, o + 128); const out = new Float32Array(inp.length);
    p.process([[inp]], [[out]], params); y.set(out, o);
  }
  return y;
}
const stats = (y) => { let pk = 0, s = 0, nan = 0; for (const v of y) { if (!Number.isFinite(v)) nan++; pk = Math.max(pk, Math.abs(v)); s += v * v; }
  return { peak: +pk.toFixed(3), rmsDb: +(10 * Math.log10(s / y.length + 1e-12)).toFixed(1), nan }; };

const clip = readWav('public/audio/chords.wav');
const riff = readWav('public/audio/riff.wav');
console.log('input chords', stats(clip), 'riff', stats(riff));
const cases = [
  ['od1', {}], ['od1', { drive: 0 }], ['od1', { drive: 1, tone: 1, level: 1 }], ['od1', { on: 0 }],
  ['fp173', {}], ['fp173', { sustain: 1 }], ['fp173', { sustain: 0.1, volume: 0.3 }], ['fp173', { toneBypass: 1 }], ['fp173', { tone: 0 }], ['fp173', { tone: 1 }],
  ['ef1', {}], ['ef1', { sensitivity: 1, range: 1 }], ['ef1', { bass: 1 }],
  ['dl1', {}], ['dl1', { repeats: 1, time: 1 }], ['dl1', { chorus: 1, depth: 1 }], ['dl1', { vibrato: 1, depth: 1 }],
  ['amp', {}],
];
fs.mkdirSync('/tmp/dsp', { recursive: true });
for (const [n, s] of cases) {
  const src = n === 'ef1' || n === 'dl1' ? riff : clip;
  const y = run(n, src, s);
  console.log(n.padEnd(6), JSON.stringify(s).padEnd(36), stats(y));
}
// a full chain: OD -> FP -> DL -> amp, and the trails test (delay switched off mid-way is in the UI; here: input then silence)
let y = run('od1', clip, { drive: 0.6 }); y = run('dl1', y, {}); y = run('amp', y, {});
console.log('chain od1>dl1>amp', stats(y)); writeWav('/tmp/dsp/chain.wav', y);
const tail = new Float32Array(SR * 3); tail.set(riff.subarray(0, SR)); const yt = run('dl1', tail, { repeats: 0.6 });
console.log('delay tail last 0.5s', stats(yt.subarray(yt.length - SR / 2)), 'repeats 1.0 runaway?', stats(run('dl1', tail, { repeats: 1 }).subarray(SR * 2)));
for (const n of ['od1', 'fp173', 'ef1']) writeWav(`/tmp/dsp/${n}.wav`, run('amp', run(n, n === 'ef1' ? riff : clip, {}), {}));
