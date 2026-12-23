import type * as THREE from 'three'
import { Geo, type Mats, type V3 } from './geo'
import {
  CURTAIN_DEPTH,
  ENTRY_Z,
  H,
  STEP,
  airconPanels,
  balconyLights,
  ceilAt,
  curtainBoxes,
  detectors,
  downlights,
  exhaustFans,
  floors,
  plates,
  roomAt,
  wallLights,
  walls,
  type Opening,
  type Wall,
} from './plan'
import { buildBuiltins } from './builtins'

/** 충돌 사각형 [x0, y0, x1, y1] (mm) */
export type Rect = [number, number, number, number]

/** 붙박이 부품 하나가 차지하는 상자 [x0, y0, x1, y1, z0, z1] (mm, z = 높이) */
export type Solid = [number, number, number, number, number, number]

export interface HouseModel {
  geos: Record<string, THREE.BufferGeometry>
  /** 걸어다닐 때 막히는 영역 */
  blockers: Rect[]
  /** 미니맵용 벽 영역 */
  wallRects: Rect[]
  /** blockers 가운데 벽·문·창(바닥부터 천장까지 막힌 것). 나머지는 붙박이 */
  structure: Rect[]
  /** 붙박이 부품 상자들 — 물건을 올려놓을 면과, 높이까지 따지는 충돌에 쓴다 */
  solids: Solid[]
}

const BASE_H = 40 // 평40 걸레받이
const BASE_T = 9
const MINUS = 12 // 마이너스몰딩 홈 높이(추정)
const JT = 9 // 9mm 문선(문틀 보이는 폭)
const CASING = 50 // 평문선 폭(추정)
const BEDROOMS = new Set(['mid', 'master', 'dress', 'room3'])
const CORE = 40 // 그림자 전용 심을 벽면에서 들여 넣는 깊이
const ROOF = 250 // 그림자 전용 지붕 윗면(천장 위)

type Side = 1 | -1

/** 벽을 따라 s, 벽 수직으로 n 만큼 떨어진 평면 좌표 */
function at(w: Wall, s: number, n: number): [number, number] {
  return w.axis === 'x' ? [s, w.c + n] : [w.c + n, s]
}

/** 벽 방향 s0~s1, 수직 n0~n1 범위 박스 */
function alongBox(g: Geo, m: Mats, w: Wall, s0: number, s1: number, n0: number, n1: number, z0: number, z1: number) {
  const [a0, b0] = [Math.min(n0, n1), Math.max(n0, n1)]
  if (w.axis === 'x') g.box(m, s0, w.c + a0, s1, w.c + b0, z0, z1)
  else g.box(m, w.c + a0, s0, w.c + b0, s1, z0, z1)
}

/** 벽 기준 면 이름 → 박스 면 이름 (pn = +n 쪽 면, ns = -s 쪽 면 …) */
function wm(w: Wall, d: string, f: { pn?: string; nn?: string; ps?: string; ns?: string; up?: string; dn?: string }): Mats {
  const m: Record<string, string> = { d }
  const set = (k: string, v?: string) => {
    if (v) m[k] = v
  }
  if (w.axis === 'x') {
    set('pz', f.pn)
    set('nz', f.nn)
    set('px', f.ps)
    set('nx', f.ns)
  } else {
    set('px', f.pn)
    set('nx', f.nn)
    set('pz', f.ps)
    set('nz', f.ns)
  }
  set('py', f.up)
  set('ny', f.dn)
  return m as Mats
}

/** 벽 한쪽 면 앞 공간의 방 id */
function faceRoom(w: Wall, s: number, side: Side) {
  const [x, y] = at(w, s, side * (w.t / 2 + 100))
  return roomAt(x, y)?.id
}

function inPocket(x: number, y: number) {
  return curtainBoxes.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)
}

interface Trim {
  /** 면(+n / -n)별 걸레받이 시작·끝 잘라낼 길이 */
  a0: number
  a1: number
  b0: number
  b1: number
}

function wallPiece(g: Geo, w: Wall, s0: number, s1: number, z0: number, z1: number, end0: string, end1: string, trim: Trim) {
  if (s1 - s0 < 1 || z1 - z0 < 1) return
  const h = w.t / 2
  // 현관 바닥보다 낮은 부분: 타일 마감(디딤 높이 차이의 측면)
  if (z0 < 0) {
    const lo = Math.min(z1, 0)
    const sk = (m: string) => (m === 'ext' ? 'ext' : 'tileEntry')
    const top = z1 <= 0 ? 'marble' : 'none'
    alongBox(g, wm(w, 'tileEntry', { nn: sk(w.a), pn: sk(w.b), ns: sk(end0), ps: sk(end1), up: top, dn: 'none' }), w, s0, s1, -h, h, z0, lo)
    if (z1 <= 0) return
    z0 = 0
  }
  // 윗면은 조감도에서 평면도처럼 읽히도록 어두운 색
  const top = z1 >= H ? 'cap' : 'frame'
  const bottom = z0 > 0 ? 'frame' : 'none'
  alongBox(g, wm(w, 'paper', { nn: w.a, pn: w.b, ns: end0, ps: end1, up: top, dn: bottom }), w, s0, s1, -h, h, z0, z1)

  for (const side of [-1, 1] as Side[]) {
    const mat = side < 0 ? w.a : w.b
    if (mat !== 'paper') continue
    const room = faceRoom(w, (s0 + s1) / 2, side)
    // 걸레받이 평40 (PS101) — 현관은 타일 걸레받이라 제외
    if (z0 === 0 && z1 >= BASE_H && room !== 'entry') {
      const t0 = side < 0 ? trim.a0 : trim.b0
      const t1 = side < 0 ? trim.a1 : trim.b1
      if (s1 - t1 - (s0 + t0) > 1) alongBox(g, 'base', w, s0 + t0, s1 - t1, side * h, side * (h + BASE_T), 0, BASE_H)
    }
    // 마이너스몰딩: 방 3개(+드레스룸) 천장 둘레의 그늘진 홈. 거실·주방은 무몰딩
    if (z1 >= H && room && BEDROOMS.has(room)) {
      const [px, py] = at(w, (s0 + s1) / 2, side * (h + 100))
      if (!inPocket(px, py)) alongBox(g, 'minus', w, s0, s1, side * h, side * (h + 1), H - MINUS, H)
    }
  }
}

/** 벽 평면 영역(끝 연장 포함) */
function footprint(w: Wall): Rect {
  const h = w.t / 2
  return w.axis === 'x' ? [w.from - w.e0, w.c - h, w.to + w.e1, w.c + h] : [w.c - h, w.from - w.e0, w.c + h, w.to + w.e1]
}

/** 벽 끝 마구리 중 다른 벽에 묻히지 않고 드러나는 구간(벽 수직 좌표 n) */
function capGaps(w: Wall, s: number, dir: Side): [number, number][] {
  const h = w.t / 2
  const p = s + dir
  let free: [number, number][] = [[-h, h]]
  for (const v of walls) {
    if (v === w) continue
    const [x0, y0, x1, y1] = footprint(v)
    const [a0, a1, n0, n1] = w.axis === 'x' ? [x0, x1, y0 - w.c, y1 - w.c] : [y0, y1, x0 - w.c, x1 - w.c]
    if (p <= a0 || p >= a1) continue
    free = free.flatMap(([f0, f1]) => {
      const out: [number, number][] = []
      if (n0 > f0) out.push([f0, Math.min(f1, n0)])
      if (n1 < f1) out.push([Math.max(f0, n1), f1])
      return out.filter(([a, b]) => b - a > 1)
    })
  }
  return free
}

/** 드러난 마구리에도 걸레받이·마이너스몰딩을 돌린다(날개벽 끝, 모서리를 채우려고 연장한 벽 끝) */
function capTrim(g: Geo, w: Wall, s: number, dir: Side) {
  const h = w.t / 2
  for (const [n0, n1] of capGaps(w, s, dir)) {
    const [px, py] = at(w, s + dir * 100, (n0 + n1) / 2)
    const room = roomAt(px, py)?.id
    if (!room) continue
    if (room !== 'entry') {
      // 옆면 걸레받이와 만나는 모서리는 두께만큼 더 돌아간다
      const turn = (side: Side) => ((side < 0 ? w.a : w.b) === 'paper' && faceRoom(w, s - dir * 50, side) !== 'entry' ? BASE_T : 0)
      const a = n0 <= -h + 0.5 ? n0 - turn(-1) : n0
      const b = n1 >= h - 0.5 ? n1 + turn(1) : n1
      alongBox(g, 'base', w, Math.min(s, s + dir * BASE_T), Math.max(s, s + dir * BASE_T), a, b, 0, BASE_H)
    }
    if (BEDROOMS.has(room) && !inPocket(px, py)) alongBox(g, 'minus', w, Math.min(s, s + dir), Math.max(s, s + dir), n0, n1, H - MINUS, H)
  }
}

// ───────────────────────── 창호 (KCC PVC 미서기)

function windowUnit(g: Geo, w: Wall, o: Opening) {
  const h = w.t / 2
  if (o.fabric) {
    // 현관 가벽 패브릭유리 슬릿: 9mm 필름(PW968) 테두리
    const n = h + 5
    alongBox(g, 'doorWood', w, o.from, o.from + JT, -n, n, o.sill, o.head)
    alongBox(g, 'doorWood', w, o.to - JT, o.to, -n, n, o.sill, o.head)
    alongBox(g, 'doorWoodH', w, o.from + JT, o.to - JT, -n, n, o.head - JT, o.head)
    alongBox(g, 'doorWoodH', w, o.from + JT, o.to - JT, -n, n, o.sill, o.sill + JT)
    alongBox(g, 'glassFabric', w, o.from + JT, o.to - JT, -4, 4, o.sill + JT, o.head - JT)
    return
  }
  // 실내 쪽: 외벽·발코니(탄성코트) 반대편
  const outSide: Side = w.a === 'ext' ? -1 : w.b === 'ext' || w.b === 'paint' ? 1 : -1
  const inSide = -outSide as Side
  const D = Math.min(w.t - 20, o.double ? 242 : 140)
  const nOut = outSide * (h - 10)
  const nIn = nOut - outSide * D
  const FW = 50
  const s0 = o.from
  const s1 = o.to
  const z0 = o.sill
  const z1 = o.head
  // 틀
  alongBox(g, 'pvc', w, s0, s1, nOut, nIn, z0, z0 + FW)
  alongBox(g, 'pvc', w, s0, s1, nOut, nIn, z1 - FW, z1)
  alongBox(g, 'pvc', w, s0, s0 + FW, nOut, nIn, z0 + FW, z1 - FW)
  alongBox(g, 'pvc', w, s1 - FW, s1, nOut, nIn, z0 + FW, z1 - FW)

  const panes = o.panes ?? 2
  const layers = o.double ? 2 : 1
  const perLayer = panes === 1 ? 1 : 2
  const tracks = layers * perLayer
  const slot = D / tracks
  const SD = Math.min(42, slot - 8) // 창짝 두께
  const trackN = (k: number) => nOut - outSide * slot * (k + 0.5)
  // 레일(스테인리스 캡)
  if (panes > 1) {
    for (let k = 0; k < tracks; k++) {
      const n = trackN(k)
      alongBox(g, 'rail', w, s0 + FW, s1 - FW, n - 4, n + 4, z0 + FW, z0 + FW + 12)
    }
  }
  const inner = s1 - s0 - FW * 2
  const OV = panes > 1 ? 60 : 0
  const sw = (inner + (panes - 1) * OV) / panes
  const order = panes === 4 ? [0, 1, 1, 0] : panes === 3 ? [0, 1, 0] : [0, 1]
  const zs0 = z0 + FW + 2
  const zs1 = z1 - FW + 15
  const SF = 65 // 창짝 울거미 폭
  for (let layer = 0; layer < layers; layer++) {
    for (let i = 0; i < panes; i++) {
      const k = layer * perLayer + (panes === 1 ? 0 : order[i])
      const n = trackN(k)
      const a = s0 + FW + i * (sw - OV)
      const b = a + sw
      const n0 = n - SD / 2
      const n1 = n + SD / 2
      alongBox(g, 'pvc', w, a, a + SF, n0, n1, zs0, zs1)
      alongBox(g, 'pvc', w, b - SF, b, n0, n1, zs0, zs1)
      alongBox(g, 'pvc', w, a + SF, b - SF, n0, n1, zs0, zs0 + 75)
      alongBox(g, 'pvc', w, a + SF, b - SF, n0, n1, zs1 - 65, zs1)
      // 개스킷(짙은 선) + 복층유리
      alongBox(g, 'dark', w, a + SF, b - SF, n - 5, n + 5, zs0 + 75, zs0 + 78)
      alongBox(g, 'glass', w, a + SF, b - SF, n - 3, n + 3, zs0 + 78, zs1 - 65)
      // 자동핸들: 실내 쪽 겹의 여닫이 창짝, 창 중앙 쪽 울거미
      if (panes > 1 && layer === layers - 1) {
        const mid = (s0 + s1) / 2
        const sc = (a + b) / 2 < mid ? b - SF / 2 : a + SF / 2
        const zc = Math.min(Math.max(1050, zs0 + 200), zs1 - 200)
        const face = inSide > 0 ? Math.max(n0, n1) : Math.min(n0, n1)
        alongBox(g, 'rail', w, sc - 12, sc + 12, face, face + inSide * 8, zc - 95, zc + 95)
        alongBox(g, 'rail', w, sc - 10, sc + 10, face + inSide * 8, face + inSide * 30, zc + 60, zc + 75)
        alongBox(g, 'rail', w, sc - 10, sc + 10, face + inSide * 8, face + inSide * 30, zc - 75, zc - 60)
        alongBox(g, 'rail', w, sc - 11, sc + 11, face + inSide * 30, face + inSide * 40, zc - 85, zc + 85)
      }
    }
  }
  // 창대(실내 쪽, 필름 마감) — 허리 높이 창만
  if (z0 >= 300) {
    alongBox(g, 'base', w, s0 - 20, s1 + 20, nIn, inSide * (h + 20), z0 - 20, z0 + 2)
  }
}

// ───────────────────────── 문

interface Leaf {
  lw: number
  /** 문짝 좌표(a = 경첩에서 문 끝 방향, b = 실내면에서 두께 방향) → 평면 좌표 + 높이 */
  pt: (a: number, b: number, z: number) => V3
  box: (m: string, a0: number, a1: number, b0: number, b1: number, z0: number, z1: number) => void
}

/**
 * 여닫이 문짝 좌표계. jamb = 문틀 폭, gap = 문짝 틈, face = 닫혔을 때 문짝 실내면의 n 위치
 * 열린 문은 86° 열어 둔다.
 */
function swingLeaf(g: Geo, w: Wall, o: Opening, jamb: number, gap: number, face: number): Leaf {
  const side: Side = o.swing === 'b' ? 1 : -1
  const dir = o.hinge === 'to' ? -1 : 1
  const hingeS = o.hinge === 'to' ? o.to : o.from
  const lw = o.to - o.from - 2 * jamb - 2 * gap
  const th = o.closed ? 0 : (86 * Math.PI) / 180
  const sv: [number, number] = w.axis === 'x' ? [1, 0] : [0, 1]
  const nv: [number, number] = w.axis === 'x' ? [0, 1] : [1, 0]
  // a축: dir*ŝ 를 실내 쪽으로 th 만큼 회전 / b축: -side*n̂ 를 같은 회전
  const ax = dir * sv[0] * Math.cos(th) + side * nv[0] * Math.sin(th)
  const ay = dir * sv[1] * Math.cos(th) + side * nv[1] * Math.sin(th)
  const bx = dir * sv[0] * Math.sin(th) - side * nv[0] * Math.cos(th)
  const by = dir * sv[1] * Math.sin(th) - side * nv[1] * Math.cos(th)
  const [px, py] = at(w, hingeS + dir * (jamb + gap), face)
  const pt = (a: number, b: number, z: number): V3 => [px + ax * a + bx * b, py + ay * a + by * b, z]
  const box = (m: string, a0: number, a1: number, b0: number, b1: number, z0: number, z1: number) => {
    const [cx, cy] = pt((a0 + a1) / 2, (b0 + b1) / 2, 0)
    g.rbox(m, cx, cy, a1 - a0, b1 - b0, z0, z1, ax, ay)
  }
  return { lw, pt, box }
}

/** 도무스 511 레버(사각 로제트 + ㄱ자 사각 레버), 문짝 양면. ac = 레버 축 위치, t = 문짝 두께 */
function lever(L: Leaf, ac: number, t: number, z = 1000) {
  for (const [f, k] of [
    [0, -1],
    [t, 1],
  ]) {
    const b = (v: number) => f + k * v
    const bb = (v0: number, v1: number): [number, number] => [Math.min(b(v0), b(v1)), Math.max(b(v0), b(v1))]
    L.box('handle', ac - 26, ac + 26, ...bb(0, 9), z - 26, z + 26)
    L.box('handle', ac - 8, ac + 8, ...bb(9, 50), z - 8, z + 8)
    L.box('handle', ac - 125, ac + 8, ...bb(50, 64), z - 9, z + 9)
  }
}

function closedBlocker(w: Wall, o: Opening, blockers: Rect[]) {
  const h = w.t / 2
  const [x0, y0] = at(w, o.from, -h)
  const [x1, y1] = at(w, o.to, h)
  blockers.push([Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)])
}

function doorUnit(g: Geo, w: Wall, o: Opening, blockers: Rect[]) {
  const h = w.t / 2
  const side: Side = o.swing === 'b' ? 1 : -1
  const base = o.base ?? 0
  const head = o.head
  // 닫힌 문은 문짝과 문틀 사이 틈으로 햇빛이 새지 않게 개구부를 그림자 전용 심으로 메운다
  if (o.closed) alongBox(g, 'shadowCore', w, o.from, o.to, -(h - Math.min(CORE, h - 10)), h - Math.min(CORE, h - 10), base, head)

  if (o.style === 'slide') {
    // 안방 파티션 슬라이딩도어 950x2100 (발렌무디화이트), 9mm 문선도 문짝과 같은 필름, 침실 쪽 상부레일박스 2000
    const n = h + 5
    alongBox(g, 'filmStone', w, o.from, o.from + JT, -n, n, 0, head - JT)
    alongBox(g, 'filmStone', w, o.to - JT, o.to, -n, n, 0, head - JT)
    alongBox(g, 'filmStone', w, o.from, o.to, -n, n, head - JT, head)
    const rs = side * h
    alongBox(g, wm(w, 'filmStone', { up: 'none', ns: 'none' }), w, o.from, o.from + 2000, rs, rs + side * 110, head, H)
    // 열린 상태: 문짝이 개구부 동쪽 벽 앞에 겹쳐 있다
    const a = o.to + 10
    const b = a + 1010
    const f0 = rs + side * 15
    const f1 = f0 + side * 36
    alongBox(g, 'filmStone', w, a, b, f0, f1, 10, head + 40)
    // 오목이 손잡이(매입 홈)
    alongBox(g, 'dark', w, a + 35, a + 60, f1, f1 + side * 1, 900, 1150)
    const [x0, y0] = at(w, a, f0)
    const [x1, y1] = at(w, b, f1)
    blockers.push([Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)])
    return
  }

  if (o.style === 'wood') {
    // 영림 ABS 민자도어 + 9mm 문선: 9mm 띠만 벽면에서 5mm 돌출. 평문선을 두르는 면(o.flat)만 벽면에 맞추고 넓은 문선을 덧댄다
    const fs: Side | 0 = o.flat ? (o.flat === 'b' ? 1 : -1) : 0
    const nA = fs === -1 ? -h : -(h + 5)
    const nB = fs === 1 ? h : h + 5
    alongBox(g, wm(w, 'doorWood', { dn: 'none' }), w, o.from, o.from + JT, nA, nB, base, head - JT)
    alongBox(g, wm(w, 'doorWood', { dn: 'none' }), w, o.to - JT, o.to, nA, nB, base, head - JT)
    alongBox(g, 'doorWoodH', w, o.from, o.to, nA, nB, head - JT, head)
    if (fs) {
      const room = fs * h
      alongBox(g, 'doorWood', w, o.from - (CASING - JT), o.from + JT, room, room + fs * 9, 0, head)
      alongBox(g, 'doorWood', w, o.to - JT, o.to + (CASING - JT), room, room + fs * 9, 0, head)
      alongBox(g, 'doorWoodH', w, o.from - (CASING - JT), o.to + (CASING - JT), room, room + fs * 9, head, head + CASING - JT)
    }
    // 문틀 스토퍼(닫힌 문짝 뒤)
    const LT = 36
    const face = side * (h - 2)
    const st0 = face - side * LT
    const st1 = st0 - side * 12
    alongBox(g, 'doorWood', w, o.from + JT, o.from + JT + 12, st0, st1, base, head - JT - 12)
    alongBox(g, 'doorWood', w, o.to - JT - 12, o.to - JT, st0, st1, base, head - JT - 12)
    alongBox(g, 'doorWoodH', w, o.from + JT, o.to - JT, st0, st1, head - JT - 12, head - JT)
    // 욕실 인조대리석 문지방
    const sill = o.threshold ? 20 : 0
    if (o.threshold) alongBox(g, wm(w, 'marble', { dn: 'none' }), w, o.from + JT, o.to - JT, -h - 10, h + 10, 0, sill)
    const L = swingLeaf(g, w, o, JT, 3, face)
    const top = head - JT - 3
    L.box('door', 0, L.lw, 0, LT, sill + 8, top)
    lever(L, L.lw - 60, LT)
    // 경첩 3개(니켈) — 방 쪽 모서리
    for (const z of [250, 1050, top - 200]) {
      const p0 = L.pt(-2, -4, z - 50)
      g.tube('handle', p0, [p0[0], p0[1], z + 50], 7, 8)
    }
    if (o.closed) closedBlocker(w, o, blockers)
    return
  }

  if (o.style === 'jungmun') {
    // 현관 중문 스윙도어: 슬림 프레임(PW968 래핑) + 천장까지 패브릭유리, 플로어힌지
    const n = h + 10
    const FJ = 40
    const FH = 60
    alongBox(g, wm(w, 'doorWood', { dn: 'none' }), w, o.from, o.from + FJ, -n, n, 0, head - FH)
    alongBox(g, wm(w, 'doorWood', { dn: 'none' }), w, o.to - FJ, o.to, -n, n, 0, head - FH)
    alongBox(g, wm(w, 'doorWoodH', { up: 'none' }), w, o.from, o.to, -n, n, head - FH, head)
    const T = 40
    const L = swingLeaf(g, w, o, FJ, 4, side * (T / 2))
    const top = head - FH - 4
    const ST = 35
    L.box('doorWood', 0, ST, 0, T, 10, top)
    L.box('doorWood', L.lw - ST, L.lw, 0, T, 10, top)
    L.box('doorWoodH', ST, L.lw - ST, 0, T, top - 50, top)
    L.box('doorWoodH', ST, L.lw - ST, 0, T, 10, 70)
    L.box('glassFabric', ST, L.lw - ST, T / 2 - 5, T / 2 + 5, 70, top - 50)
    // 플로어힌지 캡
    L.box('handle', 2, 60, 5, T - 5, 2, 10)
    // 강화유리 관통 바 손잡이(입면상 길이 약 340, 중심 1020) 양면
    const ac = L.lw - 90
    for (const k of [-1, 1]) {
      const bOff = k < 0 ? 0 : T
      const bar = bOff + k * 55
      g.tube('handle', L.pt(ac, bar, 850), L.pt(ac, bar, 1190), 12.5, 12)
      for (const z of [900, 1140]) g.tube('handle', L.pt(ac, bOff, z), L.pt(ac, bar, z), 8, 8, false)
    }
    if (o.closed) closedBlocker(w, o, blockers)
    return
  }

  if (o.style === 'front') {
    // 현관문(기존 방화문 + PX449 발렌블랑 필름 리폼) — 밖여닫이, 닫힌 상태
    const FJ = 60
    const nIn = -side * (h + 10) // 실내 쪽(북)
    const nOut = side * h
    const film = 'filmBlanc'
    alongBox(g, film, w, o.from, o.from + FJ, nIn, nOut, base, head - FJ)
    alongBox(g, film, w, o.to - FJ, o.to, nIn, nOut, base, head - FJ)
    alongBox(g, film, w, o.from, o.to, nIn, nOut, head - FJ, head)
    alongBox(g, 'rail', w, o.from + FJ, o.to - FJ, -h, h, base, base + 15)
    // 문짝(두께 50, 바깥쪽에 붙어 있음)
    const f = side * (h - 70) // 실내면
    alongBox(g, film, w, o.from + FJ + 3, o.to - FJ - 3, f, f + side * 50, base + 18, head - FJ - 3)
    const p = (v: number) => f - side * v // 실내 쪽으로 v 만큼
    const nb = (v0: number, v1: number): [number, number] => [p(v0), p(v1)]
    // 문틀 턱(문짝 둘레 3mm 틈으로 바깥이 비쳐 보이지 않게 실내 쪽에서 덮는다)
    alongBox(g, film, w, o.from + FJ, o.from + FJ + 12, ...nb(0, 12), base + 15, head - FJ)
    alongBox(g, film, w, o.to - FJ - 12, o.to - FJ, ...nb(0, 12), base + 15, head - FJ)
    alongBox(g, film, w, o.from + FJ + 12, o.to - FJ - 12, ...nb(0, 12), head - FJ - 12, head - FJ)
    const latch = o.hinge === 'to' ? o.from + FJ : o.to - FJ
    const ldir = o.hinge === 'to' ? 1 : -1 // 래치에서 경첩 쪽
    const sc = latch + ldir * 110
    const span = (a: number, b: number): [number, number] => [Math.min(sc + ldir * a, sc + ldir * b), Math.max(sc + ldir * a, sc + ldir * b)]
    // 디지털 도어락 본체 + 레버
    alongBox(g, 'lockBody', w, ...span(-35, 35), ...nb(0, 35), 860, 1180)
    alongBox(g, 'handle', w, ...span(-8, 8), ...nb(35, 50), 962, 980)
    alongBox(g, 'handle', w, ...span(-8, 130), ...nb(50, 64), 962, 980)
    // 보조 바(입면 상부 가로 막대)
    alongBox(g, 'handle', w, ...span(-10, 110), ...nb(0, 25), 1300, 1316)
    // 도어클로저(경첩 쪽 상부) + 암
    const hinge = o.hinge === 'to' ? o.to - FJ : o.from + FJ
    const hd = -ldir
    const hs = (a: number, b: number): [number, number] => [Math.min(hinge + hd * a, hinge + hd * b), Math.max(hinge + hd * a, hinge + hd * b)]
    alongBox(g, 'rail', w, ...hs(130, 420), ...nb(0, 50), head - FJ - 90, head - FJ - 30)
    alongBox(g, 'rail', w, ...hs(380, 620), ...nb(50, 62), head - FJ - 45, head - FJ - 30)
    // 말발굽(경첩 쪽 하단)
    const [mx, my] = at(w, hinge + hd * 150, p(20))
    g.tube('rail', [mx, my, base + 30], [mx, my, base + 130], 14, 10)
    closedBlocker(w, o, blockers)
    return
  }

  // 방화문(확장부 실키화이트 / 보일러실 도장) · 세탁실 터닝도어
  const turn = o.style === 'turn'
  const frameMat = turn ? 'pvc' : o.style === 'fire' ? 'doorSteel' : 'doorPaint'
  const FJ = turn ? 60 : 50
  const nF = turn ? 45 : h + 5
  alongBox(g, wm(w, frameMat, { dn: 'none' }), w, o.from, o.from + FJ, -nF, nF, base, head - FJ)
  alongBox(g, wm(w, frameMat, { dn: 'none' }), w, o.to - FJ, o.to, -nF, nF, base, head - FJ)
  alongBox(g, frameMat, w, o.from, o.to, -nF, nF, head - FJ, head)
  const T = turn ? 70 : 50
  const L = swingLeaf(g, w, o, FJ, 3, side * (turn ? 45 : h - 5))
  const top = head - FJ - 3
  if (turn) {
    // LX 터닝도어: 화이트 PVC 창짝 + 미스트유리
    const SF = 85
    L.box('pvc', 0, SF, 0, T, 15, top)
    L.box('pvc', L.lw - SF, L.lw, 0, T, 15, top)
    L.box('pvc', SF, L.lw - SF, 0, T, top - SF, top)
    L.box('pvc', SF, L.lw - SF, 0, T, 15, 15 + 110)
    L.box('glassFrost', SF, L.lw - SF, T / 2 - 4, T / 2 + 4, 125, top - SF)
    // 터닝 핸들(양면): 받침 + 아래로 향한 손잡이
    const ac = L.lw - SF / 2
    for (const [f, k] of [
      [0, -1],
      [T, 1],
    ]) {
      const bb = (v0: number, v1: number): [number, number] => [Math.min(f + k * v0, f + k * v1), Math.max(f + k * v0, f + k * v1)]
      L.box('rail', ac - 18, ac + 18, ...bb(0, 8), 990, 1080)
      L.box('rail', ac - 10, ac + 10, ...bb(8, 30), 1030, 1048)
      L.box('rail', ac - 12, ac + 12, ...bb(30, 42), 870, 1048)
    }
  } else {
    L.box(frameMat, 0, L.lw, 0, T, base + 10, top)
    lever(L, L.lw - 70, T)
  }
  if (o.closed) closedBlocker(w, o, blockers)
}

// ───────────────────────── 천장

/** 사각형에서 구멍들을 빼고 남은 사각형들 */
function subtract(r: Rect, holes: Rect[]): Rect[] {
  let out: Rect[] = [r]
  for (const [hx0, hy0, hx1, hy1] of holes) {
    const next: Rect[] = []
    for (const [x0, y0, x1, y1] of out) {
      if (hx1 <= x0 || hx0 >= x1 || hy1 <= y0 || hy0 >= y1) {
        next.push([x0, y0, x1, y1])
        continue
      }
      const cy0 = Math.max(y0, hy0)
      const cy1 = Math.min(y1, hy1)
      if (hy0 > y0) next.push([x0, y0, x1, hy0])
      if (hy1 < y1) next.push([x0, hy1, x1, y1])
      if (hx0 > x0) next.push([x0, cy0, hx0, cy1])
      if (hx1 < x1) next.push([hx1, cy0, x1, cy1])
    }
    out = next
  }
  return out
}

function ceilingDetails(g: Geo) {
  // 커튼박스 포켓
  for (const [x0, y0, x1, y1, lit] of curtainBoxes) {
    const top = H + CURTAIN_DEPTH
    g.ceil('ceiling', x0, y0, x1, y1, top)
    g.box({ d: 'none', px: 'ceiling' }, x0 - 10, y0, x0, y1, H, top)
    g.box({ d: 'none', nx: 'paper' }, x1, y0, x1 + 10, y1, H, top)
    g.box({ d: 'none', pz: 'paper' }, x0, y0 - 10, x1, y0, H, top)
    g.box({ d: 'none', nz: 'paper' }, x0, y1, x1, y1 + 10, H, top)
    if (lit) {
      // T5 1200 / 1200 / 900 (전주백색) — 커튼박스 실내 쪽 모서리 안쪽
      let y = (y0 + y1) / 2 - (1200 + 1200 + 900 + 40) / 2
      for (const len of [1200, 1200, 900]) {
        g.box({ d: 'lampWarm', py: 'none' }, x0 + 8, y, x0 + 28, y + len, top - 22, top - 4)
        y += len + 20
      }
    }
  }

  // 매입등(2인치): 화이트 링 + 발광면
  for (const [x, y] of downlights) {
    const z = ceilAt(x, y)
    g.disc('acWhite', x, y, 37, z - 1.5)
    g.disc('lamp', x, y, 27, z - 2.5)
  }
  // 감지기
  for (const [x, y] of detectors) {
    g.tube('acWhite', [x, y, H - 32], [x, y, H], 50, 20)
    g.disc('seam', x, y, 16, H - 33)
  }
  // 발코니 원형 직부등
  for (const [x, y] of balconyLights) {
    g.tube('acWhite', [x, y, H - 25], [x, y, H], 160, 24)
    g.tube('lamp', [x, y, H - 75], [x, y, H - 25], 140, 24)
  }
  // 벽등(반구형 직부등): 받침 + 발광 갓
  for (const [dir, fixed, along, z] of wallLights) {
    const sg = dir === 's' || dir === 'e' ? 1 : -1
    const pt = (v: number): V3 => (dir === 'n' || dir === 's' ? [along, fixed + sg * v, z] : [fixed + sg * v, along, z])
    g.tube('acWhite', pt(0), pt(18), 85, 24)
    g.tube('lamp', pt(18), pt(75), 70, 24)
  }
  // 욕실 환풍기 그릴
  for (const [x, y, s] of exhaustFans) {
    const r = s / 2
    g.box({ d: 'acWhite', py: 'none' }, x - r, y - r, x + r, y + r, H - 12, H)
    for (let i = -2; i <= 2; i++) g.ceil('dark', x - r + 30, y + i * (s / 6) - 4, x + r - 30, y + i * (s / 6) + 4, H - 13)
  }
  // 시스템에어컨(삼성 무풍 1Way): 판넬 + 토출 블레이드(마이크로홀) + 흡입 그릴
  for (const [x0, y0, x1, y1, L, W] of airconPanels) {
    const cx = (x0 + x1) / 2
    const cy = (y0 + y1) / 2
    const px0 = cx - W / 2
    const px1 = cx + W / 2
    const py0 = cy - L / 2
    const py1 = cy + L / 2
    const z = H - 25
    g.box({ d: 'acWhite', py: 'none' }, px0, py0, px1, py1, z, H)
    // 토출구: 실내 쪽(서쪽) 긴 변, 폭 100
    const bx0 = px0 + 30
    const bx1 = bx0 + 100
    g.ceil('acPerf', bx0, py0 + 75, bx1, py1 - 75, z - 1)
    g.ceil('dark', bx0 - 3, py0 + 75, bx0, py1 - 75, z - 1)
    g.ceil('dark', bx1, py0 + 75, bx1 + 3, py1 - 75, z - 1)
    // 흡입 그릴 + 그늘 틈
    const gx0 = bx1 + 45
    const gx1 = px1 - 35
    const gy0 = py0 + 45
    const gy1 = py1 - 45
    g.ceil('acSlit', gx0, gy0, gx1, gy1, z - 1)
    g.ceil('dark', gx0 - 3, gy0 - 3, gx1 + 3, gy0, z - 1)
    g.ceil('dark', gx0 - 3, gy1, gx1 + 3, gy1 + 3, z - 1)
    g.ceil('dark', gx0 - 3, gy0, gx0, gy1, z - 1)
    g.ceil('dark', gx1, gy0, gx1 + 3, gy1, z - 1)
  }
}

// ───────────────────────── 스위치·콘센트 (르그랑 아펠라 화이트)

function wallPlates(g: Geo) {
  for (const [dir, fixed, along, zc, kind] of plates) {
    const horiz = dir === 'n' || dir === 's' // 벽면이 동서로 뻗음
    const sg = dir === 's' || dir === 'e' ? 1 : -1
    const wide = kind === 'sw6' ? 120 : 78
    // (u = 벽을 따라, v = 벽에서 튀어나온 거리) → 평면 박스
    const pb = (m: string, u0: number, u1: number, v0: number, v1: number, z0: number, z1: number) => {
      const a = fixed + sg * v0
      const b = fixed + sg * v1
      if (horiz) g.box(m, along + u0, Math.min(a, b), along + u1, Math.max(a, b), z0, z1)
      else g.box(m, Math.min(a, b), along + u0, Math.max(a, b), along + u1, z0, z1)
    }
    const pt = (u: number, v: number, z: number): V3 => (horiz ? [along + u, fixed + sg * v, z] : [fixed + sg * v, along + u, z])
    pb('plate', -wide / 2, wide / 2, 0, 9, zc - 60, zc + 60)
    if (kind.startsWith('sw')) {
      const blocks = kind === 'sw6' ? [-29, 29] : [0]
      const gangs = kind === 'sw6' ? 3 : Number(kind[2])
      for (const u of blocks) {
        pb('plate', u - 22.5, u + 22.5, 9, 10.5, zc - 34, zc + 34)
        for (let i = 1; i < gangs; i++) {
          const zz = zc - 34 + (68 * i) / gangs
          pb('seam', u - 22.5, u + 22.5, 10.5, 11, zz - 0.6, zz + 0.6)
        }
      }
    } else if (kind === 'out2') {
      for (const dz of [28, -28]) {
        g.tube('seam', pt(0, 9, zc + dz), pt(0, 9.6, zc + dz), 19, 16)
        for (const du of [-9.5, 9.5]) g.tube('dark', pt(du, 9.6, zc + dz), pt(du, 10.2, zc + dz), 2.4, 6)
      }
    } else {
      for (const du of [-17, 17]) pb('seam', du - 9, du + 9, 9, 9.6, zc - 8, zc + 10)
    }
  }
}

export function buildHouse(): HouseModel {
  const g = new Geo()
  const blockers: Rect[] = []
  const wallRects: Rect[] = []

  // 바닥 / 천장
  const pockets: Rect[] = curtainBoxes.map(([x0, y0, x1, y1]) => [x0, y0, x1, y1])
  for (const f of floors) {
    g.floor(f.tex ?? f.mat, f.x0, f.y0, f.x1, f.y1, f.z ?? 0)
    const ceilMat =
      f.mat === 'tileBathF' ? 'smc' : f.mat === 'tileBalcony' || (f.mat === 'concrete' && f.y0 > 8000) ? 'paint' : 'ceiling'
    for (const [x0, y0, x1, y1] of subtract([f.x0, f.y0, f.x1, f.y1], pockets)) g.ceil(ceilMat, x0, y0, x1, y1, f.ch ?? H)
  }
  // 조감도에서 건물 밑면이 비어 보이지 않게 받침판(현관은 바닥이 낮아 제외)
  for (const [x0, y0, x1, y1] of subtract([-100, -100, 12200, 9100], [[5000, 7520, 7005, 9000]])) g.floor('cap', x0, y0, x1, y1, -20)
  g.floor('cap', 5000, 7520, 7005, 9000, ENTRY_Z - 20)

  // 현관 디딤돌(마루와 현관 바닥 사이)
  g.box({ d: 'none', py: 'tileEntry', pz: 'tileEntry' }, 5075, STEP.y0, 6955, STEP.y1, ENTRY_Z, STEP.z)

  // 벽
  for (const w of walls) {
    const isExt = w.a === 'ext' || w.b === 'ext'
    const start = w.from - w.e0
    const end = w.to + w.e1
    const ops = [...w.openings].sort((p, q) => p.from - q.from)
    const h = w.t / 2
    const low = w.low ?? 0
    const cap0 = w.cap0 ?? (isExt ? 'ext' : 'paper')
    const cap1 = w.cap1 ?? (isExt ? 'ext' : 'paper')
    const noTrim: Trim = { a0: 0, a1: 0, b0: 0, b1: 0 }
    const solid = (s0: number, s1: number, z0: number, z1: number, trim = noTrim) => {
      wallPiece(g, w, s0, s1, z0, z1, s0 === start ? cap0 : 'paper', s1 === end ? cap1 : 'paper', trim)
      if (s1 - s0 < 1 || z1 - z0 < 1) return
      // 그림자 전용 심(화면에는 그리지 않는다). 벽면은 뒷면만 그림자를 만들어서 벽·천장이 맞닿는 선으로
      // 햇빛이 새는데, 벽 속 CORE 만큼 안쪽에 앞면도 그림자를 만드는 심을 넣어 막는다.
      // 개구부에 면한 끝·위아래는 그 면에 얼룩이 생기지 않게 같은 만큼 들여 넣는다.
      const ci = Math.min(CORE, h - 10)
      const c0 = s0 === start ? s0 : s0 + ci
      const c1 = s1 === end ? s1 : s1 - ci
      const cz0 = z0 > low ? z0 + ci : z0
      const cz1 = z1 >= H ? H + CORE : z1 - ci
      if (c1 - c0 > 1 && cz1 - cz0 > 1) alongBox(g, 'shadowCore', w, c0, c1, -(h - ci), h - ci, cz0, cz1)
      const [x0, y0] = at(w, s0, -h)
      const [x1, y1] = at(w, s1, h)
      // 문 위 벽(하인방)·바닥 아래 부분은 지나갈 수 있다
      if (z0 < 1800 && z1 > 300) {
        blockers.push([x0, y0, x1, y1])
        wallRects.push([x0, y0, x1, y1])
      }
    }
    // 평문선 쪽은 걸레받이를 문선 바깥에서 끊는다
    const casing = (o: Opening | undefined, side: Side) =>
      o && o.kind === 'door' && o.style === 'wood' && o.flat && (o.flat === 'b' ? 1 : -1) === side ? CASING - JT : 0
    let cur = start
    let prev: Opening | undefined
    for (const o of ops) {
      solid(cur, o.from, low, H, { a0: casing(prev, -1), b0: casing(prev, 1), a1: casing(o, -1), b1: casing(o, 1) })
      if (!(o.kind === 'door' && o.base !== undefined)) solid(o.from, o.to, low, o.sill)
      solid(o.from, o.to, o.head, H)
      if (o.kind === 'window') {
        windowUnit(g, w, o)
        // 바닥까지 내려오는 창도 통과는 불가
        const [x0, y0] = at(w, o.from, -h)
        const [x1, y1] = at(w, o.to, h)
        blockers.push([x0, y0, x1, y1])
      } else {
        doorUnit(g, w, o, blockers)
      }
      cur = o.to
      prev = o
    }
    solid(cur, end, low, H, { a0: casing(prev, -1), b0: casing(prev, 1), a1: 0, b1: 0 })
    // 통벽으로 끝나는 마구리의 걸레받이·몰딩
    if (cap0 === 'paper' && (ops[0]?.from ?? end) - start >= 1) capTrim(g, w, start, -1)
    if (cap1 === 'paper' && end - cur >= 1) capTrim(g, w, end, 1)
    // 그림자 전용 지붕(윗집 슬래브 자리)의 벽 부분
    const [rx0, ry0, rx1, ry1] = footprint(w)
    g.box('shadowCore', rx0, ry0, rx1, ry1, H + CORE, H + ROOF)
  }
  for (const f of floors) g.box('shadowCore', f.x0, f.y0, f.x1, f.y1, H + CORE, H + ROOF)

  ceilingDetails(g)
  wallPlates(g)

  const structure = blockers.slice()
  const solids: Solid[] = []
  buildBuiltins(g, blockers, solids)

  return { geos: g.build(), blockers, wallRects, structure, solids }
}
