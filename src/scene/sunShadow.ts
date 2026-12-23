import * as THREE from 'three'
import { GROUND_Y } from '../site/orientation'
import { HOUSE_CENTER, SUN_DIR } from './sun'

/**
 * 창밖 해 그림자 — 건물이 땅과 이웃 동에 드리우는 그림자, 그리고 해 방향에 따라 바뀌는 벽면 밝기.
 *
 * 창밖 풍경은 조명 없이 정점 색에 구운 음영(오후 1시 반 해)으로 그린다. 여기서는 그 위에 두 가지만 얹는다.
 * - 해 쪽에서 본 깊이 그림 한 장(건물 덩어리만)으로 그늘진 곳을 어둡게.
 * - 지금 해 방향과 구울 때 해 방향의 밝기 비율을 곱해, 아침에는 동쪽 면이, 저녁에는 서쪽 면이 밝게.
 *
 * 깊이 그림은 시각이 바뀔 때만 다시 그린다(매 프레임 작업 없음). 화면을 그릴 때 드는 값은 조각마다 깊이 읽기 4번이다.
 * 밤에는 세기(uSunK)가 0 이라 구운 그대로 보인다 — 야경 색은 건드리지 않는다.
 */

const SIZE = 2048
/** 그림자가 닿는 반경(m, 집 중심에서). 그 밖은 그늘 없이 밝기 비율만 받는다 */
const RADIUS = 440
const DIST = 1400

/** 재질들이 함께 보는 값(같은 객체를 uniform 으로 넘긴다) */
const UNIFORMS = {
  uSunMap: { value: null as THREE.Texture | null },
  /** 세계 좌표 → 깊이 그림 좌표(0~1) */
  uSunMat: { value: new THREE.Matrix4() },
  /** 지금 해 방향(집 → 해) */
  uSunNow: { value: SUN_DIR.clone() },
  /** 햇빛 세기(낮 1, 밤 0) */
  uSunK: { value: 0 },
}

const FRAG = /* glsl */ `
uniform sampler2D uSunMap;
uniform mat4 uSunMat;
uniform vec3 uSunNow;
uniform float uSunK;
varying vec3 vSunW;
// 구울 때 쓴 해 방향과 밝기 식(surroundings.ts shadeInto): 하늘빛 + 햇빛 × 해를 보는 정도
const vec3 SUN_BAKED = vec3(${SUN_DIR.x.toFixed(5)}, ${SUN_DIR.y.toFixed(5)}, ${SUN_DIR.z.toFixed(5)});
const vec3 SUN_AMB = vec3(0.6, 0.63, 0.71);
const vec3 SUN_LIT = vec3(0.44, 0.38, 0.29);
vec3 sunRelight() {
  if (uSunK < 0.001) return vec3(1.0);
  #ifdef SUN_GROUND
  vec3 n = vec3(0.0, 1.0, 0.0);
  #else
  vec3 n = normalize(cross(dFdx(vSunW), dFdy(vSunW)));
  if (dot(n, cameraPosition - vSunW) < 0.0) n = -n;
  #endif
  float was = max(dot(n, SUN_BAKED), 0.0);
  float now = max(dot(n, uSunNow), 0.0);
  float vis = 1.0;
  // 표면에서 조금 띄운 자리로 견준다(자기 그림자 얼룩 방지)
  vec4 sc = uSunMat * vec4(vSunW + n * 0.6, 1.0);
  vec2 edge = min(sc.xy, 1.0 - sc.xy);
  if (now > 0.0 && min(edge.x, edge.y) > 0.0 && sc.z < 1.0) {
    float z = sc.z - 0.0003;
    const float px = ${(0.7 / SIZE).toFixed(7)};
    vis = 0.25 * (
      step(z, texture2D(uSunMap, sc.xy + vec2(-px, -px)).r) +
      step(z, texture2D(uSunMap, sc.xy + vec2(px, -px)).r) +
      step(z, texture2D(uSunMap, sc.xy + vec2(-px, px)).r) +
      step(z, texture2D(uSunMap, sc.xy + vec2(px, px)).r));
    // 깊이 그림 가장자리에서는 그늘이 스러진다
    vis = mix(1.0, vis, smoothstep(0.0, 0.05, min(edge.x, edge.y)));
  }
  vec3 r = (SUN_AMB + SUN_LIT * now * vis) / (SUN_AMB + SUN_LIT * was);
  // 그늘은 하늘빛만 받아 푸르스름하게 한 단 더 어둡다
  r *= mix(vec3(1.0), vec3(0.72, 0.76, 0.86), (1.0 - vis) * smoothstep(0.0, 0.2, now));
  return mix(vec3(1.0), min(r, vec3(1.3)), uSunK);
}
`

/**
 * 창밖 재질(MeshBasicMaterial)에 해 그림자를 얹는다. 이미 있는 셰이더 조각 뒤에 덧붙인다.
 * ground = 땅·나무처럼 위를 보는 면으로 다룬다(면 방향을 따지지 않고 그늘과 해 높이만 받는다).
 */
export function sunlit<T extends THREE.Material>(mat: T, ground = false): T {
  const prev = mat.onBeforeCompile
  // 기본 캐시 키는 onBeforeCompile 의 글자 그대로라, 감싸기 전에 받아 둬야 재질끼리 셰이더가 섞이지 않는다
  const key = mat.customProgramCacheKey()
  mat.onBeforeCompile = (sh, renderer) => {
    prev.call(mat, sh, renderer)
    Object.assign(sh.uniforms, UNIFORMS)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSunW;')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
        vec4 sunW = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        sunW = instanceMatrix * sunW;
        #endif
        vSunW = (modelMatrix * sunW).xyz;`,
      )
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + (ground ? '#define SUN_GROUND\n' : '') + FRAG)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= sunRelight();')
  }
  mat.customProgramCacheKey = () => key + (ground ? '|sunGround' : '|sunWall')
  return mat
}

/** 깊이 그림과 그것을 다시 그리는 함수. casters = 그림자를 드리우는 덩어리(surroundings.ts shadowCasterGeometry) */
export function sunShadow(casters: THREE.BufferGeometry) {
  const depth = new THREE.DepthTexture(SIZE, SIZE)
  depth.minFilter = depth.magFilter = THREE.NearestFilter
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthTexture: depth })
  const mat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })
  const scene = new THREE.Scene()
  const mesh = new THREE.Mesh(casters, mat)
  mesh.frustumCulled = false
  scene.add(mesh)
  const cam = new THREE.OrthographicCamera(-RADIUS, RADIUS, RADIUS, -RADIUS, 1, DIST * 2)
  const centre = new THREE.Vector3(HOUSE_CENTER.x, GROUND_Y + 30, HOUSE_CENTER.z)
  const toUv = new THREE.Matrix4().makeTranslation(0.5, 0.5, 0.5).scale(new THREE.Vector3(0.5, 0.5, 0.5))
  return {
    /** dir = 집 → 해, k = 햇빛 세기(0~1). 해가 떠 있을 때만 깊이 그림을 다시 그린다 */
    update(gl: THREE.WebGLRenderer, dir: THREE.Vector3, k: number) {
      // 깊이 그림은 여기서 건다: 개발 모드에서 만드는 함수가 두 번 돌아도 실제로 그리는 쪽이 걸리게
      UNIFORMS.uSunMap.value = depth
      UNIFORMS.uSunK.value = k
      if (k < 0.001) return
      UNIFORMS.uSunNow.value.copy(dir)
      cam.position.copy(centre).addScaledVector(dir, DIST)
      cam.lookAt(centre)
      cam.updateMatrixWorld()
      UNIFORMS.uSunMat.value.copy(toUv).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse)
      const before = gl.getRenderTarget()
      gl.setRenderTarget(target)
      gl.clear()
      gl.render(scene, cam)
      gl.setRenderTarget(before)
    },
    /** GPU 자원만 놓는다. 다시 update 하면 three 가 새로 만든다(개발 모드에서 효과가 두 번 도는 경우) */
    dispose() {
      UNIFORMS.uSunK.value = 0
      target.dispose()
      depth.dispose()
      mat.dispose()
    },
  }
}
