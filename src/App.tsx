'use client'

import { useEffect, useMemo, useState } from 'react'
import { buildHouse } from './house/build'
import { roomAt, type Room } from './house/plan'
import { HouseScene } from './scene/HouseScene'
import { live } from './scene/store'
import { Controls, Kbd } from './ui/Controls'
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

  // M 키로 평면도 여닫기
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'KeyM' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) setMapOpen((v) => !v)
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])

  const goTo = (r: Room) => {
    live.x = r.spot[0] / 1000
    live.z = r.spot[1] / 1000
    live.yaw = (r.spot[2] * Math.PI) / 180
    live.pitch = 0
    setRoomName(r.name)
  }

  return (
    <main className="app" data-map={mapOpen || undefined}>
      <HouseScene model={model} mode="walk" quality="high" />

      <div key={roomName} className="chip title">
        {roomName}
      </div>

      <Controls touch={touch} />

      <aside className={mapOpen ? 'chip map-panel' : 'map-panel'}>
        <button className={mapOpen ? 'map-toggle' : 'chip map-toggle'} onClick={() => setMapOpen((v) => !v)} aria-expanded={mapOpen}>
          {mapOpen ? '접기' : '평면도'}
          {!touch && <Kbd>M</Kbd>}
        </button>
        {mapOpen && (
          <>
            <MiniMap wallRects={model.wallRects} showMe onPick={goTo} />
            <p className="map-note">방 이름을 누르면 그 방으로 이동</p>
          </>
        )}
      </aside>

      {touch && <Joystick />}
    </main>
  )
}
