/**
 * site-data.json(OSM + SRTM) 보정 — 거실·안방 발코니(남향) 조망을 사진과 맞추려고 이름으로 덮어쓴다.
 *
 * 근거(2026-12 확인):
 * - 네이버 위성지도(현재): 단지 남쪽 = 폭 40~60m 숲 띠 → 이면도로 → 대학 캠퍼스(대일관·청운관(청색 지붕)·문예관·북악관,
 *   그 남쪽 원형 건물·본관·은주관·혜인관, 큰 운동장). 남동쪽 = 초등학교·중학교(붉은 트랙·녹색 운동장).
 * - 네이버 항공뷰(2009-03, 단지 북쪽·남쪽·남서쪽 상공): 캠퍼스는 붉은 벽돌 5~9층(녹색·청색 지붕), 유리 원통 탑(약 12층),
 *   숲 띠는 겨울 낙엽수(회갈색) + 소나무, 화강암 노두.
 * - 네이버 거리뷰 지면 고도(land_altitude): 우리 동 남쪽 길 108m, 캠퍼스 북서 길 135~149m, 동쪽 바위 절벽 밑 111m.
 *   SRTM 값(우리 동 103.2m 기준)과의 차이 ≈ −5m 를 빼서 캠퍼스 지반 ≈ 140m 로 본다.
 * - OSM 높이는 모두 추정값(학교 12m·대학 12m)이라 사진의 층수로 바꾼다(층수는 사진에서 센 근사치 — 유추).
 * - 네이버 거리뷰(2026-02, 128동 주차장·대학 서경로): 초등학교 북쪽 면은 붉은 벽돌 4개 층에 작은 창이 드문드문, 맨 위층만 회색 판에 띠창 + 옥상 난간.
 *   대학 한림관은 청록 유리 커튼월 원통, 그 동쪽(은주관 쪽)은 회색 석재 판에 위가 둥근 긴 창. 나머지 석재 건물의 아치 창은 같은 캠퍼스 양식으로 유추.
 * - SRTM 은 지표면 모델이라 숲 띠·캠퍼스 표본은 나무·지붕 높이만큼 높게 나온다 → 600m 안 지평선 표본을 낮춘다.
 */

export interface BuildingFix {
  ground?: number
  heightM?: number
  wall?: string
  roof?: string
  /** 입면 종류(facades.ts LOW_FACES) */
  face?: number
  /** 맨 위 h m 는 다른 벽(큰 창) — 초등학교의 회색 띠창 층 */
  band?: { h: number; wall: string }
}

/** 이름 → 보정. 이름이 겹치는 '본관'은 종류로 가른다 */
const FIXES: Record<string, BuildingFix> = {
  // 대학(캠퍼스 북쪽 줄 — 숲 띠 바로 위)
  'university:대일관': { ground: 139, heightM: 24, wall: '#86605a', roof: '#5f8f6c' },
  'university:청운관': { ground: 140, heightM: 33, wall: '#8c6256', roof: '#4f7fae' },
  'university:문예관': { ground: 137, heightM: 20, wall: '#c9c4b8', roof: '#8e908f', face: 3 },
  'university:북악관': { ground: 134, heightM: 26, wall: '#b7b5ae', roof: '#8e908f', face: 3 },
  'university:상승관': { ground: 143, heightM: 12, wall: '#957262', roof: '#7d8b80' },
  // 캠퍼스 가운데·남쪽
  'university:한림관': { ground: 141, heightM: 46, wall: '#6f9bb0', roof: '#9b4a3e', face: 2 }, // 유리 원통 탑, 꼭대기 붉은 왕관
  'university:본관': { ground: 136, heightM: 22, wall: '#cbc3b1', roof: '#8e908f', face: 3 }, // 석재 기둥 입면
  'university:혜인관': { ground: 141, heightM: 30, wall: '#d3d1ca', roof: '#8e908f', face: 3 },
  'university:은주관': { ground: 140, heightM: 26, wall: '#cfcbc0', roof: '#8e908f', face: 3 },
  'university:유담관': { ground: 125, heightM: 30, wall: '#9ea7ae', roof: '#6f777c' },
  'university:수인관': { ground: 134, heightM: 24, wall: '#c7c3b9', roof: '#8e908f', face: 3 },
  'school:본관': { ground: 145, heightM: 20, wall: '#c8c0b2' },
  'school:중앙관': { ground: 140, heightM: 20, wall: '#c8c0b2' },
  'school:어학관': { ground: 136, heightM: 20, wall: '#8c6256', roof: '#5f8f6c' },
  'school:기숙사': { ground: 132, heightM: 24, wall: '#86605a', roof: '#5f8f6c' },
  // 남동쪽 초·중학교(단지와 같은 높이, 붉은 벽돌 + 회색)
  'school:보람관': { ground: 108, heightM: 18, wall: '#8a6055', roof: '#5f8f6c' },
  'school:슬기관': { ground: 110, heightM: 18, wall: '#8f6658', roof: '#4f7fae' },
  'school:창조관': { ground: 112, heightM: 10, wall: '#b8b6b0', roof: '#8e908f' },
  // 128·130동 밑동 = 거리뷰 지면 고도(128동 주차장 107m, 130동 앞 남쪽 길 108m)에 우리 동 기준 보정 −5.8m(siteGround.ts)
  'apartments:128': { ground: 101.7 },
  'apartments:130': { ground: 102.2 },
}

/** 이름 없는 건물은 OSM id 로 */
const FIXES_BY_ID: Record<string, BuildingFix> = {
  // 초등학교 본동(128동 남쪽 30m, 거리뷰 nv-l2: 벽돌 저층부 + 회색 상층, 6~7층)
  // 밑동은 128동 주차장·학교 앞 길과 같은 높이(거리뷰 p128s-180 에서 담장 앞 길과 1층이 같은 높이, 네이버 고도 107m − 5.8).
  // 지붕 높이(해발 130m)는 거실 조망에서 맞춘 값 그대로
  'b0190': { ground: 101.6, heightM: 28.4, wall: '#94705f', roof: '#a9aaa6', face: 1, band: { h: 4.6, wall: '#bdbcb7' } },
}

export function buildingFix(b: { id: string; name: string | null; kind: string }): BuildingFix {
  return FIXES_BY_ID[b.id] ?? (b.name ? FIXES[`${b.kind}:${b.name}`] : undefined) ?? {}
}

/** 600m 안 SRTM 지평선 표본(숲·지붕 포함)을 맨땅 높이로 낮추는 양(m) */
export function horizonBias(distM: number) {
  return distM < 600 ? 12 : 0
}
