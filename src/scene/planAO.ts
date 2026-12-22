import * as THREE from 'three'
import type { Rect } from '../house/build'

/**
 * 평면도 기반 가짜 AO(구석·바닥 접합부 어둡게).
 * 벽·붙박이장 평면 사각형을 위에서 본 흑백 지도로 그리고 흐리게 만든 뒤,
 * 셰이더에서 월드 xz 로 읽어 바닥·천장 가장자리와 안쪽 모서리의 간접광을 줄인다.
 * 화면 공간 후처리가 아니라서 저사양에서도 비용이 거의 없다.
 */

const PX = 20 // mm / 텍셀
const PAD = 600 // 지도 바깥 여유(mm)

/** 분리형 박스 블러 3회 ≈ 가우시안 */
function blur(src: Float32Array, w: number, h: number, r: number) {
  let a: Float32Array = src
  let b: Float32Array = new Float32Array(a.length)
  const n = 2 * r + 1
  for (let pass = 0; pass < 3; pass++) {
    for (const horizontal of [true, false]) {
      const len = horizontal ? w : h
      const lines = horizontal ? h : w
      for (let l = 0; l < lines; l++) {
        const idx = (i: number) => (horizontal ? l * w + i : i * w + l)
        let sum = 0
        for (let i = -r; i <= r; i++) sum += a[idx(Math.min(len - 1, Math.max(0, i)))]
        for (let i = 0; i < len; i++) {
          b[idx(i)] = sum / n
          sum += a[idx(Math.min(len - 1, i + r + 1))] - a[idx(Math.max(0, i - r))]
        }
      }
      ;[a, b] = [b, a]
    }
  }
  return a
}

export function makePlanAO(rects: Rect[]) {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const r of rects) {
    x0 = Math.min(x0, r[0])
    y0 = Math.min(y0, r[1])
    x1 = Math.max(x1, r[2])
    y1 = Math.max(y1, r[3])
  }
  x0 -= PAD
  y0 -= PAD
  x1 += PAD
  y1 += PAD
  const w = Math.ceil((x1 - x0) / PX)
  const h = Math.ceil((y1 - y0) / PX)
  const solid = new Float32Array(w * h)
  for (const r of rects) {
    const i0 = Math.round((r[0] - x0) / PX)
    const i1 = Math.round((r[2] - x0) / PX)
    const j0 = Math.round((r[1] - y0) / PX)
    const j1 = Math.round((r[3] - y0) / PX)
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) solid[j * w + i] = 1
  }
  // R: 넓게 번진 지도(바닥·천장 접합부), G: 좁게 번진 지도(벽-벽 안쪽 모서리)
  const wide = blur(solid, w, h, 5)
  const narrow = blur(solid, w, h, 1)
  const data = new Uint8Array(w * h * 4)
  for (let k = 0; k < w * h; k++) {
    data[k * 4] = Math.round(wide[k] * 255)
    data[k * 4 + 1] = Math.round(narrow[k] * 255)
    data[k * 4 + 3] = 255
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat)
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  // 텍스처 좌표 = (월드x - 원점) * 배율
  const rect = new THREE.Vector4(x0 / 1000, y0 / 1000, 1000 / (w * PX), 1000 / (h * PX))
  return { tex, rect }
}

/** MeshStandardMaterial(및 Physical)에 평면 AO 를 끼워 넣는다 */
export function applyPlanAO(
  m: THREE.MeshStandardMaterial,
  ao: { tex: THREE.Texture; rect: THREE.Vector4 },
  ceilingM: number,
  strength = 0.55,
) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.planAO = { value: ao.tex }
    shader.uniforms.planAORect = { value: ao.rect }
    shader.uniforms.planAOCeil = { value: ceilingM }
    shader.uniforms.planAOStrength = { value: strength }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlanPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPlanPos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vPlanPos;
uniform sampler2D planAO;
uniform vec4 planAORect;
uniform float planAOCeil;
uniform float planAOStrength;`,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
{
  vec2 puv = (vPlanPos.xz - planAORect.xy) * planAORect.zw;
  vec2 s = texture2D(planAO, puv).rg;
  float y = vPlanPos.y;
  // 바닥에서 35cm, 천장에서 30cm 안쪽만 접합부 그늘
  float edge = max(1.0 - smoothstep(0.0, 0.35, y), 0.7 * smoothstep(planAOCeil - 0.3, planAOCeil, y));
  // 넓은 지도는 벽면에서 ~0.5 → 2배 해서 0~1
  float contact = clamp(s.r * 2.0, 0.0, 1.0) * edge;
  // 좁은 지도는 곧은 벽면 0.5, 안쪽 모서리 0.75
  // 수평면(가구 윗면·벽 윗면)은 지도 안쪽이라도 모서리로 보지 않는다
  float vertical = 1.0 - abs(inverseTransformDirection(normal, viewMatrix).y);
  float corner = clamp((s.g - 0.52) * 3.0, 0.0, 1.0) * vertical;
  float occ = 1.0 - planAOStrength * clamp(max(contact, corner * 0.8), 0.0, 1.0);
  reflectedLight.indirectDiffuse *= occ;
  reflectedLight.indirectSpecular *= occ;
  reflectedLight.directDiffuse *= mix(1.0, occ, 0.6);
}`,
      )
  }
  m.customProgramCacheKey = () => 'planAO'
}
