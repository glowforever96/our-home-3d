import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * 편집 권한: 환경변수 EDIT_PASSWORD 하나로 가족만 편집한다.
 * 비밀번호가 맞으면 서명된 쿠키를 주고, 가구 생성·이동·삭제 요청은 서버에서 이 쿠키를 확인한다.
 */
export const COOKIE = 'ohe'
const MAX_AGE = 60 * 60 * 24 * 90

const sign = (secret: string, text: string) => createHmac('sha256', secret).update(text).digest()

function sessionToken(): string | null {
  const pw = process.env.EDIT_PASSWORD
  return pw ? sign(pw, 'our-home-3d:edit:v1').toString('hex') : null
}

export const editConfigured = () => Boolean(process.env.EDIT_PASSWORD)

export function checkPassword(input: unknown): boolean {
  const pw = process.env.EDIT_PASSWORD
  if (!pw || typeof input !== 'string') return false
  // 길이가 달라도 같은 시간에 비교되도록 둘 다 해시한 뒤 비교
  return timingSafeEqual(sign('cmp', input), sign('cmp', pw))
}

export function isEditor(request: Request): boolean {
  const token = sessionToken()
  if (!token) return false
  const header = request.headers.get('cookie') ?? ''
  const found = header
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1)
  return isEditorToken(found)
}

/** 쿠키 값이 편집 토큰과 같은지 */
export function isEditorToken(found: string | undefined): boolean {
  const token = sessionToken()
  if (!token || !found) return false
  const a = Buffer.from(found)
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

function cookie(value: string, maxAge: number) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`
}

export const loginCookie = () => cookie(sessionToken() ?? '', MAX_AGE)
export const logoutCookie = () => cookie('', 0)

export const forbidden = () => Response.json({ error: '편집 비밀번호가 필요합니다.' }, { status: 401 })
