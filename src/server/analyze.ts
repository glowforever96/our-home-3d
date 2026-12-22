import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import type { ModelPart } from '../furniture/catalog'

const KINDS = ['sofa', 'bed', 'table', 'desk', 'chair', 'storage', 'shelf', 'appliance', 'lighting', 'rug', 'plant', 'decor', 'other'] as const
const SHAPES = ['box', 'cylinder', 'sphere', 'capsule', 'torus', 'lathe', 'extrude', 'tube'] as const
const MAX_POINTS = 40

export interface Shot {
  /** dim = 치수가 보이는 캡처, look = 생김새가 보이는 캡처 */
  role: 'dim' | 'look'
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp'
  data: string
}

const Vec = z.object({ x: z.number(), y: z.number(), z: z.number() })

const Analysis = z.object({
  dimensionsReadable: z.boolean().describe('캡처에서 이 상품의 가로·깊이·높이를 모두 읽을 수 있었는가'),
  appearanceReadable: z.boolean().describe('캡처에서 상품의 형태와 색을 알아볼 수 있었는가'),
  problem: z.string().describe('위 둘 중 하나라도 false 일 때, 어떤 캡처를 더 올려야 하는지 한국어 한두 문장. 문제없으면 빈 문자열'),
  name: z.string().describe('상품 이름(브랜드 포함, 40자 이내)'),
  kind: z.enum(KINDS),
  widthMm: z.number().describe('정면에서 본 좌우 폭(mm)'),
  depthMm: z.number().describe('앞뒤 깊이(mm)'),
  heightMm: z.number().describe('전체 높이(mm)'),
  dimensionSource: z.string().describe('치수를 읽은 원문 그대로(예: "W600 x D470 x H1040mm")'),
  parts: z.array(
    z.object({
      label: z.string(),
      shape: z.enum(SHAPES),
      size: Vec,
      pos: Vec,
      rotDeg: Vec,
      color: z.string().describe('#rrggbb'),
      roughness: z.number(),
      metalness: z.number(),
      radiusMm: z.number().describe('box·extrude 모서리 둥글림. 각진 부품은 0'),
      taper: z.number().describe('cylinder 윗면 지름 ÷ 아랫면 지름. 곧은 기둥은 1'),
      points: z.array(Vec).describe('lathe·extrude·tube 의 점. 다른 도형은 빈 배열'),
      smooth: z.boolean().describe('points 사이를 곡선으로 이을지'),
    }),
  ),
})

const SYSTEM = `You turn shopping-page screenshots of one product for the home (furniture, an appliance, a lamp, a plant, a decorative object) into a dimensioned 3D model for a Korean family's apartment planner. The family uses the model to judge whether the product fits a room and how it will look there, so the overall size must be exact and the silhouette, proportions and colours should be recognisable as this product.

You receive screenshots in two groups. "치수 캡처" should show the product's size (a spec table, a dimension drawing, or sizes in the product name). "생김새 캡처" should show what the product looks like. People sometimes upload the wrong thing, a cropped image, or a page where several size options are listed without saying which was chosen.

First decide whether you can do the job:
- dimensionsReadable is true only when width, depth and height of this specific product can all be read from the screenshots. Do not estimate a missing dimension from the photo. If several size options appear and nothing marks the selected one, treat it as unreadable and ask for a capture showing the chosen option.
- appearanceReadable is true only when a screenshot shows the product clearly enough to model its form and colour.
- When either is false, write "problem" in Korean, saying specifically what is missing and what to capture instead, and return an empty parts array.

When both are true, build the model from the shapes below. Real products are full of curves, so pick the shape that follows the actual form and keep boxes for parts that really are flat boards:
- Units are millimetres. The origin is the centre of the footprint on the floor. x is width as seen from the front, y is up, z is depth, and the front of the product faces +z.
- box: size is (width, height, depth); radiusMm rounds its edges.
- cylinder: its axis runs along y, size is (diameter, length, diameter); rotate it with rotDeg to lay it down. taper is top diameter divided by bottom diameter: 1 for a straight post, below 1 for a tapered leg, 0 for a cone, above 1 for a shape that flares upward.
- sphere: size is the three diameters, so it also makes ellipsoids and pebble-like cushions.
- capsule: a cylinder with hemispherical ends along y, size is (diameter, total length, diameter). Good for bolsters and rounded arms.
- torus: a ring lying flat in the xz plane, size is (outer diameter, tube thickness, outer diameter).
- lathe: a profile revolved around the y axis. points are (x = radius, y = height) listed from bottom to top; z is ignored. Use it for anything round about a vertical axis: vases, pots, lamp shades and bases, bowls, round tables and stools, pedestal legs, pendant lights. A profile that does not return to radius 0 leaves the shape open, which is right for shades and pots; to give a wall visible thickness, run the profile up the outside and back down the inside.
- extrude: a closed 2D outline in the xy plane pushed along z. points are (x, y) around the outline; z is ignored; size.z is the thickness, centred on the part. Use it for curved silhouettes seen from one direction: the side profile of a lounge chair or sofa arm, a curved headboard, an arched mirror, a kidney-shaped table top (rotate it flat with rotDeg x = -90), a leaf. radiusMm softens its front and back edges.
- tube: a round rod following a 3D path. points are (x, y, z) along the centre line and size.x is the rod diameter. Use it for bent metal or wood frames, cantilever chair legs, arc lamps, handles, hairpin legs, plant stems.
- smooth applies to lathe, extrude and tube: true passes a smooth curve through the points (5 to 12 points describe most curves), false joins them with straight lines. At most 40 points per part.
- pos is the centre of box, cylinder, sphere, capsule and torus. For lathe, extrude and tube, pos is the origin that the points are measured from. rotDeg is an XYZ Euler rotation about pos, in degrees. size components a shape does not use are 0, points is empty for shapes that do not use it, and taper is 1 except on cylinders.
- All parts together must exactly fill the bounding box widthMm x heightMm x depthMm, sitting on y = 0. Korean listings usually write 가로/폭(W) x 세로/깊이(D) x 높이(H); check the drawing if the order is unclear.
- Model the parts a person would notice from across a room: legs, frame, top, seat and back cushions, armrests, drawer and door fronts with the gaps between them, handles, shelves, screens, bases. Leave out screws, stitching and logos. Typical products need 8 to 40 parts; a simple object such as a vase may need only one to three. Foliage can be a handful of overlapping ellipsoids or leaf-shaped extrusions in the plant's colours. An extrusion is paper-thin when seen edge-on, so turn leaves, petals and other thin cut-outs to face different directions (vary rotDeg y and tilt them) so the object reads from every side of the room.
- Open storage (shelves, bookcases, racks) is built from its panels so it stays open, never as one solid block. Parts may overlap where they join.
- Use radiusMm for soft or rounded edges (cushions 40 to 80, moulded plastic 10 to 30); leave it 0 for boards and metal.
- Colours come from the product photos as #rrggbb, sampled from the lit surface rather than shadows. roughness: fabric 0.9 to 1, matte wood or laminate 0.6 to 0.8, gloss or glass 0.1 to 0.3. metalness: 1 for bare metal, otherwise 0.`

export type AnalysisResult =
  | { ok: false; error: string; missing: { dimensions: boolean; appearance: boolean } }
  | {
      ok: true
      name: string
      w: number
      d: number
      h: number
      source: string
      parts: ModelPart[]
    }

export class AnalysisError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message)
  }
}

const num = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo)
const vec = (v: { x: number; y: number; z: number }, lo: number, hi: number): [number, number, number] => [
  num(v.x, lo, hi),
  num(v.y, lo, hi),
  num(v.z, lo, hi),
]

export async function analyzeShots(shots: Shot[]): Promise<AnalysisResult> {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    throw new AnalysisError('서버에 ANTHROPIC_API_KEY 가 설정되지 않았습니다.', 503)
  }
  const client = new Anthropic()

  const content: Anthropic.Beta.BetaContentBlockParam[] = []
  const count = { dim: 0, look: 0 }
  for (const s of shots) {
    count[s.role]++
    content.push({ type: 'text', text: s.role === 'dim' ? `치수 캡처 ${count.dim}` : `생김새 캡처 ${count.look}` })
    content.push({ type: 'image', source: { type: 'base64', media_type: s.mediaType, data: s.data } })
  }
  content.push({ type: 'text', text: '위 캡처의 상품을 분석해 주세요.' })

  let res
  try {
    res = await client.beta.messages.parse({
      model: 'claude-opus-5-6',
      max_tokens: 20000,
      betas: ['server-side-fallback-2026-07-01'],
      // 안전 분류기가 요청을 거절하면 같은 호출 안에서 다른 모델로 다시 시도한다
      fallbacks: 'default',
      system: SYSTEM,
      messages: [{ role: 'user', content }],
      output_config: { effort: 'medium', format: betaZodOutputFormat(Analysis) },
    })
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new AnalysisError('Claude API 키가 올바르지 않습니다.', 503)
    if (e instanceof Anthropic.RateLimitError) throw new AnalysisError('요청이 많습니다. 잠시 뒤 다시 시도해 주세요.', 429)
    if (e instanceof Anthropic.BadRequestError) throw new AnalysisError(`분석 요청이 거부되었습니다: ${e.message}`, 400)
    if (e instanceof Anthropic.APIError) throw new AnalysisError(`Claude API 오류(${e.status ?? '연결'})`)
    // 응답이 스키마에 맞지 않거나 중간에 끊긴 경우
    console.error('analyze: unusable response', e)
    throw new AnalysisError('분석 결과를 읽지 못했습니다. 다시 시도해 주세요.')
  }

  const a = res.parsed_output
  if (res.stop_reason !== 'end_turn' || !a) {
    console.error('analyze: stop_reason', res.stop_reason, res.stop_details)
    throw new AnalysisError(`분석을 끝내지 못했습니다(${res.stop_reason}). 다시 시도해 주세요.`)
  }

  const sizeOk = [a.widthMm, a.depthMm, a.heightMm].every((v) => Number.isFinite(v) && v >= 5 && v <= 6000)
  if (!a.dimensionsReadable || !a.appearanceReadable || !sizeOk || a.parts.length === 0) {
    return {
      ok: false,
      error:
        a.problem ||
        (!sizeOk ? '치수를 올바르게 읽지 못했습니다. 가로·깊이·높이가 적힌 부분을 캡처해 주세요.' : '캡처에서 상품을 알아보지 못했습니다.'),
      missing: { dimensions: !a.dimensionsReadable || !sizeOk, appearance: !a.appearanceReadable },
    }
  }

  const parts: ModelPart[] = a.parts.slice(0, 80).map((p) => ({
    shape: p.shape,
    size: vec(p.size, 0, 6000),
    pos: vec(p.pos, -6000, 6000),
    rot: vec(p.rotDeg, -360, 360),
    color: /^#[0-9a-fA-F]{6}$/.test(p.color) ? p.color : '#b8b2a7',
    roughness: num(p.roughness, 0, 1),
    metalness: num(p.metalness, 0, 1),
    radius: num(p.radiusMm, 0, 500),
    taper: num(p.taper, 0, 4),
    points: p.points.slice(0, MAX_POINTS).map((v) => vec(v, -6000, 6000)),
    smooth: p.smooth,
  }))

  return {
    ok: true,
    name: a.name.slice(0, 60) || '가구',
    w: Math.round(a.widthMm),
    d: Math.round(a.depthMm),
    h: Math.round(a.heightMm),
    source: a.dimensionSource.slice(0, 120),
    parts,
  }
}
