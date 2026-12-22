'use client'

import { useState } from 'react'
import { createPortal } from 'react-dom'
import { furniture } from '../furniture/store'

/**
 * 앱에 들어올 때 뜨는 비밀번호 창. 맞으면 이 기기가 편집할 수 있게 된다(쿠키 90일).
 * 구경하기를 누르면 비밀번호 없이 집만 둘러본다.
 */
export function PasswordGate({ onBrowse }: { onBrowse: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const login = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? `요청에 실패했습니다(${res.status}).`)
      furniture.setEditor(true)
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return createPortal(
    <div className="af-scrim" role="dialog" aria-modal aria-label="비밀번호 입력">
      <form className="af-sheet af-gate chip" onSubmit={login}>
        <h2>아워홈 3D 시뮬레이터</h2>
        <p className="af-lead">
          순용선영 가족은 비밀번호를 입력해주세요.
          <br />
          구경만 하시려면 구경하기를 눌러주세요.
        </p>
        <label className="af-pw">
          비밀번호
          <input type="password" autoComplete="current-password" autoFocus value={password} disabled={busy} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && (
          <p className="af-error" role="alert">
            {error}
          </p>
        )}
        <div className="af-row">
          <button type="button" className="af-btn" onClick={onBrowse} disabled={busy}>
            구경하기
          </button>
          <button className="af-btn af-primary" disabled={busy || !password}>
            {busy ? '확인 중…' : '확인'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
