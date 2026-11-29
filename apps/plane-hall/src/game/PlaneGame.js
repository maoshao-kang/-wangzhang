// 学习点：Three.js 场景与游戏循环全部封装在普通类里，
// Vue 只接收 HUD 快照和题目事件，绝不把 Object3D 放进 reactive。
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { Input } from './input.js'
import {
  makeShip, makeEnemy, makeBoss, makeCardTexture, makeGlowTexture, makeNebulaTexture
} from './visuals.js'
import { gradeQuestion } from '../quiz/grade.js'
import { playSfx } from '../audio.js'

const OPTION_IDS = ['a', 'b', 'c', 'd']
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const rand = (a, b) => a + Math.random() * (b - a)

const ENEMY_SPECS = {
  scout: { hp: 1, speed: 3.6, radius: 0.42, score: 10, name: '侦察机' },
  gunner: { hp: 2, speed: 1.9, radius: 0.62, score: 20, name: '炮艇' },
  tank: { hp: 4, speed: 1.15, radius: 0.82, score: 35, name: '装甲舰' }
}

export function computeBossHp(questionCount, strengthPct = 100) {
  const n = Math.max(1, Number(questionCount) || 0)
  const rate = clamp((Number(strengthPct) || 100) / 100, 0.5, 2)
  return Math.max(1, Math.round(25 * Math.max(1, n - 1) * rate))
}

class PlaneGame {
  constructor(mount, { settings = {}, callbacks = {} } = {}) {
    this.mount = mount
    this.cb = callbacks
    this.settings = { ...settings }
    this.state = 'idle'
    this.paused = false
    this.destroyed = false

    this.questions = []
    this.qi = 0
    this.currentQuestion = null
    this.questionActive = false
    this.qDuration = this.questionSeconds('choice')
    this.qRemain = 0
    this.feedbackLeft = 0
    this.pendingOver = null
    this.startDelay = 0
    this.combo = 0
    this.maxCombo = 0
    this.score = 0
    this.correctCount = 0
    this.answered = 0
    this.kills = 0
    this.hp = Number(this.settings.playerHP) || 100
    this.maxHp = this.hp
    this.shield = 0
    this.bossMax = 25
    this.bossHp = 25
    this.bossHitFlash = 0
    this.phase = 1
    this.invuln = 0
    this.dashTime = 0
    this.dashCd = 0
    this.fireCd = 0
    this.slowScale = 1
    this.shake = 0
    this.hurtFlash = 0
    this.time = 0
    this.spawnTimer = 0.6
    this.bossFireTimer = 1.2
    this.lastHud = 0
    this.lastShotSfx = 0
    this.hovered = -1
    this.isMobile = window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 820

    this.enemyPool = { scout: [], gunner: [], tank: [] }
    this.enemies = []
    this.drops = []
    this.particles = []
    this.damageNumbers = []
    this.playerBullets = []
    this.enemyBullets = []
    this.cards = []
    this.cardTextures = []

    this.init()
  }

  init() {
    const w = this.mount.clientWidth || 960
    const h = this.mount.clientHeight || 600
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(this.pixelRatio())
    this.renderer.setSize(w, h)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.12
    this.renderer.domElement.className = 'plane-canvas'
    this.mount.appendChild(this.renderer.domElement)

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x050b16)
    this.scene.fog = new THREE.Fog(0x050b16, 26, 82)

    this.camera = new THREE.PerspectiveCamera(52, w / h, 0.1, 220)
    this.camera.position.set(0, 12, 11)
    this.camera.lookAt(0, 0.8, -2)

    this.clock = new THREE.Clock()
    this.raycaster = new THREE.Raycaster()
    this.pointer = new THREE.Vector2()

    this.buildEnvironment()
    this.buildPlayer()
    this.buildBoss()
    this.buildCards()
    this.buildPools()
    this.buildComposer(w, h)

    this.input = new Input('plane')
    this.input.attach(window)

    this.onPointerDown = this.handlePointerDown.bind(this)
    this.onPointerMove = this.handlePointerMove.bind(this)
    this.onChoiceKey = this.handleChoiceKey.bind(this)
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown)
    this.renderer.domElement.addEventListener('pointermove', this.onPointerMove)
    window.addEventListener('keydown', this.onChoiceKey)
    this.onResize = () => this.resize()
    window.addEventListener('resize', this.onResize)
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(this.mount)

    this.loop = this.loop.bind(this)
    this.raf = requestAnimationFrame(this.loop)
    this.emitHud(true)
  }

  pixelRatio() {
    const dpr = window.devicePixelRatio || 1
    const q = this.settings.quality || 'auto'
    if (q === 'high') return Math.min(dpr, 2)
    if (q === 'low') return 1
    return Math.min(dpr, this.isMobile ? 1.25 : 1.6)
  }

  bloomEnabled() {
    const q = this.settings.quality || 'auto'
    if (q === 'high') return true
    if (q === 'low') return false
    return !this.isMobile && window.innerWidth >= 900
  }

  buildComposer(w, h) {
    this.composer = new EffectComposer(this.renderer)
    this.composer.setSize(w, h)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.48, 0.45, 0.72)
    this.composer.addPass(this.bloomPass)
    this.useBloom = this.bloomEnabled()
  }

  buildEnvironment() {
    this.scene.add(new THREE.HemisphereLight(0x7fdcff, 0x070b14, 1.05))
    const dir = new THREE.DirectionalLight(0xeaf8ff, 0.65)
    dir.position.set(5, 14, 8)
    this.scene.add(dir)
    const fill = new THREE.PointLight(0x57f2ff, 18, 40, 2)
    fill.position.set(-8, 6, -4)
    this.scene.add(fill)
    const warm = new THREE.PointLight(0xffb84d, 10, 30, 2)
    warm.position.set(7, 4, -12)
    this.scene.add(warm)

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 140),
      new THREE.MeshStandardMaterial({ color: 0x061120, roughness: 0.92, metalness: 0.25 })
    )
    ground.rotation.x = -Math.PI / 2
    ground.position.set(0, 0, -34)
    this.scene.add(ground)

    const grid = new THREE.GridHelper(80, 40, 0x2c7590, 0x123240)
    grid.position.set(0, 0.015, -24)
    grid.material.transparent = true
    grid.material.opacity = 0.42
    this.scene.add(grid)
    this.grid = grid

    const gridFar = new THREE.GridHelper(80, 8, 0x57f2ff, 0x1a4e64)
    gridFar.position.set(0, 0.03, -24)
    gridFar.material.transparent = true
    gridFar.material.opacity = 0.16
    this.scene.add(gridFar)

    const railMat = new THREE.MeshBasicMaterial({ color: 0x57f2ff, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending })
    ;[-10.5, 10.5].forEach((x) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 110), railMat)
      rail.position.set(x, 0.05, -30)
      this.scene.add(rail)
    })

    const starGeo = new THREE.BufferGeometry()
    const positions = []
    for (let i = 0; i < 1500; i++) {
      positions.push(rand(-60, 60), rand(2, 38), rand(-90, 8))
    }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    this.starMat = new THREE.PointsMaterial({ color: 0x9fdcff, size: 0.09, transparent: true, opacity: 0.75, sizeAttenuation: true, depthWrite: false })
    this.stars = new THREE.Points(starGeo, this.starMat)
    this.scene.add(this.stars)

    const nebulaTex = makeNebulaTexture('rgba(87, 242, 255, 0.3)')
    const nebulaTexWarm = makeNebulaTexture('rgba(255, 184, 77, 0.22)')
    const neb1 = new THREE.Sprite(new THREE.SpriteMaterial({ map: nebulaTex, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }))
    neb1.scale.set(70, 34, 1)
    neb1.position.set(-24, 17, -62)
    this.scene.add(neb1)
    const neb2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: nebulaTexWarm, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }))
    neb2.scale.set(52, 26, 1)
    neb2.position.set(28, 10, -58)
    this.scene.add(neb2)
    this.nebulaTex = nebulaTex
    this.nebulaTexWarm = nebulaTexWarm

    const horizon = new THREE.Sprite(new THREE.SpriteMaterial({ map: nebulaTex, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }))
    horizon.scale.set(90, 16, 1)
    horizon.position.set(0, 2, -75)
    this.scene.add(horizon)

    this.glowTexCyan = makeGlowTexture('#57f2ff')
    this.glowTexAmber = makeGlowTexture('#ffb84d')
    this.glowTexGreen = makeGlowTexture('#9dff6a')
    this.glowTexRed = makeGlowTexture('#ff3e63')
  }

  buildPlayer() {
    this.player = makeShip()
    this.player.position.set(0, 1.2, 4.6)
    this.scene.add(this.player)
    this.playerVX = 0
    this.playerVZ = 0
    this.shieldMax = 60
  }

  buildBoss() {
    this.boss = makeBoss()
    this.boss.position.set(0, 3.4, -9.5)
    this.scene.add(this.boss)
    this.bossBase = this.boss.position.clone()
  }

  buildCards() {
    const geo = new THREE.PlaneGeometry(3.5, 2.08)
    const xs = [-5.35, -1.78, 1.78, 5.35]
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: null, transparent: true, opacity: 0.94, depthWrite: false, side: THREE.DoubleSide, toneMapped: false
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(xs[i], 2.0, -1.2)
      mesh.userData.optionId = OPTION_IDS[i]
      mesh.userData.baseY = 2.0
      mesh.visible = false
      this.scene.add(mesh)
      this.cards.push(mesh)
    }
    this.cardsVisible = false
  }

  buildPools() {
    const bulletGeo = new THREE.BoxGeometry(0.07, 0.07, 0.8)
    const bulletMat = new THREE.MeshBasicMaterial({ color: 0x9df7ff, toneMapped: false })
    for (let i = 0; i < 60; i++) {
      const mesh = new THREE.Mesh(bulletGeo, bulletMat)
      mesh.visible = false
      this.scene.add(mesh)
      this.playerBullets.push({ mesh, active: false, speed: 30 })
    }

    const eGeo = new THREE.SphereGeometry(0.13, 8, 6)
    const eMat = new THREE.MeshBasicMaterial({ color: 0xff5674, toneMapped: false })
    const eGlowMat = new THREE.SpriteMaterial({ map: this.glowTexRed, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })
    for (let i = 0; i < 180; i++) {
      const mesh = new THREE.Mesh(eGeo, eMat)
      const glow = new THREE.Sprite(eGlowMat)
      glow.scale.set(0.55, 0.55, 1)
      mesh.add(glow)
      mesh.visible = false
      this.scene.add(mesh)
      this.enemyBullets.push({ mesh, active: false, vx: 0, vz: 0, grazed: false })
    }

    const dropGeo = new THREE.OctahedronGeometry(0.24, 0)
    this.dropMats = {
      repair: new THREE.MeshBasicMaterial({ color: 0x9dff6a, toneMapped: false }),
      shield: new THREE.MeshBasicMaterial({ color: 0x57f2ff, toneMapped: false })
    }
    for (let i = 0; i < 8; i++) {
      const mesh = new THREE.Mesh(dropGeo, this.dropMats.repair)
      mesh.visible = false
      this.scene.add(mesh)
      this.drops.push({ mesh, active: false, type: 'repair' })
    }

    this.particlePool = []
    const colors = { cyan: this.glowTexCyan, amber: this.glowTexAmber, green: this.glowTexGreen, red: this.glowTexRed }
    for (let i = 0; i < 150; i++) {
      const key = Object.keys(colors)[i % 4]
      const mat = new THREE.SpriteMaterial({
        map: colors[key], transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xffffff
      })
      const sprite = new THREE.Sprite(mat)
      sprite.visible = false
      this.scene.add(sprite)
      this.particlePool.push({ sprite, mat, active: false, vx: 0, vy: 0, vz: 0, life: 0, max: 1, color: key })
    }

    for (let i = 0; i < 18; i++) {
      const canvas = document.createElement('canvas')
      canvas.width = 256
      canvas.height = 128
      const tex = new THREE.CanvasTexture(canvas)
      tex.colorSpace = THREE.SRGBColorSpace
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false })
      const sprite = new THREE.Sprite(mat)
      sprite.scale.set(1.5, 0.75, 1)
      sprite.visible = false
      this.scene.add(sprite)
      this.damageNumbers.push({ sprite, mat, canvas, ctx: canvas.getContext('2d'), tex, active: false, life: 0, max: 1 })
    }
  }

  /* ---------- 生命周期 ---------- */

  questionSeconds(type) {
    const key = { choice: 'questionTimeChoice', fill: 'questionTimeFill', short: 'questionTimeShort' }[type]
    const fallback = type === 'choice' ? 20 : 25
    const value = Number(this.settings[key])
    return clamp(Number.isFinite(value) && value > 0 ? value : fallback, 3, 300)
  }

  start(questions) {
    if (!Array.isArray(questions) || !questions.length) return
    this.questions = questions
    this.qi = 0
    this.answered = 0
    this.correctCount = 0
    this.combo = 0
    this.maxCombo = 0
    this.score = 0
    this.kills = 0
    this.currentQuestion = null
    this.questionActive = false
    this.qRemain = 0
    this.feedbackLeft = 0
    this.pendingOver = null
    this.startDelay = 0.8
    this.slowScale = 1
    this.state = 'running'
    this.paused = false
    this.invuln = 0
    this.dashTime = 0
    this.dashCd = 0
    this.fireCd = 0
    this.difficulty = Number(this.settings.difficulty) || 2
    this.maxHp = Math.max(1, Number(this.settings.playerHP) || 100)
    this.hp = this.maxHp
    this.shield = this.difficulty === 1 ? 40 : this.difficulty === 2 ? 18 : 0
    this.bossMax = computeBossHp(this.questions.length, this.settings.bossHpRate)
    this.bossHp = this.bossMax
    this.bossHitFlash = 0
    this.phase = 1
    this.resetBossLook()
    this.boss.visible = true
    this.time = 0
    this.spawnTimer = 0.8
    this.bossFireTimer = 1.2
    this.shake = 0
    this.hurtFlash = 0
    this.clearBattlefield()
    this.player.position.set(0, 1.2, 4.6)
    this.player.visible = true
    this.hideCards()
    this.input.setEnabled(true)
    this.clock.getDelta()
    this.emitHud(true)
    playSfx('start')
  }

  clearBattlefield() {
    for (const e of this.enemies) this.retireEnemy(e)
    this.enemies = []
    for (const b of this.playerBullets) { b.active = false; b.mesh.visible = false }
    for (const b of this.enemyBullets) { b.active = false; b.mesh.visible = false }
    for (const d of this.drops) { d.active = false; d.mesh.visible = false }
    for (const p of this.particlePool) { p.active = false; p.sprite.visible = false }
    for (const n of this.damageNumbers) { n.active = false; n.sprite.visible = false }
  }

  pause() {
    if (this.state !== 'running' || this.paused) return
    this.paused = true
    this.input.setEnabled(false)
    this.emitHud(true)
  }

  resume() {
    if (this.state !== 'running' || !this.paused) return
    this.paused = false
    this.input.setEnabled(true)
    this.clock.getDelta()
    this.emitHud(true)
  }

  applySettings(values = {}) {
    const oldMax = this.maxHp
    const oldQuality = this.settings.quality
    this.settings = { ...this.settings, ...values }
    const newMax = Math.max(1, Number(values.playerHP ?? this.maxHp) || 1)
    if (this.state === 'running' && newMax !== oldMax) {
      if (newMax > oldMax) this.hp = Math.min(newMax, this.hp + (newMax - oldMax))
      else this.hp = Math.min(this.hp, newMax)
      this.maxHp = newMax
    } else if (this.state !== 'running') {
      this.maxHp = newMax
      this.hp = newMax
    }
    if (oldQuality !== this.settings.quality) this.applyQuality()
    this.emitHud(true)
  }

  applyQuality() {
    this.renderer.setPixelRatio(this.pixelRatio())
    this.useBloom = this.bloomEnabled()
    const w = this.mount.clientWidth || 960
    const h = this.mount.clientHeight || 600
    this.renderer.setSize(w, h)
    this.composer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  setVirtualAxis(x, y) {
    const t = 0.28
    this.input.setVirtual('moveLeft', x < -t)
    this.input.setVirtual('moveRight', x > t)
    this.input.setVirtual('moveUp', y < -t)
    this.input.setVirtual('moveDown', y > t)
  }

  setVirtual(action, down) {
    this.input.setVirtual(action, down)
  }

  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    cancelAnimationFrame(this.raf)
    window.removeEventListener('keydown', this.onChoiceKey)
    window.removeEventListener('resize', this.onResize)
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown)
    this.renderer.domElement.removeEventListener('pointermove', this.onPointerMove)
    this.resizeObserver?.disconnect()
    this.input?.detach()
    this.composer?.dispose?.()
    this.scene?.traverse((obj) => {
      obj.geometry?.dispose?.()
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
      for (const m of mats) {
        for (const v of Object.values(m)) if (v && v.isTexture) v.dispose?.()
        m.dispose?.()
      }
    })
    this.scene?.clear?.()
    this.renderer?.dispose?.()
    if (this.renderer?.domElement?.parentNode === this.mount) this.mount.removeChild(this.renderer.domElement)
  }

  /* ---------- 循环 ---------- */

  loop() {
    if (this.destroyed) return
    this.raf = requestAnimationFrame(this.loop)
    const raw = Math.min(this.clock.getDelta(), 0.05)
    const dt = this.paused ? 0 : raw
    this.time += dt
    this.updateAmbient(dt)
    if (this.state === 'running' && !this.paused) {
      const worldDt = dt * (Number(this.settings.gameSpeed) || 1) * this.slowScale
      this.updateStartDelay(dt)
      this.updatePlayer(dt, worldDt)
      this.updateEnemies(dt, worldDt)
      this.updatePlayerBullets(worldDt)
      this.updateEnemyBullets(worldDt, dt)
      this.updateDrops(worldDt)
      this.updateBoss(dt, worldDt)
      this.updateSpawns(dt)
      this.updateQTimer(dt)
      this.updatePending(dt)
      this.updateShortcuts()
      this.player.visible = true
    } else {
      this.updateIdle(dt)
    }
    this.updateParticles(dt)
    this.updateDamageNumbers(dt)
    this.updateCards(dt)
    this.updateCamera(dt)
    this.emitHud()
    if (this.useBloom) this.composer.render()
    else this.renderer.render(this.scene, this.camera)
    this.input.endFrame()
  }

  updateAmbient(dt) {
    this.stars.rotation.y += dt * 0.006
    this.grid.position.z = -24 + ((this.time * 1.3) % 2)
    this.boss.rotation.y += dt * (this.phase === 2 ? 0.22 : 0.12)
    this.boss.position.y = this.bossBase.y + Math.sin(this.time * 1.1) * 0.22
    const rings = this.boss.userData.rings
    rings.forEach((r, i) => {
      r.rotation.z += dt * r.userData.speed * (this.phase === 2 ? 1.9 : 1)
      r.rotation.y += dt * (0.1 + i * 0.03)
    })
    const core = this.boss.userData.core
    core.scale.setScalar(1 + Math.sin(this.time * 2.2) * 0.035)
    const targetFlash = this.bossHitFlash > 0 ? 3.2 : this.phase === 2 ? 1.9 : 1.4
    this.bossHitFlash = Math.max(0, (this.bossHitFlash || 0) - dt * 3)
    this.boss.userData.coreMat.emissiveIntensity += (targetFlash - this.boss.userData.coreMat.emissiveIntensity) * Math.min(1, dt * 8)
  }

  updateIdle(dt) {
    const p = this.player
    p.position.x = Math.sin(this.time * 0.5) * 1.4
    p.position.y = 1.2 + Math.sin(this.time * 1.4) * 0.1
    p.position.z = 4.6
    p.rotation.z = Math.sin(this.time * 0.5) * -0.12
    p.rotation.x = Math.sin(this.time * 0.8) * 0.03
    const shield = p.userData.shield
    if (shield) shield.visible = this.state === 'idle' ? false : shield.visible
    this.shake = Math.max(0, this.shake - dt * 2)
    this.hurtFlash = Math.max(0, this.hurtFlash - dt)
  }

  updateStartDelay(dt) {
    if (this.startDelay > 0) {
      this.startDelay -= dt
      if (this.startDelay <= 0) {
        this.startDelay = 0
        this.nextQuestion()
      }
    }
  }

  /* ---------- 玩家 ---------- */

  updatePlayer(dt, worldDt) {
    const p = this.player
    const ix = (this.input.isDown('moveRight') ? 1 : 0) - (this.input.isDown('moveLeft') ? 1 : 0)
    const iz = (this.input.isDown('moveDown') ? 1 : 0) - (this.input.isDown('moveUp') ? 1 : 0)
    const speed = 7.6 * (this.settings.gameSpeed || 1)
    const targetVX = ix * speed
    const targetVZ = iz * speed * 0.85
    this.playerVX += (targetVX - this.playerVX) * Math.min(1, dt * 12)
    this.playerVZ += (targetVZ - this.playerVZ) * Math.min(1, dt * 12)
    p.position.x = clamp(p.position.x + this.playerVX * dt, -6.2, 6.2)
    p.position.z = clamp(p.position.z + this.playerVZ * dt, 0.4, 7.2)
    p.position.y = 1.2 + Math.sin(this.time * 2.4) * 0.035
    p.rotation.z += (-this.playerVX * 0.035 - p.rotation.z) * Math.min(1, dt * 8)
    p.rotation.x += (this.playerVZ * 0.018 - p.rotation.x) * Math.min(1, dt * 8)

    this.invuln = Math.max(0, this.invuln - dt)
    this.dashCd = Math.max(0, this.dashCd - dt)
    this.dashTime = Math.max(0, this.dashTime - dt)
    if (this.input.pressed('dash') && this.dashCd <= 0) {
      this.dashTime = 0.3
      this.dashCd = 1.3
      this.invuln = this.dashTime
      playSfx('dash')
      this.burst(p.position, 'cyan', 10, 2.8)
    }
    if (this.dashTime > 0) {
      p.position.x += this.playerVX * dt * 1.4
      p.position.z += this.playerVZ * dt * 1.4
      if (Math.random() < 0.5) this.burst(p.position, 'cyan', 1, 1.4)
    }

    this.fireCd -= dt
    if (this.input.isDown('attack') && this.fireCd <= 0) {
      this.fireCd = 0.12
      this.firePlayerBullet()
    }

    const shieldMesh = p.userData.shield
    shieldMesh.visible = this.shield > 0
    if (shieldMesh.visible) {
      shieldMesh.rotation.y += dt * 0.9
      shieldMesh.rotation.x += dt * 0.3
      const ratio = clamp(this.shield / this.shieldMax, 0, 1)
      shieldMesh.material.opacity = 0.08 + ratio * 0.16
      shieldMesh.scale.setScalar(0.88 + ratio * 0.15 + Math.sin(this.time * 3) * 0.02)
    }
    p.userData.engine.scale.setScalar(0.75 + Math.random() * 0.18)
  }

  firePlayerBullet() {
    const p = this.player
    for (const offset of [-0.22, 0.22]) {
      const b = this.playerBullets.find((x) => !x.active)
      if (!b) break
      b.active = true
      b.mesh.visible = true
      b.mesh.position.set(p.position.x + offset, 1.2, p.position.z - 0.9)
      b.mesh.rotation.x = 0
    }
    if (this.time - this.lastShotSfx > 0.24) {
      this.lastShotSfx = this.time
      playSfx('shoot')
    }
  }

  updatePlayerBullets(worldDt) {
    for (const b of this.playerBullets) {
      if (!b.active) continue
      b.mesh.position.z -= 30 * worldDt
      if (b.mesh.position.z < -24) {
        b.active = false
        b.mesh.visible = false
        continue
      }
      for (const e of this.enemies) {
        if (!e.alive) continue
        const dx = b.mesh.position.x - e.mesh.position.x
        const dz = b.mesh.position.z - e.mesh.position.z
        if (dx * dx + dz * dz < (e.radius + 0.15) ** 2) {
          b.active = false
          b.mesh.visible = false
          this.hitEnemy(e)
          break
        }
      }
    }
  }

  /* ---------- 敌人 ---------- */

  spawnEnemy() {
    const density = Number(this.settings.enemyDensity ?? 9)
    if (this.enemies.length >= 12 || density <= 0) return
    const r = Math.random()
    let type = 'scout'
    if (r > 0.86) type = 'tank'
    else if (r > 0.58) type = 'gunner'
    const pool = this.enemyPool[type]
    const mesh = pool.pop() || makeEnemy(type)
    mesh.visible = true
    mesh.position.set(rand(-6, 6), rand(0.95, 1.9), rand(-22, -15))
    if (!mesh.parent) this.scene.add(mesh)
    const spec = ENEMY_SPECS[type]
    const e = {
      mesh, type, hp: spec.hp + (this.difficulty === 3 ? 1 : 0), radius: spec.radius,
      score: spec.score, speed: spec.speed * (this.difficulty === 3 ? 1.18 : this.difficulty === 1 ? 0.85 : 1),
      x0: mesh.position.x, t: rand(0, 6), fireTimer: rand(1.2, 2.6), alive: true,
      spin: rand(-0.6, 0.6)
    }
    this.enemies.push(e)
  }

  retireEnemy(e) {
    e.alive = false
    e.mesh.visible = false
    const pool = this.enemyPool[e.type]
    if (pool && !pool.includes(e.mesh) && pool.length < 8) pool.push(e.mesh)
  }

  hitEnemy(e) {
    e.hp -= 1
    this.burst(e.mesh.position, 'cyan', 3, 1.6)
    if (e.hp <= 0) {
      this.kills += 1
      this.score += e.score
      this.burst(e.mesh.position, e.type === 'tank' ? 'amber' : 'red', e.type === 'tank' ? 22 : 12, 4.2)
      this.shake = Math.max(this.shake, 0.22)
      playSfx('hit')
      const dropChance = Number(this.settings.dropRate ?? 10) / 100
      if (Math.random() < dropChance) this.spawnDrop(e.mesh.position)
      this.retireEnemy(e)
      this.enemies.splice(this.enemies.indexOf(e), 1)
    }
  }

  updateEnemies(dt, worldDt) {
    const player = this.player
    for (const e of [...this.enemies]) {
      if (!e.alive) continue
      e.t += dt
      e.mesh.position.z += e.speed * worldDt
      e.mesh.position.x = clamp(e.x0 + Math.sin(e.t * 1.2 + e.x0) * 1.1, -7.5, 7.5)
      e.mesh.position.y = 1.35 + Math.sin(e.t * 2.2) * 0.12
      e.mesh.rotation.y += dt * e.spin
      e.fireTimer -= dt
      if (e.fireTimer <= 0 && e.mesh.position.z > -17) {
        const density = Number(this.settings.bulletDensity ?? 3)
        const base = e.type === 'gunner' ? 2.5 : e.type === 'tank' ? 3.1 : 0
        if (base > 0) {
          e.fireTimer = base * (1.25 - density * 0.08) * rand(0.85, 1.2) / (this.difficulty === 3 ? 1.25 : 1)
          if (e.type === 'gunner') {
            const dx = player.position.x - e.mesh.position.x
            const dz = player.position.z - e.mesh.position.z
            const len = Math.hypot(dx, dz) || 1
            this.spawnEnemyBullet(e.mesh.position.x, e.mesh.position.z, dx / len, dz / len, 5.4 + density * 0.2)
          } else {
            for (let i = -2; i <= 2; i++) {
              const a = i * 0.22
              this.spawnEnemyBullet(e.mesh.position.x, e.mesh.position.z, Math.sin(a), Math.cos(a), 4.3 + density * 0.2)
            }
          }
        } else {
          e.fireTimer = 3
        }
      }
      const dx = e.mesh.position.x - player.position.x
      const dz = e.mesh.position.z - player.position.z
      if (dx * dx + dz * dz < (e.radius + 0.34) ** 2) {
        this.damagePlayer(12)
        this.burst(e.mesh.position, 'red', 14, 3.5)
        this.retireEnemy(e)
        this.enemies.splice(this.enemies.indexOf(e), 1)
        continue
      }
      if (e.mesh.position.z > 9) {
        this.retireEnemy(e)
        this.enemies.splice(this.enemies.indexOf(e), 1)
      }
    }
  }

  updateSpawns(dt) {
    const density = Number(this.settings.enemyDensity ?? 9)
    if (density <= 0) return
    this.spawnTimer -= dt * (this.slowScale < 1 ? 0.6 : 1)
    if (this.spawnTimer > 0 || this.enemies.length >= 12) return
    const diff = this.difficulty === 3 ? 0.8 : this.difficulty === 1 ? 1.25 : 1
    const interval = Math.max(0.32, (1.55 - density * 0.095) * diff)
    this.spawnEnemy()
    this.spawnTimer = interval * rand(0.75, 1.3)
  }

  /* ---------- 子弹 / 伤害 ---------- */

  spawnEnemyBullet(x, z, nx, nz, speed = 5.6) {
    const b = this.enemyBullets.find((item) => !item.active)
    if (!b) return
    b.active = true
    b.grazed = false
    b.mesh.visible = true
    b.mesh.position.set(x, 1.3, z)
    b.vx = nx * speed
    b.vz = nz * speed
  }

  updateEnemyBullets(worldDt, dt) {
    const p = this.player
    for (const b of this.enemyBullets) {
      if (!b.active) continue
      b.mesh.position.x += b.vx * worldDt
      b.mesh.position.z += b.vz * worldDt
      b.mesh.rotation.x += dt * 3
      const pos = b.mesh.position
      if (pos.z > 11 || pos.z < -30 || Math.abs(pos.x) > 14) {
        b.active = false
        b.mesh.visible = false
        continue
      }
      const dx = pos.x - p.position.x
      const dz = pos.z - p.position.z
      const d2 = dx * dx + dz * dz
      if (!b.grazed && d2 < 0.52 && d2 > 0.05) {
        b.grazed = true
        this.score += 5
        if (Math.random() < 0.4) this.spawnNumber('+5', pos, '#57f2ff')
      }
      if (d2 < 0.2 * 0.2 && this.invuln <= 0 && this.dashTime <= 0) {
        b.active = false
        b.mesh.visible = false
        this.damagePlayer(8)
      }
    }
  }

  damagePlayer(amount) {
    if (this.state !== 'running' || this.invuln > 0 || this.dashTime > 0) return
    let dmg = amount
    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, dmg)
      this.shield -= absorbed
      dmg -= absorbed
    }
    if (dmg > 0) this.hp = Math.max(0, this.hp - dmg)
    this.invuln = 0.45
    this.shake = Math.max(this.shake, 0.65)
    this.hurtFlash = 1
    this.cb.onHurt?.({ amount: amount, hp: this.hp, shield: this.shield })
    playSfx('hit')
    this.emitHud(true)
    if (this.hp <= 0) this.scheduleOver(false, '战机被击毁')
  }

  spawnDrop(pos) {
    const d = this.drops.find((x) => !x.active)
    if (!d) return
    const type = Math.random() < 0.7 ? 'repair' : 'shield'
    d.active = true
    d.type = type
    d.mesh.material = this.dropMats[type]
    d.mesh.visible = true
    d.mesh.position.set(pos.x, 1.2, pos.z)
  }

  updateDrops(worldDt) {
    const p = this.player
    for (const d of this.drops) {
      if (!d.active) continue
      d.mesh.position.z += 2.4 * worldDt
      d.mesh.rotation.y += worldDt * 2
      d.mesh.rotation.x += worldDt * 1.2
      const dx = d.mesh.position.x - p.position.x
      const dz = d.mesh.position.z - p.position.z
      if (dx * dx + dz * dz < 0.9) {
        d.active = false
        d.mesh.visible = false
        if (d.type === 'repair') {
          this.hp = Math.min(this.maxHp, this.hp + 20)
          this.spawnNumber('+20 HP', p.position, '#9dff6a')
        } else {
          this.shield = Math.min(this.shieldMax, this.shield + 20)
          this.spawnNumber('+20 盾', p.position, '#57f2ff')
        }
        playSfx('pickup')
        this.emitHud(true)
      } else if (d.mesh.position.z > 10) {
        d.active = false
        d.mesh.visible = false
      }
    }
  }

  /* ---------- BOSS ---------- */

  resetBossLook() {
    const u = this.boss.userData
    u.coreMat.color.setHex(0x0a2233)
    u.coreMat.emissive.setHex(0x57f2ff)
    u.coreMat.emissiveIntensity = 1.4
    u.shell.material.color.setHex(0x57f2ff)
    u.shell.material.opacity = 0.13
    u.light.color.setHex(0x57f2ff)
    u.glow.material.color.setHex(0xffffff)
    u.rings.forEach((r) => {
      r.material.color.setHex(r.userData.baseColor)
      r.material.opacity = 0.28
    })
  }

  updateBoss(dt, worldDt) {
    if (this.bossHitFlash > 0) this.bossHitFlash -= dt * 2
    if (this.phase === 2) {
      this.boss.userData.glow.material.opacity = 0.55 + Math.sin(this.time * 5) * 0.12
    } else {
      this.boss.userData.glow.material.opacity = 0.45 + Math.sin(this.time * 2) * 0.08
    }
    if (this.hp <= 0 || !this.currentQuestion) return
    const density = Number(this.settings.bulletDensity ?? 3)
    this.bossFireTimer -= dt
    if (this.bossFireTimer > 0 || !this.questionActive) return
    const interval = Math.max(0.55, (1.9 - density * 0.18) * (this.phase === 2 ? 0.62 : 1) * (this.difficulty === 3 ? 0.82 : this.difficulty === 1 ? 1.2 : 1))
    this.bossFireTimer = interval
    const bpos = this.boss.position
    const p = this.player.position
    const base = Math.atan2(p.x - bpos.x, p.z - bpos.z)
    const shots = 3 + Math.round(density * 1.4) + (this.phase === 2 ? 3 : 0)
    for (let i = 0; i < shots; i++) {
      const spread = (this.phase === 2 ? 1.15 : 0.8)
      const a = base + (i - (shots - 1) / 2) * (spread / Math.max(1, shots - 1))
      this.spawnEnemyBullet(bpos.x, bpos.z + 1.8, Math.sin(a), Math.cos(a), 4.4 + density * 0.35 + (this.phase === 2 ? 0.9 : 0))
    }
    if (this.phase === 2) {
      for (let i = 0; i < 4; i++) {
        const a = -0.9 + i * 0.6
        this.spawnEnemyBullet(bpos.x, bpos.z + 1.8, Math.sin(a), Math.cos(a), 3.4 + density * 0.2)
      }
    }
    playSfx('warn')
  }

  damageBoss(amount) {
    if (this.bossHp <= 0) return
    this.bossHp = Math.max(0, this.bossHp - amount)
    this.bossHitFlash = 1
    this.shake = Math.max(this.shake, 0.35)
    this.burst(this.boss.position, 'green', 26, 5)
    this.spawnNumber('-' + amount, this.boss.position.clone().add(new THREE.Vector3(0, 1.8, 0)), '#9dff6a')
    const threshold = this.difficulty === 3 ? 0.6 : this.difficulty === 1 ? 0.4 : 0.5
    if (this.phase === 1 && this.bossHp <= this.bossMax * threshold) this.enterPhase2()
    this.emitHud(true)
  }

  enterPhase2() {
    this.phase = 2
    const u = this.boss.userData
    u.coreMat.color.setHex(0x2a0c12)
    u.coreMat.emissive.setHex(0xff4d3d)
    u.shell.material.color.setHex(0xff5674)
    u.light.color.setHex(0xff6b4d)
    u.rings.forEach((r, i) => r.material.color.setHex(i === 0 ? 0xff3e63 : i === 1 ? 0xff9c4d : 0xffd06b))
    this.burst(this.boss.position, 'red', 42, 7)
    this.shake = Math.max(this.shake, 0.9)
    this.spawnNumber('狂暴', this.boss.position.clone().add(new THREE.Vector3(0, 2.2, 0)), '#ff3e63')
    playSfx('levelup')
    this.emitHud(true)
  }

  /* ---------- 题目 ---------- */

  updateCards(dt) {
    if (!this.cardsVisible) return
    const q = this.currentQuestion
    if (!q) return
    this.cards.forEach((card, i) => {
      card.position.y = card.userData.baseY + Math.sin(this.time * 1.4 + i * 0.7) * 0.08
      card.quaternion.copy(this.camera.quaternion)
      const wanted = this.hovered === i ? 1.1 : 1
      card.scale.lerp(new THREE.Vector3(wanted, wanted, wanted), Math.min(1, dt * 10))
    })
  }

  showCards(q) {
    this.cards.forEach((card, i) => {
      const opt = (q.options || [])[i]
      if (!opt) {
        card.visible = false
        return
      }
      const old = card.material.map
      const tex = makeCardTexture(opt.id.toUpperCase(), opt.text, '#57f2ff', !!opt.code)
      card.material.map = tex
      card.material.needsUpdate = true
      if (old) old.dispose()
      card.visible = true
      card.scale.set(1, 1, 1)
      card.userData.optionId = opt.id
    })
    this.cardsVisible = true
  }

  hideCards() {
    this.cardsVisible = false
    this.hovered = -1
    this.cards.forEach((c) => (c.visible = false))
  }

  handlePointerMove(event) {
    if (!this.cardsVisible) return
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hits = this.raycaster.intersectObjects(this.cards.filter((c) => c.visible), false)
    this.hovered = hits.length ? this.cards.indexOf(hits[0].object) : -1
    this.renderer.domElement.style.cursor = hits.length ? 'pointer' : ''
  }

  handlePointerDown(event) {
    if (!this.questionActive || this.currentQuestion?.type !== 'choice' || this.paused) return
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hits = this.raycaster.intersectObjects(this.cards.filter((c) => c.visible), false)
    if (!hits.length) return
    const id = hits[0].object.userData.optionId
    this.answerChoice(id)
  }

  handleChoiceKey(event) {
    if (!this.questionActive || this.currentQuestion?.type !== 'choice' || this.paused || this.state !== 'running') return
    const tag = event.target?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable) return
    const idx = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(event.code)
    if (idx >= 0 && this.cards[idx]?.visible) {
      event.preventDefault()
      this.answerChoice(OPTION_IDS[idx])
    }
  }

  nextQuestion() {
    if (this.pendingOver) return
    if (this.qi >= this.questions.length) {
      this.scheduleOver(this.bossHp <= 0, this.bossHp <= 0 ? '词核已被击穿' : '题目已答完，词核仍在运转')
      return
    }
    const q = this.questions[this.qi]
    this.currentQuestion = q
    this.questionActive = true
    this.feedbackLeft = 0
    this.qDuration = this.questionSeconds(q.type)
    this.qRemain = this.qDuration
    this.slowScale = q.type === 'choice' ? 0.6 : q.type === 'short' ? 0.22 : 0.3
    this.bossFireTimer = 1.0
    if (q.type === 'choice') this.showCards(q)
    else this.hideCards()
    this.cb.onQuestion?.({
      question: q,
      index: this.qi + 1,
      total: this.questions.length,
      duration: this.qDuration
    })
    this.emitHud(true)
  }

  answerChoice(optionId) {
    if (!this.questionActive || this.currentQuestion?.type !== 'choice' || this.paused) return
    if (!(this.currentQuestion.options || []).some((o) => o.id === optionId)) return
    this.resolveAnswer(optionId, false)
  }

  submitFill(values) {
    if (!this.questionActive || this.currentQuestion?.type !== 'fill' || this.paused) return
    this.resolveAnswer(Array.isArray(values) ? values.map(String) : values, false)
  }

  submitShort(text) {
    if (!this.questionActive || this.currentQuestion?.type !== 'short' || this.paused) return
    this.resolveAnswer(String(text || ''), false)
  }

  updateQTimer(dt) {
    if (!this.questionActive) return
    this.qRemain -= dt
    if (this.qRemain <= 0) {
      this.qRemain = 0
      this.resolveAnswer('（超时）', true)
    }
  }

  resolveAnswer(response, timeout) {
    if (!this.questionActive) return
    const q = this.currentQuestion
    const wasChoice = q.type === 'choice'
    this.questionActive = false
    this.hideCards()
    const check = timeout ? { correct: false } : gradeQuestion(q, response)
    const correct = !!check.correct
    this.answered += 1
    this.qi += 1
    let gained = 0
    let damage = 0
    if (correct) {
      this.correctCount += 1
      this.combo += 1
      this.maxCombo = Math.max(this.maxCombo, this.combo)
      gained = 100 + Math.min(this.combo, 12) * 20 + Math.round(this.qRemain * 3)
      this.score += gained
      this.damageBoss(25)
      playSfx('correct')
    } else {
      this.combo = 0
      damage = this.difficulty === 3 ? 22 : 18
      this.score = Math.max(0, this.score - 15)
      this.damagePlayer(damage)
      this.shake = Math.max(this.shake, 0.55)
      playSfx('wrong')
      this.burst(this.player.position, 'red', 16, 4)
    }
    this.slowScale = 0.45
    this.qRemain = timeout ? 0 : this.qRemain
    this.cb.onAnswered?.({
      question: q,
      response: timeout ? '（超时）' : response,
      correct,
      timeout: !!timeout,
      gained,
      damage,
      bossHp: this.bossHp,
      bossMax: this.bossMax,
      wasChoice
    })
    this.emitHud(true)
    if (this.pendingOver) return
    if (this.bossHp <= 0) {
      this.scheduleOver(true, '词核已被击穿')
      return
    }
    if (this.hp <= 0) {
      this.scheduleOver(false, '战机被击毁')
      return
    }
    if (this.qi >= this.questions.length) {
      this.scheduleOver(this.bossHp <= 0, this.bossHp <= 0 ? '词核已被击穿' : '题目已答完，词核仍在运转')
      return
    }
    this.feedbackLeft = correct ? 2.0 : 2.8
  }

  scheduleOver(victory, reason) {
    if (this.pendingOver) return
    this.pendingOver = { delay: victory ? 1.7 : 1.2, victory, reason }
    this.questionActive = false
    this.hideCards()
    this.slowScale = 0.3
    this.input.setEnabled(false)
    this.emitHud(true)
  }

  updatePending(dt) {
    if (this.feedbackLeft > 0) {
      this.feedbackLeft -= dt
      if (this.feedbackLeft <= 0) {
        this.feedbackLeft = 0
        this.currentQuestion = null
        this.slowScale = 1
        this.nextQuestion()
      }
    }
    if (this.pendingOver) {
      this.pendingOver.delay -= dt
      if (this.pendingOver.delay <= 0) this.finishGame()
    }
  }

  finishGame() {
    if (!this.pendingOver || this.state === 'over') return
    const victory = this.pendingOver.victory
    this.state = 'over'
    this.hideCards()
    const rate = this.answered ? this.correctCount / this.answered : 0
    const stars = victory ? (rate >= 0.85 ? 3 : rate >= 0.55 ? 2 : 1) : rate >= 0.8 ? 2 : rate > 0 ? 1 : 0
    this.input.setEnabled(false)
    playSfx(victory ? 'win' : 'lose')
    this.cb.onGameOver?.({
      victory,
      score: Math.round(this.score),
      correct: this.correctCount,
      answered: this.answered,
      total: this.questions.length,
      accuracy: rate,
      maxCombo: this.maxCombo,
      kills: this.kills,
      hp: Math.ceil(this.hp),
      shield: Math.ceil(this.shield),
      bossHp: this.bossHp,
      bossMax: this.bossMax,
      stars,
      reason: this.pendingOver.reason,
      duration: this.time
    })
    this.emitHud(true)
  }

  updateShortcuts() {
    if (!this.paused && this.state === 'running') {
      if (this.input.pressed('pause')) this.cb.onPauseRequest?.()
      if (this.input.pressed('custom')) this.cb.onCustomRequest?.()
    }
  }

  /* ---------- 粒子 / 数字 ---------- */

  burst(pos, color = 'cyan', count = 8, speed = 3) {
    for (let i = 0; i < count; i++) {
      const p = this.particlePool.find((x) => !x.active)
      if (!p) return
      p.active = true
      p.sprite.visible = true
      p.sprite.position.copy(pos)
      p.mat.color.setHex(0xffffff)
      const s = rand(0.18, 0.5)
      p.sprite.scale.set(s, s, 1)
      p.max = rand(0.35, 0.75)
      p.life = p.max
      p.vx = rand(-1, 1) * speed
      p.vy = rand(-0.4, 1) * speed * 0.7
      p.vz = rand(-1, 1) * speed
      const map = color === 'amber' ? this.glowTexAmber : color === 'green' ? this.glowTexGreen : color === 'red' ? this.glowTexRed : this.glowTexCyan
      p.mat.map = map
      p.mat.needsUpdate = true
    }
  }

  updateParticles(dt) {
    for (const p of this.particlePool) {
      if (!p.active) continue
      p.life -= dt
      if (p.life <= 0) {
        p.active = false
        p.sprite.visible = false
        continue
      }
      p.sprite.position.x += p.vx * dt
      p.sprite.position.y += p.vy * dt
      p.sprite.position.z += p.vz * dt
      p.vx *= 0.94
      p.vy *= 0.94
      p.vz *= 0.94
      const k = p.life / p.max
      p.mat.opacity = k
      p.sprite.scale.multiplyScalar(1 - dt * 1.2)
    }
  }

  spawnNumber(text, pos, color = '#ffb84d') {
    const n = this.damageNumbers.find((x) => !x.active)
    if (!n) return
    n.active = true
    n.sprite.visible = true
    n.max = 1.1
    n.life = n.max
    const ctx = n.ctx
    ctx.clearRect(0, 0, 256, 128)
    ctx.font = '700 58px "Cascadia Code", Consolas, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = color
    ctx.shadowColor = color
    ctx.shadowBlur = 18
    ctx.fillText(String(text), 128, 64)
    n.tex.needsUpdate = true
    n.sprite.position.copy(pos)
    n.mat.opacity = 1
  }

  updateDamageNumbers(dt) {
    for (const n of this.damageNumbers) {
      if (!n.active) continue
      n.life -= dt
      if (n.life <= 0) {
        n.active = false
        n.sprite.visible = false
        continue
      }
      n.sprite.position.y += dt * 1.3
      n.mat.opacity = Math.min(1, n.life / (n.max * 0.6))
    }
  }

  /* ---------- 镜头 / HUD ---------- */

  updateCamera(dt) {
    const shakeOn = this.settings.screenShake !== false && this.settings.reduceMotion !== true
    this.shake = Math.max(0, this.shake - dt * 2.2)
    const amp = shakeOn ? this.shake * 0.36 : 0
    const targetX = this.player.position.x * 0.08 + rand(-amp, amp)
    const targetY = 12 + rand(-amp, amp)
    const targetZ = 11 + rand(-amp * 0.6, amp * 0.6)
    this.camera.position.x += (targetX - this.camera.position.x) * Math.min(1, dt * 6)
    this.camera.position.y += (targetY - this.camera.position.y) * Math.min(1, dt * 6)
    this.camera.position.z += (targetZ - this.camera.position.z) * Math.min(1, dt * 6)
    this.camera.lookAt(0, 0.9, -2.2)
  }

  emitHud(force = false) {
    const now = performance.now()
    if (!force && now - this.lastHud < 90) return
    this.lastHud = now
    this.cb.onHud?.({
      hp: Math.ceil(this.hp),
      maxHp: this.maxHp,
      shield: Math.ceil(this.shield),
      shieldMax: this.shieldMax,
      score: Math.round(this.score),
      combo: this.combo,
      maxCombo: this.maxCombo,
      bossHp: Math.ceil(this.bossHp),
      bossMax: this.bossMax,
      phase: this.phase,
      answered: this.answered,
      correct: this.correctCount,
      total: this.questions.length,
      qRemain: Math.max(0, this.qRemain),
      qDuration: this.qDuration,
      questionActive: this.questionActive,
      state: this.state,
      paused: this.paused,
      kills: this.kills,
      elapsed: this.time,
      dashCd: this.dashCd,
      dashReady: this.dashCd <= 0
    })
  }

  resize() {
    if (this.destroyed) return
    const w = this.mount.clientWidth || 960
    const h = this.mount.clientHeight || 600
    this.renderer.setPixelRatio(this.pixelRatio())
    this.renderer.setSize(w, h)
    this.composer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }
}
export default PlaneGame
