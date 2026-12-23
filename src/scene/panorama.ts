import * as THREE from 'three'
import raw from '../site/site-data.json'
import { EYE_ABOVE_GROUND_M, GROUND_ELEVATION_M, MODEL_NORTH_TRUE_DEG } from '../site/orientation'
import { SUN_TRUE_AZIMUTH_DEG } from './sun'
import { TERRAIN_RADIUS } from './surroundings'

/**
 * 원경 파노라마 — 실제 지형 지평선(1° 간격 고도각)으로 그린 산 능선 + 먼 도시.
 * 원통 안쪽 중심(눈 위치)에서 볼 때 고도각이 정확히 맞도록 행 = R·tan(고도각) 으로 둔다.
 * 원통 u → 모델 방위 180° − 360u (three.js CylinderGeometry) → 진방위 = 모델 방위 + 94.5°.
 */

export const PANO_R = 900
export const E_MIN = -8 // 원통 아래 끝 고도각(°) — 그 아래는 3D 지형이 덮는다
export const E_MAX = 14
export const Y_TOP = PANO_R * Math.tan(THREE.MathUtils.degToRad(E_MAX))
export const Y_BOTTOM = PANO_R * Math.tan(THREE.MathUtils.degToRad(E_MIN))

/** 하늘 지평선 쪽 색 — 하늘 구와 이어지는 아지랑이 */
export const HAZE = '#d3dde3'
const HAZE_RGB = [211, 221, 227]
const EYE_ABS = GROUND_ELEVATION_M + EYE_ABOVE_GROUND_M

const rad = THREE.MathUtils.degToRad
const deg = THREE.MathUtils.radToDeg

function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}
/** 1D 값 노이즈(0~1) */
function noise(x: number) {
  const i = Math.floor(x)
  const f = x - i
  const t = f * f * (3 - 2 * f)
  return hash(i) * (1 - t) + hash(i + 1) * t
}
function fbm(x: number, oct = 4) {
  let a = 0.5
  let s = 0
  let f = 1
  for (let o = 0; o < oct; o++) {
    s += a * (noise(x * f + o * 17.3) - 0.5)
    f *= 2.13
    a *= 0.5
  }
  return s
}
/** 2D 값 노이즈(0~1) */
function noise2(x: number, y: number) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const h = (a: number, b: number) => hash(a * 57.3 + b * 311.9)
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const a = h(ix, iy) * (1 - sx) + h(ix + 1, iy) * sx
  const b = h(ix, iy + 1) * (1 - sx) + h(ix + 1, iy + 1) * sx
  return a * (1 - sy) + b * sy
}

const smooth = THREE.MathUtils.smoothstep
const mix = (a: number, b: number, t: number) => a + (b - a) * t

/**
 * 먼 지평선(3D 지형 반경 밖) 고도각·거리. 가까운 언덕(남쪽 200m 숲)에 가린 방위는
 * 양옆 먼 값으로 메운다 — 어차피 3D 지형이 앞을 가린다.
 */
function farHorizon() {
  const n = raw.horizon.length
  const ok = raw.horizon.map((h) => h.distM > TERRAIN_RADIUS)
  const elev = raw.horizon.map((h) => h.elevDeg)
  const dist = raw.horizon.map((h) => h.distM)
  for (let i = 0; i < n; i++) {
    if (ok[i]) continue
    let a = 1
    while (!ok[(i - a + n) % n] && a < n) a++
    let b = 1
    while (!ok[(i + b) % n] && b < n) b++
    const L = (i - a + n) % n
    const Rr = (i + b) % n
    const t = a / (a + b)
    elev[i] = mix(raw.horizon[L].elevDeg, raw.horizon[Rr].elevDeg, t)
    dist[i] = mix(raw.horizon[L].distM, raw.horizon[Rr].distM, t)
  }
  // 1° 표본 사이는 3차(캣멀롬) 보간
  const at = (arr: number[], az: number) => {
    const a = ((az % 360) + 360) % 360
    const i = Math.floor(a)
    const f = a - i
    const p = (k: number) => arr[(i + k + n) % n]
    const [p0, p1, p2, p3] = [p(-1), p(0), p(1), p(2)]
    return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f)
  }
  return { elev: (az: number) => at(elev, az), dist: (az: number) => at(dist, az) }
}

export function panoramaTexture(W: number, Hpx: number, anisotropy: number) {
  const cv = document.createElement('canvas')
  cv.width = W
  cv.height = Hpx
  const c = cv.getContext('2d')!
  const img = c.createImageData(W, Hpx)
  const px = img.data
  const far = farHorizon()
  const cityTops = new Float32Array(W)

  const rowElev = new Float32Array(Hpx)
  for (let y = 0; y < Hpx; y++) rowElev[y] = deg(Math.atan(mix(Y_TOP, Y_BOTTOM, (y + 0.5) / Hpx) / PANO_R))
  const elevRow = (e: number) => ((Y_TOP - PANO_R * Math.tan(rad(e))) / (Y_TOP - Y_BOTTOM)) * Hpx
  const azOf = (x: number) => (((MODEL_NORTH_TRUE_DEG + 180 - (360 * (x + 0.5)) / W) % 360) + 360) % 360
  const pxDeg = (E_MAX - E_MIN) / Hpx

  // 능선: 실제 지평선 + 화강암 봉우리 느낌의 잔주름(높은 산일수록 크게)
  const ridgeAt = (az: number) => {
    const base = far.elev(az)
    const amp = 0.04 + 0.07 * Math.max(0, base)
    const sharp = 1 - Math.abs(fbm(az * 0.9, 3) * 2)
    return base + amp * (fbm(az * 2.7, 5) * 2.2 + (sharp - 0.6) * 1.2)
  }

  const forest = [64, 62, 46] // 겨울 산 사면: 짙은 올리브·갈색
  const forestNear = [58, 58, 42]
  const rock = [178, 176, 170] // 밝은 회색 화강암
  const rockShade = [128, 128, 126]
  const city = [150, 154, 150]

  for (let x = 0; x < W; x++) {
    const az = azOf(x)
    const daz = 360 / W
    const eR = ridgeAt(az)
    const slope = (ridgeAt(az - daz * 2) - ridgeAt(az + daz * 2)) / (daz * 4) // 화면 오른쪽(진방위 감소) 기준
    const d = far.dist(az)
    const hz = 1 - Math.exp(-d / 13000) // 대기 원근: 멀수록 푸르고 옅게
    const cityTop = Math.min(eR, -0.12 + fbm(az * 0.7 + 3, 3) * 0.3)
    cityTops[x] = cityTop
    // 높은 산 앞에 겹치는 가까운 산자락(약 1.5~2km)
    const eF = eR > 1.2 ? cityTop + smooth(eR, 1.2, 3) * (0.3 + eR * (0.25 + 0.3 * noise(az * 0.3)) + fbm(az * 1.1 + 5, 4) * 1.3) : -99
    const rocky = smooth(eR, 3.0, 5.8)
    // 해가 비추는 쪽 사면 — 진방위가 해 쪽으로 기울어진 능선면이 밝다
    const toSun = Math.sin(rad(SUN_TRUE_AZIMUTH_DEG - az))
    for (let y = 0; y < Hpx; y++) {
      const e = rowElev[y]
      const o = (y * W + x) * 4
      let r: number
      let g: number
      let b: number
      let a = 255
      if (e > eR + pxDeg) {
        px[o + 3] = 0
        continue
      }
      if (e > eR) a = Math.round(255 * (1 - (e - eR) / pxDeg))
      if (e < cityTop) {
        // 먼 도시: 아래(가까운 쪽)로 갈수록 진하고 결이 굵다
        const q = Math.min(1, (cityTop - e) / 7)
        const k = 30 + q * 120
        const blk = noise2(az * k * 0.12, e * k * 0.25)
        const lum = 0.86 + 0.26 * (blk - 0.5) * (0.4 + q)
        const green = noise2(az * 3, e * 2) > 0.62 ? 1 : 0
        // 저층 주택가 옥상 색(녹색 방수 페인트·청색·적갈색)이 점점이
        const cell = noise2(az * k * 0.3 + 7, e * k * 0.6)
        const roof = cell > 0.8 ? [96, 140, 108] : cell > 0.72 ? [92, 124, 160] : cell < 0.12 ? [150, 100, 84] : city
        r = roof[0] * lum * (1 - 0.18 * green)
        g = roof[1] * lum
        b = roof[2] * lum * (1 - 0.12 * green)
        const hzc = 1 - q ** 0.6 * 0.75
        r = mix(r, HAZE_RGB[0], hzc * 0.85)
        g = mix(g, HAZE_RGB[1], hzc * 0.85)
        b = mix(b, HAZE_RGB[2], hzc * 0.85)
      } else if (e < eF) {
        // 가까운 산자락
        const t = eF - e
        const n = noise2(az * 9, e * 6)
        const lum = 0.85 + 0.3 * n + 0.1 * Math.tanh(slope * toSun)
        const h2 = 1 - Math.exp(-1800 / 9000)
        const mist = (1 - smooth(e, cityTop, cityTop + 1.6)) * 0.55
        r = mix(forestNear[0] * lum, HAZE_RGB[0], Math.min(1, h2 + mist + 0.02 * t))
        g = mix(forestNear[1] * lum, HAZE_RGB[1], Math.min(1, h2 + mist + 0.02 * t))
        b = mix(forestNear[2] * lum, HAZE_RGB[2], Math.min(1, h2 + mist + 0.02 * t))
      } else {
        // 먼 산: 숲 + 능선 가까이 드러난 화강암 슬랩, 골짜기는 아래로 흐르는 줄무늬
        const t = eR - e
        const gully = noise2(az * 7 + t * 0.9, t * 0.35)
        const rockDepth = rocky * (0.3 + 1.5 * noise(az * 2.1 + 9) ** 1.5)
        const isRock = t < rockDepth && gully > 0.38 - 0.25 * rocky
        const lit = 0.9 + 0.35 * Math.tanh(slope * 0.6 * toSun) + 0.25 * (gully - 0.5)
        const col = isRock ? (gully > 0.62 ? rockShade : rock) : forest
        const mist = (1 - smooth(e, cityTop, cityTop + 1.6)) * 0.35
        const h = Math.min(1, hz + mist * (1 - hz))
        r = mix(col[0] * lit, HAZE_RGB[0], h)
        g = mix(col[1] * lit, HAZE_RGB[1], h)
        b = mix(col[2] * lit, HAZE_RGB[2] + 6, h)
      }
      px[o] = Math.max(0, Math.min(255, r))
      px[o + 1] = Math.max(0, Math.min(255, g))
      px[o + 2] = Math.max(0, Math.min(255, b))
      px[o + 3] = a
    }
  }
  c.putImageData(img, 0, 0)

  // 먼 아파트 단지 실루엣 — 멀리서부터 그려 가까운 것이 앞을 가린다
  const blocks: { x: number; d: number; eTop: number; eBase: number; w: number; lum: number }[] = []
  for (let i = 0; i < Math.round(W * 0.9); i++) {
    const x = hash(i * 3.1) * W
    const az = azOf(x)
    const d = TERRAIN_RADIUS * 0.95 + 7000 * hash(i * 5.7) ** 1.6
    if (d > far.dist(az) * 0.85) continue
    const ground = 45 + 50 * noise(az * 0.05) + 20 * hash(i * 1.3)
    const h = hash(i * 9.2) < 0.6 ? 40 + 35 * hash(i * 2.2) : 12 + 18 * hash(i * 2.2)
    const eTop = deg(Math.atan2(ground + h - EYE_ABS, d))
    const eBase = deg(Math.atan2(ground - EYE_ABS, d))
    const w = (deg(Math.atan((14 + 34 * hash(i * 4.4)) / d)) * W) / 360
    blocks.push({ x, d, eTop, eBase, w: Math.max(1, w), lum: hash(i * 6.6) })
  }
  // 남남동 1~2.5km 뉴타운 흰 고층 군집(항공뷰 기준 위치 유추)
  for (let i = 0; i < 160; i++) {
    const az = 140 + 40 * hash(i * 8.1)
    const x = (((MODEL_NORTH_TRUE_DEG + 180 - az) / 360) * W + W) % W
    const d = 1000 + 1500 * hash(i * 2.9)
    if (d < far.dist(az) * 0.5) continue
    const ground = 50 + 20 * hash(i * 1.7)
    const eTop = deg(Math.atan2(ground + 55 + 25 * hash(i * 3.3) - EYE_ABS, d))
    const eBase = deg(Math.atan2(ground - EYE_ABS, d))
    blocks.push({ x, d, eTop, eBase, w: Math.max(1, (deg(Math.atan(20 / d)) * W) / 360), lum: 0.7 + 0.3 * hash(i * 6.1) })
  }
  blocks.sort((p, q) => q.d - p.d)
  for (const bl of blocks) {
    const hzb = 1 - Math.exp(-bl.d / 2600)
    const y0 = elevRow(bl.eTop)
    const y1 = elevRow(bl.eBase)
    const base = 178 + bl.lum * 28
    const lit = [base, base - 4, base - 12]
    const shade = [base * 0.7, base * 0.7, base * 0.72]
    const f = (col: number[]) =>
      `rgb(${mix(col[0], HAZE_RGB[0], hzb) | 0},${mix(col[1], HAZE_RGB[1], hzb) | 0},${mix(col[2], HAZE_RGB[2], hzb) | 0})`
    c.fillStyle = f(lit)
    c.fillRect(bl.x, y0, bl.w * 0.7, y1 - y0)
    c.fillStyle = f(shade)
    c.fillRect(bl.x + bl.w * 0.7, y0, bl.w * 0.3, y1 - y0)
    // 가까운 단지는 층 줄무늬
    if (bl.w > 4) {
      c.fillStyle = f([base * 0.6, base * 0.63, base * 0.68])
      const step = Math.max(2, (y1 - y0) / 14)
      for (let yy = y0 + step * 0.5; yy < y1; yy += step) c.fillRect(bl.x, yy, bl.w * 0.7, Math.max(0.6, step * 0.35))
    }
  }

  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = THREE.RepeatWrapping
  t.anisotropy = anisotropy

  // ── 밤 불빛(같은 크기, 낮 그림 위에 더해 그린다). rgb = 빛 색, a = 꺼지는 순서
  // a 가 클수록 늦게까지 켜져 있다(1 = 가로등처럼 밤새). 셰이더가 "불 켜진 집 비율"과 견줘 켜고 끈다
  const lights = new Uint8Array(W * Hpx * 4)
  const dot = (x: number, y: number, col: number[], k: number, rank: number) => {
    const xi = ((Math.round(x) % W) + W) % W
    const yi = Math.round(y)
    if (yi < 0 || yi >= Hpx) return
    const o = ((Hpx - 1 - yi) * W + xi) * 4
    // 겹치면 밝은 쪽을 남긴다
    if (lights[o] + lights[o + 1] + lights[o + 2] > (col[0] + col[1] + col[2]) * k) return
    lights[o] = col[0] * k
    lights[o + 1] = col[1] * k
    lights[o + 2] = col[2] * k
    lights[o + 3] = Math.max(1, Math.round(rank * 255))
  }
  const WARM = [255, 200, 130]
  const COOL = [225, 238, 255]
  const SODIUM = [255, 160, 80]
  // 먼 아파트 단지의 창
  blocks.forEach((bl, i) => {
    const y0 = elevRow(bl.eTop)
    const y1 = elevRow(bl.eBase)
    const dim = Math.exp(-bl.d / 5000)
    const n = Math.round(bl.w * 0.7 * (y1 - y0) * 0.3)
    for (let j = 0; j < n; j++) {
      const h1 = hash(i * 13.7 + j * 3.3)
      const h2 = hash(i * 7.1 + j * 9.7)
      const h3 = hash(i * 2.3 + j * 5.9)
      dot(bl.x + h1 * bl.w * 0.7, y0 + h2 * (y1 - y0), h3 < 0.5 ? WARM : COOL, (0.55 + 0.45 * hash(j * 1.9 + i)) * (0.35 + 0.65 * dim), 0.02 + 0.93 * hash(i * 5.3 + j * 1.7))
    }
  })
  // 낮은 시가지: 가로등(밤새)·상가·차 불빛이 지평선 가까이에 촘촘하다
  for (let i = 0; i < W * 5; i++) {
    const x = hash(i * 1.37 + 0.5) * W
    const top = cityTops[Math.min(W - 1, Math.floor(x))]
    const e = top - 0.05 - 3.2 * hash(i * 2.11) ** 2.2
    if (e < E_MIN) continue
    const street = hash(i * 4.4) < 0.5
    const far = 1 - Math.min(1, (top - e) / 3.2)
    dot(x, elevRow(e), street ? SODIUM : hash(i * 6.2) < 0.6 ? WARM : COOL, (0.35 + 0.5 * hash(i * 8.8)) * (0.5 + 0.5 * far), street ? 1 : 0.02 + 0.93 * hash(i * 3.9))
  }
  const night = new THREE.DataTexture(lights, W, Hpx, THREE.RGBAFormat)
  night.colorSpace = THREE.SRGBColorSpace
  night.wrapS = THREE.RepeatWrapping
  night.magFilter = THREE.LinearFilter
  night.minFilter = THREE.LinearFilter
  night.needsUpdate = true
  return { day: t, night }
}
