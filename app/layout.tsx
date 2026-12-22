import type { Metadata, Viewport } from 'next'
import 'galmuri/dist/galmuri.css'
import './globals.css'

export const metadata: Metadata = {
  title: '아워홈 3D 시뮬레이터',
  description: '우리집을 3D로 걸어다니며 가구 배치를 미리 보는 앱',
  appleWebApp: { capable: true, title: '아워홈 3D', statusBarStyle: 'black-translucent' },
  // 탭 아이콘은 app/favicon.ico가 자동으로 연결된다
  icons: { apple: '/apple-touch-icon.png' },
  // 사적인 공간 정보라 검색엔진에 노출하지 않는다
  robots: { index: false, follow: false },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#18181b',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  )
}
