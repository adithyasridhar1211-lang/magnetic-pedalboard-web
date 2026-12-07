import { useEffect, useRef, useState } from 'react'
import { useProgress } from '@react-three/drei'
import { useStore } from '../store'
import { PEDALS, CLIPS } from '../pedals'

const isTouch = () => matchMedia('(pointer: coarse)').matches
const verb = () => (isTouch() ? 'Tap' : 'Click')

async function goLandscape() {
  // Android: fullscreen + lock to landscape on the first tap. iPhones can't lock, so they get the rotate prompt.
  try {
    if (isTouch() && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
      const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }
      await o.lock?.('landscape')
    }
  } catch { /* not supported – fine */ }
}

// --- icons (inline, 1.6px strokes) ------------------------------------------------------------
const Icon = {
  play: <svg viewBox="0 0 24 24" aria-hidden><path d="M8 5.5v13l11-6.5z" fill="currentColor" /></svg>,
  pause: <svg viewBox="0 0 24 24" aria-hidden><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" /></svg>,
  chev: <svg viewBox="0 0 24 24" aria-hidden><path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  back: <svg viewBox="0 0 24 24" aria-hidden><path d="M14.5 6l-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  edit: <svg viewBox="0 0 24 24" aria-hidden><path d="M4 8h10M18 8h2M4 16h2M10 16h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /><circle cx="16" cy="8" r="2" fill="none" stroke="currentColor" strokeWidth="1.8" /><circle cx="8" cy="16" r="2" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>,
  magnet: <svg viewBox="0 0 24 24" aria-hidden><path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>,
}

// --- start + rotate --------------------------------------------------------------------------
function StartScreen() {
  const started = useStore((s) => s.started)
  const start = useStore((s) => s.start)
  const { progress, active } = useProgress()
  const [busy, setBusy] = useState(false)
  if (started) return null
  const ready = !active && progress >= 100
  return (
    <div className="start">
      <div className="start-card">
        <div className="brand">magnetic pedalboard</div>
        <h1>Snap a signal chain together. Hear what it does.</h1>
        <p>Four pedals that connect with magnets instead of cables. Arrange them, drop them back down, and play through the chain.</p>
        <button className="btn primary big" disabled={!ready || busy}
          onClick={async () => { setBusy(true); await goLandscape(); await start() }}>
          {!ready ? `Loading ${Math.round(progress)}%` : busy ? 'Plugging in…' : `${verb()} to plug in`}
        </button>
        <div className="small">Best with headphones{isTouch() ? ' · hold your phone sideways' : ''}</div>
      </div>
    </div>
  )
}

function RotatePrompt() {
  return (
    <div className="rotate">
      <div className="phone" />
      <div>Turn your phone sideways</div>
      <div className="small">The pedalboard is laid out in landscape</div>
    </div>
  )
}

// --- player: play / pause + the guitar loop ---------------------------------------------------
function Player() {
  const clip = useStore((s) => s.clip)
  const playing = useStore((s) => s.playing)
  const setClip = useStore((s) => s.setClip)
  const togglePlay = useStore((s) => s.togglePlay)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])
  const label = CLIPS.find((c) => c.id === clip)?.label ?? clip
  return (
    <div className="player" ref={ref}>
      <button className="btn icon" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}>{playing ? Icon.pause : Icon.play}</button>
      {/* wide screens: every loop visible at once */}
      <div className="clips wide-only" role="radiogroup" aria-label="Guitar loop">
        {CLIPS.map((c) => (
          <button key={c.id} role="radio" aria-checked={clip === c.id} className={`seg ${clip === c.id ? 'on' : ''}`}
            onClick={() => setClip(c.id)}>{c.label}</button>
        ))}
      </div>
      {/* phones: one pill that opens the list */}
      <div className="narrow-only menu-wrap">
        <button className="btn ghost" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className="muted">Guitar</span>&nbsp;{label}<span className="chev">{Icon.chev}</span>
        </button>
        {open && (
          <div className="menu" role="listbox">
            {CLIPS.map((c) => (
              <button key={c.id} role="option" aria-selected={clip === c.id} className={clip === c.id ? 'on' : ''}
                onClick={() => { setClip(c.id); setOpen(false) }}>{c.label}</button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// --- the three modes ------------------------------------------------------------------------
function BoardUI() {
  const chain = useStore((s) => s.chain)
  const beginEdit = useStore((s) => s.beginEdit)
  return (
    <>
      <div className="bar top">
        <div className="brand">magnetic pedalboard</div>
        <Player />
      </div>
      <div className="bar bottom center">
        <div className="hint">{chain.length ? `${verb()} a pedal to use its controls` : 'Clean guitar, straight into the amp'}</div>
        <button className="btn primary" onClick={beginEdit}>{Icon.edit}{chain.length ? 'Edit chain' : 'Add pedals'}</button>
      </div>
    </>
  )
}

function EditUI() {
  const confirm = useStore((s) => s.confirm)
  const cancel = useStore((s) => s.cancelEdit)
  const draft = useStore((s) => s.draft)
  return (
    <>
      <div className="bar top">
        <div className="edit-title">
          <b>Edit chain</b>
          <span className="muted">Drag pedals between <i>IN</i> and <i>OUT</i> · drag one down to take it out</span>
        </div>
        <div className="row">
          <button className="btn ghost" onClick={cancel}>Cancel</button>
          <button className="btn primary" onClick={confirm}>{Icon.magnet}Snap together</button>
        </div>
      </div>
      <div className="bar bottom center dock-label">
        <span className="muted">{draft.length === 4 ? 'All four pedals are in the chain' : 'Not in the chain'}</span>
      </div>
    </>
  )
}

function FocusUI() {
  const focus = useStore((s) => s.focus)!
  const setFocus = useStore((s) => s.setFocus)
  const def = PEDALS[focus]
  return (
    <>
      <div className="bar top">
        <button className="btn ghost" onClick={() => setFocus(null)}>{Icon.back}Whole board</button>
        <Player />
      </div>
      <div className="bar bottom left">
        <div className="pedal-tag"><b>{def.name}</b><span>{def.subtitle}</span></div>
      </div>
      <FineSlider />
    </>
  )
}

/** Fine control: the side slider covers ±10% of the range around where you grab it, and re-centres on release. */
function FineSlider() {
  const sel = useStore((s) => s.selected)
  const focus = useStore((s) => s.focus)
  const value = useStore((s) => (s.selected ? s.values[s.selected.pedal][s.selected.key] : 0))
  const setValue = useStore((s) => s.setValue)
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; v: number } | null>(null)
  const [offset, setOffset] = useState(0)
  const [held, setHeld] = useState(false)
  useEffect(() => { setOffset(0) }, [sel?.key, sel?.pedal])
  if (!sel || !focus || sel.pedal !== focus) {
    return (
      <div className="fine empty">
        <div className="fine-hint-block">
          <b>Controls</b>
          <span>{isTouch() ? 'Drag around a knob or along a slider' : 'Drag a knob or slider, or scroll over it'}</span>
          <span>{verb()} a switch to flip it</span>
          <span>Fine-tune here once you’ve grabbed one</span>
        </div>
      </div>
    )
  }
  const p = PEDALS[sel.pedal].params.find((q) => q.key === sel.key)!
  const fmt = p.format ?? ((v: number) => (v * 10).toFixed(1))
  const WINDOW = 0.2
  const end = () => { drag.current = null; setOffset(0); setHeld(false) }
  return (
    <div className="fine">
      <div className="fine-label">{p.label}</div>
      <div className="fine-value">{fmt(value)}</div>
      <div className={`fine-track ${held ? 'held' : ''}`} ref={track}
        onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); drag.current = { y: e.clientY, v: value }; setHeld(true) }}
        onPointerMove={(e) => {
          if (!drag.current || !track.current) return
          const h = track.current.getBoundingClientRect().height
          const dv = (drag.current.y - e.clientY) / h * WINDOW
          setValue(sel.pedal, sel.key, drag.current.v + dv)
          setOffset(Math.max(-0.5, Math.min(0.5, dv / WINDOW)))
        }}
        onPointerUp={end} onPointerCancel={end}>
        {Array.from({ length: 21 }).map((_, i) => <div key={i} className={`tick ${i % 5 === 0 ? 'major' : ''}`} style={{ top: `${(i / 20) * 100}%` }} />)}
        <div className="fine-thumb" style={{ top: `${(0.5 - offset) * 100}%` }} />
      </div>
      <div className="fine-meter"><div style={{ width: `${value * 100}%` }} /></div>
      <div className="fine-hint">fine ±10%</div>
    </div>
  )
}

// --- keyboard (desktop) ----------------------------------------------------------------------
function useKeys() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const st = useStore.getState()
      if (!st.started || (e.target as HTMLElement)?.tagName === 'INPUT') return
      if (e.key === 'Escape') { if (st.editing) st.cancelEdit(); else if (st.focus) st.setFocus(null) }
      else if (e.key === 'Enter' && st.editing) st.confirm()
      else if ((e.key === 'e' || e.key === 'E') && !st.editing) st.beginEdit()
      else if (e.key === ' ') { e.preventDefault(); st.togglePlay() }
      else if (/^[1-5]$/.test(e.key)) st.setClip(CLIPS[Number(e.key) - 1].id)
      else return
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])
}

export function Overlay() {
  const started = useStore((s) => s.started)
  const editing = useStore((s) => s.editing)
  const focus = useStore((s) => s.focus)
  useKeys()
  const mode = !started ? 'start' : editing ? 'edit' : focus ? 'focus' : 'board'
  return (
    <div className={`ui mode-${mode}`}>
      {mode === 'board' && <BoardUI key="board" />}
      {mode === 'edit' && <EditUI key="edit" />}
      {mode === 'focus' && <FocusUI key={`focus-${focus}`} />}
      <StartScreen />
      <RotatePrompt />
    </div>
  )
}
