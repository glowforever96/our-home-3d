'use client'

import { memo, useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { Rect } from '../house/build'
import { KIND, type FurnitureKind } from '../furniture/catalog'
import { sightClip } from '../furniture/collide'
import { buildFurniture, disposeFurniture } from '../furniture/model'
import { grow, outline } from '../furniture/outline'
import { baseY, furniture, useFurniture, type Placed } from '../furniture/store'
import { floorAt } from '../house/plan'
import { EYE_HEIGHT, live, type ViewMode } from './store'

const UNIT = new THREE.BoxGeometry(1, 1, 1)
const ACCENT = '#e85430'
const SNAP = Math.PI / 12 // 15°
/** 터치로 가구를 집어 드는 데 걸리는 시간(ms) */
const LONG_PRESS = 450
const HANDLE_GAP = 0.34

/** 임시 모델: 상자 부품 묶음. 나중에 생성된 3D 모델이 이 자리를 대신한다 */
const Body = memo(function Body({ kind }: { kind: FurnitureKind }) {
  if (kind.model) return <ModelBody kind={kind} />
  return (
    <>
      {kind.parts.map((p, i) => (
        <mesh
          key={i}
          geometry={UNIT}
          position={[(p.min[0] + p.max[0]) / 2000, (p.min[1] + p.max[1]) / 2000, (p.min[2] + p.max[2]) / 2000]}
          scale={[(p.max[0] - p.min[0]) / 1000, (p.max[1] - p.min[1]) / 1000, (p.max[2] - p.min[2]) / 1000]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial color={p.color} roughness={0.8} />
        </mesh>
      ))}
    </>
  )
})

/** 상품 캡처로 만든 모델 */
function ModelBody({ kind }: { kind: FurnitureKind }) {
  const object = useMemo(() => buildFurniture(kind), [kind])
  useEffect(() => () => disposeFurniture(object), [object])
  return <primitive object={object} />
}

const pose = (p: Placed) => ({
  position: [p.x, baseY(p), p.z] as [number, number, number],
  rotation: [0, p.rot, 0] as [number, number, number],
})

/** 고른 가구 둘레의 바닥 테두리 + 앞쪽 회전 손잡이 */
function Gizmo({ item, handle }: { item: Placed; handle: RefObject<THREE.Mesh | null> }) {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const [w, d, tall] = KIND[item.kind].size
  const hd = d / 2000 + 0.04
  const t = 0.02
  // 멀리서(조감도)도 잡기 쉽게 손잡이는 거리에 맞춰 키운다
  useFrame(() => {
    const h = handle.current
    if (h) h.scale.setScalar(Math.max(1, camera.position.distanceTo(h.getWorldPosition(tmp)) / 5))
    // "배치" 버튼(HTML)이 가구를 가리지 않고 바로 위에 뜨도록, 화면에 비친 가구 상자의 윗변을 넘겨준다
    const y0 = baseY(item)
    const c = Math.cos(item.rot)
    const s = Math.sin(item.rot)
    let x0 = Infinity
    let x1 = -Infinity
    let top = Infinity
    let seen = 0
    for (let i = 0; i < 8; i++) {
      const lx = ((i & 1 ? 1 : -1) * w) / 2000
      const lz = ((i & 2 ? 1 : -1) * d) / 2000
      tmp.set(item.x + lx * c + lz * s, y0 + (i & 4 ? tall / 1000 : 0), item.z - lx * s + lz * c).project(camera)
      // 카메라 뒤로 넘어간 모서리는 뺀다(가까이 붙어 서면 흔하다)
      if (tmp.z < -1 || tmp.z > 1) continue
      seen++
      x0 = Math.min(x0, tmp.x)
      x1 = Math.max(x1, tmp.x)
      top = Math.min(top, -tmp.y)
    }
    // 모서리가 하나도 안 보이면(가구 한가운데를 코앞에서 볼 때) 화면 위쪽 가운데에 둔다
    if (!seen) {
      x0 = x1 = 0
      top = -0.6
    }
    live.pinOn = true
    // 화면 밖으로는 나가지 않게
    live.pinX = Math.min(Math.max(((x0 + x1) / 4 + 0.5) * size.width, 70), size.width - 70)
    live.pinY = Math.min(Math.max((top * 0.5 + 0.5) * size.height - 10, 96), size.height - 110)
  })
  useEffect(
    () => () => {
      live.pinOn = false
    },
    [],
  )
  // 테두리와 붉은 표시는 판정에 쓰는 실제 윤곽을 따라 그린다
  const kind = KIND[item.kind]
  const [edge, block] = useMemo(() => {
    const poly = outline(kind)
    const a = grow(poly, 0.03)
    const b = grow(poly, 0.05)
    const n = poly.length / 2
    const pos: number[] = []
    const idx: number[] = []
    for (let i = 0; i < n; i++) {
      pos.push(a[i * 2], 0.01, a[i * 2 + 1], b[i * 2], 0.01, b[i * 2 + 1])
      const j = (i + 1) % n
      idx.push(i * 2, j * 2, i * 2 + 1, i * 2 + 1, j * 2, j * 2 + 1)
    }
    const ring = new THREE.BufferGeometry()
    ring.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    ring.setIndex(idx)
    const c = grow(poly, 0.01)
    const shape = new THREE.Shape(Array.from({ length: n }, (_, i) => new THREE.Vector2(c[i * 2], -c[i * 2 + 1])))
    // 밀어낸 방향(z)을 위(y)로 세운다
    const prism = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false }).rotateX(-Math.PI / 2)
    return [ring, prism]
  }, [kind])
  useEffect(
    () => () => {
      edge.dispose()
      block.dispose()
    },
    [edge, block],
  )
  const strip = (x: number, z: number, sx: number, sz: number) => (
    <mesh geometry={UNIT} position={[x, 0.008, z]} scale={[sx, 0.004, sz]}>
      <meshBasicMaterial color={ACCENT} toneMapped={false} />
    </mesh>
  )
  return (
    <group {...pose(item)}>
      {/* 벽·가구와 겹치면 가구를 붉게 — 이대로 배치하면 가까운 빈 자리로 튕겨난다 */}
      {!furniture.fits(item) && (
        <mesh geometry={block} scale={[1, tall / 1000 + 0.02, 1]} renderOrder={9}>
          <meshBasicMaterial color="#ff2d2d" toneMapped={false} transparent opacity={0.45} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      )}
      <mesh geometry={edge}>
        <meshBasicMaterial color={ACCENT} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      {strip(0, hd + HANDLE_GAP / 2, t, HANDLE_GAP)}
      <mesh ref={handle} position={[0, 0.06, hd + HANDLE_GAP]} renderOrder={10}>
        <sphereGeometry args={[0.06, 20, 12]} />
        <meshBasicMaterial color={ACCENT} toneMapped={false} depthTest={false} transparent />
      </mesh>
    </group>
  )
}
const tmp = new THREE.Vector3()

type Drag =
  | { kind: 'move'; id: string; pointer: number; y: number; off: [number, number] | null }
  | { kind: 'turn'; id: string; pointer: number }

/**
 * 놓인 가구와 마우스·터치 조작.
 * 가구는 "커서가 가리키는 지점"을 따라온다 — 걷기 시점과 조감도에서 같은 방식.
 * 놓인 면(바닥·상판·다른 가구 위) 위에서 움직이다가, 더 못 가는데 커서가 다른 면을 가리키면 그 면으로 옮겨 간다.
 */
export function FurnitureLayer({ mode, wallRects }: { mode: ViewMode; wallRects: Rect[] }) {
  const { items, selected } = useFurniture()
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const dom = gl.domElement
  const root = useRef<THREE.Group>(null)
  const handle = useRef<THREE.Mesh>(null)
  const sel = items.find((p) => p.id === selected)

  // 그림자 맵은 평소 1초에 한 번만 갱신된다 → 가구가 움직이는 동안은 조금 더 자주
  const stale = useRef(false)
  const last = useRef(0)
  useEffect(() => {
    stale.current = true
  }, [items])
  useFrame(({ clock }) => {
    if (!stale.current || clock.elapsedTime - last.current < 0.1) return
    stale.current = false
    last.current = clock.elapsedTime
    gl.shadowMap.needsUpdate = true
  })

  useEffect(() => {
    // 캔버스보다 먼저(부모의 캡처 단계) 받아서, 가구를 잡았을 때는 시점 드래그·조감도 회전으로 넘어가지 않게 한다
    const host = dom.parentElement ?? dom
    const ray = new THREE.Raycaster()
    const ndc = new THREE.Vector2()
    let drag: Drag | null = null
    /** 끌기로 이어지지 않은 누름. id 는 그 자리에 있던(아직 고르지 않은) 가구 */
    let tap: { pointer: number; x: number; y: number; id: string | null } | null = null
    /** 바로 앞의 가구 클릭. 같은 가구를 곧바로 한 번 더 클릭하면 고른다(마우스) */
    let last: { id: string; x: number; y: number; at: number } | null = null
    /** 길게 누르기 타이머(터치) */
    let press = 0
    /** 캔버스를 누르고 있는 손가락들 */
    const held = new Set<number>()

    const aim = (e: { clientX: number; clientY: number }) => {
      const r = dom.getBoundingClientRect()
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera)
    }
    const eye = () => ray.ray.origin

    /** 커서 광선이 높이 y 인 수평면과 만나는 점. 걷는 중에는 벽 너머로 넘어가지 않게 벽 앞에서 자른다 */
    const onPlane = (y: number): [number, number] | null => {
      const { origin: o, direction: d } = ray.ray
      // 걷는 중에는 커서가 지평선 근처나 그 너머로 가도 끊기지 않게 광선 기울기에 하한을 둔다(면이 눈보다 높으면 반대로)
      const t = (y - o.y) / (mode !== 'walk' ? d.y : y <= o.y ? Math.min(d.y, -0.08) : Math.max(d.y, 0.08))
      if (!Number.isFinite(t) || t <= 0 || t > (mode === 'walk' ? 12 : 120)) return null
      let x = o.x + d.x * t
      let z = o.z + d.z * t
      if (mode === 'walk') {
        const k = sightClip(o.x, o.z, x, z, wallRects)
        if (k < 1) {
          x = o.x + (x - o.x) * k
          z = o.z + (z - o.z) * k
        }
      }
      return [x, z]
    }

    const pick = (): 'handle' | { id: string; point: THREE.Vector3 } | null => {
      if (handle.current && ray.intersectObject(handle.current, false).length) return 'handle'
      const hit = root.current && ray.intersectObject(root.current, true)[0]
      if (!hit) return null
      // 걷는 중에는 벽 뒤 가구를 잡지 못한다(조감도는 천장이 없으니 그대로)
      if (mode === 'walk' && sightClip(eye().x, eye().z, hit.point.x, hit.point.z, wallRects) < 1) return null
      let o: THREE.Object3D | null = hit.object
      while (o && !o.userData.id) o = o.parent
      return o ? { id: o.userData.id as string, point: hit.point } : null
    }

    /** 가구를 잡아 옮기기 시작(광선은 미리 맞춰 둔다) */
    const grab = (item: Placed, hy: number, pointer: number) => {
      // 걷는 중에 눈높이 근처를 잡으면 광선이 수평면과 거의 나란해져 가구가 튄다 → 끄는 면을 눈보다 충분히 낮게
      const y = mode === 'walk' ? Math.min(hy, floorAt(item.x, item.z) + EYE_HEIGHT - 0.65) : hy
      const p = onPlane(y)
      drag = { kind: 'move', id: item.id, pointer, y, off: p && [item.x - p[0], item.z - p[1]] }
    }

    const down = (e: PointerEvent) => {
      if (e.target !== dom || (e.pointerType === 'mouse' && e.button !== 0)) return
      held.add(e.pointerId)
      if (drag) {
        // 가구를 끄는 중에 얹은 다른 손가락은 조감도 카메라로 넘기지 않는다
        e.stopPropagation()
        return
      }
      // 두 손가락 동작(확대·이동)은 가구를 잡지 않고 카메라에 맡긴다
      if (held.size > 1) {
        clearTimeout(press)
        tap = null
        return
      }
      aim(e)
      const hit = pick()
      const id = hit === 'handle' ? furniture.get().selected : hit?.id
      const item = furniture.get().items.find((p) => p.id === id)
      // 고르지 않은 가구는 끌어도 잡히지 않는다(둘러보다 실수로 옮기지 않게). 두 번 눌러야 고른다
      if (!hit || !item || (hit !== 'handle' && item.id !== furniture.get().selected)) {
        tap = { pointer: e.pointerId, x: e.clientX, y: e.clientY, id: item?.id ?? null }
        // 터치는 길게 눌러 집어 든다. 손가락을 떼지 않고 그대로 끌면 옮겨진다
        if (hit && item && e.pointerType !== 'mouse') {
          const { pointerId, clientX, clientY } = e
          const hy = hit === 'handle' ? 0 : hit.point.y
          clearTimeout(press)
          press = window.setTimeout(() => {
            const it = furniture.get().items.find((p) => p.id === item.id)
            if (tap?.pointer !== pointerId || !it) return
            tap = null
            furniture.select(it.id)
            navigator.vibrate?.(10)
            aim({ clientX, clientY })
            // 고르면서 앞서 고른 가구가 배치되는데, 그게 받침이면 이 가구도 같이 밀렸을 수 있다 → 지금 자리를 다시 읽는다
            grab(furniture.get().items.find((p) => p.id === it.id) ?? it, hy, pointerId)
          }, LONG_PRESS)
        }
        return
      }
      if (hit === 'handle') drag = { kind: 'turn', id: item.id, pointer: e.pointerId }
      else grab(item, hit.point.y, e.pointerId)
      e.stopPropagation()
      e.preventDefault()
      dom.setPointerCapture(e.pointerId)
      dom.style.cursor = 'grabbing'
    }

    const move = (e: PointerEvent) => {
      // 손가락이 움직이면 길게 누르기가 아니라 둘러보기다
      if (tap?.pointer === e.pointerId && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 12) clearTimeout(press)
      if (!drag) {
        // 마우스를 올리면 잡을 수 있다는 표시
        if (e.pointerType === 'mouse' && e.buttons === 0 && e.target === dom) {
          aim(e)
          const hit = pick()
          dom.style.cursor = !hit ? '' : hit === 'handle' || hit.id === furniture.get().selected ? 'move' : 'pointer'
        }
        return
      }
      if (e.pointerId !== drag.pointer) return
      // 길게 눌러 잡은 손가락은 카메라가 이미 따라가고 있다 → 끄는 동안의 움직임은 카메라에 넘기지 않는다
      e.stopPropagation()
      const item = furniture.get().items.find((p) => p.id === drag!.id)
      if (!item) return
      aim(e)
      if (drag.kind === 'move') {
        const p = onPlane(drag.y)
        // 잡을 때 커서가 지평선 위였다면, 바닥을 처음 가리킨 순간을 기준으로 삼는다(튀지 않게)
        if (p) drag.off ??= [item.x - p[0], item.z - p[1]]
        if (p && drag.off && furniture.moveTo(item.id, p[0] + drag.off[0], p[1] + drag.off[1])) return
        // 더 못 간다 → 커서가 가구를 벗어나 다른 면(상판·선반·다른 가구 위·바닥)을 가리키면 그 면으로 옮긴다
        const hit = furniture.aim(item.id, ray.ray.origin, ray.ray.direction, mode === 'walk' ? 12 : 120)
        if (!hit || hit.self || !hit.up || !furniture.hop(item.id, hit.x, hit.z, hit.lv)) return
        // 옮겨 간 면 위에서는 커서가 가리키는 점을 따라온다. 다음 움직임과 같은 계산(onPlane)으로 기준을 잡아야 튀지 않는다
        const now = furniture.get().items.find((q) => q.id === item.id)
        const q = onPlane(hit.y)
        drag.y = hit.y
        drag.off = now && q ? [now.x - q[0], now.z - q[1]] : null
        return
      }
      const p = onPlane(baseY(item))
      if (!p || Math.hypot(p[0] - item.x, p[1] - item.z) < 0.08) return
      const a = Math.atan2(p[0] - item.x, p[1] - item.z)
      // 15°씩 딱딱 맞추고, Shift 를 누르면 자유롭게
      furniture.turn(item.id, e.shiftKey ? a : Math.round(a / SNAP) * SNAP)
    }

    const up = (e: PointerEvent) => {
      held.delete(e.pointerId)
      if (tap?.pointer === e.pointerId) clearTimeout(press)
      if (drag?.pointer === e.pointerId) {
        drag = null
        dom.style.cursor = ''
        if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId)
      }
      if (tap?.pointer === e.pointerId) {
        const still = Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < (e.pointerType === 'mouse' ? 5 : 12)
        if (e.type === 'pointerup' && still) {
          const { id } = tap
          // 빈 곳을 (끌지 않고) 누르면 배치 확정
          if (!id) furniture.place()
          else if (e.pointerType !== 'mouse') last = null
          else if (last?.id === id && e.timeStamp - last.at < 400 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30) {
            furniture.select(id)
            last = null
          } else last = { id, x: e.clientX, y: e.clientY, at: e.timeStamp }
        }
        tap = null
      }
    }

    host.addEventListener('pointerdown', down, true)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      host.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointermove', move, true)
      clearTimeout(press)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      dom.style.cursor = ''
    }
  }, [camera, dom, mode, wallRects])

  return (
    <>
      <group ref={root}>
        {items.map((p) => (
          <group key={p.id} {...pose(p)} userData={{ id: p.id }}>
            <Body kind={KIND[p.kind]} />
          </group>
        ))}
      </group>
      {sel && <Gizmo item={sel} handle={handle} />}
    </>
  )
}
