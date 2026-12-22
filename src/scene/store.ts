/**
 * 매 프레임 바뀌는 값은 React 상태가 아니라 이 객체에 직접 쓴다.
 * (리렌더 없이 3D 루프·미니맵·조이스틱이 같은 값을 공유)
 */
export const live = {
  /** 현재 위치(m)와 시선 */
  x: 6.05,
  z: 8.45,
  yaw: 0,
  pitch: 0,
  /** 터치 조이스틱 입력 (-1 ~ 1) */
  joyX: 0,
  joyY: 0,
  /** 조감도에서 화면 가운데가 가리키는 바닥 지점(m) */
  tx: 6.05,
  tz: 4.5,
  /** 고른 가구 위에 띄우는 "배치" 버튼의 화면 위치(px) */
  pinX: 0,
  pinY: 0,
  pinOn: false,
}

export type ViewMode = 'walk' | 'orbit'

export const EYE_HEIGHT = 1.55
export const BODY_RADIUS = 0.2

// 개발 중 콘솔에서 위치를 바꿔볼 수 있게 노출 (예: __live.x = 3)
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
  ;(window as unknown as { __live: typeof live }).__live = live
}
