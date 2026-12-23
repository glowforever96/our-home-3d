import { randomUUID } from 'node:crypto'
import type { FurnitureKind } from '../../../src/furniture/catalog'
import { AnalysisError, analyzeShots, type Shot } from '../../../src/server/analyze'
import { forbidden, isEditor } from '../../../src/server/auth'
import { analysesToday, insertCustomKind, listCustomKinds, logAnalysis } from '../../../src/server/kinds'
import { loadLayout } from '../../../src/server/layout'

// 캡처 여러 장을 읽고 모델을 만드는 데 1분 안팎이 걸릴 수 있다
export const maxDuration = 300

const MAX_SHOTS = 6
const MAX_BASE64 = 4_200_000
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

/**
 * 캡처로 만든 가구 목록.
 * 가족(편집자)에게는 전부, 구경하는 사람에게는 집 안에 놓인 가구의 모양만 준다(이름과 안 놓은 가구는 숨긴다).
 */
export async function GET(request: Request) {
  try {
    let kinds = await listCustomKinds()
    if (!isEditor(request)) {
      const placed = new Set((await loadLayout()).items.map((p) => p.kind))
      kinds = kinds.filter((k) => placed.has(k.id)).map((k) => ({ ...k, name: '' }))
    }
    return Response.json({ kinds }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error(e)
    return Response.json({ error: '가구 목록을 불러오지 못했습니다.' }, { status: 500 })
  }
}

function readShots(raw: unknown): Shot[] | string {
  if (!Array.isArray(raw) || raw.length === 0) return '캡처를 올려 주세요.'
  if (raw.length > MAX_SHOTS) return `캡처는 최대 ${MAX_SHOTS}장까지 올릴 수 있습니다.`
  const shots: Shot[] = []
  let total = 0
  for (const s of raw as Record<string, unknown>[]) {
    if (!s || (s.role !== 'dim' && s.role !== 'look') || typeof s.data !== 'string' || !TYPES.has(s.mediaType as string)) {
      return '캡처 형식이 올바르지 않습니다.'
    }
    total += s.data.length
    shots.push({ role: s.role, mediaType: s.mediaType as Shot['mediaType'], data: s.data })
  }
  if (total > MAX_BASE64) return '캡처 용량이 너무 큽니다. 장수를 줄여 주세요.'
  if (!shots.some((s) => s.role === 'dim')) return '치수가 보이는 캡처가 필요합니다.'
  if (!shots.some((s) => s.role === 'look')) return '상품 모습이 보이는 캡처가 필요합니다.'
  return shots
}

/** 캡처 → 치수·모델 분석 → 가구 종류로 저장 (편집 비밀번호 필요) */
export async function POST(request: Request) {
  if (!isEditor(request)) return forbidden()
  const body = (await request.json().catch(() => null)) as { shots?: unknown } | null
  const shots = readShots(body?.shots)
  if (typeof shots === 'string') return Response.json({ error: shots }, { status: 400 })
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    return Response.json({ error: '서버에 ANTHROPIC_API_KEY 가 설정되지 않았습니다.' }, { status: 503 })
  }

  try {
    const set = Number(process.env.DAILY_ANALYSIS_LIMIT)
    const limit = Number.isFinite(set) && set > 0 ? set : 30
    if ((await analysesToday()) >= limit) {
      return Response.json({ error: `하루 분석 한도(${limit}회)를 다 썼습니다. 내일 다시 시도해 주세요.` }, { status: 429 })
    }
    await logAnalysis()

    const result = await analyzeShots(shots)
    if (!result.ok) return Response.json({ error: result.error, missing: result.missing }, { status: 422 })

    const id = `c-${randomUUID()}`
    await insertCustomKind({ id, name: result.name, category: result.category, w: result.w, d: result.d, h: result.h, model: result.parts })
    const kind: FurnitureKind = { id, name: result.name, category: result.category, size: [result.w, result.d, result.h], parts: [], model: result.parts }
    return Response.json({ kind, source: result.source })
  } catch (e) {
    if (e instanceof AnalysisError) return Response.json({ error: e.message }, { status: e.status })
    console.error(e)
    return Response.json({ error: '가구를 만들지 못했습니다.' }, { status: 500 })
  }
}
