import * as THREE from 'three'
import raw from './site-data.json'
import { EYE_HEIGHT } from '../scene/store'

/**
 * 실제 지리(진북 기준)와 3D 모델 좌표를 잇는 약속들.
 *
 * 모델 좌표: x = 모델 동(+), z = 모델 남(+), y = 위. 모델 "북"(−z)은 실제 북쪽이 아니다.
 * 지리 좌표: site-data.json 의 로컬 미터, x = 진동(E), y = 진북(N), 원점 = 우리 동 외곽선 중심.
 *
 * 아래 값들은 평면도에서 추론한 것이다(창 없는 측벽 = 동쪽 끝 세대, 코어가 서쪽).
 * 실제와 다르면 이 파일의 상수만 고치면 창밖 풍경·이웃 건물·해 방향이 함께 바뀐다.
 */

/** 우리 동 주축 방위(°, 진북 시계방향). 데이터 값 94.5° — 동쪽 끝이 이 방향 */
export const SLAB_AXIS_TRUE_DEG = raw.building129.longAxisBearing

/**
 * 모델 북쪽(−z)이 가리키는 진방위(°).
 * 거실 큰 창(모델 +x, x≈12.1m 벽)이 진남 184.5° 를 본다고 보면 모델 북 = 동쪽 끝 측벽 방향 = 94.5°.
 * 즉 모델 방위 = 진방위 − 94.5°. 모델 서쪽(중간방·주방 창)은 진북 4.5° 를 본다.
 */
export const MODEL_NORTH_TRUE_DEG = SLAB_AXIS_TRUE_DEG

/** 우리집은 17층 동쪽 끝 세대 */
export const FLOOR_NUMBER = 17

/** 17층 눈높이가 지면에서 몇 m 위인지 (데이터 산출 기준값) */
export const EYE_ABOVE_GROUND_M = raw.eyeHeightAboveGround
/** 우리집 바닥(모델 y=0)이 우리 동 지면에서 몇 m 위인지 */
export const FLOOR_ABOVE_GROUND_M = EYE_ABOVE_GROUND_M - EYE_HEIGHT
/** 우리 동 지면 해발고도(m) */
export const GROUND_ELEVATION_M = raw.origin.groundElevation
/** 우리 동 지면의 모델 y(m) */
export const GROUND_Y = -FLOOR_ABOVE_GROUND_M
/** 우리 동 층고(m) = 높이 / 층수 — 우리 동 입면 창 줄을 맞추는 데 쓴다 */
export const STOREY_M = raw.building129.heightM / raw.building129.levels
/** 우리 동 깊이·길이(m) */
export const SLAB_DEPTH_M = raw.building129.depthM
export const SLAB_LENGTH_M = raw.building129.lengthM

const rad = THREE.MathUtils.degToRad
const C = Math.cos(rad(MODEL_NORTH_TRUE_DEG))
const S = Math.sin(rad(MODEL_NORTH_TRUE_DEG))

/**
 * 모델 원점(중간방 쪽 모서리, 모델 북서)이 놓이는 우리 동 외곽 꼭짓점 = 동쪽 끝의 북쪽 모서리(북동).
 * 세대는 여기서 모델 +z(진서쪽, 주축을 따라) 약 9m, 모델 +x(진남쪽, 동 깊이 방향) 약 12m 를 차지한다.
 */
export const UNIT_CORNER_LOCAL: readonly [number, number] = (() => {
  const axis = [Math.sin(rad(SLAB_AXIS_TRUE_DEG)), Math.cos(rad(SLAB_AXIS_TRUE_DEG))]
  const north = [Math.sin(rad(SLAB_AXIS_TRUE_DEG - 90)), Math.cos(rad(SLAB_AXIS_TRUE_DEG - 90))]
  let best = raw.building129.polygon[0]
  let score = -Infinity
  for (const p of raw.building129.polygon) {
    const s = p[0] * (axis[0] + north[0]) + p[1] * (axis[1] + north[1])
    if (s > score) {
      score = s
      best = p
    }
  }
  return [best[0], best[1]] as const
})()

/** 지리 로컬 좌표(E, N m) → 모델 [x, z] (m) */
export function localToModel(e: number, n: number): [number, number] {
  const de = e - UNIT_CORNER_LOCAL[0]
  const dn = n - UNIT_CORNER_LOCAL[1]
  // 모델 방위 m = 진방위 − θ, 모델 방향 (x, z) = (sin m, −cos m)
  return [de * C - dn * S, -(dn * C + de * S)]
}

/** 모델 [x, z] → 지리 로컬 좌표(E, N m) — 위 변환은 반사(자기 역행렬)라 같은 식이다 */
export function modelToLocal(x: number, z: number): [number, number] {
  return [x * C - z * S + UNIT_CORNER_LOCAL[0], -x * S - z * C + UNIT_CORNER_LOCAL[1]]
}

/** 해발고도(m) → 모델 y(m) */
export function elevationToY(elevationM: number) {
  return elevationM - GROUND_ELEVATION_M + GROUND_Y
}

/** 진방위각·고도각(°) → 모델 공간 단위 벡터 */
export function trueDirToModel(azimuthDeg: number, elevationDeg: number) {
  const m = rad(azimuthDeg - MODEL_NORTH_TRUE_DEG)
  const c = Math.cos(rad(elevationDeg))
  return new THREE.Vector3(c * Math.sin(m), Math.sin(rad(elevationDeg)), -c * Math.cos(m)).normalize()
}
