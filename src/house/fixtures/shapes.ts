import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  B1_BASIN,
  B1_BASIN_TOP,
  B1_SHOWER_X,
  B1_TOILET,
  B1_TUB,
  B2_BASIN,
  B2_BASIN_TOP,
  B2_TOILET,
  COUNTER_TOP,
  DRESS_RODS,
  KITCHEN_FAUCET,
  SINK,
} from './layout'

/**
 * 곡면이 필요한 기기(양변기·세면기·욕조·수전·옷봉 등)를 three 지오메트리로 만들고 재질별로 합친다.
 * 부품은 로컬 좌표(m, +Z = 벽에서 앞쪽, +Y = 위)로 만든 뒤 배치 행렬로 옮긴다.
 */

type V3 = [number, number, number]
type Dir = 'n' | 's' | 'e' | 'w'

const ROT: Record<Dir, number> = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 }

/** 평면 mm 위치 + 바라보는 방향 → 배치 행렬 */
function at(x: number, y: number, z: number, dir: Dir) {
  return new THREE.Matrix4().makeRotationY(ROT[dir]).setPosition(x / 1000, z / 1000, y / 1000)
}

const UP = new THREE.Vector3(0, 1, 0)

/** 두 점을 잇는 원기둥 */
function rod(r: number, a: V3, b: V3, seg = 14) {
  const va = new THREE.Vector3(...a)
  const d = new THREE.Vector3(...b).sub(va)
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize()))
  g.translate(va.x + d.x / 2, va.y + d.y / 2, va.z + d.z / 2)
  return g
}

function ball(r: number, p: V3) {
  return new THREE.SphereGeometry(r, 12, 8).translate(...p)
}

/** 아래에서 위로 압출(평면 shape 좌표: x, -z). 높이 h, 모서리 둥글기 b */
function extrude(shape: THREE.Shape, h: number, b: number, curve = 20) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(h - 2 * b, 0.001),
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 3,
    curveSegments: curve,
  })
  g.rotateX(-Math.PI / 2)
  g.translate(0, b, 0)
  return g
}

function warp(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => V3) {
  const p = g.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = fn(p.getX(i), p.getY(i), p.getZ(i))
    p.setXYZ(i, x, y, z)
  }
  p.needsUpdate = true
  return g
}

/** 안쪽에서 보이도록 면 방향·법선 뒤집기 */
function flip(src: THREE.BufferGeometry) {
  const g = src.index ? src.toNonIndexed() : src
  for (const name of Object.keys(g.attributes)) {
    const a = g.attributes[name] as THREE.BufferAttribute
    for (let t = 0; t < a.count; t += 3) {
      for (let k = 0; k < a.itemSize; k++) {
        const v1 = a.array[(t + 1) * a.itemSize + k]
        a.array[(t + 1) * a.itemSize + k] = a.array[(t + 2) * a.itemSize + k]
        a.array[(t + 2) * a.itemSize + k] = v1
      }
    }
  }
  const n = g.attributes.normal as THREE.BufferAttribute
  for (let i = 0; i < n.array.length; i++) n.array[i] = -n.array[i]
  return g
}

/** 뒤는 직선(z0), 앞은 반타원(zs~z1)인 U자 평면 */
function uShape(w: number, z0: number, zs: number, z1: number) {
  const hw = w / 2
  const s = new THREE.Shape()
  s.moveTo(-hw, -z0)
  s.lineTo(hw, -z0)
  s.lineTo(hw, -zs)
  s.absellipse(0, -zs, hw, z1 - zs, 0, Math.PI, true)
  s.lineTo(-hw, -z0)
  return s
}

/** 뒤 모서리 r0, 앞 모서리 r1 인 둥근 사각 평면 (뒤 z0 ~ 앞 z1) */
function roundRect(w: number, z0: number, z1: number, r0: number, r1: number) {
  const hw = w / 2
  const s = new THREE.Shape()
  s.moveTo(-hw + r0, -z0)
  s.lineTo(hw - r0, -z0)
  s.absarc(hw - r0, -z0 - r0, r0, Math.PI / 2, 0, true)
  s.lineTo(hw, -z1 + r1)
  s.absarc(hw - r1, -z1 + r1, r1, 0, -Math.PI / 2, true)
  s.lineTo(-hw + r1, -z1)
  s.absarc(-hw + r1, -z1 + r1, r1, -Math.PI / 2, -Math.PI, true)
  s.lineTo(-hw, -z0 - r0)
  s.absarc(-hw + r0, -z0 - r0, r0, Math.PI, Math.PI / 2, true)
  return s
}

class Parts {
  readonly map = new Map<string, THREE.BufferGeometry[]>()
  add(key: string, m: THREE.Matrix4 | null, ...gs: THREE.BufferGeometry[]) {
    let list = this.map.get(key)
    if (!list) this.map.set(key, (list = []))
    for (const g of gs) {
      if (m) g.applyMatrix4(m)
      list.push(g)
    }
  }
}

// ───────── 양변기 (치마형 투피스, 커버 닫힘)
interface ToiletSpec {
  L: number
  W: number
  H: number
  tankD: number
  seatH: number
  /** true = 탱크 측면 레버(CC-733), false = 상단 버튼(WAVE S) */
  lever: boolean
}

function toilet(P: Parts, m: THREE.Matrix4, s: ToiletSpec) {
  const b = 0.014
  const bodyH = s.seatH - 0.045
  // 본체: 아래로 갈수록 폭과 앞이 들어가는 스커트
  const body = extrude(uShape(s.W - 2 * b, 0.03, s.tankD + 0.06, s.L - 0.012 - b), bodyH, b)
  warp(body, (x, y, z) => {
    const t = 1 - y / bodyH
    return [x * (1 - 0.13 * t), y, 0.03 + (z - 0.03) * (1 - 0.1 * t)]
  })
  // 시트 + 커버
  const seat = extrude(uShape(s.W * 0.95 - 0.02, s.tankD + 0.025, s.tankD + 0.14, s.L - 0.006 - 0.01), 0.05, 0.01).translate(0, bodyH - 0.004, 0)
  // 탱크 + 뚜껑
  const t0 = s.seatH - 0.06
  const tank = extrude(roundRect(s.W - 0.012 - 2 * b, 0.008 + b, s.tankD - b, 0.025, 0.03), s.H - 0.024 - t0, b).translate(0, t0, 0)
  const lid = extrude(roundRect(s.W + 0.002 - 0.012, 0.004 + 0.006, s.tankD + 0.008 - 0.006, 0.02, 0.025), 0.026, 0.006).translate(0, s.H - 0.026, 0)
  P.add('porcelain', m, body, seat, tank, lid)
  if (s.lever) {
    P.add('chrome', m, rod(0.012, [-s.W / 2 + 0.06, s.H - 0.07, s.tankD], [-s.W / 2 + 0.06, s.H - 0.07, s.tankD + 0.012], 16))
    P.add('chrome', m, rod(0.006, [-s.W / 2 + 0.06, s.H - 0.07, s.tankD + 0.012], [-s.W / 2 + 0.11, s.H - 0.075, s.tankD + 0.014], 8))
  } else {
    P.add('chrome', m, rod(0.022, [0, s.H - 0.001, s.tankD / 2 + 0.005], [0, s.H + 0.004, s.tankD / 2 + 0.005], 20))
  }
}

// ───────── 반다리 일체형 세면기
interface BasinSpec {
  W: number
  D: number
  Hb: number
  kind: 'd' | 'sq'
  /** 하단으로 갈수록 폭·깊이가 줄어드는 비율 */
  tx: number
  tz: number
  deck: number
  bowl: number
}

function basin(P: Parts, m: THREE.Matrix4, s: BasinSpec) {
  const b = 0.006
  const shape = s.kind === 'd' ? uShape(s.W - 2 * b, 0, s.D * 0.4, s.D - b) : roundRect(s.W - 2 * b, 0, s.D - b, 0.02, 0.15)
  const rx = (s.W / 2) * (s.kind === 'd' ? 0.78 : 0.82)
  const rz = (s.D - s.deck - 0.035) / 2
  const zc = s.deck + rz
  const hole = new THREE.Path()
  hole.absellipse(0, -zc, rx, rz, 0, Math.PI * 2, false)
  shape.holes.push(hole)
  const body = extrude(shape, s.Hb, b, 28)
  warp(body, (x, y, z) => {
    const t = Math.pow(Math.min(Math.max(1 - y / s.Hb, 0), 1), 1.4)
    return [x * (1 - s.tx * t), y, z * (1 - s.tz * t)]
  })
  const bowl = flip(
    new THREE.SphereGeometry(1, 28, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(rx * 0.99, s.bowl, rz * 0.99).translate(0, s.Hb - 0.004, zc),
  )
  P.add('porcelain', m, body, bowl)
  P.add('chrome', m, new THREE.CircleGeometry(0.02, 16).rotateX(-Math.PI / 2).translate(0, s.Hb - 0.004 - s.bowl + 0.003, zc))
}

// ───────── 수전 (로컬: 데크/벽 기준점 원점, +Z 앞)
/** 에떼르노 E7-1001 원홀 세면수전: 원통 몸통 + 원통 토수관 + 측면 막대 레버 */
function faucetE7(P: Parts, m: THREE.Matrix4) {
  P.add(
    'nickel',
    m,
    rod(0.022, [0, 0, 0], [0, 0.15, 0], 20),
    rod(0.011, [0, 0.132, 0], [0, 0.132, 0.11]),
    rod(0.013, [0, 0.115, 0.105], [0, 0.145, 0.105]),
    rod(0.012, [0.018, 0.11, 0], [0.032, 0.11, 0]),
    rod(0.005, [0.032, 0.11, 0], [0.085, 0.112, 0], 8),
  )
}

/** 베르사츠 BSL-1004 겸용수전: 높은 원통 몸통 + 굽은 토수관 + 상단 레버 */
function faucetBSL(P: Parts, m: THREE.Matrix4) {
  P.add(
    'nickel',
    m,
    rod(0.02, [0, 0, 0], [0, 0.2, 0], 20),
    rod(0.01, [0, 0.185, 0], [0, 0.185, 0.12]),
    ball(0.01, [0, 0.185, 0.12]),
    rod(0.011, [0, 0.185, 0.12], [0, 0.15, 0.12]),
    rod(0.005, [0, 0.2, 0], [0, 0.245, -0.07], 8),
  )
}

/** 에떼르노 EK-6001: 원통 기둥 + 수평 팔 + 세로 캡슐 토수구 + 측면 레버 */
function faucetEK(P: Parts, m: THREE.Matrix4) {
  P.add(
    'nickelMatt',
    m,
    rod(0.024, [0, 0, 0], [0, 0.3, 0], 20),
    rod(0.013, [0, 0.285, 0], [0, 0.285, 0.23]),
    rod(0.017, [0, 0.235, 0.23], [0, 0.305, 0.23], 16),
    rod(0.013, [0.022, 0.2, 0], [0.04, 0.2, 0]),
    rod(0.006, [0.04, 0.2, 0], [0.12, 0.205, 0], 8),
  )
}

/** 벽붙이 욕조 샤워수전 + 비반트 CA307 슬라이드바 + 핸드샤워 + 호스 (로컬 원점 = 벽면 바닥) */
function showerSet(P: Parts, m: THREE.Matrix4) {
  const z = 0.72
  P.add(
    'nickel',
    m,
    rod(0.025, [-0.13, z, 0.07], [0.13, z, 0.07], 20),
    rod(0.012, [-0.075, z, 0], [-0.075, z, 0.07]),
    rod(0.012, [0.075, z, 0], [0.075, z, 0.07]),
    rod(0.03, [-0.075, z, 0], [-0.075, z, 0.008], 20),
    rod(0.03, [0.075, z, 0], [0.075, z, 0.008], 20),
    rod(0.027, [0.13, z, 0.07], [0.155, z, 0.07], 16),
    rod(0.027, [-0.155, z, 0.07], [-0.13, z, 0.07], 16),
    rod(0.012, [0, z - 0.01, 0.07], [0, z - 0.01, 0.19]),
    rod(0.013, [0, z - 0.035, 0.19], [0, z - 0.005, 0.19]),
    rod(0.009, [0.04, z - 0.025, 0.07], [0.04, z - 0.055, 0.07], 10),
    // 슬라이드바
    rod(0.011, [0, 1.28, 0.035], [0, 1.905, 0.035]),
    rod(0.014, [0, 1.3, 0], [0, 1.3, 0.04]),
    rod(0.014, [0, 1.885, 0], [0, 1.885, 0.04]),
    rod(0.02, [-0.025, 1.78, 0.04], [0.025, 1.78, 0.04], 12),
    // 핸드샤워
    rod(0.014, [0, 1.68, 0.065], [0, 1.85, 0.08]),
    rod(0.048, [0, 1.865, 0.072], [0, 1.88, 0.1], 24),
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(
        ([
          [0.04, z - 0.055, 0.07],
          [0.06, 0.58, 0.13],
          [0.12, 0.55, 0.19],
          [0.13, 0.85, 0.14],
          [0.05, 1.45, 0.08],
          [0, 1.68, 0.065],
        ] as V3[]).map((p) => new THREE.Vector3(...p)),
      ),
      48,
      0.007,
      6,
    ),
  )
}

/** 수건걸이(에떼르노 TA-01) — 길이 L */
function towelBar(P: Parts, m: THREE.Matrix4, L: number) {
  const e = L / 2 - 0.025
  P.add(
    'nickel',
    m,
    rod(0.011, [-L / 2, 0, 0.065], [L / 2, 0, 0.065]),
    rod(0.009, [-e, 0, 0], [-e, 0, 0.065]),
    rod(0.009, [e, 0, 0], [e, 0, 0.065]),
    rod(0.022, [-e, 0, 0], [-e, 0, 0.006], 16),
    rod(0.022, [e, 0, 0], [e, 0, 0.006], 16),
  )
}

/** 휴지걸이(에떼르노 ESH-100) — 곡면 커버 */
function paperHolder(P: Parts, m: THREE.Matrix4) {
  const cover = new THREE.CylinderGeometry(0.068, 0.068, 0.135, 18, 1, true, -0.25, Math.PI * 0.8).rotateZ(Math.PI / 2).translate(0, 0, 0.075)
  P.add('nickel', m, cover, new THREE.BoxGeometry(0.15, 0.05, 0.008).translate(0, 0.01, 0.004), new THREE.BoxGeometry(0.008, 0.04, 0.075).translate(0.064, 0, 0.04))
}

/** 옷걸이(호양) */
function robeHook(P: Parts, m: THREE.Matrix4) {
  P.add('nickel', m, rod(0.018, [0, 0, 0], [0, 0, 0.008], 16), rod(0.007, [0, 0, 0], [0, 0.025, 0.055], 10), ball(0.01, [0, 0.025, 0.055]))
}

/** 슬림 세탁가랑(벽붙이 수도꼭지) */
function wallTap(P: Parts, m: THREE.Matrix4) {
  P.add(
    'nickel',
    m,
    rod(0.022, [0, 0, 0], [0, 0, 0.008], 16),
    rod(0.012, [0, 0, 0], [0, 0, 0.06]),
    rod(0.011, [0, 0.003, 0.055], [0, -0.045, 0.055]),
    rod(0.005, [0, 0, 0.035], [0, 0.055, 0.035], 8),
  )
}

// ───────── 아크릴 매립 욕조: 평평한 림 + 둥근 사각 사발 (바닥으로 갈수록 좁아짐)
function rrPoints(w: number, d: number, r: number, seg: number): THREE.Vector2[] {
  const pts: THREE.Vector2[] = []
  const cs: [number, number, number][] = [
    [w / 2 - r, d / 2 - r, 0],
    [-w / 2 + r, d / 2 - r, Math.PI / 2],
    [-w / 2 + r, -d / 2 + r, Math.PI],
    [w / 2 - r, -d / 2 + r, (Math.PI * 3) / 2],
  ]
  for (const [cx, cz, a0] of cs) {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2)
      pts.push(new THREE.Vector2(cx + Math.cos(a) * r, cz + Math.sin(a) * r))
    }
  }
  return pts
}

function tub(P: Parts) {
  const T = B1_TUB
  const cx = (T.x0 + T.x1) / 2000
  const cz = (T.y0 + T.y1) / 2000
  const W = (T.x1 - T.x0) / 1000
  const D = (T.y1 - T.y0) / 1000
  const top = T.top / 1000
  const floor = top - 0.38
  const seg = 8
  const upper = rrPoints(W - 0.12, D - 0.12, 0.15, seg)
  const lower = rrPoints(W - 0.26, D - 0.32, 0.11, seg)
  // 벽면: 위/아래 윤곽 사이 띠
  const pos: number[] = []
  const uv: number[] = []
  for (const [ring, y] of [
    [upper, top],
    [lower, floor],
  ] as const) {
    for (const p of ring) {
      pos.push(p.x, y, p.y)
      uv.push(p.x, y)
    }
  }
  const n = upper.length
  const idx: number[] = []
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    idx.push(i, j, n + i, j, n + j, n + i)
  }
  const wall = new THREE.BufferGeometry()
  wall.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  wall.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  wall.setIndex(idx)
  wall.computeVertexNormals()
  // 법선이 사발 안쪽을 향하도록
  const nx = wall.attributes.normal.getX(0)
  const walls = nx > 0 ? flip(wall) : wall.toNonIndexed()
  // 바닥: 윤곽 안을 채운 평면(위를 봄)
  const bottom = new THREE.ShapeGeometry(new THREE.Shape(lower.map((p) => new THREE.Vector2(p.x, -p.y))), 4).rotateX(-Math.PI / 2).translate(0, floor, 0)
  // 림: 바깥 사각 - 안쪽 윤곽
  const rim = new THREE.Shape()
  rim.moveTo(-W / 2, -D / 2)
  rim.lineTo(W / 2, -D / 2)
  rim.lineTo(W / 2, D / 2)
  rim.lineTo(-W / 2, D / 2)
  rim.lineTo(-W / 2, -D / 2)
  rim.holes.push(new THREE.Path(upper.map((p) => new THREE.Vector2(p.x, -p.y))))
  const rimGeo = new THREE.ShapeGeometry(rim, 4).rotateX(-Math.PI / 2).translate(0, top, 0)
  const m = new THREE.Matrix4().makeTranslation(cx, 0, cz)
  P.add('acrylic', m, walls, bottom, rimGeo)
  // 배수구(수전 쪽 = 북쪽 끝)
  P.add('chrome', m, new THREE.CircleGeometry(0.035, 18).rotateX(-Math.PI / 2).translate(0, floor + 0.003, -D / 2 + 0.25))
}

export interface FixturePart {
  key: string
  geometry: THREE.BufferGeometry
  material: THREE.Material
}

export function makeFixtures(): FixturePart[] {
  const P = new Parts()

  // 거실욕실: WAVE S 380x680x700 / PLAT ROUND 545x455x410
  toilet(P, at(B1_TOILET.x, B1_TOILET.y, 0, B1_TOILET.facing), { L: 0.68, W: 0.38, H: 0.7, tankD: 0.2, seatH: 0.4, lever: false })
  const b1 = { W: 0.545, D: 0.455, Hb: 0.41, kind: 'd', tx: 0.5, tz: 0.55, deck: 0.09, bowl: 0.15 } as const
  basin(P, at(B1_BASIN.x, B1_BASIN.y, B1_BASIN_TOP - b1.Hb * 1000, B1_BASIN.facing), b1)
  faucetE7(P, at(B1_BASIN.x, B1_BASIN.y + 50, B1_BASIN_TOP, 's'))
  tub(P)
  showerSet(P, at(B1_SHOWER_X, 1675, 0, 's'))
  towelBar(P, at(5210, 3225, 1390, 'n'), 0.6)
  paperHolder(P, at(6400, 2610, 950, 'w'))
  robeHook(P, at(5545, 3225, 1650, 'n'))
  // 코너선반 2단(욕조 북서 모서리, A0.15 입면 환산 높이)
  for (const z of [1.04, 1.36]) {
    P.add('nickel', null, new THREE.CylinderGeometry(0.2, 0.2, 0.008, 16, 1, false, 0, Math.PI / 2).translate(4.175, z, 1.675))
  }

  // 안방욕실: 대림 CC-733 400x690x740 / 아르노 라운드 CL-384 505x445x380
  toilet(P, at(B2_TOILET.x, B2_TOILET.y, 0, B2_TOILET.facing), { L: 0.69, W: 0.4, H: 0.74, tankD: 0.17, seatH: 0.38, lever: true })
  const b2 = { W: 0.505, D: 0.445, Hb: 0.38, kind: 'sq', tx: 0.18, tz: 0.22, deck: 0.09, bowl: 0.14 } as const
  basin(P, at(B2_BASIN.x, B2_BASIN.y, B2_BASIN_TOP - b2.Hb * 1000, B2_BASIN.facing), b2)
  faucetBSL(P, at(B2_BASIN.x + 50, B2_BASIN.y, B2_BASIN_TOP, 'e'))
  towelBar(P, at(6400, 400, 1400, 'w'), 0.45)
  paperHolder(P, at(6150, 100, 950, 's'))

  // 주방: EK-6001 + 싱크볼 배수구(Ø162 바스켓)
  faucetEK(P, at(KITCHEN_FAUCET.x, KITCHEN_FAUCET.y, COUNTER_TOP, 's'))
  const sz = (COUNTER_TOP - 13 - SINK.depth + 2) / 1000
  P.add('chrome', null, new THREE.CircleGeometry(0.081, 24).rotateX(-Math.PI / 2).translate(1.48, sz, 3.8))
  P.add('dark', null, new THREE.CircleGeometry(0.06, 24).rotateX(-Math.PI / 2).translate(1.48, sz + 0.001, 3.8))

  // 세탁실 세탁기 냉온수(납작수전, 높이 1100) + 안방 발코니 냉수가랑(청소건용, 높이 추정)
  wallTap(P, at(450, 6100, 1100, 's'))
  wallTap(P, at(650, 6100, 1100, 's'))
  wallTap(P, at(10500, 4250, 600, 'e'))

  // 드레스룸 옷봉 Ø25
  for (const [x0, x1, y, z] of DRESS_RODS) {
    P.add('chrome', null, rod(0.0125, [x0 / 1000, z / 1000, y / 1000], [x1 / 1000, z / 1000, y / 1000], 12))
    for (const x of [x0, x1]) P.add('chrome', null, rod(0.02, [x / 1000, z / 1000, y / 1000 - 0.02], [x / 1000, z / 1000, y / 1000 + 0.02], 8))
  }

  const mats: Record<string, THREE.Material> = {
    porcelain: new THREE.MeshPhysicalMaterial({ color: '#f4f4f1', roughness: 0.12, clearcoat: 0.6, clearcoatRoughness: 0.08 }),
    acrylic: new THREE.MeshPhysicalMaterial({ color: '#f7f8f8', roughness: 0.18, clearcoat: 0.4, clearcoatRoughness: 0.12 }),
    nickel: new THREE.MeshStandardMaterial({ color: '#b9b6ae', metalness: 1, roughness: 0.38, side: THREE.DoubleSide }),
    nickelMatt: new THREE.MeshStandardMaterial({ color: '#9d9891', metalness: 1, roughness: 0.48 }),
    chrome: new THREE.MeshStandardMaterial({ color: '#d6d8da', metalness: 1, roughness: 0.15, side: THREE.DoubleSide }),
    dark: new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.6 }),
  }

  const out: FixturePart[] = []
  for (const [key, list] of P.map) {
    const geos = list.map((g) => {
      const n = g.index ? g.toNonIndexed() : g
      for (const name of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(name)) n.deleteAttribute(name)
      n.clearGroups()
      return n
    })
    const merged = mergeGeometries(geos)
    for (const g of list) g.dispose()
    if (!merged) continue
    merged.computeBoundingSphere()
    out.push({ key, geometry: merged, material: mats[key] })
  }
  return out
}
