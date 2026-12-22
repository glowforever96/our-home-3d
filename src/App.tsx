'use client'

import { useEffect, useMemo, useState } from 'react'
import { buildHouse } from './house/build'
import { roomAt, type Room } from './house/plan'
import { HouseScene } from './scene/HouseScene'
import { live } from './scene/store'
import { Joystick } from './ui/Joystick'
import { MiniMap } from './ui/MiniMap'

export default function App() {
  const model = useMemo(() => buildHouse(), [])
  const [roomName, setRoomName] = useState('현관')
  const [mapOpen, setMapOpen] = useState(false)
  const [touch, setTouch] = useState(false)

  useEffect(() => {
    setTouch(window.matchMedia('(pointer: coarse)').matches)
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    }
  }, [])

  // 현재 있는 방 이름 (자주 바뀌지 않으니 느슨하게 확인)
  useEffect(() => {
    const t = setInterval(() => {
      const r = roomAt(live.x * 1000, live.z * 1000)
      if (r) setRoomName(r.name)
    }, 300)
    return () => clearInterval(t)
  }, [])

  const goTo = (r: Room) => {
    live.x = r.spot[0] / 1000
    live.z = r.spot[1] / 1000
    live.yaw = (r.spot[2] * Math.PI) / 180
    live.pitch = 0
    setRoomName(r.name)
  }

  return (
    <main className="app">
      <HouseScene model={model} mode="walk" quality="high" />

      <header className="topbar">
        <div className="title">
          <span>{roomName}</span>
        </div>
      </header>

      <aside className={mapOpen ? 'map-panel' : 'map-panel closed'}>
        <button className="map-toggle" onClick={() => setMapOpen((v) => !v)} aria-expanded={mapOpen}>
          {mapOpen ? '평면도 접기' : '평면도'}
        </button>
        {mapOpen && <MiniMap wallRects={model.wallRects} showMe onPick={goTo} />}
      </aside>

      {touch && <Joystick />}
      {!touch && <p className="hint">W A S D 이동 · 드래그로 둘러보기 · ← → 회전 · Shift 빠르게</p>}
    </main>
  )
}
