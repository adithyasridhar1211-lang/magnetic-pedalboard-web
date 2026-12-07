// Pedal DSP for the magnetic pedalboard site. One AudioWorklet module, one processor per pedal.
// Models follow the real circuits' topology and component values (see the build sheet):
//   od1   TS808 overdrive      – 720 Hz mid-hump into diode-clipped op-amp, 51 pF feedback LP, tone, level
//   fp173 Ram's Head Big Muff  – booster, two diode-clipping stages, LP/HP tone stack + MIDS, tone bypass
//   ef1   Dr. Quack envelope   – envelope follower (attack pot) sweeping a resonant filter, bass switch
//   dl1   Memory Man-style delay (PT2399) – dark, soft-clipped repeats, chorus / vibrato modulation
//   amp   clean amp + 1x12 cab voicing at the end of the chain
// Everything is mono. Parameters are 0..1 (switches 0/1) and smoothed internally.

const SR = sampleRate;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const gOf = (fc) => Math.tan(Math.PI * clamp(fc, 5, SR * 0.45) / SR);
const smoothCoef = (sec) => 1 - Math.exp(-1 / (sec * SR / 128));   // per 128-sample block

// --- building blocks -------------------------------------------------------------------------
class OnePole {           // TPT one-pole; lp(x) returns low-pass, hp = x - lp
  constructor() { this.s = 0; }
  lp(x, g) { const v = (x - this.s) * g / (1 + g); const y = v + this.s; this.s = y + v; return y; }
  hp(x, g) { return x - this.lp(x, g); }
}
class SVF {               // TPT state-variable filter (Zavalishin)
  constructor() { this.ic1 = 0; this.ic2 = 0; this.lp = 0; this.bp = 0; this.hp = 0; }
  run(x, g, k) {
    const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2;
    const v3 = x - this.ic2, v1 = a1 * this.ic1 + a2 * v3, v2 = this.ic2 + a2 * this.ic1 + a3 * v3;
    this.ic1 = 2 * v1 - this.ic1; this.ic2 = 2 * v2 - this.ic2;
    this.lp = v2; this.bp = v1; this.hp = x - k * v1 - v2;
  }
}
class Biquad {            // RBJ cookbook, transposed direct form II
  constructor() { this.z1 = 0; this.z2 = 0; this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; }
  set(type, fc, q, db = 0) {
    const w = TAU * clamp(fc, 10, SR * 0.45) / SR, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = Math.pow(10, db / 40);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
    else if (type === 'lowshelf' || type === 'highshelf') {
      const sq = 2 * Math.sqrt(A) * al, sg = type === 'lowshelf' ? 1 : -1;
      b0 = A * ((A + 1) - sg * (A - 1) * c + sq); b1 = sg * 2 * A * ((A - 1) - sg * (A + 1) * c); b2 = A * ((A + 1) - sg * (A - 1) * c - sq);
      a0 = (A + 1) + sg * (A - 1) * c + sq; a1 = -sg * 2 * ((A - 1) + sg * (A + 1) * c); a2 = (A + 1) + sg * (A - 1) * c - sq;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  run(x) { const y = this.b0 * x + this.z1; this.z1 = this.b1 * x - this.a1 * y + this.z2; this.z2 = this.b2 * x - this.a2 * y; return y; }
}
// tanh with first-order antiderivative anti-aliasing (keeps the clipping clean without oversampling)
const logcosh = (x) => { const a = Math.abs(x); return a + Math.log1p(Math.exp(-2 * a)) - Math.LN2; };
class Tanh {
  constructor() { this.x1 = 0; this.F1 = 0; }
  run(x) {
    const F = logcosh(x), d = x - this.x1;
    const y = Math.abs(d) < 1e-6 ? Math.tanh(0.5 * (x + this.x1)) : (F - this.F1) / d;
    this.x1 = x; this.F1 = F; return y;
  }
}
// diode pair: soft knee, harder than tanh past the knee (silicon-ish)
class Diode {
  constructor(vf = 0.55) { this.t = new Tanh(); this.vf = vf; }
  run(x) { return this.vf * this.t.run(x / this.vf); }
}
class Smooth { constructor(v) { this.v = v; } to(t, c) { this.v += (t - this.v) * c; return this.v; } }

// --- base pedal ------------------------------------------------------------------------------
class Pedal extends AudioWorkletProcessor {
  constructor(defs) {
    super();
    this.sm = {}; for (const d of defs) this.sm[d.name] = new Smooth(d.defaultValue);
    this.mix = new Smooth(1);           // bypass crossfade (1 = engaged)
    this.cFast = smoothCoef(0.03);
    this.frames = 0;
  }
  p(params, name, sec) { const v = params[name]; return this.sm[name].to(v[v.length - 1], sec ? smoothCoef(sec) : this.cFast); }
  process(inputs, outputs, params) {
    const inp = inputs[0] && inputs[0][0], out = outputs[0][0];
    if (!out) return true;
    const n = out.length;
    const on = params.on[params.on.length - 1] > 0.5;
    this.prepare(params, n);
    const m0 = this.mix.v, m1 = this.mix.to(on ? 1 : 0, smoothCoef(0.012));
    for (let i = 0; i < n; i++) {
      const x = inp ? inp[i] : 0;
      const m = m0 + (m1 - m0) * (i + 1) / n;
      const y = this.tick(x, on);
      out[i] = this.trails ? y : x + (y - x) * m;   // trails pedals mix themselves
    }
    this.frames += n;
    return true;
  }
}
const P = (name, def = 0.5) => ({ name, defaultValue: def, minValue: 0, maxValue: 1, automationRate: 'k-rate' });

// --- OD-1 · TS808 ----------------------------------------------------------------------------
class OD1 extends Pedal {
  static get parameterDescriptors() { return [P('drive'), P('tone'), P('level'), P('on', 1)]; }
  constructor() {
    super(OD1.parameterDescriptors);
    this.inHp = new OnePole(); this.hump = new OnePole(); this.fb = new OnePole();
    this.toneLp = new OnePole(); this.d = new Diode(0.55); this.out = new OnePole();
    this.g720 = gOf(1 / (TAU * 4.7e3 * 0.047e-6));   // ≈ 720 Hz: 4.7k + 0.047 µF to ground
    this.g723 = gOf(1 / (TAU * 1e3 * 0.22e-6));      // ≈ 723 Hz: 1k + 0.22 µF tone filter
    this.gIn = gOf(30);
  }
  prepare(params) {
    const drive = this.p(params, 'drive'), tone = this.p(params, 'tone'), level = this.p(params, 'level');
    const rd = 51e3 + 500e3 * drive * drive;           // 500k audio-taper drive pot + 51k
    this.gain = rd / 4.7e3;                            // op-amp gain on the 720 Hz high-passed part
    this.gFb = gOf(1 / (TAU * 51e-12 * rd));            // 51 pF across the feedback loop
    this.treble = 0.12 + 1.6 * tone * tone;
    this.lvl = 1.5 * level * level;
  }
  tick(x) {
    x = this.inHp.hp(x, this.gIn);
    const hp = this.hump.hp(x, this.g720);
    const v = this.fb.lp(hp * this.gain, this.gFb);
    const s = x + this.d.run(v);                       // diodes clamp the feedback, dry rides on top
    const lo = this.toneLp.lp(s, this.g723);
    return (lo + (s - lo) * this.treble) * this.lvl;
  }
}

// --- FP-1/73 · Ram's Head Big Muff -----------------------------------------------------------
class FP173 extends Pedal {
  static get parameterDescriptors() {
    return [P('volume'), P('sustain'), P('tone'), P('mids', 0.3), P('toneBypass', 0), P('on', 1)];
  }
  constructor() {
    super(FP173.parameterDescriptors);
    this.hpIn = new OnePole(); this.d1 = new Diode(0.5); this.d2 = new Diode(0.5); this.d0 = new Tanh();
    this.lp1 = new OnePole(); this.hp1 = new OnePole(); this.lp2 = new OnePole(); this.hp2 = new OnePole();
    this.tLp = new OnePole(); this.tHp = new OnePole(); this.mid = new Biquad().set('bp', 1000, 0.8);
    this.g = { in: gOf(60), lp1: gOf(5200), hp1: gOf(110), lp2: gOf(4200), hp2: gOf(90),
               tlp: gOf(1 / (TAU * 39e3 * 0.01e-6)),   // ≈ 408 Hz low-pass leg
               thp: gOf(1 / (TAU * 22e3 * 0.004e-6)) };  // ≈ 1.8 kHz high-pass leg
  }
  prepare(params) {
    const sus = this.p(params, 'sustain');
    this.pre = 0.35 + 40 * sus * sus; this.susN = sus;
    this.tone = this.p(params, 'tone'); this.mids = this.p(params, 'mids');
    this.tb = this.p(params, 'toneBypass');
    const v = this.p(params, 'volume'); this.vol = 3.2 * v * v;
  }
  tick(x) {
    x = this.hpIn.hp(x, this.g.in);
    x = this.d0.run(x * 2.2) * 0.5;                           // input booster
    let s = this.d1.run(x * this.pre);                         // clipping stage 1
    s = this.hp1.hp(this.lp1.lp(s, this.g.lp1), this.g.hp1);
    s = this.d2.run(s * (4 + 10 * this.susN));                  // clipping stage 2
    s = this.hp2.hp(this.lp2.lp(s, this.g.lp2), this.g.hp2);
    const lo = this.tLp.lp(s, this.g.tlp), hi = this.tHp.hp(s, this.g.thp);
    let y = (1 - this.tone) * lo + this.tone * hi * 1.4;     // classic mid scoop between the legs
    y += this.mid.run(s) * this.mids * 1.6;                   // MIDS fills the scoop back in
    y = y + (s * 0.55 - y) * this.tb;                          // tone bypass: flat, fuller signal
    return y * this.vol;
  }
}

// --- EF-1 · Dr. Quack envelope filter ---------------------------------------------------------
class EF1 extends Pedal {
  static get parameterDescriptors() { return [P('sensitivity'), P('range'), P('attack', 0.2), P('bass', 0), P('on', 1)]; }
  constructor() {
    super(EF1.parameterDescriptors);
    this.det = new OnePole(); this.svf = new SVF(); this.bassLp = new OnePole(); this.env = 0;
    this.gDet = gOf(150); this.gBass = gOf(220); this.cRel = 1 - Math.exp(-1 / (0.14 * SR));
    this.sent = 0;
  }
  prepare(params) {
    const sens = this.p(params, 'sensitivity'), range = this.p(params, 'range'), atk = this.p(params, 'attack');
    this.sens = 1.5 + 40 * sens * sens;
    this.span = 1.6 + 4.2 * range;                      // octaves swept above the floor
    this.cAtk = 1 - Math.exp(-1 / ((0.0015 + 0.09 * atk * atk) * SR));
    this.bass = this.p(params, 'bass');
    if (this.frames - this.sent > 1024) { this.port.postMessage(this.env); this.sent = this.frames; }
  }
  tick(x) {
    const r = Math.abs(this.det.hp(x, this.gDet)) * this.sens;
    this.env += (r - this.env) * (r > this.env ? this.cAtk : this.cRel);
    const e = Math.min(this.env, 1.1);
    const fc = Math.min(230 * Math.pow(2, e * this.span), 7500);
    this.svf.run(x, gOf(fc), 0.26);                      // fixed, fairly high Q – the 'quack'
    let y = this.svf.bp * 0.95 + this.svf.lp * 0.4;
    y += this.bassLp.lp(x, this.gBass) * 0.9 * this.bass;
    return y * 1.1;
  }
}

// --- DL-1 · PT2399 delay with chorus / vibrato ------------------------------------------------
class DL1 extends Pedal {
  static get parameterDescriptors() {
    return [P('time', 0.45), P('repeats', 0.4), P('mix', 0.45), P('depth', 0.3), P('chorus', 0), P('vibrato', 0), P('on', 1)];
  }
  constructor() {
    super(DL1.parameterDescriptors);
    this.trails = true;
    this.N = Math.ceil(SR * 1.3); this.buf = new Float32Array(this.N); this.w = 0;
    this.M = Math.ceil(SR * 0.05); this.cb = new Float32Array(this.M); this.cw = 0;   // chorus / vibrato line
    this.fbLp = new OnePole(); this.fbHp = new OnePole(); this.sat = new Tanh(); this.wetLp = new OnePole();
    this.gFbLp = gOf(2600); this.gFbHp = gOf(110); this.gWet = gOf(3800);
    this.ph = 0; this.ph2 = 0.25; this.dT = new Smooth(0.2 * SR); this.inGate = new Smooth(1);
    this.cDelay = 1 - Math.exp(-1 / (0.12 * SR));     // delay time glides like the real chip (pitch-bend on moves)
  }
  readFrac(buf, N, pos) {        // 4-point Hermite
    let i = Math.floor(pos); const f = pos - i; i = ((i % N) + N) % N;
    const xm1 = buf[(i - 1 + N) % N], x0 = buf[i], x1 = buf[(i + 1) % N], x2 = buf[(i + 2) % N];
    const c = (x1 - xm1) * 0.5, v = x0 - x1, w = c + v, a = w + v + (x2 - x0) * 0.5, b = w + a;
    return ((a * f - b) * f + c) * f + x0;
  }
  prepare(params) {
    const t = this.p(params, 'time');
    this.target = SR * 0.05 * Math.pow(12, t);          // 50 ms .. 600 ms
    this.fb = 1.02 * this.p(params, 'repeats');
    const mix = this.p(params, 'mix'); this.wetG = 1.15 * mix; this.dryG = 1 - 0.25 * mix;
    this.depth = this.p(params, 'depth');
    this.ch = this.p(params, 'chorus'); this.vib = this.p(params, 'vibrato');
    this.rate = this.vib > 0.5 ? 5.2 : this.ch > 0.5 ? 0.9 : 0.35;
  }
  tick(x, on) {
    const gate = this.inGate.to(on ? 1 : 0, 1 - Math.exp(-1 / (0.01 * SR)));
    // modulation
    this.ph += this.rate / SR; if (this.ph >= 1) this.ph -= 1;
    const lfo = Math.sin(TAU * this.ph);
    const d = this.dT.to(this.target, this.cDelay);
    const modEcho = (this.ch > 0.5 || this.vib > 0.5 ? 0.004 : 0.0012) * SR * this.depth * lfo;
    const wet = this.wetLp.lp(this.readFrac(this.buf, this.N, this.w - d - modEcho - 4), this.gWet);
    let fb = this.fbHp.hp(this.fbLp.lp(wet, this.gFbLp), this.gFbHp);
    fb = this.sat.run(fb * 1.2) / 1.2;
    this.buf[this.w] = x * gate + fb * this.fb;
    this.w = (this.w + 1) % this.N;
    // short line for chorus / vibrato on the dry path (only while engaged)
    this.cb[this.cw] = x; this.cw = (this.cw + 1) % this.M;
    let dry = x;
    if (gate > 0.001 && (this.ch > 0.5 || this.vib > 0.5)) {
      const cd = (0.007 + 0.0045 * this.depth * (1 + lfo)) * SR;
      const v = this.readFrac(this.cb, this.M, this.cw - cd);
      const voiced = this.vib > 0.5 ? v : 0.6 * x + 0.6 * v;
      dry = x + (voiced - x) * gate;
    }
    return dry * (1 - (1 - this.dryG) * gate) + wet * this.wetG;
  }
}

// --- clean amp + cab ------------------------------------------------------------------------
class Amp extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [P('gain', 0.45), P('master', 0.7)]; }
  constructor() {
    super();
    this.t = new Tanh(); this.hp = new OnePole(); this.gHp = gOf(70);
    this.eq = [new Biquad().set('lowshelf', 120, 0.7, 2.5), new Biquad().set('peak', 480, 0.8, -3),
               new Biquad().set('highshelf', 3200, 0.7, 2.5)];
    // 1x12 open-back cab voicing
    this.cab = [new Biquad().set('hp', 75, 0.7), new Biquad().set('peak', 120, 1.2, 2.5),
                new Biquad().set('peak', 2300, 1.4, 4), new Biquad().set('peak', 900, 1.0, -2.5),
                new Biquad().set('lp', 5200, 0.75), new Biquad().set('lp', 6500, 0.6)];
    this.g = new Smooth(0.45); this.m = new Smooth(0.7);
  }
  process(inputs, outputs, params) {
    const inp = inputs[0] && inputs[0][0], out = outputs[0][0];
    if (!out) return true;
    const g = this.g.to(params.gain[0], 0.2), m = this.m.to(params.master[0], 0.2);
    const pre = 0.6 + 3 * g * g;
    for (let i = 0; i < out.length; i++) {
      let x = this.hp.hp(inp ? inp[i] : 0, this.gHp) * pre;
      x = this.t.run(x) / Math.min(pre, 1.6);          // stays clean at sensible levels
      for (const b of this.eq) x = b.run(x);
      for (const b of this.cab) x = b.run(x);
      out[i] = x * m * 1.4;
    }
    return true;
  }
}

registerProcessor('od1', OD1);
registerProcessor('fp173', FP173);
registerProcessor('ef1', EF1);
registerProcessor('dl1', DL1);
registerProcessor('amp', Amp);
