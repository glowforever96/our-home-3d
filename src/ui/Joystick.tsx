'use client'

import { useEffect, useRef } from 'react'
import { live } from '../scene/store'

const RADIUS = 48

/** 터치 기기용 이동 조이스틱 */
export function Joystick() {
  const base = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = base.current!
    let id: number | null = null
    const set = (dx: number, dy: number) => {
      const len = Math.hypot(dx, dy)
      const k = len > RADIUS ? RADIUS / len : 1
      live.joyX = (dx * k) / RADIUS
      live.joyY = (dy * k) / RADIUS
      knob.current!.style.transform = `translate(${dx * k}px, ${dy * k}px)`
    }
    const from = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      set(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2))
    }
    const down = (e: PointerEvent) => {
      id = e.pointerId
      el.setPointerCapture(e.pointerId)
      from(e)
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId === id) from(e)
    }
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return
      id = null
      set(0, 0)
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', end)
      live.joyX = 0
      live.joyY = 0
    }
  }, [])

  return (
    <div ref={base} className="joystick" aria-label="이동 조이스틱">
      <div ref={knob} className="joystick-knob" />
    </div>
  )
}
