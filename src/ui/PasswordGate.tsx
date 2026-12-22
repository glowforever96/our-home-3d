'use client'

import { useState } from 'react'
import { createPortal } from 'react-dom'
import { furniture } from '../furniture/store'

/** 편집 비밀번호 창. 맞으면 이 기기가 편집할 수 있게 되고(쿠키 90일) onClose 없이 호출한 쪽 화면이 이어진다 */
export function PasswordGate({ title, what, onClose }: { title: string; what: string; onClose: () => void }) {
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
    <div className="af-scrim" role="dialog" aria-modal aria-label={title}>
      <form className="af-sheet af-gate chip" onSubmit={login}>
        <h2>{title}</h2>
        <p className="af-lead">
          순용선영 가족만 {what} 가능합니다.
          <br />
          비밀번호를 입력해주세요.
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
          <button type="button" className="af-btn" onClick={onClose} disabled={busy}>
            취소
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
