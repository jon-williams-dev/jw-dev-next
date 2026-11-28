import { useEffect, useRef } from 'react'

// Snow falling over whatever it's put in (a positioned parent), from November to February: fine
// flakes far off, bigger ones nearer, a few big ones close up, and a drift building up along the
// bottom. A canvas that clicks pass through. It stops while it's out
// of view or the tab is hidden, and doesn't run at all for people who ask for less motion.

const isWinter = (date = new Date()) => [10, 11, 0, 1].includes(date.getMonth())

const AREA_PER_FLAKE = 1500 // px² of canvas per flake
const MAX_FLAKES = 1100
const DRIFT_HEIGHT = 22 // px the drift grows to...
const DRIFT_SECONDS = 25 // ...over this long

// Far flakes are small, faint and slow; nearer ones bigger, brighter and faster.
const LAYERS = [
  { share: 0.55, r: [0.6, 1.4], fall: [14, 26], alpha: [0.35, 0.6] }, // far
  { share: 0.4, r: [1.5, 3.2], fall: [30, 55], alpha: [0.6, 0.9] }, // near
  { share: 0.05, r: [3.5, 5], fall: [55, 75], alpha: [0.8, 1] }, // close up
]

const between = ([a, b]) => a + Math.random() * (b - a)

function flake(width, height, anywhere) {
  let pick = Math.random()
  const layer = LAYERS.find((l) => (pick -= l.share) < 0) || LAYERS[0]
  const r = between(layer.r)
  return {
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : -r * 2,
    r,
    fall: between(layer.fall), // px a second
    sway: 6 + Math.random() * 22, // px either side
    phase: Math.random() * Math.PI * 2,
    speed: 0.3 + Math.random() * 0.7, // sways a second
    alpha: between(layer.alpha),
  }
}

export default function Snow() {
  const ref = useRef(null)

  useEffect(() => {
    if (!isWinter() || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const canvas = ref.current
    const ctx = canvas.getContext('2d')
    let width = 0, height = 0, flakes = [], frame = null, last = null, inView = true, snowed = 0
    // The drift's bumps: a few gentle waves at random, so it doesn't look ruled.
    const waves = [0, 1, 2].map((i) => ({ length: 90 + i * 70 + Math.random() * 60, phase: Math.random() * Math.PI * 2, height: 0.5 - i * 0.12 }))

    const resize = () => {
      const dpr = window.devicePixelRatio || 1
      width = canvas.clientWidth
      height = canvas.clientHeight
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const count = Math.min(MAX_FLAKES, Math.round((width * height) / AREA_PER_FLAKE))
      flakes = flakes.slice(0, count)
      while (flakes.length < count) flakes.push(flake(width, height, true))
    }

    const drawDrift = () => {
      const top = Math.min(snowed / DRIFT_SECONDS, 1) * DRIFT_HEIGHT
      if (top < 0.5) return
      const surface = (x) => height - top * (0.7 + waves.reduce((sum, w) => sum + w.height * Math.sin(x / w.length + w.phase), 0) * 0.6)
      ctx.globalAlpha = 0.95
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      ctx.moveTo(0, height)
      for (let x = 0; x <= width; x += 8) ctx.lineTo(x, surface(x))
      ctx.lineTo(width, height)
      ctx.closePath()
      ctx.fill()
    }

    const draw = (now) => {
      const dt = last === null ? 0 : Math.min((now - last) / 1000, 0.1) // seconds, capped after a pause
      last = now
      snowed += dt
      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = '#fff'
      for (const f of flakes) {
        f.y += f.fall * dt
        f.phase += f.speed * dt * Math.PI * 2
        if (f.y > height + f.r * 2) Object.assign(f, flake(width, height, false))
        const x = (f.x + Math.sin(f.phase) * f.sway + width) % width
        ctx.globalAlpha = f.alpha
        ctx.beginPath()
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2)
        ctx.fill()
      }
      drawDrift()
      frame = requestAnimationFrame(draw)
    }

    const start = () => {
      if (frame === null && inView && !document.hidden) {
        last = null
        frame = requestAnimationFrame(draw)
      }
    }
    const stop = () => {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
    }
    const onVisibility = () => (document.hidden ? stop() : start())

    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      inView ? start() : stop()
    })
    const sized = new ResizeObserver(resize)

    resize()
    sized.observe(canvas)
    observer.observe(canvas)
    document.addEventListener('visibilitychange', onVisibility)
    start()
    return () => {
      stop()
      sized.disconnect()
      observer.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return <canvas ref={ref} aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
}
