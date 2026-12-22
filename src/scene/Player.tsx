'use client'

import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { pushOut, sightClip } from '../furniture/collide'
import { furniture } from '../furniture/store'
import type { Rect } from '../house/build'
import { ENTRY_Z, STEP } from '../house/plan'
import { BODY_RADIUS, EYE_HEIGHT, live, type ViewMode } from './store'

const WALK = 1.5 // m/s
const RUN = 3
const TURN = 1.9 // rad/s
const LOOK = 0.0042 // rad/px

/** 발밑 바닥 높이(m): 현관은 마루보다 낮고, 디딤돌은 그 중간 */
export function floorAt(x: number, z: number) {
  if (x < 5.0 || x > 7.005 || z < STEP.y0 / 1000) return 0
  return (z < STEP.y1 / 1000 ? STEP.z : ENTRY_Z) / 1000
}

/** 원(사람)과 사각형(벽·가구) 충돌을 밀어내기로 해소 → 벽을 따라 미끄러진다 */
function collide(x: number, z: number, rects: Rect[]): [number, number] {
  const r = BODY_RADIUS
  for (let pass = 0; pass < 3; pass++) {
    for (const b of rects) {
      const x0 = b[0] / 1000
      const z0 = b[1] / 1000
      const x1 = b[2] / 1000
      const z1 = b[3] / 1000
      if (x < x0 - r || x > x1 + r || z < z0 - r || z > z1 + r) continue
      const cx = Math.min(Math.max(x, x0), x1)
      const cz = Math.min(Math.max(z, z0), z1)
      const dx = x - cx
      const dz = z - cz
      const d2 = dx * dx + dz * dz
      if (d2 >= r * r) continue
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2)
        x = cx + (dx / d) * r
        z = cz + (dz / d) * r
      } else {
        // 사각형 안에 들어간 경우: 가장 가까운 변으로
        const l = x - x0
        const rt = x1 - x
        const t = z - z0
        const bt = z1 - z
        const m = Math.min(l, rt, t, bt)
        if (m === l) x = x0 - r
        else if (m === rt) x = x1 + r
        else if (m === t) z = z0 - r
        else z = z1 + r
      }
    }
  }
  return [x, z]
}

export function Player({ mode, blockers }: { mode: ViewMode; blockers: Rect[] }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const dom = useThree((s) => s.gl.domElement)
  const keys = useRef(new Set<string>())
  const orbit = useRef<OrbitControls | null>(null)
  const floorY = useRef(floorAt(live.x, live.z))

  // 키보드
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return
      keys.current.add(e.code)
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault()
    }
    const up = (e: KeyboardEvent) => keys.current.delete(e.code)
    const blur = () => keys.current.clear()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [])

  // 드래그로 둘러보기 (마우스·터치 공통)
  useEffect(() => {
    if (mode !== 'walk') return
    let id: number | null = null
    let px = 0
    let py = 0
    const down = (e: PointerEvent) => {
      if (id !== null) return
      id = e.pointerId
      px = e.clientX
      py = e.clientY
      dom.setPointerCapture(e.pointerId)
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return
      live.yaw += (e.clientX - px) * LOOK
      live.pitch = Math.min(1.2, Math.max(-1.2, live.pitch + (e.clientY - py) * LOOK))
      px = e.clientX
      py = e.clientY
    }
    const end = (e: PointerEvent) => {
      if (e.pointerId === id) id = null
    }
    dom.addEventListener('pointerdown', down)
    dom.addEventListener('pointermove', move)
    dom.addEventListener('pointerup', end)
    dom.addEventListener('pointercancel', end)
    return () => {
      dom.removeEventListener('pointerdown', down)
      dom.removeEventListener('pointermove', move)
      dom.removeEventListener('pointerup', end)
      dom.removeEventListener('pointercancel', end)
    }
  }, [mode, dom])

  // 조감도 컨트롤
  useEffect(() => {
    if (mode !== 'orbit') return
    const c = new OrbitControls(camera, dom)
    c.target.set(6.05, 0, 4.5)
    c.maxPolarAngle = Math.PI / 2 - 0.05
    c.minDistance = 3
    c.maxDistance = 40
    c.enableDamping = true
    camera.fov = 45
    camera.updateProjectionMatrix()
    camera.position.set(6.05, 17, 12.5)
    c.update()
    orbit.current = c
    return () => {
      c.dispose()
      orbit.current = null
      camera.fov = 72
      camera.updateProjectionMatrix()
    }
  }, [mode, camera, dom])

  useFrame((_, rawDt) => {
    if (mode === 'orbit') {
      const c = orbit.current
      if (c) {
        c.update()
        live.tx = c.target.x
        live.tz = c.target.z
      }
      return
    }
    const dt = Math.min(rawDt, 0.05)
    const k = keys.current
    const has = (...codes: string[]) => codes.some((c) => k.has(c))

    const turn = (has('ArrowLeft', 'KeyQ') ? 1 : 0) - (has('ArrowRight', 'KeyE') ? 1 : 0)
    live.yaw += turn * TURN * dt

    let fwd = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0) - live.joyY
    let side = (has('KeyD') ? 1 : 0) - (has('KeyA') ? 1 : 0) + live.joyX
    const len = Math.hypot(fwd, side)
    if (len > 1) {
      fwd /= len
      side /= len
    }
    if (len > 0.01) {
      const speed = has('ShiftLeft', 'ShiftRight') ? RUN : WALK
      const sin = Math.sin(live.yaw)
      const cos = Math.cos(live.yaw)
      const nx = live.x + (-sin * fwd + cos * side) * speed * dt
      const nz = live.z + (-cos * fwd - sin * side) * speed * dt
      // 벽 → 놓인 가구 → 다시 벽(가구에 밀려 벽 속으로 들어가지 않게)
      const [wx, wz] = collide(nx, nz, blockers)
      let [x, z] = [wx, wz]
      const boxes = furniture.boxes()
      for (const b of boxes) [x, z] = pushOut(x, z, b, BODY_RADIUS)
      if (boxes.length) [x, z] = collide(x, z, blockers)
      // 가구가 내 자리를 덮고 있으면 밀려나다 벽을 넘을 수 있다 → 그럴 땐 가구를 무시하고 걸어 나오게 둔다
      ;[live.x, live.z] = sightClip(live.x, live.z, x, z, blockers) < 1 ? [wx, wz] : [x, z]
    }
    // 현관 단차를 내려서면 눈높이도 부드럽게 따라 내려간다
    floorY.current += (floorAt(live.x, live.z) - floorY.current) * Math.min(1, dt * 10)
    camera.position.set(live.x, EYE_HEIGHT + floorY.current, live.z)
    camera.rotation.set(live.pitch, live.yaw, 0, 'YXZ')
  })

  return null
}
