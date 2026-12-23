import type { Rect } from '../house/build'

/** 평면에서 본 회전 사각형 (m, rad). hx·hz 는 반폭 */
export interface Box2 {
  x: number
  z: number
  hx: number
  hz: number
  rot: number
  /**
   * 실제 윤곽(볼록 다각형). 로컬 좌표 x,z 를 번갈아 담고 x→z 방향으로 돈다.
   * 있으면 사각형 대신 이것으로 판정한다(원형 식탁의 빈 모서리가 벽에 걸리지 않게). 사각형 hx·hz 안에 들어 있어야 한다.
   */
  poly?: number[]
}

/** 벽에 딱 붙여 놓을 수 있도록 이만큼은 겹쳐도 닿은 것으로 본다 */
const TOUCH = 0.001

export function rectToBox([x0, y0, x1, y1]: Rect): Box2 {
  return { x: (x0 + x1) / 2000, z: (y0 + y1) / 2000, hx: (x1 - x0) / 2000, hz: (y1 - y0) / 2000, rot: 0 }
}

/** 분리축 판정. three.js 의 rotation.y 와 같은 방향: 로컬 x → (cos, -sin), 로컬 z → (sin, cos) */
export function overlap(a: Box2, b: Box2): boolean {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const ra = Math.hypot(a.hx, a.hz)
  const rb = Math.hypot(b.hx, b.hz)
  if (dx * dx + dz * dz >= (ra + rb) * (ra + rb)) return false
  if (a.poly || b.poly) {
    const p = ring(a)
    const q = ring(b)
    return !apart(p, q) && !apart(q, p)
  }
  const ca = Math.cos(a.rot)
  const sa = Math.sin(a.rot)
  const cb = Math.cos(b.rot)
  const sb = Math.sin(b.rot)
  const axes = [ca, -sa, sa, ca, cb, -sb, sb, cb]
  for (let i = 0; i < 8; i += 2) {
    const nx = axes[i]
    const nz = axes[i + 1]
    const pa = a.hx * Math.abs(ca * nx - sa * nz) + a.hz * Math.abs(sa * nx + ca * nz)
    const pb = b.hx * Math.abs(cb * nx - sb * nz) + b.hz * Math.abs(sb * nx + cb * nz)
    if (Math.abs(dx * nx + dz * nz) >= pa + pb - TOUCH) return false
  }
  return true
}

/** 윤곽의 꼭짓점을 집 좌표로 */
function ring(b: Box2): number[] {
  const c = Math.cos(b.rot)
  const s = Math.sin(b.rot)
  const src = b.poly ?? [-b.hx, -b.hz, b.hx, -b.hz, b.hx, b.hz, -b.hx, b.hz]
  const out = new Array<number>(src.length)
  for (let i = 0; i < src.length; i += 2) {
    out[i] = b.x + src[i] * c + src[i + 1] * s
    out[i + 1] = b.z - src[i] * s + src[i + 1] * c
  }
  return out
}

/** p 의 변 가운데 둘을 갈라놓는 축이 있는지 */
function apart(p: number[], q: number[]): boolean {
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length
    let nx = p[j + 1] - p[i + 1]
    let nz = p[i] - p[j]
    const len = Math.hypot(nx, nz)
    if (len < 1e-9) continue
    nx /= len
    nz /= len
    let a0 = Infinity
    let a1 = -Infinity
    let b0 = Infinity
    let b1 = -Infinity
    for (let k = 0; k < p.length; k += 2) {
      const t = p[k] * nx + p[k + 1] * nz
      if (t < a0) a0 = t
      if (t > a1) a1 = t
    }
    for (let k = 0; k < q.length; k += 2) {
      const t = q[k] * nx + q[k + 1] * nz
      if (t < b0) b0 = t
      if (t > b1) b1 = t
    }
    if (Math.min(a1, b1) - Math.max(a0, b0) <= TOUCH) return true
  }
  return false
}

type Ok = (b: Box2) => boolean

/**
 * cur 에서 (tx, tz) 로 옮긴다. 막히면 닿는 데까지 간 뒤 x·z 로 나눠 더 가 본다
 * → 벽에 딱 붙고, 벽을 따라 미끄러진다.
 */
export function slide(cur: Box2, tx: number, tz: number, ok: Ok): [number, number] {
  const at = (x: number, z: number): Box2 => ({ ...cur, x, z })
  if (ok(at(tx, tz))) return [tx, tz]
  if (!ok(cur)) return [cur.x, cur.z]
  const reach = (x0: number, z0: number, x1: number, z1: number): [number, number] => {
    let lo = 0
    let hi = 1
    for (let i = 0; i < 9; i++) {
      const m = (lo + hi) / 2
      if (ok(at(x0 + (x1 - x0) * m, z0 + (z1 - z0) * m))) lo = m
      else hi = m
    }
    return [x0 + (x1 - x0) * lo, z0 + (z1 - z0) * lo]
  }
  let [x, z] = reach(cur.x, cur.z, tx, tz)
  ;[x, z] = reach(x, z, tx, z)
  ;[x, z] = reach(x, z, x, tz)
  return [x, z]
}

/** b 가 놓일 수 있는 가장 가까운 자리. 없으면 null */
export function nearestFree(b: Box2, ok: Ok, maxR: number): [number, number] | null {
  if (ok(b)) return [b.x, b.z]
  for (let r = 0.05; r <= maxR; r += 0.05) {
    // 멀어질수록 촘촘히(둘레 10cm 간격) 찾아야 좁은 빈자리를 놓치지 않는다
    const n = Math.max(16, Math.ceil((2 * Math.PI * r) / 0.1))
    for (let i = 0; i < n; i++) {
      const a = (i * 2 * Math.PI) / n
      const x = b.x + Math.cos(a) * r
      const z = b.z + Math.sin(a) * r
      if (ok({ ...b, x, z })) return [x, z]
    }
  }
  return null
}

/** 원(사람)을 가구 밖으로 밀어낸다 */
export function pushOut(x: number, z: number, b: Box2, r: number): [number, number] {
  const c = Math.cos(b.rot)
  const s = Math.sin(b.rot)
  const dx = x - b.x
  const dz = z - b.z
  let lx = dx * c - dz * s
  let lz = dx * s + dz * c
  if (Math.abs(lx) >= b.hx + r || Math.abs(lz) >= b.hz + r) return [x, z]
  if (b.poly) {
    const p = b.poly
    let inside = true
    // 가장 덜 들어간 변과, 윤곽에서 가장 가까운 점
    let depth = -Infinity
    let nx = 0
    let nz = 0
    let near = Infinity
    let px = 0
    let pz = 0
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length
      const ex = p[j] - p[i]
      const ez = p[j + 1] - p[i + 1]
      const len = Math.hypot(ex, ez)
      if (len < 1e-9) continue
      const sd = ((lx - p[i]) * ez - (lz - p[i + 1]) * ex) / len
      if (sd >= r) return [x, z]
      if (sd > 0) inside = false
      if (sd > depth) {
        depth = sd
        nx = ez / len
        nz = -ex / len
      }
      const t = Math.min(Math.max(((lx - p[i]) * ex + (lz - p[i + 1]) * ez) / (len * len), 0), 1)
      const qx = p[i] + ex * t
      const qz = p[i + 1] + ez * t
      const d2 = (lx - qx) * (lx - qx) + (lz - qz) * (lz - qz)
      if (d2 < near) {
        near = d2
        px = qx
        pz = qz
      }
    }
    if (inside) {
      lx += nx * (r - depth)
      lz += nz * (r - depth)
    } else {
      if (near >= r * r) return [x, z]
      const d = Math.sqrt(near)
      if (d < 1e-6) return [x, z]
      const k = r / d
      lx = px + (lx - px) * k
      lz = pz + (lz - pz) * k
    }
    return [b.x + lx * c + lz * s, b.z - lx * s + lz * c]
  }
  const cx = Math.min(Math.max(lx, -b.hx), b.hx)
  const cz = Math.min(Math.max(lz, -b.hz), b.hz)
  const ex = lx - cx
  const ez = lz - cz
  const d2 = ex * ex + ez * ez
  if (d2 >= r * r) return [x, z]
  if (d2 > 1e-10) {
    const d = Math.sqrt(d2)
    lx = cx + (ex / d) * r
    lz = cz + (ez / d) * r
  } else if (b.hx - Math.abs(lx) < b.hz - Math.abs(lz)) {
    lx = (lx < 0 ? -1 : 1) * (b.hx + r)
  } else {
    lz = (lz < 0 ? -1 : 1) * (b.hz + r)
  }
  return [b.x + lx * c + lz * s, b.z - lx * s + lz * c]
}

/**
 * 선분 (x0,z0)→(x1,z1) 이 사각형들 중 하나에 처음 들어가는 지점(0~1). 안 걸리면 1.
 * 걷기 시점에서 "벽 너머"를 가려내는 데 쓴다.
 */
export function sightClip(x0: number, z0: number, x1: number, z1: number, rects: Rect[]): number {
  const dx = x1 - x0
  const dz = z1 - z0
  let best = 1
  for (const r of rects) {
    let t0 = 0
    let t1 = best
    let hit = true
    for (let k = 0; k < 2; k++) {
      const o = k ? z0 : x0
      const d = k ? dz : dx
      const lo = r[k] / 1000
      const hi = r[k + 2] / 1000
      if (Math.abs(d) < 1e-9) {
        if (o < lo || o > hi) hit = false
      } else {
        const a = (lo - o) / d
        const b = (hi - o) / d
        t0 = Math.max(t0, Math.min(a, b))
        t1 = Math.min(t1, Math.max(a, b))
        if (t0 > t1) hit = false
      }
      if (!hit) break
    }
    if (hit) best = t0
  }
  return best
}
