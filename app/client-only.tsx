'use client'

import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import { Splash } from '../src/ui/Splash'

// three.js는 브라우저에서만 동작하므로 서버 렌더링을 끈다
const App = dynamic(() => import('../src/App'), { ssr: false })

export function ClientOnly() {
  // 로딩 화면은 서버가 보낸 첫 HTML에 들어 있다가, 3D 첫 화면이 그려진 뒤 사라진다
  const [ready, setReady] = useState(false)
  const [gone, setGone] = useState(false)

  useEffect(() => {
    if (!ready) return
    const t = setTimeout(() => setGone(true), 600)
    return () => clearTimeout(t)
  }, [ready])

  return (
    <>
      <App onReady={() => setReady(true)} />
      {!gone && <Splash done={ready} />}
    </>
  )
}
