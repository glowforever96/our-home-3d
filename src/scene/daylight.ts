import { useSyncExternalStore } from 'react'
import * as THREE from 'three'
import { trueDirToModel } from '../site/orientation'

/**
 * 시간대: 하루 24시간과 계절에 따라 해의 위치를 구하고, 거기서 하늘·햇빛·실내등·창밖 야경의 밝기와 색을 정한다.
 * 해 위치는 서울(북위 37.6°)의 실제 값이다. 균시차는 무시한다(±15분 안쪽).
 */

export type Season = 'winter' | 'spring' | 'summer'

export const SEASONS: { id: Season; name: string; declination: number }[] = [
  { id: 'winter', name: '겨울', declination: -23.44 },
  { id: 'spring', name: '봄·가을', declination: 0 },
  { id: 'summer', name: '여름', declination: 23.44 },
]

const LATITUDE = 37.6
/** 해가 정남에 오는 시각(시). 서울은 표준시 자오선(135°E)보다 서쪽이라 12시 반쯤이다 */
const SOLAR_NOON = 12.53

const rad = THREE.MathUtils.degToRad
const deg = THREE.MathUtils.radToDeg
const declinationOf = (season: Season) => SEASONS.find((s) => s.id === season)!.declination

/** 해의 진방위각(°, 북에서 시계 방향)과 고도각(°) */
export function solar(hour: number, season: Season) {
  const lat = rad(LATITUDE)
  const dec = rad(declinationOf(season))
  const h = rad(15 * (hour - SOLAR_NOON))
  const elevation = deg(Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(h)))
  const azimuth = deg(Math.atan2(-Math.sin(h) * Math.cos(dec), Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(h)))
  return { azimuth: (azimuth + 360) % 360, elevation }
}

/** 해 뜨는 시각과 지는 시각(시) */
export function sunTimes(season: Season): [number, number] {
  const half = deg(Math.acos(-Math.tan(rad(LATITUDE)) * Math.tan(rad(declinationOf(season))))) / 15
  return [SOLAR_NOON - half, SOLAR_NOON + half]
}

export const clock = (hour: number) => {
  const m = Math.round(hour * 60) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

// ── 상태

interface State {
  hour: number
  season: Season
}

/** 처음 화면: 겨울 오후 1시 반 — 남향 거실 창으로 낮은 해가 길게 든다 */
let state: State = { hour: 13.5, season: 'winter' }
const subs = new Set<() => void>()
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => subs.delete(f)
}
const get = () => state

function set(next: State) {
  if (next.hour === state.hour && next.season === state.season) return
  state = next
  for (const f of subs) f()
}

export const daylight = {
  get,
  setHour: (hour: number) => set({ ...state, hour: Math.min(24, Math.max(0, hour)) }),
  setSeason: (season: Season) => set({ ...state, season }),
  /** 지금 시각으로 */
  now() {
    const d = new Date()
    set({ ...state, hour: Math.round((d.getHours() + d.getMinutes() / 60) * 4) / 4 })
  },
}

export function useDaylight() {
  return useSyncExternalStore(subscribe, get, get)
}

// ── 해 고도에 따른 하늘과 빛

const smooth = (x: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** 고도(°)별 색을 이어 붙인다. stops 는 고도가 낮은 것부터 */
function ramp(e: number, stops: [number, string][], out: THREE.Color) {
  let i = 0
  while (i < stops.length - 2 && e > stops[i + 1][0]) i++
  const [e0, c0] = stops[i]
  const [e1, c1] = stops[i + 1]
  return out.set(c0).lerp(tmp.set(c1), Math.min(1, Math.max(0, (e - e0) / (e1 - e0))))
}
const tmp = new THREE.Color()

type Stops = [number, string][]
// 한밤 → 어스름 → 해 뜰(질) 녘 → 낮
const ZENITH: Stops = [[-14, '#060915'], [-8, '#101936'], [-4, '#22335e'], [0, '#3f5f93'], [6, '#5a86b8'], [20, '#5f90c2']]
const MID: Stops = [[-14, '#0a0f1e'], [-8, '#1c2546'], [-4, '#474d7a'], [0, '#8590b4'], [6, '#98b3cf'], [20, '#8fb3d6']]
const LOW: Stops = [[-14, '#141a2b'], [-8, '#3b3a5c'], [-4, '#a86f86'], [0, '#e3a67c'], [6, '#d8cdbd'], [20, '#bcd0df']]
const HORIZON: Stops = [[-14, '#20222e'], [-8, '#5b4a5c'], [-4, '#d67a52'], [0, '#ee9860'], [6, '#ead2b2'], [20, '#d3dde3']]
const BELOW: Stops = [[-14, '#0d0f16'], [-8, '#24222e'], [-4, '#5a4a52'], [0, '#9a8a82'], [6, '#b4b8b4'], [20, '#b9c1c0']]
/** 창밖 건물·지형·나무에 곱하는 색(낮 = 그대로). 밤에도 도시 불빛이 하늘에 번져 건물 윤곽과 벽면은 어슴푸레 보인다 */
const GRADE: Stops = [[-14, '#3b4258'], [-8, '#474c63'], [-4, '#6a667c'], [0, '#c79a7a'], [6, '#f0e0cc'], [20, '#ffffff']]
const SUNLIGHT: Stops = [[0, '#ff9650'], [8, '#ffd3a0'], [25, '#fff1dc']]
const HEMI_SKY: Stops = [[-14, '#5f6f9c'], [-4, '#8f98c0'], [2, '#f2cfb4'], [12, '#eef4fb']]
const HEMI_GROUND: Stops = [[-14, '#23232b'], [-4, '#4a4550'], [2, '#b89a80'], [12, '#cdbb9f']]

/**
 * 시각별 "불 켜진 집" 비율. 저녁에 가장 많고, 자정을 넘기면 하나둘 꺼져 새벽 3~4시에 가장 적다.
 * 창마다 정해진 난수가 이 값보다 작으면 켜진다 → 값이 줄면 같은 집들이 차례로 꺼진다.
 */
const LIT: [number, number][] = [
  [0, 0.3],
  [1, 0.17],
  [2, 0.09],
  [3, 0.05],
  [4, 0.04],
  [5, 0.08],
  [6, 0.2],
  [7, 0.32],
  [9, 0.2],
  [16, 0.25],
  [18, 0.55],
  [20, 0.78],
  [22, 0.7],
  [23, 0.5],
  [24, 0.3],
]

export function litFraction(hour: number) {
  let i = 0
  while (i < LIT.length - 2 && hour > LIT[i + 1][0]) i++
  const [h0, v0] = LIT[i]
  const [h1, v1] = LIT[i + 1]
  return v0 + (v1 - v0) * Math.min(1, Math.max(0, (hour - h0) / (h1 - h0)))
}

/** 셰이더들이 함께 보는 값(같은 객체를 uniform 으로 넘긴다) */
export const NIGHT = {
  /** 0 = 낮, 1 = 밤 — 창 불빛이 보이는 정도 */
  uNight: { value: 0 },
  /** 불 켜진 집 비율 */
  uLit: { value: 0 },
}

export interface Sky {
  /** 집 → 해 (모델 좌표). 그림자용이라 지평선 위로만 */
  sunDir: THREE.Vector3
  /** 하늘에 그리는 해의 실제 방향 */
  sunSky: THREE.Vector3
  elevation: number
  sunColor: THREE.Color
  sunIntensity: number
  hemiSky: THREE.Color
  hemiGround: THREE.Color
  hemiIntensity: number
  ambient: number
  envIntensity: number
  /** 창밖 해 그림자와 해 쪽 벽면 밝기의 세기(낮 1, 해가 지면 0 — 밤에는 구운 음영 그대로) */
  sunShade: number
  /** 실내등 밝기 배율(낮 1) */
  lamps: number
  exposure: number
  zenith: THREE.Color
  mid: THREE.Color
  low: THREE.Color
  horizon: THREE.Color
  below: THREE.Color
  /** 해 둘레 노을빛 세기 */
  glow: number
  grade: THREE.Color
  night: number
  lit: number
}

export function skyAt(hour: number, season: Season): Sky {
  const { azimuth, elevation: e } = solar(hour, season)
  const day = smooth(e, -1, 10)
  const dusk = 1 - smooth(e, -4, 8)
  const night = 1 - smooth(e, -7, 0.5)
  const lit = litFraction(hour)
  // 밤이 깊어 불이 꺼질수록 도시가 하늘에 비추는 빛도 줄어든다
  const deep = night * (1 - smooth(lit, 0.05, 0.6))
  return {
    // 그림자 카메라가 땅 밑으로 가지 않게 방향은 지평선 위로만 둔다(그때 햇빛 세기는 0)
    sunDir: trueDirToModel(azimuth, Math.max(e, 1.5)),
    sunSky: trueDirToModel(azimuth, e),
    elevation: e,
    sunColor: ramp(e, SUNLIGHT, new THREE.Color()),
    sunIntensity: 4.2 * day,
    // 창 불빛이 켜지기 시작하는 고도(0.5°) 위에서만: 그림자가 불 켜진 창을 어둡게 하지 않게
    sunShade: smooth(e, 0.5, 4),
    hemiSky: ramp(e, HEMI_SKY, new THREE.Color()),
    hemiGround: ramp(e, HEMI_GROUND, new THREE.Color()),
    hemiIntensity: 0.07 + 0.43 * smooth(e, -8, 8),
    ambient: 0.03 + 0.03 * day,
    envIntensity: 0.07 + 0.25 * smooth(e, -6, 8),
    lamps: 1 + 1.5 * dusk,
    exposure: 0.92 + 0.1 * dusk,
    zenith: ramp(e, ZENITH, new THREE.Color()),
    mid: ramp(e, MID, new THREE.Color()),
    low: ramp(e, LOW, new THREE.Color()).multiplyScalar(1 - 0.3 * deep),
    horizon: ramp(e, HORIZON, new THREE.Color()).multiplyScalar(1 - 0.4 * deep),
    below: ramp(e, BELOW, new THREE.Color()),
    glow: smooth(e, -9, -3) * (1 - smooth(e, 4, 14)),
    grade: ramp(e, GRADE, new THREE.Color()).multiplyScalar(1 - 0.22 * deep),
    night,
    lit,
  }
}
