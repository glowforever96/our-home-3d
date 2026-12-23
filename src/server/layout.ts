'use server'

import { and, eq, sql } from 'drizzle-orm'
import { cookies } from 'next/headers'
import { getDb } from '../db'
import { layouts, type PlacedRow } from '../db/schema'
import { COOKIE, isEditorToken } from './auth'

/**
 * 가구 배치 불러오기·저장 (서버 액션).
 * 불러오기는 누구나, 저장은 편집 비밀번호를 넣은 기기만(auth.ts 의 쿠키).
 */

// 로컬 개발·프리뷰 배포가 실제 집 배치를 덮어쓰지 않도록 행을 나눈다(DB 는 모든 환경이 같이 쓴다)
const ID = process.env.VERCEL_ENV === 'production' ? 'home' : 'dev'
const MAX_ITEMS = 300

export interface Layout {
  items: PlacedRow[]
  /** 0 = 아직 저장된 적 없음 */
  rev: number
}

/** denied = 편집 권한이 없어 저장하지 않았다 */
export type SaveResult = { ok: true; rev: number } | ({ ok: false; denied?: true } & Layout)

/** 서버 액션 인자는 브라우저가 보낸 값이라 믿을 수 없다 → 모양을 확인하고 필요한 필드만 남긴다 */
function clean(input: unknown): PlacedRow[] | null {
  if (!Array.isArray(input) || input.length > MAX_ITEMS) return null
  const out: PlacedRow[] = []
  for (const p of input as Record<string, unknown>[]) {
    if (!p || typeof p !== 'object') return null
    const { id, kind, x, z, rot } = p
    if (typeof id !== 'string' || typeof kind !== 'string' || id.length > 64 || kind.length > 64) return null
    if (![x, z, rot].every((n) => typeof n === 'number' && Number.isFinite(n))) return null
    const { y, on } = p
    if (y !== undefined && y !== null && !(typeof y === 'number' && Number.isFinite(y))) return null
    if (on !== undefined && on !== null && !(typeof on === 'string' && on.length <= 64)) return null
    const row: PlacedRow = { id, kind, x: x as number, z: z as number, rot: rot as number }
    // 받침(on)은 높이가 있을 때만 뜻이 있다
    if (typeof y === 'number') {
      row.y = y
      if (typeof on === 'string') row.on = on
    }
    out.push(row)
  }
  return out
}

export async function loadLayout(): Promise<Layout> {
  const [row] = await getDb().select({ items: layouts.items, rev: layouts.rev }).from(layouts).where(eq(layouts.id, ID))
  return row ?? { items: [], rev: 0 }
}

/**
 * rev 는 이 기기가 마지막으로 본 판 번호. 그 사이 다른 기기가 저장했다면 덮어쓰지 않고
 * 서버의 최신 배치를 돌려준다(ok: false) → 받은 쪽이 그것으로 바꾼다.
 */
export async function saveLayout(input: unknown, rev: unknown): Promise<SaveResult> {
  if (!isEditorToken((await cookies()).get(COOKIE)?.value)) return { ok: false, denied: true, ...(await loadLayout()) }
  const items = clean(input)
  if (!items || typeof rev !== 'number' || !Number.isInteger(rev)) throw new Error('잘못된 배치 데이터')
  const db = getDb()
  const [saved] = await db
    .update(layouts)
    .set({ items, rev: sql`${layouts.rev} + 1`, updatedAt: new Date() })
    .where(and(eq(layouts.id, ID), eq(layouts.rev, rev)))
    .returning({ rev: layouts.rev })
  if (saved) return { ok: true, rev: saved.rev }
  if (rev === 0) {
    const [made] = await db.insert(layouts).values({ id: ID, items, rev: 1 }).onConflictDoNothing().returning({ rev: layouts.rev })
    if (made) return { ok: true, rev: made.rev }
  }
  return { ok: false, ...(await loadLayout()) }
}
