'use client'

import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { HOUSE_CENTER, SUN_DIR } from './sun'
import { EYE_HEIGHT, type ViewMode } from './store'
import type { Quality } from './quality'
import { HAZE, PANO_R, Y_BOTTOM, Y_TOP, panoramaTexture, skyTexture } from './panorama'
import { branchTexture, branchTreeGeometry, siteTexture, WALL_ROCK_COLORS } from './siteGround'
import { NORTH_CORE, SOUTH_PIER, apartmentMaterial, apartmentTextures, digitTexture, lowMaterial, lowTexture } from './facades'
import {
  CAR_COLORS,
  carGeometry,
  PINE_COLORS,
  ROCK_COLORS,
  TREE_COLORS,
  groundGeometry,
  addForest,
  canopyMaterial,
  forestTexture,
  groundTexture,
  HOUSE_ROOFS,
  HOUSE_WALLS,
  houseGeometries,
  neighbourGeometry,
  ownBuildingGeometry,
  pineGeometry,
  rockGeometry,
  treeGeometry,
} from './surroundings'

/**
 * 창밖 풍경 — 우리 집 창에서 본 실제 주변(src/site/site-data.json).
 * 원경: 실측 지평선으로 그린 산·도시 파노라마 원통 + 하늘 구.
 * 근경: 700m 안 이웃 건물(한 지오메트리, 재질 5개 — 입면은 facades.ts) + 동 번호 + 지형 + OSM 도로·주차칸 + 나무·차(인스턴스) + 우리 동의 나머지.
 * 저화질에서는 나무를 생략하고 텍스처를 줄인다.
 * 방위 변환은 src/site/orientation.ts 한 곳에서 정한다.
 */

const SKY_R = 1200

export function Backdrop({ mode, quality }: { mode: ViewMode; quality: Quality }) {
  const high = quality === 'high'
  const scene = useThree((s) => s.scene)

  const pano = useMemo(() => {
    const common = { side: THREE.BackSide, toneMapped: false, fog: false, depthWrite: false } as const
    return {
      sky: new THREE.MeshBasicMaterial({ ...common, map: skyTexture() }),
      pano: new THREE.MeshBasicMaterial({
        ...common,
        transparent: true,
        map: high ? panoramaTexture(2048, 448, 8) : panoramaTexture(1024, 224, 2),
      }),
    }
  }, [high])

  const near = useMemo(() => {
    const an = high ? 8 : 2
    const tex = apartmentTextures(an)
    const basic = (o: THREE.MeshBasicMaterialParameters) => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, ...o })
    // FACADE_GROUPS 순서: 아파트 남측 발코니면 / 북측 복도면 / 측벽 / 저층 / 지붕
    const mats = [
      apartmentMaterial(tex.south, SOUTH_PIER, !high),
      apartmentMaterial(tex.north, NORTH_CORE, !high),
      apartmentMaterial(tex.end, [-1, -1], !high, 1, 3),
      lowMaterial(lowTexture(an)),
      basic({}),
    ]
    const digitMat = basic({ map: digitTexture(an), alphaTest: 0.5 })
    const ground = groundGeometry(high)
    const groundMat = basic({ map: groundTexture(an), side: THREE.DoubleSide })
    const forest = forestTexture(an)
    addForest(groundMat, forest)
    const treeMat = canopyMaterial(forest, 1)
    const solidMat = canopyMaterial(forest)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const v = new THREE.Vector3()
    const sc = new THREE.Vector3()
    const col = new THREE.Color()
    // 낙엽수·소나무 두 인스턴스 메시(재질 공유). 크기·회전·색은 자리 난수로
    const plant = (geo: THREE.BufferGeometry, data: number[], colors: string[], mat: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geo, mat, data.length / 4)
      for (let i = 0; i < mesh.count; i++) {
        const [x, y, z, k] = data.slice(i * 4, i * 4 + 4)
        const r = (k * 97) % 1
        q.setFromAxisAngle(v.set(0, 1, 0), k * 40)
        mesh.setMatrixAt(i, m.compose(v.set(x, y, z), q, sc.set(k, k * (0.8 + 0.4 * ((k * 7) % 1)), k)))
        mesh.setColorAt(i, col.set(colors[Math.floor(r * colors.length)]))
      }
      mesh.computeBoundingSphere()
      return mesh
    }
    const trees = plant(treeGeometry(), ground.trees, TREE_COLORS, treeMat)
    const pines = plant(pineGeometry(), ground.pines, PINE_COLORS, solidMat)
    const rocks = plant(rockGeometry(), ground.rocks, ROCK_COLORS, solidMat)
    // 우리 동 둘레: 지면(투명 테두리로 바깥 지형과 섞임), 소품, 옹벽 자연석, 잎 진 조경수(가지 알파 평면)
    const siteMat = new THREE.MeshBasicMaterial({ map: siteTexture(an), vertexColors: true, transparent: true, toneMapped: false })
    // 바깥 고리(이웃 동 둘레, 거친 텍스처) — 정밀 지면보다 먼저 그린다
    const ringMat = new THREE.MeshBasicMaterial({ map: siteTexture(an, true), vertexColors: true, transparent: true, alphaTest: 0.02, toneMapped: false })
    const wallRocks = plant(rockGeometry(), ground.wallRocks, WALL_ROCK_COLORS, solidMat)
    const branchMat = basic({ map: branchTexture(an), alphaTest: 0.45, side: THREE.DoubleSide })
    const branchTrees = plant(branchTreeGeometry(), ground.branchTrees, ['#f2ece4', '#e6ded4', '#fbf6ee', '#ddd5cb'], branchMat)
    // 저층 주택(벽 + 지붕 두 인스턴스 메시, 같은 행렬)
    const hg = houseGeometries()
    const n = ground.houses.length / 8
    const houseWalls = new THREE.InstancedMesh(hg.wallGeo, basic({}), n)
    const houseRoofs = new THREE.InstancedMesh(hg.roofGeo, basic({ vertexColors: false }), n)
    for (let i = 0; i < n; i++) {
      const [x, y, z, w, d, h, rot, r] = ground.houses.slice(i * 8, i * 8 + 8)
      q.setFromAxisAngle(v.set(0, 1, 0), rot)
      m.compose(v.set(x, y, z), q, sc.set(w, h, d))
      houseWalls.setMatrixAt(i, m)
      houseRoofs.setMatrixAt(i, m)
      houseWalls.setColorAt(i, col.set(HOUSE_WALLS[Math.floor(r * HOUSE_WALLS.length)]))
      houseRoofs.setColorAt(i, col.set(HOUSE_ROOFS[Math.floor(((r * 7.3) % 1) * HOUSE_ROOFS.length)]).multiplyScalar(0.62 + 0.45 * SUN_DIR.y))
    }
    houseWalls.computeBoundingSphere()
    houseRoofs.computeBoundingSphere()
    // 단지 주차칸의 차(한 인스턴스 메시)
    const nc = ground.cars.length / 5
    const cars = new THREE.InstancedMesh(carGeometry(), basic({}), nc)
    for (let i = 0; i < nc; i++) {
      const [x, y, z, rot, r] = ground.cars.slice(i * 5, i * 5 + 5)
      q.setFromAxisAngle(v.set(0, 1, 0), rot)
      cars.setMatrixAt(i, m.compose(v.set(x, y, z), q, sc.set(0.95 + 0.1 * r, 1, 1)))
      cars.setColorAt(i, col.set(CAR_COLORS[Math.floor(r * CAR_COLORS.length)]))
    }
    cars.computeBoundingSphere()
    return {
      mats,
      groundMat,
      roadMat: basic({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      treeMat,
      neighbours: neighbourGeometry(high),
      digitMat,
      own: ownBuildingGeometry(),
      ground,
      forest,
      trees,
      pines,
      rocks,
      solidMat,
      siteMat,
      ringMat,
      wallRocks,
      branchMat,
      branchTrees,
      propsMat: basic({}),
      houseWalls,
      houseRoofs,
      cars,
    }
  }, [high])

  useEffect(
    () => () => {
      for (const mat of [...near.mats, near.groundMat, near.roadMat, near.treeMat, near.solidMat, near.siteMat, near.ringMat, near.branchMat, near.propsMat, near.digitMat]) {
        mat.map?.dispose()
        mat.dispose()
      }
      for (const g of [near.neighbours.buildings, near.neighbours.digits, near.own, near.ground.terrain, near.ground.roads, near.trees.geometry, near.pines.geometry, near.rocks.geometry, near.wallRocks.geometry, near.branchTrees.geometry, near.ground.site, near.ground.siteRing]) g.dispose()
      near.ground.props?.dispose()
      near.wallRocks.dispose()
      near.branchTrees.dispose()
      near.trees.dispose()
      near.pines.dispose()
      near.rocks.dispose()
      near.forest.dispose()
      for (const h of [near.houseWalls, near.houseRoofs, near.cars]) {
        h.geometry.dispose()
        ;(h.material as THREE.Material).dispose()
        h.dispose()
      }
    },
    [near],
  )

  // 먼 건물·지형만 아지랑이에 잠기게 — 집은 항상 150m 안이라 영향 없다
  useEffect(() => {
    scene.fog = new THREE.Fog(HAZE, 240, 2300)
    return () => {
      scene.fog = null
    }
  }, [scene])

  const [cx, , cz] = HOUSE_CENTER.toArray()
  return (
    <>
      <group position={[cx, EYE_HEIGHT, cz]}>
        <mesh material={pano.sky} renderOrder={-3}>
          <sphereGeometry args={[SKY_R, 32, 16]} />
        </mesh>
        {/* 투명 재질이라 불투명 물체 뒤에 그려지고, 깊이 검사로 가까운 것에 가려진다 */}
        <mesh material={pano.pano} position={[0, (Y_TOP + Y_BOTTOM) / 2, 0]}>
          <cylinderGeometry args={[PANO_R, PANO_R, Y_TOP - Y_BOTTOM, 180, 1, true]} />
        </mesh>
      </group>
      <mesh geometry={near.ground.terrain} material={near.groundMat} />
      <mesh geometry={near.ground.roads} material={near.roadMat} />
      <mesh geometry={near.ground.siteRing} material={near.ringMat} renderOrder={1} />
      <mesh geometry={near.ground.site} material={near.siteMat} renderOrder={2} />
      {near.ground.props && <mesh geometry={near.ground.props} material={near.propsMat} />}
      {near.wallRocks.count > 0 && <primitive object={near.wallRocks} />}
      {near.branchTrees.count > 0 && <primitive object={near.branchTrees} />}
      {near.trees.count > 0 && <primitive object={near.trees} />}
      {near.pines.count > 0 && <primitive object={near.pines} />}
      {near.rocks.count > 0 && <primitive object={near.rocks} />}
      <primitive object={near.houseWalls} />
      <primitive object={near.houseRoofs} />
      {near.cars.count > 0 && <primitive object={near.cars} />}
      <mesh geometry={near.neighbours.buildings} material={near.mats} />
      <mesh geometry={near.neighbours.digits} material={near.digitMat} />
      {/* 우리 동 나머지는 조감도에서 집을 감싸 버리므로 산책 모드에서만 */}
      <mesh geometry={near.own} material={near.mats} visible={mode === 'walk'} />
    </>
  )
}
