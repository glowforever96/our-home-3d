import { desc, gt, sql } from 'drizzle-orm'
import { getDb } from '../db'
import { analysisLog, customKinds, loginFailures } from '../db/schema'
import type { Category, FurnitureKind, ModelPart } from '../furniture/catalog'

export async function listCustomKinds(): Promise<FurnitureKind[]> {
  const rows = await getDb().select().from(customKinds).orderBy(desc(customKinds.createdAt))
  return rows.map((r) => ({ id: r.id, name: r.name, category: r.category, size: [r.w, r.d, r.h], parts: [], model: r.model }))
}

export async function insertCustomKind(k: { id: string; name: string; category: Category; w: number; d: number; h: number; model: ModelPart[] }) {
  await getDb().insert(customKinds).values(k)
}

const since = (table: typeof analysisLog | typeof loginFailures, minutes: number) =>
  getDb()
    .select({ n: sql<number>`count(*)::int` })
    .from(table)
    .where(gt(table.at, sql`now() - make_interval(mins => ${minutes})`))
    .then((r) => r[0].n)

/** 최근 24시간 분석 횟수 */
export const analysesToday = () => since(analysisLog, 24 * 60)
export const logAnalysis = () => getDb().insert(analysisLog).values({})

/** 최근 15분 동안 틀린 비밀번호 횟수 */
export const recentLoginFailures = () => since(loginFailures, 15)
export const logLoginFailure = () => getDb().insert(loginFailures).values({})
