'use client'

import { useRef, useState } from 'react'
import { addCustomKind, type FurnitureKind } from '../furniture/catalog'
import { furniture, useFurniture } from '../furniture/store'
import type { ViewMode } from '../scene/store'

const MAX_SHOTS = 6
/** 요청 본문 제한(4.5MB) 안쪽으로 잡은 캡처 전체 용량 상한(base64 글자 수) */
const MAX_TOTAL = 4_000_000

type Role = 'dim' | 'look'
interface Shot {
  role: Role
  data: string
  preview: string
}
type Missing = { dimensions: boolean; appearance: boolean }

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const fallback = res.status === 413 ? '캡처 용량이 너무 큽니다. 장수를 줄여 주세요.' : `요청에 실패했습니다(${res.status}).`
    throw Object.assign(new Error(body.error ?? fallback), { missing: body.missing as Missing | undefined, status: res.status })
  }
  return body as T
}
const post = (data: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })

/** 캡처를 줄여 JPEG 로 바꾼다 */
async function shrink(file: File): Promise<{ data: string; preview: string }> {
  const bmp = await createImageBitmap(file)
  // 길게 이어 붙인 캡처는 줄이면 글자가 뭉개져 읽을 수 없다
  if (bmp.height > bmp.width * 3 || bmp.width > bmp.height * 3) {
    bmp.close()
    throw new Error('너무 긴 캡처입니다. 필요한 부분만 화면 한 장 크기로 잘라서 올려 주세요.')
  }
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * k)
  canvas.height = Math.round(bmp.height * k)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  const url = canvas.toDataURL('image/jpeg', 0.82)
  return { data: url.slice(url.indexOf(',') + 1), preview: url }
}

function Zone({
  title,
  hint,
  shots,
  missing,
  room,
  busy,
  onAdd,
  onRemove,
}: {
  title: string
  hint: string
  shots: Shot[]
  missing: boolean
  room: number
  busy: boolean
  onAdd: (files: File[]) => void
  onRemove: (shot: Shot) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <section className="af-zone" data-missing={missing || undefined}>
      <h3>
        {title} <span className="af-must">필수</span>
      </h3>
      <p>{hint}</p>
      <div className="af-thumbs">
        {shots.map((s, i) => (
          <button type="button" key={i} className="af-thumb" disabled={busy} onClick={() => onRemove(s)} aria-label={`${title} ${i + 1}번 빼기`}>
            <img src={s.preview} alt="" />
            <span aria-hidden>×</span>
          </button>
        ))}
        {room > 0 && (
          <button type="button" className="af-thumb af-plus" disabled={busy} onClick={() => input.current?.click()}>
            + 올리기
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          onAdd([...(e.target.files ?? [])].slice(0, room))
          e.target.value = ''
        }}
      />
    </section>
  )
}

function Dialog({ mode, onClose }: { mode: ViewMode; onClose: () => void }) {
  const { editor } = useFurniture()
  const [shots, setShots] = useState<Shot[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [missing, setMissing] = useState<Missing>({ dimensions: false, appearance: false })
  const room = MAX_SHOTS - shots.length

  const add = async (role: Role, files: File[]) => {
    setError('')
    try {
      const made = await Promise.all(files.map(shrink))
      setShots((s) => [...s, ...made.map((m) => ({ role, ...m }))].slice(0, MAX_SHOTS))
      setMissing((m) => (role === 'dim' ? { ...m, dimensions: false } : { ...m, appearance: false }))
    } catch (e) {
      setError(e instanceof Error && e.message.startsWith('너무 긴') ? e.message : '열 수 없는 이미지입니다. 다른 캡처를 올려 주세요.')
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editor) return
    if (shots.reduce((n, s) => n + s.data.length, 0) > MAX_TOTAL) {
      setError('캡처 용량이 너무 큽니다. 장수를 줄여 주세요.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const r = await call<{ kind: FurnitureKind; source: string }>(
        '/api/kinds',
        post({ shots: shots.map(({ role, data }) => ({ role, mediaType: 'image/jpeg', data })) }),
      )
      addCustomKind(r.kind)
      // 놓을 자리가 없어 바로 못 놓아도 가구 목록에는 남아 있다
      furniture.add(r.kind.id, mode)
      onClose()
    } catch (err) {
      const e2 = err as Error & { missing?: Missing; status?: number }
      // 인증이 풀렸으면 비밀번호부터 다시 받는다 (올린 캡처는 그대로 둔다)
      if (e2.status === 401) furniture.setEditor(false)
      setError(e2.message)
      if (e2.missing) setMissing(e2.missing)
      setBusy(false)
    }
  }

  const dim = shots.filter((s) => s.role === 'dim')
  const look = shots.filter((s) => s.role === 'look')
  const remove = (shot: Shot) => setShots((s) => s.filter((x) => x !== shot))

  // 구경하는 사람에게는 어떤 기능인지만 보여 주고, 올리기와 만들기는 막는다
  const locked = !editor

  return (
    <div className="af-scrim" role="dialog" aria-modal aria-label="가구 추가">
      <form className="af-sheet chip" onSubmit={submit}>
        <h2>가구 추가</h2>
        <p className="af-lead">
          상품 페이지를 캡처해서 올리면 치수를 읽고 3D 모델을 만듭니다. 캡처가 많을수록 실제와 비슷해집니다. (합쳐서 최대 {MAX_SHOTS}장)
        </p>
        <Zone
          title="치수가 보이는 캡처"
          hint="가로·깊이·높이가 적힌 표나 치수 그림. 크기 옵션이 여러 개면 고른 옵션이 함께 보이게 찍어 주세요."
          shots={dim}
          missing={missing.dimensions}
          room={room}
          busy={busy || locked}
          onAdd={(f) => add('dim', f)}
          onRemove={remove}
        />
        <Zone
          title="생김새가 보이는 캡처"
          hint="정면 사진은 꼭 넣고, 옆·뒤·가까이 찍은 사진을 더하면 모양과 색이 더 정확해집니다."
          shots={look}
          missing={missing.appearance}
          room={room}
          busy={busy || locked}
          onAdd={(f) => add('look', f)}
          onRemove={remove}
        />
        {locked && <p className="af-locked">구경 중에는 화면만 볼 수 있어요. 가구 등록은 순용선영 가족만 가능합니다.</p>}
        {error && (
          <p className="af-error" role="alert">
            {error}
          </p>
        )}
        {busy && <p className="af-lead">캡처를 읽고 모델을 만드는 중입니다. 1분쯤 걸립니다.</p>}
        <div className="af-row">
          <button type="button" className="af-btn" onClick={onClose} disabled={busy}>
            {locked ? '닫기' : '취소'}
          </button>
          <button className="af-btn af-primary" disabled={busy || locked || dim.length === 0 || look.length === 0}>
            {busy ? '만드는 중…' : '모델 만들기'}
          </button>
        </div>
      </form>
    </div>
  )
}

/** 상단의 "가구 추가": 상품 캡처로 새 가구를 만든다. 구경하는 사람에게는 창만 보여 주고 동작은 막는다 */
export function AddFurniture({ mode }: { mode: ViewMode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="chip top-btn" onClick={() => setOpen(true)}>
        가구 추가
      </button>
      {open && <Dialog mode={mode} onClose={() => setOpen(false)} />}
    </>
  )
}
