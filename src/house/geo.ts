import * as THREE from 'three'

export type V3 = [number, number, number]

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
type Face = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz'
/** 문자열 하나면 전체 면 동일 재질, 객체면 d(기본) + 면별 지정 */
export type Mats = string | ({ d: string } & Partial<Record<Face, string>>)

interface Bucket {
  pos: number[]
  nor: number[]
  uv: number[]
}

const FACES: { f: Face; n: V3; c: V3[]; uv: (p: V3) => [number, number] }[] = [
  { f: 'px', n: [1, 0, 0], c: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]], uv: (p) => [p[2], p[1]] },
  { f: 'nx', n: [-1, 0, 0], c: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], uv: (p) => [p[2], p[1]] },
  { f: 'pz', n: [0, 0, 1], c: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], uv: (p) => [p[0], p[1]] },
  { f: 'nz', n: [0, 0, -1], c: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], uv: (p) => [p[0], p[1]] },
  { f: 'py', n: [0, 1, 0], c: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]], uv: (p) => [p[0], p[2]] },
  { f: 'ny', n: [0, -1, 0], c: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], uv: (p) => [p[0], p[2]] },
]

/**
 * 재질별로 면을 모아 한 번에 지오메트리로 굽는 빌더.
 * 입력은 평면 좌표(mm, x=동 y=남)와 높이(mm), 출력은 three 좌표(m, x=동 y=위 z=남).
 * UV는 미터 단위 월드 좌표라 텍스처 repeat만 맞추면 타일/마루가 실제 크기로 깔린다.
 */
export class Geo {
  private buckets = new Map<string, Bucket>()

  private bucket(m: string): Bucket {
    let b = this.buckets.get(m)
    if (!b) {
      b = { pos: [], nor: [], uv: [] }
      this.buckets.set(m, b)
    }
    return b
  }

  private quad(m: string, p: V3[], n: V3, uv: [number, number][]) {
    const b = this.bucket(m)
    for (const i of [0, 1, 2, 0, 2, 3]) {
      b.pos.push(...p[i])
      b.nor.push(...n)
      b.uv.push(...uv[i])
    }
  }

  /** three 좌표(m) 기준 박스. rot = Y축 회전(rad) */
  private boxM(mats: Mats, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, rot = 0) {
    const cos = Math.cos(rot)
    const sin = Math.sin(rot)
    const tf = (p: V3): V3 => [cx + p[0] * cos + p[2] * sin, cy + p[1], cz - p[0] * sin + p[2] * cos]
    for (const face of FACES) {
      const m = typeof mats === 'string' ? mats : (mats[face.f] ?? mats.d)
      if (m === 'none') continue
      const local = face.c.map((s): V3 => [(s[0] * sx) / 2, (s[1] * sy) / 2, (s[2] * sz) / 2])
      const n: V3 = [face.n[0] * cos + face.n[2] * sin, face.n[1], -face.n[0] * sin + face.n[2] * cos]
      this.quad(
        m,
        local.map(tf),
        n,
        local.map((p) => face.uv([p[0] + cx, p[1] + cy, p[2] + cz])),
      )
    }
  }

  /** 축 정렬 박스: 평면 사각형(x0,y0)-(x1,y1), 높이 z0~z1 (mm) */
  box(mats: Mats, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number) {
    this.boxM(mats, (x0 + x1) / 2000, (z0 + z1) / 2000, (y0 + y1) / 2000, (x1 - x0) / 1000, (z1 - z0) / 1000, (y1 - y0) / 1000)
  }

  /** 회전 박스: 중심(cx,cy), 길이 len이 (dx,dy) 방향, 두께 thick (mm) */
  rbox(mats: Mats, cx: number, cy: number, len: number, thick: number, z0: number, z1: number, dx: number, dy: number) {
    this.boxM(mats, cx / 1000, (z0 + z1) / 2000, cy / 1000, len / 1000, (z1 - z0) / 1000, thick / 1000, Math.atan2(-dy, dx))
  }

  /** 위를 보는 수평면(바닥) */
  floor(m: string, x0: number, y0: number, x1: number, y1: number, z = 0) {
    const [a, b, c, d, h] = [x0 / 1000, y0 / 1000, x1 / 1000, y1 / 1000, z / 1000]
    this.quad(m, [[a, h, d], [c, h, d], [c, h, b], [a, h, b]], [0, 1, 0], [[a, d], [c, d], [c, b], [a, b]])
  }

  /** 아래를 보는 수평면(천장) — 위에서 내려다보면 보이지 않는다 */
  ceil(m: string, x0: number, y0: number, x1: number, y1: number, z: number) {
    const [a, b, c, d, h] = [x0 / 1000, y0 / 1000, x1 / 1000, y1 / 1000, z / 1000]
    this.quad(m, [[a, h, b], [c, h, b], [c, h, d], [a, h, d]], [0, -1, 0], [[a, b], [c, b], [c, d], [a, d]])
  }

  /** 아래를 보는 원판(매입등) */
  disc(m: string, x: number, y: number, radius: number, z: number, seg = 16) {
    const b = this.bucket(m)
    const [cx, cz, h, r] = [x / 1000, y / 1000, z / 1000, radius / 1000]
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2
      const a1 = ((i + 1) / seg) * Math.PI * 2
      b.pos.push(cx, h, cz, cx + Math.cos(a0) * r, h, cz + Math.sin(a0) * r, cx + Math.cos(a1) * r, h, cz + Math.sin(a1) * r)
      b.nor.push(0, -1, 0, 0, -1, 0, 0, -1, 0)
      b.uv.push(0, 0, 0, 0, 0, 0)
    }
  }

  /**
   * 원기둥: 평면 좌표(mm) [x, y, 높이] 두 점 a→b 를 잇는 반지름 r 원통.
   * caps: 양 끝 마개 여부. 손잡이 봉·경첩·매입등 몸통처럼 작은 원형 부품용.
   */
  tube(m: string, a: V3, b: V3, r: number, seg = 12, caps = true) {
    const A: V3 = [a[0] / 1000, a[2] / 1000, a[1] / 1000]
    const B: V3 = [b[0] / 1000, b[2] / 1000, b[1] / 1000]
    const R = r / 1000
    const d: V3 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]]
    const len = Math.hypot(d[0], d[1], d[2])
    if (len < 1e-6) return
    const dn: V3 = [d[0] / len, d[1] / len, d[2] / len]
    // 축에 수직인 직교 기저 (e1, e2, d 가 오른손 좌표계)
    const ref: V3 = Math.abs(dn[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]
    let e1 = cross(ref, dn)
    const l1 = Math.hypot(e1[0], e1[1], e1[2])
    e1 = [e1[0] / l1, e1[1] / l1, e1[2] / l1]
    const e2 = cross(dn, e1)
    const ring = (i: number): V3 => {
      const t = (i / seg) * Math.PI * 2
      const c = Math.cos(t)
      const s = Math.sin(t)
      return [e1[0] * c + e2[0] * s, e1[1] * c + e2[1] * s, e1[2] * c + e2[2] * s]
    }
    const off = (P: V3, n: V3, k = R): V3 => [P[0] + n[0] * k, P[1] + n[1] * k, P[2] + n[2] * k]
    const b0 = this.bucket(m)
    const tri = (p: V3[], n: V3[]) => {
      for (let i = 0; i < 3; i++) {
        b0.pos.push(...p[i])
        b0.nor.push(...n[i])
        b0.uv.push(p[i][0] + p[i][2], p[i][1])
      }
    }
    for (let i = 0; i < seg; i++) {
      const n0 = ring(i)
      const n1 = ring(i + 1)
      const q = [off(A, n0), off(A, n1), off(B, n1), off(B, n0)]
      tri([q[0], q[1], q[2]], [n0, n1, n1])
      tri([q[0], q[2], q[3]], [n0, n1, n0])
      if (caps) {
        const back: V3 = [-dn[0], -dn[1], -dn[2]]
        tri([B, off(B, n0), off(B, n1)], [dn, dn, dn])
        tri([A, off(A, n1), off(A, n0)], [back, back, back])
      }
    }
  }

  build(): Record<string, THREE.BufferGeometry> {
    const out: Record<string, THREE.BufferGeometry> = {}
    for (const [m, b] of this.buckets) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3))
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3))
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2))
      g.computeBoundingSphere()
      out[m] = g
    }
    return out
  }
}
