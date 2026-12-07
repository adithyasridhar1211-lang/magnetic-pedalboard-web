import { useEffect, useMemo, useRef } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { PEDALS, MODEL_EXT, type PedalId } from '../pedals'
import { useStore } from '../store'
import { live } from '../audio/engine'
import type { Slot } from '../layout'
import { drawFuzzScreen } from './fuzzScreen'
import { LIFT, newMotion, stepMotion, phase as seqPhase } from './float'

const BASE = import.meta.env.BASE_URL
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))

/** Controls currently held down (for the press animation), keyed by `${pedal}:${node}`. */
export const pressed = new Set<string>()

/** Shared material prep: decal tints, z-fight protection for printed/flat parts, per-LED materials. */
export function prepModel(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    m.geometry.computeBoundingBox()
    const bb = m.geometry.boundingBox!
    if (/well_floor/.test(m.name)) {        // its walls coincide with the well's walls -> pull it in a hair
      const c = bb.getCenter(new THREE.Vector3())
      m.geometry.translate(-c.x, 0, -c.z); m.geometry.scale(0.996, 1, 0.997); m.geometry.translate(c.x, 0, c.z)
    }
    const flat = bb.max.y - bb.min.y < 0.02    // printed labels, ticks, decals (not plates)
    const mats = (Array.isArray(m.material) ? m.material : [m.material]).map((mat) => {
      const c = (mat as THREE.MeshStandardMaterial).clone()
      const tint = (m.userData?.decalTint ?? m.parent?.userData?.decalTint) as number[] | undefined
      if (tint) c.color.setRGB(tint[0], tint[1], tint[2])
      // Blender's anisotropy comes through as KHR_materials_anisotropy; without tangents it sparkles
      const phys = c as THREE.MeshPhysicalMaterial
      if (phys.anisotropy) phys.anisotropy = 0
      if (flat || c.transparent) { c.polygonOffset = true; c.polygonOffsetFactor = -2; c.polygonOffsetUnits = -4 }
      if (c.transparent) c.depthWrite = false
      return c
    })
    m.material = Array.isArray(m.material) ? mats : mats[0]
  })
}

interface LedRef { mats: THREE.MeshStandardMaterial[]; on: THREE.Color; base: number; source: string }

function collectLeds(root: THREE.Object3D, defs: { node: string; source: string }[]): LedRef[] {
  return defs.flatMap(({ node, source }) => {
    const n = root.getObjectByName(node)
    if (!n) return []
    const mats: THREE.MeshStandardMaterial[] = []
    n.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) mats.push(m.material as THREE.MeshStandardMaterial) })
    const first = mats[0]
    const lit = first && first.emissive.getHex() !== 0
    const on = lit ? first.emissive.clone() : new THREE.Color(1, 0.36, 0.06)
    const base = lit ? Math.max(1.5, first.emissiveIntensity) : 3
    return [{ mats, on, base, source }]
  })
}

export function PedalModel({ id, slot, onDown, groupRef }: {
  id: PedalId; slot: Slot; onDown: (e: ThreeEvent<PointerEvent>, id: PedalId) => void
  groupRef?: (g: THREE.Group | null) => void
}) {
  const def = PEDALS[id]
  const gltf = useGLTF(BASE + def.model)
  const group = useRef<THREE.Group>(null)
  const glow = useRef<THREE.Group>(null)
  const motion = useRef(newMotion())
  const phase = useMemo(() => Math.random() * 6.28, [])

  const rig = useMemo(() => {
    const root = gltf.scene
    prepModel(root)
    const controls = def.params.map((p) => {
      const node = root.getObjectByName(p.node)
      return node ? { p, node, rest: node.userData.rest ?? 0.5, base: node.position.clone(), baseRot: node.rotation.clone(), ud: node.userData } : null
    }).filter(Boolean) as { p: typeof def.params[number]; node: THREE.Object3D; rest: number; base: THREE.Vector3; baseRot: THREE.Euler; ud: Record<string, number | number[] | string> }[]
    // generous invisible touch targets so small levers / tabs are easy to hit on a phone
    for (const c of controls) {
      if (c.p.kind === 'knob' || c.node.getObjectByName(c.node.name + '_hit')) continue
      const box = new THREE.Box3().setFromObject(c.node)
      if (box.isEmpty()) continue
      const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3())
      const local = c.node.worldToLocal(ctr.clone())
      const pad = 0.25
      const geo = new THREE.BoxGeometry(Math.max(size.x + pad, 1.2), Math.max(size.y + pad, 0.8), Math.max(size.z + pad, 1.2))
      const hit = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }))
      hit.name = c.node.name + '_hit'; hit.position.copy(local)
      c.node.add(hit)
    }
    const leds = collectLeds(root, def.leds)
    // fuzz screen -> live canvas
    let screen: { tex: THREE.CanvasTexture; canvas: HTMLCanvasElement; key: string; uv: number[] } | null = null
    const sn = root.getObjectByName('screen_main')
    let uvRect = [0, 0, 1, 1]
    if (sn) {
      const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 2048
      const tex = new THREE.CanvasTexture(canvas); tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace
      sn.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        const mat = m.material as THREE.MeshPhysicalMaterial
        // dark glass over the panel (the Blender glass comes through light and transmissive)
        mat.color.set(0.01, 0.01, 0.012); mat.transmission = 0; mat.roughness = 0.18; mat.metalness = 0
        if (mat.emissiveMap) {
          mat.emissiveMap = tex; mat.emissive.set(1, 1, 1); mat.emissiveIntensity = 1.4
          // the panel only uses part of the texture: remember which part, so we draw inside it
          // (the glass is a box with a cube unwrap: use the UVs of its upward-facing vertices only)
          const uv = m.geometry.getAttribute('uv'), nrm = m.geometry.getAttribute('normal')
          if (uv && nrm) {
            let u0 = 1, u1 = 0, v0 = 1, v1 = 0
            for (let i = 0; i < uv.count; i++) {
              if (nrm.getY(i) < 0.9) continue
              const u = uv.getX(i), v = uv.getY(i); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v)
            }
            if (u1 > u0) uvRect = [u0, v0, u1, v1]
          }
        }
        mat.needsUpdate = true
      })
      screen = { tex, canvas, key: '', uv: uvRect }
    }
    return { controls, leds, screen }
  }, [gltf, def])

  // initial placement without animation
  useEffect(() => { if (group.current) { group.current.position.set(slot.x, slot.y, slot.z); group.current.scale.setScalar(slot.scale) } }, []) // eslint-disable-line

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    const g = group.current
    if (!g) return
    const st = useStore.getState()
    const dragging = st.drag?.id === id
    const seq = seqPhase(st)
    const hold = !st.editing && !slot.inChain          // dropped out of the chain: shrink where it is
    if (!hold) {
      const kx = dragging ? 18 : slot.inChain ? seq.kx : 7
      g.position.x = damp(g.position.x, slot.x, kx, dt)
      g.position.z = damp(g.position.z, slot.z, dragging ? 18 : 7, dt)
    }
    const m = motion.current
    const ty = seq.closing && slot.inChain ? LIFT : slot.y
    stepMotion(m, ty, seq.floating && !hold, dt, state.clock.elapsedTime, phase, dragging ? 0.3 : seq.closing ? 0.25 : 1)
    g.position.y = m.y; g.rotation.x = m.rx; g.rotation.z = m.rz
    const s = damp(g.scale.x, slot.scale, 7, dt); g.scale.setScalar(s)
    g.visible = s > 0.01
    const vals = st.values[id]
    for (const c of rig.controls) {
      const v = vals[c.p.key] ?? 0
      if (c.p.kind === 'knob') {
        const target = c.baseRot.y - (v - c.rest) * THREE.MathUtils.degToRad(300)
        c.node.rotation.y = damp(c.node.rotation.y, target, 30, dt)
      } else if (c.p.kind === 'slider') {
        const [lo, hi] = (c.ud.range_mm as number[]) ?? [0, 50]
        const target = c.base.z - (v - c.rest) * (hi - lo) / 10
        c.node.position.z = damp(c.node.position.z, target, 30, dt)
      } else if (c.p.kind === 'button') {
        const down = pressed.has(`${id}:${c.p.node}`)
        const travel = ((c.ud.travel_mm as number) ?? 1) / 10
        c.node.position.y = damp(c.node.position.y, c.base.y - (down ? travel : 0), 40, dt)
      } else if (c.p.kind === 'toggle') {
        const throwRad = THREE.MathUtils.degToRad(((c.ud.throw_deg as number) ?? 18) / 2)
        c.node.rotation.x = damp(c.node.rotation.x, c.baseRot.x + (v > 0.5 ? -throwRad : throwRad), 25, dt)
      }
    }
    for (const l of rig.leds) {
      let k = 0
      if (l.source === 'env') k = vals.on > 0.5 && st.chain.includes(id) ? Math.min(1, live.env * 1.4) : 0
      else if (l.source.startsWith('page:')) k = vals.page === Number(l.source.slice(5)) ? 1 : 0.04
      else k = vals[l.source] > 0.5 ? 1 : 0.04
      for (const m of l.mats) { m.emissive.copy(l.on); m.emissiveIntensity = damp(m.emissiveIntensity, l.base * k, 18, dt) }
    }
    if (rig.screen) {
      const key = [vals.page, vals.tone, vals.mids, vals.toneBypass, vals.sustain, vals.volume, vals.on].map((x) => (x ?? 0).toFixed(3)).join()
      if (key !== rig.screen.key) { drawFuzzScreen(rig.screen.canvas, vals, rig.screen.uv); rig.screen.tex.needsUpdate = true; rig.screen.key = key }
    }
    // connector glow after a snap
    if (glow.current) {
      const t = (performance.now() - st.snapAt) / 1000
      const a = slot.inChain && t > 0 && t < 1.2 ? Math.sin((t / 1.2) * Math.PI) : 0
      glow.current.visible = a > 0.01
      glow.current.children.forEach((c) => (((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = a))
    }
  })

  const half = def.width / 2
  return (
    <group ref={(g) => { group.current = g; groupRef?.(g) }} onPointerDown={(e) => onDown(e, id)}
      onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = useStore.getState().editing ? 'grab' : 'pointer' }}
      onPointerOut={() => { document.body.style.cursor = '' }}>
      <primitive object={gltf.scene} />
      <group ref={glow} visible={false}>
        {[-1, 1].map((sd) => (
          <mesh key={sd} position={[def.xOffset + sd * (half + 0.02), 1.5, 0]}>
            <boxGeometry args={[0.12, 0.5, 2.6]} />
            <meshBasicMaterial color="#ff7a2a" transparent opacity={0} toneMapped={false} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

export function preloadModels() {
  for (const id of Object.keys(PEDALS) as PedalId[]) useGLTF.preload(BASE + PEDALS[id].model)
  useGLTF.preload(`${BASE}models/io_input.${MODEL_EXT}`); useGLTF.preload(`${BASE}models/io_output.${MODEL_EXT}`)
}
