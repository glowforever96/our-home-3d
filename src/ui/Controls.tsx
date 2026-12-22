'use client'

import { useEffect, useState } from 'react'
import type { ViewMode } from '../scene/store'

/** 키캡 하나가 반응하는 실제 키 코드들 (방향키도 같은 동작이라 함께 눌린 것으로 표시) */
const CODES = {
  W: ['KeyW', 'ArrowUp'],
  A: ['KeyA'],
  S: ['KeyS', 'ArrowDown'],
  D: ['KeyD'],
  Q: ['KeyQ', 'ArrowLeft'],
  E: ['KeyE', 'ArrowRight'],
  Shift: ['ShiftLeft', 'ShiftRight'],
  M: ['KeyM'],
} as const

type KeyName = keyof typeof CODES

const STORE_KEY = 'controls-open'

export function Kbd({ children, on }: { children: string; on?: boolean }) {
  return (
    <kbd className="kbd" data-on={on || undefined}>
      {children}
    </kbd>
  )
}

/** 지금 눌려 있는 키 */
function useHeld() {
  const [held, setHeld] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    const down = (e: KeyboardEvent) => setHeld((s) => (s.has(e.code) ? s : new Set(s).add(e.code)))
    const up = (e: KeyboardEvent) =>
      setHeld((s) => {
        if (!s.has(e.code)) return s
        const n = new Set(s)
        n.delete(e.code)
        return n
      })
    const clear = () => setHeld(new Set())
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', clear)
    }
  }, [])

  return (k: KeyName) => CODES[k].some((c) => held.has(c))
}

function KeyboardLegend() {
  const on = useHeld()
  const keys = (...names: KeyName[]) =>
    names.map((n) => (
      <Kbd key={n} on={on(n)}>
        {n}
      </Kbd>
    ))
  return (
    <ul className="legend">
      <li>{keys('W', 'A', 'S', 'D')} 이동</li>
      <li>{keys('Q', 'E')} 회전</li>
      <li>{keys('Shift')} 빠르게</li>
      <li>드래그로 둘러보기</li>
      <li>가구는 끌어서 옮기기</li>
    </ul>
  )
}

function OrbitLegend({ touch }: { touch: boolean }) {
  return (
    <ul className="legend">
      <li>{touch ? '한 손가락으로 돌려 보기' : '드래그로 돌려 보기'}</li>
      <li>{touch ? '두 손가락으로 확대·이동' : '휠로 확대, 우클릭 드래그로 이동'}</li>
      {!touch && <li>가구는 끌어서 옮기기</li>}
    </ul>
  )
}

function TouchLegend() {
  return (
    <ul className="legend">
      <li>왼쪽 스틱으로 이동</li>
      <li>화면을 밀어 둘러보기</li>
    </ul>
  )
}

/** 상단 가운데 조작법 안내. 데스크톱은 키보드, 터치 기기는 손동작으로 안내한다 */
export function Controls({ touch, mode }: { touch: boolean; mode: ViewMode }) {
  const [open, setOpen] = useState(() => localStorage.getItem(STORE_KEY) !== '0')

  const toggle = () => {
    setOpen((v) => {
      localStorage.setItem(STORE_KEY, v ? '0' : '1')
      return !v
    })
  }

  if (!open) {
    return (
      <div className="controls">
        <button className="chip" onClick={toggle} aria-expanded={false}>
          조작법
        </button>
      </div>
    )
  }

  return (
    <section className="controls chip" aria-label="조작법">
      {mode === 'orbit' ? <OrbitLegend touch={touch} /> : touch ? <TouchLegend /> : <KeyboardLegend />}
      <button className="controls-close" onClick={toggle} aria-expanded aria-label="조작법 닫기">
        ×
      </button>
    </section>
  )
}
