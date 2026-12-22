/**
 * 위생도기·수전·봉 등 곡면 기기의 배치 (평면 mm, x=동 y=남 z=높이).
 * builtins.ts(박스 부품·충돌)와 Fixtures.tsx(곡면 형상)가 같은 값을 쓴다.
 * 출처: 기획서 A0.4(설비) A0.5(위생기 도면) A0.15/A0.16(욕실) A0.17(가구) A0.2(싱크대) + 최종견적서 7·12항
 */

/** 도기가 바라보는 방향: s = 남쪽(+y), e = 동쪽(+x). x,y 는 도기 뒷면(벽·젠다이 앞면) 중앙 */
export type Facing = 's' | 'e'

export interface Spot {
  x: number
  y: number
  facing: Facing
}

// ───────── 거실욕실 (실내 4175~6400 × 1675~3225)
/** 타일 젠다이 앞면 y — 기획서 A0.4: 폭 1500, 높이 950 / 깊이는 도면 환산 130 */
export const B1_ZENDAI = 1805
/** WAVE S 투피스 380x680x700 — 위치는 A0.15 평면 환산 */
export const B1_TOILET: Spot = { x: 6040, y: B1_ZENDAI, facing: 's' }
/** PLAT ROUND 반다리 545x455x410, 상단 850(A0.4). 중심은 동쪽 벽(6400)에서 1050(A0.4 입면 치수) */
export const B1_BASIN: Spot = { x: 5350, y: B1_ZENDAI, facing: 's' }
export const B1_BASIN_TOP = 850
/** 소닉스 SSA-103 아크릴 1500x700 매립, 조적+타일 에이프런(에이프런 없음 — 타일표) */
export const B1_TUB = { x0: 4176, y0: 1700, x1: 4876, y1: 3200, top: 500 }
/** 욕조 수전·슬라이드바 x (북쪽 벽, A0.15 입면 환산) */
export const B1_SHOWER_X = 4550

// ───────── 안방욕실 (실내 5275~6400 × 100~1525)
/** 인조대리석 젠다이 앞면 x (기존 조적 젠다이, 깊이 도면 환산 150) */
export const B2_ZENDAI = 5425
/** 대림 CC-733 400x690x740 */
export const B2_TOILET: Spot = { x: B2_ZENDAI, y: 430, facing: 'e' }
/** 대림 아르노 라운드 CL-384 505x445x380, 상단 830(A0.16 입면 환산) */
export const B2_BASIN: Spot = { x: B2_ZENDAI, y: 1090, facing: 'e' }
export const B2_BASIN_TOP = 830

// ───────── 주방
export const COUNTER_TOP = 880
/** 깜뽀르떼 860 (언더, 내경 820x420, 깊이 200) — 싱크장 가운데 */
export const SINK = { x0: 815, y0: 3488, x1: 1635, y1: 3912, depth: 200 }
/** 에떼르노 EK-6001 — 볼 뒤 상판 */
export const KITCHEN_FAUCET = { x: 1225, y: 3440 }

// ───────── 드레스룸 시스템가구 (A0.17 평면 3680/2310, A0.19 입면 3650/2200)
/** 기둥 중심 x — 북쪽 벽: 선반칸 | 에어드레서칸 | 행거 3칸 */
export const DRESS_N_POSTS = [6612, 7150, 7845, 8655, 9460, 10268]
/** 파티션 쪽: 화장대칸 | 행거 2칸 */
export const DRESS_S_POSTS = [7988, 8690, 9485, 10268]
/** 선반 깊이 범위 [y0, y1] */
export const DRESS_N_Y: [number, number] = [100, 520]
export const DRESS_S_Y: [number, number] = [1380, 1800]
/** 선반 높이 — 입면 환산: 상단 2016, 중간 1046, 하단 106 */
export const DRESS_SHELF_Z = [106, 1046, 2016]

const POST = 12.5
/** 옷봉 [x0, x1, y(중심), z] — 북쪽 행거 3칸은 2단(상·하), 파티션 쪽 2칸은 상단만(아래는 2단 서랍장) */
export const DRESS_RODS: [number, number, number, number][] = [
  ...[2, 3, 4].flatMap((i): [number, number, number, number][] => [
    [DRESS_N_POSTS[i] + POST, DRESS_N_POSTS[i + 1] - POST, 310, 1950],
    [DRESS_N_POSTS[i] + POST, DRESS_N_POSTS[i + 1] - POST, 310, 980],
  ]),
  ...[1, 2].map((i): [number, number, number, number] => [DRESS_S_POSTS[i] + POST, DRESS_S_POSTS[i + 1] - POST, 1590, 1950]),
]
