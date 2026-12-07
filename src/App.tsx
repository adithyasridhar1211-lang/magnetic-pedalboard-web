import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { Scene } from './scene/Scene'
import { preloadModels } from './scene/PedalModel'
import { Overlay } from './ui/Overlay'
import { useStore } from './store'

preloadModels()

export default function App() {
  return (
    <div className="app">
      <Canvas
        dpr={[1, 2]}
        camera={{ fov: 30, near: 1, far: 900, position: [0, 40, 40] }}
        gl={{ antialias: true, toneMapping: THREE.AgXToneMapping, powerPreference: 'high-performance' }}
        onPointerMissed={() => { const s = useStore.getState(); if (!s.editing) s.setFocus(null) }}
      >
        <Scene />
      </Canvas>
      <Overlay />
    </div>
  )
}
