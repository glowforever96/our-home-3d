import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: '아워홈 시뮬레이터',
    short_name: '아워홈 시뮬레이터',
    description: '우리집을 3D로 걸어다니며 가구 배치를 미리 보는 앱',
    start_url: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#18181b',
    theme_color: '#18181b',
    lang: 'ko',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
