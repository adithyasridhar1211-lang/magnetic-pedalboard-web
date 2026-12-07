import { PEDALS, type PedalId, type ClipId } from '../pedals'

const BASE = import.meta.env.BASE_URL

/** Shared, non-reactive live values the 3D scene reads every frame (no React re-render). */
export const live = { env: 0, level: 0 }

class Engine {
  ctx: AudioContext | null = null
  nodes = {} as Record<PedalId, AudioWorkletNode>
  amp!: AudioWorkletNode
  input!: GainNode
  master!: GainNode
  analyser!: AnalyserNode
  buffers = new Map<string, AudioBuffer>()
  source: AudioBufferSourceNode | null = null
  sourceGain: GainNode | null = null
  chain: PedalId[] = []
  clip: ClipId | null = null
  private levelBuf = new Float32Array(256)

  async start(values: Record<PedalId, Record<string, number>>, chain: PedalId[]) {
    if (this.ctx) { await this.ctx.resume(); return }
    // iPhones treat Web Audio as 'ambient' (muted by the silent switch) unless we say it's playback.
    const nav = navigator as Navigator & { audioSession?: { type: string } }
    if (nav.audioSession) { try { nav.audioSession.type = 'playback' } catch { /* older Safari */ } }
    const ctx = new AudioContext({ latencyHint: 'playback' })
    this.ctx = ctx
    await ctx.audioWorklet.addModule(`${BASE}worklets/pedals.js`)
    const mk = (name: string) => new AudioWorkletNode(ctx, name, {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit',
    })
    for (const id of Object.keys(PEDALS) as PedalId[]) {
      this.nodes[id] = mk(PEDALS[id].processor)
      for (const [k, v] of Object.entries(values[id])) this.setParam(id, k, v)
    }
    this.nodes.ef1.port.onmessage = (e) => { live.env = e.data as number }
    this.amp = mk('amp')
    this.input = ctx.createGain()
    this.master = ctx.createGain(); this.master.gain.value = 0.9
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -6; limiter.knee.value = 4; limiter.ratio.value = 12
    limiter.attack.value = 0.003; limiter.release.value = 0.15
    this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 256
    this.amp.connect(this.master).connect(limiter)
    limiter.connect(ctx.destination); limiter.connect(this.analyser)
    this.wire(chain)
    await ctx.resume()
  }

  async loadClip(id: ClipId) {
    if (!this.ctx) return null
    if (this.buffers.has(id)) return this.buffers.get(id)!
    // WAV on purpose: compressed formats add encoder padding that breaks seamless looping
    const res = await fetch(`${BASE}audio/${id}.wav`)
    const buf = await this.ctx.decodeAudioData(await res.arrayBuffer())
    this.buffers.set(id, buf)
    return buf
  }

  async play(id: ClipId) {
    if (!this.ctx) return
    const buf = await this.loadClip(id)
    if (!buf) return
    const ctx = this.ctx, t = ctx.currentTime
    // crossfade from the old loop
    if (this.source && this.sourceGain) {
      const g = this.sourceGain, s = this.source
      g.gain.setTargetAtTime(0, t, 0.03); s.stop(t + 0.2)
    }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true
    const g = ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(1, t, 0.02)
    src.connect(g).connect(this.input); src.start(t + 0.01)
    this.source = src; this.sourceGain = g; this.clip = id
  }

  stop() {
    if (!this.ctx || !this.source || !this.sourceGain) return
    const t = this.ctx.currentTime
    this.sourceGain.gain.setTargetAtTime(0, t, 0.03); this.source.stop(t + 0.2)
    this.source = null; this.sourceGain = null; this.clip = null
  }

  /** Re-route input -> pedals (signal order) -> amp, with a short duck so it never clicks. */
  setChain(chain: PedalId[]) {
    if (!this.ctx) { this.chain = chain; return }
    const t = this.ctx.currentTime
    this.master.gain.setTargetAtTime(0, t, 0.008)
    window.setTimeout(() => {
      this.wire(chain)
      this.master.gain.setTargetAtTime(0.9, this.ctx!.currentTime, 0.02)
    }, 45)
  }

  private wire(chain: PedalId[]) {
    this.input.disconnect()
    for (const id of Object.keys(this.nodes) as PedalId[]) this.nodes[id].disconnect()
    let prev: AudioNode = this.input
    for (const id of chain) { prev.connect(this.nodes[id]); prev = this.nodes[id] }
    prev.connect(this.amp)
    this.chain = chain
  }

  setParam(id: PedalId, key: string, v: number) {
    const p = this.nodes[id]?.parameters.get(key)
    if (p && this.ctx) p.setValueAtTime(v, this.ctx.currentTime)
  }

  /** Magnetic snap: a short, bright click plus a low thunk. */
  clack(delay = 0) {
    if (!this.ctx) return
    const ctx = this.ctx, t = ctx.currentTime + delay
    const n = Math.floor(ctx.sampleRate * 0.06)
    const b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0)
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.004))
    const s = ctx.createBufferSource(); s.buffer = b
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 1.2
    const g = ctx.createGain(); g.gain.value = 0.35
    s.connect(bp).connect(g).connect(ctx.destination); s.start(t)
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.05)
    const og = ctx.createGain(); og.gain.setValueAtTime(0.25, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.08)
    o.connect(og).connect(ctx.destination); o.start(t); o.stop(t + 0.1)
  }

  /** The board landing back on the floor: a short, soft low thump. */
  thud(delay = 0) {
    if (!this.ctx) return
    const ctx = this.ctx, t = ctx.currentTime + delay
    const o = ctx.createOscillator(); o.type = 'sine'
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12)
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32, t + 0.006)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18)
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.2)
  }

  /** Output level (0..1) for meters / LEDs. */
  readLevel() {
    if (!this.analyser) return 0
    this.analyser.getFloatTimeDomainData(this.levelBuf)
    let s = 0; for (const v of this.levelBuf) s += v * v
    return Math.sqrt(s / this.levelBuf.length)
  }
}

export const engine = new Engine()
