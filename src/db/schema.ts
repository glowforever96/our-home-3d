import { bigserial, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import type { Category, ModelPart } from '../furniture/catalog'

/** 놓인 가구 하나 (src/furniture/store.ts 의 Placed 와 같은 모양). 위치는 m, rot 은 rad */
export interface PlacedRow {
  id: string
  kind: string
  x: number
  z: number
  rot: number
  /** 밑면 높이(m). 상판·선반·다른 가구 위에 올렸을 때만 */
  y?: number
  /** 받치고 있는 가구의 id */
  on?: string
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

/** 상품 캡처로 만든 가구(치수 mm + 부품 모델). 배치(layouts.items)의 kind 가 이 id 를 가리킨다 */
export const customKinds = pgTable('custom_kinds', {
  id: text().primaryKey(),
  name: text().notNull(),
  w: integer().notNull(),
  d: integer().notNull(),
  h: integer().notNull(),
  model: jsonb().$type<ModelPart[]>().notNull(),
  /** 가구 목록의 탭: furniture | appliance | baby | decor */
  category: text().$type<Category>().notNull().default('furniture'),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

/** 캡처 분석을 한 시각 — 하루 횟수 상한(과금 방어)을 세는 데 쓴다 */
export const analysisLog = pgTable('analysis_log', {
  id: bigserial({ mode: 'number' }).primaryKey(),
  at: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

/** 편집 비밀번호를 틀린 시각 — 마구잡이 대입을 막는 데 쓴다 */
export const loginFailures = pgTable('login_failures', {
  id: bigserial({ mode: 'number' }).primaryKey(),
  at: timestamp({ withTimezone: true }).notNull().defaultNow(),
})
