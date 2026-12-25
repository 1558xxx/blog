import { useCallback, useEffect, useRef, useState } from 'react'

import { ChristmasBgmEngine } from './christmas-audio'

// ============================================================================
// 圣诞极光开场动画 + 左下角常驻 3D 旋转圣诞树组件 + 现代圣诞配乐
// 还原 6 段完整视觉节奏：
//   1. 极光星空 + 驯鹿剪影 + 流星划过
//   2. 冰蓝星光粒子汇聚成 3D 粒子圣诞树 + 冰湖波纹
//   3. 螺旋星系漩涡 + 超新星爆发光束
//   4. 银蓝螺旋光带重塑圣诞树 + 双侧星空烟花
//   5. 璀璨五角星划过夜空化作暖色星尘
//   6. 红绿金彩灯盛装大圣诞树 + 礼物盒 → 平滑收束并常驻页面左下角持续旋转
// ============================================================================

const SESSION_KEY = 'qinghuan_christmas_intro_seen_v1'

interface GlowSprites {
  white: HTMLCanvasElement
  ice: HTMLCanvasElement
  cyan: HTMLCanvasElement
  gold: HTMLCanvasElement
  red: HTMLCanvasElement
  green: HTMLCanvasElement
  emerald: HTMLCanvasElement
  purple: HTMLCanvasElement
  pink: HTMLCanvasElement
}

function makeGlowSprite(core: string, mid: string, outer: string, size = 48): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')
  if (!ctx) return c
  const r = size / 2
  const g = ctx.createRadialGradient(r, r, 0, r, r, r)
  g.addColorStop(0, core)
  g.addColorStop(0.22, mid)
  g.addColorStop(0.55, outer)
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  return c
}

function createSprites(): GlowSprites {
  return {
    white: makeGlowSprite('#ffffff', 'rgba(240,248,255,0.9)', 'rgba(186,230,253,0.22)'),
    ice: makeGlowSprite('#ffffff', 'rgba(147,210,255,0.88)', 'rgba(56,189,248,0.18)'),
    cyan: makeGlowSprite('#e0f7ff', 'rgba(34,211,238,0.82)', 'rgba(6,182,212,0.16)'),
    gold: makeGlowSprite('#fffbeb', 'rgba(253,224,71,0.92)', 'rgba(245,158,11,0.22)'),
    red: makeGlowSprite('#fff1f2', 'rgba(251,113,133,0.92)', 'rgba(225,29,72,0.24)'),
    green: makeGlowSprite('#ecfdf5', 'rgba(52,211,153,0.85)', 'rgba(16,185,129,0.2)'),
    emerald: makeGlowSprite('#d1fae5', 'rgba(16,185,129,0.78)', 'rgba(5,150,105,0.16)'),
    purple: makeGlowSprite('#f5f3ff', 'rgba(196,181,253,0.85)', 'rgba(139,92,246,0.2)'),
    pink: makeGlowSprite('#fdf2f8', 'rgba(244,114,182,0.88)', 'rgba(219,39,119,0.2)')
  }
}

type SpriteKey = keyof GlowSprites

interface TreeParticle {
  // Normalized height h in [0, 1] (0 = bottom, 1 = apex)
  h: number
  // Base radius at this height
  r: number
  // Angle around Y axis
  angle: number
  // Spiral galaxy coordinates
  galR: number
  galAngle: number
  galY: number
  // Festive tree role
  kind: 'foliage' | 'garland' | 'ornament' | 'snow'
  color: SpriteKey
  iceColor: SpriteKey
  size: number
  twinklePhase: number
  twinkleSpeed: number
  depthTint: string
}

interface SkyStar {
  x: number
  y: number
  r: number
  phase: number
  speed: number
}

interface SnowFlake {
  x: number
  y: number
  r: number
  vy: number
  vx: number
  phase: number
}

interface FireworkParticle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  color: SpriteKey
  size: number
}

function buildTreeParticles(count: number): TreeParticle[] {
  const list: TreeParticle[] = []
  const ornamentColors: SpriteKey[] = ['red', 'gold', 'cyan', 'pink', 'red', 'gold']
  const foliageTints = ['#0f5132', '#146c43', '#198754', '#157347', '#0d4a2e', '#1e7e4f']

  for (let i = 0; i < count; i++) {
    const u = Math.random()
    // Concentrate slightly more particles toward the wider base
    const h = 1 - Math.pow(u, 0.72)
    // Tiered pine bough silhouette (7 organic tiers)
    const tierWave = 1 + 0.14 * Math.sin(h * Math.PI * 14)
    const maxR = (1 - h) * 0.42 * tierWave + 0.012
    const angle = Math.random() * Math.PI * 2

    let kind: TreeParticle['kind'] = 'foliage'
    let r = maxR * (0.45 + 0.55 * Math.sqrt(Math.random()))
    let color: SpriteKey = Math.random() < 0.65 ? 'emerald' : 'green'
    let size = 3.2 + Math.random() * 3.8

    const roll = Math.random()
    if (roll < 0.14) {
      // Spiraling golden fairy light garland
      kind = 'garland'
      const turns = 6.5
      const garlandAngle = h * Math.PI * 2 * turns
      r = maxR * 1.03
      color = Math.random() < 0.75 ? 'gold' : 'white'
      size = 4.2 + Math.random() * 2.8
      list.push({
        h,
        r,
        angle: garlandAngle + (Math.random() - 0.5) * 0.12,
        galR: 0.15 + Math.random() * 0.95,
        galAngle: (i % 4) * (Math.PI / 2) + Math.random() * 3.5,
        galY: (Math.random() - 0.5) * 0.18,
        kind,
        color,
        iceColor: Math.random() < 0.6 ? 'white' : 'ice',
        size,
        twinklePhase: Math.random() * Math.PI * 2,
        twinkleSpeed: 2.2 + Math.random() * 3.2,
        depthTint: '#fde047'
      })
      continue
    } else if (roll < 0.25) {
      // Twinkling festive ornaments on the outer boughs
      kind = 'ornament'
      r = maxR * (0.88 + Math.random() * 0.16)
      color = ornamentColors[i % ornamentColors.length]
      size = 5.2 + Math.random() * 4.0
    } else if (roll < 0.31) {
      // Frost / snow tips on pine needles
      kind = 'snow'
      r = maxR * (0.82 + Math.random() * 0.2)
      color = 'white'
      size = 2.8 + Math.random() * 2.4
    }

    const galArm = i % 3
    const galDist = 0.08 + Math.pow(Math.random(), 0.75) * 0.95
    list.push({
      h,
      r,
      angle,
      galR: galDist,
      galAngle: galArm * ((Math.PI * 2) / 3) + galDist * 4.2 + (Math.random() - 0.5) * 0.45,
      galY: (Math.random() - 0.5) * 0.22 * (1 - galDist * 0.6),
      kind,
      color,
      iceColor: Math.random() < 0.55 ? 'ice' : Math.random() < 0.8 ? 'white' : 'cyan',
      size,
      twinklePhase: Math.random() * Math.PI * 2,
      twinkleSpeed: 1.5 + Math.random() * 3.5,
      depthTint: foliageTints[i % foliageTints.length]
    })
  }
  return list
}

function drawFivePointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  rot: number,
  fill: string,
  stroke?: string
) {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(rot)
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR
    const a = (i * Math.PI) / 5 - Math.PI / 2
    const x = Math.cos(a) * r
    const y = Math.sin(a) * r
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
  ctx.restore()
}

function drawDeerSilhouette(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  flip = false,
  alpha = 0.85
) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(flip ? -scale : scale, scale)
  ctx.globalAlpha = alpha
  ctx.fillStyle = '#bfe4ff'
  // Fast stylized luminous reindeer silhouette (no expensive per-frame shadowBlur)
  ctx.beginPath()
  // Body
  ctx.ellipse(0, -18, 16, 7, -0.08, 0, Math.PI * 2)
  ctx.fill()
  // Neck & head
  ctx.beginPath()
  ctx.moveTo(10, -21)
  ctx.lineTo(18, -36)
  ctx.lineTo(25, -35)
  ctx.lineTo(24, -31)
  ctx.lineTo(15, -18)
  ctx.closePath()
  ctx.fill()
  // Legs
  ctx.strokeStyle = '#dbeafe'
  ctx.lineWidth = 2.4
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-10, -14)
  ctx.lineTo(-13, 0)
  ctx.moveTo(-5, -14)
  ctx.lineTo(-4, 0)
  ctx.moveTo(8, -14)
  ctx.lineTo(11, 0)
  ctx.moveTo(12, -15)
  ctx.lineTo(17, -2)
  ctx.stroke()
  // Antlers
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.moveTo(18, -36)
  ctx.lineTo(15, -46)
  ctx.moveTo(16, -41)
  ctx.lineTo(11, -44)
  ctx.moveTo(19, -36)
  ctx.lineTo(23, -46)
  ctx.moveTo(21, -42)
  ctx.lineTo(26, -44)
  ctx.stroke()
  ctx.restore()
}

function drawGiftBoxes(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  scale: number,
  alpha: number
) {
  if (alpha <= 0.01) return
  ctx.save()
  ctx.globalAlpha = alpha
  const boxes = [
    { dx: -34, dy: -2, w: 22, h: 17, body: '#dc2626', ribbon: '#fde047' },
    { dx: -12, dy: 4, w: 18, h: 14, body: '#2563eb', ribbon: '#f8fafc' },
    { dx: 14, dy: 3, w: 24, h: 18, body: '#16a34a', ribbon: '#facc15' },
    { dx: 36, dy: -1, w: 17, h: 14, body: '#d97706', ribbon: '#fef2f2' },
    { dx: -2, dy: 8, w: 16, h: 12, body: '#db2777', ribbon: '#fef08a' }
  ]
  for (const b of boxes) {
    const x = cx + b.dx * scale - (b.w * scale) / 2
    const y = baseY + b.dy * scale - b.h * scale
    const w = b.w * scale
    const h = b.h * scale
    ctx.fillStyle = b.body
    ctx.fillRect(x, y, w, h)
    // Ribbon cross
    ctx.fillStyle = b.ribbon
    ctx.fillRect(x + w * 0.43, y, w * 0.14, h)
    ctx.fillRect(x, y + h * 0.4, w, h * 0.16)
    // Tiny highlight lid
    ctx.fillStyle = 'rgba(255,255,255,0.18)'
    ctx.fillRect(x, y, w, h * 0.22)
  }
  ctx.restore()
}

// ============================================================================
// 左下角常驻 3D 旋转圣诞树小组件（独立轻量 Canvas，滚动页面始终固定旋转）
// ============================================================================
function DockedChristmasTree({
  onReplay,
  onHide,
  musicOn,
  needsUnlock,
  onToggleMusic,
  getBeatPulse
}: {
  onReplay: () => void
  onHide: () => void
  musicOn: boolean
  needsUnlock: boolean
  onToggleMusic: () => void
  getBeatPulse: () => number
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [hovered, setHovered] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    const W = 156
    const H = 196
    canvas.width = W * dpr
    canvas.height = H * dpr
    ctx.scale(dpr, dpr)

    const sprites = createSprites()
    const particles = buildTreeParticles(360)
    const snow: SnowFlake[] = Array.from({ length: 28 }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      r: 0.9 + Math.random() * 1.6,
      vy: 12 + Math.random() * 18,
      vx: (Math.random() - 0.5) * 8,
      phase: Math.random() * Math.PI * 2
    }))

    let raf = 0
    let last = performance.now()
    let angle = 0

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      angle += dt * 0.72
      const t = now / 1000

      ctx.clearRect(0, 0, W, H)

      const cx = W / 2
      const baseY = H - 24
      const treeH = 132
      const treeW = 120
      const beat = getBeatPulse()

      // 1. Subtle warm circular aura & snow mound under the tree (works on light & dark themes)
      const baseGlow = ctx.createRadialGradient(cx, baseY + 2, 4, cx, baseY + 2, 56)
      baseGlow.addColorStop(0, 'rgba(250, 204, 21, 0.34)')
      baseGlow.addColorStop(0.5, 'rgba(16, 185, 129, 0.16)')
      baseGlow.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = baseGlow
      ctx.beginPath()
      ctx.ellipse(cx, baseY + 2, 56, 16, 0, 0, Math.PI * 2)
      ctx.fill()

      // 2. Soft dark pine silhouette core so the tree pops vividly even on white light-mode pages
      ctx.save()
      const coreGrad = ctx.createLinearGradient(cx, baseY - treeH, cx, baseY)
      coreGrad.addColorStop(0, 'rgba(10, 66, 42, 0.86)')
      coreGrad.addColorStop(0.55, 'rgba(8, 56, 36, 0.90)')
      coreGrad.addColorStop(1, 'rgba(6, 40, 28, 0.92)')
      ctx.fillStyle = coreGrad
      ctx.beginPath()
      ctx.moveTo(cx, baseY - treeH)
      // Organic tiered pine silhouette
      const tiers = 5
      for (let i = 1; i <= tiers; i++) {
        const yTop = baseY - treeH + ((i - 1) / tiers) * treeH
        const yBot = baseY - treeH + (i / tiers) * treeH
        const wBot = (i / tiers) * (treeW * 0.44)
        const wIn = (i / tiers) * (treeW * 0.30)
        ctx.lineTo(cx + wBot, yBot)
        if (i < tiers) ctx.lineTo(cx + wIn, yBot - (yBot - yTop) * 0.16)
      }
      ctx.lineTo(cx - treeW * 0.44, baseY)
      for (let i = tiers - 1; i >= 1; i--) {
        const yTop = baseY - treeH + ((i - 1) / tiers) * treeH
        const yBot = baseY - treeH + (i / tiers) * treeH
        const wBot = (i / tiers) * (treeW * 0.44)
        const wIn = (i / tiers) * (treeW * 0.30)
        ctx.lineTo(cx - wIn, yBot - (yBot - yTop) * 0.16)
        ctx.lineTo(cx - wBot, yBot)
      }
      ctx.closePath()
      ctx.fill()
      // Trunk
      ctx.fillStyle = '#5c3a21'
      ctx.fillRect(cx - 5, baseY - 2, 10, 12)
      ctx.restore()

      // 3. Project & depth-sort 3D tree particles
      const projected = particles.map((p) => {
        const a = p.angle + angle
        const x3 = Math.cos(a) * p.r * treeW
        const z3 = Math.sin(a) * p.r * treeW
        const y3 = baseY - p.h * treeH
        const persp = 260 / (260 - z3)
        return {
          p,
          sx: cx + x3 * persp,
          sy: y3 + z3 * 0.12,
          z: z3,
          scale: persp
        }
      })
      projected.sort((a, b) => a.z - b.z)

      for (const item of projected) {
        const { p, sx, sy, z, scale } = item
        const depthAlpha = 0.45 + 0.55 * ((z + 55) / 110)
        const twinkle = 0.65 + 0.35 * Math.sin(t * p.twinkleSpeed + p.twinklePhase)

        if (p.kind === 'foliage') {
          ctx.fillStyle = p.depthTint
          ctx.globalAlpha = Math.max(0.25, Math.min(0.95, depthAlpha))
          const rad = (p.size * 0.42) * scale
          ctx.beginPath()
          ctx.arc(sx, sy, rad, 0, Math.PI * 2)
          ctx.fill()
        } else {
          const sp = sprites[p.color]
          const beatBoost = p.kind === 'ornament' ? 1 + beat * 0.35 : 1 + beat * 0.16
          const drawSize = p.size * (p.kind === 'ornament' ? 2.1 : 1.75) * scale * twinkle * beatBoost
          ctx.globalAlpha = Math.max(0.35, Math.min(1, depthAlpha * twinkle))
          ctx.drawImage(sp, sx - drawSize / 2, sy - drawSize / 2, drawSize, drawSize)
        }
      }
      ctx.globalAlpha = 1

      // 4. Gift boxes at base
      drawGiftBoxes(ctx, cx, baseY + 6, 0.85, 0.96)

      // 5. Glowing rotating 5-pointed star at treetop (pulses to BGM beat!)
      const starY = baseY - treeH - 4
      const pulse = 1 + 0.1 * Math.sin(t * 4.2) + beat * 0.24
      const haloSize = 44 * pulse
      ctx.drawImage(sprites.gold, cx - haloSize / 2, starY - haloSize / 2, haloSize, haloSize)
      drawFivePointStar(ctx, cx, starY, 10.5 * pulse, 4.5 * pulse, Math.sin(t * 1.4) * 0.16, '#fef08a', '#f59e0b')

      // 6. Gentle drifting snowflakes around the docked tree
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
      for (const fl of snow) {
        fl.y += fl.vy * dt
        fl.x += (fl.vx + Math.sin(t * 1.5 + fl.phase) * 6) * dt
        if (fl.y > H) {
          fl.y = -4
          fl.x = Math.random() * W
        }
        if (fl.x < 0) fl.x = W
        if (fl.x > W) fl.x = 0
        ctx.beginPath()
        ctx.arc(fl.x, fl.y, fl.r, 0, Math.PI * 2)
        ctx.fill()
      }

      raf = requestAnimationFrame(render)
    }

    raf = requestAnimationFrame(render)
    return () => cancelAnimationFrame(raf)
  }, [getBeatPulse])

  return (
    <div
      className='fixed bottom-3 left-3 z-40 select-none sm:bottom-4 sm:left-4'
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className='relative flex flex-col items-center'>
        {hovered && (
          <div className='mb-1 hidden items-center gap-1 rounded-full border border-border/80 bg-background/90 px-2.5 py-0.5 text-[11px] font-medium text-foreground shadow-md backdrop-blur-md sm:flex'>
            <button
              type='button'
              onClick={onReplay}
              className='cursor-pointer border-0 bg-transparent p-0 text-[11px] text-foreground hover:text-primary'
            >
              ✨ 重播圣诞动画
            </button>
            <span className='text-muted-foreground/50'>|</span>
            <button
              type='button'
              onClick={onHide}
              title='收起圣诞树'
              className='cursor-pointer border-0 bg-transparent px-0.5 text-[11px] text-muted-foreground hover:text-foreground'
            >
              ×
            </button>
          </div>
        )}
        <div className='relative'>
          {/* 手机端无 hover，直接给一个极小巧的右上角收起键 */}
          <button
            type='button'
            onClick={onHide}
            aria-label='收起圣诞树'
            title='收起圣诞树'
            className='absolute -top-1 -right-1 z-10 flex size-5 cursor-pointer items-center justify-center rounded-full border border-border/80 bg-background/85 text-[10px] leading-none text-muted-foreground shadow-sm backdrop-blur-sm sm:hidden'
          >
            ×
          </button>
          <button
            type='button'
            onClick={onReplay}
            aria-label='旋转圣诞树（点击重播圣诞开场动画）'
            title='点击重播圣诞开场动画'
            className='group cursor-pointer border-0 bg-transparent p-0 transition-transform duration-300 hover:scale-105'
          >
            <canvas
              ref={canvasRef}
              className='block h-[108px] w-[86px] sm:h-[196px] sm:w-[156px]'
            />
          </button>
        </div>

        {/* 常驻音乐开关键：看文章时随时一键静音/开启 */}
        <button
          type='button'
          onClick={onToggleMusic}
          aria-label={musicOn ? '关闭圣诞背景音乐' : '开启圣诞背景音乐'}
          title={musicOn ? '点击静音圣诞配乐' : '点击开启圣诞配乐'}
          className={`mt-0.5 flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium shadow-sm backdrop-blur-md transition-all hover:scale-105 sm:px-2.5 sm:py-1 sm:text-[11px] ${
            musicOn
              ? 'border-amber-400/50 bg-background/90 text-foreground'
              : 'border-border bg-background/85 text-muted-foreground hover:text-foreground'
          }`}
        >
          <span>{musicOn ? '🔊' : '🔇'}</span>
          <span>{musicOn ? '配乐中' : needsUnlock ? '点此放歌' : '已静音'}</span>
        </button>
      </div>
    </div>
  )
}

// ============================================================================
// 全屏极光圣诞开场动画（与真实高燃圣诞电音 christmas-bass.mp3 精确卡点：29.5s）
//   0.0–3.8s  晶莹风铃前奏 + 流星划过
//   3.8–7.8s  电音 Build-up 爬升：冰蓝粒子树 → 螺旋星系加速聚能
//   8.0s      🔥 重低音 Drop：超新星爆发 + 银蓝星光树 + 节奏烟花（8/10/12/14s）
//   15.0–21.8s 电音主旋律铺垫：星云变换 + 璀璨五角星划过夜空直奔树顶
//   22.0–29.5s 🔥 人声高潮合唱 Drop：红绿金盛装大圣诞树现身 + 双侧礼花 + 实时低音爆闪
// ============================================================================
const INTRO_DURATION = 29.5

function FullscreenChristmasIntro({
  onFinish,
  musicOn,
  needsUnlock,
  onToggleMusic,
  getAudioIntroTime,
  getBeatPulse
}: {
  onFinish: () => void
  musicOn: boolean
  needsUnlock: boolean
  onToggleMusic: () => void
  getAudioIntroTime: () => number | null
  getBeatPulse: () => number
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [fading, setFading] = useState(false)
  const doneRef = useRef(false)

  const triggerFinish = useCallback(() => {
    if (doneRef.current) return
    doneRef.current = true
    setFading(true)
    window.setTimeout(onFinish, 750)
  }, [onFinish])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') triggerFinish()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [triggerFinish])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let W = window.innerWidth
    let H = window.innerHeight
    const resize = () => {
      const mobile = window.innerWidth < 640
      const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2)
      W = canvas.clientWidth || window.innerWidth
      H = canvas.clientHeight || window.innerHeight
      canvas.width = W * dpr
      canvas.height = H * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    const sprites = createSprites()
    const particles = buildTreeParticles(window.innerWidth < 640 ? 700 : 1050)
    const stars: SkyStar[] = Array.from({ length: 180 }, () => ({
      x: Math.random(),
      y: Math.random() * 0.78,
      r: 0.6 + Math.random() * 1.5,
      phase: Math.random() * Math.PI * 2,
      speed: 1 + Math.random() * 2.5
    }))
    const snow: SnowFlake[] = Array.from({ length: 90 }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      r: 1 + Math.random() * 2.2,
      vy: 18 + Math.random() * 34,
      vx: (Math.random() - 0.5) * 14,
      phase: Math.random() * Math.PI * 2
    }))

    const fireworks: FireworkParticle[] = []
    const launchedFireworks = new Set<number>()
    const spawnFirework = (fx: number, fy: number, palette: SpriteKey[]) => {
      const count = 68
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.15
        const spd = 55 + Math.random() * 145
        fireworks.push({
          x: fx,
          y: fy,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 20,
          life: 0,
          maxLife: 1.15 + Math.random() * 0.65,
          color: palette[i % palette.length],
          size: 4 + Math.random() * 4.5
        })
      }
    }

    const startTime = performance.now()
    let last = startTime
    let smoothT = 0
    let smoothRot = 0
    let raf = 0

    const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
    const easeOutCubic = (v: number) => 1 - Math.pow(1 - clamp01(v), 3)
    const easeInOut = (v: number) => {
      const x = clamp01(v)
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
    }

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      // Advance visual clock smoothly at native 60/120fps via high-res dt,
      // and gently drift-correct to audio.currentTime (avoiding browser 15Hz audio.currentTime stutter!)
      smoothT += dt
      const audioT = getAudioIntroTime()
      if (audioT !== null) {
        const drift = audioT - smoothT
        if (Math.abs(drift) > 0.6) {
          smoothT = audioT
        } else if (Math.abs(drift) > 0.04) {
          smoothT += drift * 0.1
        }
      }
      const t = smoothT
      const beat = getBeatPulse()

      if (t >= INTRO_DURATION) {
        triggerFinish()
      }

      // ---- 1. Deep Midnight Aurora Sky ----
      const skyGrad = ctx.createLinearGradient(0, 0, 0, H)
      skyGrad.addColorStop(0, '#020617')
      skyGrad.addColorStop(0.55, '#071738')
      skyGrad.addColorStop(0.82, '#0c275a')
      skyGrad.addColorStop(1, '#041026')
      ctx.fillStyle = skyGrad
      ctx.fillRect(0, 0, W, H)

      // ---- 2. Flowing Northern Lights Aurora Curtains ----
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      for (let band = 0; band < 3; band++) {
        ctx.beginPath()
        const baseY = H * (0.18 + band * 0.1)
        ctx.moveTo(0, baseY)
        for (let x = 0; x <= W; x += 40) {
          const wave =
            Math.sin(x * 0.004 + t * (0.45 + band * 0.15) + band * 2.1) * 42 +
            Math.cos(x * 0.009 - t * 0.3 + band) * 20
          ctx.lineTo(x, baseY + wave)
        }
        ctx.lineTo(W, 0)
        ctx.lineTo(0, 0)
        ctx.closePath()
        const ag = ctx.createLinearGradient(0, 0, 0, baseY + 80)
        if (band === 0) {
          ag.addColorStop(0, 'rgba(16, 185, 129, 0.02)')
          ag.addColorStop(0.65, 'rgba(20, 241, 149, 0.14)')
          ag.addColorStop(1, 'rgba(56, 189, 248, 0.02)')
        } else if (band === 1) {
          ag.addColorStop(0, 'rgba(56, 189, 248, 0.02)')
          ag.addColorStop(0.6, 'rgba(59, 130, 246, 0.15)')
          ag.addColorStop(1, 'rgba(99, 102, 241, 0.02)')
        } else {
          ag.addColorStop(0, 'rgba(139, 92, 246, 0.01)')
          ag.addColorStop(0.7, 'rgba(99, 102, 241, 0.11)')
          ag.addColorStop(1, 'rgba(14, 165, 233, 0.01)')
        }
        ctx.fillStyle = ag
        ctx.fill()
      }
      ctx.restore()

      // ---- 3. Twinkling Background Stars ----
      for (const s of stars) {
        const a = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase))
        ctx.fillStyle = `rgba(226, 242, 255, ${a.toFixed(2)})`
        ctx.beginPath()
        ctx.arc(s.x * W, s.y * H, s.r, 0, Math.PI * 2)
        ctx.fill()
      }

      // ---- 4. Snowy Horizon & Luminous Reindeer Silhouettes (responsive for mobile portrait) ----
      const isMobile = W < 640
      const horizonY = isMobile ? H * 0.79 : H * 0.82
      const lakeGrad = ctx.createLinearGradient(0, horizonY, 0, H)
      lakeGrad.addColorStop(0, 'rgba(30, 64, 130, 0.45)')
      lakeGrad.addColorStop(0.4, 'rgba(15, 34, 78, 0.75)')
      lakeGrad.addColorStop(1, 'rgba(5, 14, 34, 0.95)')
      ctx.fillStyle = lakeGrad
      ctx.fillRect(0, horizonY, W, H - horizonY)

      // Soft horizon shimmer line
      const horGlow = ctx.createLinearGradient(0, horizonY - 2, 0, horizonY + 18)
      horGlow.addColorStop(0, 'rgba(147, 197, 253, 0.35)')
      horGlow.addColorStop(1, 'rgba(147, 197, 253, 0)')
      ctx.fillStyle = horGlow
      ctx.fillRect(0, horizonY - 2, W, 20)

      // Left & right luminous reindeer (framed neatly on both mobile & desktop)
      const deerScale = isMobile ? Math.max(0.48, W / 720) : Math.min(1.15, Math.max(0.7, W / 1100))
      drawDeerSilhouette(ctx, W * (isMobile ? 0.12 : 0.15), horizonY + 12, deerScale, false, 0.82)
      drawDeerSilhouette(ctx, W * (isMobile ? 0.88 : 0.84), horizonY + 14, deerScale * 0.9, true, 0.75)

      // Center coordinates & golden Christmas-tree aspect ratio on mobile portrait vs desktop
      const cx = W * 0.5
      const treeW = isMobile ? Math.min(W * 0.88, 340) : Math.min(W * 0.42, 390)
      const treeH = isMobile ? Math.min(H * 0.48, treeW * 1.18) : Math.min(H * 0.58, 430)
      const baseY = horizonY + 10
      const particleMobileScale = isMobile ? 0.78 : 1.0

      // ---- Phase 1 (0.0s - 3.6s): Opening "Merry Christmas" + Shooting Comet ----
      if (t < 3.6) {
        const titleAlpha = t < 2.3 ? clamp01(t / 0.6) : clamp01(1 - (t - 2.3) / 1.0)
        if (titleAlpha > 0.01) {
          ctx.save()
          ctx.globalAlpha = titleAlpha
          ctx.textAlign = 'center'
          ctx.shadowColor = 'rgba(147, 197, 253, 0.85)'
          ctx.shadowBlur = 24
          ctx.fillStyle = '#f8fafc'
          ctx.font = `italic 600 ${Math.round(Math.min(64, W * 0.09))}px Georgia, "Times New Roman", serif`
          ctx.fillText('Merry Christmas', cx, H * 0.43)
          ctx.font = `400 ${Math.round(Math.min(18, W * 0.035))}px system-ui, sans-serif`
          ctx.fillStyle = '#bae6fd'
          ctx.fillText('岁岁常欢愉 · 万事皆胜意', cx, H * 0.43 + 44)
          ctx.restore()
        }
      }

      // Shooting comet: launches at 1.8s (chime tail), impacts center RIGHT at 3.8s (build-up starts)!
      if (t >= 1.8 && t <= 4.0) {
        const p = easeInOut((t - 1.8) / 2.0)
        const cometX = W * 0.14 + (cx - W * 0.14) * p
        const cometY = H * 0.22 + (baseY - treeH * 0.45 - H * 0.22) * p - Math.sin(p * Math.PI) * 65
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        for (let k = 0; k < 20; k++) {
          const tp = Math.max(0, p - k * 0.016)
          const tx = W * 0.14 + (cx - W * 0.14) * tp
          const ty = H * 0.22 + (baseY - treeH * 0.45 - H * 0.22) * tp - Math.sin(tp * Math.PI) * 65
          const s = (1 - k / 20) * 36
          ctx.globalAlpha = (1 - k / 20) * 0.8
          ctx.drawImage(sprites.ice, tx - s / 2, ty - s / 2, s, s)
        }
        ctx.globalAlpha = 1
        ctx.drawImage(sprites.white, cometX - 38, cometY - 38, 76, 76)
        ctx.restore()
      }

      // ---- Phases 2-6: 3D Particle Choreography locked to christmas-bass.mp3 drops ----
      if (t >= 3.8) {
        // 3.8s - 5.6s:  Ice-Blue Crystal Tree erupts on build-up start
        // 5.6s - 8.0s:  Spiral Galaxy Vortex accelerates into MASSIVE 8.0s EDM DROP (Supernova!)
        // 8.0s - 15.0s: Silver-Blue Starlight Tree + Bass-Reactive Fireworks (8, 10, 12, 14s)
        // 15.0s - 22.0s: Nebula Swirl + Sweeping 5-Pointed Star landing RIGHT on 22.0s VOCAL CHORUS!
        // 22.0s - 29.5s: Grand Festive Colorful 3D Christmas Tree Reveal + Twin Fireworks (22, 24, 26s)
        const assemble = easeOutCubic((t - 3.8) / 1.2)
        const toGalaxy =
          t < 5.6 ? 0 : t < 6.8 ? easeInOut((t - 5.6) / 1.2) : t < 7.9 ? 1 : t < 8.7 ? 1 - easeInOut((t - 7.9) / 0.8) : 0
        const toNebula =
          t < 15.2 ? 0 : t < 16.6 ? easeInOut((t - 15.2) / 1.4) : t < 20.6 ? 1 : t < 21.9 ? 1 - easeInOut((t - 20.6) / 1.3) : 0
        const galaxyWeight = Math.max(toGalaxy, toNebula)

        const festiveMix = t < 21.7 ? 0 : easeInOut((t - 21.7) / 0.8)
        const spinSpeed = 0.82 + galaxyWeight * 1.55
        smoothRot += dt * spinSpeed
        const rot = smoothRot

        // Glowing snow-lake ripple rings under tree
        if (galaxyWeight < 0.7) {
          const ringAlpha = (1 - galaxyWeight) * assemble * 0.65
          ctx.save()
          ctx.globalCompositeOperation = 'lighter'
          for (let ring = 0; ring < 3; ring++) {
            const rr = (treeW * 0.35 + ring * 26 + ((t * 24) % 26))
            ctx.strokeStyle =
              festiveMix > 0.5
                ? `rgba(253, 224, 71, ${(ringAlpha * (0.45 - ring * 0.12)).toFixed(2)})`
                : `rgba(147, 210, 255, ${(ringAlpha * (0.5 - ring * 0.14)).toFixed(2)})`
            ctx.lineWidth = 1.6
            ctx.beginPath()
            ctx.ellipse(cx, baseY + 2, rr, rr * 0.22, 0, 0, Math.PI * 2)
            ctx.stroke()
          }
          ctx.restore()
        }

        // Lush dark-emerald pine silhouette fades in during Grand Festive Tree reveal
        if (festiveMix > 0.15) {
          ctx.save()
          ctx.globalAlpha = festiveMix * 0.88
          const cg = ctx.createLinearGradient(cx, baseY - treeH, cx, baseY)
          cg.addColorStop(0, '#0a4a2e')
          cg.addColorStop(0.5, '#0c3f29')
          cg.addColorStop(1, '#072b1c')
          ctx.fillStyle = cg
          ctx.beginPath()
          ctx.moveTo(cx, baseY - treeH)
          const tiers = 6
          for (let i = 1; i <= tiers; i++) {
            const yTop = baseY - treeH + ((i - 1) / tiers) * treeH
            const yBot = baseY - treeH + (i / tiers) * treeH
            const wBot = (i / tiers) * (treeW * 0.46)
            const wIn = (i / tiers) * (treeW * 0.31)
            ctx.lineTo(cx + wBot, yBot)
            if (i < tiers) ctx.lineTo(cx + wIn, yBot - (yBot - yTop) * 0.18)
          }
          ctx.lineTo(cx - treeW * 0.46, baseY)
          for (let i = tiers - 1; i >= 1; i--) {
            const yTop = baseY - treeH + ((i - 1) / tiers) * treeH
            const yBot = baseY - treeH + (i / tiers) * treeH
            const wBot = (i / tiers) * (treeW * 0.46)
            const wIn = (i / tiers) * (treeW * 0.31)
            ctx.lineTo(cx - wIn, yBot - (yBot - yTop) * 0.18)
            ctx.lineTo(cx - wBot, yBot)
          }
          ctx.closePath()
          ctx.fill()
          ctx.restore()
        }

        // Render all 1,350 3D particles
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        const galCenterY = H * 0.46
        const galRadius = Math.min(W, H) * 0.42

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i]

          // Tree position
          const aTree = p.angle + rot
          const tx = Math.cos(aTree) * p.r * treeW * assemble
          const tz = Math.sin(aTree) * p.r * treeW * assemble
          const ty = baseY - p.h * treeH * assemble

          // Spiral galaxy position
          const aGal = p.galAngle + rot * 1.15
          const gx = Math.cos(aGal) * p.galR * galRadius
          const gz = Math.sin(aGal) * p.galR * galRadius
          const gy = galCenterY + p.galY * galRadius + gz * 0.28

          // Interpolate between tree & galaxy
          const x3 = tx + (gx - tx) * galaxyWeight
          const y3 = ty + (gy - ty) * galaxyWeight
          const z3 = tz + (gz - tz) * galaxyWeight

          const persp = 520 / (520 - z3)
          const sx = cx + x3 * persp
          const sy = y3 + z3 * 0.08
          const twinkle = 0.62 + 0.38 * Math.sin(t * p.twinkleSpeed + p.twinklePhase)

          // Choose sprite color: ice-blue early -> festive colorful later
          let spriteKey: SpriteKey = p.iceColor
          if (festiveMix > 0.35) {
            spriteKey = p.color
          } else if (galaxyWeight > 0.5 && i % 5 === 0) {
            spriteKey = 'purple'
          }

          const beatBoost = p.kind === 'ornament' ? 1 + beat * 0.42 : 1 + beat * 0.18
          const baseSize = p.size * (festiveMix > 0.4 && p.kind === 'ornament' ? 2.5 : 1.95) * beatBoost * particleMobileScale
          const drawSize = baseSize * persp * twinkle
          ctx.globalAlpha = clamp01((0.35 + 0.65 * ((z3 + 220) / 440)) * twinkle * assemble)
          ctx.drawImage(sprites[spriteKey], sx - drawSize / 2, sy - drawSize / 2, drawSize, drawSize)
        }
        ctx.restore()

        // ---- Supernova Core Flash & Radial Warp Beams peaking RIGHT on 8.0s EDM DROP ----
        if (t >= 7.1 && t <= 8.9) {
          const burst = Math.sin(clamp01((t - 7.1) / 1.8) * Math.PI)
          ctx.save()
          ctx.globalCompositeOperation = 'lighter'
          const coreR = 95 + burst * 280
          const sg = ctx.createRadialGradient(cx, galCenterY, 0, cx, galCenterY, coreR)
          sg.addColorStop(0, `rgba(255,255,255,${(burst * 0.98).toFixed(2)})`)
          sg.addColorStop(0.25, `rgba(196,181,253,${(burst * 0.78).toFixed(2)})`)
          sg.addColorStop(0.6, `rgba(56,189,248,${(burst * 0.38).toFixed(2)})`)
          sg.addColorStop(1, 'rgba(0,0,0,0)')
          ctx.fillStyle = sg
          ctx.fillRect(0, 0, W, H)

          // Radial warp star streaks
          ctx.strokeStyle = `rgba(224, 242, 254, ${(burst * 0.62).toFixed(2)})`
          ctx.lineWidth = 1.7
          for (let r = 0; r < 40; r++) {
            const ang = (r / 40) * Math.PI * 2 + t * 0.25
            const r1 = 35 + burst * 45
            const r2 = 130 + burst * Math.max(W, H) * 0.48
            ctx.beginPath()
            ctx.moveTo(cx + Math.cos(ang) * r1, galCenterY + Math.sin(ang) * r1)
            ctx.lineTo(cx + Math.cos(ang) * r2, galCenterY + Math.sin(ang) * r2)
            ctx.stroke()
          }
          ctx.restore()
        }

        // ---- Beat-Synced Fireworks locked to real EDM Drop (8s) & Vocal Chorus (22s) ----
        const fwSchedule: [number, number, number, SpriteKey[]][] = [
          [8.0, W * 0.24, H * 0.25, ['ice', 'white', 'cyan']],
          [8.0, W * 0.76, H * 0.25, ['gold', 'white', 'ice']],
          [10.0, W * 0.22, H * 0.34, ['gold', 'cyan', 'white']],
          [12.0, W * 0.78, H * 0.32, ['ice', 'purple', 'white']],
          [14.0, W * 0.26, H * 0.28, ['cyan', 'white', 'gold']],
          [22.0, W * 0.24, H * 0.24, ['gold', 'red', 'white']],
          [22.0, W * 0.76, H * 0.24, ['gold', 'green', 'white']],
          [24.0, W * 0.26, H * 0.33, ['red', 'gold', 'pink']],
          [26.0, W * 0.74, H * 0.33, ['gold', 'cyan', 'white']],
          [27.5, W * 0.22, H * 0.22, ['gold', 'red', 'cyan']],
          [27.5, W * 0.78, H * 0.22, ['gold', 'pink', 'white']]
        ]
        fwSchedule.forEach(([time, fx, fy, pal], idx) => {
          if (t >= time && !launchedFireworks.has(idx)) {
            launchedFireworks.add(idx)
            spawnFirework(fx, fy, pal)
          }
        })

        // ---- Sweeping Glowing 5-Pointed Star (18.5s -> lands at treetop RIGHT on 22.0s Chorus!) ----
        if (t >= 18.5 && t <= 22.0) {
          const sp = easeInOut((t - 18.5) / 3.5)
          const sx = W * 0.22 + (cx - W * 0.22) * sp
          const sy = H * 0.54 + (baseY - treeH - 8 - H * 0.54) * sp - Math.sin(sp * Math.PI) * H * 0.24
          const sAlpha = Math.sin(sp * Math.PI * 0.94)
          ctx.save()
          ctx.globalCompositeOperation = 'lighter'
          ctx.globalAlpha = sAlpha
          ctx.drawImage(sprites.gold, sx - 68, sy - 68, 136, 136)
          drawFivePointStar(ctx, sx, sy, 34, 14, t * 2.4, 'rgba(254, 249, 195, 0.95)', '#fde047')
          ctx.restore()
        }

        // ---- Treetop Crown Star (pulses live to real MP3 sub-bass!) ----
        if (galaxyWeight < 0.35 && t >= 4.2) {
          const starAlpha = (1 - galaxyWeight / 0.35) * clamp01((t - 4.2) / 0.6)
          const pulse = 1 + 0.08 * Math.sin(t * 4.5) + beat * 0.38
          const starY = baseY - treeH - 8
          ctx.save()
          ctx.globalCompositeOperation = 'lighter'
          ctx.globalAlpha = starAlpha
          const glowSz = (festiveMix > 0.4 ? 124 : 98) * pulse
          ctx.drawImage(
            festiveMix > 0.4 ? sprites.gold : sprites.white,
            cx - glowSz / 2,
            starY - glowSz / 2,
            glowSz,
            glowSz
          )
          drawFivePointStar(
            ctx,
            cx,
            starY,
            19 * pulse,
            8 * pulse,
            Math.sin(t * 1.2) * 0.14,
            festiveMix > 0.4 ? '#fef08a' : '#ffffff',
            festiveMix > 0.4 ? '#f59e0b' : '#bae6fd'
          )
          ctx.restore()
        }

        // ---- Gift Boxes & Grand Finale Greeting (RIGHT on 22.0s Chorus Drop!) ----
        if (festiveMix > 0.2) {
          drawGiftBoxes(ctx, cx, baseY + 6, Math.min(1.45, Math.max(0.8, treeW / 245)), festiveMix)
        }
        if (t >= 22.0) {
          const ga = clamp01((t - 22.0) / 0.7)
          ctx.save()
          ctx.globalAlpha = ga
          const isWide = W >= 768
          ctx.textAlign = isWide ? 'left' : 'center'
          const tx = isWide ? W * 0.1 : cx
          // On mobile, place greeting safely below top-right controls and cleanly above the treetop star
          const ty = isWide ? H * 0.42 : Math.max(96, Math.min(H * 0.16, baseY - treeH - 96))
          ctx.shadowColor = 'rgba(253, 224, 71, 0.7)'
          ctx.shadowBlur = 18
          ctx.fillStyle = '#fefce8'
          const titlePx = isWide ? Math.round(Math.min(54, W * 0.065)) : Math.round(Math.min(36, W * 0.095))
          ctx.font = `italic 600 ${titlePx}px Georgia, "Times New Roman", serif`
          if (isWide) {
            ctx.fillText('Merry', tx, ty)
            ctx.fillText('Christmas', tx, ty + Math.round(titlePx * 1.1))
            ctx.font = `400 16px system-ui, sans-serif`
            ctx.fillStyle = '#fde68a'
            ctx.fillText('欢迎来到清欢的博客 · 圣诞快乐', tx, ty + Math.round(titlePx * 1.85))
          } else {
            ctx.fillText('Merry Christmas', tx, ty)
            ctx.font = `400 13px system-ui, sans-serif`
            ctx.fillStyle = '#fde68a'
            ctx.fillText('欢迎来到清欢的博客 · 圣诞快乐', tx, ty + 28)
          }
          ctx.restore()
        }
      }

      // ---- Update & Draw Fireworks ----
      if (fireworks.length > 0) {
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        for (let i = fireworks.length - 1; i >= 0; i--) {
          const f = fireworks[i]
          f.life += dt
          if (f.life >= f.maxLife) {
            fireworks.splice(i, 1)
            continue
          }
          f.x += f.vx * dt
          f.y += f.vy * dt
          f.vx *= 0.985
          f.vy = f.vy * 0.985 + 68 * dt
          const alpha = 1 - f.life / f.maxLife
          const sz = f.size * (0.6 + alpha * 1.4)
          ctx.globalAlpha = alpha
          ctx.drawImage(sprites[f.color], f.x - sz / 2, f.y - sz / 2, sz, sz)
        }
        ctx.restore()
      }

      // ---- Foreground Falling Snowflakes ----
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)'
      for (const fl of snow) {
        fl.y += fl.vy * dt
        fl.x += (fl.vx + Math.sin(t * 1.2 + fl.phase) * 10) * dt
        if (fl.y > H) {
          fl.y = -4
          fl.x = Math.random() * W
        }
        if (fl.x < 0) fl.x = W
        if (fl.x > W) fl.x = 0
        ctx.beginPath()
        ctx.arc(fl.x, fl.y, fl.r, 0, Math.PI * 2)
        ctx.fill()
      }

      raf = requestAnimationFrame(render)
    }

    raf = requestAnimationFrame(render)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
    }
  }, [triggerFinish, getAudioIntroTime, getBeatPulse])

  return (
    <div
      className={`fixed inset-0 z-[100] h-[100dvh] w-full overflow-hidden bg-[#020617] transition-opacity duration-700 ${
        fading ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      <canvas ref={canvasRef} className='block h-full w-full' />

      {/* Top-right Music Toggle + Skip / Enter Blog controls (safe-area friendly on mobile) */}
      <div className='fixed top-3 right-3 z-[101] flex items-center gap-1.5 pt-[env(safe-area-inset-top)] sm:top-6 sm:right-6 sm:gap-2'>
        <button
          type='button'
          data-music-toggle='true'
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onToggleMusic}
          aria-label={musicOn ? '静音圣诞配乐' : '开启圣诞配乐'}
          className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium backdrop-blur-md transition-all sm:px-3.5 sm:py-1.5 sm:text-xs ${
            musicOn
              ? 'border-amber-300/55 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30'
              : 'border-amber-300/50 bg-slate-900/70 text-amber-200 hover:bg-slate-800/85'
          }`}
        >
          {musicOn ? '🔊 配乐开' : needsUnlock ? '🔇 点此开音' : '🔇 已静音'}
        </button>
        <button
          type='button'
          onPointerDown={(e) => e.stopPropagation()}
          onClick={triggerFinish}
          className='cursor-pointer rounded-full border border-white/25 bg-slate-900/55 px-3 py-1 text-[11px] font-medium text-sky-100 backdrop-blur-md transition-all hover:border-amber-300/60 hover:bg-slate-800/80 hover:text-amber-200 sm:px-4 sm:py-1.5 sm:text-xs'
        >
          跳过 · 进博客 →
        </button>
      </div>

      {/* Subtle bottom prompt when browser autoplay policy awaits first tap */}
      {needsUnlock && !musicOn && (
        <div className='pointer-events-none fixed inset-x-0 bottom-6 z-[101] flex justify-center px-4 pb-[env(safe-area-inset-bottom)]'>
          <div className='animate-pulse rounded-full border border-amber-300/45 bg-slate-950/70 px-4 py-1.5 text-xs font-medium text-amber-200 shadow-lg backdrop-blur-md'>
            🔊 轻点屏幕任意处，立即开启高燃圣诞配乐
          </div>
        </div>
      )}
    </div>
  )
}

// ============================================================================
// 主入口组件：首次进入播放全屏动画 + 配乐，结束后常驻左下角旋转圣诞树并继续配乐
// ============================================================================
export default function ChristmasTreeExperience() {
  const [mode, setMode] = useState<'idle' | 'intro' | 'docked' | 'minimized'>('idle')
  const [muted, setMuted] = useState<boolean>(false)
  const [musicOn, setMusicOn] = useState<boolean>(false)
  const [needsUnlock, setNeedsUnlock] = useState<boolean>(false)
  const engineRef = useRef<ChristmasBgmEngine | null>(null)

  const getEngine = useCallback(() => {
    if (!engineRef.current) {
      engineRef.current = new ChristmasBgmEngine()
    }
    return engineRef.current
  }, [])

  // Initialize mode: only auto-start music when entering the full-screen intro
  useEffect(() => {
    let seen = false
    try {
      seen = Boolean(window.sessionStorage.getItem(SESSION_KEY))
    } catch {
      seen = false
    }

    if (seen) {
      // 已经看过开场动画、正在逛文章：默认安静不打扰，保持静音状态
      setMode('docked')
      setMusicOn(false)
      setNeedsUnlock(false)
    } else {
      // 首次进站看开场动画：默认自动开启配乐
      setMode('intro')
      setMuted(false)
      const eng = getEngine()
      eng.start(true).then((ok) => {
        if (ok) {
          setMusicOn(true)
          setNeedsUnlock(false)
        } else {
          setMusicOn(false)
          setNeedsUnlock(true)
        }
      })
    }

    return () => {
      engineRef.current?.dispose()
      engineRef.current = null
    }
  }, [getEngine])

  // Only auto-unlock audio on first gesture while in the intro screen (ignore clicks on toggle/skip buttons)
  useEffect(() => {
    if (mode !== 'intro' || muted || !needsUnlock) return
    const unlock = (e: Event) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('[data-music-toggle]')) return
      const eng = getEngine()
      eng.start(true).then((ok) => {
        if (ok) {
          eng.resetIntroClock()
          setMusicOn(true)
          setNeedsUnlock(false)
        }
      })
    }
    window.addEventListener('pointerdown', unlock, { once: true })
    window.addEventListener('keydown', unlock, { once: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [mode, muted, needsUnlock, getEngine])

  const toggleMusic = useCallback(() => {
    const eng = getEngine()
    if (musicOn) {
      eng.stop()
      setMusicOn(false)
      setMuted(true)
      setNeedsUnlock(false)
    } else {
      setMuted(false)
      const reset = mode === 'intro' && needsUnlock
      eng.start(reset).then((ok) => {
        if (ok && reset) eng.resetIntroClock()
        setMusicOn(ok)
        setNeedsUnlock(!ok)
      })
    }
  }, [musicOn, mode, needsUnlock, getEngine])

  // 动画播放完毕（或点击跳过）进入博客阅读时：自动淡出关闭配乐
  const finishIntro = useCallback(() => {
    try {
      window.sessionStorage.setItem(SESSION_KEY, '1')
    } catch {
      // ignore storage restrictions
    }
    engineRef.current?.stop()
    setMusicOn(false)
    setNeedsUnlock(false)
    setMode('docked')
  }, [])

  const getBeatPulse = useCallback(() => {
    return engineRef.current ? engineRef.current.getBeatPulse() : 0
  }, [])

  const getAudioIntroTime = useCallback(() => {
    return engineRef.current ? engineRef.current.getAudioIntroTime() : null
  }, [])

  if (mode === 'idle') return null

  if (mode === 'intro') {
    return (
      <FullscreenChristmasIntro
        onFinish={finishIntro}
        musicOn={musicOn}
        needsUnlock={needsUnlock}
        onToggleMusic={toggleMusic}
        getAudioIntroTime={getAudioIntroTime}
        getBeatPulse={getBeatPulse}
      />
    )
  }

  if (mode === 'minimized') {
    return (
      <div className='fixed bottom-4 left-4 z-40 flex items-center gap-1.5'>
        <button
          type='button'
          onClick={() => setMode('docked')}
          title='展开旋转圣诞树'
          className='flex size-10 cursor-pointer items-center justify-center rounded-full border border-border bg-background/90 text-lg shadow-md backdrop-blur-md transition-transform hover:scale-110'
        >
          🎄
        </button>
        <button
          type='button'
          onClick={toggleMusic}
          title={musicOn ? '关闭圣诞配乐' : '开启圣诞配乐'}
          className='flex size-9 cursor-pointer items-center justify-center rounded-full border border-border bg-background/90 text-sm shadow-md backdrop-blur-md transition-transform hover:scale-110'
        >
          {musicOn ? '🔊' : '🔇'}
        </button>
      </div>
    )
  }

  return (
    <DockedChristmasTree
      onReplay={() => {
        // 点击左下角圣诞树重播：强制自动开启音乐，并从第 0 拍音画同步启动
        setMuted(false)
        const eng = getEngine()
        eng.start(true).then((ok) => {
          if (ok) {
            eng.resetIntroClock()
            setMusicOn(true)
            setNeedsUnlock(false)
          }
        })
        setMode('intro')
      }}
      onHide={() => setMode('minimized')}
      musicOn={musicOn}
      needsUnlock={needsUnlock}
      onToggleMusic={toggleMusic}
      getBeatPulse={getBeatPulse}
    />
  )
}
