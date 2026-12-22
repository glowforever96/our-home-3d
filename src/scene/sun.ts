import * as THREE from 'three'
import { trueDirToModel } from '../site/orientation'

/**
 * 해 방향(집 → 해, 단위 벡터). 실제 하늘 기준(진방위·고도)으로 정하고 모델 공간으로 바꾼다.
 * 기본값: 동지 무렵 오후 1시 반(서울 북위 37.6°) — 남남서 200°, 고도 27°.
 * 남향 거실 큰 창으로 낮게 들어와 마루에 긴 빛 자국을 만든다.
 * 나중에 시간대 기능이 이 값을 바꾸면 된다.
 */
export const SUN_TRUE_AZIMUTH_DEG = 200
export const SUN_ELEVATION_DEG = 27

export function sunDirection(azimuthDeg = SUN_TRUE_AZIMUTH_DEG, elevationDeg = SUN_ELEVATION_DEG) {
  return trueDirToModel(azimuthDeg, elevationDeg)
}

export const SUN_DIR = sunDirection()

/** 그림자 카메라가 바라보는 집 중심(m) */
export const HOUSE_CENTER = new THREE.Vector3(6.05, 1.15, 4.5)
