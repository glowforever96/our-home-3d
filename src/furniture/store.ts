import { useSyncExternalStore } from 'react'
import type { Rect } from '../house/build'
import { roomAt } from '../house/plan'
import { live, type ViewMode } from '../scene/store'
import { KIND } from './catalog'
import { nearestFree, overlap, rectToBox, sightClip, slide, type Box2 } from './collide'

/** 놓인 가구 하나. 위치는 m, rot 은 rad(three.js rotation.y) */
export interface Placed {
  id: string
  kind: string
  x: number
  z: number
  rot: number
}

interface State {
  items: Placed[]
  selected: string | null
}

const KEY = 'our-home-3d:furniture'

function load(): Placed[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw.filter(
      (p): p is Placed => !!p && typeof p.id === 'string' && !!KIND[p.kind] && [p.x, p.z, p.rot].every((n) => Number.isFinite(n)),
    )
  } catch {
    return []
  }
}

let state: State = { items: typeof window === 'undefined' ? [] : load(), selected: null }
const subs = new Set<() => void>()
let saveTimer: ReturnType<typeof setTimeout> | undefined

function set(next: State) {
  const moved = next.items !== state.items
  state = next
  for (const f of subs) f()
  if (!moved) return
  // 끄는 동안 매번 쓰지 않도록 잠깐 모았다가 저장
  clearTimeout(saveTimer)
  saveTimer = setTimeout(save, 300)
}

function save() {
  if (saveTimer === undefined) return
  clearTimeout(saveTimer)
  saveTimer = undefined
  localStorage.setItem(KEY, JSON.stringify(state.items))
}

// 저장을 기다리는 사이에 창을 닫거나 새로 고쳐도 잃지 않게
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', save)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save()
  })
}

const subscribe = (f: () => void) => {
  subs.add(f)
  return () => subs.delete(f)
}
const get = () => state

export function useFurniture() {
  return useSyncExternalStore(subscribe, get, get)
}

// ── 충돌

let walls: Box2[] = []
let wallRects: Rect[] = []

/** 집의 벽·붙박이 영역(충돌)과 벽만(시야). 앱이 뜰 때 한 번 넘겨받는다 */
export function setBlockers(blockers: Rect[], wallsOnly: Rect[]) {
  walls = blockers.map(rectToBox)
  wallRects = wallsOnly
}

export function footprint(p: Placed): Box2 {
  const [w, d] = KIND[p.kind].size
  return { x: p.x, z: p.z, hx: w / 2000, hz: d / 2000, rot: p.rot }
}

/** id 를 뺀 나머지 가구와 벽을 피해 놓을 수 있는지 판정하는 함수 */
function okFor(id: string | null) {
  const others = state.items.filter((p) => p.id !== id).map(footprint)
  return (b: Box2) => !!roomAt(b.x * 1000, b.z * 1000) && !walls.some((w) => overlap(b, w)) && !others.some((o) => overlap(b, o))
}

const find = (id: string | null) => state.items.find((p) => p.id === id)
const patch = (id: string, v: Partial<Placed>) => set({ ...state, items: state.items.map((p) => (p.id === id ? { ...p, ...v } : p)) })
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

let seq = 0
const newId = () => `f${Date.now().toString(36)}${seq++}`

/** 가까운 빈 자리에 놓는다. seen 을 주면 그 지점에서 벽에 가리지 않는 자리만. 자리가 없으면 false */
function place(kind: string, x: number, z: number, rot: number, seen?: [number, number]): boolean {
  const p: Placed = { id: newId(), kind, x, z, rot }
  const free = okFor(null)
  const ok = seen ? (b: Box2) => free(b) && sightClip(seen[0], seen[1], b.x, b.z, wallRects) === 1 : free
  const spot = nearestFree(footprint(p), ok, seen ? 3 : 5)
  if (!spot) return false
  ;[p.x, p.z] = spot
  set({ items: [...state.items, p], selected: p.id })
  return true
}

export const furniture = {
  get,
  boxes: () => state.items.map(footprint),

  select(id: string | null) {
    if (id !== state.selected) set({ ...state, selected: id })
  },

  /** 걷는 중이면 눈앞에(앞면이 나를 보게), 조감도면 화면 가운데에 놓는다 */
  add(kind: string, mode: ViewMode): boolean {
    if (mode !== 'walk') return place(kind, live.tx, live.tz, 0)
    // 벽 너머에 놓이지 않도록 벽 앞까지만 내밀고, 내가 볼 수 있는 자리에서만 찾는다
    const fx = -Math.sin(live.yaw)
    const fz = -Math.cos(live.yaw)
    const d = 1.6 * sightClip(live.x, live.z, live.x + fx * 1.6, live.z + fz * 1.6, wallRects)
    return place(kind, live.x + fx * d, live.z + fz * d, wrap(live.yaw), [live.x, live.z])
  },

  /** 끌어서 옮기기: 막히면 벽·가구에 붙어 미끄러진다 */
  moveTo(id: string, tx: number, tz: number) {
    const p = find(id)
    if (!p) return
    const [x, z] = slide(footprint(p), tx, tz, okFor(id))
    if (x !== p.x || z !== p.z) patch(id, { x, z })
  },

  /** 돌리기: 그 자리에서 안 되면 살짝 비켜서라도 돌린다. 그래도 안 되면 그대로 둔다 */
  rotateTo(id: string, rot: number) {
    const p = find(id)
    if (!p) return
    rot = wrap(rot)
    if (rot === p.rot) return
    const spot = nearestFree(footprint({ ...p, rot }), okFor(id), 0.6)
    if (spot) patch(id, { rot, x: spot[0], z: spot[1] })
  },

  rotateBy(id: string, delta: number) {
    const p = find(id)
    if (p) furniture.rotateTo(id, p.rot + delta)
  },

  duplicate(id: string): boolean {
    const p = find(id)
    return !!p && place(p.kind, p.x + 0.3, p.z + 0.3, p.rot)
  },

  remove(id: string) {
    set({ items: state.items.filter((p) => p.id !== id), selected: state.selected === id ? null : state.selected })
  },
}
