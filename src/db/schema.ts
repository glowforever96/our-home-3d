import { integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

/** 놓인 가구 하나 (src/furniture/store.ts 의 Placed 와 같은 모양). 위치는 m, rot 은 rad */
export interface PlacedRow {
  id: string
  kind: string
  x: number
  z: number
  rot: number
}

/**
 * 가구 배치. 지금은 집이 하나라 행도 하나(id = 'home')뿐이다.
 * rev 는 저장할 때마다 1씩 올라간다 — 다른 기기가 먼저 저장했는지 알아채는 데 쓴다.
 */
export const layouts = pgTable('layouts', {
  id: text().primaryKey(),
  items: jsonb().$type<PlacedRow[]>().notNull(),
  rev: integer().notNull().default(0),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})
