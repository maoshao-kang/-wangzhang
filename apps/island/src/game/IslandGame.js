// 学习点：Vue 只管 HUD / 弹窗；Three.js 的对象全部留在引擎里，绝不放进 Vue reactive。
// 主循环固定 1/60 累积步长，AABB 分轴碰撞，答题时冻结物理但继续渲染待机动画。

import * as THREE from 'three'
import { buildCharacter, animateCharacter } from './characters.js'
import { InputManager } from './input.js'
import { playSfx } from './sound.js'
import { characterStats, levelWidth } from './levels.js'

const GRAVITY = -18
const ACCEL_TIME = 0.12
const COYOTE = 0.12
const JUMP_BUFFER = 0.12
const VIEW_H = 18
const PLAYER_W = 0.72
const PLAYER_H = 1.5
const STEP = 1 / 60

const THEMES = {
  grass: { sky: 0x9fdcff, top: 0x8bdc6a, body: 0x5b3a26, edge: 0x3d2716, accent: 0xffe08a, hazard: 0x53d6ff, glow: 0xffd166, bg: ['#9fdcff', '#dff3ff', '#7cbf6a'] },
  crystal: { sky: 0x123c5a, top: 0x8be9ff, body: 0x2f6f8f, edge: 0x1a4660, accent: 0xc8f7ff, hazard: 0x66e0ff, glow: 0x7ff6ff, bg: ['#10334d', '#2a7d9c', '#7fe3ff'] },
  cloud: { sky: 0x6d5bb5, top: 0xe7eeff, body: 0x8d7dff, edge: 0x5f51b8, accent: 0xffe8a3, hazard: 0x9fb8ff, glow: 0xffe8a3, bg: ['#5b4a9f', '#b18ee8', '#ffd9a0'] },
  lava: { sky: 0x2a0f12, top: 0xffb84d, body: 0x3b2a2a, edge: 0x1e1313, accent: 0xff7a3d, hazard: 0xff4d1f, glow: 0xffb84d, bg: ['#2a0f12', '#7a2a18', '#ff6a2a'] },
  starcore: { sky: 0x140f2e, top: 0xb98cff, body: 0x2b1f4a, edge: 0x1a1030, accent: 0x6ef2ff, hazard: 0x8b4dff, glow: 0x6ef2ff, bg: ['#120c2b', '#3c2a6e', '#e0a3ff'] }
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v))
}
function approach(v, target, maxDelta) {
  if (v < target) return Math.min(target, v + maxDelta)
  return Math.max(target, v - maxDelta)
}
function overlaps(a, b) {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1
}
function boxOf(o) {
  return { x1: o.x, x2: o.x + o.w, y1: o.y, y2: o.y + o.h }
}

function fallbackBackground(theme) {
  const t = THEMES[theme] || THEMES.grass
  const c = document.createElement('canvas')
  c.width = 1280
  c.height = 720
  const ctx = c.getContext('2d')
  const g = ctx.createLinearGradient(0, 0, 0, 720)
  g.addColorStop(0, t.bg[0])
  g.addColorStop(0.55, t.bg[1])
  g.addColorStop(1, t.bg[2])
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 1280, 720)
  ctx.globalAlpha = 0.3
  ctx.fillStyle = '#ffffff'
  for (let i = 0; i < 14; i++) {
    const x = (i * 97 + 40) % 1280
    const y = 90 + ((i * 53) % 260)
    ctx.beginPath()
    ctx.arc(x, y, 26 + (i % 4) * 9, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 0.55
  ctx.fillStyle = theme === 'lava' ? '#3a1410' : theme === 'starcore' ? '#1a1136' : '#2e5b45'
  for (let i = 0; i < 5; i++) {
    const x = i * 300 - 80
    ctx.beginPath()
    ctx.moveTo(x, 720)
    ctx.lineTo(x + 160, 430 - (i % 2) * 70)
    ctx.lineTo(x + 400, 720)
    ctx.closePath()
    ctx.fill()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export class IslandGame {
  constructor(options = {}) {
    this.mount = options.mount
    this.level = options.level
    this.characterId = options.characterId || 'deepseek'
    this.settings = {
      enemiesEnabled: true,
      hazardsEnabled: true,
      infiniteHp: false,
      mechSpeed: 1,
      bossEnabled: true,
      ...(options.settings || {})
    }
    this.backgroundUrl = options.backgroundUrl || ''
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {}
    this.input = new InputManager(options.bindings || {})

    this.renderer = null
    this.scene = null
    this.camera = null
    this.bgMesh = null
    this.bgTexture = null
    this.platforms = []
    this.dynamicPlatforms = []
    this.barriers = []
    this.hazards = []
    this.coins = []
    this.triggers = []
    this.enemies = []
    this.checkpointObjs = []
    this.bossObj = null
    this.projectiles = []
    this.particles = []
    this.particlePool = []
    this.gears = []
    this.windZones = []
    this.bossHits = 0
    this.bossDefeated = false
    this.endGateSolved = false
    this.endGateOpen = false
    this.finished = false
    this.state = 'boot'
    this.elapsed = 0
    this.score = 0
    this.coinCount = 0
    this.coinHealMark = 0
    this.attempts = 0
    this.correct = 0
    this.stats = characterStats(this.level)
    const customLevel = this.level?.custom === true || String(this.level?.levelId || '').startsWith('custom-')
    const prefMax = Number(this.settings.maxHp) || 0
    this.maxHp = customLevel ? this.stats.maxHp : (prefMax > 0 && prefMax !== 3 ? prefMax : this.stats.maxHp)
    this.hp = this.maxHp
    this.jumpLong = Math.sqrt(2 * -GRAVITY * this.stats.jumpHeight)
    this.jumpShort = this.jumpLong * 0.79
    this.maxSpeed = this.stats.moveSpeed
    this.allowInfiniteHp = !!this.level?.rules?.allowInfiniteHp
    this.failCount = 0
    this.failTimer = 0
    this.pendingRespawn = false
    this.respawnDelay = 0
    this.currentTrigger = null
    this.questionCool = 0
    this.bossCool = 0
    this.countdown = 0
    this.lastCountdownTick = 0
    this.interactHint = ''
    this.cameraShake = 0
    this.snapshotTimer = 0
    this.lastTime = 0
    this.accumulator = 0
    this.raf = 0
    this.disposed = false
    this.resizeHandler = () => this.resize()
    this.tmpBox = { x1: 0, x2: 0, y1: 0, y2: 0 }
    this.bgFallback = null
    this.viewW = 32
    this.respawnPoint = { x: this.level?.playerStart?.x || 3, y: this.level?.playerStart?.y || 3 }
    this.player = {
      x: this.respawnPoint.x,
      y: this.respawnPoint.y,
      vx: 0,
      vy: 0,
      w: PLAYER_W,
      h: PLAYER_H,
      onGround: false,
      groundRef: null,
      facing: 1,
      coyote: 0,
      jumpBuffer: 0,
      jumpHeld: false,
      invuln: 0,
      running: false
    }
    this.character = null
    this.ready = false
    this.loop = this.loop.bind(this)
  }

  emit(type, payload = {}) {
    try {
      this.onEvent(type, payload)
    } catch (e) {
      console.error('[island] event handler error', e)
    }
  }

  start() {
    if (!this.mount) throw new Error('缺少挂载节点')
    this.buildScene()
    this.buildLevel()
    this.state = 'countdown'
    this.countdown = 3
    this.input.setEnabled(false)
    this.emit('countdown', { value: 3 })
    this.emit('state', this.snapshot())
    window.__island = this
    this.lastTime = performance.now()
    this.raf = requestAnimationFrame(this.loop)
    return this
  }

  buildScene() {
    const theme = THEMES[this.level?.theme] || THEMES.grass
    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(theme.sky)
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.NoToneMapping
    this.renderer.setSize(this.mount.clientWidth || window.innerWidth, this.mount.clientHeight || window.innerHeight)
    this.renderer.domElement.className = 'island-canvas'
    this.mount.appendChild(this.renderer.domElement)

    this.camera = new THREE.OrthographicCamera(-16, 16, VIEW_H / 2, -VIEW_H / 2, 0.1, 100)
    this.camera.position.set(8, VIEW_H / 2, 20)
    this.camera.lookAt(8, VIEW_H / 2, 0)
    this.scene.add(this.camera)

    this.bgTexture = fallbackBackground(this.level?.theme)
    this.bgFallback = this.bgTexture
    const bgGeo = new THREE.PlaneGeometry(1, 1)
    const bgMat = new THREE.MeshBasicMaterial({ map: this.bgTexture, depthWrite: false, depthTest: false, toneMapped: false })
    this.bgMesh = new THREE.Mesh(bgGeo, bgMat)
    this.bgMesh.position.set(0, 0, -40)
    this.bgMesh.renderOrder = -20
    this.camera.add(this.bgMesh)

    // 自定义 / 默认背景加载
    const url = this.backgroundUrl || this.resolveBgUrl(this.level?.bgImage)
    if (url) {
      new THREE.TextureLoader().load(
        url,
        (tex) => {
          if (this.disposed) {
            tex.dispose()
            return
          }
          tex.colorSpace = THREE.SRGBColorSpace
          this.bgMesh.material.map = tex
          this.bgMesh.material.needsUpdate = true
          if (this.bgFallback) this.bgFallback.dispose()
          this.bgTexture = tex
          this.bgFallback = null
        },
        undefined,
        () => { /* 加载失败保留程序化兜底 */ }
      )
    }

    this.world = new THREE.Group()
    this.scene.add(this.world)
    this.playerRoot = new THREE.Group()
    this.world.add(this.playerRoot)

    this.resize()
    window.addEventListener('resize', this.resizeHandler)
    this.buildParticles()
  }

  resolveBgUrl(path) {
    if (!path) return ''
    try {
      return new URL(path.replace(/^\/+/, ''), document.baseURI).href
    } catch {
      return path
    }
  }

  buildParticles() {
    const geo = new THREE.TetrahedronGeometry(0.09)
    for (let i = 0; i < 36; i++) {
      const material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, toneMapped: false })
      const mesh = new THREE.Mesh(geo, material)
      mesh.visible = false
      mesh.userData.life = 0
      this.world.add(mesh)
      this.particlePool.push({ mesh, vx: 0, vy: 0, life: 0, max: 0 })
    }
  }

  burst(x, y, color, n = 6, speed = 4) {
    let used = 0
    for (const p of this.particlePool) {
      if (used >= n) break
      if (p.life > 0) continue
      p.life = 0.5 + Math.random() * 0.3
      p.max = p.life
      p.vx = (Math.random() - 0.5) * speed
      p.vy = Math.random() * speed * 0.9 + 1
      p.mesh.position.set(x, y, 1.5)
      p.mesh.material.color.set(color)
      p.mesh.material.opacity = 1
      p.mesh.visible = true
      p.mesh.scale.setScalar(0.7 + Math.random() * 0.8)
      used++
    }
  }

  updateParticles(dt) {
    for (const p of this.particlePool) {
      if (p.life <= 0) continue
      p.life -= dt
      if (p.life <= 0) {
        p.life = 0
        p.mesh.visible = false
        p.mesh.material.opacity = 0
        continue
      }
      p.vy -= 9 * dt
      p.mesh.position.x += p.vx * dt
      p.mesh.position.y += p.vy * dt
      p.mesh.rotation.x += dt * 4
      p.mesh.rotation.y += dt * 3
      p.mesh.material.opacity = Math.min(1, p.life / (p.max * 0.6))
    }
  }

  buildLevel() {
    const theme = THEMES[this.level?.theme] || THEMES.grass
    const level = this.level
    const addPlatform = (def, dynamic = false) => {
      const group = new THREE.Group()
      const bodyMat = new THREE.MeshBasicMaterial({ color: theme.body, toneMapped: false })
      const topMat = new THREE.MeshBasicMaterial({ color: def.type === 'oneway' ? theme.accent : theme.top, toneMapped: false })
      const edgeMat = new THREE.MeshBasicMaterial({ color: theme.edge, toneMapped: false })
      const bodyH = def.type === 'oneway' ? 0.34 : def.h
      const body = new THREE.Mesh(new THREE.BoxGeometry(def.w, Math.max(0.2, bodyH - 0.18), 1.2), bodyMat)
      body.position.set(def.x + def.w / 2, def.y + bodyH / 2 - 0.08, 0)
      group.add(body)
      const top = new THREE.Mesh(new THREE.BoxGeometry(def.w + 0.12, 0.2, 1.36), topMat)
      top.position.set(def.x + def.w / 2, def.y + def.h - 0.08, 0.02)
      group.add(top)
      const edge = new THREE.Mesh(new THREE.BoxGeometry(def.w + 0.06, 0.08, 1.3), edgeMat)
      edge.position.set(def.x + def.w / 2, def.y + 0.06, 0)
      group.add(edge)
      if (def.type === 'cloud') {
        const cloudMat = new THREE.MeshBasicMaterial({ color: 0xf2f6ff, toneMapped: false })
        for (let i = 0; i < 3; i++) {
          const puff = new THREE.Mesh(new THREE.SphereGeometry(0.42 + (i % 2) * 0.14, 8, 6), cloudMat)
          puff.position.set(def.x + def.w * (0.2 + i * 0.3), def.y + def.h + 0.1, 0.2)
          puff.scale.y = 0.55
          group.add(puff)
        }
      } else if (def.type === 'floating' || def.type === 'oneway') {
        const underMat = new THREE.MeshBasicMaterial({ color: theme.edge, transparent: true, opacity: 0.8, toneMapped: false })
        const under = new THREE.Mesh(new THREE.ConeGeometry(Math.min(1.2, def.w / 3), 0.9, 4), underMat)
        under.position.set(def.x + def.w / 2, def.y - 0.25, 0)
        under.rotation.y = Math.PI / 4
        under.scale.set(1, 0.7, 1)
        group.add(under)
      } else if (def.type === 'ground' && this.level.theme === 'lava') {
        const boltMat = new THREE.MeshBasicMaterial({ color: theme.glow, toneMapped: false })
        for (let i = 0; i < Math.max(2, Math.floor(def.w / 6)); i++) {
          const bolt = new THREE.Mesh(new THREE.CircleGeometry(0.06, 8), boltMat)
          bolt.position.set(def.x + 1.2 + i * 5, def.y + def.h * 0.55, 0.62)
          group.add(bolt)
        }
      }
      this.world.add(group)
      return group
    }

    for (const def of level.platforms || []) addPlatform(def)

    // 动态机关
    for (const m of level.mechanisms || []) {
      if (m.type === 'movingPlatform') {
        const group = addPlatform({ ...m, type: 'floating' })
        const p = { ...m, group, baseX: m.x, baseY: m.y, phase: Math.random() * Math.PI * 2, x: m.x, y: m.y, dx: 0, dy: 0 }
        this.dynamicPlatforms.push(p)
      } else if (m.type === 'gear') {
        const gear = new THREE.Group()
        const ringMat = new THREE.MeshBasicMaterial({ color: theme.glow, toneMapped: false })
        const ring = new THREE.Mesh(new THREE.TorusGeometry(m.w / 2, Math.max(0.12, m.w * 0.06), 6, 14), ringMat)
        gear.add(ring)
        const toothMat = new THREE.MeshBasicMaterial({ color: theme.accent, toneMapped: false })
        for (let i = 0; i < 8; i++) {
          const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.18, m.w * 0.22, 0.3), toothMat)
          tooth.position.set(Math.cos((i / 8) * Math.PI * 2) * (m.w / 2), Math.sin((i / 8) * Math.PI * 2) * (m.w / 2), 0)
          tooth.rotation.z = (i / 8) * Math.PI * 2
          gear.add(tooth)
        }
        gear.position.set(m.x, m.y, 0.2)
        this.world.add(gear)
        this.gears.push({ def: m, mesh: gear, angle: 0 })
      } else if (m.type === 'wind') {
        const group = new THREE.Group()
        const windMat = new THREE.MeshBasicMaterial({ color: theme.accent, transparent: true, opacity: 0.28, toneMapped: false })
        for (let i = 0; i < 6; i++) {
          const line = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.04, 0.04), windMat)
          line.position.set((i % 3) * 1.4 - 1.2, Math.floor(i / 3) * 1.6 - 0.6, 0.4)
          group.add(line)
        }
        group.position.set(m.x + m.w / 2, m.y + m.h / 2, 0)
        this.world.add(group)
        this.windZones.push({ def: m, mesh: group, t: 0 })
      }
    }

    // 危险区
    for (const def of level.hazardZones || []) {
      const isWater = def.type === 'water'
      const color = isWater ? 0x3fd2ff : def.type === 'void' ? 0x2b1a4a : 0xff5a1f
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: isWater ? 0.55 : 0.85, toneMapped: false })
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat)
      const zh = def.h
      mesh.position.set(def.x + def.w / 2, def.y + zh / 2, 0.3)
      mesh.scale.set(def.w, zh, 1)
      this.world.add(mesh)
      const bubbles = new THREE.Group()
      for (let i = 0; i < 3; i++) {
        const b = new THREE.Mesh(new THREE.CircleGeometry(0.12, 8), new THREE.MeshBasicMaterial({ color: isWater ? 0xbdf4ff : 0xffd166, transparent: true, opacity: 0.75, toneMapped: false }))
        b.position.set(def.x + 0.8 + i * (def.w / 3), def.y + zh * 0.7, 0.34)
        bubbles.add(b)
      }
      this.world.add(bubbles)
      this.hazards.push({ def: { ...def }, mesh, bubbles, currentH: zh, currentY: def.y, baseY: def.y })
    }

    // 金币
    const coinGeo = new THREE.OctahedronGeometry(0.2)
    const coinMat = new THREE.MeshBasicMaterial({ color: 0xffd35c, toneMapped: false })
    const coinEdge = new THREE.MeshBasicMaterial({ color: 0xfff3b8, toneMapped: false })
    for (const c of level.coins || []) {
      const g = new THREE.Group()
      const m = new THREE.Mesh(coinGeo, coinMat)
      const inner = new THREE.Mesh(new THREE.OctahedronGeometry(0.11), coinEdge)
      g.add(m, inner)
      g.position.set(c.x, c.y, 0.5)
      this.world.add(g)
      this.coins.push({ x: c.x, y: c.y, mesh: g, taken: false, phase: Math.random() * Math.PI * 2 })
    }

    // 检查点
    for (const cp of level.checkpoints || []) {
      const g = new THREE.Group()
      const poleMat = new THREE.MeshBasicMaterial({ color: 0xdfe9f5, toneMapped: false })
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.2, 6), poleMat)
      pole.position.y = 1.1
      g.add(pole)
      const flagMat = new THREE.MeshBasicMaterial({ color: 0x8fa8bd, toneMapped: false })
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.42), flagMat)
      flag.position.set(0.36, 1.85, 0.05)
      g.add(flag)
      const lampMat = new THREE.MeshBasicMaterial({ color: 0x5b7288, toneMapped: false })
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), lampMat)
      lamp.position.y = 2.3
      g.add(lamp)
      g.position.set(cp.x, cp.y, 0)
      this.world.add(g)
      this.checkpointObjs.push({ def: cp, group: g, flag, lamp, active: false })
    }

    // 书页方块 / 终点门 / Boss 触发器
    for (const def of level.questionTriggers || []) {
      if (def.triggerType === 'boss') {
        this.buildBoss(def)
        continue
      }
      if (def.triggerType === 'gate') {
        this.buildEndGate(def)
        continue
      }
      if (def.triggerType === 'enemy') {
        this.buildEnemyTrigger(def)
        continue
      }
      this.buildBook(def)
    }
    if (!(level.questionTriggers || []).some((t) => t.triggerType === 'gate')) {
      this.buildEndGate({ triggerId: 'finishGate', x: level.endPoint.x, y: level.endPoint.y, triggerType: 'gate' })
    }
    // 中途知识门锁路
    for (const g of level.gates || []) {
      const group = new THREE.Group()
      const wallMat = new THREE.MeshBasicMaterial({ color: theme.glow, transparent: true, opacity: 0.38, toneMapped: false })
      const wall = new THREE.Mesh(new THREE.BoxGeometry(g.w, g.h, 0.5), wallMat)
      wall.position.set(g.x + g.w / 2, g.y + g.h / 2, 0.25)
      group.add(wall)
      const frameMat = new THREE.MeshBasicMaterial({ color: theme.accent, toneMapped: false })
      for (let i = 0; i < 4; i++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.1, g.h, 0.12), frameMat)
        bar.position.set(g.x + g.w * (i / 3), g.y + g.h / 2, 0.55)
        group.add(bar)
      }
      this.world.add(group)
      this.barriers.push({ def: g, group, wall, open: false })
    }

    if (level.boss && (this.settings.bossEnabled === false || level.boss.disabled)) {
      this.bossDefeated = true
      if (this.bossObj) {
        this.bossObj.defeated = true
        this.bossObj.group.visible = false
      }
      const bossTrigger = this.triggers.find((t) => t.kind === 'boss')
      if (bossTrigger) bossTrigger.solved = true
      this.openBarrier('boss')
      this.endGateSolved = true
      this.openEndGate()
      this.emit('toast', { text: '已按自定义规则关闭 Boss，终点门直接开启', tone: 'info' })
    }

    // 敌人
    const limit = Math.max(0, Math.min(8, Number(this.settings.enemyLimit) || 8))
    const enemyList = this.settings.enemiesEnabled === false ? [] : (level.enemies || []).slice(0, limit)
    for (const e of enemyList) this.buildEnemy(e)

    // 角色
    this.character = buildCharacter(this.characterId)
    this.playerRoot.add(this.character.root)
    this.character.root.position.set(0, 0, 0.2)
    this.playerRoot.position.set(this.player.x, this.player.y, 0)
    this.playerRoot.scale.x = 1
  }

  buildBook(def) {
    const mode = def.triggerMode || 'bump'
    const touch = mode === 'touch'
    const group = new THREE.Group()
    const pageMat = new THREE.MeshBasicMaterial({ color: 0xf4f8ff, toneMapped: false })
    const coverMat = new THREE.MeshBasicMaterial({ color: touch ? 0x6fdc8f : 0x7fb8ff, toneMapped: false })
    const glowMat = new THREE.MeshBasicMaterial({ color: touch ? 0x9dff6a : 0x9fe8ff, transparent: true, opacity: 0.55, toneMapped: false })
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 0.16), coverMat)
    back.position.z = -0.1
    group.add(back)
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.64, 1, 0.1), pageMat)
    left.position.set(-0.36, 0, 0.06)
    left.rotation.y = -0.2
    group.add(left)
    const right = new THREE.Mesh(new THREE.BoxGeometry(0.64, 1, 0.1), pageMat)
    right.position.set(0.36, 0, 0.06)
    right.rotation.y = 0.2
    group.add(right)
    const rune = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.23, 6), glowMat)
    rune.position.set(0, 0, 0.16)
    group.add(rune)
    const aura = new THREE.Mesh(new THREE.RingGeometry(0.8, 0.9, 24), new THREE.MeshBasicMaterial({ color: touch ? 0x9dff6a : 0x9fe8ff, transparent: true, opacity: touch ? 0.55 : 0.4, side: THREE.DoubleSide, toneMapped: false }))
    aura.rotation.x = -Math.PI / 2
    aura.position.y = -0.68
    group.add(aura)
    group.position.set(def.x, def.y, 0.4)
    this.world.add(group)
    this.triggers.push({
      def,
      group,
      solved: false,
      kind: 'book',
      mode,
      motion: def.motion || null,
      motionPhase: 0,
      cooldown: 0,
      baseX: def.x,
      baseY: def.y,
      x: def.x,
      y: def.y,
      z: 0.4
    })
  }

  buildEndGate(def) {
    const group = new THREE.Group()
    const stoneMat = new THREE.MeshBasicMaterial({ color: 0x5a6d8c, toneMapped: false })
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.75, toneMapped: false })
    const doorMat = new THREE.MeshBasicMaterial({ color: 0x2b4a72, toneMapped: false })
    const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 3.6, 0.9), stoneMat)
    p1.position.set(-1.3, 1.8, 0)
    const p2 = p1.clone()
    p2.position.x = 1.3
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.5, 1), stoneMat)
    lintel.position.set(0, 3.75, 0)
    const arch = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.16, 6, 16, Math.PI), glowMat)
    arch.position.set(0, 3.3, 0.2)
    const door = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3.2, 0.3), doorMat)
    door.position.set(0, 1.6, 0.15)
    const eye = new THREE.Mesh(new THREE.CircleGeometry(0.35, 6), glowMat)
    eye.position.set(0, 2.2, 0.33)
    group.add(p1, p2, lintel, arch, door, eye)
    group.position.set(def.x, def.y, 0)
    this.world.add(group)
    this.endGate = { def, group, door, eye, arch, openT: 0 }
    this.triggers.push({
      def,
      group,
      solved: false,
      kind: 'gate',
      mode: def.triggerMode === 'touch' ? 'touch' : 'interact',
      motion: null,
      cooldown: 0,
      baseX: def.x,
      baseY: def.y,
      x: def.x,
      y: def.y,
      z: 0
    })
  }

  buildBoss(def) {
    const boss = this.level?.boss || {}
    const bx = Number(boss.x ?? def.x)
    const by = Number(boss.y ?? def.y)
    const group = new THREE.Group()
    const coverMat = new THREE.MeshBasicMaterial({ color: 0x6b3fa0, toneMapped: false })
    const pageMat = new THREE.MeshBasicMaterial({ color: 0xe9ddff, toneMapped: false })
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff3e63, toneMapped: false })
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.2, 0.8), coverMat)
    group.add(body)
    const pages = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.7, 0.84), pageMat)
    group.add(pages)
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), eyeMat)
    eye.position.set(0, 0.5, 0.45)
    group.add(eye)
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshBasicMaterial({ color: 0x180a22, toneMapped: false }))
    pupil.position.set(0.05, 0.5, 0.75)
    group.add(pupil)
    const rings = []
    const phaseTotal = Number(boss.phases) || 3
    for (let i = 0; i < phaseTotal; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.9 + i * 0.28, 0.07, 6, 24),
        new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.8, toneMapped: false })
      )
      ring.rotation.x = Math.PI / 2
      ring.position.y = -0.4 + i * 0.5
      group.add(ring)
      rings.push(ring)
    }
    group.position.set(bx, by, 0.6)
    this.world.add(group)
    this.bossObj = { def: { ...boss, x: bx, y: by }, group, eye, rings, baseY: by, t: 0, defeated: false }
    this.triggers.push({
      def: { ...def, triggerId: boss.triggerId || def.triggerId || 'boss', triggerType: 'boss' },
      group,
      solved: false,
      kind: 'boss',
      mode: 'auto',
      motion: null,
      cooldown: 0,
      baseX: def.x,
      baseY: def.y,
      x: def.x,
      y: def.y,
      z: 0.6
    })
  }

  buildEnemy(def) {
    const group = new THREE.Group()
    let box = { w: 0.9, h: 0.8 }
    if (def.type === 'crawler') {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), new THREE.MeshBasicMaterial({ color: 0x4a3a72, toneMapped: false }))
      body.scale.y = 0.7
      body.position.y = 0.32
      group.add(body)
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
      const pMat = new THREE.MeshBasicMaterial({ color: 0x1a2233, toneMapped: false })
      for (const dx of [-0.15, 0.15]) {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), eyeMat)
        e.position.set(dx, 0.42, 0.34)
        const p = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), pMat)
        p.position.set(dx, 0.42, 0.4)
        group.add(e, p)
      }
      box = { w: 0.9, h: 0.75 }
    } else if (def.type === 'bouncer') {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff8f5a, toneMapped: false }))
      body.position.y = 0.42
      group.add(body)
      const spring = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.3, 6), new THREE.MeshBasicMaterial({ color: 0xcfd8e6, toneMapped: false }))
      spring.position.y = 0.15
      group.add(spring)
      box = { w: 0.8, h: 0.8 }
    } else if (def.type === 'flyer') {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 8), new THREE.MeshBasicMaterial({ color: 0x9b7bff, toneMapped: false }))
      group.add(body)
      const wingMat = new THREE.MeshBasicMaterial({ color: 0x6ef2ff, transparent: true, opacity: 0.75, side: THREE.DoubleSide, toneMapped: false })
      const w1 = new THREE.Mesh(new THREE.CircleGeometry(0.34, 6), wingMat)
      w1.position.set(-0.34, 0.05, 0)
      const w2 = w1.clone()
      w2.position.x = 0.34
      group.add(w1, w2)
      group.userData.wings = [w1, w2]
      box = { w: 0.8, h: 0.6 }
    } else {
      const bookBody = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.1, 0.5), new THREE.MeshBasicMaterial({ color: 0x3d4b66, toneMapped: false }))
      bookBody.position.y = 0.6
      const page = new THREE.Mesh(new THREE.BoxGeometry(1, 0.9, 0.54), new THREE.MeshBasicMaterial({ color: 0xdde6f5, toneMapped: false }))
      page.position.y = 0.6
      const shield = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.06, 6, 20), new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.8, toneMapped: false }))
      shield.rotation.x = Math.PI / 2
      shield.position.y = 0.6
      group.add(bookBody, page, shield)
      group.userData.shield = shield
      box = { w: 1.2, h: 1.2 }
    }
    group.position.set(def.x, def.y, 0.3)
    this.world.add(group)
    this.enemies.push({
      def,
      group,
      baseX: def.x,
      baseY: def.y,
      x: def.x,
      y: def.y,
      dir: 1,
      phase: Math.random() * Math.PI * 2,
      alive: true,
      shield: def.type === 'elite' ? 2 : 0,
      stompable: def.type !== 'flyer',
      w: box.w,
      h: box.h,
      wings: group.userData.wings || null,
      shieldMesh: group.userData.shield || null
    })
  }

  buildEnemyTrigger(def) {
    this.buildEnemy({ x: def.x, y: def.y, type: def.enemyType || 'crawler', patrol: null, range: 3 })
    const enemy = this.enemies[this.enemies.length - 1]
    if (!enemy) return
    const markerMat = new THREE.MeshBasicMaterial({ color: 0xffd166, toneMapped: false })
    const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), markerMat)
    marker.position.y = (enemy.h || 0.8) + 0.55
    enemy.group.add(marker)
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(Math.max(0.5, (enemy.w || 0.9) * 0.75), 0.05, 6, 24),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.75, toneMapped: false })
    )
    ring.rotation.x = Math.PI / 2
    ring.position.y = 0.06
    enemy.group.add(ring)
    const trigger = {
      def: { ...def, triggerType: 'enemy', triggerMode: 'touch' },
      group: enemy.group,
      solved: false,
      kind: 'enemy',
      mode: 'touch',
      motion: def.motion || null,
      motionPhase: 0,
      cooldown: 0,
      baseX: def.x,
      baseY: def.y,
      x: def.x,
      y: def.y,
      z: 0.3,
      enemy,
      marker
    }
    enemy.quizTrigger = trigger
    this.triggers.push(trigger)
  }

  resize() {
    if (!this.renderer || !this.camera || !this.mount) return
    const w = this.mount.clientWidth || window.innerWidth
    const h = this.mount.clientHeight || window.innerHeight
    if (!w || !h) return
    this.renderer.setSize(w, h)
    this.viewW = (VIEW_H * w) / h
    this.camera.left = -this.viewW / 2
    this.camera.right = this.viewW / 2
    this.camera.top = VIEW_H / 2
    this.camera.bottom = -VIEW_H / 2
    this.camera.updateProjectionMatrix()
    if (this.bgMesh) {
      this.bgMesh.scale.set(this.viewW * 1.45, VIEW_H * 1.2, 1)
    }
  }

  loop(now) {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.loop)
    const dt = Math.min(0.1, (now - this.lastTime) / 1000)
    this.lastTime = now
    this.animate(dt)
    this.renderer?.render(this.scene, this.camera)
  }

  animate(dt) {
    this.elapsed += dt
    this.animateAmbient(dt)
    if (this.state === 'countdown') {
      this.countdown -= dt
      const tick = Math.ceil(this.countdown)
      if (tick !== this.lastCountdownTick) {
        this.lastCountdownTick = tick
        this.emit('countdown', { value: Math.max(0, tick) })
      }
      if (this.countdown <= 0) {
        this.state = 'running'
        this.input.setEnabled(true)
        this.emit('countdown', { value: 0 })
        this.emit('state', this.snapshot())
        playSfx('gate')
      }
      this.updateVisuals(dt)
      return
    }
    if (this.state === 'running') {
      this.accumulator += dt
      let guard = 0
      while (this.accumulator >= STEP && guard < 8) {
        this.step(STEP)
        this.accumulator -= STEP
        guard++
      }
    } else if (this.state === 'failed') {
      this.failTimer -= dt
      if (this.failTimer <= 0) this.respawnAfterFail()
    } else if (this.state === 'question') {
      this.updateProjectiles(dt)
      this.updateParticles(dt)
    }
    this.updateVisuals(dt)
    this.snapshotTimer -= dt
    if (this.snapshotTimer <= 0) {
      this.snapshotTimer = 0.12
      this.emit('state', this.snapshot())
    }
  }

  animateAmbient(dt) {
    const t = this.elapsed
    if (this.triggerListIdle !== true) {
      for (const tr of this.triggers) {
        if (tr.kind === 'book') {
          if (!tr.motion) tr.group.position.set(tr.baseX, tr.baseY + Math.sin(t * 2 + tr.baseX) * 0.12, tr.z)
          tr.group.rotation.y = Math.sin(t * 1.4 + tr.baseX) * 0.14
        } else if (tr.kind === 'enemy' && tr.marker && !tr.solved) {
          tr.marker.rotation.y += dt * 2.4
          tr.marker.position.y = (tr.enemy?.h || 0.8) + 0.55 + Math.sin(t * 3) * 0.1
        }
      }
    }
    for (const c of this.coins) {
      if (c.taken) continue
      c.mesh.rotation.y += dt * 2.6
      c.mesh.position.y = c.y + Math.sin(t * 3 + c.phase) * 0.1
    }
    for (const e of this.enemies) {
      if (!e.alive) continue
      if (e.wings) {
        const flap = Math.sin(t * 10 + e.phase) * 0.5
        e.wings[0].rotation.y = flap
        e.wings[1].rotation.y = -flap
      }
      if (e.shieldMesh) e.shieldMesh.rotation.z += dt * 2
    }
    for (const gear of this.gears) {
      gear.angle += dt * gear.def.speed * this.settings.mechSpeed
      gear.mesh.rotation.z = gear.angle
    }
    for (const w of this.windZones) {
      w.t += dt
      w.mesh.children.forEach((child, i) => {
        child.position.x += dt * w.def.force * 0.25
        if (child.position.x > w.def.w / 2) child.position.x = -w.def.w / 2
        child.material.opacity = 0.16 + Math.abs(Math.sin(w.t * 2 + i)) * 0.2
      })
    }
    for (const h of this.hazards) {
      h.mesh.material.opacity = (h.def.type === 'water' ? 0.5 : 0.8) + Math.sin(t * 2.4 + h.def.x) * 0.08
      h.bubbles.children.forEach((b, i) => {
        b.position.y = h.currentY + 0.2 + (Math.sin(t * 1.7 + i * 1.3) * 0.5 + 0.5) * (h.currentH - 0.3)
      })
    }
    if (this.bossObj && !this.bossObj.defeated) {
      this.bossObj.t += dt
      this.bossObj.group.position.y = this.bossObj.baseY + Math.sin(this.bossObj.t * 1.6) * 0.25
      this.bossObj.eye.scale.setScalar(1 + Math.sin(this.bossObj.t * 3) * 0.08)
    }
    if (this.endGate) {
      if (this.endGate.openT > 0) {
        this.endGate.openT = Math.max(0, this.endGate.openT - dt)
        this.endGate.door.position.y = 1.6 + (1 - this.endGate.openT / 1.2) * 3.2
        this.endGate.door.visible = this.endGate.openT > 0
        this.endGate.eye.material.opacity = Math.max(0, this.endGate.openT / 1.2) * 0.8
      }
    }
    if (this.character) {
      const running = this.state === 'running' && Math.abs(this.player.vx) > 0.4
      this.character.visual.scale.x = this.player.facing
      animateCharacter(this.character, t, running, dt)
    }
  }

  updateVisuals(dt) {
    const p = this.player
    this.playerRoot.position.set(p.x, p.y, 0)
    if (p.invuln > 0) {
      this.character.root.visible = Math.floor(this.elapsed * 18) % 2 === 0
    } else {
      this.character.root.visible = true
    }
    // 相机跟随
    const half = this.viewW / 2
    const maxX = Math.max(half, levelWidth(this.level) - half)
    const target = clamp(p.x + 3.2, half, maxX)
    this.camera.position.x += (target - this.camera.position.x) * Math.min(1, dt / 0.15)
    this.camera.position.y = VIEW_H / 2
    if (this.cameraShake > 0.01 && this.settings.screenShake !== false) {
      this.camera.position.x += (Math.random() - 0.5) * this.cameraShake
      this.camera.position.y += (Math.random() - 0.5) * this.cameraShake
      this.cameraShake *= 0.9
    } else if (this.settings.screenShake === false) {
      this.cameraShake = 0
    }
    if (this.bgMesh) {
      const progress = clamp(p.x / levelWidth(this.level), 0, 1)
      this.bgMesh.position.x = (progress - 0.5) * -1.2
    }
    this.updateParticles(dt)
  }

  step(dt) {
    const p = this.player
    this.questionCool = Math.max(0, this.questionCool - dt)
    this.bossCool = Math.max(0, this.bossCool - dt)
    p.invuln = Math.max(0, p.invuln - dt)
    p.coyote = p.onGround ? COYOTE : Math.max(0, p.coyote - dt)
    p.jumpBuffer = Math.max(0, p.jumpBuffer - dt)
    this.respawnDelay = Math.max(0, this.respawnDelay - dt)

    if (this.input.pressed('jump')) p.jumpBuffer = JUMP_BUFFER
    const jumpHeld = this.input.isDown('jump')
    const dir = (this.input.isDown('moveRight') ? 1 : 0) - (this.input.isDown('moveLeft') ? 1 : 0)
    if (dir) p.facing = dir
    p.vx = approach(p.vx, dir * this.maxSpeed, (this.maxSpeed / ACCEL_TIME) * dt)
    if (!dir) p.vx = approach(p.vx, 0, (this.maxSpeed / ACCEL_TIME) * 0.85 * dt)

    if (p.jumpBuffer > 0 && (p.onGround || p.coyote > 0)) {
      p.vy = jumpHeld ? this.jumpLong : this.jumpShort
      p.jumpBuffer = 0
      p.coyote = 0
      p.onGround = false
      p.groundRef = null
      playSfx('jump')
      this.burst(p.x, p.y + 0.1, 0xcfeaff, 4, 2)
    }
    if (!jumpHeld && p.vy > 0) p.vy *= 1 - Math.min(0.9, dt * 18)

    // 风场
    for (const w of this.windZones) {
      if (this.settings.hazardsEnabled === false) continue
      if (p.x > w.def.x && p.x < w.def.x + w.def.w && p.y + p.h > w.def.y && p.y < w.def.y + w.def.h) {
        p.vx += w.def.force * dt * 1.6
        p.vx = clamp(p.vx, -this.maxSpeed * 1.7, this.maxSpeed * 1.7)
      }
    }

    // 移动平台先移动，把位移带给站在上面的玩家
    for (const mp of this.dynamicPlatforms) {
      mp.phase += dt * mp.speed * this.settings.mechSpeed
      const prevX = mp.x
      const prevY = mp.y
      const offset = Math.sin(mp.phase) * mp.range
      if (mp.moveAxis === 'x') mp.x = mp.baseX + offset
      else mp.y = mp.baseY + offset
      mp.dx = mp.x - prevX
      mp.dy = mp.y - prevY
      // 几何按绝对坐标构建，group 只承载相对基础位置的偏移
      mp.group.position.set(mp.x - mp.baseX, mp.y - mp.baseY, 0)
      if (p.groundRef === mp) {
        p.x += mp.dx
        p.y += mp.dy
      }
    }

    p.vy += GRAVITY * dt
    if (p.vy < -22) p.vy = -22
    p.onGround = false
    p.groundRef = null

    const solids = this.collectSolids()
    // X 轴
    p.x += p.vx * dt
    for (const s of solids) {
      if (s.oneway) continue
      const b = this.playerBox()
      const sb = boxOf(s)
      if (!overlaps(b, sb)) continue
      if (p.vx > 0) p.x = s.x - p.w / 2 - 0.001
      else if (p.vx < 0) p.x = s.x + s.w + p.w / 2 + 0.001
      p.vx = 0
    }
    // Y 轴
    const prevY = p.y
    p.y += p.vy * dt
    for (const s of solids) {
      const b = this.playerBox()
      const sb = boxOf(s)
      if (!overlaps(b, sb)) continue
      if (s.oneway) {
        if (p.vy <= 0 && prevY >= s.y + s.h - 0.2) {
          p.y = s.y + s.h
          p.vy = 0
          p.onGround = true
          p.groundRef = s.movingRef || s
        }
        continue
      }
      if (p.vy <= 0) {
        p.y = s.y + s.h
        p.vy = 0
        p.onGround = true
        p.groundRef = s.movingRef || s
      } else {
        p.y = s.y - p.h
        p.vy = 0
        this.burst(p.x, p.y + p.h, 0xffe08a, 3, 2)
      }
    }
    p.x = clamp(p.x, p.w / 2, levelWidth(this.level) - p.w / 2)

    // 移动触发点与「触碰即答题」
    this.updateTriggers(dt)
    if (this.state !== 'running') return

    // 书页顶撞触发
    if (p.vy > -0.2 && this.state === 'running') {
      const head = p.y + p.h
      for (const tr of this.triggers) {
        if (tr.kind !== 'book' || tr.solved || tr.mode !== 'bump' || tr.cooldown > 0) continue
        if (Math.abs(p.x - tr.x) < 1.1 && head > tr.y - 0.95 && head < tr.y + 0.1) {
          this.openQuestion(tr)
          break
        }
      }
    }
    if (this.state !== 'running') return

    this.collectCoins()
    this.updateEnemies(dt)
    this.updateCheckpoints()
    this.checkHazards(dt)
    this.updateBarriers()
    this.updateBossTrigger(dt)
    this.updateHint()
    this.checkFinish()

    if (this.input.pressed('interact')) this.tryInteract()
    if (this.input.pressed('pause')) this.emit('pause-request', {})
    if (this.input.pressed('custom')) this.emit('custom-request', {})
  }

  playerBox() {
    return { x1: this.player.x - this.player.w / 2, x2: this.player.x + this.player.w / 2, y1: this.player.y, y2: this.player.y + this.player.h }
  }

  collectSolids() {
    const list = (this.level.platforms || []).map((pl) => ({ ...pl, oneway: pl.type === 'oneway' }))
    for (const mp of this.dynamicPlatforms) {
      list.push({ x: mp.x, y: mp.y, w: mp.w, h: mp.h, oneway: false, moving: true, movingRef: mp })
    }
    for (const b of this.barriers) {
      if (!b.open) list.push({ x: b.def.x, y: b.def.y, w: b.def.w, h: b.def.h, oneway: false, barrier: true })
    }
    return list
  }

  collectCoins() {
    const b = this.playerBox()
    for (const c of this.coins) {
      if (c.taken) continue
      if (Math.abs(c.x - this.player.x) < 0.7 && Math.abs(c.y - (this.player.y + this.player.h * 0.55)) < 0.9) {
        c.taken = true
        c.mesh.visible = false
        this.coinCount += 1
        this.score += 10
        playSfx('coin')
        this.burst(c.x, c.y, 0xffd35c, 5, 3)
        if (this.coinCount % 10 === 0 && this.hp < this.maxHp) {
          this.hp = Math.min(this.maxHp, this.hp + 1)
          this.emit('toast', { text: '连续收集 10 枚知识碎片，恢复 1 颗心', tone: 'success' })
        }
      }
    }
    void b
  }

  updateTriggers(dt) {
    if (this.state !== 'running') return
    const b = this.playerBox()
    for (const tr of this.triggers) {
      tr.cooldown = Math.max(0, tr.cooldown - dt)
      if (tr.kind === 'enemy') {
        if (tr.enemy) {
          tr.x = tr.enemy.x
          tr.y = tr.enemy.y
        }
        continue
      }
      if (tr.solved) continue
      if (tr.motion) {
        tr.motionPhase += dt * tr.motion.speed
        const offset = Math.sin(tr.motionPhase) * tr.motion.range
        if (tr.motion.axis === 'x') tr.x = tr.baseX + offset
        else tr.y = tr.baseY + offset
        tr.group.position.set(tr.x, tr.y, tr.z)
      }
      if (tr.cooldown > 0 || tr.mode !== 'touch') continue
      if (tr.kind === 'book') {
        if (overlaps(b, { x1: tr.x - 0.9, x2: tr.x + 0.9, y1: tr.y - 0.8, y2: tr.y + 0.8 })) {
          this.openQuestion(tr)
          return
        }
      } else if (tr.kind === 'gate') {
        if (overlaps(b, { x1: tr.x - 1.2, x2: tr.x + 1.2, y1: tr.y, y2: tr.y + 3.8 })) {
          this.openQuestion(tr)
          return
        }
      }
    }
  }

  updateEnemies(dt) {
    const combat = this.settings.enemiesEnabled !== false
    const b = this.playerBox()
    for (const e of this.enemies) {
      if (!e.alive) continue
      if (!combat && !e.quizTrigger) continue
      const quiz = e.quizTrigger
      if (quiz?.motion) {
        quiz.motionPhase += dt * quiz.motion.speed
        const offset = Math.sin(quiz.motionPhase) * quiz.motion.range
        if (quiz.motion.axis === 'x') {
          e.x = e.baseX + offset
          e.group.scale.x = offset === 0 ? e.dir : Math.sign(offset) || 1
        } else {
          e.y = e.baseY + offset
        }
      } else if (e.def.type === 'crawler' || e.def.type === 'elite') {
        if (!quiz) {
          const min = e.def.patrol?.min ?? e.baseX - 2.5
          const max = e.def.patrol?.max ?? e.baseX + 2.5
          const speed = e.def.type === 'elite' ? 0.9 : 1.4
          e.x += e.dir * speed * dt
          if (e.x < min) { e.x = min; e.dir = 1 }
          if (e.x > max) { e.x = max; e.dir = -1 }
          e.group.scale.x = e.dir
        }
      } else if (e.def.type === 'bouncer') {
        e.phase += dt * 2.6
        e.y = e.baseY + (Math.sin(e.phase) * 0.5 + 0.5) * 1.2
      } else if (e.def.type === 'flyer') {
        e.phase += dt * 1.3
        const range = e.def.range || 4
        e.x = e.baseX + Math.sin(e.phase) * range
        e.y = e.baseY + Math.cos(e.phase * 1.6) * 0.7
      }
      e.group.position.set(e.x, e.y, 0.3)
      if (quiz) {
        quiz.x = e.x
        quiz.y = e.y
        quiz.cooldown = Math.max(0, quiz.cooldown - dt)
      }
      const eb = { x1: e.x - e.w / 2, x2: e.x + e.w / 2, y1: e.y, y2: e.y + e.h }
      if (!overlaps(b, eb)) continue
      if (quiz && !quiz.solved && quiz.cooldown <= 0) {
        this.openQuestion(quiz)
        return
      }
      if (quiz) continue
      if (!combat) continue
      const stomping = e.stompable && this.player.vy < -1.5 && this.player.y >= e.y + e.h - 0.45
      if (stomping) {
        if (e.def.type === 'elite' && e.shield > 0) {
          e.shield -= 1
          if (e.shieldMesh) e.shieldMesh.visible = false
          this.player.vy = 7
          playSfx('stomp')
          this.burst(e.x, e.y + 0.7, 0x9fe8ff, 6, 4)
          this.emit('toast', { text: `厚书守卫护盾破碎（还需 ${e.shield} 次）`, tone: 'warn' })
          continue
        }
        e.alive = false
        e.group.visible = false
        this.score += 20
        this.player.vy = 8
        playSfx('stomp')
        this.burst(e.x, e.y + 0.5, 0x9dff6a, 7, 4.5)
      } else {
        this.hurtPlayer(1, e.x)
        this.player.vy = 5
      }
    }
  }

  updateCheckpoints() {
    for (const cp of this.checkpointObjs) {
      if (cp.active) continue
      if (Math.abs(this.player.x - cp.def.x) < 1 && Math.abs(this.player.y - cp.def.y) < 2.2) {
        cp.active = true
        cp.flag.material.color.set(0x9dff6a)
        cp.lamp.material.color.set(0x9dff6a)
        this.respawnPoint = { x: cp.def.x, y: cp.def.y }
        playSfx('checkpoint')
        this.emit('toast', { text: '检查点已点亮', tone: 'success' })
      }
    }
  }

  checkHazards(dt) {
    if (this.settings.hazardsEnabled === false) return
    if (this.player.y < -2.5) {
      this.hurtPlayer(1, this.player.x)
      if (this.state === 'running') this.respawnAtCheckpoint()
      return
    }
    const b = this.playerBox()
    for (const h of this.hazards) {
      if (h.def.rising) {
        h.currentH = Math.min(h.def.rising.to, h.currentH + h.def.rising.speed * dt * this.settings.mechSpeed)
        h.mesh.scale.y = h.currentH
        h.mesh.position.y = h.def.y + h.currentH / 2
      }
      const hb = { x1: h.def.x, x2: h.def.x + h.def.w, y1: h.currentY, y2: h.currentY + h.currentH }
      if (overlaps(b, hb)) {
        this.hurtPlayer(1, hb.x1 + h.def.w / 2)
        if (this.state === 'running') this.respawnAtCheckpoint()
        return
      }
    }
  }

  updateBarriers() {
    for (const b of this.barriers) {
      if (b.open) continue
      if (b.def.unlock && this.triggers.some((t) => t.def.triggerId === b.def.unlock && t.solved)) this.openBarrier(b.def.id)
    }
  }

  openBarrier(unlockId) {
    for (const b of this.barriers) {
      if (b.def.unlock !== unlockId || b.open) continue
      b.open = true
      b.group.visible = false
      playSfx('gate')
      this.burst(b.def.x, b.def.y + b.def.h / 2, 0x9fe8ff, 8, 5)
    }
  }

  updateBossTrigger(dt) {
    if (!this.level.boss || !this.bossObj || this.bossObj.defeated || !this.settings.bossEnabled) return
    if (this.state !== 'running' || this.questionCool > 0 || this.bossCool > 0) return
    const tr = this.triggers.find((t) => t.kind === 'boss' && !t.solved)
    if (!tr) return
    if (this.player.x > tr.x - 1.5) {
      this.openQuestion(tr)
    }
  }

  updateHint() {
    this.interactHint = ''
    if (this.state !== 'running') return
    const midY = this.player.y + this.player.h / 2
    for (const tr of this.triggers) {
      if (tr.solved) continue
      if (tr.kind === 'enemy') {
        if (tr.enemy?.alive && Math.abs(this.player.x - tr.x) < 2.8 && Math.abs(midY - (tr.y + 0.6)) < 2.4) {
          this.interactHint = '当心：碰到这只怪物就要答题'
          return
        }
        continue
      }
      if (tr.kind === 'book') {
        if (Math.abs(this.player.x - tr.x) < 1.8 && Math.abs(midY - tr.y) < 2.2) {
          this.interactHint =
            tr.mode === 'touch' ? '走进绿色书页光环，自动开始答题' : tr.mode === 'interact' ? '按交互键打开书页挑战' : '跳起顶一下书页方块，开始答题'
          return
        }
      } else if (tr.kind === 'gate') {
        if (Math.abs(this.player.x - tr.x) < 2.2 && Math.abs(this.player.y - tr.y) < 3) {
          this.interactHint = tr.mode === 'touch' ? '走进知识之门，自动开始答题' : '按交互键回答终点知识门'
          return
        }
      }
    }
  }

  tryInteract() {
    if (this.state !== 'running') return
    for (const tr of this.triggers) {
      if (tr.solved || tr.kind === 'boss' || tr.kind === 'enemy') continue
      if (tr.kind === 'book') {
        if (Math.abs(this.player.x - tr.x) < 1.9 && Math.abs(this.player.y + this.player.h / 2 - tr.y) < 2.4) {
          this.openQuestion(tr)
          return
        }
      } else if (tr.kind === 'gate') {
        if (Math.abs(this.player.x - tr.x) < 2.3 && Math.abs(this.player.y - tr.y) < 3.1) {
          this.openQuestion(tr)
          return
        }
      }
    }
  }

  openQuestion(trigger) {
    if (this.state !== 'running') return
    this.state = 'question'
    this.currentTrigger = trigger
    this.input.setEnabled(false)
    this.input.clearPressed()
    playSfx('click')
    const kind = trigger.kind === 'boss' ? 'boss' : trigger.kind === 'gate' ? 'gate' : trigger.kind === 'enemy' ? 'enemy' : 'book'
    this.emit('question', {
      triggerId: trigger.def.triggerId,
      kind,
      phase: kind === 'boss' ? this.bossHits : 0,
      hp: this.hp,
      maxHp: this.maxHp
    })
    this.emit('state', this.snapshot())
  }

  submitAnswer(correct) {
    if (this.state !== 'question' || !this.currentTrigger) return { hp: this.hp, dead: false }
    const tr = this.currentTrigger
    this.attempts += 1
    let dead = false
    this.pendingRespawn = false
    tr.cooldown = 1.2
    if (correct) {
      this.correct += 1
      this.score += 100
      if (this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + 1)
      playSfx('correct')
      if (tr.kind === 'book') {
        tr.solved = true
        tr.motion = null
        tr.baseX = tr.x
        tr.baseY = tr.y
        tr.group.children.forEach((c) => {
          if (c.material?.color) c.material.color.set(0xffe08a)
        })
        this.burst(tr.x, tr.y, 0xffd166, 10, 5)
        this.emit('toast', { text: '答对了！书页方块变成可站立平台', tone: 'success' })
        this.level.platforms.push({ x: tr.x - 1.2, y: tr.y - 0.35, w: 2.4, h: 0.45, type: 'floating' })
        this.spawnBridge(tr.x - 1.2, tr.y - 0.35, 2.4)
        this.openBarrier(tr.def.triggerId)
      } else if (tr.kind === 'gate') {
        tr.solved = true
        this.endGateSolved = true
        this.openEndGate()
        this.emit('toast', { text: '知识之门已开启，继续前进！', tone: 'success' })
      } else if (tr.kind === 'enemy') {
        tr.solved = true
        if (tr.enemy) {
          tr.enemy.alive = false
          tr.enemy.group.visible = false
          this.burst(tr.enemy.x, tr.enemy.y + 0.5, 0xffd166, 12, 5)
          this.score += 20
        }
        this.emit('toast', { text: '答对了！答题怪物心服口服地消失了', tone: 'success' })
      } else {
        this.damageBoss()
      }
    } else {
      if (!this.settings.infiniteHp) this.hp -= 1
      playSfx('wrong')
      this.cameraShake = 0.5
      if (tr.kind === 'boss') {
        this.bossAttack()
        this.emit('toast', { text: '答错了：Boss 发动反击，再试一次', tone: 'error' })
      } else if (tr.kind === 'book') {
        this.pendingRespawn = true
        this.emit('toast', { text: '答错了，扣 1 颗心，回到检查点', tone: 'error' })
      } else if (tr.kind === 'enemy') {
        const away = this.player.x < tr.x ? -1 : 1
        this.player.x = clamp(this.player.x + away * 1.8, 0.6, levelWidth(this.level) - 0.6)
        this.player.vx = away * 4
        tr.cooldown = 2
        this.emit('toast', { text: '答错了，扣 1 颗心，怪物把你撞开', tone: 'error' })
      } else {
        if (tr.mode === 'touch') {
          const away = this.player.x < tr.x ? -1 : 1
          this.player.x = clamp(this.player.x + away * 1.6, 0.6, levelWidth(this.level) - 0.6)
          this.player.vx = away * 3.5
          tr.cooldown = 1.8
        }
        this.emit('toast', { text: '答错了，扣 1 颗心，可原地重试知识门', tone: 'error' })
      }
    }
    dead = this.hp <= 0 && !this.settings.infiniteHp
    this.emit('state', this.snapshot())
    return { hp: this.hp, dead, bossHits: this.bossHits, bossDefeated: this.bossDefeated }
  }

  spawnBridge(x, y, w) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.4, 1),
      new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.85, toneMapped: false })
    )
    mesh.position.set(x + w / 2, y + 0.2, 0.6)
    this.world.add(mesh)
    this.bridgeMeshes = this.bridgeMeshes || []
    this.bridgeMeshes.push(mesh)
  }

  damageBoss() {
    if (!this.bossObj || this.bossObj.defeated) return
    this.bossHits += 1
    const ring = this.bossObj.rings[this.bossObj.rings.length - this.bossHits]
    if (ring) {
      ring.visible = false
      this.burst(this.bossObj.group.position.x, this.bossObj.group.position.y, 0x9fe8ff, 12, 7)
    }
    playSfx('boss')
    const max = this.level.boss?.phases || 3
    this.emit('boss', { hits: this.bossHits, max })
    if (this.bossHits >= max) {
      this.bossObj.defeated = true
      this.bossDefeated = true
      this.bossObj.group.scale.set(1, 0.05, 1)
      setTimeout(() => { if (!this.disposed) this.bossObj.group.visible = false }, 500)
      const tr = this.triggers.find((t) => t.kind === 'boss')
      if (tr) tr.solved = true
      this.openBarrier('boss')
      this.endGateSolved = true
      this.openEndGate()
      playSfx('clear')
      this.emit('toast', { text: '错题吞噬者被击败！星核之门已开启', tone: 'success' })
    } else {
      this.emit('toast', { text: `Boss 护盾破碎 ${this.bossHits} / ${max}，继续答题`, tone: 'success' })
    }
  }

  bossAttack() {
    if (!this.bossObj) return
    const mat = new THREE.MeshBasicMaterial({ color: 0xff3e63, toneMapped: false })
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 8), mat)
    mesh.position.copy(this.bossObj.group.position)
    this.world.add(mesh)
    const p = this.player
    this.projectiles.push({
      mesh,
      x: mesh.position.x,
      y: mesh.position.y,
      vx: (p.x - mesh.position.x) * 1.1,
      vy: (p.y + p.h / 2 - mesh.position.y) * 1.1,
      life: 2.4
    })
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i]
      pr.life -= dt
      pr.x += pr.vx * dt
      pr.y += pr.vy * dt
      pr.mesh.position.set(pr.x, pr.y, 1)
      const b = this.playerBox()
      if (pr.life <= 0 || (pr.x > b.x1 - 0.4 && pr.x < b.x2 + 0.4 && pr.y > b.y1 - 0.4 && pr.y < b.y2 + 0.4)) {
        if (pr.life > 0) {
          this.hurtPlayer(1, pr.x)
        }
        this.world.remove(pr.mesh)
        pr.mesh.geometry.dispose()
        pr.mesh.material.dispose()
        this.projectiles.splice(i, 1)
      }
    }
  }

  hurtPlayer(amount, sourceX) {
    if (this.state !== 'running') return
    if (this.settings.infiniteHp) return
    if (this.player.invuln > 0) return
    this.hp -= amount
    this.player.invuln = 1.2
    this.cameraShake = 0.45
    playSfx('hurt')
    this.burst(this.player.x, this.player.y + 0.8, 0xff3e63, 8, 4)
    if (sourceX != null) {
      this.player.vx = this.player.x < sourceX ? -4 : 4
      this.player.vy = 4
    }
    this.emit('state', this.snapshot())
    if (this.hp <= 0) this.startFail()
  }

  startFail() {
    if (this.state === 'failed') return
    this.hp = 0
    this.state = 'failed'
    this.input.setEnabled(false)
    this.failCount += 1
    this.failTimer = 3
    playSfx('wrong')
    this.emit('failed', { count: this.failCount, canSkip: this.failCount >= 3 })
    this.emit('state', this.snapshot())
  }

  respawnAfterFail() {
    this.hp = this.maxHp
    this.respawnAtCheckpoint()
    this.state = 'running'
    this.input.setEnabled(true)
    this.emit('toast', { text: '已在检查点复活，生命回满', tone: 'info' })
    this.emit('state', this.snapshot())
  }

  respawnAtCheckpoint() {
    const p = this.player
    p.x = this.respawnPoint.x
    p.y = this.respawnPoint.y + 0.1
    p.vx = 0
    p.vy = 0
    p.invuln = 2
    p.onGround = false
    p.groundRef = null
    this.pendingRespawn = false
    this.currentTrigger = null
    this.emit('respawn', { x: p.x, y: p.y })
  }

  finishQuestion() {
    if (this.state !== 'question') return
    this.questionCool = 1.2
    this.bossCool = 1.4
    this.currentTrigger = null
    if (this.hp <= 0 && !this.settings.infiniteHp) {
      this.startFail()
      return
    }
    if (this.settings.infiniteHp) this.hp = Math.max(1, this.hp)
    if (this.pendingRespawn) {
      this.respawnAtCheckpoint()
    }
    this.state = 'running'
    this.input.setEnabled(true)
    this.emit('state', this.snapshot())
  }

  skipLevel() {
    if (this.finished) return
    this.finished = true
    this.state = 'clear'
    this.input.setEnabled(false)
    this.emit('level-clear', this.clearPayload(true))
  }

  openEndGate() {
    if (!this.endGate) return
    this.endGateOpen = true
    this.endGate.openT = 1.2
    playSfx('gate')
    this.burst(this.endGate.def.x, this.endGate.def.y + 2, 0x9fe8ff, 12, 6)
  }

  checkFinish() {
    if (this.finished || !this.endGateOpen) return
    if (Math.abs(this.player.x - this.level.endPoint.x) < 2.4 && Math.abs(this.player.y - this.level.endPoint.y) < 3.2) {
      this.finished = true
      this.state = 'clear'
      this.input.setEnabled(false)
      playSfx('clear')
      this.burst(this.player.x, this.player.y + 1, 0xffd166, 16, 7)
      this.emit('level-clear', this.clearPayload(false))
      this.emit('state', this.snapshot())
    }
  }

  clearPayload(skipped) {
    const ratio = this.attempts ? this.correct / this.attempts : 0
    const stars = skipped ? 0 : ratio >= 1 ? 3 : ratio >= 0.8 ? 2 : 1
    return {
      levelId: this.level.levelId,
      levelName: this.level.levelName,
      skipped: !!skipped,
      stars,
      score: this.score,
      time: Math.round(this.elapsed),
      coins: this.coinCount,
      hp: this.hp,
      correct: this.correct,
      attempts: this.attempts,
      accuracy: Math.round(ratio * 100),
      bossHits: this.bossHits
    }
  }

  pause(reason = 'menu') {
    if (this.state !== 'running' && this.state !== 'countdown') return false
    this.state = 'paused'
    this.pauseReason = reason
    this.input.setEnabled(false)
    this.emit('state', this.snapshot())
    return true
  }

  resumeFromMenu(seconds = 1) {
    if (this.state !== 'paused') return
    this.countdown = seconds
    this.lastCountdownTick = seconds + 1
    this.state = 'countdown'
    this.input.setEnabled(false)
  }

  applySettings(next = {}) {
    Object.assign(this.settings, next)
    if (next.quality && this.renderer) {
      const cap = next.quality === 'low' ? 1 : 2
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap))
    }
    if (next.screenShake === false) this.cameraShake = 0
    if (next.enemiesEnabled === false) {
      for (const e of this.enemies) e.group.visible = false
    } else if (next.enemiesEnabled === true) {
      for (const e of this.enemies) if (e.alive) e.group.visible = true
    }
    if (next.hazardsEnabled === false) {
      for (const h of this.hazards) {
        h.mesh.visible = false
        h.bubbles.visible = false
      }
    } else if (next.hazardsEnabled === true) {
      for (const h of this.hazards) {
        h.mesh.visible = true
        h.bubbles.visible = true
      }
    }
    if (next.bossEnabled === false && this.bossObj && !this.bossObj.defeated) {
      this.bossHits = this.level.boss?.phases || 3
      this.bossDefeated = true
      this.bossObj.defeated = true
      this.bossObj.group.visible = false
      const tr = this.triggers.find((t) => t.kind === 'boss')
      if (tr) tr.solved = true
      this.openBarrier('boss')
      this.endGateSolved = true
      this.openEndGate()
      this.emit('toast', { text: '已关闭 Boss，终点门直接开启', tone: 'info' })
    }
  }

  snapshot() {
    return {
      state: this.state,
      levelId: this.level?.levelId,
      levelName: this.level?.levelName,
      hp: Math.max(0, this.hp),
      maxHp: this.maxHp,
      score: this.score,
      coins: this.coinCount,
      attempts: this.attempts,
      correct: this.correct,
      bossHits: this.bossHits,
      bossMax: this.level?.boss?.phases || 3,
      bossDefeated: this.bossDefeated,
      progress: clamp(this.player.x / levelWidth(this.level), 0, 1),
      time: Math.round(this.elapsed),
      hint: this.interactHint,
      endGateOpen: this.endGateOpen
    }
  }

  debugTeleport(x, y) {
    this.player.x = x
    this.player.y = y
    this.player.vx = 0
    this.player.vy = 0
    this.player.onGround = false
  }

  destroy() {
    if (this.disposed) return
    this.disposed = true
    cancelAnimationFrame(this.raf)
    window.removeEventListener('resize', this.resizeHandler)
    this.input.dispose()
    for (const pr of this.projectiles) {
      pr.mesh.geometry.dispose()
      pr.mesh.material.dispose()
    }
    this.scene?.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose()
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const m of mats) {
          if (m.map && m.map !== this.bgTexture) m.map.dispose?.()
          m.dispose?.()
        }
      }
    })
    this.bgTexture?.dispose?.()
    this.renderer?.dispose()
    if (this.renderer?.domElement?.parentNode) this.renderer.domElement.parentNode.removeChild(this.renderer.domElement)
    if (window.__island === this) delete window.__island
    this.renderer = null
    this.scene = null
  }
}
