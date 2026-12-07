// The I/O modules at each end of the chain (they float and land with the pedals).
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { prepModel } from './PedalModel'
import { useStore } from '../store'
import { MODEL_EXT } from '../pedals'
import { LIFT, newMotion, stepMotion, phase as seqPhase } from './float'

const BASE = import.meta.env.BASE_URL
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))

export function IoModule({ side, x }: { side: 'input' | 'output'; x: number }) {
  const gltf = useGLTF(`${BASE}models/io_${side}.${MODEL_EXT}`)
  const ref = useRef<THREE.Group>(null)
  const motion = useRef(newMotion())
  const phase = useMemo(() => (side === 'input' ? 0.6 : 3.4), [side])
  const ledMats = useMemo(() => {
    prepModel(gltf.scene)
    const mats: THREE.MeshStandardMaterial[] = []
    gltf.scene.getObjectByName('led_power')?.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) mats.push(m.material as THREE.MeshStandardMaterial) })
    return mats
  }, [gltf])
  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05), g = ref.current
    if (!g) return
    const st = useStore.getState()
    const seq = seqPhase(st)
    g.position.x = damp(g.position.x, x, seq.kx, dt)
    const m = motion.current
    stepMotion(m, seq.floating ? LIFT : 0, seq.floating, dt, state.clock.elapsedTime, phase, seq.closing ? 0.25 : 1)
    g.position.y = m.y; g.rotation.x = m.rx; g.rotation.z = m.rz
    for (const l of ledMats) l.emissiveIntensity = st.started ? 3 : 0.05
  })
  const showLabel = useStore((s) => s.started && !s.focus)
  return (
    <group ref={ref} position={[x, 0, 0]}>
      <primitive object={gltf.scene} />
      {showLabel && (
        // where the signal comes from / goes to (it runs right to left, like the hardware)
        <Html position={[side === 'input' ? 3.1 : -3.1, 0.4, 0.6]} zIndexRange={[1, 0]}>
          <div className={`end-label ${side}`}>{side === 'input' ? <>from <b>guitar</b> ←</> : <>← to <b>amp</b></>}</div>
        </Html>
      )}
    </group>
  )
}
