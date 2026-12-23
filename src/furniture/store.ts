import { useSyncExternalStore } from 'react'
import type { Rect, Solid } from '../house/build'
import { ceilAt, floorAt, H, roomAt } from '../house/plan'
import { live, type ViewMode } from '../scene/store'
import { loadLayout, saveLayout } from '../server/layout'
import { KIND, setCustomKinds, type FurnitureKind } from './catalog'
import { outline } from './outline'
import { nearestFree, overlap, rectToBox, sightClip, slide, type Box2 } from './collide'
import { clearAbove, clearAround, rayModel, restsOn } from './stack'

/**
 * 가구가 놓인 면. 둘 다 없으면 바닥.
 * y = 밑면 높이(m, 집 좌표) — 상판·선반·다른 가구 위에 올렸을 때만 있다.
 * on = 받치고 있는 가구의 id — 그 가구를 옮기면 같이 움직인다. 붙박이(싱크대 상판 등) 위면 없다.
 */
export interface Level {
  y?: number
  on?: string
}

/** 놓인 가구 하나. 위치는 m, rot 은 rad(three.js rotation.y) */
export interface Placed extends Level {
  id: string
  kind: string
  x: number
  z: number
  rot: number
}

interface State {
  items: Placed[]
  /** 지금 만지고 있는 가구. 고른 동안은 벽·가구와 겹쳐도 되고, "배치"할 때 한 번에 정리한다 */
  selected: string | null
  /** 잠깐 띄우는 안내 */
  note: string | null
  /** 서버 저장 상태 */
  sync: Sync
  /** 비밀번호를 넣은 기기인지. 아니면 구경만 한다(고르기·놓기·지우기 불가, 서버에 저장하지 않음) */
  editor: boolean
  /** 위 값을 서버에 확인했는지 */
  known: boolean
}

export type Sync = 'loading' | 'saved' | 'saving' | 'error'

type Pose = Pick<Placed, 'x' | 'z' | 'rot'> & Level

/** 밑면 높이(m). 바닥에 놓인 가구는 그 자리의 바닥 높이 */
export const baseY = (p: Pick<Placed, 'x' | 'z' | 'y'>) => p.y ?? floorAt(p.x, p.z)
const tall = (p: Placed) => KIND[p.kind].size[2] / 1000
const levelOf = (p: Level): Level => ({ y: p.y, on: p.on })
/** y·on 이 없으면 키 자체를 두지 않는다(저장할 때 군더더기가 남지 않게) */
function put<T extends object>(p: T, lv: Level): T & Level {
  const { y: _y, on: _on, ...rest } = p as T & Level
  const out = rest as T & Level
  if (lv.y !== undefined) {
    out.y = lv.y
    if (lv.on !== undefined) out.on = lv.on
  }
  return out
}

/** id 와 그 위에 올려진 것들(그 위의 위까지) */
function subtree(items: Placed[], id: string): Set<string> {
  const out = new Set([id])
  for (let grew = true; grew; ) {
    grew = false
    for (const p of items) {
      if (p.on !== undefined && out.has(p.on) && !out.has(p.id)) {
        out.add(p.id)
        grew = true
      }
    }
  }
  return out
}

/** 받침, 받침의 받침, ... */
function supports(items: Placed[], on: string | undefined): Set<string> {
  const out = new Set<string>()
  while (on !== undefined && !out.has(on)) {
    out.add(on)
    on = items.find((p) => p.id === on)?.on
  }
  return out
}

/** 받침이 사라졌거나 서로 물고 도는 가구는 바닥으로 내린다 */
function tidy(items: Placed[]): Placed[] {
  const by = new Map(items.map((p) => [p.id, p]))
  return items.map((p) => {
    if (p.y === undefined && p.on === undefined) return p
    let sound = p.y !== undefined
    const seen = new Set([p.id])
    for (let on = p.on; sound && on !== undefined; on = by.get(on)?.on) {
      if (seen.has(on) || !by.has(on)) sound = false
      seen.add(on)
    }
    return sound ? p : put(p, {})
  })
}

/**
 * id 를 to 로 옮긴다. 그 위에 올려진 것들은 같이 움직인다(돌리면 받침을 중심으로 돈다).
 */
function shift(items: Placed[], id: string, to: Pose): Placed[] {
  const p = items.find((q) => q.id === id)
  if (!p) return items
  const kids = subtree(items, id)
  const turn = to.rot - p.rot
  const c = Math.cos(turn)
  const s = Math.sin(turn)
  const rise = baseY(to) - baseY(p)
  return items.map((q) => {
    if (q.id === id) return put({ ...q, x: to.x, z: to.z, rot: to.rot }, to)
    if (!kids.has(q.id)) return q
    const dx = q.x - p.x
    const dz = q.z - p.z
    return { ...q, x: to.x + dx * c + dz * s, z: to.z - dx * s + dz * c, rot: wrap(q.rot + turn), y: baseY(q) + rise }
  })
}

const KEY = 'our-home-3d:furniture'

/** 저장소(브라우저·서버)에서 읽은 값 중 쓸 수 있는 것만. 모르는 가구 종류는 버린다 */
function valid(raw: unknown): Placed[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: Placed[] = []
  for (const p of raw as Placed[]) {
    if (!p || typeof p.id !== 'string' || seen.has(p.id) || !KIND[p.kind] || ![p.x, p.z, p.rot].every((n) => Number.isFinite(n))) continue
    seen.add(p.id)
    const y = typeof p.y === 'number' && Number.isFinite(p.y) ? p.y : undefined
    out.push(put({ id: p.id, kind: p.kind, x: p.x, z: p.z, rot: p.rot }, { y, on: typeof p.on === 'string' ? p.on : undefined }))
  }
  return tidy(out)
}

function load(): Placed[] {
  try {
    return valid(JSON.parse(localStorage.getItem(KEY) ?? '[]'))
  } catch {
    return []
  }
}

let state: State = { items: typeof window === 'undefined' ? [] : load(), selected: null, note: null, sync: 'loading', editor: false, known: false }
/** 고르기 직전의 자세 — 취소하거나 놓을 자리가 없을 때 되돌아갈 곳 */
let back: Pose | null = null
const subs = new Set<() => void>()
let saveTimer: ReturnType<typeof setTimeout> | undefined

function set(next: State) {
  const moved = next.items !== state.items
  state = next
  for (const f of subs) f()
  // 서버에는 배치가 확정된 상태만 올린다(고르고 있는 동안은 벽과 겹쳐 있을 수 있다)
  if (loaded && state.editor && !state.selected && state.items !== pushed) push()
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

// ── 서버 저장 (다른 기기에서도 같은 배치가 보이도록). 브라우저 저장소는 서버가 안 될 때의 예비

/** 서버에서 처음 불러오기를 마쳤는지 */
let loaded = false
/** 서버가 알고 있는 판 번호와 그때의 배치 */
let rev = 0
let pushed: Placed[] = state.items
let pushing = false
let retry: ReturnType<typeof setTimeout> | undefined

const mark = (sync: Sync) => {
  if (sync !== state.sync) set({ ...state, sync })
}

/** 서버의 배치로 바꾼다 */
function adopt(items: Placed[], r: number) {
  rev = r
  pushed = items
  back = null
  set({ ...state, items, selected: null })
}

async function push() {
  if (pushing) return
  pushing = true
  clearTimeout(retry)
  mark('saving')
  const sent = state.items
  try {
    const res = await saveLayout(sent, rev)
    if (res.ok) {
      rev = res.rev
      pushed = sent
    } else if (res.denied) {
      // 인증이 풀렸다 → 서버의 배치로 되돌리고 구경만 하게 한다
      adopt(valid(res.items), res.rev)
      set({ ...state, editor: false, note: '비밀번호를 다시 입력해야 배치를 바꿀 수 있어요' })
    } else {
      // 그 사이 다른 기기가 저장했다 → 덮어쓰지 않고 그쪽 배치를 받는다
      adopt(valid(res.items), res.rev)
      set({ ...state, note: '다른 기기에서 바꾼 배치를 불러왔어요' })
    }
    pushing = false
    // 보내는 동안 또 바뀌었으면 이어서 보낸다
    if (!state.selected && state.items !== pushed) void push()
    else mark('saved')
  } catch {
    pushing = false
    mark('error')
    retry = setTimeout(() => {
      if (!state.selected && state.items !== pushed) void push()
    }, 5000)
  }
}

/** 캡처로 만든 가구 목록. 배치가 이 목록의 종류를 가리키므로 배치보다 먼저 받는다 */
async function loadKinds() {
  const res = await fetch('/api/kinds')
  if (!res.ok) throw new Error('가구 목록을 불러오지 못했습니다')
  setCustomKinds(((await res.json()) as { kinds: FurnitureKind[] }).kinds)
}

async function pull() {
  try {
    const [auth] = await Promise.all([
      fetch('/api/auth')
        .then((r) => r.json() as Promise<{ editor?: boolean }>)
        .catch(() => ({ editor: false })),
      loadKinds(),
    ])
    const res = await loadLayout()
    loaded = true
    const editor = auth.editor === true
    set({ ...state, editor, known: true })
    // 구경하는 기기는 서버의 배치만 본다(이 기기에 남아 있던 배치는 쓰지 않는다)
    if (res.rev > 0 || !editor) adopt(valid(res.items), res.rev)
    // 서버가 비어 있으면 이 기기에 있던 배치를 올린다
    else if (state.items.length && !state.selected) pushed = []
    if (editor && !state.selected && state.items !== pushed) void push()
    else mark('saved')
  } catch {
    set({ ...state, known: true })
    mark('error')
  }
}

if (typeof window !== 'undefined') void pull()

// ── 충돌

/** 벽·문·창: 바닥부터 천장까지 막혀 있다 */
let structure: Box2[] = []
/** 붙박이가 차지한 평면 영역(바닥에 놓는 가구용) */
let builtins: Box2[] = []
/** 붙박이 부품 상자(m). 높이까지 따지고, 윗면은 물건을 올려놓는 면이 된다 */
let solids: { x0: number; z0: number; x1: number; z1: number; y0: number; y1: number; box: Box2 }[] = []
let wallRects: Rect[] = []

/** 그 자리의 천장 높이(m). 욕실은 낮다 */
const ceilingAt = (x: number, z: number) => ceilAt(x * 1000, z * 1000) / 1000
/** 벽 윗면 높이 (m) */
const WALL_TOP = H / 1000
/** 이만큼은 위아래로 겹쳐도 닿은 것으로 본다 (m) */
const SKIN = 0.001
/** 걸어 다닐 때 머리 위로 지나가는 높이 (m) */
const OVERHEAD = 1.9

/** 집의 벽·붙박이. 앱이 뜰 때 한 번 넘겨받는다 */
export function setHouse(m: { blockers: Rect[]; structure: Rect[]; solids: Solid[]; wallRects: Rect[] }) {
  const walls = new Set(m.structure)
  structure = m.structure.map(rectToBox)
  builtins = m.blockers.filter((r) => !walls.has(r)).map(rectToBox)
  solids = m.solids.map(([x0, y0, x1, y1, z0, z1]) => ({
    x0: x0 / 1000,
    z0: y0 / 1000,
    x1: x1 / 1000,
    z1: y1 / 1000,
    y0: z0 / 1000,
    y1: z1 / 1000,
    box: rectToBox([x0, y0, x1, y1]),
  }))
  wallRects = m.wallRects
}

export function footprint(p: Pick<Placed, 'x' | 'z' | 'rot' | 'kind'>): Box2 {
  const [w, d] = KIND[p.kind].size
  return { x: p.x, z: p.z, hx: w / 2000, hz: d / 2000, rot: p.rot, poly: outline(KIND[p.kind]) }
}

const spans = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0) > SKIN

/** 가운데와, 가운데에서 네 모서리 쪽으로 k 만큼 간 점들(집 좌표, x·z 번갈아) */
function samples(b: Box2, k: number): number[] {
  const c = Math.cos(b.rot)
  const s = Math.sin(b.rot)
  const out = [b.x, b.z]
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    const lx = sx * b.hx * k
    const lz = sz * b.hz * k
    out.push(b.x + lx * c + lz * s, b.z - lx * s + lz * c)
  }
  return out
}

/** 집 좌표의 점들을 가구 p 의 로컬 좌표로 */
function toLocal(p: Placed, pts: number[]): number[] {
  const c = Math.cos(p.rot)
  const s = Math.sin(p.rot)
  const out = new Array<number>(pts.length)
  for (let i = 0; i < pts.length; i += 2) {
    const dx = pts[i] - p.x
    const dz = pts[i + 1] - p.z
    out[i] = dx * c - dz * s
    out[i + 1] = dx * s + dz * c
  }
  return out
}

/** 올려놓으려면 가운데와 그 둘레 절반이 면 위에 있어야 한다(가장자리는 조금 삐져나와도 된다) */
const REST = 0.5

/** 붙박이 윗면(높이 y)에 얹혀 있는지 */
function restsOnHouse(b: Box2, y: number): boolean {
  const pts = samples(b, REST)
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i]
    const z = pts[i + 1]
    if (!solids.some((s) => Math.abs(s.y1 - y) <= SKIN && x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1)) return false
  }
  return true
}

/** 가구 on 의 면(높이 y)에 얹혀 있는지 */
function restsOnItem(on: Placed, b: Box2, y: number): boolean {
  return restsOn(KIND[on.kind], toLocal(on, samples(b, REST)), y - baseY(on))
}

/** 높이 y 에 놓은 키 h 짜리 물건이 가구 a 의 선반·상판 밑이나 칸막이·옆판에 걸리지 않는지 */
function clearOf(a: Placed, b: Box2, y: number, h: number): boolean {
  const kind = KIND[a.kind]
  const ly = y - baseY(a)
  const pts = toLocal(a, samples(b, 0.9))
  return clearAbove(kind, pts, ly, h) && clearAround(kind, pts.slice(2), ly, h)
}

/**
 * 가구 id(종류 kind)를 lv 에 둘 때 놓을 수 있는 자리인지 판정하는 함수.
 * 자기 위에 올려진 것들과 자기를 받치는 것들은 서로 부딪히지 않는다.
 * 위에 올려진 것들도 같이 따라가므로, 그것들이 벽·천장·붙박이·다른 가구에 걸리는지도 함께 본다.
 */
function okFor(items: Placed[], id: string | null, kind: string, lv: Level) {
  const self = id === null ? undefined : items.find((p) => p.id === id)
  const mine = self ? subtree(items, self.id) : new Set<string>()
  const chain = supports(items, lv.on)
  const others = items
    .filter((p) => !mine.has(p.id) && !chain.has(p.id))
    .map((p) => ({ box: footprint(p), y0: baseY(p), y1: baseY(p) + tall(p) }))
  /** 받침, 받침의 받침, ... — 부딪히지는 않지만 그 선반 밑·옆판에는 걸릴 수 있다 */
  const under = items.filter((p) => chain.has(p.id))
  const on = lv.on === undefined ? undefined : items.find((p) => p.id === lv.on)
  /** 위에 올려진 것들: 자기 기준 위치·방향·높이 */
  const riders = self
    ? items
        .filter((p) => p.id !== self.id && mine.has(p.id))
        .map((p) => ({ box: footprint(p), dx: p.x - self.x, dz: p.z - self.z, rot: p.rot - self.rot, up: baseY(p) - baseY(self), h: tall(p) }))
    : []
  const h = KIND[kind].size[2] / 1000
  const raised = lv.y !== undefined

  /** 벽·천장·붙박이·다른 가구·받침의 선반에 걸리지 않는지 (y0 부터 키 t) */
  const free = (b: Box2, y0: number, t: number, lifted: boolean) => {
    if (structure.some((w) => overlap(b, w))) return false
    const y1 = y0 + t
    if (lifted && y1 > ceilingAt(b.x, b.z) + SKIN) return false
    if (solids.some((s) => spans(y0, y1, s.y0, s.y1) && overlap(b, s.box))) return false
    if (others.some((o) => spans(y0, y1, o.y0, o.y1) && overlap(b, o.box))) return false
    return true
  }

  return (b: Box2) => {
    if (!roomAt(b.x * 1000, b.z * 1000)) return false
    const y0 = lv.y ?? floorAt(b.x, b.z)
    if (!raised && builtins.some((w) => overlap(b, w))) return false
    if (!free(b, y0, h, raised)) return false
    if (raised && !(lv.on === undefined ? restsOnHouse(b, y0) : !!on && restsOnItem(on, b, y0))) return false
    if (!under.every((a) => clearOf(a, b, y0, h))) return false
    if (!riders.length || !self) return true
    const turn = b.rot - self.rot
    const c = Math.cos(turn)
    const s = Math.sin(turn)
    return riders.every((r) => {
      const box = { ...r.box, x: b.x + r.dx * c + r.dz * s, z: b.z - r.dx * s + r.dz * c, rot: self.rot + r.rot + turn }
      return free(box, y0 + r.up, r.h, true) && under.every((a) => clearOf(a, box, y0 + r.up, r.h))
    })
  }
}

const find = (id: string | null) => state.items.find((p) => p.id === id)
/** 가구를 옮긴다. 위에 올려진 것들도 같이 */
const move = (id: string, to: Pose) => set({ ...state, items: shift(state.items, id, to) })
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const sameLevel = (a: Level, b: Level) => a.on === b.on && (a.y === undefined ? b.y === undefined : b.y !== undefined && Math.abs(a.y - b.y) <= 0.002)

let seq = 0
const newId = () => `f${Date.now().toString(36)}${seq++}`

/**
 * 겹친 가구를 "튕겨낼" 바닥 자리: 지금 자세 그대로 놓을 수 있는 가장 가까운 곳.
 * 벽을 넘어 옆방으로 튀지 않게 같은 방 안에서만 찾는다(집 밖이나 벽 속에 있을 때만 아무 방이나).
 */
function floorSpot(items: Placed[], p: Placed): [number, number] | null {
  const ok = okFor(items, p.id, p.kind, {})
  const room = roomAt(p.x * 1000, p.z * 1000)
  return nearestFree(footprint(p), room ? (b) => ok(b) && roomAt(b.x * 1000, b.z * 1000) === room : ok, 3)
}

const say = (note: string | null) => {
  if (note !== state.note) set({ ...state, note })
}

/**
 * 고른 가구를 배치로 확정: 겹쳐 있으면 가까운 빈 자리로 튕겨낸다. 그런 자리가 없으면 false.
 * 올려 둔 물건은 같은 면 위에서 먼저 찾고, 없으면 바닥으로 내린다.
 */
function commit(): boolean {
  const p = find(state.selected)
  if (!p) return true
  if (p.y !== undefined) {
    const spot = nearestFree(footprint(p), okFor(state.items, p.id, p.kind, levelOf(p)), 0.5)
    if (spot) {
      if (spot[0] !== p.x || spot[1] !== p.z) move(p.id, { ...p, x: spot[0], z: spot[1] })
      return true
    }
  }
  const spot = floorSpot(state.items, p)
  if (!spot) return false
  if (p.y !== undefined) {
    move(p.id, { x: spot[0], z: spot[1], rot: p.rot })
    say('올려 둘 자리가 없어 바닥에 내려놨어요')
  } else if (spot[0] !== p.x || spot[1] !== p.z) move(p.id, { ...p, x: spot[0], z: spot[1] })
  return true
}

/** 다른 가구로 넘어갈 때: 배치가 안 되면 겹친 채로 두지 않고 고르기 전 자세로 되돌린다 */
function commitOrRevert() {
  if (commit() || !state.selected || !back) return
  move(state.selected, back)
  say('놓을 자리가 없어 원래대로 돌렸어요')
}

function choose(id: string | null) {
  const p = find(id)
  back = p ? { x: p.x, z: p.z, rot: p.rot, ...levelOf(p) } : null
  set({ ...state, selected: p ? p.id : null })
}

/** 가까운 빈 바닥에 놓는다. seen 을 주면 그 지점에서 벽에 가리지 않는 자리만. 자리가 없으면 false */
function place(kind: string, x: number, z: number, rot: number, seen?: [number, number]): boolean {
  commitOrRevert()
  const p: Placed = { id: newId(), kind, x, z, rot }
  const free = okFor(state.items, null, kind, {})
  const ok = seen ? (b: Box2) => free(b) && sightClip(seen[0], seen[1], b.x, b.z, wallRects) === 1 : free
  const spot = nearestFree(footprint(p), ok, seen ? 3 : 5)
  if (!spot) {
    say('근처에 놓을 자리가 없어요')
    return false
  }
  ;[p.x, p.z] = spot
  set({ ...state, items: [...state.items, p] })
  choose(p.id)
  return true
}

/** 커서 광선이 처음 닿은 곳 */
export interface Aim {
  x: number
  y: number
  z: number
  /** 물건을 올려놓을 수 있는, 위를 보는 면인지 */
  up: boolean
  /** 끌고 있는 가구 자신(이나 그 위에 올려진 것)인지 */
  self: boolean
  /** 닿은 면 */
  lv: Level
}

type V3 = { x: number; y: number; z: number }

/** 광선이 상자에 들어가는 지점까지의 거리와, 윗면으로 들어갔는지 */
function rayBox(o: V3, d: V3, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): [number, boolean] | null {
  let t0 = 0
  let t1 = Infinity
  let top = false
  const axes: [number, number, number, number][] = [
    [o.x, d.x, x0, x1],
    [o.y, d.y, y0, y1],
    [o.z, d.z, z0, z1],
  ]
  for (let k = 0; k < 3; k++) {
    const [p, v, lo, hi] = axes[k]
    if (Math.abs(v) < 1e-9) {
      if (p < lo || p > hi) return null
      continue
    }
    const a = (lo - p) / v
    const b = (hi - p) / v
    const near = Math.min(a, b)
    if (near > t0) {
      t0 = near
      top = k === 1 && v < 0
    }
    t1 = Math.min(t1, Math.max(a, b))
    if (t0 > t1) return null
  }
  // 상자 안에서 출발한 광선(t0 = 0)은 면에 닿은 것이 아니다
  return t0 > 0 ? [t0, top] : null
}

/**
 * 커서 광선(o 에서 d 방향, d 는 단위 벡터)이 처음 닿는 곳: 바닥, 벽, 붙박이, 놓인 가구.
 * id 는 지금 끌고 있는 가구.
 */
function aim(id: string, o: V3, d: V3, far: number): Aim | null {
  let best = far
  let out: Aim | null = null
  const at = (t: number, up: boolean, self: boolean, lv: Level) => {
    best = t
    out = { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t, up, self, lv }
  }
  // 벽은 가리기만 한다(위에 올려놓는 면이 아니다)
  for (const w of structure) {
    const hit = rayBox(o, d, w.x - w.hx, -0.5, w.z - w.hz, w.x + w.hx, WALL_TOP, w.z + w.hz)
    if (hit && hit[0] < best) at(hit[0], false, false, {})
  }
  for (const s of solids) {
    const hit = rayBox(o, d, s.x0, s.y0, s.z0, s.x1, s.y1, s.z1)
    if (hit && hit[0] < best) at(hit[0], hit[1], false, { y: s.y1 })
  }
  // 바닥(현관은 낮다)
  if (d.y < -1e-9) {
    for (const f of [0, floorAt(o.x - (d.x * o.y) / d.y, o.z - (d.z * o.y) / d.y)]) {
      const t = (f - o.y) / d.y
      const x = o.x + d.x * t
      const z = o.z + d.z * t
      if (t > 0 && t < best && floorAt(x, z) === f && roomAt(x * 1000, z * 1000)) at(t, true, false, {})
    }
  }
  const mine = subtree(state.items, id)
  for (const p of state.items) {
    const kind = KIND[p.kind]
    const [w, depth, h] = kind.size
    const y0 = baseY(p)
    // 가구를 감싸는 공에 닿지 않으면 볼 것도 없다
    const cx = p.x - o.x
    const cy = y0 + h / 2000 - o.y
    const cz = p.z - o.z
    const along = cx * d.x + cy * d.y + cz * d.z
    const r = Math.hypot(w, depth, h) / 2000 + 0.01
    if (cx * cx + cy * cy + cz * cz - along * along > r * r || along - r > best || along + r < 0) continue
    const c = Math.cos(p.rot)
    const s = Math.sin(p.rot)
    const hit = rayModel(kind, -cx * c + cz * s, o.y - y0, -cx * s - cz * c, d.x * c - d.z * s, d.y, d.x * s + d.z * c, best)
    if (hit && hit.dist < best) {
      at(hit.dist, hit.up, mine.has(p.id), { y: y0 + hit.y, on: p.id })
    }
  }
  return out
}

export const furniture = {
  get,
  /** 걸어 다닐 때 부딪히는 가구(머리 위로 지나가는 높이에 올려 둔 것은 뺀다) */
  boxes: () => state.items.filter((p) => baseY(p) < floorAt(p.x, p.z) + OVERHEAD).map(footprint),

  /** 다른 가구를 고른다. 고르고 있던 가구는 그 자리에 배치된다 */
  select(id: string) {
    if (!state.editor || id === state.selected) return
    commitOrRevert()
    choose(id)
  },

  /** 배치: 자리를 확정하고 선택을 푼다. 놓을 자리가 없으면 고른 채로 두고 알려 준다 */
  place() {
    if (commit()) choose(null)
    else say('여기에는 놓을 자리가 없어요. 옮기거나 돌려 보세요')
  },

  /** 고른 뒤 바꾼 것을 버리고 원래 자세로 */
  cancel() {
    const id = state.selected
    if (id && back) move(id, back)
    choose(null)
  },

  clearNote: () => say(null),
  /** 아래쪽에 잠깐 띄우는 안내 */
  say,

  /** 걷는 중이면 눈앞에(앞면이 나를 보게), 조감도면 화면 가운데에 놓는다 */
  add(kind: string, mode: ViewMode): boolean {
    // 같은 가구는 하나만 놓는다
    if (!state.editor || state.items.some((p) => p.kind === kind)) return false
    if (mode !== 'walk') return place(kind, live.tx, live.tz, 0)
    // 벽 너머에 놓이지 않도록 벽 앞까지만 내밀고, 내가 볼 수 있는 자리에서만 찾는다
    const fx = -Math.sin(live.yaw)
    const fz = -Math.cos(live.yaw)
    const d = 1.6 * sightClip(live.x, live.z, live.x + fx * 1.6, live.z + fz * 1.6, wallRects)
    return place(kind, live.x + fx * d, live.z + fz * d, wrap(live.yaw), [live.x, live.z])
  },

  /**
   * 복제: 같은 가구를 하나 더, 원본 바로 옆 빈 자리에 놓고 그것을 고른다(의자 여러 개처럼).
   * 올려 둔 물건은 같은 면 위에서 먼저 찾고, 자리가 없으면 근처 바닥에 놓는다. 위에 올린 물건까지 따라 복제하지는 않는다.
   */
  copy(id: string): boolean {
    if (!state.editor) return false
    // 고르고 있던 가구부터 자리를 확정한다(겹친 채로 복제하지 않게)
    commitOrRevert()
    const src = find(id)
    if (!src) return false
    if (src.y !== undefined) {
      const lv = levelOf(src)
      const spot = nearestFree(footprint(src), okFor(state.items, null, src.kind, lv), 1.5)
      if (spot) {
        const p = put({ id: newId(), kind: src.kind, x: spot[0], z: spot[1], rot: src.rot }, lv)
        set({ ...state, items: [...state.items, p] })
        choose(p.id)
        return true
      }
    }
    return place(src.kind, src.x, src.z, src.rot)
  },

  /**
   * 끌어서 옮기기: 막히면 벽·가구에 붙어 미끄러진다. 올려 둔 물건은 그 면 위에서만 움직인다.
   * 이미 겹쳐 있는 동안(돌리다 벽에 걸친 경우)은 막지 않고 커서를 그대로 따라온다 — 빠져나오면 다시 붙어 미끄러진다.
   * 가리킨 자리까지 갔고 그 자리에 놓을 수 있으면 true.
   */
  moveTo(id: string, tx: number, tz: number): boolean {
    const p = find(id)
    if (!p || !state.editor) return false
    const ok = okFor(state.items, id, p.kind, levelOf(p))
    const box = footprint(p)
    const fit = ok(box)
    const [x, z] = fit ? slide(box, tx, tz, ok) : [tx, tz]
    if (x !== p.x || z !== p.z) move(id, { ...p, x, z })
    return Math.hypot(x - tx, z - tz) < 0.02 && (fit || ok({ ...box, x, z }))
  },

  aim,

  /**
   * 다른 면으로 옮겨 놓기: 바닥 ↔ 상판·선반 ↔ 다른 가구 위. (x, z) 에서 가장 가까운, 놓을 수 있는 자리로 간다.
   * 같은 면이거나 놓을 자리가 없으면 false.
   */
  hop(id: string, x: number, z: number, lv: Level): boolean {
    const p = find(id)
    if (!p || !state.editor || sameLevel(p, lv)) return false
    // 자기 위에 올려진 것 위로는 갈 수 없다
    if (lv.on !== undefined && subtree(state.items, id).has(lv.on)) return false
    // 가리킨 자리 바로 곁에서만 찾는다. 얇은 벽 너머 옆방으로 넘어가지 않게 같은 방 안에서
    const ok = okFor(state.items, id, p.kind, lv)
    const room = roomAt(x * 1000, z * 1000)
    const spot = nearestFree({ ...footprint(p), x, z }, (b) => ok(b) && roomAt(b.x * 1000, b.z * 1000) === room, 0.3)
    if (!spot) return false
    move(id, { x: spot[0], z: spot[1], rot: p.rot, ...lv })
    return true
  },

  /** 지금 자리·자세가 벽이나 다른 가구와 겹치지 않는지 */
  fits(p: Placed) {
    return okFor(state.items, p.id, p.kind, levelOf(p))(footprint(p))
  },

  /**
   * 돌리기: 제자리에서 그냥 돈다(벽과 겹쳐도 됨).
   * 좁은 방에서는 돌리는 도중 모서리가 벽에 걸리기 마련이라, 겹침은 배치할 때 한 번만 푼다.
   */
  turn(id: string, rot: number) {
    const p = find(id)
    rot = wrap(rot)
    if (p && state.editor && rot !== p.rot) move(id, { ...p, rot })
  },

  rotateBy(id: string, delta: number) {
    const p = find(id)
    if (p) furniture.turn(id, p.rot + delta)
  },

  /** 비밀번호가 맞았거나(true) 인증이 풀렸을 때(false) */
  setEditor(editor: boolean) {
    if (editor === state.editor) return
    if (!editor) furniture.cancel()
    set({ ...state, editor })
    // 가족에게만 주는 전체 목록(이름, 아직 안 놓은 가구)을 다시 받는다
    if (editor) {
      void loadKinds()
        .then(() => set({ ...state }))
        .catch(() => {})
    }
  },

  remove(id: string) {
    if (!state.editor) return
    if (state.selected === id) back = null
    let items = state.items.filter((p) => p.id !== id)
    let crowded = false
    // 위에 올려 둔 것들은 바닥으로 내려놓는다(그 위에 또 올려진 것은 따라 내려간다)
    for (const kid of state.items.filter((p) => p.on === id)) {
      const flat = shift(items, kid.id, { x: kid.x, z: kid.z, rot: kid.rot })
      const spot = floorSpot(flat, flat.find((p) => p.id === kid.id)!)
      items = spot ? shift(flat, kid.id, { x: spot[0], z: spot[1], rot: kid.rot }) : flat
      if (!spot) crowded = true
    }
    set({ ...state, items, selected: state.selected === id ? null : state.selected })
    if (crowded) say('위에 있던 물건을 내려놓을 빈 자리가 없어 겹쳐 있어요. 옮겨 주세요')
  },
}
