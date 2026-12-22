/**
 * 첫 진입 화면: 도트 세 가족(아빠·아기·엄마)과 집(가로 한 줄) + 블록 진행 막대.
 * 3D 장면 준비(지오메트리·텍스처 생성, 셰이더 컴파일)는 한 번에 메인 스레드를 붙잡는 동기 작업이라
 * 진행률을 실제로 잴 수 없다. 그래서 움직임은 CSS(transform·opacity)만 쓴다 — 메인 스레드가 바빠도 멈추지 않는다 —
 * 그리고 첫 화면이 실제로 그려진 순간(done)에 막대를 끝까지 채우고 사라진다.
 */
// 캐릭터는 2등신(머리가 몸만큼 큼), 눈은 얼굴 아래쪽에 — 작은 도트에서 귀여워 보이는 비율
const DAD = [
  '...HHHHHH...',
  '..HHHHHHHH..',
  '.HHHHHHHHHH.',
  '.HHhhHHHHHH.',
  '.HHSSSSSSHH.',
  '.HSSSSSSSSH.',
  '.SSESSSSESS.',
  '.SQSSSSSSQS.',
  '..SSSMMSSS..',
  '...BBBBBB...',
  '..SBBBBBBS..',
  '...BBBBBB...',
  '...NNNNNN...',
  '...ZZ..ZZ...',
]

const MOM = [
  '...KKKKKK...',
  '..KKKKKKKK..',
  '.KKKKKKKTTK.',
  '.KKkkKKKKTK.',
  '.KKSSSSSSKK.',
  '.KSSSSSSSSK.',
  '.KSESSSSESK.',
  '.KQSSSSSSQK.',
  '.KKSSMMSSKK.',
  '.KKPPPPPPKK.',
  '.KSPPPPPPSK.',
  '..PPPPPPPP..',
  '..PPPPPPPP..',
  '...ZZ..ZZ...',
]

const BABY = [
  '...HH...',
  '..HHHH..',
  '.SSSSSS.',
  'SSSSSSSS',
  'SESSSSES',
  'SQSSSSQS',
  '.SSMMSS.',
  '.SOOOOS.',
  '..OOOO..',
  '..O..O..',
]

const HOUSE = [
  '...........CC...',
  '.......RR..CC...',
  '......RRRR.CC...',
  '.....RRRRRRCC...',
  '....RRRRRRRRR...',
  '...RRRRRRRRRRR..',
  '..RRRRRRRRRRRRR.',
  '...WWWWWWWWWWW..',
  '...WYYWWWWDDWW..',
  '...WYYWWWWDDWW..',
  '...WWWWWWWDDWW..',
  '...WWWWWWWDDWW..',
]

const HEART = ['.L.L.', 'LLLLL', '.LLL.', '..L..']

const COLOR: Record<string, string> = {
  H: '#5a3a28', // 아빠·아기 머리
  h: '#7d5539',
  K: '#3b2a25', // 엄마 머리
  k: '#5c443c',
  T: '#ffd76a', // 머리핀
  M: '#d98a6a', // 입
  O: '#ffd76a', // 아기 옷
  S: '#f6c9a0', // 피부
  E: '#2b2b2e', // 눈
  Q: '#f2a08c', // 볼
  B: '#5b8def', // 셔츠
  N: '#34415e', // 바지
  P: '#f08aa0', // 원피스
  Z: '#4a4a50', // 신발
  R: '#e85430', // 지붕
  C: '#a63d22', // 굴뚝
  W: '#f4ead8', // 벽
  Y: '#ffd76a', // 창
  D: '#8a5a3c', // 문
  L: '#ff6b81', // 하트
}

const W = 54
const GROUND = 14
const BLOCKS = 12

/** 글자 격자를 1칸짜리 사각형들로. (x, y) 는 왼쪽 위 */
function Sprite({ rows, x, y, className }: { rows: string[]; x: number; y: number; className?: string }) {
  return (
    <g className={className}>
      {rows.flatMap((row, j) =>
        [...row].map((c, i) =>
          c === '.' ? null : <rect key={`${i}-${j}`} className={c === 'Y' ? 'lit' : undefined} x={x + i} y={y + j} width="1" height="1" fill={COLOR[c]} />,
        ),
      )}
    </g>
  )
}

export function Splash({ done }: { done: boolean }) {
  return (
    <div className="splash" data-done={done || undefined} role="status" aria-label="우리집 불러오는 중">
      <svg className="splash-art" viewBox={`0 -6 ${W} ${GROUND + 7}`} shapeRendering="crispEdges" aria-hidden>
        <Sprite rows={HEART} x={15} y={-2} className="heart" />
        <Sprite rows={DAD} x={0} y={0} className="hop" />
        <Sprite rows={BABY} x={14} y={GROUND - BABY.length} className="hop baby" />
        <Sprite rows={MOM} x={24} y={0} className="hop late" />
        {/* 굴뚝 연기 */}
        <rect className="puff" x="49" y="1" width="1" height="1" />
        <rect className="puff late" x="50" y="0" width="1" height="1" />
        <Sprite rows={HOUSE} x={38} y={GROUND - HOUSE.length} />
        <rect x="0" y={GROUND} width={W} height="1" fill="#7fae5a" />
      </svg>
      <div className="splash-bar" aria-hidden>
        {Array.from({ length: BLOCKS }, (_, i) => (
          <i key={i} />
        ))}
        <b />
      </div>
      <p>우리집 불러오는 중…</p>
    </div>
  )
}
