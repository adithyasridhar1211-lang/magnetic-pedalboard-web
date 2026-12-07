import { PEDALS, ALL_PEDALS, IO_WIDTH, type PedalId } from './pedals'
import type { Drag } from './store'
import { LIFT } from './scene/float'

// Scene units: 1 = 10 mm. Pedals lie on the floor (y = 0), front edge toward the camera (+z).
// Signal flows right -> left, like the hardware: guitar on the right, amp on the left.

export interface Slot { x: number; z: number; y: number; scale: number; inChain: boolean }
export interface Layout {
  pedals: Record<PedalId, Slot>
  inputX: number
  outputX: number
  left: number              // x of the chain's left edge (output module side)
  right: number             // x of the chain's right edge (input module side)
  dockZ: number
  centers: { id: PedalId; x: number }[]   // chain slot centres, for drop indexing
}

export const SNAP_GAP = 0.12       // seam between snapped boxes
export const EDIT_GAP = 3.4        // breathing room while editing
export const DOCK_Z = 15.5
export const DOCK_SCALE = 0.5

export function insertIndex(order: PedalId[], x: number, gap: number, dragId: PedalId) {
  // order excludes the dragged pedal; compute where x falls among the slots (right -> left)
  const items = order.filter((p) => p !== dragId)
  const w = items.reduce((a, p) => a + PEDALS[p].width, 0) + PEDALS[dragId].width
  const total = 2 * IO_WIDTH + w + gap * (items.length + 2)
  let cursor = total / 2 - IO_WIDTH - gap
  for (let i = 0; i < items.length; i++) {
    const wi = PEDALS[items[i]].width
    if (x > cursor - wi / 2) return i
    cursor -= wi + gap
  }
  return items.length
}

export function computeLayout(order: PedalId[], editing: boolean, drag: Drag | null): Layout {
  const gap = editing ? EDIT_GAP : SNAP_GAP
  let items: (PedalId | 'gap')[] = order.filter((p) => !drag || p !== drag.id)
  const dragInChainZone = drag && drag.z < DOCK_Z - 4
  if (drag && dragInChainZone) {
    const idx = insertIndex(order, drag.x, gap, drag.id)
    items = [...items.slice(0, idx), 'gap', ...items.slice(idx)]
  }
  const widthOf = (i: PedalId | 'gap') => (i === 'gap' ? PEDALS[drag!.id].width : PEDALS[i].width)
  const inner = items.reduce((a, i) => a + widthOf(i), 0)
  const total = 2 * IO_WIDTH + inner + gap * (items.length + 1)
  const right = total / 2, left = -total / 2
  const inputX = right - IO_WIDTH / 2
  let cursor = right - IO_WIDTH - gap
  const pedals = {} as Record<PedalId, Slot>
  const centers: { id: PedalId; x: number }[] = []
  for (const i of items) {
    const w = widthOf(i)
    const cx = cursor - w / 2
    if (i !== 'gap') {
      pedals[i] = { x: cx - PEDALS[i].xOffset, z: 0, y: editing ? LIFT : 0, scale: 1, inChain: true }
      centers.push({ id: i, x: cx })
    }
    cursor -= w + gap
  }
  const outputX = left + IO_WIDTH / 2

  // dock: everything not in the chain sits small along the front edge (only while editing)
  const docked = ALL_PEDALS.filter((p) => !order.includes(p) && (!drag || p !== drag.id))
  const dockW = docked.reduce((a, p) => a + PEDALS[p].width * DOCK_SCALE, 0) + 2.5 * Math.max(0, docked.length - 1)
  let dx = -dockW / 2
  for (const p of docked) {
    const w = PEDALS[p].width * DOCK_SCALE
    pedals[p] = { x: dx + w / 2, z: editing ? DOCK_Z : DOCK_Z + 30, y: editing ? LIFT * 0.55 : 0, scale: editing ? DOCK_SCALE : 0.001, inChain: false }
    dx += w + 2.5
  }
  // the dragged pedal follows the pointer (full size over the chain, small over the dock)
  if (drag) {
    const overDock = !dragInChainZone
    pedals[drag.id] = { x: drag.x, z: drag.z, y: LIFT + 1.8, scale: overDock ? 0.7 : 1, inChain: false }
  }
  return { pedals, inputX, outputX, left, right, dockZ: DOCK_Z, centers }
}
