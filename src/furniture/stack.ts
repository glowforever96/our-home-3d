import * as THREE from 'three'
import type { FurnitureKind } from './catalog'
import { buildFurniture } from './model'

/**
 * 가구 모델에 광선을 쏘아 "물건을 올려놓을 면"을 찾는다.
 * 화면에 그리는 메시와 따로, 종류마다 판정용 모델을 하나 만들어 둔다(그리지 않으니 GPU 는 쓰지 않는다).
 * 좌표는 모두 가구의 로컬 좌표(m): 바닥 중심이 원점, y 가 위.
 */

const probes = new WeakMap<FurnitureKind, THREE.Group>()

function probe(kind: FurnitureKind): THREE.Group {
  let g = probes.get(kind)
  if (!g) {
    g = buildFurniture(kind)
    g.updateMatrixWorld(true)
    probes.set(kind, g)
  }
  return g
}

const caster = new THREE.Raycaster()
const origin = new THREE.Vector3()
const dir = new THREE.Vector3()
const normal = new THREE.Vector3()
const nmat = new THREE.Matrix3()
const hits: THREE.Intersection[] = []

/** 이만큼 기울어진 면까지는 평평한 면으로 본다 */
const FLAT = 0.9
/** 받침 면을 찾을 때 위아래로 보는 범위 (m) */
const REACH = 0.004

function cast(kind: FurnitureKind, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far: number) {
  origin.set(ox, oy, oz)
  dir.set(dx, dy, dz).normalize()
  caster.set(origin, dir)
  caster.near = 0
  caster.far = far
  hits.length = 0
  caster.intersectObject(probe(kind), true, hits)
  return hits
}

/** 닿은 면이 위를 보는지. 양면 재질의 뒷면은 광선을 마주 보는 쪽으로 뒤집어 본다 */
function facesUp(hit: THREE.Intersection): boolean {
  if (!hit.face) return false
  normal.copy(hit.face.normal).applyMatrix3(nmat.getNormalMatrix(hit.object.matrixWorld)).normalize()
  if (normal.dot(dir) > 0) normal.negate()
  return normal.y > FLAT
}

export interface ModelHit {
  /** 광선 시작점에서의 거리 */
  dist: number
  /** 닿은 곳의 높이(가구 바닥 기준) */
  y: number
  /** 위를 보는 평평한 면인지 */
  up: boolean
}

/** 광선이 가구 모델에 처음 닿는 곳 */
export function rayModel(
  kind: FurnitureKind,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  far: number,
): ModelHit | null {
  const first = cast(kind, ox, oy, oz, dx, dy, dz, far)[0]
  return first ? { dist: first.distance, y: first.point.y, up: facesUp(first) } : null
}

/** 점들(x, z 를 번갈아 담은 목록)이 모두 높이 y 의 평평한 면 위에 있는지 */
export function restsOn(kind: FurnitureKind, pts: number[], y: number): boolean {
  for (let i = 0; i < pts.length; i += 2) {
    if (!cast(kind, pts[i], y + REACH, pts[i + 1], 0, -1, 0, REACH * 2).some(facesUp)) return false
  }
  return true
}

/** 높이 y 에 놓은 키 h 짜리 물건이 위쪽(선반·상판 밑)에 걸리지 않는지 */
export function clearAbove(kind: FurnitureKind, pts: number[], y: number, h: number): boolean {
  if (h <= REACH * 2) return true
  for (let i = 0; i < pts.length; i += 2) {
    if (cast(kind, pts[i], y + REACH, pts[i + 1], 0, 1, 0, h - REACH * 2).length) return false
  }
  return true
}

/**
 * 높이 y 에 놓은 키 h 짜리 물건이 옆(칸막이·옆판·등받이)에 걸리지 않는지.
 * pts 는 물건의 네 모서리(x, z 번갈아). 둘레와 대각선을 따라 두 높이에서 양쪽으로 훑는다.
 */
export function clearAround(kind: FurnitureKind, pts: number[], y: number, h: number): boolean {
  const n = pts.length / 2
  const levels = h > 0.08 ? [y + 0.02, y + h / 2] : [y + Math.max(h / 2, REACH)]
  for (const ly of levels) {
    for (let i = 0; i < n; i++) {
      // 양옆 모서리(둘레)와 맞은편 모서리(대각선)
      for (const j of [(i + 1) % n, (i + 2) % n, (i + n - 1) % n]) {
        const dx = pts[j * 2] - pts[i * 2]
        const dz = pts[j * 2 + 1] - pts[i * 2 + 1]
        const len = Math.hypot(dx, dz)
        if (len > 1e-6 && cast(kind, pts[i * 2], ly, pts[i * 2 + 1], dx, 0, dz, len).length) return false
      }
    }
  }
  return true
}
