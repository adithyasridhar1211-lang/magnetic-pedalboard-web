import { Suspense, useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { Environment, Lightformer } from '@react-three/drei'
import * as THREE from 'three'
import { useStore } from '../store'
import { PEDALS, ALL_PEDALS, type PedalId } from '../pedals'
import { computeLayout, insertIndex, EDIT_GAP, DOCK_Z, type Layout } from '../layout'
import { PedalModel, pressed } from './PedalModel'
import { LIFT } from './float'
import { IoModule } from './Props'
import { DotFloor } from './DotFloor'

const FOV = 30

// ---------------------------------------------------------------------------------------------
// Camera: frames the chain, the editing area, or one focused pedal (leaving room on the right
// for the fine-control slider).
function cameraGoal(layout: Layout, aspect: number, editing: boolean, focus: PedalId | null) {
  const fv = THREE.MathUtils.degToRad(FOV), fh = 2 * Math.atan(Math.tan(fv / 2) * aspect)
  let cx: number, cz: number, w: number, d: number, elev: number, shift = 0
  if (focus && layout.pedals[focus]) {
    const s = layout.pedals[focus]
    cx = s.x + PEDALS[focus].xOffset; cz = 0.6; w = PEDALS[focus].width + 3; d = 15.5; elev = 58
    shift = 0.16
  } else if (editing) {
    cx = 0; cz = 4.6; w = Math.max(layout.right - layout.left + 10, 50); d = DOCK_Z + 21; elev = 52
  } else {
    cx = (layout.left + layout.right) / 2; cz = 0; w = Math.max(layout.right - layout.left + 16, 38); d = 17.5; elev = 48
  }
  const e = THREE.MathUtils.degToRad(elev)
  const distW = (w / 2) / Math.tan(fh / 2)
  const distD = (d * Math.sin(e) / 2 + 3 * Math.cos(e)) / Math.tan(fv / 2)
  const dist = Math.max(distW, distD) * 1.04
  const target = new THREE.Vector3(cx, editing && !focus ? LIFT * 0.9 : 0.8, cz)
  // shift the subject left so the fine slider on the right never covers it
  const visW = 2 * dist * Math.tan(fh / 2)
  target.x += visW * shift
  const pos = target.clone().add(new THREE.Vector3(0, Math.sin(e), Math.cos(e)).multiplyScalar(dist))
  return { pos, target }
}

function CameraRig({ layout }: { layout: Layout }) {
  const { camera, size } = useThree()
  const editing = useStore((s) => s.editing)
  const focus = useStore((s) => s.focus)
  const look = useRef(new THREE.Vector3())
  const first = useRef(true)
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    const { pos, target } = cameraGoal(layout, size.width / size.height, editing, focus)
    if (first.current) { camera.position.copy(pos); look.current.copy(target); first.current = false }
    const k = 1 - Math.exp(-4.5 * dt)
    camera.position.lerp(pos, k); look.current.lerp(target, k)
    camera.lookAt(look.current)
  })
  return null
}

// ---------------------------------------------------------------------------------------------
type Gesture =
  | { type: 'tap'; id: PedalId; x: number; y: number }
  | { type: 'move'; id: PedalId; ox: number; oz: number; x: number; y: number; moved: boolean; fromDock: boolean }
  | { type: 'knob'; id: PedalId; key: string; cx: number; cy: number; last: number | null; value: number }
  | { type: 'slider'; id: PedalId; key: string; a: THREE.Vector2; b: THREE.Vector2; t0: number; v0: number }
  | { type: 'press'; id: PedalId; key: string; node: string; x: number; y: number }

// walk up from the mesh that was hit to the pedal's control node (mesh parts share the node's prefix)
function findControl(o: THREE.Object3D | null, id: PedalId): THREE.Object3D | null {
  const names = new Set(PEDALS[id].params.map((p) => p.node))
  while (o) { if (names.has(o.name)) return o; o = o.parent }
  return null
}

function Interaction({ layoutRef, groups }: { layoutRef: React.MutableRefObject<Layout>; groups: React.MutableRefObject<Record<string, THREE.Object3D>> }) {
  const { camera, gl } = useThree()
  const gesture = useRef<Gesture | null>(null)
  const ray = useMemo(() => new THREE.Raycaster(), [])
  const floor = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -LIFT), [])   // drag plane at float height

  const toScreen = (v: THREE.Vector3) => {
    const r = gl.domElement.getBoundingClientRect(), p = v.clone().project(camera)
    return new THREE.Vector2((p.x + 1) / 2 * r.width + r.left, (1 - p.y) / 2 * r.height + r.top)
  }
  const floorHit = (x: number, y: number) => {
    const r = gl.domElement.getBoundingClientRect()
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera)
    return ray.ray.intersectPlane(floor, new THREE.Vector3())
  }

  // pointer-down comes from the pedal meshes (see PedalModel onDown)
  useEffect(() => {
    const api = (window as unknown as { __pedalDown?: (e: ThreeEvent<PointerEvent>, id: PedalId) => void })
    api.__pedalDown = (e, id) => {
      e.stopPropagation()
      const st = useStore.getState()
      const { clientX: x, clientY: y } = e.nativeEvent
      const slot = layoutRef.current.pedals[id]
      if (st.editing) {
        const hit = floorHit(x, y)
        if (!hit || !slot) return
        gesture.current = { type: 'move', id, ox: slot.x - hit.x, oz: slot.z - hit.z, x, y, moved: false, fromDock: !slot.inChain }
        return
      }
      if (st.focus !== id) { gesture.current = { type: 'tap', id, x, y }; return }
      const ctl = findControl(e.object, id)
      if (!ctl) { gesture.current = null; return }
      const p = PEDALS[id].params.find((q) => q.node === ctl.name)
      if (!p) return
      if (p.kind === 'knob') {
        const c = toScreen(ctl.getWorldPosition(new THREE.Vector3()))
        gesture.current = { type: 'knob', id, key: p.key, cx: c.x, cy: c.y, last: null, value: st.values[id][p.key] }
        st.select({ pedal: id, key: p.key })
      } else if (p.kind === 'slider') {
        const [lo, hi] = ctl.userData.range_mm as number[]
        const v = st.values[id][p.key], rest = ctl.userData.rest as number
        // world positions of the cap at value 0 and 1 (travel runs toward the back, -z)
        const base = ctl.getWorldPosition(new THREE.Vector3())
        const zNow = base.z, span = (hi - lo) / 10 * (groups.current[id]?.scale.x ?? 1)
        const at = (val: number) => new THREE.Vector3(base.x, base.y, zNow + (v - val) * span)
        void rest
        const a = toScreen(at(0)), b = toScreen(at(1))
        const ab = b.clone().sub(a), t0 = new THREE.Vector2(x, y).sub(a).dot(ab) / ab.lengthSq()
        gesture.current = { type: 'slider', id, key: p.key, a, b, t0, v0: v }
        st.select({ pedal: id, key: p.key })
      } else {
        pressed.add(`${id}:${p.node}`)
        gesture.current = { type: 'press', id, key: p.key, node: p.node, x, y }
      }
    }
    const move = (ev: PointerEvent) => {
      const g = gesture.current, st = useStore.getState()
      if (!g) return
      if (g.type === 'move') {
        if (!g.moved && Math.hypot(ev.clientX - g.x, ev.clientY - g.y) < 6) return
        g.moved = true
        const hit = floorHit(ev.clientX, ev.clientY)
        if (hit) st.setDrag({ id: g.id, x: hit.x + g.ox, z: Math.min(hit.z + g.oz, DOCK_Z + 4), fromDock: g.fromDock })
      } else if (g.type === 'knob') {
        const dx = ev.clientX - g.cx, dy = ev.clientY - g.cy
        if (Math.hypot(dx, dy) < 14) return            // dead zone over the centre
        const a = Math.atan2(dy, dx)
        if (g.last !== null) {
          let d = a - g.last
          if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI
          g.value = Math.min(1, Math.max(0, g.value + d / THREE.MathUtils.degToRad(300)))
          st.setValue(g.id, g.key, g.value)
        }
        g.last = a
      } else if (g.type === 'slider') {
        const ab = g.b.clone().sub(g.a)
        const t = new THREE.Vector2(ev.clientX, ev.clientY).sub(g.a).dot(ab) / ab.lengthSq()
        st.setValue(g.id, g.key, g.v0 + (t - g.t0))
      }
    }
    const up = (ev: PointerEvent) => {
      const g = gesture.current, st = useStore.getState()
      gesture.current = null
      if (!g) return
      if (g.type === 'tap') {
        if (Math.hypot(ev.clientX - g.x, ev.clientY - g.y) < 10) st.setFocus(g.id)
      } else if (g.type === 'press') {
        pressed.delete(`${g.id}:${g.node}`)
        if (Math.hypot(ev.clientX - g.x, ev.clientY - g.y) < 14) st.press(g.id, g.key)
      } else if (g.type === 'move') {
        const d = st.drag
        if (!g.moved) {
          // tap on a docked pedal adds it next to the output; tap on a chain pedal does nothing
          if (g.fromDock) st.placeInDraft(g.id, st.draft.length)
        } else if (d) {
          if (d.z > DOCK_Z - 4) st.placeInDraft(g.id, null)
          else st.placeInDraft(g.id, insertIndex(st.draft, d.x, EDIT_GAP, g.id))
        }
        st.setDrag(null)
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
  }, [camera, gl]) // eslint-disable-line

  // test hook: where a pedal (or one of its controls) is on screen
  useEffect(() => {
    (window as unknown as { __where?: (id: PedalId, node?: string) => number[] | null }).__where = (id, node) => {
      const slot = layoutRef.current.pedals[id]
      if (!slot) return null
      let v = new THREE.Vector3(slot.x + PEDALS[id].xOffset, slot.y + 2, slot.z)
      if (node) { const n = groups.current[id]?.getObjectByName(node); if (n) v = n.getWorldPosition(new THREE.Vector3()) }
      const p = toScreen(v); return [p.x, p.y]
    }
  }) // eslint-disable-line

  // desktop nicety: mouse wheel fine-tunes the selected control
  useEffect(() => {
    const wheel = (ev: WheelEvent) => {
      const st = useStore.getState()
      if (!st.selected || !st.focus) return
      ev.preventDefault()
      const { pedal, key } = st.selected
      st.setValue(pedal, key, st.values[pedal][key] - ev.deltaY * 0.0006)
    }
    gl.domElement.addEventListener('wheel', wheel, { passive: false })
    return () => gl.domElement.removeEventListener('wheel', wheel)
  }, [gl])
  return null
}

// ---------------------------------------------------------------------------------------------
export function Scene() {
  const chain = useStore((s) => s.chain)
  const draft = useStore((s) => s.draft)
  const editing = useStore((s) => s.editing)
  const drag = useStore((s) => s.drag)
  const layout = useMemo(() => computeLayout(editing ? draft : chain, editing, drag), [chain, draft, editing, drag])
  const layoutRef = useRef(layout); layoutRef.current = layout
  const groups = useRef<Record<string, THREE.Object3D>>({})
  const onDown = (e: ThreeEvent<PointerEvent>, id: PedalId) =>
    (window as unknown as { __pedalDown?: (e: ThreeEvent<PointerEvent>, id: PedalId) => void }).__pedalDown?.(e, id)


  return (
    <>
      <color attach="background" args={['#050505']} />
      <ambientLight intensity={0.25} />
      <directionalLight position={[-18, 40, 30]} intensity={1.5} />
      <directionalLight position={[10, 14, -40]} intensity={1.1} color="#dfe3ea" />{/* rim light so black pedals read on black */}
      <Environment resolution={256}>
        <Lightformer form="rect" intensity={2.4} position={[0, 30, 10]} rotation={[Math.PI / 2, 0, 0]} scale={[60, 20, 1]} />
        <Lightformer form="rect" intensity={1.3} position={[-40, 12, 20]} rotation={[0, Math.PI / 3, 0]} scale={[30, 12, 1]} />
        <Lightformer form="rect" intensity={1.0} position={[40, 10, 10]} rotation={[0, -Math.PI / 3, 0]} scale={[30, 10, 1]} />
        <Lightformer form="rect" intensity={1.6} position={[0, 8, -40]} scale={[70, 8, 1]} />
      </Environment>
      <DotFloor />

      <CameraRig layout={layout} />
      <Interaction layoutRef={layoutRef} groups={groups} />

      <Suspense fallback={null}>
        <IoModule side="input" x={layout.inputX} />
        <IoModule side="output" x={layout.outputX} />
        {ALL_PEDALS.map((id) => layout.pedals[id] && (
          <PedalModel key={id} id={id} slot={layout.pedals[id]} onDown={onDown} groupRef={(g) => { if (g) groups.current[id] = g }} />
        ))}
      </Suspense>
    </>
  )
}
