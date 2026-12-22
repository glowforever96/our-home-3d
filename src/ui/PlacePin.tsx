'use client'

import { useEffect, useRef } from 'react'
import { furniture, useFurniture } from '../furniture/store'
import { live } from '../scene/store'

/** 고른 가구 위에 떠 있는 버튼. 옮기고 돌리는 동안은 자유롭고, 여기서 "배치"를 눌러야 자리가 정해진다 */
export function PlacePin() {
  const { selected } = useFurniture()
  const el = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!selected) return
    let raf = 0
    const tick = () => {
      const s = el.current?.style
      if (s) {
        s.visibility = live.pinOn ? 'visible' : 'hidden'
        s.transform = `translate(${Math.round(live.pinX)}px, ${Math.round(live.pinY)}px) translate(-50%, -100%)`
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [selected])

  if (!selected) return null
  return (
    <div ref={el} className="chip pin" style={{ visibility: 'hidden' }}>
      <button className="pin-ok" onClick={() => furniture.place()}>
        배치
      </button>
      <button onClick={() => furniture.cancel()}>취소</button>
    </div>
  )
}
