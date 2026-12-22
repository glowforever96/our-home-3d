import * as THREE from 'three'

import {
  coatMap,
  fabricWeave,
  filmStone,
  filmWood,
  mottle,
  perfMap,
  plasterBump,
  rng,
  slitMap,
  smcMap,
  stippleBump,
  tileMaps,
  woodMaps,
  type TileSpec,
} from './textures'

/** 캔버스 텍스처(UV 미터 단위 → 1/실제크기 반복) — 붙박이 재질 구역에서 사용 */
function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, sizeM: [number, number]) {
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  draw(cv.getContext('2d')!)
  const t = new THREE.CanvasTexture(cv)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  t.repeat.set(1 / sizeM[0], 1 / sizeM[1])
  return t
}

/** 타일 재질: 색 맵 + 줄눈 요철 */
function tileMat(t: TileSpec, roughness: number) {
  const { map, bump } = tileMaps(t)
  return new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 0.6, roughness })
}

// 줄눈: 아덱스 FG4 #248 아이보리 / 주방은 #212 볼케이노
const IVORY = '#ddd4cb'

export function makeMaterials(): Record<string, THREE.Material> {
  const std = (color: string, roughness = 0.9, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra })
  const glow = (color: string) => new THREE.MeshBasicMaterial({ color, toneMapped: false })
  const plaster = plasterBump()
  const wood = woodMaps()
  const film = (map: THREE.Texture, roughness: number) => new THREE.MeshStandardMaterial({ map, roughness })
  const tex = (map: THREE.Texture, roughness = 0.6) => new THREE.MeshStandardMaterial({ map, roughness })

  return {
    // 벽·천장 — 실크벽지 LX 디아망 PR002-12 회벽/크림화이트: 무늬 없이 엠보만, 무광
    paper: new THREE.MeshStandardMaterial({
      map: mottle('paperMottle', '#f1eee8', 0.012, 2.3, 41),
      bumpMap: plaster,
      bumpScale: 0.35,
      roughness: 0.88,
    }),
    ext: std('#b5b4ae', 1),
    // 그림자 전용 심·지붕: 화면에는 그리지 않고 그림자 맵에만 양면으로 들어간다(build.ts)
    shadowCore: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }),
    // 발코니 탄성코트 베이지 세라믹A
    paint: new THREE.MeshStandardMaterial({ map: coatMap(), bumpMap: stippleBump(), bumpScale: 0.4, roughness: 0.75 }),
    ceiling: new THREE.MeshStandardMaterial({
      map: mottle('ceilMottle', '#f4f2ed', 0.01, 2.7, 43),
      bumpMap: plaster,
      bumpScale: 0.25,
      roughness: 0.92,
    }),
    // 욕실 SMC 천장재
    smc: new THREE.MeshStandardMaterial({ map: smcMap(), roughness: 0.45 }),
    cap: std('#4a4a48', 1),
    // 걸레받이·마이너스몰딩: 영림 PS101 솔리드 화이트
    base: std('#f4f2ec', 0.55),
    minus: std('#cfccc4', 0.9), // 마이너스몰딩 홈(그늘진 면)
    frame: std('#f3f2ee', 0.6),
    // 거실욕실 벽·바닥 ECOS WH 600각 / 안방욕실 벽 WT3670 300x600(가로) / 바닥 VG3341 300각
    tileBath: tileMat({ key: 'ecos', w: 600, h: 600, cols: 2, rows: 2, base: '#cfc8bc', grout: IVORY, joint: 2, vary: 0.03, veins: false, seed: 3 }, 0.6),
    tileBath2: tileMat({ key: 'wt3670', w: 600, h: 300, cols: 2, rows: 4, base: '#cdcdcb', grout: IVORY, joint: 2, vary: 0.04, veins: true, seed: 4 }, 0.5),
    // 주방 벽: 순일 SI 10M 45x195 무광 화이트, 세로 일자 쌓기, 줄눈 볼케이노
    tileKitchen: tileMat({ key: 'mosaic', w: 45, h: 195, cols: 8, rows: 2, base: '#f2f1ec', grout: '#a6a5a1', joint: 3, vary: 0.03, veins: false, seed: 12 }, 0.55),
    // 바닥 — 강마루 구정 그랜드 본오크 165 (동서 방향으로 깔림, 집 전체 연속)
    wood: new THREE.MeshStandardMaterial({ map: wood.map, bumpMap: wood.bump, bumpScale: 0.5, roughnessMap: wood.rough, roughness: 0.62 }),
    tileBathF: tileMat({ key: 'ecosF', w: 600, h: 600, cols: 2, rows: 2, base: '#cbc4b8', grout: IVORY, joint: 2, vary: 0.03, veins: false, seed: 5 }, 0.65),
    tileBath2F: tileMat({ key: 'vg3341', w: 300, h: 300, cols: 3, rows: 3, base: '#c4c4c3', grout: IVORY, joint: 3, vary: 0.05, veins: true, seed: 7 }, 0.75),
    // 현관 IBIZA WHITE 600각 포세린(쿨 라이트그레이 스톤결)
    tileEntry: tileMat({ key: 'ibiza', w: 600, h: 600, cols: 2, rows: 2, base: '#d6d5d1', grout: IVORY, joint: 2, vary: 0.04, veins: true, seed: 6 }, 0.62),
    // 발코니 300각 33001
    tileBalcony: tileMat({ key: 'balc', w: 300, h: 300, cols: 3, rows: 3, base: '#c9c6bf', grout: IVORY, joint: 3, vary: 0.05, veins: false, seed: 8 }, 0.75),
    concrete: std('#9d9c97', 1),
    // 인조대리석(욕실 문지방)
    marble: std('#ece8e0', 0.25),
    // 문·창 — 방문·문틀·중문: 영림 PW968(YL-190 체스트넛) 세로결 / 문틀 상부는 가로결
    door: film(filmWood(false), 0.6),
    doorWood: film(filmWood(false), 0.6),
    doorWoodH: film(filmWood(true), 0.6),
    // 안방 슬라이딩도어 발렌무디화이트 PX450-4
    filmStone: film(filmStone('px450', '#f0ede6', 51), 0.75),
    // 현관문·문틀 발렌블랑 PX449
    filmBlanc: film(filmStone('px449', '#eae8e3', 52), 0.78),
    // 확장부 방화문 한솔 실키화이트
    doorSteel: std('#f2ede6', 0.6),
    // 보일러실 방화문(도장)
    doorPaint: std('#e9e7e1', 0.5),
    // 손잡이: 도무스 511 Ni 새틴니켈
    handle: std('#b9b2a4', 0.38, { metalness: 1 }),
    lockBody: std('#232325', 0.3, { metalness: 0.4 }),
    // 창호 KCC PVC 화이트 / 레일 캡
    pvc: std('#f3f3f0', 0.45),
    rail: std('#c8c8c8', 0.3, { metalness: 0.7 }),
    // 스위치·콘센트 르그랑 아펠라 화이트
    plate: std('#f2f2f0', 0.35),
    glass: new THREE.MeshStandardMaterial({
      color: '#e8f0ec',
      transparent: true,
      opacity: 0.14,
      roughness: 0.02,
      envMapIntensity: 1.6,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    glassFrost: new THREE.MeshStandardMaterial({
      color: '#f1f1ec',
      transparent: true,
      opacity: 0.72,
      roughness: 0.8,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    // 중문·가벽 패브릭 접합유리: 우윳빛 + 직조 결, 겉면은 유리 광택
    glassFabric: new THREE.MeshStandardMaterial({
      map: fabricWeave(),
      transparent: true,
      opacity: 0.8,
      roughness: 0.3,
      envMapIntensity: 1.2,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    // 가구
    cabWhite: std('#f1efea', 0.55),
    cabCream: std('#efe9dc', 0.55),
    cabWood: std('#d6c2a2', 0.6),
    counter: std('#e7e0d2', 0.3),
    steel: std('#c4c6c8', 0.3, { metalness: 0.85 }),
    steelWarm: std('#d9d6cf', 0.4, { metalness: 0.35 }),
    styler: std('#d8d2c8', 0.25, { metalness: 0.3 }),
    porcelain: std('#fbfbf9', 0.15),
    tubInner: std('#dfe2e1', 0.2),
    // 실시간 반사가 없어 금속성 거울은 짙은 회색 판으로 보인다 → 밝은 은빛 면 + 광택 정도로 표현
    mirror: std('#dfe5e7', 0.08, { metalness: 0.4 }),
    black: std('#1b1b1c', 0.2),
    dark: std('#2c2c2d', 0.8),
    seam: std('#b9b5ab', 1),
    acWhite: std('#f2f2f0', 0.5),
    // 무풍 판넬: 마이크로홀 / 흡입 그릴 슬릿
    acPerf: new THREE.MeshStandardMaterial({ map: perfMap(), roughness: 0.5 }),
    acSlit: new THREE.MeshStandardMaterial({ map: slitMap(), roughness: 0.5 }),
    // ── 붙박이·기기 전용 재질 (builtins/fixtures 담당 구역) ──
    ...(() => {
      /** 목재 무늬 PET/LPM. along = 'v' 면 결이 세로(문짝), 'u' 면 가로(선반) */
      const grain = (base: string, line: string, seed: number, along: 'u' | 'v', size: number, rough: number) => {
        const t = canvasTexture(
          256,
          256,
          (c) => {
            const r = rng(seed)
            c.fillStyle = base
            c.fillRect(0, 0, 256, 256)
            for (let i = 0; i < 70; i++) {
              const p = r() * 256
              const amp = 1 + r() * 5
              const ph = r() * Math.PI * 2
              const k = 1 + Math.floor(r() * 3)
              c.strokeStyle = line
              c.globalAlpha = 0.06 + r() * 0.2
              c.lineWidth = 0.6 + r() * 1.6
              for (const off of [-256, 0, 256]) {
                c.beginPath()
                for (let s = 0; s <= 256; s += 8) {
                  const q = p + off + Math.sin((s / 256) * Math.PI * 2 * k + ph) * amp
                  if (along === 'v') c.lineTo(q, s)
                  else c.lineTo(s, q)
                }
                c.stroke()
              }
            }
            c.globalAlpha = 1
          },
          [size, size],
        )
        return tex(t, rough)
      }
      return {
        joshua: grain('#d9c4a6', '#b39a7e', 11, 'v', 0.6, 0.65), // 조슈아라이트(하부장)
        oakBay: grain('#c2a074', '#a07e55', 12, 'v', 0.6, 0.62), // 베이네츄럴오크(신발장 니치·상판)
        oakMaple: grain('#d8c3a0', '#bfa47e', 13, 'u', 0.8, 0.6), // 메이플오크(시스템 선반)
        cabSilky: std('#f1ece3', 0.55), // 실키화이트
        cabConcrete: std('#e2dad2', 0.78), // 콘크리트화이트
        reveal: std('#5f5a54', 1), // 문짝 사이 그림자 줄
        fridge: std('#e8e4dc', 0.28, { metalness: 0.1 }), // 비스포크 키친핏(색상 미확인)
        sinkSteel: std('#b9b9b6', 0.42, { metalness: 1 }),
        hoodMesh: std('#aeb0b0', 0.6, { metalness: 0.7 }),
        nickel: std('#b9b6ae', 0.4, { metalness: 1 }),
        bathCab: std('#c9c0b4', 0.6), // 히든바스 아이보리(IV)
        counterIsland: std('#e1d6c4', 0.4), // 안방 젠다이 인조대리석 베이지 아일랜드
      }
    })(),
    // ── /붙박이·기기 전용 재질 ──
    // 조명
    lamp: glow('#fffdf5'),
    lampWarm: glow('#ffe9c4'),
  }
}

/** 투명 재질은 불투명 재질 뒤에 그려야 한다 */
export const TRANSPARENT = new Set(['glass', 'glassFrost', 'glassFabric'])
