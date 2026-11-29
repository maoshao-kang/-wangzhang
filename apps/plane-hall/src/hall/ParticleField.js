// 学习点：展厅不用按钮选中，而是用全屏粒子做「聚焦 → 蓄力 → 确认」的反馈。
// 粒子平时贴着页面四周漂浮；手掌 / 鼠标指向哪里，它们就向哪里汇聚；
// 握拳时收束成金色蓄力环，选中时爆散。纯 Canvas 2D，设备本地运行。
const TAU = Math.PI * 2

function clamp(n, a, b) {
  return Math.min(b, Math.max(a, n))
}

function makeSprite(color) {
  const c = document.createElement('canvas')
  c.width = 48
  c.height = 48
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(24, 24, 0, 24, 24, 23)
  g.addColorStop(0, 'rgba(255, 255, 255, 1)')
  g.addColorStop(0.25, color)
  g.addColorStop(0.62, color.replace(/[\d.]+\)$/, '0.16)'))
  g.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 48, 48)
  return c
}

export default class ParticleField {
  constructor(canvas, options = {}) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.reduceMotion = !!options.reduceMotion
    this.count = options.count || 240
    this.particles = []
    this.bursts = []
    this.focus = { x: 0.5, y: 0.5, active: false, emphasis: false, strength: 0.5 }
    this.charge = 0
    this.twoHand = null
    this.visible = true
    this.w = 1
    this.h = 1
    this.dpr = 1
    this.last = performance.now()
    this.sprites = {
      cyan: makeSprite('rgba(87, 242, 255, 0.9)'),
      gold: makeSprite('rgba(255, 184, 77, 0.92)'),
      white: makeSprite('rgba(235, 250, 255, 0.9)')
    }
    this.userHidden = false
    this.onResize = () => this.resize()
    window.addEventListener('resize', this.onResize)
    this.resize()
    this.seed()
    this.loop = this.loop.bind(this)
    this.raf = requestAnimationFrame(this.loop)
  }

  resize() {
    const w = window.innerWidth
    const h = window.innerHeight
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.w = w
    this.h = h
    this.canvas.width = Math.round(w * this.dpr)
    this.canvas.height = Math.round(h * this.dpr)
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
  }

  seed() {
    const palette = ['cyan', 'cyan', 'cyan', 'white', 'gold']
    this.particles = []
    for (let i = 0; i < this.count; i++) {
      const edge = Math.random() < 0.78
      let home
      if (edge) {
        const side = Math.floor(Math.random() * 4)
        const bandX = 0.055 + Math.random() * 0.13
        const bandY = 0.055 + Math.random() * 0.15
        const along = Math.random()
        if (side === 0) home = { x: Math.random() * bandX, y: along }
        else if (side === 1) home = { x: 1 - Math.random() * bandX, y: along }
        else if (side === 2) home = { x: along, y: Math.random() * bandY }
        else home = { x: along, y: 1 - Math.random() * bandY }
      } else {
        home = { x: Math.random(), y: Math.random() }
      }
      const roll = Math.random()
      const sprite = roll < 0.1 ? 'gold' : roll < 0.24 ? 'white' : palette[i % palette.length]
      this.particles.push({
        hx: home.x,
        hy: home.y,
        x: home.x,
        y: home.y,
        vx: 0,
        vy: 0,
        r: 0.7 + Math.random() * 2.1,
        alpha: edge ? 0.4 + Math.random() * 0.45 : 0.12 + Math.random() * 0.3,
        phase: Math.random() * TAU,
        speed: 0.25 + Math.random() * 0.65,
        sprite,
        gold: 0
      })
    }
  }

  setReducedMotion(v) {
    this.reduceMotion = !!v
  }

  setFocus(nx, ny, opts = {}) {
    this.focus.x = clamp(nx, 0, 1)
    this.focus.y = clamp(ny, 0, 1)
    this.focus.active = opts.active !== false
    this.focus.emphasis = !!opts.emphasis
    this.focus.strength = clamp(Number(opts.strength) || 0.6, 0.1, 1.4)
  }

  clearFocus() {
    this.focus.active = false
    this.focus.emphasis = false
    this.charge = 0
    this.twoHand = null
  }

  setCharge(p) {
    this.charge = clamp(Number(p) || 0, 0, 1)
  }

  setTwoHand(payload) {
    if (!payload?.active) {
      this.twoHand = null
      this.charge = 0
      return
    }
    const hands = Array.isArray(payload.hands) ? payload.hands.filter((h) => h && Number.isFinite(h.x)) : []
    if (hands.length >= 2) {
      this.twoHand = { a: { x: hands[0].x, y: hands[0].y }, b: { x: hands[1].x, y: hands[1].y }, ratio: payload.ratio || 1 }
      this.focus.active = true
      this.focus.emphasis = false
      this.focus.strength = 0.7
      this.focus.x = (this.twoHand.a.x + this.twoHand.b.x) / 2
      this.focus.y = (this.twoHand.a.y + this.twoHand.b.y) / 2
    } else if (payload.centerX != null) {
      this.twoHand = null
      this.setFocus(payload.centerX, payload.centerY, { active: true, emphasis: false, strength: 0.55 })
    }
  }

  burst(nx, ny, gold = true) {
    const x = clamp(nx, 0, 1)
    const y = clamp(ny, 0, 1)
    for (let i = 0; i < 56; i++) {
      const a = Math.random() * TAU
      const sp = 0.06 + Math.random() * 0.34
      this.bursts.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.55 + Math.random() * 0.55,
        max: 1.1,
        r: 1 + Math.random() * 2.4,
        sprite: Math.random() < (gold ? 0.62 : 0.42) ? 'gold' : Math.random() < 0.5 ? 'white' : 'cyan'
      })
    }
    this.bursts.push({ ring: true, x, y, life: 0.55, max: 0.55, r: 8 })
  }

  loop(now) {
    // 低帧率下把步长限制在 1/30：积分按 60fps 步数换算，避免粒子飞散。
    const dt = Math.min(1 / 30, (now - this.last) / 1000 || 0.016)
    this.last = now
    if (!document.hidden) this.step(dt, now / 1000)
    this.draw(now / 1000)
    this.raf = requestAnimationFrame(this.loop)
  }

  step(dt, t) {
    const focus = this.focus
    const two = this.twoHand
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i]
      let tx = p.hx
      let ty = p.hy
      let pull = 0
      if (two) {
        const target = i % 2 ? two.a : two.b
        tx = target.x
        ty = target.y
        pull = 2
      } else if (focus.active) {
        tx = focus.x
        ty = focus.y
        pull = 1
      }
      const dx = tx - p.x
      const dy = ty - p.y
      const dist = Math.hypot(dx, dy) || 0.0001
      if (pull > 0) {
        // 弹簧 + 指数阻尼：与帧率无关，低帧率也只会变慢，不会甩飞。
        const accel = two ? 18 : 22 + focus.strength * 8
        p.vx += dx * accel * dt
        p.vy += dy * accel * dt
        if (!this.reduceMotion) {
          const swirl = (two ? 0.5 : 0.8) * Math.min(1, dist * 3) * dt
          p.vx += (-dy / dist) * swirl
          p.vy += (dx / dist) * swirl
        }
        const damp = Math.exp(-8 * dt)
        p.vx *= damp
        p.vy *= damp
        const speed = Math.hypot(p.vx, p.vy)
        if (speed > 2.4) {
          p.vx *= 2.4 / speed
          p.vy *= 2.4 / speed
        }
        p.gold += ((focus.emphasis || this.charge > 0.25 ? 1 : 0) - p.gold) * Math.min(1, dt * 5)
      } else {
        const damp = Math.exp(-6.2 * dt)
        p.vx *= damp
        p.vy *= damp
        p.vx += (p.hx - p.x) * 0.32 * dt
        p.vy += (p.hy - p.y) * 0.32 * dt
        if (!this.reduceMotion) {
          p.vx += Math.sin(t * p.speed + p.phase) * 0.06 * dt
          p.vy += Math.cos(t * p.speed * 0.8 + p.phase) * 0.05 * dt
        }
        p.gold += (0 - p.gold) * Math.min(1, dt * 4)
      }
      p.x += p.vx * dt
      p.y += p.vy * dt
      if (p.x < -0.04) { p.x = -0.04; p.vx = Math.abs(p.vx) }
      if (p.x > 1.04) { p.x = 1.04; p.vx = -Math.abs(p.vx) }
      if (p.y < -0.04) { p.y = -0.04; p.vy = Math.abs(p.vy) }
      if (p.y > 1.04) { p.y = 1.04; p.vy = -Math.abs(p.vy) }
    }

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i]
      b.life -= dt
      if (b.life <= 0) {
        this.bursts.splice(i, 1)
        continue
      }
      if (b.ring) continue
      b.x += b.vx * dt
      b.y += b.vy * dt
      b.vx *= 0.985
      b.vy *= 0.985
    }
  }

  draw(t) {
    const ctx = this.ctx
    const w = this.w
    const h = this.h
    ctx.clearRect(0, 0, w, h)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'

    const focus = this.focus
    const two = this.twoHand
    const activeX = two ? (two.a.x + two.b.x) / 2 : focus.x
    const activeY = two ? (two.a.y + two.b.y) / 2 : focus.y
    const focusActive = two || focus.active

    if (!focusActive) {
      for (const p of this.particles) {
        if (p.gold > 0.5 || p.sprite === 'gold') {
          // 环境里的金色粒子也保留轻微呼吸
        }
        const twinkle = this.reduceMotion ? 0.8 : 0.65 + 0.35 * Math.sin(t * p.speed * 1.4 + p.phase)
        this.drawParticle(p, p.x, p.y, p.r, p.alpha * twinkle, p.sprite)
      }
    } else {
      const strength = two ? 0.8 : focus.strength
      const radius = 26 + strength * 12 + this.charge * 9
      const emphasis = focus.emphasis || this.charge > 0.25
      this.drawCore(two ? two.a : focus, radius, emphasis, t)
      if (two) this.drawCore(two.b, radius, false, t + 1.7)
      if (two) this.drawSpan(two)
      for (const p of this.particles) {
        const dx = (p.x - activeX) * w
        const dy = (p.y - activeY) * h
        const dist = Math.hypot(dx, dy)
        const nearBoost = 1 + clamp(1 - dist / 280, 0, 1) * 1.4
        const twinkle = this.reduceMotion ? 0.9 : 0.7 + 0.3 * Math.sin(t * 2.2 + p.phase)
        this.drawParticle(p, p.x, p.y, p.r * (1 + (nearBoost - 1) * 0.35), p.alpha * nearBoost * twinkle, p.gold > 0.5 ? 'gold' : p.sprite)
      }
      this.drawFocusRings(activeX, activeY, radius, emphasis, t)
    }

    for (const b of this.bursts) {
      const k = clamp(b.life / b.max, 0, 1)
      if (b.ring) {
        const rr = (1 - k) * 90 + 10
        ctx.strokeStyle = `rgba(255, 184, 77, ${k * 0.7})`
        ctx.lineWidth = 1.6
        ctx.beginPath()
        ctx.arc(b.x * w, b.y * h, rr, 0, TAU)
        ctx.stroke()
        continue
      }
      const alpha = k * 0.85
      this.drawParticle(b, b.x, b.y, b.r, alpha, b.sprite)
    }
    ctx.restore()
  }

  drawParticle(p, nx, ny, r, alpha, spriteName) {
    if (alpha <= 0.01) return
    const sprite = this.sprites[spriteName] || this.sprites.cyan
    const ctx = this.ctx
    const x = nx * this.w
    const y = ny * this.h
    const size = r * 6
    ctx.globalAlpha = clamp(alpha, 0, 1)
    ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size)
    ctx.globalAlpha = 1
  }

  drawCore(pos, radius, emphasis, t) {
    const ctx = this.ctx
    const x = pos.x * this.w
    const y = pos.y * this.h
    const gold = emphasis ? '255, 184, 77' : '87, 242, 255'
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius * 2.4)
    g.addColorStop(0, `rgba(255, 255, 255, ${emphasis ? 0.9 : 0.75})`)
    g.addColorStop(0.16, `rgba(${gold}, 0.55)`)
    g.addColorStop(0.46, `rgba(${gold}, 0.12)`)
    g.addColorStop(1, `rgba(${gold}, 0)`)
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, radius * 2.4, 0, TAU)
    ctx.fill()

    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)'
    ctx.beginPath()
    ctx.arc(x, y, 2.2, 0, TAU)
    ctx.fill()

    if (!this.reduceMotion) {
      const a = t * 1.8
      ctx.strokeStyle = `rgba(${gold}, 0.4)`
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(x, y, radius * 0.72, a, a + 1.2)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(x, y, radius * 0.72, a + Math.PI, a + Math.PI + 1.2)
      ctx.stroke()
    }
  }

  drawFocusRings(nx, ny, radius, emphasis, t) {
    const ctx = this.ctx
    const x = nx * this.w
    const y = ny * this.h
    const gold = emphasis ? '255, 184, 77' : '87, 242, 255'
    ctx.strokeStyle = `rgba(${gold}, 0.32)`
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, TAU)
    ctx.stroke()

    if (this.charge > 0) {
      const start = -Math.PI / 2
      ctx.strokeStyle = 'rgba(255, 184, 77, 0.95)'
      ctx.lineWidth = 3
      ctx.shadowColor = 'rgba(255, 184, 77, 0.9)'
      ctx.shadowBlur = 12
      ctx.beginPath()
      ctx.arc(x, y, radius + 7, start, start + TAU * this.charge)
      ctx.stroke()
      ctx.shadowBlur = 0
    } else if (!this.reduceMotion) {
      const a = t * 0.7
      ctx.strokeStyle = `rgba(${gold}, 0.22)`
      ctx.lineWidth = 1.4
      ctx.setLineDash([2, 9])
      ctx.beginPath()
      ctx.arc(x, y, radius + 7, a, a + TAU)
      ctx.stroke()
      ctx.setLineDash([])
    }
  }

  drawSpan(two) {
    const ctx = this.ctx
    const ax = two.a.x * this.w
    const ay = two.a.y * this.h
    const bx = two.b.x * this.w
    const by = two.b.y * this.h
    const ratio = clamp(Number(two.ratio) || 1, 0.42, 2.4)
    ctx.strokeStyle = 'rgba(87, 242, 255, 0.28)'
    ctx.lineWidth = 1
    ctx.setLineDash([3, 7])
    ctx.beginPath()
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
    ctx.stroke()
    ctx.setLineDash([])
    const n = 14
    for (let i = 1; i < n; i++) {
      const k = i / n
      const x = ax + (bx - ax) * k
      const y = ay + (by - ay) * k
      const glow = 0.25 + 0.55 * Math.abs(Math.sin(k * Math.PI * 2 + performance.now() / 500))
      ctx.fillStyle = `rgba(255, 184, 77, ${glow})`
      ctx.beginPath()
      ctx.arc(x, y, 1.2 + ratio * 0.4, 0, TAU)
      ctx.fill()
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    window.removeEventListener('resize', this.onResize)
  }
}