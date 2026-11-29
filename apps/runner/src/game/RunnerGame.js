// 学习点：跑酷循环完全独立于 Vue，Vue 只负责 HUD / 题目 / 结算；
// 本地移动与翻转立即响应，不必等服务端，因此在 200ms 延迟下依然可玩。
import * as THREE from 'three'
import { buildRunner } from './characters.js'
import { generateLevel, themeOf, speedOf } from './track.js'
import { playSfx } from '../audio.js'

const LANE_Y = 2.25
const FLIP_TIME = 0.25

function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
}

function laneY(lane) {
  return lane === 'top' ? LANE_Y : -LANE_Y
}

function makeLabel(text, color = '#d7e6f2', size = 30) {
  const canvas = document.createElement('canvas')
  canvas.width = 384
  canvas.height = 96
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.font = `700 ${size}px "Microsoft YaHei", "Segoe UI", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.shadowColor = 'rgba(0,0,0,0.9)'
  ctx.shadowBlur = 8
  ctx.fillStyle = color
  ctx.fillText(String(text).slice(0, 14), canvas.width / 2, canvas.height / 2, canvas.width - 24)
  const texture = new THREE.CanvasTexture(canvas)
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false })
  const sprite = new THREE.Sprite(material)
  sprite.scale.set(2.6, 0.65, 1)
  return sprite
}

/** 远景城市剪影（参考 4399《宇宙酷跑3》的浅色都市背景，这里调成深空发光版） */
function makeSkylineTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 320
  const ctx = canvas.getContext('2d')
  let seed = 20240617
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  const haze = ctx.createLinearGradient(0, 0, 0, canvas.height)
  haze.addColorStop(0, 'rgba(255,255,255,0)')
  haze.addColorStop(0.6, 'rgba(255,255,255,0.05)')
  haze.addColorStop(1, 'rgba(255,255,255,0.16)')
  ctx.fillStyle = haze
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  for (let layer = 0; layer < 2; layer++) {
    const alpha = layer ? 0.2 : 0.1
    for (let x = -20; x < canvas.width; x += 26 + rnd() * (layer ? 30 : 52)) {
      const w = (layer ? 18 : 30) + rnd() * (layer ? 38 : 64)
      const h = (layer ? 34 : 66) + rnd() * (layer ? 70 : 120)
      ctx.fillStyle = `rgba(255,255,255,${alpha})`
      ctx.fillRect(x, canvas.height - h, w, h)
      if (rnd() < 0.35) {
        ctx.fillStyle = `rgba(255,255,255,${alpha + 0.06})`
        ctx.fillRect(x + w / 2 - 1, canvas.height - h - 16 - rnd() * 18, 2, 22)
      }
      ctx.fillStyle = `rgba(255,255,255,${alpha + 0.1})`
      const windows = layer ? 2 : 4
      for (let i = 0; i < windows; i++) {
        if (rnd() < 0.55) ctx.fillRect(x + 4 + rnd() * Math.max(1, w - 8), canvas.height - h + 8 + rnd() * Math.max(1, h - 20), 2, 3)
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export default class RunnerGame {
  constructor(container, options = {}) {
    this.container = container
    this.callbacks = options.callbacks || {}
    this.characterId = options.characterId || 'deepseek'
    this.mode = options.mode || 'local'
    this.selfId = options.selfId || ''
    this.localSettings = { reduceMotion: false, screenShake: true, quality: 'auto' }
    this.state = 'idle'
    this.level = 1
    this.totalLevels = 5
    this.config = { knowledgeGate: false, levelTimeLimit: 90, skillDensity: 1, skillTypes: ['shield', 'slow', 'magnet'] }
    this.seed = 1
    this.distance = 0
    this.levelTime = 0
    this.timerDeadline = 0
    this.pausedRemain = 0
    this.gravity = 'top'
    this.flip = { active: false, t: 0, from: 'top', to: 'bottom' }
    this.shield = 0
    this.slow = 0
    this.magnet = 0
    this.star = 0
    this.chips = 0
    this.totalChips = 0
    this.lastCheckpoint = { index: 0, distance: 0 }
    this.checkpointMeshes = []
    this.obstacles = []
    this.chipsList = []
    this.skills = []
    this.beams = []
    this.rank = 1
    this.ping = 0
    this.dead = false
    this.levelNotified = false
    this.gateTriggered = false
    this.shake = 0
    this.lastHudAt = 0
    this.lastTrailAt = 0
    this.time = 0
    this.ghosts = new Map()
    this.disposed = false
    this.pausedState = 'running'
    this.pausedAt = 0

    this.initScene()
    this.initCharacter()
    this.initBackground()
    this.initTrail()
    this.raf = requestAnimationFrame((t) => this.loop(t))
  }

  // ---------- 场景 ----------
  initScene() {
    const w = this.container.clientWidth || 960
    const h = this.container.clientHeight || 600
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setSize(w, h)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.shadowMap.enabled = false
    this.container.appendChild(this.renderer.domElement)

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x071426)
    this.scene.fog = new THREE.Fog(0x0a1e38, 42, 110)

    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 240)
    this.camera.position.set(1.5, 0, 17)
    this.camera.lookAt(6.5, 0, 0)

    const hemi = new THREE.HemisphereLight(0xaad8ff, 0x081018, 1.1)
    this.scene.add(hemi)
    const dir = new THREE.DirectionalLight(0xffffff, 1.4)
    dir.position.set(6, 10, 14)
    this.scene.add(dir)
    const rim = new THREE.PointLight(0x57f2ff, 18, 40)
    rim.position.set(2, 4, 8)
    this.scene.add(rim)
    this.rimLight = rim

    this.dynamic = new THREE.Group()
    this.scene.add(this.dynamic)
    this.ghostGroup = new THREE.Group()
    this.scene.add(this.ghostGroup)

    this.resizeObserver = new ResizeObserver(() => this.onResize())
    this.resizeObserver.observe(this.container)
  }

  initCharacter() {
    this.buildCharacterMeshes()
    if (this.shieldRing) return

    const ringGeo = new THREE.TorusGeometry(0.62, 0.045, 8, 34)
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x57f2ff, transparent: true, opacity: 0.9 })
    this.shieldRing = new THREE.Mesh(ringGeo, ringMat)
    this.shieldRing.visible = false
    this.scene.add(this.shieldRing)

    const starRing = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.04, 8, 30), new THREE.MeshBasicMaterial({ color: 0xffb84d, transparent: true, opacity: 0.85 }))
    this.starRing = starRing
    starRing.visible = false
    this.scene.add(starRing)
  }

  buildCharacterMeshes() {
    const built = buildRunner(this.characterId)
    this.runner = built
    this.flames = built.flames || []
    this.runner.group.position.set(this.distance || 0, laneY(this.gravity || 'top'), 0)
    this.runner.group.rotation.z = (this.gravity || 'top') === 'top' ? Math.PI : 0
    this.scene.add(this.runner.group)
  }

  initBackground() {
    const layer = (count, z, size, opacity) => {
      const geo = new THREE.BufferGeometry()
      const arr = new Float32Array(count * 3)
      for (let i = 0; i < count; i++) {
        arr[i * 3] = (Math.random() - 0.5) * 160
        arr[i * 3 + 1] = (Math.random() - 0.5) * 70
        arr[i * 3 + 2] = z + (Math.random() - 0.5) * 8
      }
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3))
      const mat = new THREE.PointsMaterial({ color: 0x9fe8ff, size, transparent: true, opacity, depthWrite: false })
      const points = new THREE.Points(geo, mat)
      this.scene.add(points)
      return points
    }
    this.starLayers = [
      { obj: layer(420, -58, 0.5, 0.6), factor: 0.04 },
      { obj: layer(300, -38, 0.36, 0.45), factor: 0.12 },
      { obj: layer(180, -20, 0.22, 0.35), factor: 0.3 }
    ]

    this.structures = new THREE.Group()
    this.structureMats = []
    const barMat = new THREE.MeshStandardMaterial({ color: 0x0c1c2e, emissive: 0x0e2438, emissiveIntensity: 0.32, roughness: 1, metalness: 0 })
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x57f2ff, transparent: true, opacity: 0.3 })
    this.structureMats.push(barMat, glowMat)
    for (let i = 0; i < 22; i++) {
      const x = i * 22 - 110
      const h = 4 + (i % 5) * 2
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.8, h, 1.8), barMat)
      pillar.position.set(x, (i % 2 ? 1 : -1) * (9 + h / 2), -46)
      this.structures.add(pillar)
      const glow = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.1, 1.9), glowMat)
      glow.position.set(x, (i % 2 ? 1 : -1) * (9 + h + 0.1), -46)
      this.structures.add(glow)
      const antenna = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.4, 0.1), glowMat)
      antenna.position.set(x, (i % 2 ? 1 : -1) * (9 + h + 1.2), -46)
      this.structures.add(antenna)
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.07, 6, 26), glowMat)
      ring.position.set(x + 11, (i % 2 ? 1 : -1) * 5.4, -49)
      ring.rotation.z = 0.4
      this.structures.add(ring)
      if (i % 2 === 0) {
        const far = new THREE.Mesh(new THREE.BoxGeometry(2.6, h * 0.7, 2.6), barMat)
        far.position.set(x + 6, (i % 4 ? -1 : 1) * (12 + h * 0.35), -62)
        this.structures.add(far)
      }
    }
    this.scene.add(this.structures)

    this.skyline = new THREE.Mesh(
      new THREE.PlaneGeometry(340, 52),
      new THREE.MeshBasicMaterial({
        map: makeSkylineTexture(),
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        fog: false
      })
    )
    this.skyline.position.set(0, -1.5, -68)
    this.scene.add(this.skyline)

    this.nebula = []
    for (let i = 0; i < 5; i++) {
      const sprite = makeLabel(i === 2 ? 'AI CORE' : '◆', i % 2 ? '#57f2ff' : '#ffb84d', i === 2 ? 46 : 30)
      sprite.position.set((i - 2) * 18, i % 2 ? 8 : -8, -78 - i * 2)
      sprite.scale.set(10, 2.6, 1)
      sprite.material.opacity = 0.1
      this.scene.add(sprite)
      this.nebula.push(sprite)
    }

    this.deathParticles = []
    const pGeo = new THREE.BoxGeometry(0.12, 0.12, 0.12)
    for (let i = 0; i < 18; i++) {
      const mesh = new THREE.Mesh(pGeo, new THREE.MeshBasicMaterial({ color: 0xff6b84, transparent: true, opacity: 0 }))
      mesh.visible = false
      mesh.userData.vel = new THREE.Vector3()
      mesh.userData.life = 0
      this.scene.add(mesh)
      this.deathParticles.push(mesh)
    }
  }

  retheme(theme) {
    this.scene.background.setHex(theme.sky)
    this.scene.fog.color.setHex(theme.fog)
    this.rimLight.color.setHex(theme.accent)
    for (const l of this.starLayers) l.obj.material.color.setHex(theme.star)
    for (const m of this.structureMats) {
      if (m.emissive) m.emissive.setHex(theme.accent)
      else m.color.setHex(theme.accent)
    }
    if (this.skyline) this.skyline.material.color.setHex(theme.star)
    for (let i = 0; i < this.nebula.length; i++) {
      this.nebula[i].material.color = new THREE.Color(i % 2 ? theme.accent : theme.accent2)
    }
  }

  initTrail() {
    this.trail = []
    const geo = new THREE.PlaneGeometry(0.26, 0.26)
    for (let i = 0; i < 26; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x57f2ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.visible = false
      this.scene.add(mesh)
      this.trail.push({ mesh, life: 0 })
    }
  }

  setCharacter(id) {
    this.characterId = id
    this.scene.remove(this.runner.group)
    this.disposeObject(this.runner.group)
    this.initCharacter()
  }

  
  setLocalSettings(settings = {}) {
    this.localSettings = { ...this.localSettings, ...settings }
    const q = this.localSettings.quality
    const ratio = q === 'high' ? 2 : q === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 1.8)
    this.renderer.setPixelRatio(ratio)
    this.onResize()
  }

  setPing(ms) {
    this.ping = Math.max(0, Math.round(ms))
  }

  setRank(rank) {
    this.rank = rank || 1
  }

  // ---------- 关卡 ----------
  clearDynamic() {
    for (const child of [...this.dynamic.children]) {
      this.dynamic.remove(child)
      this.disposeObject(child)
    }
    this.obstacles = []
    this.chipsList = []
    this.skills = []
    this.beams = []
    this.checkpointMeshes = []
  }

  disposeObject(obj) {
    obj.traverse((node) => {
      if (node.geometry) node.geometry.dispose?.()
      if (node.material) {
        if (Array.isArray(node.material)) node.material.forEach((m) => m.dispose?.())
        else node.material.dispose?.()
      }
      if (node.material?.map) node.material.map.dispose?.()
    })
  }

  buildLevel(level, seed, config) {
    this.clearDynamic()
    this.level = level
    this.config = { ...this.config, ...config }
    this.data = generateLevel(level, seed, this.config)
    this.retheme(this.data.theme)
    const theme = this.data.theme
    const L = this.data.length

    const trackMat = new THREE.MeshStandardMaterial({ color: 0x081420, emissive: 0x0a1c2a, emissiveIntensity: 0.5, roughness: 0.5, metalness: 0.55 })
    const rimMat = new THREE.MeshBasicMaterial({ color: 0xe6fdff, transparent: true, opacity: 0.92 })
    const edgeGlowMat = new THREE.MeshBasicMaterial({ color: theme.accent, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false })
    const innerMat = new THREE.MeshBasicMaterial({ color: theme.accent2, transparent: true, opacity: 0.35 })
    for (const lane of ['top', 'bottom']) {
      const y = laneY(lane)
      const deck = new THREE.Mesh(new THREE.BoxGeometry(L + 90, 0.42, 3.0), trackMat)
      deck.position.set(L / 2, y, 0)
      this.dynamic.add(deck)
      for (const z of [-1.6, 1.6]) {
        const rim = new THREE.Mesh(new THREE.BoxGeometry(L + 90, 0.06, 0.1), rimMat)
        rim.position.set(L / 2, y + (lane === 'top' ? 0.13 : -0.13), z)
        this.dynamic.add(rim)
        const glow = new THREE.Mesh(new THREE.BoxGeometry(L + 90, 0.22, 0.16), edgeGlowMat)
        glow.position.set(L / 2, y + (lane === 'top' ? 0.08 : -0.08), z + (z > 0 ? 0.07 : -0.07))
        this.dynamic.add(glow)
      }
      const inner = new THREE.Mesh(new THREE.BoxGeometry(L + 90, 0.03, 0.34), innerMat)
      inner.position.set(L / 2, y + (lane === 'top' ? 0.23 : -0.23), 0)
      this.dynamic.add(inner)
    }

    // 分段箍环：模仿参考作里的黑色管道节，全部用 InstancedMesh 合并绘制
    const segStep = 3.4
    const cuffCount = Math.floor((L + 70) / segStep) * 2
    const cuffs = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.16, 0.54, 3.16),
      new THREE.MeshStandardMaterial({ color: 0x223445, emissive: theme.accent, emissiveIntensity: 0.16, roughness: 0.55, metalness: 0.6 }),
      cuffCount
    )
    const studs = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.24, 0.05, 3.2),
      new THREE.MeshBasicMaterial({ color: theme.accent, transparent: true, opacity: 0.8 }),
      cuffCount
    )
    const matrix = new THREE.Matrix4()
    let ci = 0
    for (let d = -20; d < L + 55 && ci < cuffCount; d += segStep) {
      for (const lane of ['top', 'bottom']) {
        if (ci >= cuffCount) break
        matrix.makeTranslation(d, laneY(lane), 0)
        cuffs.setMatrixAt(ci, matrix)
        matrix.makeTranslation(d, laneY(lane) + (lane === 'top' ? 0.28 : -0.28), 0)
        studs.setMatrixAt(ci, matrix)
        ci++
      }
    }
    cuffs.count = ci
    studs.count = ci
    cuffs.instanceMatrix.needsUpdate = true
    studs.instanceMatrix.needsUpdate = true
    this.dynamic.add(cuffs)
    this.dynamic.add(studs)

    this.buildGravityBeams(theme, L)

    for (const cp of this.data.checkpoints) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(2.7, 0.07, 8, 40),
        new THREE.MeshBasicMaterial({ color: theme.accent2, transparent: true, opacity: 0.75 })
      )
      ring.position.set(cp.d, 0, 0)
      ring.rotation.y = Math.PI / 2
      this.dynamic.add(ring)
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(2.9, 0.03, 6, 40),
        new THREE.MeshBasicMaterial({ color: theme.accent2, transparent: true, opacity: 0.28 })
      )
      halo.position.copy(ring.position)
      halo.rotation.copy(ring.rotation)
      this.dynamic.add(halo)
      this.checkpointMeshes.push({ cp, ring, halo })
    }

    const finishMat = new THREE.MeshBasicMaterial({ color: theme.accent, transparent: true, opacity: 0.9 })
    const finishRing = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.12, 8, 46), finishMat)
    finishRing.position.set(L, 0, 0)
    finishRing.rotation.y = Math.PI / 2
    this.dynamic.add(finishRing)
    const finishLabel = makeLabel('FINISH', '#57f2ff', 36)
    finishLabel.position.set(L, 4.4, 0)
    finishLabel.scale.set(3.4, 0.85, 1)
    this.dynamic.add(finishLabel)

    if (this.config.knowledgeGate) {
      const gate = new THREE.Mesh(
        new THREE.TorusGeometry(2.5, 0.09, 8, 36),
        new THREE.MeshBasicMaterial({ color: 0xffb84d, transparent: true, opacity: 0.9 })
      )
      gate.position.set(L - 6, 0, 0)
      gate.rotation.y = Math.PI / 2
      this.dynamic.add(gate)
      const label = makeLabel('知识门', '#ffb84d', 34)
      label.position.set(L - 6, 3.6, 0)
      this.dynamic.add(label)
      this.gateRing = gate
    } else {
      this.gateRing = null
    }

    for (const obs of this.data.obstacles) this.makeObstacle(obs, theme)
    for (const chip of this.data.chips) this.makeChip(chip, theme)
    for (const skill of this.data.skills) this.makeSkill(skill, theme)
  }

  buildGravityBeams(theme, L) {
    const coreMat = new THREE.MeshBasicMaterial({ color: theme.accent, transparent: true, opacity: 0.82 })
    for (let d = 95; d < L - 18; d += 105) {
      const group = new THREE.Group()
      const height = 4.5
      const glow = new THREE.Mesh(
        new THREE.CylinderGeometry(0.27, 0.27, height, 12, 1, true),
        new THREE.MeshBasicMaterial({
          color: theme.accent,
          transparent: true,
          opacity: 0.14,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide
        })
      )
      group.add(glow)
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, height, 6), coreMat)
      group.add(core)
      const rings = []
      for (const side of [-1, 1]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.03, 6, 24), coreMat)
        ring.rotation.x = Math.PI / 2
        ring.position.y = side * height / 2
        group.add(ring)
        rings.push(ring)
      }
      group.position.set(d, 0, -1.95)
      this.dynamic.add(group)
      this.beams.push({ group, glow, rings, phase: d * 0.12 })
    }
  }

  makeObstacle(obs, theme) {
    const lane = obs.lane
    const y = laneY(lane)
    const group = new THREE.Group()
    const danger = new THREE.MeshBasicMaterial({ color: 0xff3e63 })
    const dangerSoft = new THREE.MeshStandardMaterial({ color: 0x511427, emissive: 0xff3e63, emissiveIntensity: 0.7, roughness: 0.4 })
    const amber = new THREE.MeshBasicMaterial({ color: theme.accent2 })
    group.position.x = obs.d

    if (obs.type === 'spike') {
      for (const z of [-0.62, 0, 0.62]) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.82, 8), dangerSoft)
        const inward = lane === 'top' ? -1 : 1
        cone.rotation.z = lane === 'top' ? Math.PI : 0
        cone.position.set(0, y + inward * 0.41, z)
        group.add(cone)
      }
      group.add(this.baseBar(y, lane, 1.6, danger))
    } else if (obs.type === 'laser') {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.7, 2.5), new THREE.MeshBasicMaterial({ color: 0xff3e63, transparent: true, opacity: 0.85 }))
      beam.position.set(0, lane === 'top' ? 1.5 : -1.5, 0)
      group.add(beam)
      for (const z of [-1.3, 1.3]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.1, 0.28), amber)
        post.position.set(0, lane === 'top' ? 1.35 : -1.35, z)
        group.add(post)
      }
    } else if (obs.type === 'saw') {
      const saw = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.16, 18), dangerSoft)
      saw.rotation.x = Math.PI / 2
      saw.position.set(0, lane === 'top' ? 1.5 : -1.5, 0)
      group.add(saw)
      const hub = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 6, 20), amber)
      hub.position.copy(saw.position)
      group.add(hub)
      obs.spinMesh = saw
    } else if (obs.type === 'drone') {
      const drone = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), dangerSoft)
      drone.position.set(0, lane === 'top' ? 1.25 : -1.25, 0)
      group.add(drone)
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), danger)
      eye.position.set(0.1, lane === 'top' ? 1.25 : -1.25, 0.35)
      group.add(eye)
      for (const z of [-0.4, 0.4]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 0.3), amber)
        wing.position.set(0, lane === 'top' ? 1.7 : -1.7, z)
        group.add(wing)
      }
      obs.bobMesh = drone
    } else if (obs.type === 'spikeball') {
      const ball = new THREE.Group()
      const ballY = lane === 'top' ? 1.42 : -1.42
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), dangerSoft)
      ball.add(core)
      const spikeMat = new THREE.MeshBasicMaterial({ color: 0xff6b84 })
      const dirs = [
        [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
        [0.7, 0.7, 0], [-0.7, 0.7, 0], [0.7, -0.7, 0], [-0.7, -0.7, 0]
      ]
      for (const [dx, dy, dz] of dirs) {
        const dir = new THREE.Vector3(dx, dy, dz).normalize()
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.34, 6), spikeMat)
        spike.position.copy(dir.clone().multiplyScalar(0.53))
        spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
        ball.add(spike)
      }
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.025, 6, 26), danger)
      halo.rotation.x = Math.PI / 2
      ball.add(halo)
      ball.position.set(0, ballY, 0)
      group.add(ball)
      obs.spinMesh = ball
    } else if (obs.type === 'gap') {
      const hazard = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.05, 2.6), danger)
      hazard.position.set(0, y + (lane === 'top' ? -0.05 : 0.05), 0)
      group.add(hazard)
      for (let i = 0; i < 3; i++) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.9, 0.08), amber)
        stripe.position.set(-0.8 + i * 0.8, lane === 'top' ? 1.4 : -1.4, 1.4)
        group.add(stripe)
      }
    }
    group.traverse((n) => { if (n.isMesh) n.castShadow = false })
    obs.mesh = group
    this.dynamic.add(group)
    this.obstacles.push(obs)
  }

  baseBar(y, lane, width, material) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(width, 0.1, 0.12), material)
    bar.position.set(0, y + (lane === 'top' ? -0.12 : 0.12), 1.42)
    return bar
  }

  makeChip(chip, theme) {
    const mesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.16, 0),
      new THREE.MeshStandardMaterial({ color: theme.accent2, emissive: theme.accent2, emissiveIntensity: 1.2, roughness: 0.3 })
    )
    const base = chip.lane === 'top' ? 1.55 : -1.55
    mesh.position.set(chip.d, base + chip.offset, 0.3)
    this.dynamic.add(mesh)
    chip.mesh = mesh
    chip.baseY = base + chip.offset
    this.chipsList.push(chip)
  }

  makeSkill(skill, theme) {
    const color = { shield: 0x57f2ff, slow: 0x6ea8ff, magnet: 0x9dff6a, star: 0xffb84d }[skill.type] || 0xffffff
    const group = new THREE.Group()
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.28, 0),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.1, roughness: 0.25, metalness: 0.4 })
    )
    group.add(core)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.025, 6, 22), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7 }))
    ring.rotation.x = Math.PI / 2
    group.add(ring)
    group.position.set(skill.d, skill.lane === 'top' ? 1.45 : -1.45, 0.32)
    this.dynamic.add(group)
    skill.mesh = group
    skill.core = core
    skill.ring = ring
    skill.baseY = group.position.y
    this.skills.push(skill)
  }

  syncSkills(config) {
    const types = Array.isArray(config.skillTypes) && config.skillTypes.length ? config.skillTypes : ['shield', 'slow', 'magnet']
    const density = Math.max(0, Math.min(3, Number(config.skillDensity ?? 1)))
    const desiredAhead = Math.round(density * 3)
    const ahead = this.skills.filter((s) => !s.taken && s.d > this.distance + 8)
    for (const s of ahead) {
      if (!types.includes(s.type)) {
        s.type = types[Math.floor(Math.random() * types.length)]
        const color = { shield: 0x57f2ff, slow: 0x6ea8ff, magnet: 0x9dff6a, star: 0xffb84d }[s.type] || 0xffffff
        s.core.material.color.setHex(color)
        s.core.material.emissive.setHex(color)
        s.ring.material.color.setHex(color)
      }
    }
    if (ahead.length > desiredAhead) {
      const remove = ahead.slice(desiredAhead)
      for (const s of remove) {
        s.taken = true
        if (s.mesh) s.mesh.visible = false
      }
    } else if (ahead.length < desiredAhead) {
      const need = desiredAhead - ahead.length
      for (let i = 0; i < need; i++) {
        const d = Math.min(this.data.length - 12, this.distance + 40 + i * 18 + Math.random() * 8)
        if (d <= this.distance + 10) continue
        const skill = {
          id: `s-live-${Date.now()}-${i}`,
          d,
          lane: Math.random() < 0.5 ? 'top' : 'bottom',
          type: types[Math.floor(Math.random() * types.length)],
          taken: false
        }
        this.makeSkill(skill, this.data.theme)
      }
    }
  }

  startLevel(level, { seed = this.seed, config = this.config, distance = 0, shield = 0, timeLeft = null, totalLevels = null, gravity = 'top' } = {}) {
    this.seed = seed
    this.level = level
    if (totalLevels) this.totalLevels = totalLevels
    this.config = { ...this.config, ...config }
    this.buildLevel(level, seed, this.config)
    this.distance = Math.max(0, distance)
    const limit = Number(this.config.levelTimeLimit) || 0
    this.levelTime = limit && timeLeft != null ? Math.max(0, limit - Math.max(0, timeLeft)) : 0
    this.timerDeadline = limit ? performance.now() + (timeLeft != null ? Math.max(0, timeLeft) : limit) * 1000 : 0
    this.gravity = gravity === 'bottom' ? 'bottom' : 'top'
    this.flip = { active: false, t: 0, from: 'top', to: 'bottom' }
    this.lastCheckpoint = { index: 0, distance: 0 }
    this.shield = shield || 0
    this.slow = 0
    this.magnet = 0
    this.star = 0
    this.chips = 0
    this.levelNotified = false
    this.gateTriggered = false
    this.dead = false
    this.state = 'running'
    this.runner.group.visible = true
    this.runner.group.rotation.z = this.gravity === 'top' ? Math.PI : 0
    this.runner.group.position.set(this.distance, laneY(this.gravity), 0)
    for (const cp of this.checkpointMeshes) {
      cp.ring.material.color.setHex(this.data.theme.accent2)
      cp.ring.material.opacity = 0.75
      if (this.distance > 0 && cp.cp.d <= this.distance) {
        cp.cp.passed = true
        cp.ring.material.color.setHex(0x9dff6a)
        cp.ring.material.opacity = 0.35
        this.lastCheckpoint = { index: cp.cp.index, distance: cp.cp.d }
      }
    }
    this.emitHud(true)
  }

  /** 重连时恢复「等待答题」状态：不发死亡回调、不重复扣命 */
  waitForQuiz(reason = 'death') {
    if (this.state === 'finished') return
    this.state = reason === 'gate' ? 'gate' : 'dead'
    this.dead = true
    this.emitHud(true)
  }

  setConfig(config = {}) {
    const prevLimit = Number(this.config.levelTimeLimit) || 0
    this.config = { ...this.config, ...config }
    if (Number(this.config.levelTimeLimit) !== prevLimit) {
      const limit = Number(this.config.levelTimeLimit) || 0
      if (!limit) this.timerDeadline = 0
      else {
        const remaining = Math.max(10, limit - this.levelTime)
        this.timerDeadline = performance.now() + remaining * 1000
      }
    }
    if (this.data) this.syncSkills(this.config)
  }

  triggerFlip() {
    if (this.state !== 'running' || this.flip.active) return false
    const to = this.gravity === 'top' ? 'bottom' : 'top'
    this.flip = { active: true, t: 0, from: this.gravity, to }
    this.gravity = to
    this.spawnTrail(6)
    playSfx('flip')
    return true
  }

  death() {
    if (this.state !== 'running' || this.dead) return
    this.dead = true
    this.state = 'dead'
    this.shake = this.localSettings.screenShake ? 1 : 0
    this.burst()
    playSfx('death')
    this.callbacks.onDeath?.({
      level: this.level,
      distance: Math.round(this.distance),
      checkpoint: this.lastCheckpoint
    })
    this.emitHud(true)
  }

  revive({ distance, shield = 1.5 } = {}) {
    if (this.state === 'spectator' || this.state === 'finished') return
    const d = Number.isFinite(distance) ? distance : this.lastCheckpoint.distance
    this.distance = Math.max(0, d)
    this.dead = false
    this.levelNotified = false
    this.gateTriggered = false
    this.gravity = 'top'
    this.flip = { active: false, t: 0, from: 'top', to: 'bottom' }
    this.runner.group.rotation.z = Math.PI
    this.runner.group.position.set(this.distance, LANE_Y, 0)
    this.shield = Math.max(this.shield, shield)
    this.state = 'running'
    for (const obs of this.obstacles) if (obs.mesh) obs.mesh.visible = true
    this.emitHud(true)
  }

  spectate() {
    this.state = 'spectator'
    this.dead = true
    this.runner.group.visible = false
    this.emitHud(true)
  }

  finishMatch() {
    this.state = 'finished'
    this.runner.group.visible = true
    this.runner.group.rotation.z = this.gravity === 'top' ? Math.PI : 0
    this.emitHud(true)
  }

  pause() {
    if (this.state !== 'running' && this.state !== 'dead' && this.state !== 'gate') return
    this.pausedState = this.state
    this.pausedAt = performance.now()
    this.pausedRemain = this.timerDeadline ? Math.max(0, (this.timerDeadline - this.pausedAt) / 1000) : 0
    this.state = 'paused'
    this.emitHud(true)
  }

  resume() {
    if (this.state !== 'paused') return
    if (this.timerDeadline && this.pausedAt) {
      this.timerDeadline += performance.now() - this.pausedAt
    }
    this.pausedAt = 0
    this.pausedRemain = 0
    this.state = this.pausedState || 'running'
    this.emitHud(true)
  }

  passGate() {
    if (this.state !== 'gate') return
    this.state = 'running'
    this.distance = this.data.finish - 4.2
    if (this.gateRing) {
      this.gateRing.material.color.setHex(0x9dff6a)
      this.gateRing.material.opacity = 0.35
    }
    playSfx('correct')
  }

  levelComplete(timedOut = false) {
    if (this.state === 'levelDone' || this.state === 'finished') return
    this.state = 'levelDone'
    playSfx('finish')
    this.callbacks.onLevelDone?.({
      level: this.level,
      timedOut,
      distance: Math.round(this.distance),
      elapsed: Math.round(this.levelTime * 10) / 10,
      chips: this.chips
    })
    this.emitHud(true)
  }

  // ---------- 更新 ----------
  updateFlip(dt) {
    if (!this.flip.active) return
    this.flip.t = Math.min(1, this.flip.t + dt / FLIP_TIME)
    const t = easeInOut(this.flip.t)
    const y0 = laneY(this.flip.from)
    const y1 = laneY(this.flip.to)
    const r0 = this.flip.from === 'top' ? Math.PI : 0
    const r1 = this.flip.to === 'top' ? Math.PI : 0
    this.runner.group.position.y = y0 + (y1 - y0) * t
    this.runner.group.rotation.z = r0 + (r1 - r0) * t
    if (this.flip.t >= 1) {
      this.flip.active = false
      this.runner.group.position.y = y1
      this.runner.group.rotation.z = r1
    }
  }

  updateCamera(dt) {
    // 学习点：翻转只发生在角色身上，镜头始终保持竖直，页面不跟着旋转，
    // 这样跑动中也能正常读题、看对手，晕 3D 的同学也不容易被甩晕。
    const camX = this.distance + 1.5
    this.camera.position.x = camX
    this.camera.position.z = 17
    // 竖屏时按宽高比收缩前视距离，保证角色始终留在横向视野内
    const aspect = this.camera.aspect || 1
    const ndcTarget = aspect < 0.9 ? 0.56 : 0.62
    const ahead = Math.max(1.2, Math.min(8, ndcTarget * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * aspect * this.camera.position.z))
    this.camera.lookAt(this.distance + ahead, 0, 0)
    if (this.shake > 0.01) {
      this.shake = Math.max(0, this.shake - dt * 2.4)
      const s = this.shake * 0.4
      this.camera.position.x += (Math.random() - 0.5) * s
      this.camera.position.y += (Math.random() - 0.5) * s
    }
    this.runner.group.position.x = this.distance
    this.shieldRing.position.set(this.distance, this.runner.group.position.y + (this.gravity === 'top' ? -0.62 : 0.62), 0.1)
    this.starRing.position.copy(this.shieldRing.position)
  }

  updateBackground() {
    const camX = this.camera.position.x
    for (const l of this.starLayers) {
      l.obj.position.x = camX
      l.obj.position.y = 0
    }
    this.structures.position.x = camX + (this.distance * 0.25) % 22
    this.structures.position.y = 0
    for (let i = 0; i < this.nebula.length; i++) {
      this.nebula[i].position.x = camX + (i - 2) * 18
    }
    if (this.skyline) {
      this.skyline.position.x = camX
      const map = this.skyline.material.map
      if (map) map.offset.x = (this.distance * 0.0022) % 1
    }
  }

  updateWorldVisuals(dt) {
    const t = this.time
    for (const obs of this.obstacles) {
      if (!obs.mesh) continue
      const near = obs.d > this.distance - 24 && obs.d < this.distance + 75
      obs.mesh.visible = near && !obs.smashed
      if (obs.spinMesh) obs.spinMesh.rotation.z += dt * obs.spin * 4
      if (obs.bobMesh) obs.bobMesh.position.y = (obs.lane === 'top' ? 1.25 : -1.25) + Math.sin(t * 3 + obs.phase) * 0.22
      if (obs.type === 'laser' && obs.mesh.children[0]) {
        obs.mesh.children[0].material.opacity = 0.65 + Math.sin(t * 8 + obs.phase) * 0.25
      }
    }
    for (const beam of this.beams) {
      const near = beam.group.position.x > this.distance - 24 && beam.group.position.x < this.distance + 100
      beam.group.visible = near
      if (!near) continue
      beam.glow.material.opacity = 0.1 + (Math.sin(t * 2.2 + beam.phase) + 1) * 0.055
      beam.rings[0].rotation.z += dt * 0.9
      beam.rings[1].rotation.z -= dt * 0.9
    }
    for (const chip of this.chipsList) {
      if (!chip.mesh) continue
      const near = chip.d > this.distance - 6 && chip.d < this.distance + 55
      chip.mesh.visible = !chip.collected && near
      if (near && !chip.collected) {
        chip.mesh.rotation.y += dt * 3
        chip.mesh.rotation.x += dt * 1.6
        chip.mesh.position.y = chip.baseY + Math.sin(t * 4 + chip.d) * 0.08
      }
    }
    for (const s of this.skills) {
      if (!s.mesh) continue
      const near = s.d > this.distance - 6 && s.d < this.distance + 60
      s.mesh.visible = !s.taken && near
      if (near && !s.taken) {
        s.core.rotation.y += dt * 2
        s.ring.rotation.z += dt * 1.4
        s.mesh.position.y = s.baseY + Math.sin(t * 3 + s.d) * 0.1
      }
    }
    for (const { cp, ring, halo } of this.checkpointMeshes) {
      const near = cp.d > this.distance - 20 && cp.d < this.distance + 70
      ring.visible = near
      halo.visible = near
      if (near) {
        ring.rotation.z += dt * (cp.passed ? 1.8 : 0.5)
        halo.rotation.z -= dt * 0.8
        const glow = cp.passed ? 0.35 : 0.75
        ring.material.opacity = glow
      }
    }
    this.updateTrail(dt)
    for (const mesh of this.deathParticles) {
      if (!mesh.visible) continue
      mesh.userData.life -= dt
      if (mesh.userData.life <= 0) {
        mesh.visible = false
        continue
      }
      mesh.position.addScaledVector(mesh.userData.vel, dt)
      mesh.userData.vel.y -= dt * 6
      mesh.rotation.x += dt * 6
      mesh.material.opacity = Math.max(0, mesh.userData.life)
    }
    this.shieldRing.visible = this.shield > 0
    this.starRing.visible = this.star > 0
    if (this.shieldRing.visible) {
      this.shieldRing.rotation.z += dt * 2
      this.shieldRing.material.opacity = 0.55 + Math.sin(t * 6) * 0.25
    }
    if (this.starRing.visible) {
      this.starRing.rotation.z -= dt * 4
      this.starRing.material.opacity = 0.6 + Math.sin(t * 8) * 0.3
    }
    const flying = this.state === 'running'
    for (let i = 0; i < this.flames.length; i++) {
      const flame = this.flames[i]
      flame.visible = flying
      if (!flying) continue
      const flicker = 0.78 + Math.sin(t * 22 + i * 2.1) * 0.2
      flame.scale.set(1, flicker, 1)
      flame.material.opacity = 0.5 + flicker * 0.4
    }
    const speed = this.level && this.config ? speedOf(this.level) : 0
    const run = this.state === 'running' ? Math.sin(t * (6 + speed * 0.5)) : 0
    // 立绘没有骨骼，用轻微上下起伏 + 倾斜表现跑动；翻转由根节点完成。
    const visual = this.runner.visual
    if (visual) {
      visual.position.y = Math.abs(run) * 0.06
      visual.rotation.z = run * 0.05
      visual.scale.y = 1 + Math.max(0, run) * 0.012
    }
    this.runner.group.position.z = 0
  }

  updateTrail(dt) {
    for (const p of this.trail) {
      if (p.life <= 0) {
        if (p.mesh.visible) p.mesh.visible = false
        continue
      }
      p.life -= dt
      p.mesh.material.opacity = Math.max(0, p.life * 1.6)
      p.mesh.scale.setScalar(1 + (1 - p.life) * 1.6)
      p.mesh.position.x -= dt * 2
    }
  }

  spawnTrail(n = 1) {
    const color = this.runner.data.trail
    const y = this.runner.group.position.y + (this.gravity === 'top' ? -0.6 : 0.6)
    for (let i = 0; i < n; i++) {
      const slot = this.trail.find((p) => p.life <= 0)
      if (!slot) return
      slot.life = 0.5
      slot.mesh.visible = true
      slot.mesh.position.set(this.distance - 0.3 - Math.random() * 0.5, y + (Math.random() - 0.5) * 0.5, 0.1)
      slot.mesh.material.color.setHex(color)
      slot.mesh.material.opacity = 0.7
      slot.mesh.scale.setScalar(0.7)
    }
  }

  burst() {
    this.deathParticles.forEach((mesh) => {
      mesh.visible = true
      mesh.position.set(this.distance, this.gravity === 'top' ? -1.2 : 1.2, 0.3)
      mesh.userData.vel.set((Math.random() - 0.5) * 5, (Math.random() - 0.2) * 5, (Math.random() - 0.5) * 2)
      mesh.userData.life = 0.7
      mesh.material.opacity = 0.9
    })
  }

  updateGhosts(dt) {
    for (const [id, g] of this.ghosts) {
      g.mesh.position.x += (g.target.distance - g.mesh.position.x) * Math.min(1, dt * 10)
      const ty = laneY(g.target.gravity)
      g.mesh.position.y += (ty - g.mesh.position.y) * Math.min(1, dt * 10)
      const rot = g.target.gravity === 'top' ? Math.PI : 0
      g.mesh.rotation.z += (rot - g.mesh.rotation.z) * Math.min(1, dt * 10)
      const labelY = g.target.gravity === 'top' ? 4.1 : -4.1
      g.label.position.set(g.mesh.position.x, labelY, 0.2)
      const stale = this.time - g.updatedAt > 1
      g.mesh.visible = !stale && g.target.level === this.level && !g.target.eliminated && !g.target.finished
      g.label.visible = g.mesh.visible
      g.label.material.opacity = 0.75
    }
  }

  setGhosts(list = []) {
    const seen = new Set()
    for (const p of list) {
      if (p.id === this.selfId) continue
      seen.add(p.id)
      let g = this.ghosts.get(p.id)
      if (!g) {
        const built = buildRunner(p.character || 'deepseek', { ghost: true })
        const label = makeLabel(p.nickname || '玩家', '#c9e6ff', 26)
        label.scale.set(2.1, 0.52, 1)
        this.scene.add(built.group)
        this.scene.add(label)
        g = { mesh: built.group, label, target: { level: p.level, distance: p.distance, gravity: p.gravity }, updatedAt: this.time }
        this.ghosts.set(p.id, g)
      }
      g.target = { level: p.level, distance: p.distance, gravity: p.gravity, eliminated: p.eliminated, finished: p.finished }
      g.updatedAt = this.time
      if (g.mesh.position.x === 0) g.mesh.position.x = p.distance
    }
    for (const [id, g] of [...this.ghosts]) {
      if (!seen.has(id)) {
        this.scene.remove(g.mesh)
        this.scene.remove(g.label)
        this.disposeObject(g.mesh)
        g.label.material.map?.dispose()
        g.label.material.dispose()
        this.ghosts.delete(id)
      }
    }
  }

  checkCollisions() {
    if (this.star > 0) {
      for (const obs of this.obstacles) {
        if (obs.smashed) continue
        if (obs.lane !== this.gravity) continue
        if (Math.abs(obs.d - this.distance) < 0.8) {
          obs.smashed = true
          if (obs.mesh) obs.mesh.visible = false
          this.spawnTrail(4)
          this.shake = this.localSettings.screenShake ? 0.35 : 0
          this.callbacks.onSkill?.({ type: 'smash' })
        }
      }
      return
    }
    if (this.shield > 0) return
    const lane = this.flip.active ? (this.flip.t < 0.5 ? this.flip.from : this.flip.to) : this.gravity
    for (const obs of this.obstacles) {
      if (obs.smashed || obs.lane !== lane) continue
      if (Math.abs(obs.d - this.distance) < obs.w / 2 + 0.34) {
        this.death()
        return
      }
    }
  }

  checkPickups() {
    for (const chip of this.chipsList) {
      if (chip.collected) continue
      const magnetPull = this.magnet > 0 && chip.d > this.distance - 1 && chip.d < this.distance + 14
      const sameLane = chip.lane === this.gravity || (this.flip.active && chip.lane === this.flip.to)
      if (Math.abs(chip.d - this.distance) < 0.85 && (sameLane || magnetPull)) {
        chip.collected = true
        if (chip.mesh) chip.mesh.visible = false
        this.chips += 1
        this.totalChips += 1
        playSfx('chip')
        this.callbacks.onChip?.({ levelChips: this.chips, totalChips: this.totalChips })
      }
    }
    for (const s of this.skills) {
      if (s.taken) continue
      if (s.lane !== this.gravity) continue
      if (Math.abs(s.d - this.distance) < 0.9) {
        s.taken = true
        if (s.mesh) s.mesh.visible = false
        if (s.type === 'shield') this.shield = 5
        else if (s.type === 'slow') this.slow = 4.5
        else if (s.type === 'magnet') this.magnet = 6
        else if (s.type === 'star') this.star = 4.5
        playSfx('skill')
        this.callbacks.onSkill?.({ type: s.type })
      }
    }
  }

  checkCheckpoints() {
    for (const { cp, ring } of this.checkpointMeshes) {
      if (cp.passed) continue
      if (this.distance >= cp.d) {
        cp.passed = true
        this.lastCheckpoint = { index: cp.index, distance: cp.d }
        ring.material.color.setHex(0x9dff6a)
        playSfx('checkpoint')
        this.callbacks.onCheckpoint?.({ level: this.level, index: cp.index, distance: cp.d })
      }
    }
  }

  checkLevelProgress() {
    if (!this.data) return
    if (this.config.knowledgeGate && !this.gateTriggered && this.distance >= this.data.finish - 6) {
      this.distance = this.data.finish - 6
      this.gateTriggered = true
      this.state = 'gate'
      this.callbacks.onGate?.()
      this.emitHud(true)
      return
    }
    if (this.distance >= this.data.finish) {
      if (this.state === 'running') this.levelComplete(false)
    }
  }

  checkTimer(now) {
    if (!this.timerDeadline || this.state !== 'running') return
    if (now >= this.timerDeadline) {
      this.levelComplete(true)
    }
  }

  emitHud(force = false) {
    const now = performance.now()
    if (!force && now - this.lastHudAt < 100) return
    this.lastHudAt = now
    const limit = Number(this.config.levelTimeLimit) || 0
    const remain = this.state === 'paused'
      ? this.pausedRemain
      : this.timerDeadline ? Math.max(0, (this.timerDeadline - now) / 1000) : limit || 0
    this.callbacks.onHud?.({
      state: this.state,
      level: this.level,
      totalLevels: this.totalLevels,
      distance: Math.round(this.distance),
      length: this.data?.length || 0,
      progress: this.data?.length ? Math.min(1, this.distance / this.data.length) : 0,
      remain: Math.round(remain * 10) / 10,
      limit,
      speed: this.level ? speedOf(this.level) : 0,
      chips: this.chips,
      totalChips: this.totalChips,
      shield: Math.round(this.shield * 10) / 10,
      slow: this.slow,
      magnet: this.magnet,
      star: this.star,
      gravity: this.gravity,
      rank: this.rank,
      ping: this.ping,
      theme: this.data?.theme?.name || '',
      gate: !!this.config.knowledgeGate
    })
  }

  loop = (now) => {
    if (this.disposed) return
    const dt = Math.min(0.05, this.lastFrame ? (now - this.lastFrame) / 1000 : 0.016)
    this.lastFrame = now
    this.time += dt

    if (this.state === 'running') {
      this.levelTime += dt
      this.shield = Math.max(0, this.shield - dt)
      this.slow = Math.max(0, this.slow - dt)
      this.magnet = Math.max(0, this.magnet - dt)
      this.star = Math.max(0, this.star - dt)
      const slowFactor = this.slow > 0 ? 0.62 : 1
      this.distance += speedOf(this.level) * slowFactor * dt
      this.updateFlip(dt)
      this.checkCollisions()
      if (this.state === 'running') {
        this.checkPickups()
        this.checkCheckpoints()
        this.checkLevelProgress()
        this.checkTimer(now)
        if (now - this.lastTrailAt > 34) {
          this.lastTrailAt = now
          this.spawnTrail(1)
        }
      }
    } else if (this.state === 'dead' || this.state === 'gate' || this.state === 'levelDone') {
      this.shield = Math.max(0, this.shield - dt)
      this.star = Math.max(0, this.star - dt)
    } else if (this.state === 'paused') {
      // 暂停时冻结计时与移动
    }

    this.updateCamera(dt)
    this.updateBackground()
    this.updateWorldVisuals(dt)
    this.updateGhosts(dt)
    this.emitHud(false)
    this.renderer.render(this.scene, this.camera)
    this.raf = requestAnimationFrame(this.loop)
  }

  onResize() {
    if (!this.container || !this.renderer) return
    const w = this.container.clientWidth || 960
    const h = this.container.clientHeight || 600
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.resizeObserver?.disconnect()
    for (const g of this.ghosts.values()) {
      this.scene.remove(g.mesh)
      this.scene.remove(g.label)
      this.disposeObject(g.mesh)
    }
    this.ghosts.clear()
    this.scene.traverse((node) => {
      if (node.geometry) node.geometry.dispose?.()
      if (node.material) {
        if (Array.isArray(node.material)) node.material.forEach((m) => m.dispose?.())
        else node.material.dispose?.()
      }
    })
    this.renderer.dispose()
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement)
    }
  }
}