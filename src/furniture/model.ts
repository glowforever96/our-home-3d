import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { FurnitureKind, ModelPart } from './catalog'

const MM = 0.001
const RAD = Math.PI / 180

function geometry(p: ModelPart): THREE.BufferGeometry {
  const [sx, sy, sz] = p.size.map((v) => v * MM)
  if (p.shape === 'cylinder') return new THREE.CylinderGeometry(0.5, 0.5, 1, 28).scale(sx, sy, sz)
  if (p.shape === 'sphere') return new THREE.SphereGeometry(0.5, 24, 16).scale(sx, sy, sz)
  const r = Math.min(p.radius * MM, Math.min(sx, sy, sz) / 2 - 0.0005)
  return r > 0.001 ? new RoundedBoxGeometry(sx, sy, sz, 3, r) : new THREE.BoxGeometry(sx, sy, sz)
}

/**
 * 부품 목록 → three.js 객체. 원점은 바닥 중심.
 * 부품을 다 놓은 뒤 전체를 상품 치수(w·h·d)에 정확히 맞춰 늘리거나 줄인다.
 */
export function buildFurniture(kind: FurnitureKind): THREE.Group {
  const [w, d, h] = kind.size
  const inner = new THREE.Group()
  const mats = new Map<string, THREE.MeshStandardMaterial>()
  for (const p of kind.model ?? []) {
    const key = `${p.color}/${p.roughness}/${p.metalness}`
    let mat = mats.get(key)
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color: p.color, roughness: p.roughness, metalness: p.metalness })
      mats.set(key, mat)
    }
    const mesh = new THREE.Mesh(geometry(p), mat)
    mesh.position.set(p.pos[0] * MM, p.pos[1] * MM, p.pos[2] * MM)
    mesh.rotation.set(p.rot[0] * RAD, p.rot[1] * RAD, p.rot[2] * RAD)
    mesh.castShadow = true
    mesh.receiveShadow = true
    inner.add(mesh)
  }

  inner.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(inner, true)
  if (!box.isEmpty()) {
    const size = box.getSize(new THREE.Vector3())
    const c = box.getCenter(new THREE.Vector3())
    const sx = size.x > 1e-6 ? (w * MM) / size.x : 1
    const sy = size.y > 1e-6 ? (h * MM) / size.y : 1
    const sz = size.z > 1e-6 ? (d * MM) / size.z : 1
    inner.scale.set(sx, sy, sz)
    inner.position.set(-c.x * sx, -box.min.y * sy, -c.z * sz)
  }

  const root = new THREE.Group()
  root.add(inner)
  return root
}

export function disposeFurniture(root: THREE.Object3D) {
  const mats = new Set<THREE.Material>()
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose()
      mats.add(o.material as THREE.Material)
    }
  })
  mats.forEach((m) => m.dispose())
}
