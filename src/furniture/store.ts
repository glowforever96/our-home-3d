import { useSyncExternalStore } from 'react'
import type { Rect } from '../house/build'
import { roomAt } from '../house/plan'
import { live, type ViewMode } from '../scene/store'
import { loadLayout, saveLayout } from '../server/layout'
import { KIND, setCustomKinds, type FurnitureKind } from './catalog'
import { outline } from './outline'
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

type Pose = Pick<Placed, 'x' | 'z' | 'rot'>

const KEY = 'our-home-3d:furniture'

/** 저장소(브라우저·서버)에서 읽은 값 중 쓸 수 있는 것만. 모르는 가구 종류는 버린다 */
function valid(raw: unknown): Placed[] {
  if (!Array.isArray(raw)) return []
  return raw.filter(
    (p): p is Placed => !!p && typeof p.id === 'string' && !!KIND[p.kind] && [p.x, p.z, p.rot].every((n) => Number.isFinite(n)),
  )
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

let walls: Box2[] = []
let wallRects: Rect[] = []

/** 집의 벽·붙박이 영역(충돌)과 벽만(시야). 앱이 뜰 때 한 번 넘겨받는다 */
export function setBlockers(blockers: Rect[], wallsOnly: Rect[]) {
  walls = blockers.map(rectToBox)
  wallRects = wallsOnly
}

export function footprint(p: Placed): Box2 {
  const [w, d] = KIND[p.kind].size
  return { x: p.x, z: p.z, hx: w / 2000, hz: d / 2000, rot: p.rot, poly: outline(KIND[p.kind]) }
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

/**
 * 겹친 가구를 "튕겨낼" 자리: 지금 자세 그대로 놓을 수 있는 가장 가까운 곳.
 * 벽을 넘어 옆방으로 튀지 않게 같은 방 안에서만 찾는다(집 밖이나 벽 속에 있을 때만 아무 방이나).
 */
function freeSpot(p: Placed): [number, number] | null {
  const ok = okFor(p.id)
  const room = roomAt(p.x * 1000, p.z * 1000)
  return nearestFree(footprint(p), room ? (b) => ok(b) && roomAt(b.x * 1000, b.z * 1000) === room : ok, 3)
}

const say = (note: string | null) => {
  if (note !== state.note) set({ ...state, note })
}

/** 고른 가구를 배치로 확정: 겹쳐 있으면 가까운 빈 자리로 튕겨낸다. 그런 자리가 없으면 false */
function commit(): boolean {
  const p = find(state.selected)
  if (!p) return true
  const spot = freeSpot(p)
  if (spot && (spot[0] !== p.x || spot[1] !== p.z)) patch(p.id, { x: spot[0], z: spot[1] })
  return !!spot
}

/** 다른 가구로 넘어갈 때: 배치가 안 되면 겹친 채로 두지 않고 고르기 전 자세로 되돌린다 */
function commitOrRevert() {
  if (commit() || !state.selected || !back) return
  patch(state.selected, back)
  say('놓을 자리가 없어 원래대로 돌렸어요')
}

function choose(id: string | null) {
  const p = find(id)
  back = p ? { x: p.x, z: p.z, rot: p.rot } : null
  set({ ...state, selected: p ? p.id : null })
}

/** 가까운 빈 자리에 놓는다. seen 을 주면 그 지점에서 벽에 가리지 않는 자리만. 자리가 없으면 false */
function place(kind: string, x: number, z: number, rot: number, seen?: [number, number]): boolean {
  commitOrRevert()
  const p: Placed = { id: newId(), kind, x, z, rot }
  const free = okFor(null)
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

export const furniture = {
  get,
  boxes: () => state.items.map(footprint),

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
    if (id && back) patch(id, back)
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
   * 끌어서 옮기기: 막히면 벽·가구에 붙어 미끄러진다.
   * 이미 겹쳐 있는 동안(돌리다 벽에 걸친 경우)은 막지 않고 커서를 그대로 따라온다 — 빠져나오면 다시 붙어 미끄러진다.
   */
  moveTo(id: string, tx: number, tz: number) {
    const p = find(id)
    if (!p || !state.editor) return
    const ok = okFor(id)
    const box = footprint(p)
    const [x, z] = ok(box) ? slide(box, tx, tz, ok) : [tx, tz]
    if (x !== p.x || z !== p.z) patch(id, { x, z })
  },

  /** 지금 자리·자세가 벽이나 다른 가구와 겹치지 않는지 */
  fits(p: Placed) {
    return okFor(p.id)(footprint(p))
  },

  /**
   * 돌리기: 제자리에서 그냥 돈다(벽과 겹쳐도 됨).
   * 좁은 방에서는 돌리는 도중 모서리가 벽에 걸리기 마련이라, 겹침은 배치할 때 한 번만 푼다.
   */
  turn(id: string, rot: number) {
    const p = find(id)
    rot = wrap(rot)
    if (p && state.editor && rot !== p.rot) patch(id, { rot })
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
    set({ ...state, items: state.items.filter((p) => p.id !== id), selected: state.selected === id ? null : state.selected })
  },
}
