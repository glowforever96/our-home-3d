import { defineConfig } from 'drizzle-kit'

// drizzle-kit 은 .env.local 을 스스로 읽지 않는다 (`vercel env pull .env.local` 로 받아 둔 파일)
process.loadEnvFile('.env.local')

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  casing: 'snake_case',
  // 마이그레이션은 풀링을 거치지 않는 직접 연결로
  dbCredentials: { url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL! },
})
