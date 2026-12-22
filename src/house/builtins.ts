import type { Geo, Mats } from './geo'
import { BATH_H, ENTRY_Z, H } from './plan'
import type { Rect } from './build'
import {
  B1_BASIN,
  B1_TUB,
  B1_ZENDAI,
  B1_TOILET,
  B2_BASIN,
  B2_TOILET,
  B2_ZENDAI,
  COUNTER_TOP,
  DRESS_N_POSTS,
  DRESS_N_Y,
  DRESS_S_POSTS,
  DRESS_S_Y,
  DRESS_SHELF_Z,
  SINK,
} from './fixtures/layout'

/** 문짝이 향하는 방향 */
type Face = 'n' | 's' | 'e' | 'w'
const FRONT = { n: 'nz', s: 'pz', e: 'px', w: 'nx' } as const

/**
 * 인테리어 공사로 설치된 붙박이 가구·설비 (기획서 A0.17~A0.20 가구, A0.15~A0.16 욕실, A0.4 설비 + 최종견적서)
 * 곡면 도기·수전·옷봉은 fixtures/shapes.ts(Fixtures.tsx)에서 그리고, 여기서는 박스 부품과 충돌만 맡는다.
 * 이동 가능한 가구(침대·소파·세탁기 등)는 넣지 않는다.
 */
export function buildBuiltins(g: Geo, blockers: Rect[]) {
  const box = (m: Mats, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number) => g.box(m, x0, y0, x1, y1, z0, z1)
  const block = (x0: number, y0: number, x1: number, y1: number) => blockers.push([x0, y0, x1, y1])

  /** 몸통: 앞면만 그림자줄 색 → 문짝 사이 틈이 어둡게 보인다 */
  const carcass = (face: Face, m: string, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, inside = 'reveal') =>
    box({ d: m, [FRONT[face]]: inside }, x0, y0, x1, y1, z0, z1)

  /** 문짝·서랍 앞판. plane = 몸통 앞면, s0~s1 = 벽 방향 범위. 둘레 1.5mm씩 틈 */
  const panel = (face: Face, m: Mats, plane: number, s0: number, s1: number, z0: number, z1: number, t = 18) => {
    const a = s0 + 1.5
    const b = s1 - 1.5
    if (face === 'e') box(m, plane, a, plane + t, b, z0 + 1.5, z1 - 1.5)
    if (face === 'w') box(m, plane - t, a, plane, b, z0 + 1.5, z1 - 1.5)
    if (face === 's') box(m, a, plane, b, plane + t, z0 + 1.5, z1 - 1.5)
    if (face === 'n') box(m, a, plane - t, b, plane, z0 + 1.5, z1 - 1.5)
  }
  /** 경계값 목록으로 문짝 여러 장 */
  const doors = (face: Face, m: Mats, plane: number, edges: number[], z0: number, z1: number, t = 18) => {
    for (let i = 0; i < edges.length - 1; i++) panel(face, m, plane, edges[i], edges[i + 1], z0, z1, t)
  }

  // ═════════ 주방 싱크대 ㄱ자 (A0.2 입면 / A0.17 평면 2430·2200)
  // 하부 조슈아라이트 · 상부 한솔 크림화이트 · 상판 하이막스 크리스탈베이지 12T, 무타공(상판 아래 손끝 홈)
  const CT = COUNTER_TOP
  const SLAB = 12
  const UP = 1580 // 상부장 하단 = 창 상단
  const KICK = 100
  const WY1 = 5805 // 서쪽 라인 끝(2430)
  const NX1 = 2300 // 북쪽 라인 끝(2200)
  const DOOR_TOP = 828 // 상판 앞턱(840) 아래 손끝 홈
  // 하부 몸통 — 서쪽(인덕션) 라인, 북쪽(싱크·식기세척기) 라인
  const sb = CT - SLAB - 1 // 싱크볼 상단(상판 밑)
  const bz = sb - SINK.depth
  carcass('e', 'joshua', 100, 3375, 700, WY1, KICK, CT - SLAB - 2)
  // 북쪽 몸통은 싱크볼 자리를 비워 둔다
  carcass('s', 'joshua', 700, 3375, SINK.x0 - 10, 3975, KICK, CT - SLAB - 2)
  carcass('s', 'joshua', SINK.x1 + 10, 3375, NX1, 3975, KICK, CT - SLAB - 2)
  carcass('s', 'joshua', SINK.x0 - 10, SINK.y1 + 10, SINK.x1 + 10, 3975, KICK, CT - SLAB - 2)
  box('joshua', SINK.x0 - 10, 3375, SINK.x1 + 10, SINK.y0 - 10, KICK, CT - SLAB - 2)
  box('joshua', SINK.x0 - 10, SINK.y0 - 10, SINK.x1 + 10, SINK.y1 + 10, KICK, bz - 12)
  // 걸레받이(문짝면에서 50 들어감)
  box('joshua', 650, 4015, 668, WY1, 0, KICK)
  box('joshua', 718, 3925, NX1, 3943, 0, KICK)
  // 서쪽 문짝: 코너 필러 | 여닫이 2 | 양념장 누오미 400 | 이너서랍 2단(인덕션 아래)
  panel('e', 'joshua', 700, 3993, 4030, KICK, DOOR_TOP)
  doors('e', 'joshua', 700, [4030, 4425, 4825, 5225], KICK, DOOR_TOP)
  panel('e', 'joshua', 700, 5225, WY1, KICK, 480)
  panel('e', 'joshua', 700, 5225, WY1, 480, DOOR_TOP)
  // 북쪽 문짝: 코너 필러 | 싱크장 2 | 식기세척기(빌트인, 도어 패널 마감)
  panel('s', 'joshua', 3975, 700, 752, KICK, DOOR_TOP)
  doors('s', 'joshua', 3975, [752, 1225, 1698], KICK, DOOR_TOP)
  panel('s', 'joshua', 3975, 1698, NX1, KICK, DOOR_TOP)
  box('dark', 1720, 3978, 2280, 3990, DOOR_TOP - 1.5, DOOR_TOP - 0.5) // 식기세척기 상단 조작부
  // 상판 12T + 앞턱 40(빌드업) + 뒷턱 40
  box('counter', 100, 3375, 740, WY1, CT - SLAB, CT)
  box('counter', 740, 3375, SINK.x0, 4015, CT - SLAB, CT)
  box('counter', SINK.x1, 3375, NX1, 4015, CT - SLAB, CT)
  box('counter', SINK.x0, 3375, SINK.x1, SINK.y0, CT - SLAB, CT)
  box('counter', SINK.x0, SINK.y1, SINK.x1, 4015, CT - SLAB, CT)
  box('counter', 728, 4015, 740, WY1, 840, CT - SLAB)
  box('counter', 740, 4003, NX1, 4015, 840, CT - SLAB)
  box('counter', 109, 3384, 121, WY1, CT, CT + 40)
  box('counter', 121, 3384, NX1, 3396, CT, CT + 40)
  // 싱크볼 깜뽀르떼 860 (언더, 깊이 200) — 볼 안쪽 면 = 상판 개구부
  box('sinkSteel', SINK.x0 - 10, SINK.y0 - 10, SINK.x0, SINK.y1 + 10, bz, sb)
  box('sinkSteel', SINK.x1, SINK.y0 - 10, SINK.x1 + 10, SINK.y1 + 10, bz, sb)
  box('sinkSteel', SINK.x0, SINK.y0 - 10, SINK.x1, SINK.y0, bz, sb)
  box('sinkSteel', SINK.x0, SINK.y1, SINK.x1, SINK.y1 + 10, bz, sb)
  box('sinkSteel', SINK.x0 - 10, SINK.y0 - 10, SINK.x1 + 10, SINK.y1 + 10, bz - 10, bz)
  // 인덕션(3구, 프레임리스 블랙글라스) — 이너서랍 위
  box('black', 160, 5212, 680, 5800, CT, CT + 5)
  box('dark', 610, 5380, 660, 5640, CT + 5, CT + 5.6)
  // 벽타일 SI 45x195 모자이크 — 상하부장 사이, 창 주변은 창틀 안쪽까지 감싼다
  box('tileKitchen', 100, 3383, 108, 4000, CT, UP)
  box('tileKitchen', 100, 5200, 108, WY1, CT, UP)
  box('tileKitchen', 100, 4000, 108, 5200, CT, 1080)
  box('tileKitchen', 60, 4000, 108, 5200, 1080, 1088)
  box('tileKitchen', 60, 4000, 108, 4008, 1088, UP)
  box('tileKitchen', 60, 5192, 108, 5200, 1088, UP)
  box('tileKitchen', 60, 4008, 108, 5192, UP - 8, UP)
  box('tileKitchen', 100, 3375, NX1, 3383, CT, UP)
  // 상부장(크림화이트, 깊이 330, 천장까지·몰딩 없음). 문짝은 하단 15 내려 손잡이 대신 잡는다
  carcass('e', 'cabCream', 100, 3375, 412, WY1, UP, H)
  doors('e', 'cabCream', 412, [3705, 4150, 4610, 5215, WY1], UP - 15, H - 3)
  // 하츠 하이드 후드 600(IB60S) — 상부장 바닥에 매립, 아랫면 판만 보임
  box('steel', 122, 5222, 407, 5798, UP - 2, UP + 5)
  box('hoodMesh', 160, 5262, 372, 5700, UP - 3, UP - 2)
  box('dark', 378, 5730, 398, 5780, UP - 3, UP - 2)
  // 북쪽 상부장: 크림 도어 + 아래쪽 모루유리 장(조슈아라이트 프레임, 무타공)
  carcass('s', 'cabCream', 412, 3375, 880, 3687, UP, H)
  carcass('s', 'cabCream', 880, 3375, NX1, 3687, 1853, H)
  carcass('s', 'cabCream', 880, 3375, NX1, 3687, UP, 1853, 'joshua')
  panel('s', 'cabCream', 3687, 412, 880, UP - 15, H - 3)
  doors('s', 'cabCream', 3687, [880, 1347, 1814, NX1], 1853, H - 3)
  for (const [a, b] of [
    [880, 1590],
    [1590, NX1],
  ]) {
    const st = 40
    box('joshua', a + 1.5, 3687, a + st, 3705, UP - 15, 1851)
    box('joshua', b - st, 3687, b - 1.5, 3705, UP - 15, 1851)
    box('joshua', a + st, 3687, b - st, 3705, UP - 15, UP - 15 + st)
    box('joshua', a + st, 3687, b - st, 3705, 1851 - st, 1851)
    box('glassFrost', a + st, 3694, b - st, 3698, UP - 15 + st, 1851 - st)
  }
  // 상부장 하부 LED바(전주백색) — A0.2 입면의 주황선 범위
  box('lampWarm', 392, 3533, 400, 5169, UP - 3, UP)
  box('lampWarm', 455, 3670, 2168, 3678, UP - 3, UP)
  // 남쪽 끝 마감벽(기획서 핑크 표시 가벽). 인덕션 옆 주방 쪽 면은 서쪽 벽과 같은 모자이크 타일 —
  // 상판 위부터 천장까지, 서쪽 벽 모서리에서 상판 끝(740)까지(현장 확인. 도면 A0.2·A0.10·A0.14 에는 이 면이 그려져 있지 않다)
  box('paper', 101, WY1, 740, 5899, 0, CT)
  box({ d: 'paper', nz: 'tileKitchen' }, 101, WY1, 740, 5899, CT, H)
  block(100, 3375, 740, 5900)
  block(740, 3375, NX1, 4015)

  // ═════════ 냉장고장 2629 (A0.2 입면: 키큰장 640 | 김치냉장고장 935 | 20 | 냉장고장 1014 | 20)
  // 장 전체 크림화이트. 위치는 A0.17 평면 환산(서쪽 끝 x≈1795)
  const FW = 5900
  const FF = 5100 // 문짝 전면
  const FC = FF + 18
  const UPF = 1880
  box('cabCream', 1795, FF, 1815, FW - 1, 0, H)
  box('cabCream', 2829, FF, 2849, FW - 1, 0, H)
  carcass('n', 'cabCream', 1815, FC, 2829, FW - 1, UPF, H)
  doors('n', 'cabCream', FC, [1815, 2322, 2829], UPF, H - 3)
  carcass('n', 'cabCream', 2849, FC, 3784, FW - 1, UPF, H)
  doors('n', 'cabCream', FC, [2849, 3316, 3784], UPF, H - 3)
  // 비스포크 키친핏 4도어 914x1860x918 — 상 양문 + 하 2도어, 가운데 가로 홈이 손잡이
  box({ d: 'fridge', nz: 'reveal' }, 1865, 5052, 2779, 5880, 12, 1860)
  for (const [z0, z1] of [
    [12, 885],
    [915, 1860],
  ]) {
    box('fridge', 1867, 4982, 2320, 5052, z0, z1)
    box('fridge', 2324, 4982, 2777, 5052, z0, z1)
  }
  // 김치냉장고 4도어 835x1860x838 — 상 양문 + 하 서랍 2
  box({ d: 'fridge', nz: 'reveal' }, 2899, 5122, 3734, 5880, 12, 1860)
  box('fridge', 2901, 5062, 3314, 5122, 915, 1860)
  box('fridge', 3318, 5062, 3732, 5122, 915, 1860)
  box('fridge', 2901, 5062, 3732, 5122, 455, 885)
  box('fridge', 2901, 5062, 3732, 5122, 12, 445)
  // 키큰장 640: 하부 도어 | 밥솥칸 | 오븐칸(조슈아라이트 내부) | 상부 도어(내부 분전함 — 문 안쪽이라 생략)
  carcass('n', 'cabCream', 3784, FC, 4424, FW - 1, KICK, 760)
  box('cabCream', 3784, FF + 50, 4424, FF + 68, 0, KICK)
  doors('n', 'cabCream', FC, [3784, 4104, 4424], KICK, 760)
  // 뒤판은 옆판 사이에 끼운다(옆판이 벽까지 가야 장 옆면에 오크 뒤판 마구리가 드러나지 않는다)
  box('joshua', 3802, 5700, 4406, FW - 1, 760, 1605)
  box({ d: 'cabCream', px: 'joshua' }, 3784, FF, 3802, FW - 1, 760, 1605)
  box({ d: 'cabCream', nx: 'joshua' }, 4406, FF, 4424, FW - 1, 760, 1605)
  for (const z of [782, 1220, 1605]) box('joshua', 3802, FF, 4406, 5700, z - 20, z)
  carcass('n', 'cabCream', 3784, FC, 4424, FW - 1, 1605, H)
  doors('n', 'cabCream', FC, [3784, 4104, 4424], 1605, H - 3)
  block(1795, 4982, 4424, FW)

  // ═════════ 현관 신발장 1330x350 (행잉·조명형, A0.18) — 서쪽 벽에 붙어 동쪽을 본다
  // 문짝 콘크리트화이트(터치), 가운데 오픈칸 베이네츄럴오크, 상·하 간접조명. 남쪽 1칸은 통문
  const SX = 5425
  const SC = SX - 18
  carcass('e', 'cabConcrete', 5075, 7570, SC, 8900, 230, 1110)
  carcass('e', 'cabConcrete', 5075, 7570, SC, 8900, 1410, H)
  box({ d: 'cabConcrete', px: 'reveal', nz: 'oakBay' }, 5075, 8470, SC, 8900, 1110, 1410)
  box('oakBay', 5075, 7570, 5095, 8470, 1110, 1410)
  box('oakBay', 5095, 7570, SX, 7588, 1110, 1410)
  box('oakBay', 5095, 7588, SX, 8470, 1110, 1128)
  box('oakBay', 5095, 7588, SX, 8470, 1392, 1410)
  panel('e', 'cabConcrete', SC, 8470, 8900, 230, H)
  doors('e', 'cabConcrete', SC, [7570, 8020, 8470], 230, 1110)
  doors('e', 'cabConcrete', SC, [7570, 8020, 8470], 1410, H)
  box('lampWarm', SX - 45, 7600, SX - 35, 8460, 1389, 1392) // 오픈칸 T5
  box('lampWarm', SX - 70, 7600, SX - 60, 8880, 226, 230) // 하부 T5
  block(5075, 7570, SX, 8900)
  // 낮은 신발장 900x400x400 (콘크리트화이트 여닫이 + 오크 상판, 목찬넬 손잡이) — 동쪽 벽
  // 디딤돌 남쪽, 현관 타일 바닥(ENTRY_Z) 위에 놓인다 → 높이 400 은 현관 바닥 기준
  const E = ENTRY_Z
  box('reveal', 6590, 8000, 6954, 8880, E, E + 40)
  carcass('w', 'cabConcrete', 6573, 7990, 6954, 8890, E + 40, E + 382)
  doors('w', 'cabConcrete', 6573, [7990, 8440, 8890], E + 40, E + 362)
  box('oakBay', 6560, 7990, 6573, 8890, E + 368, E + 382)
  box('oakBay', 6545, 7985, 6954, 8895, E + 382, E + 400)
  block(6545, 7985, 6955, 8895)

  // ═════════ 중간방 붙박이장 1450 (실키화이트 3도어, 푸쉬) — PS벽 앞 알코브, 서쪽을 본다
  carcass('w', 'cabSilky', 4043, 100, 4600, 1525, 0, 2208)
  box('cabSilky', 4025, 100, 4043, 145, 0, 2208)
  box('cabSilky', 4025, 1480, 4043, 1525, 0, 2208)
  box('cabSilky', 4025, 145, 4043, 1480, 2160, 2208)
  doors('w', 'cabSilky', 4043, [145, 590, 1035, 1480], 20, 2160)
  box('cabSilky', 4025, 100, 4600, 1525, 2208, H) // 상부 막음
  block(4025, 100, 4600, 1525)

  // ═════════ 거실 확장부 청소기장 1120 (실키화이트, A0.19)
  // 서쪽 = 스탠드청소기칸(안쪽 모서리에 우수관 — 문 안이라 생략), 동쪽 = 로봇청소기칸(하부 개방)
  // 앞면은 남쪽 날개벽(710) 끝 선(A0.13 "기둥까지 깊이 670 확보" — 남쪽 벽 단열 40 은 장 뒤라 따로 그리지 않음),
  // 동쪽 옆면(11620)은 커튼박스(180)에 바로 붙는다
  const CF = 8190
  carcass('n', 'cabSilky', 10500, CF + 18, 11060, 8899, 0, H)
  carcass('n', 'cabSilky', 11060, CF + 18, 11620, 8899, 175, H)
  box('cabSilky', 11060, 8700, 11620, 8899, 0, 175)
  box('cabSilky', 11602, CF + 18, 11620, 8700, 0, 175)
  panel('n', 'cabSilky', CF + 18, 10500, 11060, 10, H)
  panel('n', 'cabSilky', CF + 18, 11060, 11620, 175, H)
  block(10500, CF, 11620, 8900)

  // ═════════ 안방 발코니 공틀장 994 (2도어, 빌스브로형 손잡이, 내부선반) — 남쪽을 본다
  carcass('s', 'cabWhite', 10502, 101, 11496, 782, 0, H)
  box('cabWhite', 10502, 782, 10549, 800, 0, H)
  box('cabWhite', 11449, 782, 11496, 800, 0, H)
  box('cabWhite', 10549, 782, 11449, 800, 2120, H)
  doors('s', 'cabWhite', 782, [10549, 11000, 11449], 20, 2120)
  box('black', 10978, 812, 10990, 826, 1095, 1205)
  box('black', 10979, 800, 10989, 812, 1105, 1115)
  box('black', 10979, 800, 10989, 812, 1185, 1195)
  block(10502, 100, 11496, 800)

  // ═════════ 드레스룸 시스템가구 (화이트 기둥 / 메이플오크 선반, A0.19)
  const post = (x: number, y0: number, y1: number) => box('cabWhite', x - 12.5, y0, x + 12.5, y1, 0, H)
  const shelf = (x0: number, x1: number, y0: number, y1: number, z: number) => box('oakMaple', x0 + 13, y0, x1 - 13, y1, z - 18, z)
  // 북쪽 벽 3680: 선반칸 | 에어드레서칸 | 행거 3칸(2단 옷봉 — Fixtures)
  const [ny0, ny1] = DRESS_N_Y
  for (const x of DRESS_N_POSTS) post(x, 112, 142)
  const NP = DRESS_N_POSTS
  for (const z of [106, 570, 1035, 1500, 1958]) shelf(NP[0], NP[1], ny0, ny1, z)
  shelf(NP[1], NP[2], ny0, ny1, 2058)
  for (let i = 2; i < 5; i++) for (const z of DRESS_SHELF_Z) shelf(NP[i], NP[i + 1], ny0, ny1, z)
  // 에어드레서 595x1960x595 (빌트인 칸)
  carcass('s', 'styler', 7200, 100, 7795, 680, 0, 1960)
  panel('s', 'styler', 680, 7200, 7795, 0, 1960, 15)
  box('black', 7455, 695, 7540, 697, 1480, 1510)
  block(6600, 100, 10280, ny1)
  block(7200, 100, 7795, 697)
  // 파티션 쪽 2310: 화장대 | 행거 2칸(상단 옷봉 + 2단 서랍장)
  const [sy0, sy1] = DRESS_S_Y
  const SP = DRESS_S_POSTS
  for (const x of SP) post(x, 1758, 1788)
  // 화장대: 상부 오픈칸 + 거울 + 작은 선반 + 상판(앞판 서랍)
  shelf(SP[0], SP[1], sy0, sy1, 2016)
  box('cabWhite', SP[0] + 13, 1785, SP[1] - 13, 1799, 800, 1998)
  box('mirror', 8070, 1781, 8610, 1785, 1164, 1910)
  shelf(SP[0], SP[1], 1600, 1781, 970)
  shelf(SP[0], SP[1], sy0, sy1, 800)
  box('cabWhite', SP[0] + 13, sy0, SP[1] - 13, sy0 + 18, 690, 782)
  box('nickel', 8320, sy0 - 8, 8360, sy0, 730, 742)
  for (let i = 1; i < 3; i++) {
    const a = SP[i] + 13
    const b = SP[i + 1] - 13
    shelf(SP[i], SP[i + 1], sy0, sy1, 2016)
    shelf(SP[i], SP[i + 1], sy0, sy1, 1046)
    // 2단 서랍장
    carcass('n', 'cabWhite', a + 5, sy0 + 38, b - 5, sy1 - 1, 0, 560)
    doors('n', 'cabWhite', sy0 + 38, [a + 5, b - 5], 20, 290)
    doors('n', 'cabWhite', sy0 + 38, [a + 5, b - 5], 290, 560)
    for (const z of [155, 425]) box('nickel', (a + b) / 2 - 15, sy0 + 10, (a + b) / 2 + 15, sy0 + 20, z - 6, z + 6)
  }
  block(SP[0] - 13, sy0, 10280, sy1)

  // ═════════ 거실욕실 2250 x 1550 (A0.15, A0.4)
  // 아크릴 매립욕조(Fixtures) + 조적 타일 마감(에이프런 없음) / 타일 젠다이 1500x950
  const T = B1_TUB
  box('tileBath', T.x1, 1675, 4925, 3225, 0, T.top)
  box('tileBath', 4175, 1675, T.x1, T.y0, 0, T.top)
  box('tileBath', 4175, T.y1, T.x1, 3225, 0, T.top)
  block(4175, 1675, 4925, 3225)
  box('tileBath', 4925, 1675, 6400, B1_ZENDAI, 0, 950)
  block(4925, 1675, 6400, B1_ZENDAI)
  block(B1_TOILET.x - 190, B1_ZENDAI, B1_TOILET.x + 190, B1_ZENDAI + 680)
  block(B1_BASIN.x - 272, B1_ZENDAI, B1_BASIN.x + 272, B1_ZENDAI + 455)
  // 히든바스 이너프 슬라이드장 1200x800x190 (아이보리, 거울 슬라이딩 + 양끝 오픈칸 + 하부조명)
  slideCabinet(g, 's', 1675, 5130, 6330, 1250, 2050)
  // 비반트 SG01 자석형 스프레이건 — 변기 왼쪽 젠다이 앞면
  box('nickel', 5770, B1_ZENDAI, 5810, B1_ZENDAI + 10, 700, 770)
  box('nickel', 5778, B1_ZENDAI + 10, 5802, B1_ZENDAI + 36, 660, 790)
  box('dark', 5784, B1_ZENDAI + 36, 5796, B1_ZENDAI + 40, 740, 770)
  // 힘펠 휴젠뜨 II (477x313) 천장 — 위치는 A0.15 평면 환산
  box({ d: 'cabWhite', py: 'none' }, 5170, 2750, 5647, 3063, BATH_H - 14, BATH_H)
  box('reveal', 5250, 2860, 5520, 2950, BATH_H - 15, BATH_H - 14)
  box('dark', 5570, 2880, 5610, 2930, BATH_H - 15, BATH_H - 14)
  // 라인유가(봉수형) — 위치 미표기, 욕조 앞에 둔 추정값
  box('sinkSteel', 4940, 2400, 4990, 3150, 0, 1.5)
  box('dark', 4952, 2410, 4978, 3140, 1.5, 2)

  // ═════════ 안방욕실 1450 x 1218 (A0.16) — 기존 조적 젠다이 + 인조대리석(베이지 아일랜드 12T)
  box({ d: 'tileBath2', py: 'none' }, 5275, 100, B2_ZENDAI, 1525, 0, 950)
  box('counterIsland', 5275, 100, B2_ZENDAI + 12, 1525, 950, 962)
  block(5275, 100, B2_ZENDAI, 1525)
  block(B2_ZENDAI, B2_TOILET.y - 200, B2_ZENDAI + 690, B2_TOILET.y + 200)
  block(B2_ZENDAI, B2_BASIN.y - 252, B2_ZENDAI + 445, B2_BASIN.y + 252)
  // 이너프 슬라이드장 1300x800 (A0.16 입면: 젠다이 950 + 300 위, 좌우 74 / 76 — 견적서 1400x900 은 천장 2100 을 넘는다)
  slideCabinet(g, 'e', 5275, 163, 1463, 1250, 2050)
  // 힘펠 플렉스 C2-100LF (205x205)
  box({ d: 'cabWhite', py: 'none' }, 6118, 362, 6323, 567, BATH_H - 12, BATH_H)
  box('reveal', 6150, 394, 6291, 535, BATH_H - 13, BATH_H - 12)
  // 라인유가 — 위치 미표기, 동쪽 벽 아래 추정
  box('sinkSteel', 6330, 160, 6380, 640, 0, 1.5)
  box('dark', 6342, 170, 6368, 630, 1.5, 2)

  // ═════════ 세탁실·보일러실 (A0.4, A0.17)
  // 세탁 유가 — 위치 미표기(추정). 평면 ⊕ 표시는 직부등이라 그 옆 벽 쪽에 둔다
  box('sinkSteel', 1420, 7165, 1520, 7265, 0, 1.5)
  box('dark', 1435, 7180, 1505, 7250, 1.5, 2)
  // 보일러 480x287x680 (벽걸이, 남쪽 벽) + 하부 배관
  box('cabWhite', 955, 8613, 1435, 8899, 1000, 1680)
  box('dark', 1150, 8609, 1240, 8613, 1450, 1500)
  for (const x of [1040, 1120, 1250, 1350]) box('steel', x - 10, 8830, x + 10, 8850, 620, 1000)
  block(955, 8613, 1435, 8900)

  // ═════════ 시스템에어컨 실외기 — 안방 발코니 창 밖 거치대(A0.7). 크기는 3실 멀티 실외기 통상값 추정
  box({ d: 'cabWhite', nx: 'reveal' }, 11760, 3370, 12090, 4310, 150, 1148)
  box('dark', 11705, 3380, 12110, 3420, 110, 150)
  box('dark', 11705, 4260, 12110, 4300, 110, 150)
}

/**
 * 히든바스 이너프 슬라이드장: 몸통 가운데를 거울 2장이 앞뒤 레일로 덮고 양끝은 오픈 선반칸.
 * face: 's' = 북쪽 벽에 걸려 남쪽을 봄, 'e' = 서쪽 벽에 걸려 동쪽을 봄. wall = 벽면 좌표, s0~s1 = 벽 방향 범위
 */
function slideCabinet(g: Geo, face: 's' | 'e', wall: number, s0: number, s1: number, z0: number, z1: number) {
  const D = 190
  const OPEN = 150
  const bx = (m: Mats, a0: number, a1: number, n0: number, n1: number, h0: number, h1: number) => {
    if (face === 's') g.box(m, a0, wall + n0, a1, wall + n1, h0, h1)
    else g.box(m, wall + n0, a0, wall + n1, a1, h0, h1)
  }
  const m = 'bathCab'
  bx(m, s0 + OPEN, s1 - OPEN, 0, D - 20, z0, z1)
  for (const [a, b, side] of [
    [s0, s0 + OPEN, s0],
    [s1 - OPEN, s1, s1 - 15],
  ]) {
    bx(m, a, b, 0, 15, z0, z1)
    bx(m, side, side + 15, 15, D - 20, z0, z1)
    bx(m, a, b, 15, D - 20, z0, z0 + 18)
    bx(m, a, b, 15, D - 20, z1 - 18, z1)
    for (const k of [1, 2]) {
      const z = z0 + ((z1 - z0) * k) / 3
      bx(m, a, b, 15, D - 25, z - 8, z + 8)
    }
  }
  const mid = (s0 + s1) / 2
  bx('mirror', s0 + OPEN - 5, mid + 10, D - 16, D - 12, z0 - 7, z1 + 7)
  bx('mirror', mid - 10, s1 - OPEN + 5, D - 8, D - 4, z0 - 7, z1 + 7)
  bx('lampWarm', s0 + 20, s1 - 20, D - 70, D - 50, z0 - 4, z0)
}
