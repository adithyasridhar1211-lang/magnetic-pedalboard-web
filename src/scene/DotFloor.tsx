// The "surface": a field of softly lit points on black. It dissolves (sinking and fading outward from the
// pedals) when editing starts, and lights back up in ripples from where the pedals land.
import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useStore } from '../store'
import { computeLayout } from '../layout'
import { PEDALS, type PedalId } from '../pedals'
import { CLOSE_MS } from './float'

const SPACING = 1.5      // 15 mm between points
const MAX_O = 8

const vert = /* glsl */ `
  attribute float aRand;
  uniform float uT, uStart, uState, uScale, uSize;
  uniform vec3 uO[${MAX_O}];
  varying float vA; varying float vFlash;
  void main() {
    vec3 p = position;
    float d = 1e4;
    for (int i = 0; i < ${MAX_O}; i++) if (uO[i].z > 0.5) d = min(d, length(p.xz - uO[i].xy));
    float base = 1.0 - smoothstep(14.0, 78.0, length(p.xz * vec2(0.72, 1.25)));
    float t = uT - uStart, vis = 1.0, flash = 0.0;
    if (uState < 0.5) {                      // vanish: nearest the pedals go first, sinking as they fade
      float k = clamp((t - d * 0.016 - aRand * 0.28) / 0.5, 0.0, 1.0);
      vis = 1.0 - k; p.y -= k * k * 2.6;
    } else {                                 // appear: a ripple out from where the pedals landed
      float tt = t - 0.34 - d * 0.021 - aRand * 0.04;
      vis = smoothstep(0.0, 0.3, tt);
      flash = exp(-tt * tt * 55.0) * step(-0.12, tt) * (1.0 - smoothstep(0.0, 60.0, d));
    }
    vA = base * vis; vFlash = flash * (0.35 + 0.65 * base);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = max(1.5, uSize * uScale * (1.0 + flash * 1.6) / -mv.z);
    gl_Position = projectionMatrix * mv;
  }`
const frag = /* glsl */ `
  varying float vA; varying float vFlash;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    float a = 1.0 - smoothstep(0.05, 0.5, r);
    vec3 col = mix(vec3(0.74, 0.73, 0.76), vec3(1.0, 0.52, 0.2), clamp(vFlash * 1.4, 0.0, 1.0));
    float alpha = a * (vA * 0.85 + vFlash * 1.2);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }`

export function DotFloor() {
  const { size, camera, gl } = useThree()
  const mat = useRef<THREE.ShaderMaterial>(null)
  const mounted = useRef(performance.now() / 1000)
  const geo = useMemo(() => {
    const pts: number[] = [], rnd: number[] = []
    for (let x = -96; x <= 96; x += SPACING) for (let z = -54; z <= 60; z += SPACING) {
      pts.push(x, 0, z); rnd.push(Math.random())
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    g.setAttribute('aRand', new THREE.Float32BufferAttribute(rnd, 1))
    return g
  }, [])
  const uniforms = useMemo(() => ({
    uT: { value: 0 }, uStart: { value: 0 }, uState: { value: 1 }, uScale: { value: 1 }, uSize: { value: 0.32 },
    uO: { value: Array.from({ length: MAX_O }, () => new THREE.Vector3()) },
  }), [])
  const lastKey = useRef('')

  useFrame(() => {
    const st = useStore.getState()
    if (!mat.current) return
    // r3f copies the uniforms prop, so always write to the material's own uniforms
    const u = mat.current.uniforms as typeof uniforms
    u.uT.value = performance.now() / 1000
    const fov = THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov)
    u.uScale.value = (size.height * gl.getPixelRatio()) / (2 * Math.tan(fov / 2))
    const editing = st.editing
    const start = editing ? st.editAt / 1000 : Math.max((st.landAt + CLOSE_MS) / 1000, mounted.current)
    const key = `${editing}:${start}`
    if (key !== lastKey.current) {
      lastKey.current = key
      // ripple origins: where things sit in the (confirmed) chain
      const lay = computeLayout(editing ? st.draft : st.chain, false, null)
      const xs: number[] = [lay.inputX, lay.outputX, ...(Object.keys(lay.pedals) as PedalId[])
        .filter((id) => lay.pedals[id].inChain).map((id) => lay.pedals[id].x + PEDALS[id].xOffset)]
      u.uO.value.forEach((v, i) => v.set(xs[i] ?? 0, 0, i < xs.length ? 1 : 0))
      u.uState.value = editing ? 0 : 1
      u.uStart.value = start
    }
  })

  return (
    <points geometry={geo} frustumCulled={false} renderOrder={-1}>
      <shaderMaterial ref={mat} vertexShader={vert} fragmentShader={frag} uniforms={uniforms}
        transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  )
}
