// The FP-1/73's screen, drawn live: page 1 = tone-stack EQ curve (computed from the circuit's
// filter legs, not a live spectrum), page 2 = gain / sustain, page 3 = settings.
const ORANGE = '#ff6a1f', DIM = '#5a5a5a', TXT = '#e8e6e2'

function eqDb(f: number, tone: number, mids: number, bypass: number) {
  const fl = 408, fh = 1800
  const lo = 1 / Math.sqrt(1 + (f / fl) ** 2)                       // |LP|
  const hi = (f / fh) / Math.sqrt(1 + (f / fh) ** 2)                  // |HP|
  const q = 0.8, x = f / 1000, bp = (x / q) / Math.sqrt((1 - x * x) ** 2 + (x / q) ** 2)
  let m = Math.abs((1 - tone) * lo + tone * hi * 1.4) + bp * mids * 0.55
  m = m + (0.55 - m) * bypass
  return 20 * Math.log10(Math.max(1e-4, m))
}

export function drawFuzzScreen(c: HTMLCanvasElement, v: Record<string, number>, uv = [0, 0, 1, 1]) {
  const g = c.getContext('2d')!
  g.fillStyle = '#060606'; g.fillRect(0, 0, c.width, c.height)
  // draw only inside the part of the texture the panel actually shows
  const x0 = uv[0] * c.width, y0 = uv[1] * c.height
  const w = (uv[2] - uv[0]) * c.width, h = (uv[3] - uv[1]) * c.height
  // the top face's unwrap runs upside down relative to the panel, so draw rotated 180°
  g.save(); g.translate(x0 + w, y0 + h); g.rotate(Math.PI)
  const k = Math.min(w / 488, h / 888)
  g.scale(k, k)
  return drawPage(g, v, w / k, h / k)
}

function drawPage(g: CanvasRenderingContext2D, v: Record<string, number>, w: number, h: number) {
  g.font = '600 34px system-ui, sans-serif'; g.fillStyle = TXT; g.textBaseline = 'top'
  const page = v.page ?? 1
  if (v.on < 0.5) {
    g.fillStyle = DIM; g.fillText('bypassed', 40, h / 2 - 20); g.restore(); return
  }
  g.font = '600 46px system-ui, sans-serif'
  if (page === 1) {
    g.fillText(v.toneBypass > 0.5 ? 'tone bypass' : 'tone', 36, 60)
    g.fillStyle = DIM; g.font = '500 34px system-ui, sans-serif'
    g.fillText('100', 36, h - 56); g.fillText('1k', w * 0.5 - 14, h - 56); g.fillText('10k', w - 96, h - 56)
    const x0 = 36, x1 = w - 36, y0 = 150, y1 = h - 90
    g.strokeStyle = '#1e1e1e'; g.lineWidth = 2
    for (let i = 0; i <= 4; i++) { const y = y0 + (y1 - y0) * i / 4; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke() }
    g.strokeStyle = ORANGE; g.lineWidth = 6; g.beginPath()
    for (let i = 0; i <= 120; i++) {
      const f = 60 * Math.pow(10000 / 60, i / 120)
      const db = eqDb(f, v.tone, v.mids, v.toneBypass)
      const y = y0 + (y1 - y0) * (0.12 - db / 30)
      const x = x0 + (x1 - x0) * i / 120
      i ? g.lineTo(x, Math.min(y1, Math.max(y0, y))) : g.moveTo(x, y)
    }
    g.stroke()
  } else if (page === 2) {
    g.fillText('sustain', 36, 60)
    const s = v.sustain, x0 = 36, w0 = w - 72
    g.fillStyle = '#1e1e1e'; g.fillRect(x0, 120, w0, 90)
    g.fillStyle = ORANGE; g.fillRect(x0, 120, w0 * s, 90)
    g.fillStyle = TXT; g.fillText('volume', 36, 300)
    g.fillStyle = '#1e1e1e'; g.fillRect(x0, 380, w0, 90)
    g.fillStyle = '#d8d4cc'; g.fillRect(x0, 380, w0 * v.volume, 90)
  } else {
    g.font = '700 86px system-ui, sans-serif'; g.fillStyle = ORANGE; g.fillText('FP-1/73', 30, 70)
    g.font = '500 48px system-ui, sans-serif'; g.fillStyle = TXT
    const rows = [['volume', v.volume], ['sustain', v.sustain], ['tone', v.tone], ['mids', v.mids]] as const
    rows.forEach(([k, x], i) => g.fillText(`${k}  ${(x * 10).toFixed(1)}`, 34, 220 + i * 80))
  }
  g.restore()
}
