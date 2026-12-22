'use client'

import { useEffect, useMemo } from 'react'
import { makeFixtures } from '../house/fixtures/shapes'

/** 곡면 붙박이 기기(위생도기·욕조·수전·악세사리·옷봉) — 재질별로 합쳐진 메시 몇 개 */
export function Fixtures() {
  const parts = useMemo(() => makeFixtures(), [])
  useEffect(
    () => () => {
      for (const p of parts) {
        p.geometry.dispose()
        p.material.dispose()
      }
    },
    [parts],
  )
  return (
    <group>
      {parts.map((p) => (
        <mesh key={p.key} geometry={p.geometry} material={p.material} castShadow receiveShadow />
      ))}
    </group>
  )
}
