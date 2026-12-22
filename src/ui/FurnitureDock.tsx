'use client'

import { useEffect, useState } from 'react'
import { CATALOG, KIND } from '../furniture/catalog'
import { furniture, useFurniture } from '../furniture/store'
import type { ViewMode } from '../scene/store'
import { Kbd } from './Controls'

const STEP = Math.PI / 12 // 15°
const SYNC = { loading: '', saving: '저장 중…', saved: '저장됨', error: '저장 실패' } as const

/** 아래쪽 가운데: 시점 전환, 가구 목록(시험용 기본 가구 + 캡처로 만든 가구)에서 꺼내 놓기, 고른 가구 다루기 */
export function FurnitureDock({ mode, onMode, touch }: { mode: ViewMode; onMode: (m: ViewMode) => void; touch: boolean }) {
  const { items, selected, note, sync } = useFurniture()
  const [open, setOpen] = useState(false)
  // 저장 표시는 이 화면에서 뭔가 바꾼 뒤에만. 처음 불러온 직후의 '저장됨'은 알릴 것이 없다
  const [changed, setChanged] = useState(false)
  if (sync === 'saving' && !changed) setChanged(true)
  const showSync = sync === 'saving' || sync === 'error' || (sync === 'saved' && changed)

  // "자리 없음" 안내는 잠깐만
  useEffect(() => {
    if (!note) return
    const t = setTimeout(furniture.clearNote, 2500)
    return () => clearTimeout(t)
  }, [note])
  const sel = items.find((p) => p.id === selected)

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.target instanceof HTMLInputElement) return
      const id = furniture.get().selected
      if (e.code === 'KeyV') onMode(mode === 'walk' ? 'orbit' : 'walk')
      else if (e.code === 'KeyF') setOpen((v) => !v)
      else if (e.code === 'Escape') {
        setOpen(false)
        furniture.cancel()
      } else if (!id) return
      else if (e.code === 'Enter') furniture.place()
      else if (e.code === 'KeyR') furniture.rotateBy(id, e.shiftKey ? Math.PI / 2 : -Math.PI / 2)
      else if (e.code === 'Delete' || e.code === 'Backspace') furniture.remove(id)
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [mode, onMode])

  return (
    <div className="dock">
      {sel && (
        <div className="chip selbar">
          <span>{KIND[sel.kind].name}</span>
          <span className="dim">{KIND[sel.kind].size.join(' × ')}</span>
          <button onClick={() => furniture.rotateBy(sel.id, STEP)} aria-label="왼쪽으로 15도 돌리기">
            ↺
          </button>
          <button onClick={() => furniture.rotateBy(sel.id, -STEP)} aria-label="오른쪽으로 15도 돌리기">
            ↻
          </button>
          <button onClick={() => furniture.rotateBy(sel.id, -Math.PI / 2)}>
            90°{!touch && <Kbd>R</Kbd>}
          </button>
          <button onClick={() => furniture.duplicate(sel.id)}>복제</button>
          <button onClick={() => furniture.remove(sel.id)}>
            삭제{!touch && <Kbd>Del</Kbd>}
          </button>
        </div>
      )}

      {note && (
        <p className="chip dock-note" role="status">
          {note}
        </p>
      )}

      {open && (
        <div className="chip catalog">
          {CATALOG.map((k) => (
            <button
              key={k.id}
              onClick={() => {
                if (furniture.add(k.id, mode)) setOpen(false)
              }}
            >
              <span>{k.name}</span>
              <small>{k.size.join(' × ')}</small>
            </button>
          ))}
        </div>
      )}

      <div className="dock-row">
        <div className="chip seg" role="group" aria-label="시점">
          <button aria-pressed={mode === 'walk'} onClick={() => onMode('walk')}>
            걷기
          </button>
          <button aria-pressed={mode === 'orbit'} onClick={() => onMode('orbit')}>
            조감도
          </button>
          {!touch && <Kbd>V</Kbd>}
        </div>
        <button className="chip dock-btn" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? '닫기' : '가구 목록'}
          {!touch && <Kbd>F</Kbd>}
        </button>
        {showSync && (
          <span
            className="chip sync"
            data-sync={sync}
            role="status"
            title={sync === 'error' ? '서버에 저장하지 못해 이 기기에만 있어요. 계속 다시 시도합니다' : undefined}
          >
            {SYNC[sync]}
          </span>
        )}
      </div>
    </div>
  )
}
