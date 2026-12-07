// Shared motion for everything that sits on the board: floats (with a slow bob and sway) while the
// chain is being edited, and drops back down under gravity, with a small bounce, when it's confirmed.
export const LIFT = 3.4          // how high things float while editing (scene units, 1 = 10 mm)
// Sequence:  edit -> lift first, then spread apart  |  confirm -> close the gaps mid-air (magnets snap), then drop
export const SPREAD_DELAY_MS = 160
export const SPREAD_MS = 360
export const CLOSE_MS = 400

export function phase(st: { editing: boolean; editAt: number; landAt: number }) {
  const now = performance.now()
  const closing = !st.editing && now < st.landAt + CLOSE_MS
  const floating = st.editing || closing
  // horizontal speed: held back right after lift-off so the pedals rise before they part
  const kx = st.editing ? 7 * Math.min(1, Math.max(0, (now - st.editAt - SPREAD_DELAY_MS) / SPREAD_MS)) : 11
  return { floating, closing, kx }
}
const G = 75                     // gravity for the drop
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))

export interface Motion { y: number; vy: number; rx: number; rz: number }
export const newMotion = (): Motion => ({ y: 0, vy: 0, rx: 0, rz: 0 })

export function stepMotion(m: Motion, targetY: number, floating: boolean, dt: number, t: number, phase: number, bob = 1) {
  if (floating) {
    const goal = targetY + Math.sin(t * 1.25 + phase) * 0.32 * bob
    m.vy = 0
    m.y = damp(m.y, goal, 4.5, dt)
    m.rx = damp(m.rx, Math.sin(t * 0.8 + phase * 1.7) * 0.035 * bob, 3, dt)
    m.rz = damp(m.rz, Math.sin(t * 0.95 + phase) * 0.045 * bob, 3, dt)
    return
  }
  m.rx = damp(m.rx, 0, 10, dt); m.rz = damp(m.rz, 0, 10, dt)
  if (m.y < targetY - 1e-3 && m.vy === 0) { m.y = damp(m.y, targetY, 8, dt); return }
  if (m.y > targetY + 1e-3 || m.vy !== 0) {
    m.vy -= G * dt
    m.y += m.vy * dt
    if (m.y <= targetY) {
      m.y = targetY
      m.vy = Math.abs(m.vy) > 4 ? -m.vy * 0.14 : 0     // a small bounce, then rest
    }
  }
}
