'use client'

import { clock, daylight, SEASONS, solar, sunTimes, useDaylight } from '../scene/daylight'
import { Kbd } from './Controls'

/** 해(낮)와 달(밤) — 글자 옆에 두는 작은 그림 */
function Icon({ day }: { day: boolean }) {
  return day ? (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <circle cx="7" cy="7" r="3" fill="currentColor" />
      <path d="M7 .5v2M7 11.5v2M.5 7h2M11.5 7h2M2.4 2.4l1.4 1.4M10.2 10.2l1.4 1.4M2.4 11.6l1.4-1.4M10.2 3.8l1.4-1.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  ) : (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M11.8 8.6A5.2 5.2 0 0 1 5.4 2.2a5.2 5.2 0 1 0 6.4 6.4Z" fill="currentColor" />
    </svg>
  )
}

/** 아래쪽 줄의 시각 버튼 */
export function TimeButton({ open, onToggle, touch }: { open: boolean; onToggle: () => void; touch: boolean }) {
  const { hour, season } = useDaylight()
  return (
    <button className="chip dock-btn time-btn" onClick={onToggle} aria-expanded={open} aria-label={`시간대 ${clock(hour)}`}>
      <Icon day={solar(hour, season).elevation > 0} />
      {clock(hour)}
      {!touch && <Kbd>T</Kbd>}
    </button>
  )
}

/** 시각 버튼 위에 펼쳐지는 작은 판: 24시간 슬라이더와 계절 */
export function TimePanel() {
  const { hour, season } = useDaylight()
  const [rise, set] = sunTimes(season)
  const pct = (h: number) => `${((h / 24) * 100).toFixed(1)}%`
  // 슬라이더 바탕: 밤 – 여명 – 낮 – 노을 – 밤
  const track = `linear-gradient(90deg, #1b2238 0, #1b2238 ${pct(rise - 1.2)}, #e59a62 ${pct(rise)}, #cfe0ee ${pct(rise + 1.5)}, #cfe0ee ${pct(set - 1.5)}, #e58a55 ${pct(set)}, #1b2238 ${pct(set + 1.2)}, #1b2238 100%)`
  return (
    <div className="chip time-panel" role="group" aria-label="시간대">
      <div className="time-head">
        <strong>{clock(hour)}</strong>
        <span className="dim">
          일출 {clock(rise)} · 일몰 {clock(set)}
        </span>
        <button onClick={daylight.now}>지금</button>
      </div>
      <input
        className="time-range"
        type="range"
        min={0}
        max={24}
        step={0.25}
        value={hour}
        onChange={(e) => daylight.setHour(Number(e.target.value))}
        // 놓고 나면 다시 WASD 로 걸을 수 있게 초점을 돌려준다
        onPointerUp={(e) => e.currentTarget.blur()}
        style={{ background: track }}
        aria-label="시각"
        aria-valuetext={clock(hour)}
      />
      <div className="time-ticks dim" aria-hidden="true">
        {[0, 6, 12, 18, 24].map((h) => (
          <span key={h}>{h}</span>
        ))}
      </div>
      <div className="seg time-season" role="group" aria-label="계절">
        {SEASONS.map((s) => (
          <button key={s.id} aria-pressed={season === s.id} onClick={() => daylight.setSeason(s.id)}>
            {s.name}
          </button>
        ))}
      </div>
    </div>
  )
}
