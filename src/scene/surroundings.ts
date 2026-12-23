import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import raw from '../site/site-data.json'
import osm from '../site/osm-ground.json'
import { ENTRY_Z, H } from '../house/plan'
import {
  GROUND_Y,
  SLAB_DEPTH_M,
  SLAB_LENGTH_M,
  MODEL_NORTH_TRUE_DEG,
  STOREY_M,
  elevationToY,
  localToModel,
  modelToLocal,
} from '../site/orientation'
import { HOUSE_CENTER, SUN_DIR } from './sun'
import { NIGHT } from './daylight'
import { buildingFix, horizonBias } from './siteFixes'
import { inSchoolYard, inSite, makeYAt, siteAltSamples, siteCars, siteFloorY, siteGeometry, siteLower, siteProps, siteRocks, siteTrees } from './siteGround'
import { CORE_DEPTH_M, NORTH_CORE, PIER_DEPTH_M, SOUTH_PIER, UNIT_M } from './facades'

/**
 * 창밖 근경·중경 — OSM 건물 외곽선(700m 안)을 실제 높이로 세운 상자들과, 그 아래 지형.
 * 모두 한 번만 만드는 정적 지오메트리이고 조명은 정점 색에 구워 둔다(매 프레임 작업 없음).
 */

const OUR_BUILDING_ID = raw.building129.osmId
const LOW_BAY_M = 4.5 // 저층 건물 창 한 칸
const BURY_M = 4 // 지반고 오차(SRTM ±5m)를 덮으려고 건물 밑동을 땅속으로 내린다

type Pt = [number, number]

/** 지오메트리 그룹 = 재질 순서: 아파트 남측 발코니면 / 북측 복도면 / 측벽 / 저층 / 지붕·무늬 없는 덩어리 */
export const FACADE_GROUPS = ['apt', 'aptBack', 'endwall', 'low', 'roof'] as const
const ROOF_GROUP = 4

function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}

/** 부드러운 2D 값 노이즈(0~1) */
export function noise2(x: number, y: number) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const sx = (x - ix) ** 2 * (3 - 2 * (x - ix))
  const sy = (y - iy) ** 2 * (3 - 2 * (y - iy))
  const h = (a: number, b: number) => hash(a * 57.3 + b * 311.9)
  const a = h(ix, iy) * (1 - sx) + h(ix + 1, iy) * sx
  const b = h(ix, iy + 1) * (1 - sx) + h(ix + 1, iy + 1) * sx
  return a * (1 - sy) + b * sy
}

/**
 * 지면 결(한 장 = 30m) — 정점 색과 곱해진다. 단지 바닥을 위에서 본 모습:
 * 밝은 보도블록 바탕에 겨울 화단(갈색 흙·마른 잔디), 짙은 관목 덩어리, 블록 줄눈.
 */
export function groundTexture(anisotropy: number) {
  const S = 256
  const cv = document.createElement('canvas')
  cv.width = S
  cv.height = S
  const c = cv.getContext('2d')!
  c.fillStyle = '#d6d2ca'
  c.fillRect(0, 0, S, S)
  const wrap = (draw: (dx: number, dy: number) => void) => {
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) draw(dx, dy)
  }
  // 보도블록 줄눈(1.2m 격자, 아주 옅게)
  c.fillStyle = 'rgba(120,112,100,0.10)'
  for (let i = 0; i < S; i += 10) {
    c.fillRect(i, 0, 1, S)
    c.fillRect(0, i, S, 1)
  }
  // 화단: 길쭉한 둥근 덩어리(마른 잔디·흙)
  for (let i = 0; i < 14; i++) {
    const x = hash(i * 1.7) * S
    const y = hash(i * 2.9) * S
    const rx = 8 + hash(i * 4.1) * 16
    const ry = 4 + hash(i * 5.9) * 8
    const l = hash(i * 5.3)
    c.fillStyle = `rgba(${150 + l * 26},${142 + l * 22},${120 + l * 16},0.75)`
    wrap((dx, dy) => {
      c.beginPath()
      c.ellipse(x + dx, y + dy, rx, ry, hash(i * 7.7) * Math.PI, 0, Math.PI * 2)
      c.fill()
    })
  }
  // 관목·회양목 덩어리(짙은 올리브)
  for (let i = 0; i < 90; i++) {
    const x = hash(i * 3.3 + 0.5) * S
    const y = hash(i * 4.7 + 0.2) * S
    const r = 1 + hash(i * 6.1) * 2.2
    c.fillStyle = `rgba(${84 + hash(i) * 20},${90 + hash(i) * 18},${70 + hash(i) * 10},0.6)`
    wrap((dx, dy) => {
      c.beginPath()
      c.arc(x + dx, y + dy, r, 0, Math.PI * 2)
      c.fill()
    })
  }
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = anisotropy
  return t
}

const sunH = new THREE.Vector2(SUN_DIR.x, SUN_DIR.z)
const roofShade = 0.62 + 0.45 * SUN_DIR.y
/** 그늘면은 하늘빛(푸르스름), 해 받는 면은 약간 따뜻하게 — 면 법선으로 정점 색에 굽는다 */
const AMB = [0.6, 0.63, 0.71]
const SUNK = [0.44, 0.38, 0.29]
function shadeInto(out: THREE.Color, base: THREE.Color, nx: number, nz: number) {
  const lit = Math.max(0, nx * SUN_DIR.x + nz * SUN_DIR.z)
  return out.setRGB(base.r * (AMB[0] + SUNK[0] * lit), base.g * (AMB[1] + SUNK[1] * lit), base.b * (AMB[2] + SUNK[2] * lit))
}

/** 상세 지오메트리(벽기둥·코어·옥탑·현관 캐노피·동 번호)를 붙이는 반경(m, 집 중심에서) */
const DETAIL_R = 340
const CROWN_M = 2.6 // 벽기둥이 지붕 위로 솟는 높이
const PENTHOUSE_M = 4.6 // 계단실·승강기 기계실

/** 그룹별 정점 버퍼 */
class Builder {
  pos: number[][] = FACADE_GROUPS.map(() => [])
  uvs: number[][] = FACADE_GROUPS.map(() => [])
  cols: number[][] = FACADE_GROUPS.map(() => [])
  shs: number[][] = FACADE_GROUPS.map(() => [])
  private c = new THREE.Color()
  /**
   * 세운 면 하나. a→b 를 밖에서 보면 a 가 왼쪽, 법선 = (−dz, dx).
   * u·v 는 모서리 값, sh = 해 그림자 폭(입면 셰이더용)
   */
  wall(g: number, a: Pt, b: Pt, y0: number, y1: number, u0: number, u1: number, v0: number, v1: number, base: THREE.Color, sh = 0) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 0.01) return
    shadeInto(this.c, base, -(b[1] - a[1]) / len, (b[0] - a[0]) / len)
    const q: [number, number, number, number, number][] = [
      [a[0], y0, a[1], u0, v0],
      [b[0], y0, b[1], u1, v0],
      [b[0], y1, b[1], u1, v1],
      [a[0], y0, a[1], u0, v0],
      [b[0], y1, b[1], u1, v1],
      [a[0], y1, a[1], u0, v1],
    ]
    for (const [x, y, z, u, v] of q) {
      this.pos[g].push(x, y, z)
      this.uvs[g].push(u, v)
      this.cols[g].push(this.c.r, this.c.g, this.c.b)
      this.shs[g].push(sh)
    }
  }
  /** 위를 보는 다각형(볼록·오목 모두) */
  cap(pts: Pt[], y: number, base: THREE.Color, k = roofShade) {
    this.c.copy(base).multiplyScalar(k)
    const tris = THREE.ShapeUtils.triangulateShape(
      pts.map(([x, z]) => new THREE.Vector2(x, z)),
      [],
    )
    for (const [i, j, l] of tris) {
      const [a, b, d] = [pts[i], pts[j], pts[l]]
      const ny = (b[1] - a[1]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[1] - a[1])
      for (const [x, z] of ny > 0 ? [a, b, d] : [a, d, b]) {
        this.pos[ROOF_GROUP].push(x, y, z)
        this.uvs[ROOF_GROUP].push(0, 0)
        this.cols[ROOF_GROUP].push(this.c.r, this.c.g, this.c.b)
        this.shs[ROOF_GROUP].push(0)
      }
    }
  }
  build() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos.flat(), 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs.flat(), 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.cols.flat(), 3))
    g.setAttribute('aSh', new THREE.Float32BufferAttribute(this.shs.flat(), 1))
    let start = 0
    for (let i = 0; i < FACADE_GROUPS.length; i++) {
      g.addGroup(start, this.pos[i].length / 3, i)
      start += this.pos[i].length / 3
    }
    g.computeBoundingSphere()
    return g
  }
}

/** 면 위 점: a + T·s + N·d */
const at = (a: Pt, T: Pt, N: Pt, s: number, d: number): Pt => [a[0] + T[0] * s + N[0] * d, a[1] + T[1] * s + N[1] * d]

/**
 * 면에 붙은 상자(돌출부). s0~s1 = 면을 따라(m), 바닥면은 면에서 −dIn ~ +dOut.
 * 앞면은 grp/u0~u1 로 입면 텍스처를 잇고, 옆면은 같은 텍스처의 끝 열(us0, us1), 뒷면·지붕은 무늬 없는 색.
 */
function attach(
  B: Builder,
  a: Pt,
  T: Pt,
  N: Pt,
  s0: number,
  s1: number,
  dIn: number,
  dOut: number,
  y0: number,
  y1: number,
  front: { g: number; u0: number; u1: number; v: (y: number) => number; us0: number; us1: number },
  col: THREE.Color,
  plain: THREE.Color,
  topCol: THREE.Color,
) {
  const p0 = at(a, T, N, s0, dOut)
  const p1 = at(a, T, N, s1, dOut)
  const q0 = at(a, T, N, s0, -dIn)
  const q1 = at(a, T, N, s1, -dIn)
  const v0 = front.v(y0)
  const v1 = front.v(y1)
  B.wall(front.g, p0, p1, y0, y1, front.u0, front.u1, v0, v1, col)
  // 옆면: 왼쪽(법선 −T) q0→p0, 오른쪽(법선 +T) p1→q1
  B.wall(front.g, q0, p0, y0, y1, front.us0, front.us0, v0, v1, col)
  B.wall(front.g, p1, q1, y0, y1, front.us1, front.us1, v0, v1, col)
  if (dIn > 0.05) B.wall(ROOF_GROUP, q1, q0, y0, y1, 0, 0, 0, 0, plain)
  B.cap([p0, p1, q1, q0], y1, topCol)
}

interface Apt {
  pts: Pt[]
  base: number
  top: number
  v0: number
  storey: number
  wall: THREE.Color
  roof: THREE.Color
  /** 상세 지오메트리 */
  detail: boolean
  /** 세대 칸 해시가 동마다 달라지게 u 에 더하는 짝수 */
  uOff: number
  label?: string
  /** 먼 동 실루엣용 옥탑(상세 지오메트리가 없을 때). 우리 동 아래·가운데 토막은 끈다 */
  crown?: boolean
}

/** 외곽선을 바깥 법선이 (−dz, dx) 가 되게 감는다 */
function outward(pts: Pt[]) {
  let area = 0
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i]
    const [bx, bz] = pts[(i + 1) % pts.length]
    area += ax * bz - bx * az
  }
  return area > 0 ? [...pts].reverse() : pts
}

const WHITE_PLAIN = new THREE.Color('#d8d8d6')
const PARAPET = new THREE.Color('#e4e4e1')
/** 측벽 동 번호 글자 높이(위·가운데) — 거리뷰(rv-1·nv-2)에서 측벽 폭의 1/6 남짓, 층 높이의 절반 정도 */
const DIGIT_H = [1.35, 1.35]

/** 아파트 동: 남측 발코니면 / 북측 복도면 / 측벽 + (가까우면) 벽기둥·코어·옥탑·캐노피 */
function addApartment(B: Builder, p: Apt, digits: number[]) {
  const pts = outward(p.pts)
  const edge = (i: number) => Math.hypot(pts[(i + 1) % pts.length][0] - pts[i][0], pts[(i + 1) % pts.length][1] - pts[i][1])
  const maxEdge = Math.max(...pts.map((_, i) => edge(i)))
  const vOf = (y: number) => (y - p.v0) / p.storey
  const ground = p.base + BURY_M
  const roofTop = p.top
  /** i 번째 변이 발코니면(남쪽을 보는 긴 면)인가 */
  const facesSouth = (i: number) => {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const len = edge(i)
    if (len < 16) return false
    const bearing = THREE.MathUtils.radToDeg(Math.atan2(-(b[1] - a[1]) / len, -(b[0] - a[0]) / len)) + MODEL_NORTH_TRUE_DEG
    return Math.cos(THREE.MathUtils.degToRad(bearing - 180)) > 0
  }
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const len = edge(i)
    if (len < 0.05) continue
    const T: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
    const N: Pt = [-T[1], T[0]]
    const endwall = len < 16 && len < maxEdge * 0.6
    if (endwall) {
      // 측벽 창은 발코니면과 맞닿은 쪽 모서리에만 있다(로드뷰 126동). 텍스처는 한쪽에만 창이 있어 발코니면이 반대편이면 뒤집는다
      const flip = facesSouth((i + pts.length - 1) % pts.length) && !facesSouth((i + 1) % pts.length)
      B.wall(2, a, b, p.base, roofTop, flip ? 1 : 0, flip ? 0 : 1, (p.base - p.v0) / (p.storey * 3), (roofTop - p.v0) / (p.storey * 3), p.wall)
      if (p.label && p.detail && len > 9) {
        const tall = roofTop - ground
        for (const [k, h] of DIGIT_H.entries()) {
          const yc = k === 0 ? roofTop - 5.2 : roofTop - tall * 0.36
          const w = h * 0.5
          const s0 = len / 2 - (w * p.label.length) / 2
          for (const [j, ch] of [...p.label].entries()) {
            const d = Number(ch)
            const pa = at(a, T, N, s0 + j * w, 0.06)
            const pb = at(a, T, N, s0 + (j + 1) * w, 0.06)
            const sh = shadeInto(new THREE.Color(), new THREE.Color(1, 1, 1), N[0], N[1])
            const u0 = (d * 64) / 1024
            const u1 = ((d + 1) * 64) / 1024
            const y0 = yc - h / 2
            const y1 = yc + h / 2
            for (const [x, y, z, u, v] of [
              [pa[0], y0, pa[1], u0, 0],
              [pb[0], y0, pb[1], u1, 0],
              [pb[0], y1, pb[1], u1, 1],
              [pa[0], y0, pa[1], u0, 0],
              [pb[0], y1, pb[1], u1, 1],
              [pa[0], y1, pa[1], u0, 1],
            ])
              digits.push(x, y, z, u, v, sh.r, sh.g, sh.b)
          }
        }
      }
      continue
    }
    const trueBearing = THREE.MathUtils.radToDeg(Math.atan2(N[0], -N[1])) + MODEL_NORTH_TRUE_DEG
    const south = Math.cos(THREE.MathUtils.degToRad(trueBearing - 180)) > 0
    const g = south ? 0 : 1
    const n = Math.max(1, Math.round(len / UNIT_M))
    const w = len / n
    // 오목한 면에 드리우는 벽기둥(남)·코어(북) 그림자 폭(모듈 폭 단위)
    const sn = N[0] * sunH.x + N[1] * sunH.y
    const st = T[0] * sunH.x + T[1] * sunH.y
    const depth = south ? PIER_DEPTH_M : CORE_DEPTH_M
    const sh = sn > 0.03 ? THREE.MathUtils.clamp((-depth * st) / sn / w, -0.3, 0.3) : 0
    B.wall(g, a, b, p.base, roofTop, p.uOff, p.uOff + n, vOf(p.base), vOf(roofTop), p.wall, sh)
    if (!p.detail) continue
    const vTopPlain = (y: number) => Math.floor(vOf(roofTop)) + 0.82 + (0.14 * (y - roofTop)) / Math.max(1, CROWN_M)
    for (let m = 0; m < n; m++) {
      const odd = (p.uOff + m) % 2 === 1
      const span = south ? SOUTH_PIER : NORTH_CORE
      // 텍스처 위치 → 실제 위치(홀수 모듈은 뒤집힘)
      const [t0, t1] = odd ? [1 - span[1], 1 - span[0]] : [span[0], span[1]]
      const s0 = (m + t0) * w
      const s1 = (m + t1) * w
      const u0 = p.uOff + m + t0
      const u1 = p.uOff + m + t1
      const inset = 0.004
      if (south) {
        // 카키 벽기둥: 전체 높이 + 지붕 위로 솟은 머리
        const f = { g, u0, u1, v: vOf, us0: u0 + inset, us1: u1 - inset }
        attach(B, a, T, N, s0, s1, 0, PIER_DEPTH_M, p.base, roofTop, f, p.wall, WHITE_PLAIN, p.roof)
        attach(B, a, T, N, s0, s1, 1.2, PIER_DEPTH_M, roofTop, roofTop + CROWN_M, { ...f, v: vTopPlain }, p.wall, p.wall, p.roof)
      } else {
        // 계단실 코어(반쪽씩): 카키 띠 + 창, 지붕 위 계단실, 안쪽으로 기계실
        // 옆면은 흰 벽기둥 열(텍스처 x 372/512)을 늘여 쓴다
        const side = p.uOff + m + (odd ? 1 - 372 / 512 : 372 / 512)
        const f = { g, u0, u1, v: vOf, us0: side, us1: side }
        attach(B, a, T, N, s0, s1, 0, CORE_DEPTH_M, p.base, roofTop, f, p.wall, WHITE_PLAIN, p.roof)
        const plain = { g: ROOF_GROUP, u0: 0, u1: 0, v: () => 0, us0: 0, us1: 0 }
        attach(B, a, T, N, s0, s1, 0, CORE_DEPTH_M, roofTop, roofTop + PENTHOUSE_M, plain, WHITE_PLAIN, WHITE_PLAIN, p.roof)
        attach(B, a, T, N, s0 - (odd ? 0 : 0.6), s1 + (odd ? 0.6 : 0), 6.5, 0, roofTop, roofTop + PENTHOUSE_M - 0.6, { g: ROOF_GROUP, u0: 0, u1: 0, v: () => 0, us0: 0, us1: 0 }, WHITE_PLAIN, WHITE_PLAIN, p.roof)
        // 현관은 단지 지면 쪽(siteGround.ts)에서 실제 현관 면에 계단·문과 함께 세운다 — 여기 떠 있던 캐노피 판은 뺐다
      }
    }
  }
  // 지붕(파라펫 안쪽은 생략 — 17층 눈높이에서 대부분 올려다본다)
  B.cap(pts, roofTop, p.roof)
  if (p.detail) {
    // 파라펫 머리: 벽면보다 살짝 나온 흰 띠(지붕선이 또렷해진다)
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]
      const b = pts[(i + 1) % pts.length]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 0.5) continue
      const T: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
      const N: Pt = [-T[1], T[0]]
      const plain = { g: ROOF_GROUP, u0: 0, u1: 0, v: () => 0, us0: 0, us1: 0 }
      attach(B, a, T, N, -0.12, len + 0.12, 0.3, 0.12, roofTop - 0.45, roofTop + 0.35, plain, PARAPET, PARAPET, PARAPET)
    }
  }
  if (!p.detail && p.crown !== false) {
    // 먼 동은 옥탑 덩어리 두 개로 실루엣만
    const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length
    const cz = pts.reduce((s, q) => s + q[1], 0) / pts.length
    for (const [sx, sz, h] of [
      [0.86, 0.8, 2.8],
      [0.4, 0.5, 4.6],
    ]) {
      const cp = pts.map(([x, z]): Pt => [cx + (x - cx) * sx, cz + (z - cz) * sz])
      const top = roofTop + h
      for (let i = 0; i < cp.length; i++) B.wall(2, cp[i], cp[(i + 1) % cp.length], roofTop - 0.3, top, 0.1, 0.9, 0, 0.3, p.wall)
      B.cap(cp, top, p.roof)
    }
  }
}

const PARAPET_M = 0.9

/** 옥상 위 상자(계단실·물탱크). 가로 방향 = ang */
function roofBox(B: Builder, cx: number, cz: number, w: number, d: number, ang: number, y0: number, y1: number, wall: THREE.Color, top: THREE.Color) {
  const c = Math.cos(ang)
  const s = Math.sin(ang)
  const pts = outward(
    [
      [-w, -d],
      [w, -d],
      [w, d],
      [-w, d],
    ].map(([u, v]): Pt => [cx + (u * c - v * s) / 2, cz + (u * s + v * c) / 2]),
  )
  for (let i = 0; i < 4; i++) B.wall(ROOF_GROUP, pts[i], pts[(i + 1) % 4], y0, y1, 0, 0, 0, 0, wall)
  B.cap(pts, y1, top)
}

/**
 * 저층 건물(상자 + 창 줄). face = 입면 종류(facades.ts LOW_FACES), seed = 건물마다 다른 난수.
 * roofed 면 지붕 둘레에 파라펫을 올리고, 넓은 옥상에는 계단실과 물탱크를 얹는다(자리는 임의 — 실제 위치를 확인한 것은 아니다)
 */
function addLow(B: Builder, pts0: Pt[], base: number, top: number, v0: number, wall: THREE.Color, roof: THREE.Color, face = 0, seed = 0, roofed = true) {
  const pts = outward(pts0)
  const rim = wall.clone().lerp(PARAPET, 0.45)
  let longest = 0
  let ang = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 0.05) continue
    if (len > longest) {
      longest = len
      ang = Math.atan2(b[1] - a[1], b[0] - a[0])
    }
    const n = Math.max(1, Math.round(len / LOW_BAY_M))
    B.wall(3, a, b, base, top, face * 1000, face * 1000 + n, (base - v0) / 3.4, (top - v0) / 3.4, wall)
    if (roofed) B.wall(ROOF_GROUP, a, b, top, top + PARAPET_M, 0, 0, 0, 0, rim)
  }
  if (!roofed) return
  B.cap(pts, top, roof)
  let area = 0
  let cx = 0
  let cz = 0
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i]
    const [bx, bz] = pts[(i + 1) % pts.length]
    area += (ax * bz - bx * az) / 2
    cx += ax / pts.length
    cz += az / pts.length
  }
  if (Math.abs(area) < 220) return
  const boxes: [number, number, number, number, THREE.Color][] = [[5.2, 4.2, 3.2, 0.28, wall.clone().lerp(PARAPET, 0.2)]]
  if (Math.abs(area) > 520) boxes.push([3.4, 3.4, 2.2, -0.3, new THREE.Color('#c9c7bd')])
  for (const [k, [w, d, h, along, col]] of boxes.entries()) {
    const off = longest * along * (0.5 + 0.5 * hash(seed * 3.7 + k))
    const x = cx + Math.cos(ang) * off
    const z = cz + Math.sin(ang) * off
    // 옥상 안에 온전히 들어갈 때만
    const r = Math.hypot(w, d) / 2 + 1
    if (![0, 1, 2, 3].every((q) => inPoly(x + r * Math.cos(ang + Math.PI / 4 + (q * Math.PI) / 2), z + r * Math.sin(ang + Math.PI / 4 + (q * Math.PI) / 2), pts))) continue
    roofBox(B, x, z, w, d, ang, top, top + h, col, roof.clone().lerp(PARAPET, 0.3))
  }
}

/**
 * 외벽 색. 2026-02 네이버 거리뷰 기준: 단지 아파트는 차가운 회백색 바탕(포인트 색은 텍스처의 웜그레이 벽기둥),
 * 주변 단지도 흰·회백 계열. 저층 주택은 붉은 벽돌·회백 벽에 녹색(방수 페인트)·청색·회색·적갈색 옥상.
 * 아파트 정점 색은 텍스처를 거의 그대로 보이게 흰색에 가깝다.
 */
const KIND_WALL: Record<string, string[]> = {
  apartments: ['#f4f4f2', '#f0f0ee', '#f2f1ec', '#eeefee'],
  residential: ['#a8695a', '#d8d5ce', '#b47c66', '#cfcbc2', '#9a5e50'],
  commercial: ['#cfd0cc', '#c4c7c8', '#d6d2c8'],
  school: ['#a9644f', '#b06e58'],
  university: ['#b8a898', '#c9c5bd', '#a9644f'],
  house: ['#a8695a', '#c9c3b8', '#9a5e50', '#d8d5ce'],
}
/** 다른 단지 아파트 톤(텍스처에 곱한다) */
const APT_TINTS = ['#f4f1ea', '#eef0f2', '#f6f4ee', '#ece9e2']
/** 우리 단지 동 지붕: 연한 녹색 방수 도장(카카오 스카이뷰). 이웃 단지는 녹색·회백색이 섞여 있다 */
const COMPLEX_ROOF = '#9dbfa8'
const KIND_ROOFS: Record<string, string[]> = {
  apartments: [COMPLEX_ROOF, '#b9bbb8', '#8a8c8b'],
  residential: ['#5f8f6c', '#4f7fae', '#8e908f', '#8a5848', '#5a8a70'],
  house: ['#5f8f6c', '#4f7fae', '#8a5848', '#8e908f'],
  school: ['#5f8f6c'],
  university: ['#7d807e', '#5f8f6c'],
  commercial: ['#8e908f', '#9a9c9a', '#5f8f6c'],
}
const DEFAULT_ROOFS = ['#8e908f', '#5f8f6c', '#4f7fae']


/** 이웃 건물(우리 우리 동 제외). detail = 가까운 아파트 동에 요철·옥탑·동 번호를 붙인다 */
export function neighbourGeometry(detail: boolean) {
  const B = new Builder()
  const digits: number[] = [] // x y z u v r g b
  const [hx, , hz] = HOUSE_CENTER.toArray()
  for (const [i, b] of raw.buildings.entries()) {
    if (b.id === OUR_BUILDING_ID) continue
    const fix = buildingFix(b)
    const ground = elevationToY(fix.ground ?? b.ground)
    const roofs = KIND_ROOFS[b.kind] ?? DEFAULT_ROOFS
    const pts = b.polygon.map(([e, n]) => localToModel(e, n))
    const tall = b.kind === 'apartments' && b.heightM > 20
    const roof = new THREE.Color(fix.roof ?? (tall && b.sameComplex ? COMPLEX_ROOF : roofs[Math.floor(hash(i + 3) * roofs.length)]))
    if (!tall) {
      const palette = KIND_WALL[b.kind] ?? KIND_WALL.residential
      const wall = new THREE.Color(fix.wall ?? palette[Math.floor(hash(i) * palette.length)]).multiplyScalar(0.95 + 0.07 * hash(i + 7))
      const top = ground + (fix.heightM ?? b.heightM)
      if (fix.band) {
        addLow(B, pts, ground - BURY_M, top - fix.band.h, ground, wall, roof, fix.face ?? 0, i, false)
        addLow(B, pts, top - fix.band.h, top, ground, new THREE.Color(fix.band.wall), roof, 0, i)
      } else addLow(B, pts, ground - BURY_M, top, ground, wall, roof, fix.face ?? 0, i)
      continue
    }
    // 단지 동은 거의 같은 도장(흰 바탕 = 텍스처 그대로), 다른 단지는 살짝 다른 톤
    const tint = b.sameComplex ? '#ffffff' : APT_TINTS[Math.floor(hash(i + 11) * APT_TINTS.length)]
    const wall = new THREE.Color(tint).multiplyScalar(0.96 + 0.05 * hash(i + 7))
    const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length
    const cz = pts.reduce((s, q) => s + q[1], 0) / pts.length
    const storey = b.levels ? b.heightM / b.levels : 2.75
    addApartment(
      B,
      {
        pts,
        base: ground - BURY_M,
        top: ground + b.heightM,
        v0: ground,
        storey,
        wall,
        roof,
        detail: detail && Math.hypot(cx - hx, cz - hz) < DETAIL_R,
        uOff: 2 * Math.floor(hash(i * 3.3 + 1) * 150),
        label: b.name && /^\d{2,4}$/.test(b.name) ? b.name : undefined,
      },
      digits,
    )
  }
  const d = new THREE.BufferGeometry()
  const f = new Float32Array(digits)
  const ib = new THREE.InterleavedBuffer(f, 8)
  d.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0))
  d.setAttribute('uv', new THREE.InterleavedBufferAttribute(ib, 2, 3))
  d.setAttribute('color', new THREE.InterleavedBufferAttribute(ib, 3, 5))
  d.computeBoundingSphere()
  return { buildings: B.build(), digits: d }
}

/**
 * 우리 우리 동의 나머지(아래층·위층·서쪽 세대들). 산책 모드에서 창밖으로 내려다보거나
 * 입면을 따라 볼 때 보인다. 집 외벽과 겹치지 않게 몇 cm 띄운다.
 */
export function ownBuildingGeometry() {
  const x0 = -0.1
  const x1 = SLAB_DEPTH_M - 0.1
  const z0 = -0.1
  const z1 = SLAB_LENGTH_M - 0.1
  const rect = (za: number): Pt[] => [
    [x0, za],
    [x1, za],
    [x1, z1],
    [x0, z1],
  ]
  const top = GROUND_Y + raw.building129.heightM
  // 아래층 덩어리 윗면은 집에서 가장 낮은 바닥(현관 타일 ENTRY_Z)보다 아래에 둔다 — 옥상 색 윗면이 현관 바닥 위로 비치지 않게
  const floorTop = ENTRY_Z / 1000 - 0.04
  const ceilBottom = H / 1000 + 0.03
  const B = new Builder()
  const common = {
    v0: 0,
    storey: STOREY_M,
    wall: new THREE.Color('#ffffff'),
    roof: new THREE.Color(COMPLEX_ROOF),
    detail: false,
    uOff: 0,
  }
  addApartment(B, { ...common, pts: rect(z0), base: GROUND_Y - BURY_M, top: floorTop, crown: false }, [])
  addApartment(B, { ...common, pts: rect(z0), base: ceilBottom, top }, [])
  addApartment(B, { ...common, pts: rect(9.12), base: floorTop, top: ceilBottom, crown: false }, [])
  return B.build()
}


/**
 * 해 그림자를 드리우는 덩어리(sunShadow.ts 깊이 그림용): 건물 외곽선을 그대로 세운 기둥 + 우리 동 + 저층 주택 상자.
 * 벽기둥·코어 같은 요철은 뺀다 — 입면 텍스처에 이미 그늘이 있고, 깊이 그림 해상도(0.4m)로는 얼룩만 생긴다.
 * houses = groundGeometry().houses
 */
export function shadowCasterGeometry(houses: number[]) {
  const pos: number[] = []
  const prism = (pts: Pt[], y0: number, y1: number) => {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]
      const b = pts[(i + 1) % pts.length]
      pos.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y0, a[1], b[0], y1, b[1], a[0], y1, a[1])
    }
    const tris = THREE.ShapeUtils.triangulateShape(
      pts.map(([x, z]) => new THREE.Vector2(x, z)),
      [],
    )
    for (const tri of tris) for (const i of tri) pos.push(pts[i][0], y1, pts[i][1])
  }
  for (const b of raw.buildings) {
    if (b.id === OUR_BUILDING_ID) continue
    const fix = buildingFix(b)
    const ground = elevationToY(fix.ground ?? b.ground)
    const tall = b.kind === 'apartments' && b.heightM > 20
    prism(
      b.polygon.map(([e, n]) => localToModel(e, n)),
      ground - BURY_M,
      ground + (tall ? b.heightM : (fix.heightM ?? b.heightM)),
    )
  }
  prism(
    [
      [-0.1, -0.1],
      [SLAB_DEPTH_M - 0.1, -0.1],
      [SLAB_DEPTH_M - 0.1, SLAB_LENGTH_M - 0.1],
      [-0.1, SLAB_LENGTH_M - 0.1],
    ],
    GROUND_Y - BURY_M,
    GROUND_Y + raw.building129.heightM,
  )
  for (let i = 0; i < houses.length; i += 8) {
    const [x, y, z, w, d, h, rot] = houses.slice(i, i + 7)
    const c = Math.cos(rot)
    const s = Math.sin(rot)
    const corner = (u: number, v: number): Pt => [x + (u * w * c + v * d * s) / 2, z + (-u * w * s + v * d * c) / 2]
    prism([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], y, y + h * 1.02)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  return g
}

/**
 * 지면 — 집 중심에서 퍼지는 극좌표 격자 지형 + OSM 도로 띠 + 나무 덩어리 자리.
 * 높이는 이웃 건물 지반고와 지평선 표본(남쪽 200m 대학 언덕 등)을 역거리 가중으로 섞는다.
 * 공원·숲(OSM)과 건물에서 먼 비탈은 숲 색, 운동장은 흙/인조잔디 색.
 */
export const TERRAIN_RADIUS = 820
const TREE_RADIUS = 450

function inPoly(x: number, z: number, poly: Pt[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]
    const [xj, zj] = poly[j]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

export function groundGeometry(withTrees: boolean) {
  const samples: [number, number, number][] = []
  const centroids: Pt[] = []
  const footprints = raw.buildings.map((b) => b.polygon.map(([e, n]) => localToModel(e, n)))
  for (const b of raw.buildings) {
    let ex = 0
    let ny = 0
    for (const [e, n] of b.polygon) {
      ex += e
      ny += n
    }
    const [x, z] = localToModel(ex / b.polygon.length, ny / b.polygon.length)
    samples.push([x, z, elevationToY(buildingFix(b).ground ?? b.ground)])
    centroids.push([x, z])
  }
  for (const h of raw.horizon) {
    if (h.distM > TERRAIN_RADIUS + 100) continue
    const a = THREE.MathUtils.degToRad(h.az)
    const [x, z] = localToModel(h.distM * Math.sin(a), h.distM * Math.cos(a))
    samples.push([x, z, elevationToY(h.peakElevM - horizonBias(h.distM))])
  }
  // 우리 동 둘레 거리뷰 지면 고도(siteGround.ts)
  samples.push(...siteAltSamples())
  const heightAt = (x: number, z: number) => {
    let ws = 0
    let hs = 0
    for (const [sx, sz, sy] of samples) {
      const d2 = (sx - x) ** 2 + (sz - z) ** 2 + 900
      const w = 1 / (d2 * Math.sqrt(d2))
      ws += w
      hs += w * sy
    }
    return hs / ws
  }
  const greens = osm.areas.filter((a) => a.kind === 'green').map((a) => a.pts.map(([e, n]) => localToModel(e, n)))
  const pitches = osm.areas.filter((a) => a.kind === 'pitch').map((a) => a.pts.map(([e, n]) => localToModel(e, n)))
  /** 가장 가까운 OSM 건물 중심까지 거리(m) */
  const nearBuilding = (x: number, z: number) => {
    let near = Infinity
    for (const [bx, bz] of centroids) near = Math.min(near, (bx - x) ** 2 + (bz - z) ** 2)
    return Math.sqrt(near)
  }
  /**
   * 0 = 시가지, 1 = 숲. OSM 공원·숲과 비탈(경사 12% 이상, 대학 언덕·산자락)만 숲으로 본다.
   * OSM 에 건물이 비어 있는 평지는 숲이 아니라 지도에 안 올라간 저층 주택가(남쪽 일대)다.
   */
  const woodAt = (x: number, z: number) => {
    if (greens.some((p) => inPoly(x, z, p))) return 1
    const slope = Math.hypot(heightAt(x + 6, z) - heightAt(x - 6, z), heightAt(x, z + 6) - heightAt(x, z - 6)) / 12
    return THREE.MathUtils.smoothstep(slope, 0.08, 0.2)
  }

  // ── 지형
  const rings = 48
  const segs = 180
  const pos: number[] = []
  const col: number[] = []
  const uv: number[] = []
  const woods: number[] = [] // 숲 정도(0~1) — 재질 셰이더가 숲 텍스처와 섞는다
  const yards: number[] = []
  const wood = new THREE.Color('#627d4c')
  const woodDark = new THREE.Color('#4c693e')
  const urban = new THREE.Color('#b4b2a8')
  const paved = new THREE.Color('#a3a5a3')
  const asphalt = new THREE.Color('#8d8f90')
  const pitch = new THREE.Color('#3f7f56') // 학교 운동장 녹색 인조잔디
  const c = new THREE.Color()
  const [cx, , cz] = HOUSE_CENTER.toArray()
  for (let r = 0; r <= rings; r++) {
    const rad = TERRAIN_RADIUS * (r / rings) ** 1.5
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2
      const x = cx + rad * Math.cos(a)
      const z = cz + rad * Math.sin(a)
      // 단지 지면 메시가 덮는 곳은 그 아래로 내린다: 설계 지면이 언덕을 깎은 곳은 깎인 높이에서부터
      const cell = Math.max(TERRAIN_RADIUS * ((r + 1) / rings) ** 1.5 - rad, (rad * Math.PI * 2) / segs)
      pos.push(x, Math.min(heightAt(x, z), siteFloorY(heightAt, x, z, cell)) - 0.6 - siteLower(x, z), z)
      uv.push(x / 30, z / 30)
      const n = noise2(x / 40, z / 40)
      // 아파트 단지 마당(건물 40m 안)은 비탈이어도 포장·조경 — 숲 텍스처를 줄인다
      const yard = THREE.MathUtils.smoothstep(nearBuilding(x, z), 18, 40)
      yards.push(yard)
      const wv = woodAt(x, z) * yard
      c.copy(n < 0.35 ? paved : urban).lerp(n > 0.5 ? wood : woodDark, 0.2)
      // 아파트 동 사이 마당은 대부분 아스팔트 길·주차장
      c.lerp(asphalt, (1 - yard) * 0.55)
      if (pitches.some((p) => inPoly(x, z, p))) c.copy(pitch)
      col.push(c.r, c.g, c.b)
      woods.push(wv)
    }
  }
  const idx: number[] = []
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * segs + s
      const b = r * segs + ((s + 1) % segs)
      idx.push(a, a + segs, b, b, a + segs, b + segs)
    }
  }
  const terrain = new THREE.BufferGeometry()
  terrain.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  terrain.setIndex(idx)
  terrain.computeVertexNormals()
  // 비탈은 숲, 해 쪽 사면은 밝게 — 정점 색에 구워 둔다
  const nrm = terrain.getAttribute('normal')
  const shades: number[] = []
  for (let i = 0; i < nrm.count; i++) {
    const up = nrm.getY(i) < 0 ? -1 : 1
    const steep = THREE.MathUtils.smoothstep(1 - Math.abs(nrm.getY(i)), 0.04, 0.2)
    woods[i] = Math.max(woods[i], steep * yards[i])
    const lit = Math.max(0, up * (nrm.getX(i) * SUN_DIR.x + nrm.getY(i) * SUN_DIR.y + nrm.getZ(i) * SUN_DIR.z))
    const k = 0.7 + 0.6 * lit
    shades.push(k)
    for (let j = 0; j < 3; j++) col[i * 3 + j] *= k
  }
  terrain.setAttribute('wood', new THREE.Float32BufferAttribute(woods, 1))
  terrain.setAttribute('shade', new THREE.Float32BufferAttribute(shades, 1))
  terrain.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  terrain.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  terrain.deleteAttribute('normal')

  // ── 도로: OSM 선을 폭만큼 띠로, 지형을 따라 15m 마다 끊어 올린다
  const rp: number[] = []
  const rc: number[] = []
  const lift = 0.9
  const centreLine = new THREE.Color('#c9a53a').multiplyScalar(0.95 + 0.25 * SUN_DIR.y)
  for (const road of osm.roads) {
    const pts = road.pts.map(([e, n]) => localToModel(e, n))
    c.set(road.w >= 10 ? '#6c6e70' : road.w >= 4 ? '#858784' : '#b3a995').multiplyScalar(0.95 + 0.25 * SUN_DIR.y)
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i]
      const [bx, bz] = pts[i + 1]
      const len = Math.hypot(bx - ax, bz - az)
      if (len < 0.1 || Math.hypot(ax - cx, az - cz) > TERRAIN_RADIUS) continue
      const nx = (-(bz - az) / len) * road.w * 0.5
      const nz = ((bx - ax) / len) * road.w * 0.5
      const steps = Math.ceil(len / 15)
      for (let k = 0; k < steps; k++) {
        const t0 = k / steps
        const t1 = (k + 1) / steps
        const p0x = ax + (bx - ax) * t0
        const p0z = az + (bz - az) * t0
        const p1x = ax + (bx - ax) * t1
        const p1z = az + (bz - az) * t1
        if (inSite((p0x + p1x) / 2, (p0z + p1z) / 2)) continue
        const y0 = heightAt(p0x, p0z) + lift
        const y1 = heightAt(p1x, p1z) + lift
        // 위를 보는 면: (p0−n, p1−n, p1+n), (p0−n, p1+n, p0+n)
        const q = [
          [p0x - nx, y0, p0z - nz],
          [p1x - nx, y1, p1z - nz],
          [p1x + nx, y1, p1z + nz],
          [p0x - nx, y0, p0z - nz],
          [p1x + nx, y1, p1z + nz],
          [p0x + nx, y0, p0z + nz],
        ]
        for (const v of q) {
          rp.push(v[0], v[1], v[2])
          rc.push(c.r, c.g, c.b)
        }
        // 차도 가운데 황색 중앙선(거리뷰: 단지 둘레 길과 대학 서경로 모두 황색 실선). 보행로·골목은 뺀다
        if (road.w >= 6) {
          const k = 0.1 / (road.w * 0.5)
          const ly = 0.14
          for (const [vx, vy, vz] of [
            [p0x - nx * k, y0 + ly, p0z - nz * k],
            [p1x - nx * k, y1 + ly, p1z - nz * k],
            [p1x + nx * k, y1 + ly, p1z + nz * k],
            [p0x - nx * k, y0 + ly, p0z - nz * k],
            [p1x + nx * k, y1 + ly, p1z + nz * k],
            [p0x + nx * k, y0 + ly, p0z + nz * k],
          ]) {
            rp.push(vx, vy, vz)
            rc.push(centreLine.r, centreLine.g, centreLine.b)
          }
        }
      }
    }
  }
  // ── 주차된 차: 우리 동 둘레는 지도·거리뷰로 확인한 주차칸, 이웃 동 쪽은 길가 전형 칸(siteGround.ts, 미확인). 예전의 절차 생성 주차칸은 근거가 없어 뺐다
  const cars: number[] = withTrees ? siteCars(heightAt) : []
  const blocked = (x: number, z: number) => footprints.some((p) => inPoly(x, z, p))
  // ── 옹벽: 숲 비탈을 깎아 낸 길(이면도로 등) 오르막 쪽에 화강석 옹벽. 거리뷰(nv-l4·h4)에서 본 회백색 석축
  const wallTop = new THREE.Color('#b9b5ab')
  const wallBot = new THREE.Color('#8f8b82')
  for (const road of osm.roads) {
    if (road.w < 4) continue
    const pts = road.pts.map(([e, n]) => localToModel(e, n))
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i]
      const [bx, bz] = pts[i + 1]
      const len = Math.hypot(bx - ax, bz - az)
      if (len < 2 || Math.hypot((ax + bx) / 2 - cx, (az + bz) / 2 - cz) > 420) continue
      const tx = (bx - ax) / len
      const tz = (bz - az) / len
      const steps = Math.ceil(len / 8)
      for (const side of [-1, 1]) {
        const off = road.w / 2 + 0.4
        for (let k = 0; k < steps; k++) {
          const s0 = (len * k) / steps
          const s1 = (len * (k + 1)) / steps
          const P = (sv: number): [number, number] => [ax + tx * sv - tz * off * side, az + tz * sv + tx * off * side]
          const [mx, mz] = P((s0 + s1) / 2)
          const rise = heightAt(mx - tz * 7 * side, mz + tx * 7 * side) - heightAt(mx, mz)
          if (rise < 2 || woodAt(mx - tz * 7 * side, mz + tx * 7 * side) < 0.4 || blocked(mx, mz) || inSite(mx, mz, 4)) continue
          const hgt = Math.min(6, rise * 0.9)
          const [p0x, p0z] = P(s0)
          const [p1x, p1z] = P(s1)
          const y0 = heightAt(p0x, p0z) + lift - 0.4
          const y1 = heightAt(p1x, p1z) + lift - 0.4
          const lo0 = [p0x, y0, p0z]
          const lo1 = [p1x, y1, p1z]
          const hi0 = [p0x, y0 + hgt, p0z]
          const hi1 = [p1x, y1 + hgt, p1z]
          // 양면(감기 방향 둘 다) — 길에서도 비탈 위에서도 보인다
          for (const tri of [
            [lo0, lo1, hi1],
            [lo0, hi1, hi0],
            [lo0, hi1, lo1],
            [lo0, hi0, hi1],
          ])
            for (const v of tri) {
              rp.push(v[0], v[1], v[2])
              const cc = v[1] > Math.min(y0, y1) + hgt * 0.5 ? wallTop : wallBot
              rc.push(cc.r, cc.g, cc.b)
            }
        }
      }
    }
  }
  const roads = new THREE.BufferGeometry()
  roads.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3))
  roads.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3))

  // ── 나무 자리: 지터 격자. 숲(대학 언덕·산자락)은 수관을 빽빽이 세워 평면 텍스처가 벽처럼 보이지 않게,
  // 단지 안 빈터는 조경수로 드문드문. 항공뷰(2009-03, 2025 위성)에서 언덕 숲은 회갈색 낙엽수 사이에
  // 소나무 군락이 덩어리로 섞여 있다 → 저주파 잡음으로 군락을 나눈다
  const trees: number[] = [] // x, y, z, 크기 — 낙엽수(겨울 가지 덩어리)
  const pines: number[] = [] // x, y, z, 크기 — 소나무
  const rocks: number[] = [] // x, y, z, 크기 — 비탈의 화강암 노두
  if (withTrees) {
    const step = 6
    for (let gx = cx - TREE_RADIUS; gx <= cx + TREE_RADIUS; gx += step) {
      for (let gz = cz - TREE_RADIUS; gz <= cz + TREE_RADIUS; gz += step) {
        const h = hash(gx * 13.1 + gz * 7.7)
        const x = gx + (hash(h * 91) - 0.5) * step
        const z = gz + (hash(h * 37) - 0.5) * step
        const d = Math.hypot(x - cx, z - cz)
        if (d > TREE_RADIUS || d < 15) continue
        const w = woodAt(x, z)
        const near = nearBuilding(x, z)
        // 숲 안: 가까울수록 빽빽(멀면 지형 텍스처가 대신한다)
        const dense = w > 0.5 && near > 14 ? (d < 320 ? 0.92 : 0.28) : 0
        const edge = w > 0.15 && w <= 0.5 ? 0.3 : 0
        const yard = near < 55 ? 0.05 : 0
        if (h > Math.max(dense, edge, yard)) continue
        // 단지 가까이 평지에 홀로 선 덩어리(근거 없는 나무)는 두지 않는다 — 숲 안만
        if (h > dense && d < 300) continue
        // 건물 안(조감도에서 보이는 우리 동 아래 포함)에는 심지 않는다. 우리 동 둘레는 위성으로 확인한 자리에만(siteGround.ts)
        if (footprints.some((p) => inPoly(x, z, p)) || inSite(x, z, 3) || inSchoolYard(x, z)) continue
        const k = 0.8 + 0.45 * hash(h * 53)
        // 가파른 숲 비탈엔 나무 대신 화강암 노두(대학 언덕 동쪽 절벽, 항공뷰 nv-a5)
        if (w > 0.5 && d > 300 && d < 420 && hash(h * 31) < 0.09) {
          const sl = Math.hypot(heightAt(x + 5, z) - heightAt(x - 5, z), heightAt(x, z + 5) - heightAt(x, z - 5)) / 10
          if (sl > 0.22) {
            rocks.push(x, heightAt(x, z) - 1.2, z, k)
            continue
          }
        }
        const pine = w > 0.5 && (noise2(x / 38 + 11, z / 38 - 4) > 0.6 || hash(h * 71) < 0.07)
        ;(pine ? pines : trees).push(x, heightAt(x, z) - 0.6, z, k)
      }
    }
  }
  // ── OSM 에 없는 저층 주택가 채우기: 숲·도로·기존 건물에서 떨어진 평지에 작은 상자
  const roadCell = new Set<string>()
  const CELL = 4
  for (const road of osm.roads) {
    if (road.w < 4) continue
    const pts = road.pts.map(([e, n]) => localToModel(e, n))
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i]
      const [bx, bz] = pts[i + 1]
      const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 2)
      const r = Math.ceil((road.w / 2 + 3) / CELL)
      for (let k = 0; k <= steps; k++) {
        const qx = Math.floor((ax + ((bx - ax) * k) / steps) / CELL)
        const qz = Math.floor((az + ((bz - az) * k) / steps) / CELL)
        for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) roadCell.add(`${qx + dx},${qz + dz}`)
      }
    }
  }
  const houses: number[] = [] // x, 밑동 y, z, 폭, 깊이, 높이, 회전, 색 난수
  const HSTEP = 13
  for (let gx = cx - 680; gx <= cx + 680; gx += HSTEP) {
    for (let gz = cz - 680; gz <= cz + 680; gz += HSTEP) {
      const h = hash(gx * 3.7 + gz * 11.3)
      if (h > 0.86) continue
      const x = gx + (hash(h * 17) - 0.5) * 3
      const z = gz + (hash(h * 29) - 0.5) * 3
      const d = Math.hypot(x - cx, z - cz)
      if (d < 60 || d > 680) continue
      if (roadCell.has(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`)) continue
      if (woodAt(x, z) > 0.3 || nearBuilding(x, z) < 40) continue
      if (pitches.some((p) => inPoly(x, z, p)) || inSite(x, z, 6)) continue
      const floors = 2 + Math.floor(hash(h * 41) * 3)
      houses.push(x, heightAt(x, z) - 1, z, 8 + 4 * hash(h * 5), 7 + 4 * hash(h * 7), floors * 2.9 + 1, (hash(h * 13) - 0.5) * 0.5, hash(h * 19))
    }
  }
  // 우리 동 둘레 정밀 지면·소품·확인된 나무
  const site = siteGeometry(heightAt)
  const siteRing = siteGeometry(heightAt, true)
  const yardTrees = withTrees ? siteTrees(heightAt) : { trees: [], pines: [] }
  pines.push(...yardTrees.pines)
  // 여름: 단지 활엽수는 가지(줄기) 평면 위에 잎 덩어리를 하나씩 얹는다
  for (let i = 0; i < yardTrees.trees.length; i += 4) trees.push(yardTrees.trees[i], yardTrees.trees[i + 1], yardTrees.trees[i + 2], yardTrees.trees[i + 3] * 1.15)
  const props = withTrees ? siteProps(heightAt) : null
  const wallRocks = withTrees ? siteRocks(heightAt) : []
  // ── 가로등: 길 따라 일정 간격으로 양쪽에 번갈아(자리는 임의 — 실제 위치를 확인한 것은 아니다)
  const lampSpots: number[] = [] // x, 바닥 y, z, 등 높이, 색 난수
  if (withTrees) {
    const siteY = makeYAt(heightAt)
    const groundY = (x: number, z: number) => {
      if (!inSite(x, z)) return heightAt(x, z) + lift
      const [e, n] = modelToLocal(x, z)
      return siteY(e, n)
    }
    osm.roads.forEach((road, ri) => {
      const pts = road.pts.map(([e, n]) => localToModel(e, n))
      const walk = road.w < 4
      const gap = walk ? 20 : road.w >= 10 ? 32 : 24
      const off = road.w / 2 + (walk ? 0.5 : 1)
      const tall = walk ? 4 : road.w >= 10 ? 9 : 6
      let run = gap * (0.2 + 0.8 * hash(ri * 7.31 + 1))
      let side = hash(ri * 3.17 + 2) > 0.5 ? 1 : -1
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, az] = pts[i]
        const [bx, bz] = pts[i + 1]
        const len = Math.hypot(bx - ax, bz - az)
        if (len < 0.1) continue
        const tx = (bx - ax) / len
        const tz = (bz - az) / len
        for (; run <= len; run += gap, side = -side) {
          const x = ax + tx * run - tz * off * side
          const z = az + tz * run + tx * off * side
          if (Math.hypot(x - cx, z - cz) > 460 || blocked(x, z)) continue
          let crowded = false
          for (let k = 0; k < lampSpots.length && !crowded; k += 5) crowded = (lampSpots[k] - x) ** 2 + (lampSpots[k + 2] - z) ** 2 < 12 * 12
          if (crowded) continue
          lampSpots.push(x, groundY(x, z), z, tall, hash(x * 5.3 + z * 9.1))
        }
        run -= len
      }
    })
  }
  const lamps = lampSpots.length ? lampGeometry(lampSpots) : null
  return { terrain, roads, trees, pines, rocks, houses, cars, site, siteRing, branchTrees: yardTrees.trees, props, wallRocks, lamps }
}

/** 정점 색 굽기(부드러운 법선): 위가 밝고, 해(남남서) 쪽 면이 밝고, 밑은 어둡다 */
/**
 * 가로등 세 메시: 기둥(정점 색), 등 머리 불빛(점), 바닥에 떨어지는 빛(땅에 깔린 사각형, 더해 그린다).
 * 실제 조명이 아니라 그림만 얹는 것이라 등 개수와 상관없이 그리기 호출은 세 번이다.
 */
function lampGeometry(spots: number[]) {
  const pp: number[] = []
  const pc: number[] = []
  const hp: number[] = []
  const hc: number[] = []
  const lp: number[] = []
  const lu: number[] = []
  const lc: number[] = []
  const c = new THREE.Color()
  const warm = new THREE.Color('#ffb066')
  const white = new THREE.Color('#ffe9cf')
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, k: number) => {
    const v = [
      [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
      [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
    ]
    const faces: [number[], number][] = [
      [[0, 4, 5, 1], 0.7], [[1, 5, 6, 2], 0.85], [[2, 6, 7, 3], 1], [[3, 7, 4, 0], 0.8], [[4, 7, 6, 5], 1.1],
    ]
    for (const [f, sh] of faces)
      for (const i of [f[0], f[1], f[2], f[0], f[2], f[3]]) {
        pp.push(v[i][0], v[i][1], v[i][2])
        pc.push(0.36 * k * sh, 0.37 * k * sh, 0.39 * k * sh)
      }
  }
  for (let i = 0; i < spots.length; i += 5) {
    const [x, y, z, tall, r] = spots.slice(i, i + 5)
    box(x - 0.08, y - 1, z - 0.08, x + 0.08, y + tall, z + 0.08, 1)
    box(x - 0.28, y + tall, z - 0.16, x + 0.28, y + tall + 0.14, z + 0.16, 1.2)
    // 나트륨등(주황) 과 LED(따뜻한 흰색) 가 섞여 있다
    c.copy(warm).lerp(white, r > 0.6 ? 0.75 : 0.1).multiplyScalar(0.8 + 0.4 * ((r * 13) % 1))
    hp.push(x, y + tall - 0.05, z)
    hc.push(c.r, c.g, c.b)
    const rad = tall * 2.1 + 2
    const yy = y + 0.25
    const q = [
      [-1, -1], [1, -1], [1, 1],
      [-1, -1], [1, 1], [-1, 1],
    ]
    for (const [u, w] of q) {
      // 위를 보는 면이 되게(+y 법선): (x, z) 를 시계 반대로
      lp.push(x + u * rad, yy, z - w * rad)
      lu.push(u * 0.5 + 0.5, w * 0.5 + 0.5)
      lc.push(c.r, c.g, c.b)
    }
  }
  const make = (pos: number[], col: number[], uv?: number[]) => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    return g
  }
  return { poles: make(pp, pc), heads: make(hp, hc), pools: make(lp, lc, lu) }
}

/** 가운데가 밝고 가장자리로 스러지는 둥근 빛(등 머리 번짐·바닥 빛 공용) */
export function lampTexture() {
  const cv = document.createElement('canvas')
  cv.width = cv.height = 128
  const g = cv.getContext('2d')!
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.12, 'rgba(255,255,255,0.72)')
  grad.addColorStop(0.4, 'rgba(255,255,255,0.26)')
  grad.addColorStop(0.75, 'rgba(255,255,255,0.05)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function bakeCanopy(g: THREE.BufferGeometry, top: number) {
  g.computeVertexNormals()
  const p = g.getAttribute('position')
  const n = g.getAttribute('normal')
  const col: number[] = []
  for (let i = 0; i < p.count; i++) {
    const up = THREE.MathUtils.clamp(p.getY(i) / top, 0, 1)
    const sun = Math.max(0, n.getX(i) * SUN_DIR.x + n.getY(i) * SUN_DIR.y + n.getZ(i) * SUN_DIR.z)
    const k = 0.42 + 0.22 * up + 0.42 * sun
    col.push(k, k, k)
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.deleteAttribute('normal')
  return g
}

/** 울퉁불퉁한 둥근 덩어리(색인 유지 = 부드러운 음영) */
function lump(rx: number, ry: number, y: number, seed: number) {
  const ico = new THREE.IcosahedronGeometry(1, 1)
  ico.deleteAttribute('normal')
  ico.deleteAttribute('uv')
  const g = mergeVertices(ico)
  ico.dispose()
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const yy = p.getY(i)
    const z = p.getZ(i)
    const j = 0.84 + 0.3 * hash(Math.round(x * 5) * 3.1 + Math.round(yy * 5) * 5.7 + Math.round(z * 5) * 1.3 + seed)
    // 밑면은 납작하게(가지가 펼쳐진 수관)
    p.setXYZ(i, x * rx * j, (yy < 0 ? yy * 0.55 : yy) * ry * j + y, z * rx * j)
  }
  return g
}

/**
 * 겨울 낙엽수 한 그루 = 넓고 납작한 덩어리(잎 없는 가지 수관, 폭 6m·키 10m 남짓).
 * 숲에 빽빽이 세우면 수관 윗면이 오르내리며 실루엣과 음영이 생긴다. 가지 결은 재질이 숲 텍스처로 입힌다
 */
export function treeGeometry() {
  return bakeCanopy(lump(2.7, 3.3, 7.4, 0), 10.5)
}

/** 소나무 = 높은 줄기 위 우산형 짙은 수관(한국 소나무) */
export function pineGeometry() {
  return bakeCanopy(lump(2.2, 2.9, 9.4, 7), 12.2)
}

/** 바위 노두 = 낮고 넓은 덩어리 */
export function rockGeometry() {
  return bakeCanopy(lump(3.2, 1.8, 0.6, 3), 2.4)
}

/**
 * 수관 재질: 인스턴스 색 × 구운 음영 × 숲 텍스처(세계 좌표로 찍어 나무마다 결이 다르다).
 * holes > 0 이면 텍스처의 어두운 결(가지 사이 틈)을 뚫어 잎 없는 겨울 수관처럼 성글게 보이게 한다
 */
export function canopyMaterial(forest: THREE.Texture, holes = 0) {
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.forestMap = { value: forest }
    sh.defines = { ...sh.defines, HOLES: holes.toFixed(2) }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCw;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCw = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D forestMap;\nvarying vec3 vCw;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 ft = texture2D(forestMap, (vCw.xz + vec2(vCw.y * 0.7)) / 9.0).rgb;
        float fl = dot(ft, vec3(0.45, 0.4, 0.3));
        if (fl < 0.085 * HOLES) discard; // 텍스처는 선형 공간 값(가지 결·그늘 얼룩만 뚫린다)
        diffuseColor.rgb *= 0.35 + 1.25 * fl;`,
      )
  }
  mat.customProgramCacheKey = () => `canopy${holes}`
  return mat
}

/**
 * 여름 숲 수관 텍스처(한 장 = 12m): 초록 활엽수 수관 + 군락으로 몰린 짙은 소나무 + 잎 결.
 * 지형 재질(숲 정도만큼)과 수관 인스턴스 재질이 같이 쓴다.
 */
export function forestTexture(anisotropy: number) {
  const S = 256
  const cv = document.createElement('canvas')
  cv.width = S
  cv.height = S
  const c = cv.getContext('2d')!
  c.fillStyle = '#3f5a33'
  c.fillRect(0, 0, S, S)
  const blob = (x: number, y: number, r: number, col: string) => {
    c.fillStyle = col
    for (const dx of [-S, 0, S])
      for (const dy of [-S, 0, S]) {
        c.beginPath()
        c.arc(x + dx, y + dy, r, 0, Math.PI * 2)
        c.fill()
      }
  }
  // 활엽수 수관: 초록, 위쪽(해 쪽)이 밝고 아래 그늘
  for (let i = 0; i < 190; i++) {
    const x = hash(i * 1.3) * S
    const y = hash(i * 2.1) * S
    const r = 10 + hash(i * 3.7) * 11
    const l = hash(i * 4.9)
    blob(x + r * 0.2, y + r * 0.25, r, 'rgba(30,48,28,0.5)')
    blob(x, y, r * 0.9, `rgb(${84 + l * 30},${118 + l * 34},${60 + l * 20})`)
    blob(x - r * 0.25, y - r * 0.3, r * 0.5, `rgba(${126 + l * 22},${160 + l * 20},${88 + l * 14},0.55)`)
  }
  // 소나무: 군락으로 몰린 짙은 올리브 덩어리
  for (let i = 0; i < 90; i++) {
    const cxp = hash(Math.floor(i / 9) * 8.3) * S
    const cyp = hash(Math.floor(i / 9) * 4.1 + 3) * S
    const x = cxp + (hash(i * 5.3 + 1) - 0.5) * 60
    const y = cyp + (hash(i * 6.1 + 2) - 0.5) * 60
    const r = 6 + hash(i * 7.7) * 6
    blob(x, y, r, `rgb(${58 + hash(i) * 14},${70 + hash(i) * 14},${48 + hash(i) * 8})`)
    blob(x - r * 0.25, y - r * 0.3, r * 0.45, 'rgba(98,108,78,0.55)')
  }
  // 잎 결: 짧은 어두운 선
  c.lineWidth = 0.8
  for (let i = 0; i < 1800; i++) {
    const x = hash(i * 0.71) * S
    const y = hash(i * 0.53) * S
    const a = hash(i * 0.29) * Math.PI
    const l = 60 + hash(i * 0.37) * 50
    c.strokeStyle = `rgba(${l * 0.55},${l * 0.8},${l * 0.45},0.45)`
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(x + Math.cos(a) * 4, y + Math.sin(a) * 4)
    c.stroke()
  }
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = anisotropy
  return t
}

/** 지형 재질에 숲 텍스처 섞기 — 12m 반복 + 150m 규모 색 변조. 셰이더 조각만 덧붙인다 */
export function addForest(mat: THREE.MeshBasicMaterial, forest: THREE.Texture) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.forestMap = { value: forest }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float wood;\nattribute float shade;\nvarying float vWood;\nvarying float vShade;\nvarying vec2 vFor;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWood = wood;\nvShade = shade;\nvFor = position.xz;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D forestMap;\nvarying float vWood;\nvarying float vShade;\nvarying vec2 vFor;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 fc = texture2D(forestMap, vFor / 12.0).rgb;
        vec3 big = texture2D(forestMap, vFor / 150.0 + 0.37).rgb;
        fc *= 0.85 + 1.4 * (big.g - 0.4);
        diffuseColor.rgb = mix(diffuseColor.rgb, fc * vShade * diffuse, smoothstep(0.15, 0.6, vWood));`,
      )
  }
}

/** 저층 주택 한 채 = 지붕 없는 상자(벽) + 지붕 판. 밑동 원점, 크기 1 */
export function houseGeometries() {
  const walls = new THREE.BoxGeometry(1, 1, 1).toNonIndexed()
  walls.translate(0, 0.5, 0)
  const p = walls.getAttribute('position')
  const n = walls.getAttribute('normal')
  const keep: number[] = []
  const col: number[] = []
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(n.getY(i)) > 0.5) continue
    keep.push(p.getX(i), p.getY(i), p.getZ(i))
    // 해 쪽 벽은 밝게, 아래로 갈수록 살짝 어둡게
    const k = (0.62 + 0.5 * Math.max(0, n.getX(i) * sunH.x + n.getZ(i) * sunH.y)) * (0.85 + 0.15 * p.getY(i))
    col.push(k, k, k)
  }
  const wallGeo = new THREE.BufferGeometry()
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3))
  wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  const roofGeo = new THREE.PlaneGeometry(1.06, 1.06).rotateX(-Math.PI / 2).translate(0, 1.02, 0)
  roofGeo.deleteAttribute('uv')
  roofGeo.deleteAttribute('normal')
  walls.dispose()
  return { wallGeo, roofGeo }
}
/**
 * 저층 주택 벽 재질: 벽면에 층마다 창을 그려 넣는다(세계 좌표로 칸을 나눠 집마다 다르다). 밤에는 일부 창에 불이 켜진다.
 * 멀리서는 창이 점으로 깜박이므로 350m 밖부터 스러진다
 */
export function houseMaterial() {
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = NIGHT.uNight
    sh.uniforms.uLit = NIGHT.uLit
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHw;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvHw = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;')
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform float uNight;
        uniform float uLit;
        varying vec3 vHw;
        float hhash(vec2 p) {
          p = fract(p * vec2(0.1031, 0.1030));
          p += dot(p, p.yx + 33.33);
          return fract((p.x + p.y) * p.x);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        vec3 hn = normalize(cross(dFdx(vHw), dFdy(vHw)));
        if (abs(hn.y) < 0.5) {
          vec2 cell = vec2(dot(vHw.xz, vec2(-hn.z, hn.x)) / 3.3, vHw.y / 2.9);
          vec2 f = fract(cell);
          float h = hhash(floor(cell) + floor(hn.xz * 2.0 + 0.5) * 7.0);
          float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.32, f.y) * step(f.y, 0.78) * step(0.22, h);
          win *= 1.0 - smoothstep(350.0, 600.0, distance(vHw, cameraPosition));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.25, 0.28) * diffuse * (0.7 + 0.6 * h), win);
          diffuseColor.rgb += vec3(1.0, 0.82, 0.55) * 0.85 * win * step(fract(h * 7.31), uLit * 0.8) * uNight;
        }`,
      )
  }
  return mat
}
export const HOUSE_WALLS = ['#a8695a', '#d8d5ce', '#b47c66', '#cfcbc2', '#9a5e50', '#e0ddd6']
/** 17층에서 내려다보면 가장 많이 보이는 것: 녹색 방수 페인트 옥상, 청색, 회색, 적갈색 */
export const HOUSE_ROOFS = ['#5f8f6c', '#5f8f6c', '#4f7fae', '#8e908f', '#8a5848', '#6a9a78', '#9a9c9a']

/** 승용차 한 대(길이 방향 = x): 차체 + 어두운 유리 캐빈. 위가 밝도록 정점 색을 굽는다 */
export function carGeometry() {
  const parts: [THREE.BoxGeometry, number][] = [
    [new THREE.BoxGeometry(4.5, 0.75, 1.8).translate(0, 0.55, 0), 1],
    [new THREE.BoxGeometry(2.5, 0.55, 1.6).translate(-0.2, 1.2, 0), 0],
  ]
  const pos: number[] = []
  const col: number[] = []
  for (const [g, body] of parts) {
    const ng = g.toNonIndexed()
    const p = ng.getAttribute('position')
    const n = ng.getAttribute('normal')
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i))
      const top = n.getY(i) > 0.5
      // 차체 옆은 그늘, 캐빈 옆 = 짙은 유리, 지붕은 도장색
      const k = top ? 1 : body ? 0.7 + 0.25 * Math.max(0, n.getX(i) * sunH.x + n.getZ(i) * sunH.y) : 0.22
      col.push(k, k, k)
    }
    g.dispose()
    ng.dispose()
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  return g
}
/** 주차된 차 색 — 흰색·은색·회색·검정이 대부분 */
export const CAR_COLORS = ['#e8e8e6', '#e8e8e6', '#e0e1e0', '#b9bcbe', '#a5a8aa', '#6e7174', '#2a2c2f', '#232527', '#3b4250', '#6a2d2a', '#d9d6cc']

/** 여름 활엽수 수관(초록) — 계절은 사용자 요청으로 겨울에서 여름으로 바꿨다 */
export const TREE_COLORS = ['#6f8f4c', '#7b9a56', '#648446', '#86a25a', '#5c7a42', '#769450']
/** 소나무(짙은 올리브) */
export const PINE_COLORS = ['#46523a', '#4d5a40', '#3f4a35', '#55603f']
/** 화강암 노두(밝은 회백색) */
export const ROCK_COLORS = ['#b4b0a6', '#a8a49b', '#bdb9b0']
