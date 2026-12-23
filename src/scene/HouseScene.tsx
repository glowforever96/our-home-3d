'use client'

import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { HouseModel } from '../house/build'
import { makeMaterials, TRANSPARENT } from '../house/materials'
import { H, ceilingFan, roomLights } from '../house/plan'
import { Backdrop } from './Backdrop'
import { Fixtures } from './Fixtures'
import { FurnitureLayer } from './FurnitureLayer'
import { applyPlanAO, makePlanAO } from './planAO'
import { Player } from './Player'
import type { Quality } from './quality'
import type { ViewMode } from './store'
import { HOUSE_CENTER } from './sun'
import { skyAt, useDaylight, type Sky } from './daylight'

function HouseMesh({ model }: { model: HouseModel }) {
  const ao = useMemo(() => makePlanAO(model.blockers), [model])
  const materials = useMemo(() => {
    const mats = makeMaterials()
    for (const [key, m] of Object.entries(mats)) {
      if (TRANSPARENT.has(key) || !(m instanceof THREE.MeshStandardMaterial)) continue
      applyPlanAO(m, ao, H / 1000)
    }
    return mats
  }, [ao])
  useEffect(
    () => () => {
      for (const m of Object.values(materials)) {
        const map = (m as THREE.MeshStandardMaterial).map
        map?.dispose()
        m.dispose()
      }
      ao.tex.dispose()
    },
    [materials, ao],
  )
  return (
    <group>
      {Object.entries(model.geos).map(([key, geometry]) => {
        const clear = TRANSPARENT.has(key)
        // 유리는 그림자를 만들지 않는다(햇빛이 그대로 통과)
        return (
          <mesh
            key={key}
            geometry={geometry}
            material={materials[key] ?? materials.paper}
            renderOrder={clear ? 2 : 0}
            castShadow={!clear}
            receiveShadow={!clear}
          />
        )
      })}
    </group>
  )
}

/** 거실 실링팬 (지름 1260) */
function CeilingFan() {
  const blades = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    if (blades.current) blades.current.rotation.y += dt * 1.4
  })
  const [x, y] = ceilingFan
  return (
    <group position={[x / 1000, H / 1000, y / 1000]}>
      <mesh position={[0, -0.09, 0]}>
        <cylinderGeometry args={[0.015, 0.015, 0.18, 12]} />
        <meshStandardMaterial color="#e9e6df" />
      </mesh>
      <group ref={blades} position={[0, -0.2, 0]}>
        <mesh>
          <cylinderGeometry args={[0.1, 0.085, 0.07, 24]} />
          <meshStandardMaterial color="#f1efea" roughness={0.5} />
        </mesh>
        {[0, 1, 2].map((i) => (
          // 날개는 중심에서 한쪽으로만 뻗도록 절반 길이만큼 밀어준다
          <group key={i} rotation={[0, (i * Math.PI * 2) / 3, 0]}>
            {/* 그림자 맵을 매 프레임 갱신하지 않으므로 도는 날개는 그림자를 만들지 않는다 */}
            <mesh position={[0.34, 0, 0]}>
              <boxGeometry args={[0.56, 0.012, 0.13]} />
              <meshStandardMaterial color="#d9c6a6" roughness={0.6} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  )
}

/** 실내 반사광 느낌: RoomEnvironment 를 PMREM 으로 구워 은은한 IBL 로 쓴다 */
function Environment({ sky }: { sky: Sky }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  // 밤에는 주변 반사광과 노출도 따라 바뀐다
  useEffect(() => {
    scene.environmentIntensity = sky.envIntensity
    gl.toneMappingExposure = sky.exposure
  }, [gl, scene, sky])
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const env = pmrem.fromScene(room, 0.04).texture
    scene.environment = env
    room.dispose()
    pmrem.dispose()
    return () => {
      scene.environment = null
      env.dispose()
    }
  }, [gl, scene])
  return null
}

function Sun({ quality, sky }: { quality: Quality; sky: Sky }) {
  const light = useRef<THREE.DirectionalLight>(null)
  const gl = useThree((s) => s.gl)
  const high = quality === 'high'
  // 해와 집은 움직이지 않으니 그림자 맵을 매 프레임 다시 그릴 필요가 없다(현관처럼 집 전체가 보이는 시점에서 fps 가 떨어짐).
  // 뒤늦게 붙는 메시(주변 풍경 등)를 놓치지 않도록 1초마다 한 번만 갱신한다.
  useEffect(() => {
    gl.shadowMap.autoUpdate = false
    gl.shadowMap.needsUpdate = true
    const t = setInterval(() => {
      gl.shadowMap.needsUpdate = true
    }, 1000)
    return () => {
      clearInterval(t)
      gl.shadowMap.autoUpdate = true
    }
  }, [gl])
  useEffect(() => {
    const l = light.current
    if (!l) return
    l.target.position.copy(HOUSE_CENTER)
    l.target.updateMatrixWorld()
    const cam = l.shadow.camera
    // 집 전체(약 12.6 x 9.5m)를 덮는 정사영 그림자 범위
    cam.left = -8.6
    cam.right = 8.6
    cam.top = 8.6
    cam.bottom = -8.6
    cam.near = 1
    cam.far = 60
    cam.updateProjectionMatrix()
  }, [])
  const pos = HOUSE_CENTER.clone().addScaledVector(sky.sunDir, 30)
  // 해가 움직이면 그림자를 바로 다시 그린다(평소에는 1초에 한 번)
  useEffect(() => {
    gl.shadowMap.needsUpdate = true
  }, [gl, sky])
  return (
    <directionalLight
      ref={light}
      position={pos}
      intensity={sky.sunIntensity}
      color={sky.sunColor}
      castShadow
      shadow-mapSize={high ? [2048, 2048] : [1024, 1024]}
      shadow-radius={high ? 4 : 2}
      shadow-bias={-0.0004}
      shadow-normalBias={0.025}
    />
  )
}

function Lights({ quality, sky }: { quality: Quality; sky: Sky }) {
  return (
    <>
      <hemisphereLight color={sky.hemiSky} groundColor={sky.hemiGround} intensity={sky.hemiIntensity} />
      <ambientLight intensity={sky.ambient} />
      {/* 화질이 바뀌면 그림자 맵 크기를 새로 잡도록 다시 만든다 */}
      <Sun key={quality} quality={quality} sky={sky} />
      {/* 방마다 따뜻한 보조등(그림자 없음) */}
      {roomLights.map(([x, y, k], i) => (
        <pointLight key={i} position={[x / 1000, (H - 700) / 1000, y / 1000]} intensity={1.15 * k * sky.lamps} distance={7} decay={1.6} color="#fff3e2" />
      ))}
    </>
  )
}

/** 시간대에 따라 바뀌는 빛 */
function Daylit({ quality }: { quality: Quality }) {
  const { hour, season } = useDaylight()
  const sky = useMemo(() => skyAt(hour, season), [hour, season])
  return (
    <>
      <Environment sky={sky} />
      <Lights quality={quality} sky={sky} />
    </>
  )
}

/** 첫 화면이 실제로 그려진 뒤(셰이더 컴파일까지 끝난 다음 프레임) 한 번 알린다 */
function Ready({ onReady }: { onReady: () => void }) {
  const frames = useRef(0)
  useFrame(() => {
    if (++frames.current === 2) onReady()
  })
  return null
}

export function HouseScene({
  model,
  mode,
  quality,
  onReady,
}: {
  model: HouseModel
  mode: ViewMode
  quality: Quality
  onReady?: () => void
}) {
  return (
    <Canvas
      camera={{ fov: 72, near: 0.05, far: 2000, position: [6.05, 1.55, 8.45] }}
      // 픽셀 셰이딩(점광원 8개 + 그림자)이 병목이라 레티나 2배 해상도는 60fps 를 못 지킨다 → 1.5배로 제한
      dpr={quality === 'high' ? [1, 1.5] : [1, 1.25]}
      shadows={{ enabled: true, type: THREE.PCFShadowMap }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping
        gl.toneMappingExposure = 0.92
      }}
      style={{ touchAction: 'none' }}
    >
      <Backdrop mode={mode} quality={quality} />
      <Daylit quality={quality} />
      <HouseMesh model={model} />
      <Fixtures />
      <CeilingFan />
      <FurnitureLayer mode={mode} wallRects={model.wallRects} />
      <Player mode={mode} blockers={model.blockers} />
      {onReady && <Ready onReady={onReady} />}
    </Canvas>
  )
}
