import manifest from './models-manifest.json'

export type PedalId = 'od1' | 'ef1' | 'fp173' | 'dl1'
export type ControlKind = 'knob' | 'slider' | 'button' | 'toggle'

export interface ParamDef {
  key: string            // audio parameter name in the worklet (or a ui-only key)
  label: string
  kind: ControlKind
  node: string           // control node name inside the GLB
  uiOnly?: boolean       // display-only (fuzz screen pages)
  format?: (v: number) => string
}

export interface PedalDef {
  id: PedalId
  name: string
  subtitle: string
  model: string
  processor: string
  width: number          // scene units (1 unit = 10 mm)
  xOffset: number        // body centre offset inside the model
  params: ParamDef[]
  defaults: Record<string, number>
  leds: { node: string; source: string }[]   // node lit by a param (or 'env' / 'page:n')
}

// models ship as .glb; the artifact preview build uses embedded .json glTF (VITE_MODEL_EXT=json)
export const MODEL_EXT = (import.meta.env.VITE_MODEL_EXT as string | undefined) ?? 'glb'
const m = (id: string) => `models/${id}.${MODEL_EXT}`

const pct = (v: number) => `${Math.round(v * 100)}`
const tenths = (v: number) => (v * 10).toFixed(1)
const ms = (v: number) => `${Math.round(50 * Math.pow(12, v))} ms`

type Manifest = Record<string, { controls: { node: string; rest?: number }[] }>
const rest = (id: string, node: string, fallback = 0.5) =>
  (manifest as Manifest)[id]?.controls.find((c) => c.node === node)?.rest ?? fallback

export const PEDALS: Record<PedalId, PedalDef> = {
  ef1: {
    id: 'ef1', name: 'EF-1', subtitle: 'envelope filter', model: m('ef1'), processor: 'ef1',
    width: 8, xOffset: 0,
    params: [
      { key: 'sensitivity', label: 'sensitivity', kind: 'knob', node: 'knob_sensitivity', format: tenths },
      { key: 'range', label: 'range', kind: 'knob', node: 'knob_range', format: tenths },
      { key: 'attack', label: 'attack', kind: 'knob', node: 'knob_attack', format: tenths },
      { key: 'on', label: 'on / off', kind: 'button', node: 'button_bypass' },
      { key: 'bass', label: 'bass', kind: 'button', node: 'button_bass' },
    ],
    defaults: {
      sensitivity: rest('ef1', 'knob_sensitivity'), range: rest('ef1', 'knob_range'),
      attack: rest('ef1', 'knob_attack'), on: 1, bass: 0,
    },
    leds: [{ node: 'led_bypass', source: 'on' }, { node: 'led_bass', source: 'bass' }, { node: 'led_env', source: 'env' }],
  },
  od1: {
    id: 'od1', name: 'OD-1', subtitle: 'overdrive', model: m('od1'), processor: 'od1',
    width: 8, xOffset: 0,
    params: [
      { key: 'drive', label: 'drive', kind: 'knob', node: 'knob_drive', format: tenths },
      { key: 'tone', label: 'tone', kind: 'knob', node: 'knob_tone', format: tenths },
      { key: 'level', label: 'level', kind: 'knob', node: 'knob_level', format: tenths },
      { key: 'on', label: 'bypass', kind: 'button', node: 'button_bypass' },
    ],
    defaults: { drive: 0.5, tone: 0.5, level: 0.5, on: 1 },
    leds: [{ node: 'led_bypass', source: 'on' }],
  },
  fp173: {
    id: 'fp173', name: 'FP-1/73', subtitle: 'analog fuzz', model: m('fp173'), processor: 'fp173',
    width: 10.14, xOffset: 0.07,
    params: [
      { key: 'volume', label: 'volume', kind: 'knob', node: 'knob_volume', format: tenths },
      { key: 'sustain', label: 'sustain', kind: 'knob', node: 'knob_sustain', format: tenths },
      { key: 'tone', label: 'tone', kind: 'knob', node: 'knob_tone', format: tenths },
      { key: 'mids', label: 'mids', kind: 'knob', node: 'knob_mids', format: tenths },
      { key: 'toneBypass', label: 'tone bypass', kind: 'toggle', node: 'toggle_toneBypass' },
      { key: 'on', label: 'on / off', kind: 'button', node: 'button_bypass' },
      { key: 'page1', label: 'eq', kind: 'button', node: 'button_page1', uiOnly: true },
      { key: 'page2', label: 'gain', kind: 'button', node: 'button_page2', uiOnly: true },
      { key: 'page3', label: 'info', kind: 'button', node: 'button_page3', uiOnly: true },
    ],
    defaults: { volume: 0.5, sustain: 0.5, tone: 0.5, mids: 0.3, toneBypass: 0, on: 1, page: 1 },
    leds: [{ node: 'led_page1', source: 'page:1' }, { node: 'led_page2', source: 'page:2' }, { node: 'led_page3', source: 'page:3' }],
  },
  dl1: {
    id: 'dl1', name: 'DL-1', subtitle: 'delay', model: m('dl1'), processor: 'dl1',
    width: 8, xOffset: 0,
    params: [
      { key: 'time', label: 'time', kind: 'slider', node: 'slider_time', format: ms },
      { key: 'repeats', label: 'repeats', kind: 'slider', node: 'slider_repeats', format: pct },
      { key: 'mix', label: 'mix', kind: 'slider', node: 'slider_mix', format: pct },
      { key: 'depth', label: 'depth', kind: 'slider', node: 'slider_depth', format: pct },
      { key: 'on', label: 'on / off', kind: 'button', node: 'button_bypass' },
      { key: 'vibrato', label: 'vibrato', kind: 'button', node: 'button_vibrato' },
      { key: 'chorus', label: 'chorus', kind: 'button', node: 'button_chorus' },
    ],
    defaults: {
      time: rest('dl1', 'slider_time'), repeats: rest('dl1', 'slider_repeats'), mix: rest('dl1', 'slider_mix'),
      depth: rest('dl1', 'slider_depth'), on: 1, vibrato: 0, chorus: 0,
    },
    leds: [],
  },
}

export const ALL_PEDALS: PedalId[] = ['ef1', 'od1', 'fp173', 'dl1']
export const IO_WIDTH = 4.5

export const CLIPS = [
  { id: 'chords', label: 'chords' },
  { id: 'riff', label: 'riff' },
  { id: 'arpeggio', label: 'arpeggio' },
  { id: 'power-chords', label: 'power chords' },
  { id: 'funk', label: 'funk' },
] as const
export type ClipId = (typeof CLIPS)[number]['id']

export const restFor = (id: string, node: string) => rest(id, node)
export const controlInfo = (id: string, node: string) =>
  (manifest as Record<string, { controls: Record<string, unknown>[] }>)[id]?.controls.find((c) => c.node === node)
