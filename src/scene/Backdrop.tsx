'use client'

import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { HOUSE_CENTER, SUN_DIR } from './sun'
import { EYE_HEIGHT, type ViewMode } from './store'
import type { Quality } from './quality'
import { PANO_R, Y_BOTTOM, Y_TOP, panoramaTexture } from './panorama'
import { NIGHT, skyAt, useDaylight } from './daylight'
import { sunlit, sunShadow } from './sunShadow'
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
  houseMaterial,
  neighbourGeometry,
  ownBuildingGeometry,
  pineGeometry,
  rockGeometry,
  treeGeometry,
  lampTexture,
  shadowCasterGeometry,
} from './surroundings'

/**
 * 창밖 풍경 — 우리 집 창에서 본 실제 주변(src/site/site-data.json).
 * 원경: 실측 지평선으로 그린 산·도시 파노라마 원통 + 하늘 구.
 * 근경: 700m 안 이웃 건물(한 지오메트리, 재질 5개 — 입면은 facades.ts) + 동 번호 + 지형 + OSM 도로·주차칸 + 나무·차(인스턴스) + 우리 동의 나머지.
 * 저화질에서는 나무를 생략하고 텍스처를 줄인다.
 * 해 그림자와 해 방향에 따른 벽면 밝기는 sunShadow.ts 가 재질마다 덧붙인다(가로등·불빛처럼 더해 그리는 것은 빼고).
 * 방위 변환은 src/site/orientation.ts 한 곳에서 정한다.
 */

const SKY_R = 1200

/** 하늘: 고도별 네 가지 색을 잇고, 해 둘레에 노을빛과 해를 그린다 */
const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uLow;
uniform vec3 uHorizon;
uniform vec3 uBelow;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform float uGlow;
uniform float uDisc;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float e = degrees(asin(clamp(d.y, -1.0, 1.0)));
  vec3 col = mix(uHorizon, uLow, smoothstep(0.0, 11.0, e));
  col = mix(col, uMid, smoothstep(11.0, 36.0, e));
  col = mix(col, uZenith, smoothstep(36.0, 90.0, e));
  col = mix(col, uBelow, smoothstep(0.0, -30.0, e));
  // 노을: 해 쪽 지평선 가까이가 붉게 번진다
  float s = max(dot(d, uSun), 0.0);
  float nearHorizon = 1.0 - smoothstep(0.0, 28.0, abs(e));
  col += uSunColor * uGlow * (0.55 * pow(s, 6.0) + 0.5 * pow(s, 40.0)) * nearHorizon;
  // 해
  col = mix(col, uSunColor * 1.4, uDisc * smoothstep(0.99985, 0.99996, s));
  col += uSunColor * uDisc * 0.25 * pow(s, 900.0);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`

/** 먼 도시의 밤 불빛: 꺼지는 순서(알파)가 "불 켜진 집 비율"보다 늦은 것만 켠다 */
const GLOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
const GLOW_FRAG = /* glsl */ `
uniform sampler2D map;
uniform float uNight;
uniform float uLit;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(map, vUv);
  float on = smoothstep(1.0 - uLit - 0.05, 1.0 - uLit + 0.02, t.a) * step(0.002, t.a);
  gl_FragColor = vec4(t.rgb * on * uNight * 1.6, 1.0);
  #include <colorspace_fragment>
}`

export function Backdrop({ mode, quality }: { mode: ViewMode; quality: Quality }) {
  const high = quality === 'high'
  const scene = useThree((s) => s.scene)
  const gl = useThree((s) => s.gl)

  const { hour, season } = useDaylight()
  const sky = useMemo(() => skyAt(hour, season), [hour, season])

  const pano = useMemo(() => {
    const common = { side: THREE.BackSide, toneMapped: false, fog: false, depthWrite: false } as const
    const tex = high ? panoramaTexture(2048, 448, 8) : panoramaTexture(1024, 224, 2)
    const color = () => ({ value: new THREE.Color() })
    return {
      sky: new THREE.ShaderMaterial({
        ...common,
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: {
          uZenith: color(),
          uMid: color(),
          uLow: color(),
          uHorizon: color(),
          uBelow: color(),
          uSunColor: color(),
          uSun: { value: new THREE.Vector3(0, 1, 0) },
          uGlow: { value: 0 },
          uDisc: { value: 0 },
        },
      }),
      pano: new THREE.MeshBasicMaterial({ ...common, transparent: true, map: tex.day }),
      glow: new THREE.ShaderMaterial({
        ...common,
        transparent: true,
        blending: THREE.AdditiveBlending,
        vertexShader: GLOW_VERT,
        fragmentShader: GLOW_FRAG,
        uniforms: { map: { value: tex.night }, uNight: NIGHT.uNight, uLit: NIGHT.uLit },
      }),
      tex,
    }
  }, [high])
  useEffect(
    () => () => {
      pano.sky.dispose()
      pano.pano.dispose()
      pano.glow.dispose()
      pano.tex.day.dispose()
      pano.tex.night.dispose()
    },
    [pano],
  )

  const near = useMemo(() => {
    const an = high ? 8 : 2
    const tex = apartmentTextures(an)
    const basic = (o: THREE.MeshBasicMaterialParameters, ground = false) => sunlit(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, ...o }), ground)
    // FACADE_GROUPS 순서: 아파트 남측 발코니면 / 북측 복도면 / 측벽 / 저층 / 지붕
    const mats = [
      sunlit(apartmentMaterial(tex.south, SOUTH_PIER, !high)),
      sunlit(apartmentMaterial(tex.north, NORTH_CORE, !high)),
      sunlit(apartmentMaterial(tex.end, [-1, -1], !high, 1, 3)),
      sunlit(lowMaterial(lowTexture(an))),
      basic({}),
    ]
    const digitMat = basic({ map: digitTexture(an), alphaTest: 0.5 })
    const ground = groundGeometry(high)
    const groundMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, map: groundTexture(an), side: THREE.DoubleSide })
    const forest = forestTexture(an)
    addForest(groundMat, forest)
    sunlit(groundMat, true)
    const treeMat = sunlit(canopyMaterial(forest, 0.25), true)
    const solidMat = sunlit(canopyMaterial(forest), true)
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
    // 지형·바깥 고리·정밀 지면이 거의 같은 높이로 겹쳐서, 깊이 정밀도가 낮은 기기(휴대폰)에서는 시점을 움직일 때 서로 번갈아 비쳤다.
    // 먼저 그리는 바깥 고리는 깊이를 쓰지 않아 정밀 지면과 겨루지 않고, 지형과는 polygonOffset 으로 띄운다.
    // 정밀 지면은 옹벽·길 단차가 있어 제 뒤쪽 땅을 가려야 하므로 깊이를 쓴다
    const layer = (k: number, depthWrite: boolean) => ({ transparent: true, depthWrite, polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k * 4 })
    const siteMat = basic({ map: siteTexture(an), ...layer(4, true) }, true)
    // 바깥 고리(이웃 동 둘레, 거친 텍스처) — 정밀 지면보다 먼저 그린다
    const ringMat = basic({ map: siteTexture(an, true), alphaTest: 0.02, ...layer(3, false) }, true)
    const wallRocks = plant(rockGeometry(), ground.wallRocks, WALL_ROCK_COLORS, solidMat)
    const branchMat = basic({ map: branchTexture(an), alphaTest: 0.45, side: THREE.DoubleSide }, true)
    const branchTrees = plant(branchTreeGeometry(), ground.branchTrees, ['#f2ece4', '#e6ded4', '#fbf6ee', '#ddd5cb'], branchMat)
    // 저층 주택(벽 + 지붕 두 인스턴스 메시, 같은 행렬)
    const hg = houseGeometries()
    const n = ground.houses.length / 8
    const houseWalls = new THREE.InstancedMesh(hg.wallGeo, sunlit(houseMaterial()), n)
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
    // 가로등: 기둥은 낮에도 보이고, 불빛 두 재질은 밤에만 더해 그린다(색 = 밝기)
    const lampTex = lampTexture()
    const lit = { map: lampTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false } as const
    return {
      lampTex,
      poleMat: basic({}, true),
      poolMat: new THREE.MeshBasicMaterial({ ...lit, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -24 }),
      headMat: new THREE.PointsMaterial({ ...lit, size: 4.2, sizeAttenuation: true }),
      mats,
      groundMat,
      roadMat: basic({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, true),
      treeMat,
      neighbours: neighbourGeometry(high),
      casters: shadowCasterGeometry(ground.houses),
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
      for (const mat of [...near.mats, near.groundMat, near.roadMat, near.treeMat, near.solidMat, near.siteMat, near.ringMat, near.branchMat, near.propsMat, near.digitMat, near.poleMat, near.poolMat, near.headMat]) {
        mat.map?.dispose()
        mat.dispose()
      }
      for (const g of [near.neighbours.buildings, near.neighbours.digits, near.own, near.ground.terrain, near.ground.roads, near.trees.geometry, near.pines.geometry, near.rocks.geometry, near.wallRocks.geometry, near.branchTrees.geometry, near.ground.site, near.ground.siteRing, near.casters]) g.dispose()
      near.ground.props?.dispose()
      if (near.ground.lamps) for (const g of Object.values(near.ground.lamps)) g.dispose()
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

  const shadow = useMemo(() => sunShadow(near.casters), [near])
  useEffect(() => () => shadow.dispose(), [shadow])

  // 먼 건물·지형만 아지랑이에 잠기게 — 집은 항상 150m 안이라 영향 없다
  const fog = useMemo(() => new THREE.Fog('#d3dde3', 240, 2300), [])
  useEffect(() => {
    scene.fog = fog
    return () => {
      scene.fog = null
    }
  }, [scene, fog])

  // 시간대: 하늘 색, 창밖 전체의 밝기와 색, 창 불빛
  useEffect(() => {
    const u = pano.sky.uniforms
    u.uZenith.value.copy(sky.zenith)
    u.uMid.value.copy(sky.mid)
    u.uLow.value.copy(sky.low)
    u.uHorizon.value.copy(sky.horizon)
    u.uBelow.value.copy(sky.below)
    u.uSunColor.value.copy(sky.sunColor)
    // 해는 실제 고도에 그린다(그림자용 방향은 지평선 위로 잘라 둔 값이라 따로 구한다)
    u.uSun.value.copy(sky.sunSky)
    u.uGlow.value = sky.glow
    u.uDisc.value = sky.elevation > -1.5 ? 1 : 0
    fog.color.copy(sky.horizon)
    NIGHT.uNight.value = sky.night
    NIGHT.uLit.value = sky.lit
    const tinted = [...near.mats, near.groundMat, near.roadMat, near.treeMat, near.solidMat, near.siteMat, near.ringMat, near.branchMat, near.propsMat, near.digitMat, near.poleMat, pano.pano]
    for (const h of [near.houseWalls, near.houseRoofs, near.cars]) tinted.push(h.material as THREE.MeshBasicMaterial)
    for (const mat of tinted) mat.color.copy(sky.grade)
    near.poolMat.color.setScalar(0.36 * sky.night)
    near.headMat.color.setScalar(1.5 * sky.night)
    shadow.update(gl, sky.sunDir, sky.sunShade)
  }, [sky, pano, near, fog, shadow, gl])
  // 그래픽 컨텍스트가 끊겼다 돌아오면(모바일) 깊이 그림이 비어 있으니 다시 그린다
  useEffect(() => {
    const canvas = gl.domElement
    const redraw = () => shadow.update(gl, sky.sunDir, sky.sunShade)
    canvas.addEventListener('webglcontextrestored', redraw)
    return () => canvas.removeEventListener('webglcontextrestored', redraw)
  }, [gl, shadow, sky])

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
        {/* 밤 불빛은 파노라마 바로 안쪽에 더해 그린다 */}
        <mesh material={pano.glow} position={[0, (Y_TOP + Y_BOTTOM) / 2, 0]} renderOrder={1} visible={sky.night > 0.001}>
          <cylinderGeometry args={[PANO_R - 2, PANO_R - 2, Y_TOP - Y_BOTTOM, 180, 1, true]} />
        </mesh>
      </group>
      <mesh geometry={near.ground.terrain} material={near.groundMat} />
      <mesh geometry={near.ground.roads} material={near.roadMat} />
      <mesh geometry={near.ground.siteRing} material={near.ringMat} renderOrder={1} />
      <mesh geometry={near.ground.site} material={near.siteMat} renderOrder={2} />
      {near.ground.props && <mesh geometry={near.ground.props} material={near.propsMat} />}
      {near.ground.lamps && (
        <>
          <mesh geometry={near.ground.lamps.poles} material={near.poleMat} />
          <mesh geometry={near.ground.lamps.pools} material={near.poolMat} renderOrder={3} visible={sky.night > 0.001} />
          <points geometry={near.ground.lamps.heads} material={near.headMat} renderOrder={4} visible={sky.night > 0.001} />
        </>
      )}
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
