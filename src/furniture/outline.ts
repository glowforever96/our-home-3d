import * as THREE from 'three'
import type { FurnitureKind } from './catalog'
import { buildFurniture, disposeFurniture } from './model'

/** 이보다 덜 튀어나온 꼭짓점은 뺀다 (m) */
const TOLERANCE = 0.0015
const MAX_POINTS = 40

const cache = new WeakMap<FurnitureKind, number[]>()

const rect = (w: number, d: number) => [-w / 2, -d / 2, w / 2, -d / 2, w / 2, d / 2, -w / 2, d / 2]

/** 볼록 껍질. pts 는 x,z 를 번갈아 담은 목록 */
function hull(pts: number[]): number[] {
  const n = pts.length / 2
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => pts[a * 2] - pts[b * 2] || pts[a * 2 + 1] - pts[b * 2 + 1])
  const cross = (o: number, a: number, b: number) =>
    (pts[a * 2] - pts[o * 2]) * (pts[b * 2 + 1] - pts[o * 2 + 1]) - (pts[a * 2 + 1] - pts[o * 2 + 1]) * (pts[b * 2] - pts[o * 2])
  const half = (ids: number[]) => {
    const out: number[] = []
    for (const i of ids) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], i) <= 1e-12) out.pop()
      out.push(i)
    }
    out.pop()
    return out
  }
  return [...half(order), ...half(order.reverse())].flatMap((i) => [pts[i * 2], pts[i * 2 + 1]])
}

/** 거의 일직선 위에 있는 꼭짓점을 덜어 낸다 */
function simplify(poly: number[]): number[] {
  const p = poly.slice()
  for (;;) {
    const n = p.length / 2
    if (n <= 4) return p
    let best = -1
    let least = Infinity
    for (let i = 0; i < n; i++) {
      const a = ((i + n - 1) % n) * 2
      const b = ((i + 1) % n) * 2
      const ex = p[b] - p[a]
      const ez = p[b + 1] - p[a + 1]
      const dist = Math.abs(ex * (p[i * 2 + 1] - p[a + 1]) - ez * (p[i * 2] - p[a])) / (Math.hypot(ex, ez) || 1)
      if (dist < least) {
        least = dist
        best = i
      }
    }
    if (least >= TOLERANCE && n <= MAX_POINTS) return p
    p.splice(best * 2, 2)
  }
}

/**
 * 가구를 위에서 내려다본 윤곽(볼록 다각형, m).
 * 로컬 좌표 x,z 를 번갈아 담고, x→z 방향으로 돈다(collide.ts 의 Box2.poly 와 같은 약속).
 * 원형 식탁은 원에 가깝게, 사각 가구는 사각형으로 나온다.
 */
export function outline(kind: FurnitureKind): number[] {
  const hit = cache.get(kind)
  if (hit) return hit
  const [w, d] = kind.size
  let poly = rect(w / 1000, d / 1000)
  if (kind.model?.length) {
    const root = buildFurniture(kind)
    root.updateMatrixWorld(true)
    const pts: number[] = []
    const v = new THREE.Vector3()
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      const pos = o.geometry.getAttribute('position')
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld)
        if (Number.isFinite(v.x) && Number.isFinite(v.z)) pts.push(v.x, v.z)
      }
    })
    disposeFurniture(root)
    const found = pts.length >= 6 ? simplify(hull(pts)) : []
    if (found.length >= 6) poly = found
  }
  cache.set(kind, poly)
  return poly
}

/** 볼록 다각형을 바깥으로 off 만큼 넓힌다 */
export function grow(poly: number[], off: number): number[] {
  const n = poly.length / 2
  const normal = (i: number): [number, number] => {
    const j = (i + 1) % n
    const ex = poly[j * 2] - poly[i * 2]
    const ez = poly[j * 2 + 1] - poly[i * 2 + 1]
    const len = Math.hypot(ex, ez) || 1
    return [ez / len, -ex / len]
  }
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const [ax, az] = normal((i + n - 1) % n)
    const [bx, bz] = normal(i)
    const k = off / Math.max(1 + ax * bx + az * bz, 0.2)
    out.push(poly[i * 2] + (ax + bx) * k, poly[i * 2 + 1] + (az + bz) * k)
  }
  return out
}
