import { checkPassword, editConfigured, isEditor, loginCookie, logoutCookie } from '../../../src/server/auth'
import { logLoginFailure, recentLoginFailures } from '../../../src/server/kinds'

/** 15분 안에 이만큼 틀리면 잠시 로그인을 막는다 */
const MAX_FAILURES = 10

export async function GET(request: Request) {
  return Response.json({ editor: isEditor(request), configured: editConfigured() })
}

export async function POST(request: Request) {
  if (!editConfigured()) {
    return Response.json({ error: '서버에 편집 비밀번호(EDIT_PASSWORD)가 설정되지 않았습니다.' }, { status: 503 })
  }
  const body = (await request.json().catch(() => null)) as { password?: unknown } | null
  try {
    // 틀린 횟수를 DB에 세어 마구잡이 대입을 막는다(동시에 여러 번 보내도 같은 수를 본다)
    if ((await recentLoginFailures()) >= MAX_FAILURES) {
      return Response.json({ error: '비밀번호를 여러 번 틀렸습니다. 15분 뒤 다시 시도해 주세요.' }, { status: 429 })
    }
    if (!checkPassword(body?.password)) {
      await logLoginFailure()
      return Response.json({ error: '비밀번호가 맞지 않습니다.' }, { status: 401 })
    }
  } catch (e) {
    console.error(e)
    return Response.json({ error: '로그인을 확인하지 못했습니다.' }, { status: 500 })
  }
  return Response.json({ editor: true }, { headers: { 'Set-Cookie': loginCookie() } })
}

export async function DELETE() {
  return Response.json({ editor: false }, { headers: { 'Set-Cookie': logoutCookie() } })
}
