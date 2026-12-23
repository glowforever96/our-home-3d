'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CATALOG, CATEGORIES, KIND, type Category, type FurnitureKind } from '../furniture/catalog'
import { furniture, useFurniture } from '../furniture/store'
import type { ViewMode } from '../scene/store'
import { Kbd } from './Controls'
import { TimeButton, TimePanel } from './TimeOfDay'

const STEP = Math.PI / 12 // 15°
const SYNC = { loading: '', saving: '저장 중…', saved: '저장됨', error: '저장 실패' } as const

/** 폭 × 깊이 × 높이, cm */
const dims = (size: [number, number, number]) => `${size.map((v) => Math.round(v / 10)).join(' × ')} cm`

/** 가구 목록 창: 만들어 둔 가구를 골라 집 안에 꺼내 놓는다 */
function CatalogDialog({ mode, onClose }: { mode: ViewMode; onClose: () => void }) {
  const { items } = useFurniture()
  const [tab, setTab] = useState<Category | 'all'>('all')
  const placed = (id: string) => items.some((p) => p.kind === id)
  const count = (id: string) => items.filter((p) => p.kind === id).length
  const of = (k: FurnitureKind) => k.category ?? 'furniture'
  // 가구가 하나도 없는 갈래는 탭을 내지 않는다
  const tabs = CATEGORIES.filter(([id]) => CATALOG.some((k) => of(k) === id))
  // 아직 안 놓은 가구가 위로 온다
  const shown = CATALOG.filter((k) => tab === 'all' || of(k) === tab).sort((a, b) => Number(placed(a.id)) - Number(placed(b.id)))
  // .dock 은 transform 으로 자리를 잡아서, 그 안에 두면 화면 전체를 덮지 못한다
  return createPortal(
    <div className="af-scrim" role="dialog" aria-modal aria-label="가구 목록" onClick={onClose}>
      <div className="af-sheet cat-sheet chip" onClick={(e) => e.stopPropagation()}>
        <h2>가구 목록</h2>
        {CATALOG.length === 0 ? (
          <p className="af-lead">아직 등록된 가구가 없습니다. 위쪽의 가구 추가로 만들어 주세요.</p>
        ) : (
          <>
            <div className="cat-tabs" role="tablist" aria-label="가구 갈래">
              {[['all', '전체'] as const, ...tabs].map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                  {label}
                  <small>{id === 'all' ? CATALOG.length : CATALOG.filter((k) => of(k) === id).length}</small>
                </button>
              ))}
            </div>
            <ul className="cat-list">
              {shown.map((k) => (
                <li key={k.id}>
                  <button
                    type="button"
                    disabled={placed(k.id)}
                    onClick={() => {
                      // 놓을 자리가 없으면 목록을 닫아야 아래쪽 안내가 보인다
                      furniture.add(k.id, mode)
                      onClose()
                    }}
                  >
                    <span className="cat-name">
                      <span>{k.name}</span>
                      <small>{dims(k.size)}</small>
                    </span>
                    <span className="cat-state" data-placed={placed(k.id) || undefined}>
                      {placed(k.id) ? (count(k.id) > 1 ? `배치됨 ${count(k.id)}` : '배치됨') : '미배치'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="af-row">
          <button type="button" className="af-btn" onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** 아래쪽 가운데: 시점 전환, 가구 목록 열기, 고른 가구 다루기 */
export function FurnitureDock({ mode, onMode, touch }: { mode: ViewMode; onMode: (m: ViewMode) => void; touch: boolean }) {
  const { items, selected, note, sync, editor } = useFurniture()
  const [open, setOpen] = useState(false)
  const [timeOpen, setTimeOpen] = useState(false)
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
  // 구경하는 사람에게는 목록을 열지 않는다
  const toggle = () => (furniture.get().editor ? setOpen((v) => !v) : furniture.say('가구 목록은 가족만 볼 수 있어요'))

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      // 글자를 치는 칸에서는 단축키를 쓰지 않는다(시간 슬라이더는 글자 칸이 아니니 그대로 받는다)
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target instanceof HTMLInputElement && e.target.type !== 'range')) return
      const id = furniture.get().selected
      if (e.code === 'KeyV') onMode(mode === 'walk' ? 'orbit' : 'walk')
      else if (e.code === 'KeyF') toggle()
      else if (e.code === 'KeyT') setTimeOpen((v) => !v)
      else if (e.code === 'Escape') {
        setOpen(false)
        setTimeOpen(false)
        furniture.cancel()
      } else if (!id) return
      else if (e.code === 'Enter') furniture.place()
      else if (e.code === 'KeyR') furniture.rotateBy(id, e.shiftKey ? Math.PI / 2 : -Math.PI / 2)
      else if (e.code === 'KeyC') furniture.copy(id)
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
          <span className="dim">{dims(KIND[sel.kind].size)}</span>
          <button onClick={() => furniture.rotateBy(sel.id, STEP)} aria-label="왼쪽으로 15도 돌리기">
            ↺
          </button>
          <button onClick={() => furniture.rotateBy(sel.id, -STEP)} aria-label="오른쪽으로 15도 돌리기">
            ↻
          </button>
          <button onClick={() => furniture.rotateBy(sel.id, -Math.PI / 2)}>
            90°{!touch && <Kbd>R</Kbd>}
          </button>
          <button onClick={() => furniture.copy(sel.id)}>
            복제{!touch && <Kbd>C</Kbd>}
          </button>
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

      {open && editor && <CatalogDialog mode={mode} onClose={() => setOpen(false)} />}

      {timeOpen && <TimePanel />}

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
        <button className="chip dock-btn" onClick={toggle} aria-expanded={open && editor}>
          가구 목록
          {!touch && <Kbd>F</Kbd>}
        </button>
        <TimeButton open={timeOpen} onToggle={() => setTimeOpen((v) => !v)} touch={touch} />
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
