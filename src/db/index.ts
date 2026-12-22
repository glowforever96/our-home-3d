import { neon } from '@neondatabase/serverless'
import { drizzle } from 'drizzle-orm/neon-http'
import * as schema from './schema'

function create() {
  // casing 은 drizzle.config.ts 와 같아야 한다(updatedAt ↔ updated_at)
  return drizzle({ client: neon(process.env.DATABASE_URL!), schema, casing: 'snake_case' })
}

let db: ReturnType<typeof create> | undefined

/** 처음 쓸 때 연결한다(빌드 시점에는 DATABASE_URL 이 없을 수 있어 모듈 최상단에서 만들지 않는다) */
export function getDb() {
  return (db ??= create())
}
