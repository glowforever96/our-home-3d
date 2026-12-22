/**
 * 가구 목록 (단위 mm).
 *
 * 지금은 "모델이 이미 만들어졌다"고 치고 상자 몇 개로 조립한 임시 모델을 쓴다.
 * 나중에 상품 링크 → 3D 모델 생성이 붙으면 parts 자리에 모델 파일이 들어오고,
 * 배치 쪽(이동·회전·충돌)은 size 만 보므로 그대로 쓸 수 있다.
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
 */
export interface ModelPart {
  shape: 'box' | 'cylinder' | 'sphere' | 'capsule' | 'torus' | 'lathe' | 'extrude' | 'tube'
  size: [number, number, number]
  pos: [number, number, number]
  /** 부품 중심 기준 회전(도, XYZ 순) */
  rot: [number, number, number]
  color: string
  roughness: number
  metalness: number
  /** 모서리 둥글림(mm). box 와 extrude 에 쓴다 */
  radius: number
  /** cylinder 윗면 지름 ÷ 아랫면 지름. 1 = 곧은 기둥, 0 = 원뿔 */
  taper?: number
  /** lathe·extrude·tube 의 점들 */
  points?: [number, number, number][]
  /** 점 사이를 곡선으로 잇는다 */
  smooth?: boolean
}

export interface FurnitureKind {
  id: string
  name: string
  /** 폭 × 깊이 × 높이 */
  size: [number, number, number]
  parts: Part[]
  /** 상품 캡처로 만든 가구는 parts 대신 이 모델을 그린다 */
  model?: ModelPart[]
}

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string): Part => ({
  min: [x0, y0, z0],
  max: [x1, y1, z1],
  color,
})

/** 네 귀퉁이 다리 */
function legs(w: number, d: number, h: number, t: number, inset: number, color: string): Part[] {
  const x = w / 2 - inset
  const z = d / 2 - inset
  return [
    box(-x, -x + t, 0, h, -z, -z + t, color),
    box(x - t, x, 0, h, -z, -z + t, color),
    box(-x, -x + t, 0, h, z - t, z, color),
    box(x - t, x, 0, h, z - t, z, color),
  ]
}

const WOOD = '#b98f62'
const WOOD_DARK = '#7a5a3c'
const FABRIC = '#8d9aa3'
const FABRIC_LIGHT = '#a9b4bb'
const WHITE = '#efece6'
const STEEL = '#c9cdd1'
const DARK = '#2b2b2e'

const kinds: FurnitureKind[] = [
  {
    id: 'sofa',
    name: '소파',
    size: [2100, 900, 820],
    parts: [
      box(-1050, 1050, 120, 400, -450, 450, FABRIC),
      box(-1050, 1050, 400, 820, -450, -230, FABRIC),
      box(-1050, -870, 400, 620, -230, 450, FABRIC),
      box(870, 1050, 400, 620, -230, 450, FABRIC),
      box(-860, -10, 400, 470, -220, 430, FABRIC_LIGHT),
      box(10, 860, 400, 470, -220, 430, FABRIC_LIGHT),
      ...legs(2100, 900, 120, 60, 40, DARK),
    ],
  },
  {
    id: 'bed',
    name: '침대',
    size: [1600, 2100, 1000],
    parts: [
      box(-800, 800, 80, 300, -1040, 1050, WOOD),
      box(-800, 800, 0, 1000, -1050, -990, WOOD),
      box(-770, 770, 300, 520, -980, 1030, WHITE),
      box(-680, -80, 520, 620, -940, -560, '#dfe3e6'),
      box(80, 680, 520, 620, -940, -560, '#dfe3e6'),
      box(-775, 775, 520, 540, -300, 1035, FABRIC_LIGHT),
      ...legs(1600, 2100, 80, 70, 60, WOOD_DARK),
    ],
  },
  {
    id: 'table',
    name: '식탁',
    size: [1400, 800, 740],
    parts: [box(-700, 700, 700, 740, -400, 400, WOOD), ...legs(1400, 800, 700, 60, 50, WOOD_DARK)],
  },
  {
    id: 'chair',
    name: '의자',
    size: [450, 500, 820],
    parts: [
      box(-225, 225, 420, 460, -250, 250, WOOD),
      box(-225, 225, 460, 820, -250, -215, WOOD),
      ...legs(450, 500, 420, 35, 0, WOOD_DARK),
    ],
  },
  {
    id: 'desk',
    name: '책상',
    size: [1200, 600, 730],
    parts: [
      box(-600, 600, 700, 730, -300, 300, WHITE),
      box(-600, -570, 0, 700, -300, 300, WHITE),
      box(570, 600, 0, 700, -300, 300, WHITE),
      box(-570, 570, 350, 700, -300, -280, WHITE),
    ],
  },
  {
    id: 'bookshelf',
    name: '책장',
    size: [800, 300, 1800],
    parts: [
      box(-400, -380, 0, 1800, -150, 150, WOOD),
      box(380, 400, 0, 1800, -150, 150, WOOD),
      box(-380, 380, 0, 1800, -150, -140, WOOD_DARK),
      ...[60, 420, 780, 1140, 1500, 1780].map((y) => box(-380, 380, y, y + 20, -140, 150, WOOD)),
    ],
  },
  {
    id: 'tv',
    name: 'TV장',
    size: [1800, 400, 1250],
    parts: [
      box(-900, 900, 100, 450, -200, 200, WHITE),
      ...legs(1800, 400, 100, 40, 60, DARK),
      box(-80, 80, 450, 520, -60, 60, DARK),
      box(-720, 720, 500, 1250, -25, 15, DARK),
    ],
  },
  {
    id: 'fridge',
    name: '냉장고',
    size: [900, 900, 1800],
    parts: [
      box(-450, 450, 0, 1800, -450, 400, STEEL),
      box(-448, -2, 20, 1798, 400, 450, '#d9dcdf'),
      box(2, 448, 20, 1798, 400, 450, '#d9dcdf'),
    ],
  },
]

/** 시험용 기본 가구 + 캡처로 만든 가구. 캡처로 만든 것이 앞에 온다 */
export const CATALOG: FurnitureKind[] = [...kinds]
export const KIND: Record<string, FurnitureKind> = Object.fromEntries(kinds.map((k) => [k.id, k]))

const CACHE = 'our-home-3d:kinds'

/**
 * 캡처로 만든 가구 목록을 통째로 바꿔 넣는다.
 * 배치를 읽을 때 모르는 종류는 버리므로(store.ts 의 valid), 배치보다 먼저 불러야 한다.
 */
export function setCustomKinds(list: FurnitureKind[], remember = true) {
  for (const k of CATALOG) if (k.model) delete KIND[k.id]
  CATALOG.splice(0, CATALOG.length, ...list, ...kinds)
  for (const k of list) KIND[k.id] = k
  if (remember) {
    try {
      localStorage.setItem(CACHE, JSON.stringify(list))
    } catch {
      // 저장 공간이 없어도 화면은 그대로 쓴다
    }
  }
}

export const addCustomKind = (k: FurnitureKind) => setCustomKinds([k, ...CATALOG.filter((c) => c.model && c.id !== k.id)])

// 지난번에 받아 둔 목록을 먼저 넣어 둔다 → 서버 응답 전에도 이 기기에 저장된 배치를 그대로 읽는다
if (typeof window !== 'undefined') {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE) ?? '[]') as FurnitureKind[]
    if (Array.isArray(cached)) setCustomKinds(cached.filter((k) => k && typeof k.id === 'string' && Array.isArray(k.model)), false)
  } catch {
    // 깨진 값은 무시
  }
}
