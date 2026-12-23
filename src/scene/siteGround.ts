import * as THREE from 'three'
import osm from '../site/osm-ground.json'
import raw from '../site/site-data.json'
import { elevationToY, localToModel, modelToLocal, SLAB_AXIS_TRUE_DEG } from '../site/orientation'
import { SUN_DIR } from './sun'

/**
 * 창에서 내려다보이는 단지 지면(우리 동 둘레 약 160 × 180m) — 확인된 것만 그린다.
 *
 * 근거(2026-12 확인, 좌표는 우리 동 중심 기준 동 e·북 n m):
 * - 네이버 일반지도 19레벨(map-c19/s19/n19): 도로 띠, 주차칸 줄, 지하주차장 경사로(점선), 놀이터, 테니스장 2면 윤곽.
 *   OSM 건물 윤곽과 같은 좌표에서 겹쳐 정합 확인(gm-c19.png).
 * - 네이버 위성(sat-c18/c19/s19): 수관 위치(가로수 줄·우리 동 동쪽 숲·놀이터 둘레·128동 주차장 동쪽 벚나무), 경사로 아치 캐노피,
 *   놀이터 옆 유리 지붕 쉼터, 128동 주차장 장애인칸(청색).
 * - 거리뷰(2026-02 겨울·2024-04): 북쪽 길 = 2차로 아스팔트 + 황색 중앙선 + 양쪽 벽돌 보도·나무 구덩이, 우리 동 쪽은 자연석 쌓기 옹벽
 *   (높이 5m 안팎), 반대쪽은 목재 울타리 너머 테니스장(녹색 면·붉은 테두리). 남쪽 길 = 우리 동 앞 직각 주차 + 장애인칸,
 *   경사로 아치(짙은 틀·반투명 판·콘크리트 옆벽), 놀이터(노란 관 미끄럼틀·초록 지붕 탑·목재 퍼걸러), 128동 주차장(흰 선·황색 테두리).
 * - 거리뷰 지면 고도(land_altitude): 북쪽 길 101~103m, 남쪽 길 108~109m, 128동 주차장 107m. 우리 동 남쪽 출입 높이 = 남쪽 길로 보고
 *   site-data 의 우리 동 지면(103.2m, SRTM)과 맞추려 −5.8m 를 더한다(유추).
 * 확인 못 한 곳(130·133동 사이, 120·125동 앞마당 등)은 중립 포장면으로 둔다.
 */

/** 정밀 범위(우리 동 중심 기준 e·n m)와 바깥으로 지형과 섞이는 테두리 폭 */
export const SITE = { e0: -60, e1: 100, n0: -85, n1: 95 }
const SKIRT = 12
const OUT = { e0: SITE.e0 - SKIRT, e1: SITE.e1 + SKIRT, n0: SITE.n0 - SKIRT, n1: SITE.n1 + SKIRT }
const MPP = 0.28
/**
 * 바깥 고리: 창에서 보이는 이웃 동(119·120·125·126·127·130·131, 학교 앞 길) 둘레.
 * 정밀 범위보다 거친 텍스처(0.8m/px)로 같은 그림을 그리고, 정밀 지면 아래(0.08m)에 깔린다.
 */
const RING = { e0: -110, e1: 130, n0: -98, n1: 140 }
const RSKIRT = 14
/** 학교 운동장(초등학교 트랙·중학교 축구장) — 거실 창 정면 너머. 이 칸만 숲 지형 위에 얹는다 */
const YARD = { e0: 28, e1: 146, n0: -172, n1: -98 }
const ROUT = { e0: RING.e0 - RSKIRT, e1: Math.max(RING.e1 + RSKIRT, YARD.e1), n0: Math.min(RING.n0 - RSKIRT, YARD.n0), n1: RING.n1 + RSKIRT }
const inYard = (e: number, n: number) => e > YARD.e0 && e < YARD.e1 && n > YARD.n0 && n < YARD.n1
/** 모델 좌표가 학교 운동장 칸 안인가 — 숲 나무가 트랙·축구장 위에 서지 않게 */
export function inSchoolYard(x: number, z: number) {
  const [e, n] = modelToLocal(x, z)
  return inYard(e, n)
}
const RMPP = 0.8
const ringDist = (e: number, n: number) => Math.min(e - RING.e0, RING.e1 - e, n - RING.n0, RING.n1 - n)

/** 거리뷰 고도 → site-data 기준(우리 동 남쪽 출입 = 103.2m) */
const ALT_OFFSET = -5.8
const TERRACE = raw.origin.groundElevation
/** 거리뷰 지점 고도 [e, n, 네이버 m] */
const ALTS: [number, number, number][] = [
  [13.4, 21.5, 102],
  [-19.6, 24, 103],
  [24.2, 20.3, 101],
  [14.9, -25, 109],
  [-5.2, -25.8, 108],
  [45.5, -51, 107],
  [-32, -63, 112],
]

/** 지형 IDW 표본(모델 x, z, y) — groundGeometry 가 다른 표본과 섞는다 */
export function siteAltSamples(): [number, number, number][] {
  return ALTS.map(([e, n, a]) => {
    const [x, z] = localToModel(e, n)
    return [x, z, elevationToY(a + ALT_OFFSET)]
  })
}

// 우리 동 장축(진방위 94.5°) 틀: u = 동쪽 장축, v = 그에 수직(북쪽)
const ax = THREE.MathUtils.degToRad(SLAB_AXIS_TRUE_DEG)
const U: [number, number] = [Math.sin(ax), Math.cos(ax)]
const V: [number, number] = [-U[1], U[0]]
const toUV = (e: number, n: number) => [e * U[0] + n * U[1], e * V[0] + n * V[1]] as const
const fromUV = (u: number, v: number) => [u * U[0] + v * V[0], u * U[1] + v * V[1]] as const

const smooth = THREE.MathUtils.smoothstep
const lerp = THREE.MathUtils.lerp
/** 정밀 범위 안쪽으로 테두리까지 거리(m, 밖이면 음수) */
const edgeDist = (e: number, n: number) => Math.min(e - SITE.e0, SITE.e1 - e, n - SITE.n0, SITE.n1 - n)

/** 모델 좌표가 단지 지면(바깥 고리 포함) 안인가 — 바깥 절차 생성물(나무·집·차·옛 도로)을 뺄 때 */
export function inSite(x: number, z: number, margin = 0) {
  const [e, n] = modelToLocal(x, z)
  return ringDist(e, n) > -margin
}

/**
 * 바깥 지형을 단지 지면 아래로 내리는 양(m) — 지면 메시가 덮는다.
 * 지형 삼각형은 성겨서(100m 밖에서 13m 안팎) 비탈·옹벽을 못 따라가므로, 고리 경계에서부터 내리면
 * 가장자리에서 지면 위로 뚫고 올라와 시점에 따라 깜빡였다. 지면이 거의 불투명해지는 경계 6m 밖에서부터 내린다
 */
export function siteLower(x: number, z: number) {
  const [e, n] = modelToLocal(x, z)
  return 10 * smooth(ringDist(e, n), -6, 4)
}

/**
 * 지형 꼭짓점 둘레(반지름 R = 지형 칸 크기)에서 단지 지면이 가장 낮은 높이(모델 y). 지면이 덮지 않는 곳이면 Infinity.
 * 설계 지면은 언덕을 10m 넘게 깎은 곳(128동 남쪽 길 ~ 학교 밑동)이 있어 원래 지형을 일정량 내리는 것만으로는 그 위로 솟는다.
 * 지형 삼각형이 성겨도 지면 아래에 있도록 둘레 표본의 최솟값을 쓴다
 */
export function siteFloorY(heightAt: (x: number, z: number) => number, x: number, z: number, R: number) {
  const [e0, n0] = modelToLocal(x, z)
  if (ringDist(e0, n0) < -RSKIRT - R) return Infinity
  let low = Infinity
  for (let i = 0; i < 17; i++) {
    const rad = i === 0 ? 0 : i <= 8 ? R * 0.5 : R
    const a = (i * Math.PI) / 4 + (i > 8 ? Math.PI / 8 : 0)
    const e = e0 + rad * Math.cos(a)
    const n = n0 + rad * Math.sin(a)
    // 고리가 거의 투명한 바깥 테두리는 뺀다 — 고리 밖 언덕까지 깎이지 않게
    if (ringDist(e, n) < -9) continue
    const [sx, sz] = localToModel(e, n)
    low = Math.min(low, elevationToY(designAbs(e, n, heightAt(sx, sz) - elevationToY(0))))
  }
  return low
}

// 북쪽 길(우리 동과 나란): 가운데 v = 23.4, 보도 3.3m + 차도 8.6m + 보도 3.3m. 우리 동 쪽 v 10.5~15.8 은 자연석 옹벽 비탈
const NR = { s0: 15.8, c0: 19.1, c1: 27.7, s1: 31.0, mid: 23.4, wallTop: 10.5 }
/** 북쪽 길 높이(해발 m) — 거리뷰 세 지점 고도의 직선 맞춤 */
const roadN = (e: number) => 96.3 - 0.045 * (e - 10)

/** 설계 높이(해발 m): 옹벽·북쪽 길·테니스장 단차, 그 밖은 부드러운 지형 */
function designAbs(e: number, n: number, base: number) {
  const [, v] = toUV(e, n)
  const hr = roadN(e)
  let h = base
  if (v >= NR.s0) {
    const target = v < NR.s1 ? hr : hr - 0.6 * smooth(v, NR.s1, 38)
    h = lerp(target, base, smooth(v, 62, 82))
  } else if (v >= NR.wallTop) {
    h = lerp(TERRACE, hr, smooth(v, NR.wallTop, NR.s0))
  } else if (v >= -6.3) {
    h = TERRACE
  } else {
    h = lerp(TERRACE, base, smooth(v, -6.3, -16))
  }
  const r = lerp(base, h, smooth(edgeDist(e, n), 0, 15))
  // 128·127동 남쪽 길 ~ 학교 본동 밑동: 128동 주차장(거리뷰 고도 107 − 5.8)과 같은 높이 — 거리뷰 p128s-180 에서 학교 1층이 길과 같은 높이.
  // 본동 뒤(운동장 쪽)는 원래 지형으로 6m 에 걸쳐 잇는다(학교 건물에 가려 보이지 않는다)
  const k = (1 - smooth(n, -60, -55)) * smooth(n, -104, -97) * smooth(e, 0, 6) * (1 - smooth(e, 98, 104))
  return lerp(r, 101.4, k)
}

// ── 이웃 동 현관
/**
 * 현관 면(진방위). 거리뷰로 확인한 동만 적는다:
 * 127 서쪽(p128lot-90), 130 서쪽(p130w-*), 119 북쪽(pnw-180), 126 남쪽(p128lot-0). 128 은 siteProps 에서 따로(sv-p-nw).
 * 나머지 동은 이 단지에서 확인된 전형(발코니면 = 남쪽에 박공 캐노피 현관, 129·128·127)을 적용 — 전형 적용(미확인).
 */
const ENTRANCE_FACE: Record<string, number | null> = { '127': 270, '130': 270, '119': 0, '126': 180, '128': null, '129': null, '125': 0 }
/** 위 표에 있지만 현관 면을 직접 보지 못한 동: 125 는 남쪽이 울타리·비탈(거리뷰 p125s-*)이라 북쪽으로 둔다 — 전형 적용(미확인) */
const ENTRANCE_GUESS = new Set(['125'])
export interface Entrance {
  /** 벽 위 점(e, n), 바깥 법선(ne, nn), 벽을 따른 방향(te, tn) */
  p: [number, number]
  nrm: [number, number]
  tan: [number, number]
  typical: boolean
}
interface NearApt {
  name: string
  pts: [number, number][]
}
let nearApts: NearApt[] | null = null
/** 단지 지면(바깥 고리) 안의 고층 동 외곽선(e, n) */
function aptsInRing() {
  if (nearApts) return nearApts
  nearApts = []
  for (const b of raw.buildings) {
    if (b.kind !== 'apartments' || b.heightM < 20) continue
    const pts = b.polygon as [number, number][]
    const ce = pts.reduce((a, q) => a + q[0], 0) / pts.length
    const cn = pts.reduce((a, q) => a + q[1], 0) / pts.length
    if (ringDist(ce, cn) < 0) continue
    nearApts.push({ name: b.name ?? '', pts })
  }
  return nearApts
}
let entrances: Entrance[] | null = null
export function neighbourEntrances() {
  if (entrances) return entrances
  entrances = []
  for (const b of aptsInRing()) {
    const face = b.name in ENTRANCE_FACE ? ENTRANCE_FACE[b.name] : 180
    if (face === null) continue
    const pts = b.pts
    let area = 0
    for (let i = 0; i < pts.length; i++) {
      const [ae, an] = pts[i]
      const [be, bn] = pts[(i + 1) % pts.length]
      area += ae * bn - be * an
    }
    const sg = area > 0 ? 1 : -1
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]
      const c2 = pts[(i + 1) % pts.length]
      const len = Math.hypot(c2[0] - a[0], c2[1] - a[1])
      if (len < 14) continue
      const te = (c2[0] - a[0]) / len
      const tn = (c2[1] - a[1]) / len
      const ne = tn * sg
      const nn = -te * sg
      const bearing = (THREE.MathUtils.radToDeg(Math.atan2(ne, nn)) + 360) % 360
      const diff = Math.abs(((bearing - face + 540) % 360) - 180)
      if (diff > 40) continue
      // 계단실 2세대마다 현관 하나(22m 간격, 우리 동 남면 거리뷰와 같은 배치)
      const k = Math.max(1, Math.round(len / 22))
      for (let j = 0; j < k; j++) {
        const sAlong = ((j + 0.5) * len) / k
        entrances.push({
          p: [a[0] + te * sAlong, a[1] + tn * sAlong],
          nrm: [ne, nn],
          tan: [te, tn],
          typical: !(b.name in ENTRANCE_FACE) || ENTRANCE_GUESS.has(b.name),
        })
      }
    }
  }
  return entrances
}

// ── 배치 자료(모두 e·n m)
/** 주차칸 줄: 시작점(통로 쪽 앞선), 줄 방향, 안쪽(칸 머리) 방향, 칸 수, 청색 장애인칸 번호 */
interface Stalls {
  o: [number, number]
  row: [number, number]
  depth: [number, number]
  count: number
  w?: number
  blue?: number[]
}
const S1o = fromUV(-8.3, -13.7)
const STALLS: Stalls[] = [
  // 우리 동 남쪽 앞 직각 주차(일반지도 12칸, 거리뷰 nv-2·sv-s-n 에서 차 머리를 동 쪽으로, 가운데 동쪽에 장애인칸)
  { o: [S1o[0], S1o[1]], row: U, depth: V, count: 12, blue: [8] },
  // 길 건너 경사로 앞 5칸(일반지도·rv-1)
  { o: [-6.7, -21.45], row: [1, 0], depth: [0, -1], count: 5, w: 2.4 },
  // 128동 주차장: 128동 앞 줄(거리뷰 sv-p-nw 장애인칸 2 + 위성 청색 2), 가운데 섬 양쪽, 섬 남쪽, 동쪽 줄
  { o: [44.5, -27.3], row: [0, -1], depth: [-1, 0], count: 9, blue: [0, 1, 7, 8] },
  { o: [51.5, -27.3], row: [0, -1], depth: [1, 0], count: 5 },
  { o: [60.5, -27.3], row: [0, -1], depth: [-1, 0], count: 5 },
  { o: [49.2, -55.8], row: [1, 0], depth: [0, 1], count: 3, w: 2.6 },
  { o: [68.3, -30.3], row: [0, -1], depth: [1, 0], count: 8, blue: [0, 1] },
  // 128·127동 남쪽 길 건너 학교 담장 앞 직각 주차(위성 차 줄, 거리뷰 p128s-180·270)
  { o: [22, -66], row: [1, 0], depth: [0, -1], count: 18 },
  { o: [70, -66], row: [1, 0], depth: [0, -1], count: 10 },
  // 125동 동쪽 주차장(일반지도 두 줄, 위성 차·청색칸, 거리뷰 p125e-*)
  { o: [74.3, 30.5], row: [0, 1], depth: [-1, 0], count: 11 },
  { o: [79.9, 27], row: [0, 1], depth: [1, 0], count: 12, blue: [10, 11] },
]

// ── 자리 판정 도우미(나무·길가 주차·생울타리가 같이 쓴다)
const complexRoads = (osm.roads as { w: number; pts: [number, number][] }[]).filter((r) => r.w >= 4)
const carriageOf = (w: number) => (w >= 10 ? 14 : w >= 6 ? 8.6 : 5.5)
const segDist = (e: number, n: number, a: readonly [number, number], b: readonly [number, number]) => {
  const de = b[0] - a[0]
  const dn = b[1] - a[1]
  const f = THREE.MathUtils.clamp(((e - a[0]) * de + (n - a[1]) * dn) / (de * de + dn * dn || 1), 0, 1)
  return Math.hypot(e - a[0] - de * f, n - a[1] - dn * f)
}
/** 차도 위인가(margin = 차도 가장자리에서 더 띄울 거리). skip = 빼고 볼 길 */
const onRoad = (e: number, n: number, margin = 0.4, skip?: unknown) => {
  for (const r of complexRoads) {
    if (r === skip) continue
    const half = carriageOf(r.w) / 2 + margin
    for (let i = 0; i + 1 < r.pts.length; i++) if (segDist(e, n, r.pts[i], r.pts[i + 1]) < half) return true
  }
  return false
}
/** 외곽선 안이거나 grow 안쪽으로 가까운가 */
const inPoly = (e: number, n: number, pts: [number, number][], grow: number) => {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ae, an] = pts[i]
    const [be, bn] = pts[j]
    if (an > n !== bn > n && e < ((be - ae) * (n - an)) / (bn - an) + ae) inside = !inside
    if (segDist(e, n, pts[i], pts[j]) < grow) return true
  }
  return inside
}
/** 손으로 그린 차도(siteTexture 의 동서 길 두 줄) */
const onDrawnDrive = (e: number, n: number) => (e > -33 && e < 68 && n > -23.8 && n < -15.8) || (e > 17 && e < 101 && n > -67 && n < -59.5) || (e > -31 && e < -10 && n > -32.5 && n < -16) || (e > -45 && e < -14 && n > 92.5 && n < 102.5)
/** 확인된 주차 줄(STALLS)을 감싸는 상자 [e0, e1, n0, n1] */
const stallBoxes = (grow: number) =>
  STALLS.map((l) => {
    const w = l.w ?? 2.5
    const far: [number, number] = [l.o[0] + l.row[0] * w * l.count + l.depth[0] * 5.2, l.o[1] + l.row[1] * w * l.count + l.depth[1] * 5.2]
    return [Math.min(l.o[0], far[0]) - grow, Math.max(l.o[0], far[0]) + grow, Math.min(l.o[1], far[1]) - grow, Math.max(l.o[1], far[1]) + grow]
  })
/** 지도·위성·거리뷰로 하나하나 그린 구역(우리 동 둘레, 테니스장, 125동 동쪽 주차장) — 전형 배치를 덧대지 않는다 */
const inAuthored = (e: number, n: number) => (e > -40 && e < 100 && n > -80 && n < 30) || (e > -30 && e < 22 && n > 30 && n < 66) || (e > 58 && e < 88 && n > 22 && n < 64)

/** 두 주차 칸(2.5 × 5.1m 네모)이 겹치는가 — 분리축 판정. 나란한 옆 칸(2.5m 간격)은 겹치지 않는 것으로 본다 */
const stallsOverlap = (e: number, n: number, de: number, dn: number, q: readonly [number, number, number, number]) => {
  const HW = 1.2
  const HD = 2.55
  const ce = q[0] - e
  const cn = q[1] - n
  for (const [ae, an] of [[de, dn], [-dn, de], [q[2], q[3]], [-q[3], q[2]]]) {
    const r1 = HD * Math.abs(de * ae + dn * an) + HW * Math.abs(-dn * ae + de * an)
    const r2 = HD * Math.abs(q[2] * ae + q[3] * an) + HW * Math.abs(-q[3] * ae + q[2] * an)
    if (Math.abs(ce * ae + cn * an) >= r1 + r2) return false
  }
  return true
}

let roadStallCache: [number, number, number, number][] | null = null
/**
 * 단지 안 길가 직각 주차 칸 [e, n, 안쪽 방향 e, n] — 이 단지는 지상 주차가 길 양쪽에 줄지어 있다(거리뷰 128·126동 앞).
 * 이웃 동 쪽은 칸 자리를 하나하나 확인하지 못해 길을 따라 전형으로 놓는다(미확인)
 */
function roadStalls() {
  if (roadStallCache) return roadStallCache
  const out: [number, number, number, number][] = []
  const boxes = stallBoxes(5)
  const apts = aptsInRing()
  for (const r of complexRoads) {
    if (r.w >= 6) continue
    const off = carriageOf(r.w) / 2 + 2.7
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i]
      const b = r.pts[i + 1]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 5) continue
      const T = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
      for (const sd of [-1, 1]) {
        const N = [-T[1] * sd, T[0] * sd]
        for (let d = 1.6; d + 1.25 < len; d += 2.5) {
          const e = a[0] + T[0] * d + N[0] * off
          const n = a[1] + T[1] * d + N[1] * off
          // 칸 머리 쪽 끝점도 같이 본다
          const he = e + N[0] * 2.4
          const hn = n + N[1] * 2.4
          if (inAuthored(e, n) || ringDist(e, n) < 4 || inYard(e, n) || onDrawnDrive(e, n) || onDrawnDrive(he, hn)) continue
          if (onRoad(e, n, 2.2, r) || onRoad(he, hn, 0.6, r) || onRoad(e, n, -0.6)) continue
          if (boxes.some(([e0, e1, n0, n1]) => e > e0 && e < e1 && n > n0 && n < n1)) continue
          if (apts.some((o) => inPoly(he, hn, o.pts, 2.2) || inPoly(e, n, o.pts, 2.2))) continue
          // 칸 네 귀가 어느 차도(굽은 제 길 포함)에도 걸치지 않게
          if ([-1.2, 1.2].some((s) => [-2.5, 2.5].some((t) => onRoad(e + T[0] * s + N[0] * t, n + T[1] * s + N[1] * t, -0.15)))) continue
          if (neighbourEntrances().some((en) => Math.hypot(e - en.p[0], n - en.p[1]) < 9.5)) continue
          if (out.some((q) => stallsOverlap(e, n, N[0], N[1], q))) continue
          out.push([e, n, N[0], N[1]])
        }
      }
    }
  }
  roadStallCache = out
  return out
}

type Kind = 'tree' | 'pine'
/** 수관 자리(위성에서 수관이 보이는 곳, 거리뷰로 종류 확인) [e, n, 크기, 종류] */
function treeSpots(): [number, number, number, Kind][] {
  const t: [number, number, number, Kind][] = []
  const h = (i: number) => {
    const s = Math.sin(i * 127.1 + 31.7) * 43758.5453
    return s - Math.floor(s)
  }
  // 북쪽 길 양쪽 보도 나무 구덩이(벚나무, 거리뷰 sv-n-*: 약 7m 간격)
  for (let u = -66; u <= 108; u += 7) {
    for (const [v, off] of [
      [16.6, 0],
      [30.1, 3.5],
    ]) {
      const [e, n] = fromUV(u + off, v)
      if (edgeDist(e, n) > 1 && Math.abs(toUV(e, n)[0] + 25) > 2.6) t.push([e, n, 0.85 + 0.3 * h(u + v), 'tree'])
    }
  }
  // 옹벽 위·비탈 나무(거리뷰 sv-n-s·sv-n-e: 잎 진 활엽수 + 소나무 몇 그루)
  for (let u = -58; u <= 95; u += 8.5) {
    const [e, n] = fromUV(u + 2 * h(u), 12 + 2 * h(u + 3))
    if (edgeDist(e, n) > 1 && Math.abs(toUV(e, n)[0] + 25) > 2.6) t.push([e, n, 0.9 + 0.35 * h(u * 3), h(u * 7) < 0.2 ? 'pine' : 'tree'])
  }
  t.push(
    // 우리 동 남쪽 화단(sv-s-n: 활엽수 + 둥근 소나무)
    ...([
      [-17, -7.4, 0.8, 'tree'],
      // 길 건너 둥근 벽돌 화단의 나무(거리뷰 2026-02)
      [-17.5, -25.2, 0.8, 'tree'],
      [-9, -7.6, 0.7, 'pine'],
      [-1, -7.8, 0.85, 'tree'],
      [7, -8.3, 0.7, 'pine'],
      [15, -8.9, 0.85, 'tree'],
      // 우리 동 동쪽 끝 숲(위성 짙은 수관, sv-s-e)
      [25, 6, 1.1, 'tree'],
      [30, 1.5, 1.15, 'tree'],
      [34.5, 6.5, 1.0, 'tree'],
      [26, -3, 0.9, 'pine'],
      [36, 0, 1.0, 'tree'],
      [29, 9.5, 0.95, 'tree'],
      // 놀이터 둘레(위성)
      [52.5, -6, 1.0, 'tree'],
      [53, 2.5, 1.05, 'tree'],
      [46, 6, 0.95, 'tree'],
      [40, 7.5, 0.9, 'tree'],
      [51, -12.5, 0.9, 'tree'],
      // 남쪽 길 동쪽 보도 큰 나무 줄(sv-s-s 왼쪽)
      [18.7, -28, 1.1, 'tree'],
      [18.7, -34, 1.15, 'tree'],
      [18.7, -40, 1.1, 'tree'],
      [18.7, -46, 1.1, 'tree'],
      [18.7, -52, 1.05, 'tree'],
      // 경사로 남쪽 놀이터 둘레 숲(위성 짙은 수관)
      [-7, -35, 1.0, 'tree'],
      [-11, -42, 1.1, 'tree'],
      [0, -45.5, 1.0, 'tree'],
      [6.5, -44, 0.95, 'tree'],
      [-4, -51, 1.1, 'tree'],
      [-14, -50, 1.05, 'tree'],
      [-20, -40, 1.0, 'tree'],
      [-22, -48, 1.05, 'pine'],
      // 128동 주차장 동쪽 가장자리 벚나무(위성 분홍 수관), 섬 화단
      [75.5, -29, 1.0, 'tree'],
      [75.5, -36, 1.0, 'tree'],
      [75.5, -43, 1.0, 'tree'],
      [75.5, -50, 1.0, 'tree'],
      [75.5, -57, 1.0, 'tree'],
      [56, -43, 0.9, 'tree'],
      [56, -48, 0.9, 'tree'],
      // 128동 현관 옆 둥근 소나무(sv-p-nw)
      [36.4, -36, 0.65, 'pine'],
      [36.4, -44, 0.7, 'pine'],
      // 테니스장 북동쪽 소나무(sv-n-n 오른쪽)
      [22, 33.5, 0.9, 'pine'],
      [27, 33, 0.85, 'pine'],
    ] as [number, number, number, Kind][]),
  )
  // 125·119동 앞 울타리 안 비탈: 소나무와 잎 진 활엽수가 섞여 줄지어 있다(거리뷰 p125s-0·40·320, sv-n-w)
  for (const [u0, u1] of [
    [-54, -37],
    [28, 46],
  ]) {
    for (let u = u0; u <= u1; u += 5) {
      const [e, n] = fromUV(u + 1.5 * h(u * 1.7), 33.2 + 1.2 * h(u * 2.3))
      t.push([e, n, 0.85 + 0.3 * h(u * 5.1), h(u * 3.9) < 0.45 ? 'pine' : 'tree'])
    }
  }
  // 131동 동쪽 ~ 학교 서쪽 비탈 수목대(위성 수관)
  for (const [e, n, k, kind] of [
    [-8, -70, 1.1, 'tree'],
    [2, -74, 1.0, 'tree'],
    [-4, -82, 1.15, 'pine'],
    [5, -88, 1.05, 'tree'],
    [-9, -93, 1.1, 'tree'],
    [3, -100, 1.0, 'tree'],
  ] as [number, number, number, Kind][])
    t.push([e, n, k, kind])
  // 학교 담장 앞 나무 줄(거리뷰 p128s-180: 잎 진 큰 나무가 담장을 따라)
  for (let e = 20; e <= 96; e += 7) t.push([e + 1.5 * h(e), -73.5, 1.0 + 0.2 * h(e * 3), 'tree'])
  // 125동 동쪽 주차장 서쪽 수목대(위성 짙은 수관, 거리뷰 p125e-270)
  for (let n = 28; n <= 60; n += 6) {
    t.push([62.8, n + 2 * h(n), 1.05, h(n * 7) < 0.3 ? 'pine' : 'tree'])
    t.push([67.2, n + 3 + 2 * h(n * 3), 0.95, 'tree'])
  }
  // 이웃 동 현관 양옆 둥근 소나무(129·128·127 현관 거리뷰의 전형)
  for (const en of neighbourEntrances()) {
    for (const sd of [-1, 1]) {
      const e = en.p[0] + en.nrm[0] * 2.4 + en.tan[0] * sd * 4.2
      const n = en.p[1] + en.nrm[1] * 2.4 + en.tan[1] * sd * 4.2
      t.push([e, n, 0.42 + 0.08 * h(e + n), 'pine'])
    }
  }
  // 이웃 동 둘레 화단의 나무 — 위성에서 동 사이가 수관으로 덮여 있고, 거리뷰(128·126·127동 앞, 2026-02)에서
  // 벽에서 3~4m 떨어져 큰 낙엽수·소나무·둥근 소나무가 줄지어 있다. 자리 하나하나는 전형 적용(미확인)
  const authored = t.length
  const lots = stallBoxes(4)
  const parked = roadStalls()
  const apts = aptsInRing()
  for (const [bi, b] of apts.entries()) {
    if (b.name === '129') continue
    const ce = b.pts.reduce((q, v) => q + v[0], 0) / b.pts.length
    const cn = b.pts.reduce((q, v) => q + v[1], 0) / b.pts.length
    for (let i = 0; i < b.pts.length; i++) {
      const a = b.pts[i]
      const q = b.pts[(i + 1) % b.pts.length]
      const len = Math.hypot(q[0] - a[0], q[1] - a[1])
      if (len < 9) continue
      const T = [(q[0] - a[0]) / len, (q[1] - a[1]) / len]
      let N = [T[1], -T[0]]
      if (((a[0] + q[0]) / 2 - ce) * N[0] + ((a[1] + q[1]) / 2 - cn) * N[1] < 0) N = [-N[0], -N[1]]
      const count = Math.max(1, Math.round(len / 6.5))
      for (let k = 0; k < count; k++) {
        const seed = bi * 31.7 + i * 7.3 + k * 1.9
        const sAlong = ((k + 0.5 + 0.5 * (h(seed) - 0.5)) * len) / count
        const off = 3.1 + 1.3 * h(seed + 2)
        const e = a[0] + T[0] * sAlong + N[0] * off
        const n = a[1] + T[1] * sAlong + N[1] * off
        if (ringDist(e, n) < 3 || inYard(e, n) || onRoad(e, n)) continue
        if (lots.some(([e0, e1, n0, n1]) => e > e0 && e < e1 && n > n0 && n < n1) || onDrawnDrive(e, n)) continue
        if (parked.some((q) => Math.hypot(e - q[0], n - q[1]) < 3.6)) continue
        if (apts.some((o) => o !== b && inPoly(e, n, o.pts, 2.5))) continue
        if (neighbourEntrances().some((en) => Math.hypot(e - en.p[0], n - en.p[1]) < 4.5)) continue
        if (t.slice(0, authored).some((o) => Math.hypot(e - o[0], n - o[1]) < 5.5)) continue
        const r = h(seed + 5)
        if (r < 0.3) t.push([e, n, 0.8 + 0.4 * h(seed + 8), 'pine'])
        else if (r < 0.45) t.push([e, n, 0.4 + 0.1 * h(seed + 8), 'pine'])
        else t.push([e, n, 1.0 + 0.5 * h(seed + 8), 'tree'])
      }
    }
  }
  return t
}

// ── 바닥 그림(지면 텍스처)
const C = {
  pave: '#99958c', // 확인 못 한 곳: 중립 포장
  brick: '#b29d8a', // 단지 보도(거리뷰: 베이지·분홍 벽돌)
  brickN: '#8f847b', // 북쪽 길 보도(회갈색 벽돌)
  brickRed: '#8f5a5c', // 우리 동 현관 앞길(거리뷰 2026-02: 붉은 벽돌 블록)
  block: '#877c66', // 현관 앞마당·쉼터 마당(거리뷰: 올리브 갈색 인터로킹 블록)
  planter: '#8c6a58', // 둥근 화단 벽돌 턱
  asphalt: '#55585a',
  asphaltLot: '#5c5f61',
  ramp: '#3f4244',
  plant: '#4f6339', // 여름 화단: 관목·지피 식물
  hedge: '#3f5a36',
  lawn: '#5c7a46',
  rock: '#6c6a65',
  court: '#8b5c4b',
  courtIn: '#4f7a5f',
  rubber: '#7b929c',
  rubber2: '#8d7d6c',
  white: '#e4e3dd',
  yellow: '#d8b23c',
  blue: '#2f6cb4',
}

/** ring = 바깥 고리용 거친 텍스처(같은 그림, 0.8m/px) */
export function siteTexture(anisotropy: number, ring = false) {
  const BB = ring ? ROUT : OUT
  const mpp = ring ? RMPP : MPP
  const cv = document.createElement('canvas')
  cv.width = Math.round((BB.e1 - BB.e0) / mpp)
  cv.height = Math.round((BB.n1 - BB.n0) / mpp)
  const c = cv.getContext('2d')!
  // 미터 좌표로 그린다: x = e, y = n(위가 북)
  c.setTransform(1 / mpp, 0, 0, -1 / mpp, -BB.e0 / mpp, BB.n1 / mpp)
  const poly = (pts: readonly (readonly [number, number])[], fill: string) => {
    c.fillStyle = fill
    c.beginPath()
    pts.forEach(([e, n], i) => (i ? c.lineTo(e, n) : c.moveTo(e, n)))
    c.closePath()
    c.fill()
  }
  /** u·v 틀(우리 동 장축) 사각형 */
  const uvRect = (u0: number, u1: number, v0: number, v1: number, fill: string) =>
    poly([fromUV(u0, v0), fromUV(u1, v0), fromUV(u1, v1), fromUV(u0, v1)], fill)
  const enRect = (e0: number, e1: number, n0: number, n1: number, fill: string) => {
    c.fillStyle = fill
    c.fillRect(e0, n0, e1 - e0, n1 - n0)
  }
  const line = (a: readonly [number, number], b: readonly [number, number], w: number, col: string) => {
    c.strokeStyle = col
    c.lineWidth = w
    c.beginPath()
    c.moveTo(a[0], a[1])
    c.lineTo(b[0], b[1])
    c.stroke()
  }
  let seed = 1
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  /** 얼룩 점(화단·옹벽 결) */
  const speckle = (e0: number, e1: number, n0: number, n1: number, cols: string[], count: number, r0: number, r1: number, inUV = false) => {
    for (let i = 0; i < count; i++) {
      const a = lerp(e0, e1, rnd())
      const b = lerp(n0, n1, rnd())
      const [e, n] = inUV ? fromUV(a, b) : [a, b]
      c.fillStyle = cols[Math.floor(rnd() * cols.length)]
      c.beginPath()
      c.arc(e, n, lerp(r0, r1, rnd()), 0, Math.PI * 2)
      c.fill()
    }
  }

  // 바깥 고리의 빈 땅은 조경(관목·흙)으로 — 이 단지 동 사이 빈 땅은 대부분 화단·수목대다(위성). 전형 적용(미확인)
  c.fillStyle = ring ? '#667a50' : C.pave
  c.fillRect(BB.e0, BB.n0, BB.e1 - BB.e0, BB.n1 - BB.n0)
  if (ring) speckle(BB.e0, BB.e1, BB.n0, BB.n1, ['#5d6648', '#5e7446', '#4f5a3f', '#6f8452'], 5000, 0.8, 2)
  // 포장 결(블록 이음) — 아주 옅게
  if (!ring) speckle(OUT.e0, OUT.e1, OUT.n0, OUT.n1, ['rgba(0,0,0,0.06)', 'rgba(255,255,255,0.03)'], 9000, 0.3, 0.9)
  // 넓은 면의 얼룩(포장 보수 자국·물자국) — 빈 면이 한 색으로 보이지 않게
  speckle(BB.e0, BB.e1, BB.n0, BB.n1, ['rgba(0,0,0,0.05)', 'rgba(255,250,240,0.05)'], ring ? 900 : 500, 2, 6)

  // ── 동 둘레: 보도(벽돌) 띠 + 그 안쪽 화단 — 129·128·127·130 거리뷰의 전형. 확인 안 된 동은 전형 적용(미확인)
  const ringPath = (pts: [number, number][]) => {
    c.beginPath()
    pts.forEach(([e, n], i) => (i ? c.lineTo(e, n) : c.moveTo(e, n)))
    c.closePath()
  }
  c.lineJoin = 'round'
  for (const b of aptsInRing()) {
    if (b.name === '129') continue
    ringPath(b.pts)
    c.strokeStyle = C.brick
    c.lineWidth = 13
    c.stroke()
    c.strokeStyle = C.plant
    c.lineWidth = 7.5
    c.stroke()
  }
  // 화단 결(관목·멀칭)
  for (const b of aptsInRing()) {
    if (b.name === '129') continue
    for (let i = 0; i < b.pts.length; i++) {
      const a = b.pts[i]
      const q = b.pts[(i + 1) % b.pts.length]
      const len = Math.hypot(q[0] - a[0], q[1] - a[1])
      for (let k = 0; k < len / 1.6; k++) {
        const t = rnd()
        const off = (rnd() - 0.5) * 6.5
        const ne = (q[1] - a[1]) / len
        const nn = -(q[0] - a[0]) / len
        c.fillStyle = ['#4b5a3c', '#5a7044', '#545e44', '#3f4d36'][Math.floor(rnd() * 4)]
        c.beginPath()
        c.arc(a[0] + (q[0] - a[0]) * t + ne * off, a[1] + (q[1] - a[1]) * t + nn * off, 0.6 + rnd() * 0.8, 0, Math.PI * 2)
        c.fill()
      }
    }
  }

  // ── OSM 단지 길(선형·폭은 OSM, 지도로 대조). 손으로 그린 곳은 아래에서 덮는다
  for (const road of osm.roads) {
    if (road.w < 4) continue
    const pts = road.pts as [number, number][]
    if (!pts.some(([e, n]) => e > BB.e0 - 20 && e < BB.e1 + 20 && n > BB.n0 - 20 && n < BB.n1 + 20)) continue
    const stroke = (w: number, col: string) => {
      c.strokeStyle = col
      c.lineWidth = w
      c.lineJoin = 'round'
      c.lineCap = 'round'
      c.beginPath()
      pts.forEach(([e, n], i) => (i ? c.lineTo(e, n) : c.moveTo(e, n)))
      c.stroke()
    }
    const carriage = road.w >= 10 ? 14 : road.w >= 6 ? 8.6 : 5.5
    // 보도: 북쪽 길·큰길은 거리뷰로 확인(벽돌), 단지 안 길은 전형 적용(미확인) — 한쪽 2m
    stroke(carriage + (road.w >= 6 ? 6.6 : 4), road.w >= 6 ? C.brickN : C.brick)
    stroke(carriage + 0.3, '#b9b6ae')
    stroke(carriage, C.asphalt)
  }

  // 단지 안 길의 과속방지턱(노랑·검정 빗금 띠, 45m마다 — 굽이·갈림목 가까이는 건너뛴다). 자리는 전형 적용(미확인)
  for (const r of complexRoads) {
    if (r.w >= 6) continue
    let run = 22
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i]
      const q = r.pts[i + 1]
      const len = Math.hypot(q[0] - a[0], q[1] - a[1])
      const T = [(q[0] - a[0]) / len, (q[1] - a[1]) / len]
      for (; run < len; run += 45) {
        if (run < 4 || run > len - 4) continue
        const e = a[0] + T[0] * run
        const n = a[1] + T[1] * run
        if (inAuthored(e, n) || onRoad(e, n, 3, r)) continue
        const P = (s2: number, d: number): [number, number] => [e + T[0] * d - T[1] * s2, n + T[1] * d + T[0] * s2]
        poly([P(-2.7, -0.9), P(2.7, -0.9), P(2.7, 0.9), P(-2.7, 0.9)], C.yellow)
        for (const k of [-2.35, -1.15, 0.05, 1.25]) poly([P(k, -0.9), P(k + 0.55, -0.9), P(k + 1.1, 0.9), P(k + 0.55, 0.9)], '#3a3c3e')
      }
      run -= len
    }
  }
  // 길가 직각 주차 칸(roadStalls): 아스팔트 바닥 + 흰 칸 선
  for (const [e, n, de, dn] of roadStalls()) {
    const P = (s2: number, d: number): [number, number] => [e - dn * s2 + de * d, n + de * s2 + dn * d]
    poly([P(-1.27, -2.75), P(1.27, -2.75), P(1.27, 2.6), P(-1.27, 2.6)], C.asphaltLot)
    line(P(-1.25, -2.6), P(-1.25, 2.5), 0.12, 'rgba(228,227,221,0.75)')
    line(P(1.25, -2.6), P(1.25, 2.5), 0.12, 'rgba(228,227,221,0.75)')
  }
  // 현관 앞마당(계단·경사로 자리, 벽돌) — 129·128·127 현관 거리뷰
  for (const en of neighbourEntrances()) {
    const [pe, pn] = en.p
    const P = (s2: number, d: number): [number, number] => [pe + en.tan[0] * s2 + en.nrm[0] * d, pn + en.tan[1] * s2 + en.nrm[1] * d]
    poly([P(-3.2, 0), P(4.2, 0), P(4.2, 6.5), P(-3.2, 6.5)], C.brick)
  }
  // 131동 동쪽 ~ 학교 서쪽 비탈 수목대(위성 짙은 수관 ov-c18)
  enRect(-13, 10, -110, -66, C.plant)
  speckle(-13, 10, -110, -66, ['#4b5a3c', '#5a7044', '#486238', '#3f4d36'], ring ? 120 : 700, 0.5, 1.4)
  // 128·127동 남쪽 동서 길과 학교 담장 앞 주차 줄 바닥(위성·거리뷰 p128s-*)
  enRect(18, 100, -66, -60.5, C.asphalt)
  enRect(20, 97, -71.2, -66, C.asphaltLot)
  enRect(18, 100, -78, -71.2, C.plant)
  speckle(18, 100, -78, -71.2, ['#4b5a3c', '#5a7044', '#486238'], ring ? 150 : 900, 0.4, 1.1)
  // 125동 동쪽 주차장(일반지도: 두 줄 + 가운데 통로, 서쪽 수목대)
  enRect(69.6, 85, 24, 61, C.asphaltLot)
  enRect(60.5, 69.6, 24, 62, C.plant)
  speckle(60.5, 69.6, 24, 62, ['#4b5a3c', '#5a7044', '#486238'], ring ? 80 : 500, 0.4, 1.2)
  // 테니스장 북쪽: 코트 단 둘레 포장, 그 너머 120동 앞 길(일반지도 흰 띠 n 66.5~75, OSM 길과 이어짐)
  enRect(-16, 19, 60, 66.5, '#a7a39a')
  enRect(-27, 19, 66.5, 72, C.asphalt)
  // 119동 뒤 주차장 북쪽 지하주차장 경사로 바닥(아치 지붕 아래)
  enRect(-43, -16, 94.5, 100.5, C.ramp)

  // ── 북쪽: 우리 동 뒤 화단 → 자연석 옹벽 → 보도·2차로·보도 → 울타리 → 테니스장
  const UA = -90
  const UB = 130
  uvRect(UA, UB, 6.3, NR.wallTop, C.plant)
  speckle(UA, UB, 6.3, NR.wallTop, ['#4b5a3c', '#5a7044', '#545e44'], 1400, 0.4, 1.1, true)
  uvRect(UA, UB, NR.wallTop, NR.s0, C.rock)
  speckle(UA, UB, NR.wallTop, NR.s0, ['#5a5955', '#86847e', '#4c4b48', '#9a968e', '#4f5a40'], 3000, 0.4, 1.3, true)
  // 보도 색(거리뷰 2026-02): 축대 쪽은 짙은 회색 블록, 울타리 쪽은 붉은 갈색 벽돌
  uvRect(UA, UB, NR.s0, NR.c0, '#7d7870')
  uvRect(UA, UB, NR.c0, NR.c1, C.asphalt)
  uvRect(UA, UB, NR.c1, NR.s1, '#8c6e62')
  line(fromUV(UA, NR.mid - 0.13), fromUV(UB, NR.mid - 0.13), 0.12, C.yellow)
  line(fromUV(UA, NR.mid + 0.13), fromUV(UB, NR.mid + 0.13), 0.12, C.yellow)
  line(fromUV(UA, NR.c0 + 0.3), fromUV(UB, NR.c0 + 0.3), 0.12, C.white)
  line(fromUV(UA, NR.c1 - 0.3), fromUV(UB, NR.c1 - 0.3), 0.12, C.white)
  // 횡단보도·과속방지턱(거리뷰 2026-02: 우리 동 뒤 계단 앞 횡단보도, 노랑·흰 줄무늬 방지턱 — 자리 ±5m)
  for (const u0 of [-12, -86]) {
    uvRect(u0 - 2.6, u0 + 2.6, NR.c0 + 0.2, NR.c1 - 0.2, C.asphalt)
    for (let v = NR.c0 + 0.5; v < NR.c1 - 0.9; v += 0.95) uvRect(u0 - 2, u0 + 2, v, v + 0.5, 'rgba(228,227,221,0.9)')
  }
  for (const u0 of [-77, -46, 72]) {
    uvRect(u0 - 1.8, u0 + 1.8, NR.c0 + 0.15, NR.c1 - 0.15, C.yellow)
    for (let v = NR.c0 + 0.6; v < NR.c1 - 0.9; v += 1.5) uvRect(u0 - 1.8, u0 + 1.8, v, v + 0.7, 'rgba(228,227,221,0.9)')
  }
  // 돌 축대를 오르는 계단(거리뷰 2026-02: 강돌 옆벽 + 돌계단, 횡단보도 서쪽 — 자리 ±5m)
  uvRect(-26.9, -23.1, 8.2, NR.s0, '#8d8a80')
  uvRect(-26.2, -23.8, 8.2, NR.s0, '#a5a299')
  for (let v = 8.6; v < NR.s0; v += 0.45) line(fromUV(-26.2, v), fromUV(-23.8, v), 0.08, 'rgba(40,40,38,0.35)')
  // 경계석
  line(fromUV(UA, NR.c0), fromUV(UB, NR.c0), 0.18, '#b9b6ae')
  line(fromUV(UA, NR.c1), fromUV(UB, NR.c1), 0.18, '#b9b6ae')
  // 울타리 뒤 비탈 화단, 테니스장 단
  uvRect(UA, UB, NR.s1, 38, C.plant)
  speckle(UA, UB, NR.s1, 38, ['#4b5a3c', '#5a7044'], 900, 0.4, 1.0, true)
  // 테니스장(일반지도 2면 + 둘레, 거리뷰: 녹색 면·붉은 테두리)
  enRect(-14.6, 17.7, 38.1, 60, C.court)
  for (const [e0, e1] of [
    [-10.5, 2.2],
    [4.1, 17.2],
  ]) {
    enRect(e0 + 1.2, e1 - 1.2, 41.5, 58, C.courtIn)
    c.strokeStyle = C.white
    c.lineWidth = 0.1
    c.strokeRect(e0 + 1.2, 41.5, e1 - e0 - 2.4, 16.5)
    line([e0 + 1.2, 49.75], [e1 - 1.2, 49.75], 0.12, '#d0d0c8')
    line([(e0 + e1) / 2, 44], [(e0 + e1) / 2, 55.5], 0.08, C.white)
  }

  // ── 남쪽: 우리 동 앞 화단·보도 → 직각 주차 → 동서 길 → 경사로·놀이터 / 남쪽 길 / 128동 주차장
  uvRect(-24, 23, -7.2, -6.3, C.hedge)
  uvRect(-24, 23, -8.8, -7.2, C.brick)
  // 아스팔트: 주차줄 + 통로 + 동서 길(일반지도 흰 띠 n −16.8~−22.8)
  uvRect(-8.3, 21.9, -13.7, -8.8, C.asphalt)
  poly([fromUV(-24, -13.7), fromUV(23, -13.7), [23, -16.8], [-24, -16.8]], C.asphalt)
  enRect(-32, 67, -22.8, -16.8, C.asphalt)
  // 우리 동 서쪽 현관(129-2) 앞: 동서 길이 주차줄 서쪽부터 붉은 벽돌 블록 포장이고, 현관 쪽은 올리브 갈색 블록 앞마당(거리뷰 2026-02, 자리 ±3m)
  {
    const a = fromUV(-24, -8.8)
    const b = fromUV(-8.5, -8.8)
    const b2 = fromUV(-8.5, -13.7)
    poly([a, b, b2, [b2[0], -16.8], [a[0] - 1, -16.8]], C.block)
    // 붉은 벽돌 길은 주차줄 서쪽 끝에서 북서로 굽어 올라간다(선형은 OSM 단지 길, 거리뷰에서 왼쪽으로 굽는 모습 확인). 굽이 바깥은 블록 마당
    enRect(-32, -12, -22.8, -16.8, C.block)
    c.save()
    for (const [w, col] of [
      [6.2, '#b9b6ae'],
      [5.8, C.brickRed],
    ] as const) {
      c.strokeStyle = col
      c.lineWidth = w
      c.lineJoin = 'round'
      c.lineCap = 'butt'
      c.beginPath()
      c.moveTo(-28.6, -2.5)
      c.lineTo(-12.1, -16.1)
      c.lineTo(-8.5, -19.8)
      c.stroke()
    }
    c.restore()
    enRect(-12.5, -7.6, -22.8, -16.8, C.brickRed)
    // 길 건너 쉼터 마당: 블록 포장, 관목 화단, 둥근 벽돌 화단(나무 한 그루)
    enRect(-30, -10.5, -31.8, -22.8, C.block)
    enRect(-21.5, -13.5, -31.8, -27.6, C.plant)
    speckle(-21.5, -13.5, -31.8, -27.6, ['#4b5a3c', '#5a7044', '#486238'], ring ? 20 : 120, 0.4, 1.0)
    for (const [r, col] of [
      [1.75, C.planter],
      [1.3, '#6b6048'],
    ] as const) {
      c.fillStyle = col
      c.beginPath()
      c.arc(-17.5, -25.2, r, 0, Math.PI * 2)
      c.fill()
    }
  }
  // 126동 앞 보도
  enRect(21.4, 69, -16.8, -14.2, C.brick)
  // 경사로 앞 5칸 바닥, 경사로(지하주차장 입구)
  enRect(-6.7, 5.3, -24.9, -21.45, C.asphalt)
  enRect(-10.5, 5.9, -31.8, -25.8, C.ramp)
  // 남쪽으로 내려가는 길 + 서쪽으로 굽는 길
  enRect(9.4, 15.4, -57, -22.8, C.asphalt)
  enRect(-32, 15.4, -57, -51, C.asphalt)
  enRect(15.4, 18, -57, -22.8, C.brick)
  enRect(18, 19.5, -57, -24, C.hedge)
  // 경사로 남쪽 화단·숲, 작은 놀이터(sv-s-s·sv-s-w: 주황 미끄럼틀)
  enRect(-32, 8, -51, -31.8, C.plant)
  speckle(-32, 8, -51, -31.8, ['#4b5a3c', '#5a7044', '#486238'], 1200, 0.4, 1.2)
  enRect(-3, 7.5, -43, -33, C.rubber2)
  enRect(7.5, 9.4, -51, -31.8, C.hedge)
  // 우리 동 동쪽 숲 화단, 놀이터(일반지도 둥근 마당, 위성 청회색 바닥), 유리 쉼터 바닥
  enRect(22, 37, -3, 10.5, C.plant)
  speckle(22, 37, -3, 10.5, ['#4b5a3c', '#5a7044', '#486238'], 700, 0.4, 1.2)
  c.fillStyle = C.brick
  c.beginPath()
  c.ellipse(41, -3, 12, 9.5, 0, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = C.rubber
  c.beginPath()
  c.ellipse(41.5, -3.5, 9, 7, 0, 0, Math.PI * 2)
  c.fill()
  enRect(22.5, 29.5, -12.5, -10, '#9c9a94')
  // 128동 둘레: 현관 앞 보도·화단
  enRect(34.6, 37, -60, -24, C.brick)
  enRect(37, 39.5, -60, -24, C.plant)
  // 128동 주차장(일반지도: 둘레 길 + 가운데 섬)
  enRect(39.5, 74, -61, -19, C.asphaltLot)
  enRect(51.5, 60.5, -50, -40.5, C.plant)
  enRect(74, 78, -61, -24, C.plant)
  // 우리 동 앞 주차줄 바깥 황색 선(sv-s-n)
  line(fromUV(-8.3, -14.0), fromUV(21.9, -14.0), 0.12, C.yellow)
  // 황색 통로 경계선(sv-p-nw)
  for (const e of [44.7, 50.9, 60.3, 68.1]) line([e, -27], [e, -50], 0.12, C.yellow)

  // 주차칸 선·장애인칸
  for (const s of STALLS) {
    const w = s.w ?? 2.5
    const D = 5
    for (let i = 0; i < s.count; i++) {
      const a: [number, number] = [s.o[0] + s.row[0] * w * i, s.o[1] + s.row[1] * w * i]
      if (s.blue?.includes(i)) {
        poly(
          [
            a,
            [a[0] + s.row[0] * w, a[1] + s.row[1] * w],
            [a[0] + s.row[0] * w + s.depth[0] * D, a[1] + s.row[1] * w + s.depth[1] * D],
            [a[0] + s.depth[0] * D, a[1] + s.depth[1] * D],
          ],
          C.blue,
        )
      }
    }
    for (let i = 0; i <= s.count; i++) {
      const a: [number, number] = [s.o[0] + s.row[0] * w * i, s.o[1] + s.row[1] * w * i]
      line(a, [a[0] + s.depth[0] * D, a[1] + s.depth[1] * D], 0.13, C.white)
    }
    const end: [number, number] = [s.o[0] + s.row[0] * w * s.count, s.o[1] + s.row[1] * w * s.count]
    line([s.o[0] + s.depth[0] * D, s.o[1] + s.depth[1] * D], [end[0] + s.depth[0] * D, end[1] + s.depth[1] * D], 0.13, C.white)
  }

  // 건물 밑동 그늘 띠(접지감)
  for (const b of raw.buildings) {
    if (!b.polygon.some(([e, n]) => edgeDist(e, n) > -SKIRT)) continue
    for (const [w, a] of [
      [3.2, 0.07],
      [1.8, 0.09],
      [0.8, 0.12],
    ] as const) {
      c.strokeStyle = `rgba(20,20,18,${a})`
      c.lineWidth = w
      c.beginPath()
      b.polygon.forEach(([e, n], i) => (i ? c.lineTo(e, n) : c.moveTo(e, n)))
      c.closePath()
      c.stroke()
    }
  }

  // 나무 그림자(해 진방위 200°·고도 27° → 북북동으로 길게) + 나무 구덩이
  const sh = [Math.sin(THREE.MathUtils.degToRad(20)), Math.cos(THREE.MathUtils.degToRad(20))]
  const ang = Math.atan2(sh[1], sh[0])
  for (const [e, n, k, kind] of treeSpots()) {
    const L = (kind === 'pine' ? 9 : 7) * k
    line([e, n], [e + sh[0] * L * 0.75, n + sh[1] * L * 0.75], 0.3 * k, 'rgba(25,25,22,0.14)')
    // 잎 없는 가지 그림자는 옅고 성기게, 소나무는 짙게 — 가장자리가 번지도록 세 겹
    for (const [f, a] of [
      [1, 0.1],
      [0.75, 0.1],
      [0.5, 0.1],
    ]) {
      c.fillStyle = `rgba(20,22,18,${a})`
      c.beginPath()
      c.ellipse(e + sh[0] * L, n + sh[1] * L, 4 * k * f, 2.5 * k * f, ang, 0, Math.PI * 2)
      c.fill()
    }
    c.fillStyle = 'rgba(70,58,46,0.5)'
    c.fillRect(e - 0.7, n - 0.7, 1.4, 1.4)
  }

  if (ring) {
    // 학교 본동 뒤 띠(고리 테두리): 흙·관목 빛으로 — 옅은 포장이 비탈에 걸쳐 보이지 않게
    c.fillStyle = '#6d6857'
    c.fillRect(BB.e0, RING.n0 - RSKIRT, BB.e1 - BB.e0, RSKIRT + 1)
    // 고리 밖은 비운다(알파 0 — 숲 지형이 비친다), 그 위에 학교 운동장만 그린다
    const r0 = { e0: RING.e0 - RSKIRT, e1: RING.e1 + RSKIRT, n0: RING.n0 - RSKIRT, n1: RING.n1 + RSKIRT }
    c.clearRect(BB.e0, BB.n0, BB.e1 - BB.e0, r0.n0 - BB.n0)
    c.clearRect(r0.e1, r0.n0, BB.e1 - r0.e1, BB.n1 - r0.n0)
    // 초등학교 트랙(위성 sat-school: 붉은 트랙 + 청록 바닥, 서쪽 끝이 둥글다)
    const track = (e0: number, e1: number, n0: number, n1: number, col: string) => {
      const r = (n1 - n0) / 2
      c.fillStyle = col
      c.beginPath()
      c.moveTo(e1, n0)
      c.lineTo(e0 + r, n0)
      c.arc(e0 + r, n0 + r, r, -Math.PI / 2, Math.PI / 2, true)
      c.lineTo(e1, n1)
      c.closePath()
      c.fill()
    }
    track(31.4, 78.2, -146.8, -108.4, '#97594a')
    track(40.2, 77, -141, -117, '#3f7266')
    c.strokeStyle = 'rgba(235,235,225,0.5)'
    c.lineWidth = 0.15
    for (const k of [1.2, 2.4, 3.6]) {
      c.beginPath()
      c.moveTo(77.5, -141 - k)
      c.lineTo(40.2 + 12 - k * 0.2, -141 - k)
      c.stroke()
    }
    // 중학교 축구장(위성: 인조잔디 + 흰 선, 붉은 둘레)
    enRect(96.6, 143, -168.4, -133.6, '#8b4f3f')
    enRect(99, 140.5, -163, -136, '#3f7a4c')
    c.strokeStyle = C.white
    c.lineWidth = 0.2
    c.strokeRect(99.5, -162.5, 40.5, 26)
    line([119.75, -162.5], [119.75, -136.5], 0.2, C.white)
    c.beginPath()
    c.arc(119.75, -149.5, 4.5, 0, Math.PI * 2)
    c.stroke()
    c.strokeRect(99.5, -155, 8, 11)
    c.strokeRect(132, -155, 8, 11)
  }
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = anisotropy
  return t
}

/**
 * 지면 메시(1.5m 격자) — 옹벽·길 단차를 실제 높이로, 테두리는 바깥 지형과 같은 높이에서 투명하게 섞인다.
 * heightAt: 모델 x·z → 부드러운 지형 모델 y
 */
export function siteGeometry(heightAt: (x: number, z: number) => number, ring = false) {
  const OUT_ = ring ? ROUT : OUT
  const step = ring ? 2.5 : 1.5
  const drop = ring ? 0.08 : 0
  const nx = Math.round((OUT_.e1 - OUT_.e0) / step)
  const nz = Math.round((OUT_.n1 - OUT_.n0) / step)
  const pos: number[] = []
  const uv: number[] = []
  const hgt: number[] = []
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const e = OUT_.e0 + (i / nx) * (OUT_.e1 - OUT_.e0)
      const n = OUT_.n0 + (j / nz) * (OUT_.n1 - OUT_.n0)
      const [x, z] = localToModel(e, n)
      const base = heightAt(x, z)
      // 바깥 고리 밖(학교 운동장)은 낮추지 않은 지형 위에 얹는다
      const lift = ring ? 0.7 * (1 - smooth(ringDist(e, n), -4, 0)) : 0
      const y = elevationToY(designAbs(e, n, base - elevationToY(0))) - drop + lift
      pos.push(x, y, z)
      hgt.push(y)
      uv.push((e - OUT_.e0) / (OUT_.e1 - OUT_.e0), (n - OUT_.n0) / (OUT_.n1 - OUT_.n0))
    }
  }
  // 음영: 비탈이 해를 향하면 밝게(구운 값), 테두리는 알파 0 으로
  const col: number[] = []
  const H = (i: number, j: number) => hgt[Math.min(nz, Math.max(0, j)) * (nx + 1) + Math.min(nx, Math.max(0, i))]
  const p = (i: number, j: number) => {
    const k = (j * (nx + 1) + i) * 3
    return [pos[k], pos[k + 2]]
  }
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const [x0, z0] = p(Math.max(0, i - 1), j)
      const [x1, z1] = p(Math.min(nx, i + 1), j)
      const [x2, z2] = p(i, Math.max(0, j - 1))
      const [x3, z3] = p(i, Math.min(nz, j + 1))
      const a = new THREE.Vector3(x1 - x0, H(i + 1, j) - H(i - 1, j), z1 - z0)
      const b = new THREE.Vector3(x3 - x2, H(i, j + 1) - H(i, j - 1), z3 - z2)
      const nrm = b.cross(a).normalize()
      if (nrm.y < 0) nrm.negate()
      const k = 0.74 + 0.4 * Math.max(0, nrm.dot(SUN_DIR)) - 0.2 * (1 - nrm.y)
      const e = OUT_.e0 + (i / nx) * (OUT_.e1 - OUT_.e0)
      const n = OUT_.n0 + (j / nz) * (OUT_.n1 - OUT_.n0)
      col.push(k, k, k, ring ? Math.max(smooth(ringDist(e, n), -RSKIRT, -2), inYard(e, n) ? 1 : 0) : smooth(edgeDist(e, n), -SKIRT, -1))
    }
  }
  const idx: number[] = []
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i
      const b = a + 1
      const c2 = a + nx + 1
      const d = c2 + 1
      // 바깥 고리는 정밀 지면이 완전히 덮는 안쪽 칸을 비운다
      if (ring) {
        const e = OUT_.e0 + ((i + 0.5) / nx) * (OUT_.e1 - OUT_.e0)
        const n = OUT_.n0 + ((j + 0.5) / nz) * (OUT_.n1 - OUT_.n0)
        if (edgeDist(e, n) > step + 1) continue
        if (ringDist(e, n) < -RSKIRT - step && !inYard(e, n)) continue
      }
      idx.push(a, c2, b, b, c2, d)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4))
  g.setIndex(idx)
  // 윗면이 위를 보게(카메라에서 보이는 면) — 감기 방향 확인
  // (첫 삼각형의 법선 y — 정점 0 이 빈 칸에 있을 수 있어 삼각형으로 본다)
  const [i0, i1, i2] = [idx[0] * 3, idx[1] * 3, idx[2] * 3]
  const ux = pos[i1] - pos[i0]
  const uz = pos[i1 + 2] - pos[i0 + 2]
  const vx = pos[i2] - pos[i0]
  const vz = pos[i2 + 2] - pos[i0 + 2]
  if (uz * vx - ux * vz < 0) {
    for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]]
    g.setIndex(idx)
  }
  return g
}

/** 지면 위 높이(모델 y) — 차·나무·소품을 세울 때 */
/** 단지 지면 높이(모델 y) — 인자는 단지 좌표(동, 북) */
export function makeYAt(heightAt: (x: number, z: number) => number) {
  return (e: number, n: number) => {
    const [x, z] = localToModel(e, n)
    return elevationToY(designAbs(e, n, heightAt(x, z) - elevationToY(0)))
  }
}

/** 확인된 수관 자리 → 낙엽수(교차 평면)·소나무(입체) 인스턴스 자료 [x, y, z, 크기] */
export function siteTrees(heightAt: (x: number, z: number) => number) {
  const yAt = makeYAt(heightAt)
  const trees: number[] = []
  const pines: number[] = []
  for (const [e, n, k, kind] of treeSpots()) {
    const [x, z] = localToModel(e, n)
    ;(kind === 'pine' ? pines : trees).push(x, yAt(e, n), z, k)
  }
  return { trees, pines }
}

/** 옹벽 자연석(거리뷰 sv-n-s: 짙은 회색에 흰 결 있는 큰 돌) [x, y, z, 크기] */
export function siteRocks(heightAt: (x: number, z: number) => number) {
  const yAt = makeYAt(heightAt)
  const out: number[] = []
  let s = 7
  const r = () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
  for (let u = -70; u <= 112; u += 2.3) {
    for (const v0 of [11.6, 13.4, 15.0]) {
      if (r() < 0.25) continue
      const [e, n] = fromUV(u + r() * 1.5, v0 + (r() - 0.5) * 0.8)
      if (edgeDist(e, n) < 2) continue
      // 우리 동 바로 뒤(동 밑동이 옹벽 위에 있다)는 비탈만
      const [x, z] = localToModel(e, n)
      const k = 0.32 + 0.22 * r()
      // 축대 계단 자리는 비운다
      if (Math.abs(toUV(e, n)[0] + 25) < 2.6) continue
      out.push(x, yAt(e, n) - 0.5, z, k)
    }
  }
  return out
}
export const WALL_ROCK_COLORS = ['#66655f', '#76746e', '#5a5955', '#84827b', '#6e6c66']

/** 주차칸 안에만 차: 우리 동 둘레는 확인된 칸(STALLS), 이웃 동 쪽은 길가 전형 칸(roadStalls, 미확인). 빈칸은 장애인칸 위주로 남긴다 — 점유율은 유추 [x, y, z, 회전, 색 난수] */
export function siteCars(heightAt: (x: number, z: number) => number) {
  const yAt = makeYAt(heightAt)
  const out: number[] = []
  let s = 11
  const r = () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
  for (const st of STALLS) {
    const w = st.w ?? 2.5
    for (let i = 0; i < st.count; i++) {
      const occ = r()
      const col = r()
      if (occ > (st.blue?.includes(i) ? 0.3 : 0.82)) continue
      const e = st.o[0] + st.row[0] * w * (i + 0.5) + st.depth[0] * 2.55
      const n = st.o[1] + st.row[1] * w * (i + 0.5) + st.depth[1] * 2.55
      const [x, z] = localToModel(e, n)
      const [x2, z2] = localToModel(e + st.depth[0], n + st.depth[1])
      out.push(x, yAt(e, n) + 0.02, z, Math.atan2(-(z2 - z), x2 - x), col)
    }
  }
  // 길가 주차(전형 배치) — 머리를 안쪽으로 한 차와 뒤로 댄 차가 섞인다
  for (const [e, n, de, dn] of roadStalls()) {
    const occ = r()
    const col = r()
    if (occ > 0.78) continue
    const flip = r() < 0.35 ? -1 : 1
    const [x, z] = localToModel(e, n)
    const [x2, z2] = localToModel(e + de * flip, n + dn * flip)
    out.push(x, yAt(e, n) + 0.02, z, Math.atan2(-(z2 - z), x2 - x), col)
  }
  return out
}

/**
 * 소품(한 메시, 정점 색): 지하주차장 경사로 아치 캐노피, 유리 지붕 쉼터, 놀이터 기구 2곳, 북쪽 길 목재 울타리.
 * 위치·형태는 지도·위성·거리뷰로 확인, 놀이기구의 세부 배치는 거리뷰 인상으로 유추.
 */
export function siteProps(heightAt: (x: number, z: number) => number) {
  const yAt = makeYAt(heightAt)
  const pos: number[] = []
  const col: number[] = []
  const tmp = new THREE.Color()
  const sunK = (nx: number, ny: number, nz: number) => 0.62 + 0.5 * Math.max(0, nx * SUN_DIR.x + ny * SUN_DIR.y + nz * SUN_DIR.z)
  const tri = (a: number[], b: number[], c2: number[], hex: string, k?: number) => {
    const ab = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    const ac = new THREE.Vector3(c2[0] - a[0], c2[1] - a[1], c2[2] - a[2])
    const nrm = ab.cross(ac).normalize()
    const kk = k ?? sunK(Math.abs(nrm.x) * Math.sign(nrm.x), Math.abs(nrm.y), nrm.z)
    tmp.set(hex).multiplyScalar(kk)
    // 양면: 두 감기 방향 모두
    for (const v of [a, b, c2, a, c2, b]) {
      pos.push(v[0], v[1], v[2])
      col.push(tmp.r, tmp.g, tmp.b)
    }
  }
  const M = (e: number, n: number, y: number) => {
    const [x, z] = localToModel(e, n)
    return [x, y, z]
  }
  const quad = (a: number[], b: number[], c2: number[], d: number[], hex: string, k?: number) => {
    tri(a, b, c2, hex, k)
    tri(a, c2, d, hex, k)
  }
  /** e·n 축 상자(바닥 높이 y0) */
  const box = (e0: number, e1: number, n0: number, n1: number, y0: number, h: number, hex: string) => {
    const y1 = y0 + h
    const P = (e: number, n: number, y: number) => M(e, n, y)
    quad(P(e0, n0, y1), P(e1, n0, y1), P(e1, n1, y1), P(e0, n1, y1), hex)
    quad(P(e0, n0, y0), P(e1, n0, y0), P(e1, n0, y1), P(e0, n0, y1), hex)
    quad(P(e0, n1, y0), P(e1, n1, y0), P(e1, n1, y1), P(e0, n1, y1), hex)
    quad(P(e0, n0, y0), P(e0, n1, y0), P(e0, n1, y1), P(e0, n0, y1), hex)
    quad(P(e1, n0, y0), P(e1, n1, y0), P(e1, n1, y1), P(e1, n0, y1), hex)
  }

  // 1) 지하주차장 경사로 아치(일반지도 점선 e −10.5~5.9, n −25.8~−31.8; 거리뷰 nv-2·rv-1·sv-s-w)
  //    + 119동 뒤 주차장 북쪽의 같은 모양 아치(거리뷰 2026-02: 주차줄 바로 북쪽에 동서로 길게, OSM 고리 길 안쪽 — 자리 ±4m)
  for (const [e0, e1, nc] of [
    [-10.5, 5.9, -28.8],
    [-43, -16, 97.5],
  ]) {
    const half = 3.0
    // 땅이 기운 곳(북쪽 아치)은 양 끝 높이를 이어 기울인다
    const yA = yAt(e0, nc)
    const yB = yAt(e1, nc)
    const ybAt = (e: number) => yA + ((yB - yA) * (e - e0)) / (e1 - e0)
    const yb = yB
    const wall = 1.2
    const rise = 2.6
    const seg = 10
    const shell = '#9fb0b9'
    const rib = '#3e4348'
    // 옆 콘크리트 벽
    for (let e = e0; e < e1 - 0.01; e += 1.6)
      for (const s of [-1, 1]) box(e, Math.min(e1, e + 1.6), nc + s * half - 0.15, nc + s * half + 0.15, Math.min(ybAt(e), ybAt(Math.min(e1, e + 1.6))) - 0.3, wall + 0.3 + Math.abs(yB - yA) * (1.6 / (e1 - e0)), '#d5d3cc')
    const arc = (t: number) => {
      const a = Math.PI * t
      return [-Math.cos(a) * half, wall + Math.sin(a) * rise]
    }
    for (let i = 0; i < seg; i++) {
      const [d0, h0] = arc(i / seg)
      const [d1, h1] = arc((i + 1) / seg)
      // 판: 1.6m 마다 짙은 늑골
      for (let e = e0; e < e1 - 0.01; e += 1.6) {
        const ea = e + 0.12
        const eb = Math.min(e1, e + 1.6)
        const ya = ybAt(ea)
        const yc = ybAt(eb)
        quad(M(ea, nc + d0, ya + h0), M(eb, nc + d0, yc + h0), M(eb, nc + d1, yc + h1), M(ea, nc + d1, ya + h1), shell, 0.95 + 0.1 * (i / seg))
        quad(M(e, nc + d0, ya + h0 + 0.03), M(e + 0.12, nc + d0, ya + h0 + 0.03), M(e + 0.12, nc + d1, ya + h1 + 0.03), M(e, nc + d1, ya + h1 + 0.03), rib, 1)
      }
    }
    // 입구 쪽 노란·검정 높이 제한 띠
    box(e1 - 0.15, e1, nc - half, nc + half, yb + 2.4, 0.3, '#c9a43a')
  }

  // 2) 놀이터 옆 유리 지붕 쉼터(위성 줄무늬 지붕 e 22.5~29.5, sv-s-n)
  {
    const y = yAt(26, -11.2)
    for (const [e, n] of [
      [22.7, -10.2],
      [29.3, -10.2],
      [22.7, -12.3],
      [29.3, -12.3],
    ])
      box(e - 0.06, e + 0.06, n - 0.06, n + 0.06, y, 2.5, '#5d6166')
    box(22.5, 29.5, -12.5, -10, y + 2.5, 0.08, '#b7c3c6')
    box(22.6, 29.4, -10.12, -10.05, y + 0.4, 1.9, '#9fb2b6')
  }

  /** 모임지붕(사각뿔): 처마 사각형 e0~e1·n0~n1, 처마 높이 y, 꼭대기 높이 yt */
  const hip = (e0: number, e1: number, n0: number, n1: number, y: number, yt: number, hex: string) => {
    const top = M((e0 + e1) / 2, (n0 + n1) / 2, yt)
    tri(M(e0, n0, y), M(e1, n0, y), top, hex)
    tri(M(e1, n0, y), M(e1, n1, y), top, hex)
    tri(M(e1, n1, y), M(e0, n1, y), top, hex)
    tri(M(e0, n1, y), M(e0, n0, y), top, hex)
  }
  /** 놀이 탑: 네 기둥 + 발판 + 난간 + 모임지붕 */
  const tower = (e: number, n: number, y: number, deck: number, roof: string) => {
    for (const [de, dn] of [
      [-0.8, -0.8],
      [0.8, -0.8],
      [-0.8, 0.8],
      [0.8, 0.8],
    ])
      box(e + de - 0.07, e + de + 0.07, n + dn - 0.07, n + dn + 0.07, y, deck + 2.1, '#d8d2c4')
    box(e - 0.9, e + 0.9, n - 0.9, n + 0.9, y + deck - 0.12, 0.12, '#8a6a4c')
    box(e - 0.9, e + 0.9, n - 0.9, n - 0.84, y + deck, 0.75, '#3b78b8')
    box(e - 0.9, e + 0.9, n + 0.84, n + 0.9, y + deck, 0.75, '#3b78b8')
    hip(e - 1.05, e + 1.05, n - 1.05, n + 1.05, y + deck + 2.1, y + deck + 3.0, roof)
  }
  // 3) 놀이터 기구(sv-s-n·sv-s-e: 초록 지붕 탑, 노란 관 미끄럼틀, 목재 퍼걸러 — 개수·배치는 거리뷰 인상으로 유추)
  {
    const y = yAt(41, -3)
    tower(40.2, -3, y, 1.6, '#3f8a56')
    tower(43.6, -0.4, y, 1.2, '#c6463a')
    // 두 탑 사이 출렁다리
    box(41.1, 42.8, -2.2, -1.2, y + 1.3, 0.1, '#8a6a4c')
    // 노란 관 미끄럼틀: 초록 탑에서 남쪽으로 휘어 내려온다
    const seg: [number, number, number][] = [
      [40.2, -4.3, 1.5],
      [40.6, -5.5, 1.2],
      [41.5, -6.4, 0.9],
      [42.7, -6.9, 0.6],
      [44.0, -7.0, 0.35],
      [45.2, -6.8, 0.15],
    ]
    for (const [e, n, h] of seg) box(e - 0.5, e + 0.5, n - 0.5, n + 0.5, y + h, 0.85, '#e2b43a')
    // 짧은 미끄럼판(빨간 탑 동쪽), 오르는 그물(청색)
    box(44.5, 47, 0.0, 0.9, y + 0.2, 0.6, '#e07a34')
    box(36.8, 39.3, -3.5, -2.5, y + 0.1, 1.3, '#3b78b8')
    // 그네(A자 틀 + 가로대 + 의자 둘)
    for (const n of [1.5, 4.7]) {
      box(33.2, 33.4, n - 0.1, n + 0.1, y, 2.4, '#c6463a')
      box(36.6, 36.8, n - 0.1, n + 0.1, y, 2.4, '#c6463a')
    }
    box(33.2, 36.8, 1.4, 1.6, y + 2.3, 0.12, '#c6463a')
    box(33.2, 36.8, 4.6, 4.8, y + 2.3, 0.12, '#c6463a')
    box(33.3, 36.7, 1.45, 4.75, y + 2.38, 0.06, '#c6463a')
    box(34.2, 34.8, 2.5, 3.0, y + 0.45, 0.06, '#2d2f33')
    box(35.2, 35.8, 2.5, 3.0, y + 0.45, 0.06, '#2d2f33')
    // 목재 퍼걸러 + 벤치
    for (const [e, n] of [
      [46, -8],
      [49.5, -8],
      [46, -10.6],
      [49.5, -10.6],
    ])
      box(e - 0.12, e + 0.12, n - 0.12, n + 0.12, y, 2.6, '#c8a878')
    for (let e = 45.8; e <= 49.7; e += 0.55) box(e, e + 0.14, -10.9, -7.7, y + 2.6, 0.18, '#b8936a')
    box(45.7, 49.8, -8.15, -7.85, y + 2.5, 0.12, '#a3805c')
    box(45.7, 49.8, -10.75, -10.45, y + 2.5, 0.12, '#a3805c')
    box(46.3, 49.2, -10.4, -9.9, y + 0.42, 0.06, '#9b7b5a')
  }
  // 경사로 남쪽 작은 놀이터(sv-s-s·sv-s-w: 주황 미끄럼틀)
  {
    const y = yAt(2, -38)
    box(0.5, 2.7, -38.8, -36.6, y, 1.8, '#d9d2c4')
    box(0.6, 2.6, -38.7, -36.7, y + 1.8, 0.9, '#d8692e')
    box(2.7, 5.6, -38.2, -37.2, y + 0.3, 0.7, '#e07a34')
  }

  // 5) 128동 동쪽 현관(sv-p-nw: 장애인칸 바로 서쪽, 박공 캐노피·계단 3단·난간 달린 경사로 — 위치 ±2m)
  {
    const y = yAt(35.5, -32.5)
    const e0 = 34.6
    const e1 = 36.6
    const n0 = -34.6
    const n1 = -30.4
    for (const [e, n] of [
      [e1 - 0.1, n0 + 0.1],
      [e1 - 0.1, n1 - 0.1],
    ])
      box(e - 0.08, e + 0.08, n - 0.08, n + 0.08, y, 2.9, '#d9d6cf')
    const ridge = y + 3.5
    const eave = y + 2.9
    const nm = (n0 + n1) / 2
    quad(M(e0, n0, eave), M(e1 + 0.2, n0, eave), M(e1 + 0.2, nm, ridge), M(e0, nm, ridge), '#8a8f94')
    quad(M(e0, nm, ridge), M(e1 + 0.2, nm, ridge), M(e1 + 0.2, n1, eave), M(e0, n1, eave), '#8a8f94')
    tri(M(e1 + 0.2, n0, eave), M(e1 + 0.2, n1, eave), M(e1 + 0.2, nm, ridge), '#e8e5de')
    box(e0, e1, n0, n1, y - 0.3, 0.3, '#b8b4ab')
    box(e1, e1 + 0.6, n0, n1, y - 0.45, 0.3, '#c2beb5')
    // 경사로(북쪽으로 내려감) + 흰 난간
    box(e0 + 0.2, e1 + 1.2, n1, n1 + 4.5, y - 0.35, 0.3, '#c9c5bc')
    box(e1 + 1.1, e1 + 1.25, n1, n1 + 4.5, y, 0.9, '#e6e4de')
  }

  /** 벽 기준 상자: 벽 위 점 P, 벽 방향 T, 바깥 법선 N — s 는 벽을 따라, d 는 벽에서 바깥으로(m) */
  const obox = (P: readonly [number, number], T: readonly [number, number], N: readonly [number, number], s0: number, s1: number, d0: number, d1: number, y0: number, y1: number, hex: string) => {
    const Q = (s2: number, d: number, y: number) => M(P[0] + T[0] * s2 + N[0] * d, P[1] + T[1] * s2 + N[1] * d, y)
    quad(Q(s0, d0, y1), Q(s1, d0, y1), Q(s1, d1, y1), Q(s0, d1, y1), hex)
    quad(Q(s0, d1, y0), Q(s1, d1, y0), Q(s1, d1, y1), Q(s0, d1, y1), hex)
    quad(Q(s0, d0, y0), Q(s0, d1, y0), Q(s0, d1, y1), Q(s0, d0, y1), hex)
    quad(Q(s1, d0, y0), Q(s1, d1, y0), Q(s1, d1, y1), Q(s1, d0, y1), hex)
  }
  // 6) 이웃 동 현관 — 129·128·127동 거리뷰의 모양 그대로: 유리문, 문 옆 흰 기둥, 평지붕 캐노피 + 앞쪽 박공 머리,
  //    3단 계단, 흰 난간벽 경사로. 현관 면이 확인되지 않은 동은 전형 적용(미확인, ENTRANCE_FACE 참고)
  for (const en of neighbourEntrances()) {
    const P = en.p
    const T = en.tan
    const N = en.nrm
    const g = yAt(P[0] + N[0] * 4, P[1] + N[1] * 4)
    const Q = (s2: number, d: number, y: number) => M(P[0] + T[0] * s2 + N[0] * d, P[1] + T[1] * s2 + N[1] * d, y)
    // 바닥 단·계단
    obox(P, T, N, -2.4, 2.4, -0.2, 2.0, g - 0.6, g + 0.45, '#c4c0b7')
    obox(P, T, N, -1.6, 1.6, 2.0, 2.35, g - 0.6, g + 0.3, '#bdb9b0')
    obox(P, T, N, -1.6, 1.6, 2.35, 2.7, g - 0.6, g + 0.15, '#b6b2a9')
    // 유리문(짙은 틀)과 양옆 흰 기둥
    quad(Q(-1.3, 0.06, g + 0.45), Q(1.3, 0.06, g + 0.45), Q(1.3, 0.06, g + 2.75), Q(-1.3, 0.06, g + 2.75), '#2c3236', 1)
    obox(P, T, N, -2.2, -1.75, 0, 0.35, g + 0.45, g + 2.95, '#e4e1da')
    obox(P, T, N, 1.75, 2.2, 0, 0.35, g + 0.45, g + 2.95, '#e4e1da')
    // 캐노피 판 + 박공 머리(앞면 삼각형, 양쪽 경사 지붕)
    const y0 = g + 2.95
    const y1 = g + 3.2
    obox(P, T, N, -2.5, 2.5, 0, 2.1, y0, y1, '#dedbd4')
    const yr = y1 + 0.85
    tri(Q(-2.5, 2.1, y1), Q(2.5, 2.1, y1), Q(0, 2.1, yr), '#ebe8e1')
    quad(Q(-2.6, 2.2, y1), Q(0, 2.2, yr), Q(0, 0, yr), Q(-2.6, 0, y1), '#8e9296')
    quad(Q(0, 2.2, yr), Q(2.6, 2.2, y1), Q(2.6, 0, y1), Q(0, 0, yr), '#8e9296')
    // 경사로(+s 쪽, 벽을 따라 내려간다) + 흰 난간벽
    const rs = 2.6
    quad(Q(rs, 0.2, g + 0.45), Q(rs + 1.3, 0.2, g + 0.45), Q(rs + 1.3, 0.2 + 1.3, g + 0.4), Q(rs, 0.2 + 1.3, g + 0.4), '#cfcbc2')
    obox(P, T, N, rs + 1.3, rs + 6.5, 0.2, 1.5, g - 0.4, g + 0.3, '#cfcbc2')
    obox(P, T, N, rs + 1.3, rs + 6.5, 1.5, 1.65, g - 0.4, g + 1.1, '#e6e3dc')
  }
  // 7) 128동 주차장 남쪽 출구 옆 경비실(거리뷰 p128lot-180: 흰 벽, 띠창, 진회색 모임지붕 — 위치 ±3m)
  {
    const y = yAt(70.2, -55.8)
    box(68.4, 72, -57.6, -54, y, 2.7, '#e8e6df')
    box(68.3, 72.1, -57.7, -53.9, y + 1.1, 1.0, '#41505a')
    box(68.2, 72.2, -57.8, -53.8, y + 2.7, 0.15, '#d6d3cc')
    hip(67.9, 72.5, -58.1, -53.5, y + 2.85, y + 3.9, '#4d5156')
  }
  // 7-2) 우리 동 현관 앞길 건너 경비실·둥근 화단 턱·목재 퍼걸러(거리뷰 2026-02: 흰 벽·띠창·진회색 지붕, 붉은 갈색 퍼걸러 — 위치 ±3m)
  {
    const y = yAt(-9.5, -24.2)
    box(-11.3, -7.9, -25.5, -23.1, y, 2.6, '#e8e6df')
    box(-11.4, -7.8, -25.6, -23.0, y + 1.0, 1.0, '#41505a')
    hip(-11.9, -7.3, -26.1, -22.9, y + 2.6, y + 3.5, '#4d5156')
    // 둥근 화단 턱(팔각으로 어림)
    const yp = yAt(-17.5, -25.2)
    for (let k = 0; k < 8; k++) {
      const a0 = (k / 8) * Math.PI * 2
      const a1 = ((k + 1) / 8) * Math.PI * 2
      const T: [number, number] = [Math.cos((a0 + a1) / 2 + Math.PI / 2), Math.sin((a0 + a1) / 2 + Math.PI / 2)]
      const N: [number, number] = [Math.cos((a0 + a1) / 2), Math.sin((a0 + a1) / 2)]
      obox([-17.5, -25.2], T, N, -0.7, 0.7, 1.3, 1.7, yp - 0.2, yp + 0.45, '#8c6a58')
    }
    // 퍼걸러: 기둥 넷 + 서까래
    const yg = yAt(-25.5, -26.5)
    for (const [e, n] of [
      [-27.5, -28],
      [-23.5, -28],
      [-27.5, -25],
      [-23.5, -25],
    ])
      box(e - 0.12, e + 0.12, n - 0.12, n + 0.12, yg, 2.5, '#8a4f3e')
    for (let e = -27.7; e <= -23.3; e += 0.55) box(e, e + 0.14, -28.3, -24.7, yg + 2.5, 0.16, '#8a4f3e')
    box(-27.8, -23.2, -28.15, -27.85, yg + 2.4, 0.12, '#7a4435')
    box(-27.8, -23.2, -25.15, -24.85, yg + 2.4, 0.12, '#7a4435')
  }
  // 8) 경사로 캐노피 양옆 생울타리(위성 짙은 띠 — 높이는 유추)
  {
    const yb = yAt(-2, -28.8)
    box(-7.2, 5.9, -25.6, -24.9, yb - 0.3, 1.2, '#46553a')
    box(-10.5, 5.9, -32.7, -32.0, yb - 0.3, 1.2, '#46553a')
  }

  // 9) 이웃 동 둘레 화단 가장자리 생울타리(거리뷰 128·127동 앞: 허리 높이 관목 띠가 보도와 화단을 가른다 — 자리는 전형 적용)
  {
    const boxes = stallBoxes(2)
    const parked = roadStalls()
    const apts = aptsInRing()
    for (const b of apts) {
      if (b.name === '129') continue
      const ce = b.pts.reduce((q, v) => q + v[0], 0) / b.pts.length
      const cn = b.pts.reduce((q, v) => q + v[1], 0) / b.pts.length
      for (let i = 0; i < b.pts.length; i++) {
        const a = b.pts[i]
        const q = b.pts[(i + 1) % b.pts.length]
        const len = Math.hypot(q[0] - a[0], q[1] - a[1])
        if (len < 9) continue
        const T: [number, number] = [(q[0] - a[0]) / len, (q[1] - a[1]) / len]
        let N: [number, number] = [T[1], -T[0]]
        if (((a[0] + q[0]) / 2 - ce) * N[0] + ((a[1] + q[1]) / 2 - cn) * N[1] < 0) N = [-N[0], -N[1]]
        for (let d = -2; d < len + 2; d += 2) {
          const e = a[0] + T[0] * (d + 1) + N[0] * 4.6
          const n = a[1] + T[1] * (d + 1) + N[1] * 4.6
          if (inAuthored(e, n) || ringDist(e, n) < 3 || inYard(e, n) || onRoad(e, n, 0.8)) continue
          if (boxes.some(([e0, e1, n0, n1]) => e > e0 && e < e1 && n > n0 && n < n1)) continue
          if (parked.some((p) => Math.hypot(e - p[0], n - p[1]) < 3.4)) continue
          if (apts.some((o) => (o !== b ? inPoly(e, n, o.pts, 3) : inPoly(e, n, o.pts, 1.2)))) continue
          // 손으로 그린 북쪽 길 띠(돌 축대 ~ 바깥 보도)에는 세우지 않는다
          const [hu, hv] = toUV(e, n)
          if (hu > -90 && hu < 130 && hv > NR.wallTop - 0.5 && hv < NR.s1 + 0.5) continue
          if (neighbourEntrances().some((en) => Math.hypot(e - en.p[0], n - en.p[1]) < 6.5)) continue
          const y = yAt(e, n)
          obox(a, T, N, d, d + 2, 4.2, 5.0, y - 0.3, y + 0.85, d % 4 === 0 ? '#3f5a36' : '#456238')
        }
      }
    }
  }

  // 4) 북쪽 길 바깥 보도의 목재 울타리(sv-n-n·sv-n-e·sv-n-w: 높이 1.25m, 기둥 + 가로대)
  {
    const v = NR.s1 - 0.1
    for (let u = -80; u < 120; u += 2) {
      const [ea, na] = fromUV(u, v)
      const [eb, nb] = fromUV(u + 2, v)
      if (edgeDist(ea, na) < 0 || edgeDist(eb, nb) < 0) continue
      const ya = yAt(ea, na)
      const yb = yAt(eb, nb)
      // 아래 절반은 옅은 격자, 위 절반은 갈색 가로 널(거리뷰 2026-02)
      quad(M(ea, na, ya + 0.15), M(eb, nb, yb + 0.15), M(eb, nb, yb + 0.72), M(ea, na, ya + 0.72), '#a9a67e')
      quad(M(ea, na, ya + 0.72), M(eb, nb, yb + 0.72), M(eb, nb, yb + 1.25), M(ea, na, ya + 1.25), '#6a4a3a')
      const [ep, np] = fromUV(u + 0.1, v - 0.08)
      box(ep - 0.07, ep + 0.07, np - 0.07, np + 0.07, ya, 1.35, '#2e2b29')
    }
  }

  // 10) 테니스장 그물 울타리(거리뷰 2026-02: 북쪽에서 짙은 초록 그물 울타리, 높이 3.5m쯤. 그물은 비쳐 보여 기둥·가로대만 세운다 — 북쪽 변만 확인, 동·서 변은 유추. 남쪽 변은 길에서 보이지 않아 두지 않는다)
  {
    // 코트 바닥이 동쪽으로 1.4m쯤 내려가므로 기둥·가로대 높이를 자리마다 잡는다
    const H = 3.5
    const G = '#2f5a48'
    const E0 = -14.6
    const E1 = 17.7
    const N0 = 38.1
    const N1 = 60
    const step = (E1 - E0) / 11
    for (let i = 0; i <= 11; i++) {
      const e = E0 + step * i
      const ya = yAt(e, N1)
      box(e - 0.05, e + 0.05, N1 - 0.05, N1 + 0.05, ya, H, G)
      if (i === 11) break
      const yb = yAt(e + step, N1)
      for (const h of [0.1, H / 2, H - 0.06]) quad(M(e, N1, ya + h), M(e + step, N1, yb + h), M(e + step, N1, yb + h + 0.06), M(e, N1, ya + h + 0.06), G)
    }
    for (const e of [E0, E1]) {
      const y = yAt(e, 49)
      for (let i = 0; i < 7; i++) {
        const n = N0 + ((N1 - N0) / 7) * i
        box(e - 0.05, e + 0.05, n - 0.05, n + 0.05, y, H, G)
      }
      for (const h of [0.1, H / 2, H - 0.06]) box(e - 0.03, e + 0.03, N0, N1, y + h, 0.06, G)
    }
  }

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  return g
}

/**
 * 겨울 낙엽수 아틀라스(왼쪽 = 옆에서 본 가지, 오른쪽 = 위에서 본 가지). 알파로 가지 사이가 비친다.
 */
export function branchTexture(anisotropy: number) {
  const S = 256
  const cv = document.createElement('canvas')
  cv.width = S * 2
  cv.height = S
  const c = cv.getContext('2d')!
  let seed = 3
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  c.lineCap = 'round'
  const branch = (x: number, y: number, ang: number, len: number, w: number, depth: number, spread: number) => {
    const x2 = x + Math.cos(ang) * len
    const y2 = y + Math.sin(ang) * len
    const l = 70 + (5 - depth) * 10
    c.strokeStyle = `rgb(${l + 18},${l + 6},${l - 4})`
    c.lineWidth = w
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(x2, y2)
    c.stroke()
    if (depth <= 0) return
    const kids = depth > 2 ? 2 : 3
    for (let i = 0; i < kids; i++) {
      branch(x2, y2, ang + (rnd() - 0.5) * spread, len * (0.62 + 0.2 * rnd()), Math.max(0.8, w * 0.62), depth - 1, spread)
    }
  }
  // 옆 모습: 줄기 → 꽃병 모양 수관
  branch(S / 2, S, -Math.PI / 2, S * 0.3, 11, 6, 1.1)
  // 위 모습: 가운데서 사방으로
  for (let i = 0; i < 8; i++) branch(S * 1.5, S / 2, (i / 8) * Math.PI * 2 + rnd() * 0.4, S * 0.17, 8, 5, 1.0)
  // 잔가지 점(알파 테스트에 남을 만큼 진하게)
  for (let i = 0; i < 3200; i++) {
    const top = i % 2 === 0
    const a = rnd() * Math.PI * 2
    const r = Math.sqrt(rnd()) * S * 0.46
    const x = top ? S * 1.5 + Math.cos(a) * r : S / 2 + Math.cos(a) * r * 0.95
    const y = top ? S / 2 + Math.sin(a) * r : S * 0.42 + Math.sin(a) * r * 0.75
    const l = 90 + rnd() * 40
    c.fillStyle = `rgb(${l + 14},${l},${l - 10})`
    c.fillRect(x, y, 2, 2)
  }
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = anisotropy
  return t
}

/** 낙엽수 = 교차 세로 평면 2장(옆 가지) + 수관 높이의 가로 평면 1장(위에서 본 가지). 키 8m·폭 7m */
export function branchTreeGeometry() {
  const Hh = 8
  const Wd = 7
  const pos: number[] = []
  const uv: number[] = []
  const col: number[] = []
  const push = (p: number[][], t: number[][], k: number) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...p[i])
      uv.push(...t[i])
      col.push(k, k, k)
    }
  }
  for (const a of [0, Math.PI / 2]) {
    const dx = (Math.cos(a) * Wd) / 2
    const dz = (Math.sin(a) * Wd) / 2
    push(
      [
        [-dx, 0, -dz],
        [dx, 0, dz],
        [dx, Hh, dz],
        [-dx, Hh, -dz],
      ],
      [
        [0, 0],
        [0.5, 0],
        [0.5, 1],
        [0, 1],
      ],
      a === 0 ? 0.95 : 0.8,
    )
  }
  const y = Hh * 0.62
  const r = Wd * 0.48
  push(
    [
      [-r, y, -r],
      [r, y, -r],
      [r, y, r],
      [-r, y, r],
    ],
    [
      [0.5, 0],
      [1, 0],
      [1, 1],
      [0.5, 1],
    ],
    1.05,
  )
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  return g
}
