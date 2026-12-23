import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { FurnitureKind, ModelPart } from './catalog'

const MM = 0.001
const RAD = Math.PI / 180

const curve = (pts: THREE.Vector3[], closed: boolean, smooth: boolean) =>
  // tension 0 이면 점 사이가 직선이 된다
  new THREE.CatmullRomCurve3(pts, closed, 'catmullrom', smooth ? 0.5 : 0)

function geometry(p: ModelPart): THREE.BufferGeometry {
  const [sx, sy, sz] = p.size.map((v) => Math.max(v, 1) * MM)
  const pts = (p.points ?? []).map(([x, y, z]) => new THREE.Vector3(x * MM, y * MM, z * MM))
  const smooth = p.smooth ?? false

  if (p.shape === 'lathe' && pts.length >= 2) {
    const flat = pts.map((v) => new THREE.Vector3(Math.max(0, v.x), v.y, 0))
    const line = smooth && flat.length > 2 ? curve(flat, false, true).getPoints(flat.length * 8) : flat
    return new THREE.LatheGeometry(
      line.map((v) => new THREE.Vector2(Math.max(0, v.x), v.y)),
      40,
    )
  }
  if (p.shape === 'extrude' && pts.length >= 3) {
    const flat = pts.map((v) => new THREE.Vector3(v.x, v.y, 0))
    const outline = smooth ? curve(flat, true, true).getPoints(flat.length * 8) : flat
    const shape = new THREE.Shape(outline.map((v) => new THREE.Vector2(v.x, v.y)))
    const r = Math.max(0, Math.min(p.radius * MM, sz / 2 - 0.0005))
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: sz - 2 * r,
      curveSegments: 8,
      bevelEnabled: r > 0.001,
      bevelSize: r,
      bevelThickness: r,
      bevelOffset: -r,
      bevelSegments: 3,
    })
    return g.translate(0, 0, -(sz - 2 * r) / 2)
  }
  if (p.shape === 'tube' && pts.length >= 2) {
    return new THREE.TubeGeometry(curve(pts, false, smooth), Math.min(240, pts.length * 12), Math.max(sx, 0.002) / 2, 12, false)
  }
  if (p.shape === 'capsule') {
    const r = Math.min(sx, sz) / 2
    const g = new THREE.CapsuleGeometry(r, Math.max(sy - 2 * r, 0.0001), 8, 20)
    return g.scale(sx / (2 * r), 1, sz / (2 * r))
  }
  if (p.shape === 'torus') {
    const tube = Math.min(sy, Math.min(sx, sz) / 2) / 2
    const ring = Math.max((Math.min(sx, sz) - 2 * tube) / 2, 0.0005)
    const g = new THREE.TorusGeometry(ring, tube, 14, 48).rotateX(Math.PI / 2)
    const outer = 2 * (ring + tube)
    return g.scale(sx / outer, 1, sz / outer)
  }
  if (p.shape === 'cylinder') return new THREE.CylinderGeometry(0.5 * Math.max(0, p.taper ?? 1), 0.5, 1, 32).scale(sx, sy, sz)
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
    // 회전체와 관은 속이 비어 안쪽 면이 보일 수 있다 (갓, 그릇, 화병)
    const open = p.shape === 'lathe' || p.shape === 'tube'
    const opacity = Math.min(Math.max(p.opacity ?? 1, 0.05), 1)
    const clear = opacity < 1
    const key = `${p.color}/${p.roughness}/${p.metalness}/${open}/${opacity}`
    let mat = mats.get(key)
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color: p.color,
        roughness: p.roughness,
        metalness: p.metalness,
        // 비치는 부품은 안쪽 면도 그려야 뚜껑·병의 뒷벽이 보인다
        side: open || clear ? THREE.DoubleSide : THREE.FrontSide,
        transparent: clear,
        opacity,
        // 뒤에 있는 것(속에 든 물건, 다른 유리)을 가리지 않게
        depthWrite: !clear,
        // 양면 재질은 그림자를 뒷면으로만 그려야 곡면에 줄무늬가 생기지 않는다
        shadowSide: open ? THREE.BackSide : null,
      })
      mats.set(key, mat)
    }
    const mesh = new THREE.Mesh(geometry(p), mat)
    mesh.position.set(p.pos[0] * MM, p.pos[1] * MM, p.pos[2] * MM)
    mesh.rotation.set(p.rot[0] * RAD, p.rot[1] * RAD, p.rot[2] * RAD)
    // 유리는 그림자를 드리우지 않는다(속이 깜깜해지지 않게)
    mesh.castShadow = !clear
    if (clear) mesh.renderOrder = 1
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
