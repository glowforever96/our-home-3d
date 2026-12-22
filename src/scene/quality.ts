import { useEffect, useState } from 'react'

export type Quality = 'high' | 'low'

const KEY = 'our-home-3d:quality'

function initialQuality(): Quality {
  if (typeof window === 'undefined') return 'low'
  const saved = localStorage.getItem(KEY)
  if (saved === 'high' || saved === 'low') return saved
  // 터치 기기(폰·태블릿)는 기본으로 가볍게
  return window.matchMedia('(pointer: coarse)').matches ? 'low' : 'high'
}

/** 화질 설정 — localStorage 에 저장 */
export function useQuality() {
  const [quality, setQuality] = useState<Quality>(initialQuality)
  useEffect(() => {
    localStorage.setItem(KEY, quality)
  }, [quality])
  return [quality, setQuality] as const
}
