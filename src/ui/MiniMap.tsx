'use client'

import { useEffect, useRef } from 'react'
import type { Rect } from '../house/build'
import { floors, rooms, type FloorMat, type Room } from '../house/plan'
import { live } from '../scene/store'

const FLOOR_COLOR: Record<FloorMat, string> = {
  wood: '#e3cfae',
  tileBathF: '#cfe0e6',
  tileEntry: '#e4dfd2',
  tileBalcony: '#dcd9cf',
  concrete: '#b4b3ae',
}

/** 방 이름을 놓을 자리(가장 큰 사각형의 중심) */
function labelPos(r: Room): [number, number] {
  const [x0, y0, x1, y1] = [...r.rects].sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0]
  return [(x0 + x1) / 2, (y0 + y1) / 2]
}

export function MiniMap({ wallRects, showMe, onPick }: { wallRects: Rect[]; showMe: boolean; onPick: (room: Room) => void }) {
  const me = useRef<SVGGElement>(null)

  useEffect(() => {
    if (!showMe) return
    let raf = 0
    const tick = () => {
      // yaw 0 = 북쪽(화면 위). SVG 회전은 시계방향이 +라 부호를 뒤집는다
      me.current?.setAttribute('transform', `translate(${live.x * 1000} ${live.z * 1000}) rotate(${(-live.yaw * 180) / Math.PI})`)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [showMe])

  return (
    <svg className="minimap" viewBox="-250 -250 12600 9500" role="img" aria-label="우리집 평면도">
      {floors.map((f, i) => (
        <rect key={i} x={f.x0} y={f.y0} width={f.x1 - f.x0} height={f.y1 - f.y0} fill={FLOOR_COLOR[f.mat]} />
      ))}
      {wallRects.map(([x0, y0, x1, y1], i) => (
        <rect key={i} x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="#3b3a38" />
      ))}
      {rooms.map((r) => {
        const [x, y] = labelPos(r)
        const small = r.id === 'bath2' || r.id === 'laundry' || r.id === 'balcony' || r.id === 'entry'
        return (
          <text key={r.id} x={x} y={y} className={small ? 'room small' : 'room'} onClick={() => onPick(r)}>
            {r.name}
          </text>
        )
      })}
      {showMe && (
        <g ref={me}>
          <path d="M0 -330 L-450 -1050 A 1150 1150 0 0 1 450 -1050 Z" fill="rgba(232,84,48,0.28)" />
          <circle r="230" fill="#e85430" stroke="#fff" strokeWidth="70" />
        </g>
      )}
    </svg>
  )
}
