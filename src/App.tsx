'use client'

import { useEffect, useMemo, useState } from 'react'
import { setBlockers } from './furniture/store'
import { buildHouse } from './house/build'
import { roomAt, type Room } from './house/plan'
import { HouseScene } from './scene/HouseScene'
import { live, type ViewMode } from './scene/store'
import { AddFurniture } from './ui/AddFurniture'
import { Controls, Kbd } from './ui/Controls'
import { FurnitureDock } from './ui/FurnitureDock'
import { Joystick } from './ui/Joystick'
import { MiniMap } from './ui/MiniMap'
import { PlacePin } from './ui/PlacePin'

export default function App({ onReady }: { onReady?: () => void }) {
  const model = useMemo(() => {
    const m = buildHouse()
    setBlockers(m.blockers, m.wallRects)
    return m
  }, [])
  const [mode, setMode] = useState<ViewMode>('walk')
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
      if (e.target instanceof HTMLInputElement) return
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
    setMode('walk')
  }

  return (
    <main className="app" data-map={mapOpen || undefined}>
      <HouseScene model={model} mode={mode} quality="high" onReady={onReady} />

      <div className="top-left">
        <div key={mode === 'walk' ? roomName : mode} className="chip title">
          {mode === 'walk' ? roomName : '조감도'}
        </div>
        <AddFurniture mode={mode} />
      </div>

      {!touch && <Controls mode={mode} />}

      <aside className={mapOpen ? 'chip map-panel' : 'map-panel'}>
        <button className={mapOpen ? 'map-toggle' : 'chip map-toggle'} onClick={() => setMapOpen((v) => !v)} aria-expanded={mapOpen}>
          {mapOpen ? '접기' : '평면도'}
          {!touch && <Kbd>M</Kbd>}
        </button>
        {mapOpen && (
          <>
            <MiniMap wallRects={model.wallRects} showMe={mode === 'walk'} onPick={goTo} />
            <p className="map-note">방 이름을 누르면 그 방으로 이동</p>
          </>
        )}
      </aside>

      <PlacePin />
      <FurnitureDock mode={mode} onMode={setMode} touch={touch} />

      {touch && mode === 'walk' && <Joystick />}
    </main>
  )
}
