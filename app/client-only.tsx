'use client'

import dynamic from 'next/dynamic'

// three.js는 브라우저에서만 동작하므로 서버 렌더링을 끈다
const App = dynamic(() => import('../src/App'), {
  ssr: false,
  loading: () => <p className="loading">우리집 불러오는 중…</p>,
})

export function ClientOnly() {
  return <App />
}
