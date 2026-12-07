import { create } from 'zustand'
import { PEDALS, ALL_PEDALS, type PedalId, type ClipId } from './pedals'
import { engine } from './audio/engine'
import { CLOSE_MS } from './scene/float'

export interface Selected { pedal: PedalId; key: string }
export interface Drag { id: PedalId; x: number; z: number; fromDock: boolean }

interface State {
  started: boolean
  playing: boolean
  clip: ClipId
  chain: PedalId[]          // the confirmed, audible chain (signal order: first = nearest the guitar)
  draft: PedalId[]          // chain being edited
  editing: boolean
  focus: PedalId | null
  selected: Selected | null
  drag: Drag | null
  snapAt: number            // time of the last snap (drives connector glow)
  editAt: number            // when editing started (floor dissolves)
  landAt: number            // when the pedals were dropped back down (floor ripples back)
  values: Record<PedalId, Record<string, number>>

  start: () => Promise<void>
  setClip: (c: ClipId) => void
  togglePlay: () => void
  setValue: (p: PedalId, key: string, v: number) => void
  press: (p: PedalId, key: string) => void
  setFocus: (p: PedalId | null) => void
  select: (s: Selected | null) => void
  beginEdit: () => void
  setDrag: (d: Drag | null) => void
  placeInDraft: (id: PedalId, index: number | null) => void
  confirm: () => void
  cancelEdit: () => void
}

/** The joints click together mid-air as the gaps close, then the board lands with a soft thud. */
function land(n: number) {
  const snap = (CLOSE_MS * 0.8) / 1000
  for (let i = 0; i <= n; i++) engine.clack(snap + i * 0.035)
  engine.thud(CLOSE_MS / 1000 + 0.28)
  window.setTimeout(() => { try { navigator.vibrate?.([14, 40, 10]) } catch { /* not allowed */ } }, CLOSE_MS * 0.8)
}

const initialValues = () =>
  Object.fromEntries(ALL_PEDALS.map((id) => [id, { ...PEDALS[id].defaults }])) as Record<PedalId, Record<string, number>>

export const useStore = create<State>((set, get) => ({
  started: false,
  playing: false,
  clip: 'chords',
  chain: [],                // start clean: guitar -> input -> output -> amp
  draft: [],
  editing: false,
  focus: null,
  selected: null,
  drag: null,
  snapAt: 0,
  editAt: 0,
  landAt: 0,
  values: initialValues(),

  start: async () => {
    const { values, chain, clip } = get()
    await engine.start(values, chain)
    await engine.play(clip)
    set({ started: true, playing: true })
  },
  setClip: (c) => { set({ clip: c, playing: true }); engine.play(c) },
  togglePlay: () => {
    const { playing, clip } = get()
    if (playing) engine.stop(); else engine.play(clip)
    set({ playing: !playing })
  },
  setValue: (p, key, v) => {
    const c = Math.min(1, Math.max(0, v))
    set((s) => ({ values: { ...s.values, [p]: { ...s.values[p], [key]: c } } }))
    engine.setParam(p, key, c)
  },
  press: (p, key) => {
    const vals = get().values[p]
    if (key.startsWith('page')) {               // fuzz screen pages (display only)
      set((s) => ({ values: { ...s.values, [p]: { ...vals, page: Number(key.slice(4)) } } }))
      return
    }
    get().setValue(p, key, vals[key] > 0.5 ? 0 : 1)
  },
  setFocus: (p) => set({ focus: p, selected: null }),
  select: (s) => set({ selected: s }),
  beginEdit: () => set((s) => ({ editing: true, draft: [...s.chain], focus: null, selected: null, editAt: performance.now() })),
  setDrag: (d) => set({ drag: d }),
  placeInDraft: (id, index) => set((s) => {
    const d = s.draft.filter((x) => x !== id)
    if (index !== null) d.splice(Math.max(0, Math.min(index, d.length)), 0, id)
    return { draft: d }
  }),
  confirm: () => {
    const { draft } = get()
    const now = performance.now()
    set({ editing: false, chain: [...draft], drag: null, snapAt: now + CLOSE_MS * 0.8, landAt: now })
    engine.setChain(draft)
    land(draft.length)
  },
  cancelEdit: () => {
    const now = performance.now()
    set({ editing: false, drag: null, snapAt: now + CLOSE_MS * 0.8, landAt: now })
    land(get().chain.length)
  },
}))
