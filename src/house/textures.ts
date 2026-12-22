import * as THREE from 'three'

/**
 * 마감재 절차적 텍스처 (로드 시 캔버스로 생성, 한 번 만들면 재사용).
 * 모든 UV가 미터 단위 월드 좌표라 repeat = 1 / 텍스처가 덮는 실제 크기(m).
 * 색·치수 근거: scratchpad/research.md (자재 조사) — 대부분 사진 기반 추정값.
 */

/** 재현 가능한 난수 */
export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

const cache = new Map<string, THREE.Texture>()

function once(key: string, make: () => THREE.Texture) {
  let t = cache.get(key)
  if (!t) {
    t = make()
    cache.set(key, t)
  }
  return t
}

function canvas(w: number, h: number) {
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  return { cv, c: cv.getContext('2d')! }
}

function toTex(cv: HTMLCanvasElement, sizeM: [number, number], color: boolean) {
  const t = new THREE.CanvasTexture(cv)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  if (color) t.colorSpace = THREE.SRGBColorSpace
  t.repeat.set(1 / sizeM[0], 1 / sizeM[1])
  return t
}

/** 가장자리가 이어지는 값 노이즈. cx, cy = 가로/세로 격자 수 */
function tileNoise(W: number, H: number, cx: number, cy: number, r: () => number) {
  const g = new Float32Array(cx * cy).map(() => r())
  const out = new Float32Array(W * H)
  for (let y = 0; y < H; y++) {
    const fy = (y / H) * cy
    const y0 = Math.floor(fy)
    const ty = fy - y0
    const sy = ty * ty * (3 - 2 * ty)
    const r0 = (y0 % cy) * cx
    const r1 = ((y0 + 1) % cy) * cx
    for (let x = 0; x < W; x++) {
      const fx = (x / W) * cx
      const x0 = Math.floor(fx)
      const tx = fx - x0
      const sx = tx * tx * (3 - 2 * tx)
      const a = x0 % cx
      const b = (x0 + 1) % cx
      const top = g[r0 + a] + (g[r0 + b] - g[r0 + a]) * sx
      const bot = g[r1 + a] + (g[r1 + b] - g[r1 + a]) * sx
      out[y * W + x] = top + (bot - top) * sy
    }
  }
  return out
}

/** 여러 옥타브 합 → 0~1 정규화 */
function fbm(W: number, H: number, oct: [number, number, number][], seed: number) {
  const r = rng(seed)
  const out = new Float32Array(W * H)
  for (const [cx, cy, amp] of oct) {
    const n = tileNoise(W, H, cx, cy, r)
    for (let i = 0; i < out.length; i++) out[i] += n[i] * amp
  }
  let lo = Infinity
  let hi = -Infinity
  for (const v of out) {
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo || 1)
  return out
}

function putGray(c: CanvasRenderingContext2D, W: number, H: number, f: (i: number) => number) {
  const img = c.createImageData(W, H)
  for (let i = 0; i < W * H; i++) {
    const v = Math.max(0, Math.min(255, f(i)))
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v
    img.data[i * 4 + 3] = 255
  }
  c.putImageData(img, 0, 0)
}

function hex(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

// ───────────────────────── 벽지: LX 디아망 회벽/크림화이트 (무늬 없이 엠보만)

/** 회벽 엠보: 2~6mm 눌린 덩어리 + 1mm 잔결. 0.6m 반복(512px ≈ 1.2mm/px) */
export function plasterBump() {
  return once('plasterBump', () => {
    const S = 512
    const f = fbm(S, S, [[24, 24, 0.25], [110, 110, 0.5], [240, 240, 0.3]], 11)
    const { cv, c } = canvas(S, S)
    putGray(c, S, S, (i) => {
      const v = f[i]
      // 위쪽을 눌러 흙손으로 편 듯한 고원 모양
      const p = v > 0.55 ? 0.55 + (v - 0.55) * 0.35 : v
      return 70 + p * 230
    })
    return toTex(cv, [0.6, 0.6], false)
  })
}

/** 큰 얼룩(명도 ±amp) — 반복이 보이지 않게 긴 주기로 깐다 */
export function mottle(key: string, base: string, amp: number, sizeM: number, seed: number) {
  return once(key, () => {
    const S = 256
    const f = fbm(S, S, [[3, 3, 0.5], [7, 7, 0.3], [19, 19, 0.2]], seed)
    const g = fbm(S, S, [[64, 64, 1]], seed + 1)
    const [r0, g0, b0] = hex(base)
    const { cv, c } = canvas(S, S)
    const img = c.createImageData(S, S)
    for (let i = 0; i < S * S; i++) {
      const k = 1 + (f[i] - 0.5) * amp * 2 + (g[i] - 0.5) * amp * 0.6
      img.data[i * 4] = r0 * k
      img.data[i * 4 + 1] = g0 * k
      img.data[i * 4 + 2] = b0 * k
      img.data[i * 4 + 3] = 255
    }
    c.putImageData(img, 0, 0)
    return toTex(cv, [sizeM, sizeM], true)
  })
}

/** 스프레이 탄성코트 오렌지필(1~3mm) */
export function stippleBump() {
  return once('stippleBump', () => {
    const S = 256
    const f = fbm(S, S, [[90, 90, 0.6], [180, 180, 0.4]], 23)
    const { cv, c } = canvas(S, S)
    putGray(c, S, S, (i) => 60 + f[i] * 190)
    return toTex(cv, [0.3, 0.3], false)
  })
}

/** 탄성코트 베이지 세라믹A: 웜 오프화이트 #E2DED3 + 드문 짙은 반점(0.5~2mm) */
export function coatMap() {
  return once('coatMap', () => {
    const S = 512
    const { cv, c } = canvas(S, S)
    const r = rng(31)
    c.fillStyle = '#e2ded3'
    c.fillRect(0, 0, S, S)
    for (let i = 0; i < 9000; i++) {
      c.fillStyle = r() < 0.5 ? 'rgba(74,72,67,0.55)' : 'rgba(140,138,132,0.45)'
      const s = 0.6 + r() * 1.6
      c.fillRect(r() * S, r() * S, s, s)
    }
    return toTex(cv, [0.5, 0.5], true)
  })
}

// ───────────────────────── 강마루: 구정 그랜드 본오크 165 (7.5T x 165 x 1200)

const PLANK_W = 0.165
const PLANK_L = 1.2
const WOOD_ROWS = 12
const WOOD_LEN = 3.6

interface Plank {
  row: number
  x0: number // m
  tone: number
  seed: number
}

/** 마루판 배치(랜덤 엇갈림) — 색·요철·거칠기 텍스처가 같은 배치를 공유 */
let planks: Plank[] | null = null
function plankLayout(): Plank[] {
  if (planks) return planks
  const r = rng(77)
  const out: Plank[] = []
  for (let row = 0; row < WOOD_ROWS; row++) {
    const off = r() * PLANK_L
    for (let k = 0; k < WOOD_LEN / PLANK_L; k++) {
      out.push({ row, x0: off + k * PLANK_L, tone: r() * 2 - 1, seed: Math.floor(r() * 1e9) })
    }
  }
  planks = out
  return out
}

/** 판 하나를 텍스처 가로 주기에 맞춰 (넘치면 두 번) 그린다 */
function eachWrap(x0: number, W: number, f: (px: number, pw: number) => void) {
  const px = (((x0 / WOOD_LEN) * W) % W + W) % W
  const pw = (PLANK_L / WOOD_LEN) * W
  f(px, pw)
  if (px + pw > W) f(px - W, pw)
}

export function woodMaps() {
  const sizeM: [number, number] = [WOOD_LEN, PLANK_W * WOOD_ROWS]
  const map = once('woodMap', () => {
    const W = 2048
    const H = 1024
    const rh = H / WOOD_ROWS
    const { cv, c } = canvas(W, H)
    for (const p of plankLayout()) {
      const r = rng(p.seed)
      // 기본 #D2B285, 판마다 명도 ±4%·색상 ±2°
      const l = 67 + p.tone * 2.8
      const hue = 35 + (r() - 0.5) * 4
      const y0 = p.row * rh
      eachWrap(p.x0, W, (px, pw) => {
        c.save()
        c.beginPath()
        c.rect(px, y0, pw, rh)
        c.clip()
        c.fillStyle = `hsl(${hue} 45% ${l}%)`
        c.fillRect(px, y0, pw, rh)
        // 곧은결 넓은 띠
        for (let n = 0; n < 7; n++) {
          c.fillStyle = `hsla(${hue - 3} 40% ${l - 6}% / ${0.12 + r() * 0.18})`
          c.fillRect(px, y0 + r() * rh, pw, 2 + r() * 9)
        }
        // 무늬결(아치) — 드물고 옅게
        if (r() < 0.4) {
          const cx = px + pw * (0.2 + r() * 0.6)
          const cy = y0 + rh * (0.3 + r() * 0.4)
          c.lineWidth = 1.4
          for (let k = 0; k < 6; k++) {
            c.strokeStyle = `hsla(${hue - 5} 38% ${l - 12}% / 0.2)`
            c.beginPath()
            c.ellipse(cx, cy, 90 + k * 22, 6 + k * 4.5, 0, 0, Math.PI * 2)
            c.stroke()
          }
        }
        // 물관(가는 줄 20~80mm)
        for (let n = 0; n < 260; n++) {
          const gx = px + r() * pw
          const gy = y0 + r() * rh
          c.strokeStyle = `hsla(${hue - 6} 35% ${l - 14 - r() * 10}% / ${0.1 + r() * 0.25})`
          c.lineWidth = 0.5 + r() * 0.9
          c.beginPath()
          c.moveTo(gx, gy)
          c.lineTo(gx + 10 + r() * 45, gy + (r() - 0.5) * 1.5)
          c.stroke()
        }
        // 마이크로 베벨(짧은 변)
        c.fillStyle = 'rgba(150,118,80,0.55)'
        c.fillRect(px, y0, 1.3, rh)
        c.restore()
      })
      c.fillStyle = 'rgba(150,118,80,0.5)'
      c.fillRect(0, y0, W, 1.3)
    }
    return toTex(cv, sizeM, true)
  })

  const bump = once('woodBump', () => {
    const W = 1024
    const H = 512
    const rh = H / WOOD_ROWS
    const { cv, c } = canvas(W, H)
    c.fillStyle = '#c8c8c8'
    c.fillRect(0, 0, W, H)
    const r = rng(5)
    for (let n = 0; n < 5000; n++) {
      c.fillStyle = `rgba(90,90,90,${0.15 + r() * 0.2})`
      c.fillRect(r() * W, r() * H, 6 + r() * 22, 0.7)
    }
    c.fillStyle = '#505050'
    for (let row = 0; row < WOOD_ROWS; row++) c.fillRect(0, row * rh, W, 1)
    for (const p of plankLayout()) eachWrap(p.x0, W, (px) => c.fillRect(px, p.row * rh, 1, rh))
    return toTex(cv, sizeM, false)
  })

  const rough = once('woodRough', () => {
    const W = 512
    const H = 256
    const rh = H / WOOD_ROWS
    const { cv, c } = canvas(W, H)
    // 판마다 광택 차이 (G 채널 = roughness 배율)
    for (const p of plankLayout()) {
      const v = Math.round(225 + p.tone * 18)
      eachWrap(p.x0, W, (px, pw) => {
        c.fillStyle = `rgb(${v},${v},${v})`
        c.fillRect(px, p.row * rh, pw, rh)
      })
    }
    return toTex(cv, sizeM, false)
  })
  return { map, bump, rough }
}

// ───────────────────────── 타일

export interface TileSpec {
  key: string
  w: number // mm
  h: number
  cols: number
  rows: number
  base: string
  grout: string
  joint: number // mm
  /** 장마다 명도 편차 */
  vary: number
  /** 옅은 흰 베인(스톤룩) */
  veins: boolean
  seed: number
}

export function tileMaps(t: TileSpec) {
  const sizeM: [number, number] = [(t.w * t.cols) / 1000, (t.h * t.rows) / 1000]
  const W = 512
  const H = Math.round((W * sizeM[1]) / sizeM[0])
  const jw = Math.max(1, (t.joint * W) / (sizeM[0] * 1000))
  const tw = W / t.cols
  const th = H / t.rows
  const map = once(t.key + 'Map', () => {
    const { cv, c } = canvas(W, H)
    const r = rng(t.seed)
    const [r0, g0, b0] = hex(t.base)
    const cloud = fbm(W, H, [[4, 4, 0.6], [11, 11, 0.4]], t.seed + 3)
    const img = c.createImageData(W, H)
    const tone = Array.from({ length: t.cols * t.rows }, () => 1 + (r() - 0.5) * t.vary)
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x
        const k = tone[Math.floor(y / th) * t.cols + Math.floor(x / tw)] * (1 + (cloud[i] - 0.5) * 0.06) * (1 + (r() - 0.5) * 0.035)
        img.data[i * 4] = r0 * k
        img.data[i * 4 + 1] = g0 * k
        img.data[i * 4 + 2] = b0 * k
        img.data[i * 4 + 3] = 255
      }
    }
    c.putImageData(img, 0, 0)
    if (t.veins) {
      for (let n = 0; n < t.cols * t.rows * 3; n++) {
        let x = r() * W
        let y = r() * H
        c.strokeStyle = `rgba(255,255,255,${0.12 + r() * 0.15})`
        c.lineWidth = 0.6 + r() * 1.2
        c.beginPath()
        c.moveTo(x, y)
        const a = Math.PI / 4 + (r() - 0.5)
        for (let s = 0; s < 8; s++) {
          x += Math.cos(a) * 12 + (r() - 0.5) * 6
          y += Math.sin(a) * 12 + (r() - 0.5) * 6
          c.lineTo(x, y)
        }
        c.stroke()
      }
    }
    c.fillStyle = t.grout
    for (let i = 0; i < t.cols; i++) c.fillRect(i * tw, 0, jw, H)
    for (let j = 0; j < t.rows; j++) c.fillRect(0, j * th, W, jw)
    return toTex(cv, sizeM, true)
  })
  const bump = once(t.key + 'Bump', () => {
    const { cv, c } = canvas(W, H)
    c.fillStyle = '#d0d0d0'
    c.fillRect(0, 0, W, H)
    c.fillStyle = '#606060'
    for (let i = 0; i < t.cols; i++) c.fillRect(i * tw - 0.5, 0, jw + 1, H)
    for (let j = 0; j < t.rows; j++) c.fillRect(0, j * th - 0.5, W, jw + 1)
    return toTex(cv, sizeM, false)
  })
  return { map, bump }
}

// ───────────────────────── 필름

let woodFilmCv: HTMLCanvasElement | null = null
function filmWoodCanvas() {
  if (woodFilmCv) return woodFilmCv
  const W = 256
  const H = 1024
  const { cv, c } = canvas(W, H)
  const r = rng(190)
  c.fillStyle = '#c2a47a'
  c.fillRect(0, 0, W, H)
  // 0.5~2mm 간격 곧은 세로결, 짙은 줄 #A88A60
  let x = 0
  while (x < W) {
    const w = 0.4 + r() * 1.4
    c.fillStyle = r() < 0.35 ? `rgba(168,138,96,${0.25 + r() * 0.35})` : `rgba(214,190,150,${0.1 + r() * 0.2})`
    let wx = x
    for (let y = 0; y < H; y += 64) {
      wx += (r() - 0.5) * 0.6
      c.fillRect(((wx % W) + W) % W, y, w, 64)
    }
    x += 1 + r() * 3
  }
  for (let n = 0; n < 6; n++) {
    c.fillStyle = `rgba(150,118,78,${0.05 + r() * 0.07})`
    c.fillRect(r() * W, 0, 8 + r() * 30, H)
  }
  woodFilmCv = cv
  return cv
}

/** 영림 PW968 (YL-190 체스트넛) 나뭇결 필름. horizontal = 결을 가로로(문틀 상부) */
export function filmWood(horizontal: boolean) {
  return once(horizontal ? 'filmWoodH' : 'filmWoodV', () => {
    const t = toTex(filmWoodCanvas(), [0.5, 1.0], true)
    if (horizontal) {
      t.center.set(0.5, 0.5)
      t.rotation = Math.PI / 2
      t.repeat.set(1, 2)
    }
    return t
  })
}

/** 스톤·회벽 무늬 화이트 필름(발렌블랑 PX449 / 발렌무디화이트 PX450-4) */
export function filmStone(key: string, base: string, seed: number) {
  return mottle(key, base, 0.022, 0.8, seed)
}

// ───────────────────────── 기타

/** 패브릭 접합유리: 직조 결 — 멀리서는 균일한 우윳빛 */
export function fabricWeave() {
  return once('fabricWeave', () => {
    const S = 128
    const { cv, c } = canvas(S, S)
    const r = rng(9)
    c.fillStyle = '#f3f2ed'
    c.fillRect(0, 0, S, S)
    for (let i = 0; i < S; i += 2) {
      c.fillStyle = `rgba(200,196,186,${0.15 + r() * 0.2})`
      c.fillRect(i, 0, 1, S)
      c.fillStyle = `rgba(200,196,186,${0.1 + r() * 0.2})`
      c.fillRect(0, i, S, 1)
    }
    return toTex(cv, [0.05, 0.05], true)
  })
}

/** 무풍 에어컨 마이크로홀(약 2.5mm 피치) */
export function perfMap() {
  return once('perf', () => {
    const S = 16
    const { cv, c } = canvas(S, S)
    c.fillStyle = '#f2f2f0'
    c.fillRect(0, 0, S, S)
    c.fillStyle = '#b4b4b2'
    c.beginPath()
    c.arc(S / 2, S / 2, 3.2, 0, Math.PI * 2)
    c.fill()
    return toTex(cv, [0.0025, 0.0025], true)
  })
}

/** 에어컨 흡입 그릴: 길이 방향 슬릿(7mm 피치) */
export function slitMap() {
  return once('slit', () => {
    const S = 16
    const { cv, c } = canvas(S, S)
    c.fillStyle = '#f2f2f0'
    c.fillRect(0, 0, S, S)
    c.fillStyle = '#a9a9a7'
    // 세로 줄 → 월드 y(판넬 긴 방향)를 따라 뻗는 슬릿
    c.fillRect(6, 0, 4, S)
    return toTex(cv, [0.007, 0.007], true)
  })
}

/** 욕실 SMC 천장: 300mm 간격 줄눈(추정) */
export function smcMap() {
  return once('smc', () => {
    const S = 256
    const { cv, c } = canvas(S, S)
    c.fillStyle = '#f4f2ec'
    c.fillRect(0, 0, S, S)
    c.fillStyle = '#c9c5bb'
    c.fillRect(0, 0, S, 2)
    return toTex(cv, [0.3, 0.3], true)
  })
}
