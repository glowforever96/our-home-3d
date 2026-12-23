import * as THREE from 'three'
import { NIGHT } from './daylight'

/**
 * 아파트 입면 — 2026-02 네이버 거리뷰(우리 단지)를 보고 요소별로 그린 텍스처와 세대별 변화 셰이더.
 *
 * 입면 모듈 = 한 세대 폭(UNIT_M) × 한 층. 짝수/홀수 모듈은 좌우 대칭(계단식 두 세대가 코어를 사이에 두고 마주 봄)이라
 * 셰이더가 홀수 칸을 뒤집어 읽는다. 아틀라스 한 장에 구조가 같은 변형 두 가지(실외기·새시·확장 차이)를 나란히 두고
 * 세대 칸마다 해시로 고른다. 알파 = 유리 마스크(커튼·밝기·하늘 반사를 유리에만 준다).
 *
 * 남측(발코니면): 반쪽 백색 줄눈 띠 | 흰 벽기둥 | 발코니(새시 + 흰 난간) | 카키 벽기둥(돌출, 침실 창) | 발코니 | 회색 벽(작은 창)
 * 북측(복도·계단면): 흰 띠 | 회색 벽(침실·욕실 창) | 흰 벽기둥 | 다용도실 창(난간) | 카키 벽 | 반쪽 계단실 코어(카키 띠 + 창)
 * 측벽: 회백색 바탕에 비늘 모양 곡선 줄(3개 층에 한 줄)
 */

export const UNIT_M = 11
/** 텍스처 안 x 위치(0~1) — 지오메트리 돌출부와 맞춘다 */
export const SOUTH_PIER: readonly [number, number] = [186 / 512, 290 / 512]
export const NORTH_CORE: readonly [number, number] = [440 / 512, 1]
export const PIER_DEPTH_M = 0.9
export const CORE_DEPTH_M = 0.6

const W = 512
const HH = 128

type Ctx = CanvasRenderingContext2D

function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}

/** 색 캔버스 + 유리 마스크 캔버스 → RGBA DataTexture(아래 행 = v 0) */
export function atlas(w: number, h: number, draw: (c: Ctx, m: Ctx) => void, anisotropy: number) {
  const mk = () => {
    const cv = document.createElement('canvas')
    cv.width = w
    cv.height = h
    return cv.getContext('2d', { willReadFrequently: true })!
  }
  const c = mk()
  const m = mk()
  m.fillStyle = '#000'
  m.fillRect(0, 0, w, h)
  draw(c, m)
  const col = c.getImageData(0, 0, w, h).data
  const msk = m.getImageData(0, 0, w, h).data
  const data = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    const src = y * w * 4
    const dst = (h - 1 - y) * w * 4
    for (let x = 0; x < w * 4; x += 4) {
      data[dst + x] = col[src + x]
      data[dst + x + 1] = col[src + x + 1]
      data[dst + x + 2] = col[src + x + 2]
      data[dst + x + 3] = msk[src + x]
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = anisotropy
  t.needsUpdate = true
  return t
}

const rect = (c: Ctx, col: string, x: number, y: number, w: number, h: number) => {
  c.fillStyle = col
  c.fillRect(x, y, w, h)
}

/** 유리 한 판: 위는 하늘 반사로 밝고 아래로 청록이 짙어진다 */
function glass(c: Ctx, m: Ctx, x: number, y: number, w: number, h: number, tone = 0, mask = 1) {
  const g = c.createLinearGradient(0, y, 0, y + h)
  const k = 1 + tone
  // 로드뷰(2026-02): 발코니 유리는 하늘이 비쳐 옅은 청록이다. 아래로 갈수록 실내가 비쳐 짙어진다
  g.addColorStop(0, `rgb(${150 * k},${196 * k},${202 * k})`)
  g.addColorStop(0.3, `rgb(${92 * k},${148 * k},${156 * k})`)
  g.addColorStop(1, `rgb(${44 * k},${82 * k},${92 * k})`)
  c.fillStyle = g
  c.fillRect(x, y, w, h)
  const v = Math.round(255 * mask)
  m.fillStyle = `rgb(${v},${v},${v})`
  m.fillRect(x, y, w, h)
}

/** 알루미늄 새시: 바깥 틀 + 세로 문짝 */
function sash(c: Ctx, m: Ctx, x: number, y: number, w: number, h: number, panes: number, tone = 0) {
  glass(c, m, x, y, w, h, tone)
  c.fillStyle = '#e2e3e1'
  m.fillStyle = '#000'
  const f = 2.5
  for (const [a, b, cw, ch] of [
    [x, y, w, f],
    [x, y + h - f, w, f],
    [x, y, f, h],
    [x + w - f, y, f, h],
  ])
    c.fillRect(a, b, cw, ch), m.fillRect(a, b, cw, ch)
  for (let i = 1; i < panes; i++) {
    const px = x + (w * i) / panes - 1.5
    // 겹친 미서기 문짝 — 틀이 두 겹이라 굵다
    c.fillRect(px, y, 3, h)
    m.fillRect(px, y, 3, h)
    rect(c, 'rgba(0,0,0,0.12)', px + 3, y + f, 1.5, h - 2 * f)
  }
  // 문짝마다 반사 세기가 조금씩 다르다(미서기 앞뒤 겹)
  for (let i = 0; i < panes; i++) {
    if (i % 2) rect(c, 'rgba(20,40,45,0.12)', x + (w * i) / panes + 2, y + f, w / panes - 3, h - 2 * f)
  }
}

/** 흰 난간: 위 손잡이 + 가는 살 */
function railing(c: Ctx, m: Ctx, x: number, y: number, w: number, h: number) {
  c.fillStyle = '#ecedea'
  m.fillStyle = '#000'
  c.fillRect(x, y, w, 3)
  m.fillRect(x, y, w, 3)
  c.fillRect(x, y + h - 2, w, 2)
  m.fillRect(x, y + h - 2, w, 2)
  for (let px = x + 2; px < x + w - 1; px += 5.2) {
    c.fillStyle = '#e4e5e2'
    c.fillRect(px, y + 3, 1.3, h - 4)
    m.fillRect(px, y + 3, 1.3, h - 4)
    c.fillStyle = 'rgba(0,0,0,0.22)'
    c.fillRect(px + 1.3, y + 3, 0.8, h - 4)
  }
}

/** 실외기 + 거치대(난간 밖) */
function acUnit(c: Ctx, x: number, y: number, s = 1) {
  const w = 34 * s
  const h = 27 * s
  rect(c, 'rgba(0,0,0,0.22)', x + 2, y + 3, w, h)
  rect(c, '#e9e9e5', x, y, w, h)
  rect(c, '#cfd0cc', x, y + h - 3, w, 3)
  c.fillStyle = '#8f9290'
  c.beginPath()
  c.arc(x + w * 0.4, y + h * 0.5, h * 0.33, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = '#b7b9b6'
  c.beginPath()
  c.arc(x + w * 0.4, y + h * 0.5, h * 0.12, 0, Math.PI * 2)
  c.fill()
  // 거치대 앵글
  rect(c, '#7c7f80', x - 1, y + h, w + 2, 2)
  rect(c, '#7c7f80', x + 2, y + h, 2, 6)
  rect(c, '#7c7f80', x + w - 4, y + h, 2, 6)
}

/** 도장 벽 + 결(롤러 자국·얼룩) */
function paint(c: Ctx, col: string, x: number, y: number, w: number, h: number, seed: number) {
  rect(c, col, x, y, w, h)
  for (let i = 0; i < (w * h) / 40; i++) {
    const a = hash(seed + i * 1.37)
    const px = x + hash(seed + i * 2.11) * w
    const py = y + hash(seed + i * 3.07) * h
    c.fillStyle = a > 0.5 ? `rgba(255,255,255,${0.04 + 0.05 * a})` : `rgba(40,40,50,${0.03 + 0.05 * a})`
    c.fillRect(px, py, 1 + 2 * a, 1)
  }
}

/** 벽기둥 옆 오목한 모서리의 그늘(구운 AO) */
function aoEdge(c: Ctx, x: number, y: number, h: number, dir: 1 | -1, width = 10, k = 0.22) {
  const g = c.createLinearGradient(x, 0, x + dir * width, 0)
  g.addColorStop(0, `rgba(30,32,45,${k})`)
  g.addColorStop(1, 'rgba(30,32,45,0)')
  c.fillStyle = g
  c.fillRect(Math.min(x, x + dir * width), y, width, h)
}

/** 창대 아래 빗물 자국(옅은 세로 그늘) */
function streak(c: Ctx, x: number, y: number, w: number, h: number, k = 0.1) {
  const g = c.createLinearGradient(0, y, 0, y + h)
  g.addColorStop(0, `rgba(60,60,66,${k})`)
  g.addColorStop(1, 'rgba(60,60,66,0)')
  c.fillStyle = g
  c.fillRect(x, y, w, h)
}

const WALL = '#b9b8bb' // 회색 도장 벽(로드뷰에서는 보랏빛이 거의 없다)
const KHAKI = '#a5a291' // 웜그레이·카키 벽기둥
const WHITE = '#dfdfdc'
const CORE = '#b9b4a0' // 계단실 띠(카키보다 누렇고 밝다)
const SLAB = '#adacb2'

/** 남측 발코니 입면 모듈. ox = 아틀라스 안 x 시작, v = 변형 번호 */
function southModule(c: Ctx, m: Ctx, ox: number, v: number) {
  const X = (x: number) => ox + x
  // ── 반쪽 백색 줄눈 띠(두 세대 사이)
  paint(c, '#dddcd8', X(0), 0, 26, HH, 11 + v)
  for (let x = 3; x < 26; x += 5) rect(c, 'rgba(90,90,95,0.22)', X(x), 0, 1, HH)
  // ── 흰 벽기둥(세로 띠)들
  for (const x of [26, 178, 290, 446]) {
    paint(c, WHITE, X(x), 0, 8, HH, 20 + x)
    rect(c, 'rgba(0,0,0,0.08)', X(x + 6), 0, 2, HH)
  }
  // ── 발코니 두 칸(오목): 위 보 그늘 + 새시 + 난간
  const bays: [number, number, number][] = [
    [34, 144, 4],
    [298, 148, 4],
  ]
  for (const [bi, [x, w, panes]] of bays.entries()) {
    // 슬래브 끝 + 위 보(그늘)
    paint(c, SLAB, X(x), HH - 10, w, 10, 31 + bi)
    rect(c, '#8f9096', X(x), 0, w, 7)
    rect(c, 'rgba(0,0,0,0.25)', X(x), 7, w, 3)
    const expanded = v === 1 && bi === 0 // 확장형: 난간 없이 통유리 + 중간 가로살
    if (expanded) {
      sash(c, m, X(x + 1), 9, w - 2, HH - 20, panes, -0.04)
      rect(c, '#e2e3e1', X(x + 1), 72, w - 2, 3)
      m.fillStyle = '#000'
      m.fillRect(X(x + 1), 72, w - 2, 3)
      railing(c, m, X(x), 92, w, 26)
    } else {
      sash(c, m, X(x + 1), 9, w - 2, 64, panes, bi * 0.04)
      // 로드뷰: 칸의 반은 바닥까지 유리 + 흰 난간, 나머지 반은 창 아래가 회색 허리벽이다
      const rw = Math.round(w * 0.52)
      const rx = bi === 0 ? x + w - rw : x
      const sx = bi === 0 ? x : x + rw
      glass(c, m, X(rx + 1), 73, rw - 2, 45, -0.35, 0.6)
      rect(c, 'rgba(0,0,0,0.18)', X(rx + 1), 73, rw - 2, 10)
      railing(c, m, X(rx), 74, rw, 44)
      paint(c, WALL, X(sx), 73, w - rw, 45, 35 + bi + v)
      rect(c, '#dcdcd8', X(sx), 73, w - rw, 3)
      streak(c, X(sx + 3), 76, w - rw - 6, 34, 0.1)
    }
    aoEdge(c, X(x), 0, HH, 1, 8, 0.25)
    aoEdge(c, X(x + w), 0, HH, -1, 8, 0.25)
  }
  // ── 카키 벽기둥(돌출) + 침실 창
  paint(c, KHAKI, X(186), 0, 104, HH, 51 + v)
  rect(c, 'rgba(255,255,240,0.10)', X(186), 0, 104, 4)
  rect(c, 'rgba(0,0,0,0.10)', X(186), HH - 6, 104, 6)
  const pw = v === 0 ? 64 : 76
  const px = 186 + (104 - pw) / 2
  rect(c, 'rgba(0,0,0,0.25)', X(px - 1), 31, pw + 2, 54)
  sash(c, m, X(px), 32, pw, 50, v === 0 ? 2 : 3, 0.02)
  rect(c, '#dcdcd6', X(px - 3), 83, pw + 6, 4) // 창대
  streak(c, X(px + 4), 87, pw - 8, 36, 0.09)
  // ── 회색 벽 + 작은 창(세대 경계 쪽)
  paint(c, WALL, X(454), 0, 58, HH, 61 + v)
  rect(c, 'rgba(0,0,0,0.25)', X(465), 29, 40, 50)
  sash(c, m, X(466), 30, 38, 48, 2, -0.02)
  rect(c, '#dcdcd8', X(463), 78, 44, 3)
  streak(c, X(468), 81, 34, 40, 0.1)
  // 층마다 가로 줄눈(회색 벽)
  rect(c, 'rgba(70,70,80,0.18)', X(454), HH - 2, 58, 2)
  // ── 실외기(변형마다 자리가 다르다)
  if (v === 0) acUnit(c, X(404), 84)
  else acUnit(c, X(40), 84)
  if (v === 1) acUnit(c, X(250), 92, 0.85)
}

/** 북측 복도·계단면 모듈 */
function northModule(c: Ctx, m: Ctx, ox: number, v: number) {
  const X = (x: number) => ox + x
  paint(c, WHITE, X(0), 0, 22, HH, 70 + v)
  rect(c, 'rgba(0,0,0,0.1)', X(20), 0, 2, HH)
  paint(c, WALL, X(22), 0, 206, HH, 71 + v)
  rect(c, 'rgba(70,70,80,0.16)', X(22), HH - 3, 206, 3)
  // 침실 창(두 짝, 한 짝은 어둡게) + 욕실 작은 창
  const big = v === 0 ? [36, 124] : [30, 136]
  rect(c, 'rgba(0,0,0,0.28)', X(big[0] - 1), 27, big[1] + 2, 60)
  sash(c, m, X(big[0]), 28, big[1], 58, 2, -0.06)
  rect(c, '#dcdcd8', X(big[0] - 3), 86, big[1] + 6, 4)
  streak(c, X(big[0] + 4), 90, big[1] - 8, 36)
  sash(c, m, X(182), 26, 36, 28, 1, -0.12)
  streak(c, X(184), 56, 32, 30, 0.07)
  // 흰 벽기둥(굵다)
  paint(c, WHITE, X(228), 0, 14, HH, 72)
  rect(c, 'rgba(0,0,0,0.12)', X(240), 0, 2, HH)
  // 다용도실·주방 창(난간 달린 것도)
  paint(c, WALL, X(242), 0, 124, HH, 73 + v)
  rect(c, 'rgba(70,70,80,0.16)', X(242), HH - 3, 124, 3)
  rect(c, 'rgba(0,0,0,0.28)', X(253), 23, 104, 68)
  sash(c, m, X(254), 24, 102, 66, 2, -0.08)
  if (v === 1) railing(c, m, X(250), 60, 110, 30)
  else rect(c, '#dcdcd8', X(251), 90, 108, 4)
  streak(c, X(258), 94, 94, 34)
  paint(c, WHITE, X(366), 0, 12, HH, 74)
  // 카키 벽(코어 옆) + 작은 창
  paint(c, KHAKI, X(378), 0, 62, HH, 75 + v)
  sash(c, m, X(392), 30, 34, 40, 1, -0.1)
  rect(c, '#d4d2c8', X(390), 70, 38, 3)
  if (v === 0) acUnit(c, X(388), 92, 0.8)
  aoEdge(c, X(440), 0, HH, -1, 12, 0.3)
  // ── 반쪽 계단실 코어: 로드뷰(2026-02)에서 누런 카키 띠에 층마다 넓은 창이 하나씩 있다
  paint(c, CORE, X(440), 0, 72, HH, 76 + v)
  rect(c, 'rgba(0,0,0,0.28)', X(467), 33, 45, 46)
  sash(c, m, X(468), 34, 44, 44, 1, -0.08)
  // 계단실 창은 세대 창이 아니다: 마스크를 지워 밤에 불이 켜지지 않고 커튼·유리 변화도 받지 않게 한다
  m.fillStyle = '#000'
  m.fillRect(X(440), 0, 72, HH)
  rect(c, '#d6d3c2', X(465), 78, 47, 3)
  streak(c, X(470), 81, 42, 36, 0.08)
  // 층마다 이음매
  rect(c, 'rgba(60,58,45,0.2)', X(440), HH - 2, 72, 2)
  rect(c, 'rgba(255,255,255,0.12)', X(440), 0, 2, HH)
}

/** 아틀라스 3장 — 남측·북측(변형 2개씩), 측벽 */
export function apartmentTextures(anisotropy: number) {
  const south = atlas(
    W * 2,
    HH,
    (c, m) => {
      southModule(c, m, 0, 0)
      southModule(c, m, W, 1)
    },
    anisotropy,
  )
  const north = atlas(
    W * 2,
    HH,
    (c, m) => {
      northModule(c, m, 0, 0)
      northModule(c, m, W, 1)
    },
    anisotropy,
  )
  // 측벽: 면 폭 전체 × 3개 층. 회백 바탕에 겹친 비늘 곡선, 양 끝 모서리 띠
  const S = 512
  const end = atlas(
    S,
    S,
    (c, m) => {
      paint(c, '#d5d5d4', 0, 0, S, S, 90)
      c.strokeStyle = 'rgba(110,112,120,0.2)'
      c.lineWidth = 1.5
      const r = S / 3
      for (let row = -1; row < 4; row++) {
        const y = row * (S / 3) + S / 3
        const off = row % 2 ? r / 2 : 0
        for (let k = -1; k <= 3; k++) {
          c.beginPath()
          c.arc(off + k * r + r / 2, y + r * 0.62, r * 0.62, Math.PI * 1.08, Math.PI * 1.92)
          c.stroke()
        }
      }
      // 로드뷰: 비늘 무늬 위로 어긋난 네모 판 줄눈(밝은 가는 선)이 지나간다
      c.strokeStyle = 'rgba(245,245,245,0.5)'
      c.lineWidth = 1.5
      c.strokeRect(70, 40, 250, 300)
      c.strokeRect(200, 300, 250, 190)
      // 세로 롤러 얼룩
      for (let i = 0; i < 40; i++) rect(c, `rgba(60,60,70,${0.02 + 0.03 * hash(i)})`, hash(i * 3.1) * S, 0, 2 + 8 * hash(i * 5.3), S)
      // 발코니면 쪽 모서리에만 층마다 작은 창(발코니 옆 창) — 반대쪽은 민벽이다
      for (let k = 0; k < 3; k++) {
        const y = k * (S / 3)
        for (const x of [30]) {
          rect(c, 'rgba(0,0,0,0.25)', x - 1, y + 49, 24, 58)
          glass(c, m, x, y + 50, 22, 56, -0.1)
          rect(c, '#e0e0dd', x + 10, y + 50, 2, 56)
          rect(c, '#d6d6d2', x - 3, y + 106, 28, 3)
        }
      }
      rect(c, '#cfcfcb', 0, 0, 10, S)
      rect(c, '#cfcfcb', S - 10, 0, 10, S)
      rect(c, 'rgba(0,0,0,0.1)', 10, 0, 2, S)
      rect(c, 'rgba(0,0,0,0.1)', S - 12, 0, 2, S)
    },
    anisotropy,
  )
  end.wrapS = THREE.ClampToEdgeWrapping
  return { south, north, end }
}

/** 저층 건물 입면 종류(아틀라스 칸 번호) — siteFixes.ts 가 건물마다 고른다 */
export const LOW_FACES = { window: 0, brick: 1, glass: 2, arch: 3 } as const
const LOW_FACE_COUNT = 4

/**
 * 저층·학교·대학 건물 입면 아틀라스(한 칸 = 창 한 칸 4.5m × 한 층 3.4m, 네 종류를 가로로 나란히).
 * 벽은 흰색(정점 색 = 벽돌·석재 색과 곱해짐), 유리는 알파 마스크로 표시해 재질이 벽 색에 물들지 않게 되돌린다.
 * 0 큰 창(일반) / 1 벽돌 벽에 작은 창(초등학교 북쪽 면, 거리뷰 2026-02) / 2 유리 커튼월(대학 원통 탑) / 3 석재 벽에 아치 창(대학)
 */
export function lowTexture(anisotropy: number) {
  const CW = 128
  return atlas(
    CW * LOW_FACE_COUNT,
    96,
    (c, m) => {
      // 0 — 큰 창
      paint(c, '#f2f1ee', 0, 0, CW, 96, 140)
      rect(c, 'rgba(0,0,0,0.10)', 0, 0, CW, 8) // 층 띠(슬래브·인방)
      rect(c, 'rgba(255,255,255,0.25)', 0, 8, CW, 2)
      rect(c, 'rgba(0,0,0,0.3)', 17, 23, 94, 47)
      sash(c, m, 18, 24, 92, 45, 3, -0.15)
      rect(c, '#d8d6d0', 15, 69, 98, 4)
      streak(c, 22, 73, 84, 22, 0.08)
      // 1 — 벽돌: 켜 줄눈, 층마다 짙은 띠, 작은 창(유리블록) 위에 환기구
      let x = CW
      paint(c, '#f1efec', x, 0, CW, 96, 150)
      for (let y = 3; y < 96; y += 4) rect(c, 'rgba(60,40,36,0.10)', x, y, CW, 1)
      for (let i = 0; i < 40; i++) rect(c, `rgba(60,36,30,${0.05 + 0.08 * hash(i * 3.1)})`, x + hash(i * 1.7) * 120, Math.floor(hash(i * 2.3) * 24) * 4, 8, 3)
      rect(c, 'rgba(50,34,34,0.32)', x, 0, CW, 5)
      rect(c, 'rgba(0,0,0,0.3)', x + 77, 37, 30, 26)
      sash(c, m, x + 78, 38, 28, 24, 2, 0.2)
      rect(c, '#cfcac2', x + 75, 62, 34, 3)
      rect(c, 'rgba(40,30,30,0.5)', x + 86, 26, 10, 7)
      streak(c, x + 80, 65, 24, 26, 0.1)
      // 2 — 유리 커튼월: 층마다 스팬드럴 띠, 세로 멀리언 두 줄
      x = CW * 2
      glass(c, m, x, 0, CW, 96, 0.25)
      rect(c, 'rgba(20,40,60,0.45)', x, 70, CW, 26)
      m.fillStyle = 'rgb(120,120,120)'
      m.fillRect(x, 70, CW, 26)
      for (const mx of [0, 62]) {
        rect(c, '#c9ced2', x + mx, 0, 4, 96)
        m.fillStyle = '#000'
        m.fillRect(x + mx, 0, 4, 96)
      }
      rect(c, '#c9ced2', x, 68, CW, 3)
      m.fillStyle = '#000'
      m.fillRect(x, 68, CW, 3)
      // 3 — 석재 판 벽 + 위가 둥근 긴 창
      x = CW * 3
      paint(c, '#f0efec', x, 0, CW, 96, 160)
      for (let y = 0; y < 96; y += 16) rect(c, 'rgba(70,70,76,0.14)', x, y, CW, 1)
      for (let gx = 0; gx < CW; gx += 32) rect(c, 'rgba(70,70,76,0.12)', x + gx, 0, 1, 96)
      rect(c, 'rgba(0,0,0,0.10)', x, 0, CW, 6)
      for (const [ctx, col] of [
        [c, 'rgba(0,0,0,0.35)'],
        [m, '#000'],
      ] as [Ctx, string][]) {
        ctx.fillStyle = col
        ctx.beginPath()
        ctx.arc(x + 64, 40, 39, Math.PI, 0)
        ctx.rect(x + 25, 40, 78, 46)
        ctx.fill()
      }
      c.save()
      c.beginPath()
      c.arc(x + 64, 40, 36, Math.PI, 0)
      c.rect(x + 28, 40, 72, 43)
      c.clip()
      const g = c.createLinearGradient(0, 4, 0, 83)
      g.addColorStop(0, 'rgb(104,138,150)')
      g.addColorStop(0.3, 'rgb(48,84,96)')
      g.addColorStop(1, 'rgb(26,46,54)')
      c.fillStyle = g
      c.fillRect(x + 28, 4, 72, 80)
      c.restore()
      m.fillStyle = '#fff'
      m.beginPath()
      m.arc(x + 64, 40, 36, Math.PI, 0)
      m.rect(x + 28, 40, 72, 43)
      m.fill()
      for (const fx of [x + 51, x + 75]) {
        rect(c, '#d9dad6', fx, 6, 2, 77)
        m.fillStyle = '#000'
        m.fillRect(fx, 6, 2, 77)
      }
      rect(c, '#d9dad6', x + 28, 40, 72, 2)
      m.fillStyle = '#000'
      m.fillRect(x + 28, 40, 72, 2)
      rect(c, '#d6d4ce', x + 23, 85, 82, 4)
    },
    anisotropy,
  )
}

/** 저층 재질: 벽은 정점 색(벽돌·석재)과 곱하고, 유리는 밝기만 받는다 */
export function lowMaterial(map: THREE.Texture) {
  const mat = new THREE.MeshBasicMaterial({ map, vertexColors: true, toneMapped: false })
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = NIGHT.uNight
    sh.uniforms.uLit = NIGHT.uLit
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL_NIGHT)
      .replace(
        '#include <map_fragment>',
        /* glsl */ `// uv.x = 입면 종류 × 1000 + 칸 번호 + 칸 안 위치 → 아틀라스의 그 종류 칸만 되풀이한다
        float lowFace = floor(vMapUv.x / 1000.0 + 0.0005);
        float lowU = vMapUv.x - lowFace * 1000.0;
        vec2 lowScale = vec2(${(1 / LOW_FACE_COUNT).toFixed(4)}, 1.0);
        vec4 lowTx = textureGrad(map, vec2((clamp(fract(lowU), 0.004, 0.996) + lowFace) * lowScale.x, vMapUv.y), dFdx(vMapUv) * lowScale, dFdy(vMapUv) * lowScale);
        // 칸마다 유리 밝기가 조금씩 다르다(블라인드·실내 밝기)
        lowTx.rgb *= mix(1.0, 0.75 + 0.5 * fhash(floor(vMapUv) * vec2(1.3, 2.7) + 4.0), lowTx.a);
        diffuseColor.rgb *= lowTx.rgb;`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, lowTx.rgb * diffuse * dot(vColor.rgb, vec3(0.42)), lowTx.a);
        // 밤: 학교·상가는 불 켜진 창이 아파트보다 드물고 일찍 꺼진다
        diffuseColor.rgb += lowTx.rgb * vColor.rgb * vec3(1.0, 0.74, 0.46) * 0.06 * (1.0 - lowTx.a) * uNight;
        float lowOn = step(fhash(floor(vMapUv) * vec2(1.7, 3.1) + 9.0), uLit * 0.55);
        diffuseColor.rgb += vec3(1.0, 0.86, 0.62) * 0.8 * lowTx.a * lowOn * uNight;`,
      )
  }
  return mat
}

/** 동 번호 숫자 0~9 (흰 바탕 없이 알파) */
export function digitTexture(anisotropy: number) {
  const cw = 64
  const ch = 96
  const cv = document.createElement('canvas')
  cv.width = cw * 16
  cv.height = ch + 32
  const c = cv.getContext('2d')!
  c.fillStyle = '#7b808a'
  c.font = `700 ${ch}px "Helvetica Neue", Arial, sans-serif`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  for (let d = 0; d < 10; d++) c.fillText(String(d), d * cw + cw / 2, (ch + 32) / 2 + 4, cw - 6)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = anisotropy
  return t
}

const GLSL_COMMON = /* glsl */ `
uniform float uLite;
uniform vec2 uPier;
uniform float uVariants;
uniform float uVScale;
uniform vec3 uSky;
varying vec3 vWPos;
varying float vSh;
`

/** 창 불빛과 난수 — 아파트·저층 재질이 같이 쓴다 */
const GLSL_NIGHT = /* glsl */ `
uniform float uNight;
uniform float uLit;
float fhash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fhash(i), fhash(i + vec2(1, 0)), f.x), mix(fhash(i + vec2(0, 1)), fhash(i + vec2(1, 1)), f.x), f.y);
}
`

/**
 * 아파트 입면 재질. uv.x = 세대 모듈 번호 + 모듈 안 위치, uv.y = 층 번호 + 층 안 위치.
 * aSh = 벽기둥·코어가 오목한 면에 드리우는 해 그림자 폭(모듈 폭 단위, 부호 = 방향) — 정점마다 굽는다.
 */
export function apartmentMaterial(map: THREE.Texture, pier: readonly [number, number], lite: boolean, variants = 2, vScale = 1) {
  const mat = new THREE.MeshBasicMaterial({ map, vertexColors: true, toneMapped: false })
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLite = { value: lite ? 1 : 0 }
    sh.uniforms.uPier = { value: new THREE.Vector2(pier[0], pier[1]) }
    sh.uniforms.uVariants = { value: variants }
    sh.uniforms.uVScale = { value: vScale }
    sh.uniforms.uSky = { value: new THREE.Color('#cfdde4') }
    sh.uniforms.uNight = NIGHT.uNight
    sh.uniforms.uLit = NIGHT.uLit
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSh;\nvarying vec3 vWPos;\nvarying float vSh;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvSh = aSh;')
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + GLSL_COMMON + GLSL_NIGHT).replace(
      '#include <map_fragment>',
      /* glsl */ `
      vec2 uvR = vMapUv;
      float mi = floor(uvR.x);
      float fl = floor(uvR.y);
      float t = uvR.x - mi;
      float odd = mod(mi, 2.0);
      float tt = mix(t, 1.0 - t, odd);
      float hA = fhash(vec2(mi * 1.37 + 0.5, fl * 0.71 + 3.1));
      float variant = uLite > 0.5 || uVariants < 1.5 ? 0.0 : step(0.55, hA);
      vec2 sx = vec2(mix(1.0, -1.0, odd) / uVariants, 1.0);
      vec4 tex = textureGrad(map, vec2((tt + variant) / uVariants, uvR.y), dFdx(uvR) * sx, dFdy(uvR) * sx);
      float storey = uvR.y * uVScale;
      vec3 col = tex.rgb;
      float g = tex.a;
      // 벽기둥 해 그림자(오목한 발코니·벽에)
      float s = vSh * mix(1.0, -1.0, odd);
      float shd = s > 0.0 ? step(uPier.y, tt) * step(tt, uPier.y + s) : step(uPier.x + s, tt) * step(tt, uPier.x);
      if (uLite < 0.5) {
        // 세대·층마다 다른 유리: 밝기, 커튼·블라인드, 반사
        float h1 = fhash(vec2(mi + 17.0, fl * 1.3 + 5.0));
        float h2 = fhash(vec2(mi * 2.1 + 3.0, fl + 41.0));
        float h3 = fhash(vec2(mi + fl * 0.37, fl * 3.7 + mi));
        vec3 gc = col * (0.7 + 0.5 * h1);
        // 유리 종류: 일부 세대는 반사 코팅(회청색)·브론즈 유리
        float gt = fhash(vec2(mi * 0.73 + 9.0, floor(fl / 3.0) + mi));
        gc = mix(gc, vec3(dot(gc, vec3(0.33))) * vec3(0.95, 1.0, 1.08) * 1.15, step(0.86, gt));
        gc = mix(gc, gc * vec3(1.15, 0.95, 0.78), step(0.94, gt));
        // 커튼: 유리 일부(좌·우·가운데)가 흰·베이지 천
        float c0 = floor(h2 * 3.0) / 3.0;
        float inC = step(c0, fract(tt * 2.0)) * step(fract(tt * 2.0), c0 + 0.38 + 0.3 * h3);
        vec3 cloth = mix(vec3(0.80, 0.78, 0.72), vec3(0.62, 0.66, 0.68), step(0.6, h1));
        gc = mix(gc, cloth * (0.75 + 0.2 * fract(uvR.y * 1.0)), inC * step(0.45, h2) * 0.62);
        // 어둡게 비치는 창(실내가 깊거나 문이 열린 칸)
        gc *= mix(1.0, 0.62, step(0.82, h3));
        // 하늘 반사(비스듬히 볼수록 강하게)
        vec3 nrm = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
        vec3 V = normalize(cameraPosition - vWPos);
        float fr = pow(1.0 - abs(dot(nrm, V)), 4.0);
        vec3 sky = mix(uSky * 0.82, uSky, clamp((vWPos.y + 40.0) / 90.0, 0.0, 1.0));
        gc = mix(gc, sky, clamp(0.04 + 0.6 * fr, 0.0, 0.7));
        col = mix(col, gc, g);
        // 도장면 얼룩: 세로 빗물 자국 + 큰 얼룩
        float st = vnoise(vec2(vWPos.x + vWPos.z, storey * 0.25) * vec2(0.8, 0.1)) * 0.6 + vnoise(vec2(vWPos.x - vWPos.z, storey) * vec2(0.12, 0.08)) * 0.4;
        col *= mix(0.93 + 0.1 * st, 1.0, g);
        // 아래층일수록 이웃 동에 하늘이 가려 어둡고, 저층 3개 층은 때가 탄다
        col *= (0.84 + 0.16 * smoothstep(0.0, 14.0, storey)) * (0.92 + 0.08 * smoothstep(0.0, 3.0, storey));
      }
      // 저층부 걸레받이: 1층 바닥 둘레 화강석 띠(진회색)
      col = mix(col, vec3(0.52, 0.51, 0.5), step(storey, 0.3) * step(-1.5, storey) * (1.0 - g));
      col *= 1.0 - 0.32 * clamp(shd, 0.0, 1.0);
      // 하늘 반사는 밤에 어두워진다(재질 색 = 시간대 색이 곱해진다)
      diffuseColor.rgb *= col;
      // 밤: 단지 가로등·보안등이 아래층 벽을 따뜻하게 비추고, 위로 갈수록 옅어진다
      diffuseColor.rgb += col * vec3(1.0, 0.74, 0.46) * (0.075 * (1.0 - smoothstep(0.0, 9.0, storey)) + 0.012) * (1.0 - 0.7 * g) * uNight;
      // 밤: 방(세대의 1/3 칸)마다 불이 켜진다. 난수가 uLit 보다 작은 방만 → 밤이 깊을수록 차례로 꺼진다
      if (uNight > 0.001) {
        float room = floor(tt * 3.0);
        float hw = fhash(vec2(mi * 3.17 + room * 7.3 + 1.0, fl * 1.91 + 11.0));
        float kind = fhash(vec2(mi + room * 2.0 + 5.0, fl * 5.3 + 2.0));
        // 전구색과 주광색(LED) 이 섞여 있고, 집마다 밝기가 다르다. 커튼 친 집은 어둡다
        vec3 lamp = mix(vec3(1.0, 0.78, 0.5), vec3(0.88, 0.94, 1.0), step(0.5, kind));
        lamp *= 0.5 + 0.6 * fhash(vec2(mi * 0.3 + room + 3.0, fl * 0.77 + 7.0));
        diffuseColor.rgb += lamp * g * step(hw, uLit) * uNight;
      }
      `,
    )
  }
  return mat
}
