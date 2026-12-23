/**
 * 가구 목록 (단위 mm). 상품 캡처로 만든 가구만 들어 있다.
 * 배치 쪽(이동·회전·충돌)은 size 와, 모델을 위에서 본 윤곽(outline.ts)을 본다.
 *
 * 로컬 좌표: 바닥 중심이 원점, x = 폭, y = 높이, z = 깊이. 앞면은 +z.
 */
export interface Part {
  min: [number, number, number]
  max: [number, number, number]
  color: string
}

/**
 * 캡처에서 만든 모델의 부품. 좌표계는 위와 같다.
 * box: size=[폭,높이,깊이] / cylinder·capsule: 축이 y, size=[지름,길이,지름] / sphere: size=세 방향 지름
 * torus: xz 평면에 누운 고리, size=[바깥지름,굵기,바깥지름]
 * lathe: points(x=반지름, y=높이)를 y축으로 돌린 회전체 / extrude: points(x,y) 윤곽을 z로 size[2]만큼 밀어낸 판
 * tube: points(x,y,z)를 잇는 둥근 관, size[0]=굵기. points 는 pos 를 원점으로 한 mm 좌표
 * loft: 높이별 가로 단면을 이어 만든 덩어리. points 하나가 단면 하나 = [높이 y, 폭, 깊이] (pos 기준, 아래에서 위로).
 *   단면은 모서리를 radius 만큼 둥글린 사각형(radius 가 폭·깊이의 절반 이상이면 원·타원형). 위아래는 막혀 있다
 */
export interface ModelPart {
  shape: 'box' | 'cylinder' | 'sphere' | 'capsule' | 'torus' | 'lathe' | 'extrude' | 'tube' | 'loft'
  size: [number, number, number]
  pos: [number, number, number]
  /** 부품 중심 기준 회전(도, XYZ 순) */
  rot: [number, number, number]
  color: string
  roughness: number
  metalness: number
  /** 모서리 둥글림(mm). box 와 extrude, loft 의 단면에 쓴다 */
  radius: number
  /** cylinder 윗면 지름 ÷ 아랫면 지름. 1 = 곧은 기둥, 0 = 원뿔 */
  taper?: number
  /** lathe·extrude·tube 의 점들, loft 의 단면들 */
  points?: [number, number, number][]
  /** 점 사이를 곡선으로 잇는다 */
  smooth?: boolean
  /** 비침: 1(없으면 1) = 불투명, 0.3 안팎 = 유리·투명 플라스틱 */
  opacity?: number
}

/** 가구 목록에서 나눠 보는 갈래 */
export const CATEGORIES = [
  ['furniture', '가구'],
  ['appliance', '가전'],
  ['baby', '유아'],
  ['decor', '소품'],
] as const
export type Category = (typeof CATEGORIES)[number][0]

export interface FurnitureKind {
  id: string
  name: string
  /** 없으면 가구로 본다 */
  category?: Category
  /** 폭 × 깊이 × 높이 */
  size: [number, number, number]
  parts: Part[]
  /** 상품 캡처로 만든 가구는 parts 대신 이 모델을 그린다 */
  model?: ModelPart[]
}

/** 캡처로 만든 가구 목록. 새로 만든 것이 앞에 온다 */
export const CATALOG: FurnitureKind[] = []
export const KIND: Record<string, FurnitureKind> = {}

const CACHE = 'our-home-3d:kinds'

/**
 * 캡처로 만든 가구 목록을 통째로 바꿔 넣는다.
 * 배치를 읽을 때 모르는 종류는 버리므로(store.ts 의 valid), 배치보다 먼저 불러야 한다.
 */
export function setCustomKinds(list: FurnitureKind[], remember = true) {
  for (const k of CATALOG) delete KIND[k.id]
  CATALOG.splice(0, CATALOG.length, ...list)
  for (const k of list) KIND[k.id] = k
  if (remember) {
    try {
      localStorage.setItem(CACHE, JSON.stringify(list))
    } catch {
      // 저장 공간이 없어도 화면은 그대로 쓴다
    }
  }
}

export const addCustomKind = (k: FurnitureKind) => setCustomKinds([k, ...CATALOG.filter((c) => c.id !== k.id)])

// 지난번에 받아 둔 목록을 먼저 넣어 둔다 → 서버 응답 전에도 이 기기에 저장된 배치를 그대로 읽는다
if (typeof window !== 'undefined') {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE) ?? '[]') as FurnitureKind[]
    if (Array.isArray(cached)) setCustomKinds(cached.filter((k) => k && typeof k.id === 'string' && Array.isArray(k.model)), false)
  } catch {
    // 깨진 값은 무시
  }
}
