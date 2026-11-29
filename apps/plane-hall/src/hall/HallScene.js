// 学习点：展厅 3D 层只负责「这颗知识球的表面有什么、被谁选中」，文字交给 Vue 面板。
// pointMode 下整颗球就是一屏，57 个知识点按斐波那契球面直接分布，分类只作为颜色与标签注释；
// 相机可以绕球任意偏航、接近两极俯仰，没有任何按钮：选中靠光点 / 标签与粒子聚焦。
import * as THREE from 'three'

const TAU = Math.PI * 2
const DEG = Math.PI / 180
const ATLAS_CELL = { w: 340, h: 200, cols: 3, rows: 4 }
const ATLAS_SIZE = 1024
const OCCLUDER_R = 5.95
const HUB_R = 6.52
const POINT_R = 7.02
const LABEL_R = 7.86
const LABEL_TANGENT = 1.78
const CENTER_Y = 0.55
const PITCH_LIMIT = 84 * DEG
const VFOV = 50
const GOLDEN = Math.PI * (3 - Math.sqrt(5))

function clamp(n, a, b) {
  return Math.min(b, Math.max(a, n))
}

function pad2(v) {
  const s = String(v)
  return /^\d+$/.test(s) ? s.padStart(2, '0') : s.toUpperCase()
}

function shortestAngle(from, to) {
  let d = (to - from) % TAU
  if (d > Math.PI) d -= TAU
  if (d < -Math.PI) d += TAU
  return d
}

function makeSoftDotTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 126)
  g.addColorStop(0, 'rgba(255, 255, 255, 1)')
  g.addColorStop(0.18, 'rgba(255, 255, 255, 0.92)')
  g.addColorStop(0.42, 'rgba(255, 255, 255, 0.34)')
  g.addColorStop(0.72, 'rgba(255, 255, 255, 0.08)')
  g.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 256)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeHaloRingTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, 256, 256)
  ctx.translate(128, 128)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)'
  ctx.lineWidth = 5
  ctx.shadowColor = 'rgba(255, 255, 255, 0.85)'
  ctx.shadowBlur = 12
  ctx.beginPath()
  ctx.arc(0, 0, 102, 0, TAU)
  ctx.stroke()
  ctx.lineWidth = 2
  ctx.globalAlpha = 0.55
  ctx.beginPath()
  ctx.arc(0, 0, 88, 0, TAU)
  ctx.stroke()
  ctx.globalAlpha = 0.9
  ctx.lineWidth = 3
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU
    ctx.beginPath()
    ctx.moveTo(Math.cos(a) * 112, Math.sin(a) * 112)
    ctx.lineTo(Math.cos(a) * 121, Math.sin(a) * 121)
    ctx.stroke()
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function wrapCJK(ctx, text, maxWidth, maxLines) {
  const chars = Array.from(String(text || ''))
  if (!chars.length) return []
  const isWord = (ch) => /[A-Za-z0-9]/.test(ch)
  const lines = []
  let line = ''
  for (const ch of chars) {
    if (ctx.measureText(line + ch).width > maxWidth && line) {
      lines.push(line)
      line = ch
      if (lines.length >= maxLines) break
    } else {
      line += ch
    }
  }
  if (lines.length < maxLines && line) lines.push(line)
  const truncated = lines.join('').length < chars.length
  if (!truncated && lines.length === 2 && Array.from(lines[1]).length <= 2) {
    let best = -1
    let bestScore = Infinity
    for (let k = 1; k < chars.length; k++) {
      if (isWord(chars[k - 1]) && isWord(chars[k])) continue
      if ('、。，．！？；：…—～·）】」』〉》”’,.!?'.includes(chars[k])) continue
      if ('（【「『〈《“‘('.includes(chars[k - 1])) continue
      const a = chars.slice(0, k).join('')
      const b = chars.slice(k).join('').replace(/^\s+/, '')
      if (!b) continue
      const wa = ctx.measureText(a).width
      const wb = ctx.measureText(b).width
      if (wa > maxWidth || wb > maxWidth) continue
      const score = Math.abs(wa - wb)
      if (score < bestScore) {
        bestScore = score
        best = k
      }
    }
    if (best > 0) {
      lines[0] = chars.slice(0, best).join('')
      lines[1] = chars.slice(best).join('').replace(/^\s+/, '')
    }
  }
  if (truncated && lines.length) {
    let last = lines[lines.length - 1]
    while (last.length && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1)
    lines[lines.length - 1] = last + '…'
  }
  return lines
}

function masteryColor(rate, seen) {
  if (!seen) return 0x3f6a7d
  if (rate >= 0.8) return 0x9dff6a
  if (rate >= 0.5) return 0xffb84d
  return 0xff6b84
}

const CATEGORY_COLORS = [
  0x57f2ff, 0x6fd3ff, 0x8f9dff, 0xb28cff, 0xff8fc7, 0xff9f80,
  0xffc861, 0x9dff6a, 0x63f2b0, 0x4fe0d8, 0x7fc8ff, 0xd6a2ff,
  0xffa6a6, 0xa8e6a1, 0x8fd3ff, 0xffd36e
]

function categoryColorOf(order) {
  const n = Number(order)
  if (!Number.isFinite(n) || n <= 0) return 0x57f2ff
  return CATEGORY_COLORS[(Math.floor(n) - 1) % CATEGORY_COLORS.length]
}

function pushColor(arr, i, color) {
  arr[i * 3] = color.r
  arr[i * 3 + 1] = color.g
  arr[i * 3 + 2] = color.b
}

export default class HallScene {
  constructor(container, options = {}) {
    this.container = container
    this.modules = options.modules || []
    this.pointMode = !!options.pointMode
    this.ball = options.ball || null
    this.masteryOf = options.masteryOf || (() => ({ seen: 0, correct: 0, rate: 0 }))
    this.countOf = options.countOf || (() => 0)
    this.onSelect = options.onSelect || (() => {})
    this.onHoverChange = options.onHoverChange || (() => {})
    this.reduceMotion = false
    this.disposed = false
    this.stations = []
    this.pointEntries = []
    this.labelMeshes = []
    this.atlases = []
    this.hovered = null
    this.hoveredPointId = ''
    this.selectedId = ''
    this.hoverInfoActive = false
    this.pendingHoverKey = ''
    this.pendingHit = null
    this.hoverStart = 0
    this.hoverDelay = 400
    this.pointerClient = { x: 0, y: 0 }
    this.dragging = false
    this.dragMoved = 0
    this.lastPointer = { x: 0, y: 0 }
    this.activePointers = new Map()
    this.pinchStart = null
    this.multiTouched = false
    this.inertia = { yaw: 0, pitch: 0 }
    this.userInteracted = false
    this.autoRotate = true
    this.gestureMode = false
    this.cameraTween = null
    this.twoHandBase = null
    this.clock = new THREE.Clock()
    this.center = new THREE.Vector3(0, CENTER_Y, 0)
    this.yaw = 0.55
    this.pitch = 18 * DEG
    this.zoomFactor = 1
    this.fitDistance = 20
    this.distance = 20
    this.targetDistance = 20
    this.scratchV = new THREE.Vector3()
    this.init()
  }

  init() {
    const w = this.container.clientWidth || window.innerWidth
    const h = this.container.clientHeight || window.innerHeight
    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x040a14)
    this.scene.fog = new THREE.FogExp2(0x040a14, 0.007)

    this.camera = new THREE.PerspectiveCamera(VFOV, w / h, 0.1, 140)
    this.camera.position.set(0, 8, 18)

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setSize(w, h)
    this.viewW = w
    this.viewH = h
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.06
    this.renderer.domElement.className = 'hall-canvas'
    this.container.appendChild(this.renderer.domElement)

    this.raycaster = new THREE.Raycaster()
    this.raycaster.params.Points = { threshold: 0.34 }
    this.softDot = makeSoftDotTexture()
    this.haloRing = makeHaloRingTexture()

    this.globeGroup = new THREE.Group()
    this.globeGroup.position.copy(this.center)
    this.scene.add(this.globeGroup)

    this.buildStars()
    this.buildGlobe()
    this.buildStations()
    this.buildPointLayers()
    this.buildHubs()
    this.buildConnectors()
    this.buildLabels()
    this.buildHalos()

    this.fitDistance = this.computeFitDistance()
    this.distance = this.fitDistance
    this.targetDistance = this.fitDistance
    this.bindEvents()
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(this.container)
    this.loop = this.loop.bind(this)
    this.raf = requestAnimationFrame(this.loop)
    this.updateCamera()
  }

  /* ---------- 球体与星空 ---------- */

  buildStars() {
    this.starGroup = new THREE.Group()
    for (let layer = 0; layer < 2; layer++) {
      const count = layer ? 300 : 520
      const geo = new THREE.BufferGeometry()
      const arr = new Float32Array(count * 3)
      for (let i = 0; i < count; i++) {
        const u = Math.random() * 2 - 1
        const a = Math.random() * TAU
        const r = 26 + Math.random() * 34
        const s = Math.sqrt(Math.max(0, 1 - u * u))
        arr[i * 3] = Math.cos(a) * s * r
        arr[i * 3 + 1] = u * r * 0.8 + 6
        arr[i * 3 + 2] = Math.sin(a) * s * r
      }
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3))
      const mat = new THREE.PointsMaterial({
        color: layer ? 0xffb84d : 0x9fdcff,
        size: layer ? 0.16 : 0.11,
        transparent: true,
        opacity: layer ? 0.4 : 0.58,
        depthWrite: false,
        sizeAttenuation: true,
        map: this.softDot,
        blending: THREE.AdditiveBlending
      })
      this.starGroup.add(new THREE.Points(geo, mat))
    }
    this.scene.add(this.starGroup)

    this.dustGroup = new THREE.Group()
    const dustCount = 180
    const dustGeo = new THREE.BufferGeometry()
    const dust = new Float32Array(dustCount * 3)
    for (let i = 0; i < dustCount; i++) {
      const u = Math.random() * 2 - 1
      const a = Math.random() * TAU
      const r = 8.6 + Math.random() * 5.4
      const s = Math.sqrt(Math.max(0, 1 - u * u))
      dust[i * 3] = Math.cos(a) * s * r
      dust[i * 3 + 1] = u * r * 0.9
      dust[i * 3 + 2] = Math.sin(a) * s * r
    }
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dust, 3))
    this.dust = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        color: 0x57f2ff,
        size: 0.09,
        map: this.softDot,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      })
    )
    this.dustGroup.add(this.dust)
    this.dustGroup.position.copy(this.center)
    this.scene.add(this.dustGroup)
  }

  buildGlobe() {
    this.occluder = new THREE.Mesh(
      new THREE.SphereGeometry(OCCLUDER_R, 56, 36),
      new THREE.MeshBasicMaterial({ color: 0x081a29, toneMapped: false })
    )
    this.occluder.renderOrder = 1
    this.globeGroup.add(this.occluder)

    this.innerRim = new THREE.Mesh(
      new THREE.SphereGeometry(OCCLUDER_R * 1.012, 48, 32),
      new THREE.MeshBasicMaterial({
        color: 0x1c8cb5,
        side: THREE.BackSide,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false
      })
    )
    this.globeGroup.add(this.innerRim)

    const atmosphere = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.softDot,
        color: 0x2d9ddf,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending
      })
    )
    atmosphere.scale.set(28, 28, 1)
    this.globeGroup.add(atmosphere)
    this.atmosphere = atmosphere

    const grid = new THREE.Group()
    const gridMat = new THREE.LineBasicMaterial({
      color: 0x57f2ff,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
    const gr = OCCLUDER_R * 1.006
    for (let lat = -75; lat <= 75; lat += 25) {
      const rad = lat * DEG
      const r = gr * Math.cos(rad)
      const y = gr * Math.sin(rad)
      const pts = []
      for (let i = 0; i <= 128; i++) {
        const a = (i / 128) * TAU
        pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r))
      }
      grid.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat))
    }
    for (let k = 0; k < 6; k++) {
      const pts = []
      const rot = (k / 6) * Math.PI
      for (let i = 0; i <= 128; i++) {
        const a = (i / 128) * TAU
        const x = Math.cos(a) * gr
        const y = Math.sin(a) * gr
        pts.push(new THREE.Vector3(x * Math.cos(rot), y, x * Math.sin(rot)))
      }
      grid.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat))
    }
    this.globeGroup.add(grid)

    const orbitMat = new THREE.MeshBasicMaterial({
      color: 0x57f2ff,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      toneMapped: false
    })
    const orbitMat2 = new THREE.MeshBasicMaterial({
      color: 0xffb84d,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      toneMapped: false
    })
    this.orbitRings = [
      new THREE.Mesh(new THREE.TorusGeometry(8.65, 0.009, 5, 220), orbitMat),
      new THREE.Mesh(new THREE.TorusGeometry(9.15, 0.007, 5, 220), orbitMat2)
    ]
    this.orbitRings[0].rotation.set(1.15, 0.2, 0.35)
    this.orbitRings[1].rotation.set(-0.55, 0.7, -0.2)
    this.globeGroup.add(...this.orbitRings)
  }

  fibonacciDir(index, total) {
    const y = 1 - ((index + 0.5) * 2) / total
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    const a = index * GOLDEN
    return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
  }

  buildStations() {
    const modules = this.modules
    const total = Math.max(1, modules.length)
    this.stationDirs = modules.map((_, i) => this.fibonacciDir(i, total))
    this.stations = modules.map((m, i) => {
      const dir = this.stationDirs[i]
      const up = Math.abs(dir.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)
      const u = new THREE.Vector3().crossVectors(up, dir).normalize()
      const v = new THREE.Vector3().crossVectors(dir, u).normalize()
      const station = {
        index: i,
        module: m,
        isUser: m.builtin === false || !!m.user,
        dir,
        u,
        v,
        hubPos: dir.clone().multiplyScalar(HUB_R),
        labelPos: dir.clone().multiplyScalar(LABEL_R).addScaledVector(u, (i % 2 ? 1 : -1) * LABEL_TANGENT),
        points: m.points || [],
        label: null,
        pointsEntries: []
      }
      return station
    })
    this.buildPointEntries()
  }

  buildPointEntries() {
    const entries = []
    let idx = 0
    for (const station of this.stations) {
      const points = station.points
      if (!points.length) {
        station.emptyEntry = { station, point: null, position: station.hubPos.clone(), index: -1, dir: station.dir }
        continue
      }
      points.forEach((point, pi) => {
        const seed = this.seedOf(point.id)
        const angle = (pi / points.length) * TAU + ((seed % 360) * DEG)
        const tilt = points.length <= 1 ? 0 : 0.115 + (pi % 2) * 0.04 + ((seed >> 5) % 3) * 0.012
        const pointDir = station.dir
          .clone()
          .multiplyScalar(Math.cos(tilt))
          .addScaledVector(station.u, Math.cos(angle) * Math.sin(tilt))
          .addScaledVector(station.v, Math.sin(angle) * Math.sin(tilt))
          .normalize()
        const radius = POINT_R + ((seed % 5) - 2) * 0.045
        const position = pointDir.multiplyScalar(radius)
        const entry = {
          index: idx++,
          station,
          point,
          position,
          dir: position.clone().normalize(),
          world: position.clone().add(this.center),
          phase: (seed % 1000) / 1000 * TAU
        }
        station.pointsEntries.push(entry)
        entries.push(entry)
      })
    }
    this.pointEntries = entries
  }

  seedOf(str) {
    let h = 2166136261
    for (let i = 0; i < String(str).length; i++) {
      h ^= String(str).charCodeAt(i)
      h = Math.imul(h, 16777619)
    }
    return h >>> 0
  }

  pointColor(point) {
    const m = this.masteryOf(point.id)
    if (!m.seen && this.pointMode && point.categoryOrder) return categoryColorOf(point.categoryOrder)
    return masteryColor(m.rate, m.seen)
  }

  stationColor(station) {
    if (station.isUser) return 0xe3cd9f
    const stats = this.moduleStats(station.module)
    if (!stats.seen) return 0x66d9ef
    return masteryColor(stats.rate, stats.seen)
  }

  moduleStats(module) {
    let seen = 0
    let correct = 0
    for (const p of module.points || []) {
      const m = this.masteryOf(p.id)
      seen += m.seen || 0
      correct += m.correct || 0
    }
    return { seen, correct, rate: seen ? correct / seen : 0 }
  }

  buildPointLayers() {
    const count = Math.max(1, this.pointEntries.length)
    this.pointCoreColors = new Float32Array(count * 3)
    this.pointGlowColors = new Float32Array(count * 3)
    const positions = new Float32Array(count * 3)
    for (const entry of this.pointEntries) {
      positions[entry.index * 3] = entry.position.x
      positions[entry.index * 3 + 1] = entry.position.y
      positions[entry.index * 3 + 2] = entry.position.z
      const c = new THREE.Color(this.pointColor(entry.point))
      pushColor(this.pointCoreColors, entry.index, c)
      pushColor(this.pointGlowColors, entry.index, c)
    }

    const coreGeo = new THREE.BufferGeometry()
    coreGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    coreGeo.setAttribute('color', new THREE.BufferAttribute(this.pointCoreColors, 3))
    this.pointCore = new THREE.Points(
      coreGeo,
      new THREE.PointsMaterial({
        size: 0.23,
        map: this.softDot,
        vertexColors: true,
        transparent: true,
        opacity: 0.98,
        depthWrite: false,
        sizeAttenuation: true,
        blending: THREE.AdditiveBlending,
        toneMapped: false
      })
    )
    this.globeGroup.add(this.pointCore)

    const glowGeo = new THREE.BufferGeometry()
    glowGeo.setAttribute('position', new THREE.BufferAttribute(positions.slice(), 3))
    glowGeo.setAttribute('color', new THREE.BufferAttribute(this.pointGlowColors, 3))
    this.pointGlow = new THREE.Points(
      glowGeo,
      new THREE.PointsMaterial({
        size: 0.9,
        map: this.softDot,
        vertexColors: true,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
        sizeAttenuation: true,
        blending: THREE.AdditiveBlending,
        toneMapped: false
      })
    )
    this.globeGroup.add(this.pointGlow)
  }

  buildHubs() {
    if (this.pointMode) {
      this.hubMesh = null
      this.hubGlow = null
      return
    }
    const count = this.stations.length
    this.hubMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.165, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      Math.max(1, count)
    )
    this.hubMesh.count = count
    const dummy = new THREE.Object3D()
    const hubPositions = new Float32Array(Math.max(1, count) * 3)
    const hubColors = new Float32Array(Math.max(1, count) * 3)
    this.stations.forEach((station, i) => {
      dummy.position.copy(station.hubPos)
      dummy.rotation.set(station.index * 0.7, station.index * 1.1, 0)
      dummy.scale.set(1.1, 1.1, 1.45)
      dummy.updateMatrix()
      this.hubMesh.setMatrixAt(i, dummy.matrix)
      const c = new THREE.Color(this.stationColor(station))
      this.hubMesh.setColorAt(i, c)
      pushColor(hubColors, i, c)
      hubPositions[i * 3] = station.hubPos.x
      hubPositions[i * 3 + 1] = station.hubPos.y
      hubPositions[i * 3 + 2] = station.hubPos.z
    })
    this.hubMesh.instanceMatrix.needsUpdate = true
    if (this.hubMesh.instanceColor) this.hubMesh.instanceColor.needsUpdate = true
    this.globeGroup.add(this.hubMesh)

    const glowGeo = new THREE.BufferGeometry()
    glowGeo.setAttribute('position', new THREE.BufferAttribute(hubPositions, 3))
    glowGeo.setAttribute('color', new THREE.BufferAttribute(hubColors, 3))
    this.hubGlow = new THREE.Points(
      glowGeo,
      new THREE.PointsMaterial({
        size: 1.05,
        map: this.softDot,
        vertexColors: true,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
        sizeAttenuation: true,
        blending: THREE.AdditiveBlending,
        toneMapped: false
      })
    )
    this.globeGroup.add(this.hubGlow)
  }

  buildConnectors() {
    if (this.pointMode) {
      this.connectors = null
      return
    }
    const verts = []
    const colors = []
    for (const station of this.stations) {
      const base = new THREE.Color(this.stationColor(station))
      for (const entry of station.pointsEntries) {
        verts.push(station.hubPos.x, station.hubPos.y, station.hubPos.z)
        verts.push(entry.position.x, entry.position.y, entry.position.z)
        const dim = 0.36
        colors.push(base.r * dim, base.g * dim, base.b * dim)
        colors.push(base.r * 0.18, base.g * 0.18, base.b * 0.18)
      }
      verts.push(station.hubPos.x, station.hubPos.y, station.hubPos.z)
      verts.push(station.labelPos.x, station.labelPos.y, station.labelPos.z)
      colors.push(0.2, 0.55, 0.65)
      colors.push(0.08, 0.22, 0.28)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    this.connectors = new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      })
    )
    this.globeGroup.add(this.connectors)
  }

  buildLabels() {
    const perAtlas = ATLAS_CELL.cols * ATLAS_CELL.rows
    const atlasCount = Math.max(1, Math.ceil(this.stations.length / perAtlas))
    this.atlases = []
    for (let a = 0; a < atlasCount; a++) {
      const canvas = document.createElement('canvas')
      canvas.width = ATLAS_SIZE
      canvas.height = ATLAS_SIZE
      const texture = new THREE.CanvasTexture(canvas)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.anisotropy = 4
      const material = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: THREE.DoubleSide,
        toneMapped: false
      })
      this.atlases.push({ canvas, ctx: canvas.getContext('2d'), texture, material, start: a * perAtlas })
    }

    for (const station of this.stations) {
      const atlasIndex = Math.floor(station.index / perAtlas)
      const cell = station.index % perAtlas
      const geo = new THREE.PlaneGeometry(2.62, 1.54)
      const col = cell % ATLAS_CELL.cols
      const row = Math.floor(cell / ATLAS_CELL.cols)
      const x = col * ATLAS_CELL.w
      const y = row * ATLAS_CELL.h
      const u0 = (x + 1) / ATLAS_SIZE
      const u1 = (x + ATLAS_CELL.w - 1) / ATLAS_SIZE
      const v1 = 1 - (y + 1) / ATLAS_SIZE
      const v0 = 1 - (y + ATLAS_CELL.h - 1) / ATLAS_SIZE
      const uv = geo.attributes.uv
      uv.setXY(0, u0, v1)
      uv.setXY(1, u1, v1)
      uv.setXY(2, u0, v0)
      uv.setXY(3, u1, v0)
      uv.needsUpdate = true
      const mesh = new THREE.Mesh(geo, this.atlases[atlasIndex].material)
      mesh.position.copy(station.labelPos)
      mesh.userData.station = station
      mesh.renderOrder = 8
      this.labelMeshes.push(mesh)
      this.globeGroup.add(mesh)
      station.label = mesh
      station.atlasIndex = atlasIndex
      station.cell = cell
    }
    this.redrawLabels()
  }

  redrawLabels() {
    for (const atlas of this.atlases) {
      const ctx = atlas.ctx
      ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE)
      for (const station of this.stations) {
        if (station.atlasIndex !== this.atlases.indexOf(atlas)) continue
        this.drawLabelCell(ctx, station)
      }
      atlas.texture.needsUpdate = true
    }
  }

  drawLabelCell(ctx, station) {
    if (this.pointMode) {
      this.drawPointLabelCell(ctx, station)
      return
    }
    const m = station.module
    const col = station.cell % ATLAS_CELL.cols
    const row = Math.floor(station.cell / ATLAS_CELL.cols)
    const x = col * ATLAS_CELL.w
    const y = row * ATLAS_CELL.h
    const w = ATLAS_CELL.w
    const h = ATLAS_CELL.h
    const stats = this.moduleStats(m)
    const pct = Math.round(stats.rate * 100)
    const color = station.isUser ? '#e3cd9f' : '#57f2ff'

    ctx.save()
    ctx.translate(x, y)
    const grad = ctx.createLinearGradient(0, 0, 0, h)
    grad.addColorStop(0, 'rgba(9, 25, 43, 0.94)')
    grad.addColorStop(1, 'rgba(4, 12, 22, 0.9)')
    roundRect(ctx, 3, 3, w - 6, h - 6, 20)
    ctx.fillStyle = grad
    ctx.fill()
    ctx.strokeStyle = station.isUser ? 'rgba(227, 205, 159, 0.8)' : 'rgba(87, 242, 255, 0.42)'
    ctx.lineWidth = 2.2
    if (station.isUser) ctx.setLineDash([12, 8])
    ctx.stroke()
    ctx.setLineDash([])

    ctx.fillStyle = color
    ctx.font = '700 34px "Cascadia Mono", Consolas, monospace'
    ctx.fillText(pad2(m.moduleId), 24, 50)
    if (station.isUser) {
      ctx.fillStyle = 'rgba(227, 205, 159, 0.95)'
      ctx.font = '700 17px "Segoe UI", "Microsoft YaHei", sans-serif'
      ctx.textAlign = 'right'
      ctx.fillText('我的', w - 24, 46)
      ctx.textAlign = 'left'
    }

    ctx.strokeStyle = 'rgba(87, 242, 255, 0.16)'
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.moveTo(24, 64)
    ctx.lineTo(w - 24, 64)
    ctx.stroke()

    ctx.fillStyle = '#eaf7ff'
    ctx.font = '600 32px "Segoe UI", "Microsoft YaHei", sans-serif'
    const lines = wrapCJK(ctx, m.moduleName, w - 48, 2)
    lines.forEach((line, i) => ctx.fillText(line, 24, 104 + i * 38))

    const bottomY = h - 24
    ctx.fillStyle = 'rgba(139, 164, 184, 0.95)'
    ctx.font = '20px "Segoe UI", "Microsoft YaHei", sans-serif'
    ctx.fillText(`${(m.points || []).length} 光点`, 24, bottomY)
    ctx.fillStyle = pct ? (pct >= 80 ? '#9dff6a' : pct >= 50 ? '#ffb84d' : '#ff6b84') : '#4c6a83'
    ctx.textAlign = 'right'
    ctx.font = '700 20px "Cascadia Mono", Consolas, monospace'
    ctx.fillText(`掌握 ${pct}%`, w - 24, bottomY)
    ctx.textAlign = 'left'
    ctx.restore()
  }

  /** 一球一屏时，卡片就是球面上的一个知识点，而不是球中球 */
  drawPointLabelCell(ctx, station) {
    const point = station.points[0]
    if (!point) return
    const col = station.cell % ATLAS_CELL.cols
    const row = Math.floor(station.cell / ATLAS_CELL.cols)
    const x = col * ATLAS_CELL.w
    const y = row * ATLAS_CELL.h
    const w = ATLAS_CELL.w
    const h = ATLAS_CELL.h
    const stats = this.masteryOf(point.id)
    const pct = Math.round((stats.rate || 0) * 100)
    const accent = station.isUser ? 0xe3cd9f : categoryColorOf(point.categoryOrder)
    const accentCss = `#${new THREE.Color(accent).getHexString()}`

    ctx.save()
    ctx.translate(x, y)
    const grad = ctx.createLinearGradient(0, 0, 0, h)
    grad.addColorStop(0, 'rgba(9, 25, 43, 0.94)')
    grad.addColorStop(1, 'rgba(4, 12, 22, 0.9)')
    roundRect(ctx, 3, 3, w - 6, h - 6, 20)
    ctx.fillStyle = grad
    ctx.fill()
    ctx.strokeStyle = station.isUser ? 'rgba(227, 205, 159, 0.8)' : 'rgba(87, 242, 255, 0.42)'
    ctx.lineWidth = 2.2
    if (station.isUser) ctx.setLineDash([12, 8])
    ctx.stroke()
    ctx.setLineDash([])

    ctx.fillStyle = accentCss
    ctx.font = '700 19px "Segoe UI", "Microsoft YaHei", sans-serif'
    ctx.fillText('知识点', 24, 44)
    ctx.textAlign = 'right'
    ctx.fillStyle = station.isUser ? 'rgba(227, 205, 159, 0.95)' : 'rgba(139, 164, 184, 0.95)'
    ctx.font = '600 17px "Segoe UI", "Microsoft YaHei", sans-serif'
    const kicker = station.isUser ? '我的' : (point.categoryName || '')
    const kickerLine = kicker ? wrapCJK(ctx, kicker, w - 150, 1)[0] : ''
    if (kickerLine) ctx.fillText(kickerLine, w - 24, 44)
    ctx.textAlign = 'left'

    ctx.strokeStyle = 'rgba(87, 242, 255, 0.16)'
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.moveTo(24, 58)
    ctx.lineTo(w - 24, 58)
    ctx.stroke()

    ctx.fillStyle = '#eaf7ff'
    ctx.font = '600 30px "Segoe UI", "Microsoft YaHei", sans-serif'
    const lines = wrapCJK(ctx, point.name, w - 48, 2)
    lines.forEach((line, i) => ctx.fillText(line, 24, 98 + i * 36))

    const bottomY = h - 24
    ctx.fillStyle = 'rgba(139, 164, 184, 0.95)'
    ctx.font = '18px "Segoe UI", "Microsoft YaHei", sans-serif'
    ctx.fillText(stats.seen ? `作答 ${stats.seen} 次` : '尚未作答', 24, bottomY)
    ctx.fillStyle = pct ? (pct >= 80 ? '#9dff6a' : pct >= 50 ? '#ffb84d' : '#ff6b84') : '#4c6a83'
    ctx.textAlign = 'right'
    ctx.font = '700 19px "Cascadia Mono", Consolas, monospace'
    ctx.fillText(`掌握 ${pct}%`, w - 24, bottomY)
    ctx.textAlign = 'left'
    ctx.restore()
  }

  buildHalos() {
    const makeGlow = (color, opacity) =>
      new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.softDot,
          color,
          transparent: true,
          opacity,
          depthWrite: false,
          depthTest: true,
          blending: THREE.AdditiveBlending
        })
      )
    const makeRing = (color) =>
      new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.haloRing,
          color,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
          depthTest: true,
          blending: THREE.AdditiveBlending
        })
      )

    this.hoverGlow = makeGlow(0x57f2ff, 0.55)
    this.hoverGlow.scale.set(2.1, 2.1, 1)
    this.hoverGlow.visible = false
    this.hoverRing = makeRing(0x57f2ff)
    this.hoverRing.scale.set(1.35, 1.35, 1)
    this.hoverRing.visible = false
    this.globeGroup.add(this.hoverGlow, this.hoverRing)

    this.selectionGlow = makeGlow(0xffb84d, 0.5)
    this.selectionGlow.scale.set(2.4, 2.4, 1)
    this.selectionGlow.visible = false
    this.selectionRing = makeRing(0xffb84d)
    this.selectionRing.scale.set(1.55, 1.55, 1)
    this.selectionRing.visible = false
    this.globeGroup.add(this.selectionGlow, this.selectionRing)
  }

  /* ---------- 相机 ---------- */

  computeFitDistance() {
    const aspect = this.camera?.aspect || 1
    const vFov = VFOV * DEG
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect)
    const radius = LABEL_R + 1.45
    const vFit = radius / Math.tan(vFov / 2)
    const hFit = radius / Math.tan(hFov / 2)
    return clamp(Math.max(vFit * 0.88, hFit * 0.97), 14, 62)
  }

  applyCameraPosition() {
    const horizontal = Math.cos(this.pitch) * this.distance
    this.camera.position.set(
      Math.sin(this.yaw) * horizontal,
      this.center.y + Math.sin(this.pitch) * this.distance,
      Math.cos(this.yaw) * horizontal
    )
    this.camera.lookAt(this.center)
    this.camera.updateMatrixWorld()
  }

  updateCamera() {
    const fit = this.fitDistance || this.computeFitDistance()
    this.targetDistance = clamp(fit * this.zoomFactor, fit * 0.5, fit * 1.9)
    this.distance += (this.targetDistance - this.distance) * 0.14
    this.applyCameraPosition()
  }

  /* ---------- 主循环 ---------- */

  loop() {
    if (this.disposed) return
    const dt = Math.min(0.05, this.clock.getDelta())
    const now = performance.now()
    const t = now / 1000

    if (this.cameraTween && !this.dragging && !this.twoHandBase) {
      const d = shortestAngle(this.yaw, this.cameraTween.yaw)
      this.yaw += d * 0.09
      this.pitch += (this.cameraTween.pitch - this.pitch) * 0.09
      this.zoomFactor += (this.cameraTween.zoom - this.zoomFactor) * 0.09
      if (Math.abs(d) < 0.002 && Math.abs(this.cameraTween.pitch - this.pitch) < 0.002) this.cameraTween = null
    } else if (!this.dragging && !this.twoHandBase) {
      if (Math.abs(this.inertia.yaw) > 0.00005 || Math.abs(this.inertia.pitch) > 0.00005) {
        this.yaw += this.inertia.yaw
        this.pitch = clamp(this.pitch + this.inertia.pitch, -PITCH_LIMIT, PITCH_LIMIT)
        this.inertia.yaw *= 0.93
        this.inertia.pitch *= 0.93
      }
    }

    if (this.autoRotate && !this.userInteracted && !this.reduceMotion && !this.dragging) {
      this.yaw += dt * 0.042
    }
    this.updateCamera()

    const nearDir = this.scratchV.copy(this.camera.position).sub(this.center).normalize()
    if (this.labelMeshes.length) {
      // 标签按「恒定屏幕宽度」缩放：竖屏只展示最正对镜头的 4 个，横屏 6 个，避免卡片互相遮挡。
      const W = this.viewW || this.container.clientWidth || window.innerWidth
      const H = this.viewH || this.container.clientHeight || window.innerHeight
      const portrait = this.camera.aspect < 0.82
      const targetWidth = clamp(W * (portrait ? 0.4 : 0.13), portrait ? 130 : 160, portrait ? 170 : 210)
      const targetHeight = targetWidth * (1.54 / 2.62)
      const maxLabels = portrait ? 4 : 6
      const tanHalf = Math.tan((VFOV * DEG) / 2)
      const labelWorld = this.labelWorld || (this.labelWorld = new THREE.Vector3())
      const labelNdc = this.labelNdc || (this.labelNdc = new THREE.Vector3())
      const halfW = targetWidth / 2
      const halfH = targetHeight / 2
      const safeTop = portrait ? H * 0.13 : H * 0.08
      const safeBottom = portrait ? H * 0.12 : H * 0.07
      const shown = []
      for (const station of this.stations) {
        const label = station.label
        if (!label) continue
        const facing = station.dir.dot(nearDir)
        if (facing <= 0.06) {
          label.visible = false
          continue
        }
        labelWorld.copy(station.labelPos).add(this.center)
        labelNdc.copy(labelWorld).project(this.camera)
        if (labelNdc.z < -1 || labelNdc.z > 1) {
          label.visible = false
          continue
        }
        const sx = (labelNdc.x * 0.5 + 0.5) * W
        const sy = (-labelNdc.y * 0.5 + 0.5) * H
        if (sx - halfW < 10 || sx + halfW > W - 10 || sy - halfH < safeTop || sy + halfH > H - safeBottom) {
          label.visible = false
          continue
        }
        shown.push({
          station,
          facing,
          dist: labelWorld.distanceTo(this.camera.position),
          sx,
          sy
        })
      }
      shown.sort((a, b) => b.facing - a.facing)
      const placed = []
      for (const item of shown) {
        if (placed.length >= maxLabels) break
        const overlap = placed.some((q) =>
          Math.abs(q.sx - item.sx) < targetWidth * 1.06 &&
          Math.abs(q.sy - item.sy) < targetHeight * 1.06
        )
        if (!overlap) placed.push(item)
      }
      const allowed = new Set(placed.map((item) => item.station))
      if (this.hovered && shown.some((item) => item.station === this.hovered)) allowed.add(this.hovered)
      if (this.selectedId) {
        const sel = this.stations.find((st) => String(st.module.moduleId) === this.selectedId)
        if (sel && shown.some((item) => item.station === sel)) allowed.add(sel)
      }
      for (const station of this.stations) {
        const label = station.label
        if (!label) continue
        if (!allowed.has(station)) {
          label.visible = false
          continue
        }
        const item = shown.find((x) => x.station === station)
        const dist = item ? item.dist : this.distance
        const pxPerUnit = H / (2 * dist * tanHalf)
        const s = clamp(targetWidth / 2.62 / pxPerUnit, 0.32, 2.8) * (this.hovered === station ? 1.07 : 1)
        label.visible = true
        label.quaternion.copy(this.camera.quaternion)
        label.scale.setScalar(s)
      }
    }

    if (this.orbitRings && !this.reduceMotion) {
      this.orbitRings[0].rotation.z += dt * 0.04
      this.orbitRings[1].rotation.z -= dt * 0.026
    }
    if (this.atmosphere) {
      const k = 1 + (this.reduceMotion ? 0 : Math.sin(t * 0.7) * 0.02)
      this.atmosphere.scale.set(28 * k, 28 * k, 1)
    }
    this.starGroup.rotation.y += dt * 0.002
    this.dustGroup.rotation.y += dt * 0.006

    if (this.selectionGlow.visible) {
      const k = 1 + (this.reduceMotion ? 0 : Math.sin(t * 2.4) * 0.06)
      this.selectionRing.scale.set(1.55 * k, 1.55 * k, 1)
      this.selectionGlow.material.opacity = 0.4 + (this.reduceMotion ? 0 : Math.sin(t * 2.4) * 0.1)
    }
    if (this.hoverGlow.visible) {
      const k = 1 + (this.reduceMotion ? 0 : Math.sin(t * 5.2) * 0.05)
      this.hoverRing.scale.set(1.35 * k, 1.35 * k, 1)
    }

    if (this.pendingHoverKey && this.pendingHit) {
      const delay = this.gestureMode ? 480 : this.hoverDelay
      if (now - this.hoverStart >= delay) this.commitHover()
    }

    this.renderer.render(this.scene, this.camera)
    this.raf = requestAnimationFrame(this.loop)
  }

  /* ---------- 拾取 ---------- */

  setRayFromScreen(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect()
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera)
    return rect
  }

  frontFacingPointHit(hits, occluderHit) {
    for (const hit of hits) {
      if (!occluderHit || hit.distance < occluderHit.distance - 0.02) return hit
    }
    return null
  }

  pickAtScreen(clientX, clientY, tolerance) {
    if (!this.renderer || !this.pointEntries.length) return null
    this.camera.updateMatrixWorld()
    const rect = this.setRayFromScreen(clientX, clientY)
    const occluderHit = this.raycaster.intersectObject(this.occluder, false)[0] || null
    const pointHits = this.raycaster.intersectObject(this.pointGlow, false)
    const pointHit = this.frontFacingPointHit(pointHits, occluderHit)
    if (pointHit) {
      const entry = this.pointEntries[pointHit.instanceId]
      if (entry) return { type: 'point', entry, station: entry.station, point: entry.point }
    }
    if (this.hubMesh) {
      const hubHit = this.raycaster.intersectObject(this.hubMesh, false)[0] || null
      if (hubHit && (!occluderHit || hubHit.distance < occluderHit.distance - 0.02)) {
        const station = this.stations[hubHit.instanceId]
        if (station) return { type: 'station', station }
      }
    }
    const labelHits = this.raycaster.intersectObjects(this.labelMeshes, false)
    for (const hit of labelHits) {
      if (!hit.object.visible) continue
      if (occluderHit && hit.distance >= occluderHit.distance - 0.02) continue
      const station = hit.object.userData.station
      if (!station) continue
      if (this.pointMode && station.pointsEntries[0]) {
        const entry = station.pointsEntries[0]
        return { type: 'point', entry, station, point: entry.point }
      }
      return { type: 'station', station }
    }

    const tol = tolerance ?? (this.gestureMode ? Math.max(42, Math.min(rect.width, rect.height) * 0.062) : Math.max(22, Math.min(rect.width, rect.height) * 0.03))
    const nearDir = this.scratchV.copy(this.camera.position).sub(this.center).normalize()
    let best = null
    let bestDist = tol
    for (const entry of this.pointEntries) {
      if (entry.dir.dot(nearDir) < 0.02) continue
      const p = entry.world.clone().project(this.camera)
      if (p.z < -1 || p.z > 1) continue
      const sx = rect.left + (p.x * 0.5 + 0.5) * rect.width
      const sy = rect.top + (-p.y * 0.5 + 0.5) * rect.height
      const d = Math.hypot(sx - clientX, sy - clientY)
      if (d < bestDist) {
        bestDist = d
        best = { type: 'point', entry, station: entry.station, point: entry.point, screen: { x: sx, y: sy } }
      }
    }
    return best
  }

  hoverKeyOf(hit) {
    if (!hit) return ''
    return hit.type === 'point' ? `p:${hit.point?.id || ''}:${hit.station.index}` : `s:${hit.station.index}`
  }

  setPendingHover(hit, clientX, clientY) {
    this.pointerClient = { x: clientX, y: clientY }
    const key = this.hoverKeyOf(hit)
    if (key === this.pendingHoverKey) {
      this.pendingHit = hit
      return
    }
    if (this.hoverInfoActive) {
      this.hoverInfoActive = false
      this.onHoverChange(null)
    }
    this.pendingHoverKey = key
    this.pendingHit = hit
    this.hoverStart = performance.now()
    if (!key) {
      this.clearHover()
      return
    }
    this.showHoverVisual(hit)
  }

  showHoverVisual(hit) {
    if (!hit) {
      this.hoverGlow.visible = false
      this.hoverRing.visible = false
      this.hovered = null
      this.hoveredPointId = ''
      return
    }
    this.hovered = hit.station
    this.hoveredPointId = hit.type === 'point' ? hit.point?.id || '' : ''
    const pos = hit.type === 'point' ? hit.entry.position : hit.station.hubPos
    this.hoverGlow.position.copy(pos)
    this.hoverRing.position.copy(pos)
    this.hoverGlow.visible = true
    this.hoverRing.visible = true
  }

  commitHover() {
    if (this.disposed) return
    const hit = this.pickAtScreen(this.pointerClient.x, this.pointerClient.y)
    if (!hit) {
      this.clearHover()
      return
    }
    this.pendingHoverKey = this.hoverKeyOf(hit)
    this.pendingHit = hit
    this.showHoverVisual(hit)
    const names = hit.type === 'point'
      ? [hit.point.name]
      : (hit.station.module.points || []).slice(0, 3).map((p) => p.name)
    this.hoverInfoActive = true
    this.onHoverChange({
      module: hit.station.module,
      point: hit.type === 'point' ? hit.point : null,
      names,
      x: this.pointerClient.x,
      y: this.pointerClient.y
    })
  }

  clearHover() {
    this.pendingHoverKey = ''
    this.pendingHit = null
    this.hovered = null
    this.hoveredPointId = ''
    this.hoverGlow.visible = false
    this.hoverRing.visible = false
    if (this.hoverInfoActive) {
      this.hoverInfoActive = false
      this.onHoverChange(null)
    }
  }

  /* ---------- 选中 ---------- */

  selectModule(moduleId, pointId = '') {
    const station = this.stations.find((s) => String(s.module.moduleId) === String(moduleId))
    this.selectedId = station ? String(station.module.moduleId) : ''
    if (!station) {
      this.clearSelection()
      return
    }
    let pos = station.hubPos
    if (pointId) {
      const entry = this.pointEntries.find((e) => e.point?.id === pointId)
      if (entry) pos = entry.position
    }
    this.selectionGlow.position.copy(pos)
    this.selectionRing.position.copy(pos)
    this.selectionGlow.visible = true
    this.selectionRing.visible = true
    this.selectionGlow.material.color.set(station.isUser ? 0xe3cd9f : 0xffb84d)
    this.selectionRing.material.color.set(station.isUser ? 0xe3cd9f : 0xffb84d)
  }

  clearSelection() {
    this.selectedId = ''
    this.selectionGlow.visible = false
    this.selectionRing.visible = false
  }

  focusPoint(pointId) {
    const entry = this.pointEntries.find((e) => e.point?.id === pointId)
    if (!entry) return
    this.selectModule(entry.station.module.moduleId, pointId)
    const dir = entry.dir
    const targetPitch = clamp(Math.asin(clamp(dir.y, -1, 1)), -PITCH_LIMIT, PITCH_LIMIT)
    const targetYaw = Math.atan2(dir.x, dir.z) + shortestAngle(this.yaw, Math.atan2(dir.x, dir.z)) * 0
    this.cameraTween = {
      yaw: this.yaw + shortestAngle(this.yaw, targetYaw),
      pitch: targetPitch,
      zoom: Math.min(this.zoomFactor, 0.92)
    }
    this.userInteracted = true
    this.autoRotate = false
  }

  refreshProgress() {
    if (this.disposed) return
    const coreColor = this.pointCore.geometry.attributes.color
    const glowColor = this.pointGlow.geometry.attributes.color
    for (const entry of this.pointEntries) {
      const c = new THREE.Color(this.pointColor(entry.point))
      pushColor(coreColor.array, entry.index, c)
      pushColor(glowColor.array, entry.index, c)
    }
    coreColor.needsUpdate = true
    glowColor.needsUpdate = true
    if (this.hubMesh && this.hubGlow) {
      const hubColors = this.hubGlow.geometry.attributes.color
      this.stations.forEach((station, i) => {
        const c = new THREE.Color(this.stationColor(station))
        this.hubMesh.setColorAt(i, c)
        pushColor(hubColors.array, i, c)
      })
      if (this.hubMesh.instanceColor) this.hubMesh.instanceColor.needsUpdate = true
      hubColors.needsUpdate = true
    }
    this.redrawLabels()
  }

  /* ---------- 交互 ---------- */

  handlePointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    this.dragging = true
    this.dragMoved = 0
    this.lastPointer = { x: e.clientX, y: e.clientY }
    this.userInteracted = true
    this.autoRotate = false
    this.gestureMode = false
    this.cameraTween = null
    this.inertia.yaw = 0
    this.inertia.pitch = 0
    this.clearHover()
    if (this.activePointers.size === 2) {
      const pts = [...this.activePointers.values()]
      this.multiTouched = true
      this.pinchStart = {
        dist: Math.max(40, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)),
        zoom: this.zoomFactor
      }
    }
    this.renderer.domElement.setPointerCapture?.(e.pointerId)
  }

  handlePointerMove(e) {
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    }
    if (this.activePointers.size === 2) {
      const pts = [...this.activePointers.values()]
      const dist = Math.max(40, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y))
      if (this.pinchStart) {
        this.zoomFactor = clamp(this.pinchStart.zoom * (this.pinchStart.dist / dist), 0.5, 1.85)
        this.updateCamera()
      }
      this.userInteracted = true
      return
    }
    this.userInteracted = true
    this.autoRotate = false
    if (this.dragging) {
      const dx = e.clientX - this.lastPointer.x
      const dy = e.clientY - this.lastPointer.y
      this.lastPointer = { x: e.clientX, y: e.clientY }
      this.dragMoved += Math.abs(dx) + Math.abs(dy)
      if (this.dragMoved > 5) {
        const dYaw = -dx * 0.0055
        const dPitch = dy * 0.0034
        this.yaw += dYaw
        this.pitch = clamp(this.pitch + dPitch, -PITCH_LIMIT, PITCH_LIMIT)
        this.inertia.yaw = dYaw
        this.inertia.pitch = dPitch
        this.clearHover()
        this.updateCamera()
      }
      return
    }
    const hit = this.pickAtScreen(e.clientX, e.clientY)
    this.setPendingHover(hit, e.clientX, e.clientY)
  }

  handlePointerUp(e) {
    this.activePointers.delete(e.pointerId)
    const moved = this.dragMoved
    this.dragging = false
    if (this.activePointers.size === 0) {
      this.pinchStart = null
      const wasMulti = this.multiTouched
      this.multiTouched = false
      if (wasMulti) return
    }
    if (this.multiTouched) return
    if (moved > 8) return
    const hit = this.pickAtScreen(e.clientX, e.clientY)
    if (!hit) return
    this.selectModule(hit.station.module.moduleId, hit.point?.id)
    this.onSelect(hit.station.module, hit.point || null)
  }

  handleWheel(e) {
    e.preventDefault()
    this.userInteracted = true
    this.autoRotate = false
    this.gestureMode = false
    this.cameraTween = null
    this.zoomFactor = clamp(this.zoomFactor * Math.exp(e.deltaY * 0.0011), 0.5, 1.85)
    this.updateCamera()
  }

  handlePointerLeave() {
    if (!this.dragging) this.clearHover()
  }

  bindEvents() {
    const el = this.renderer.domElement
    el.style.touchAction = 'none'
    this.onPointerDown = (e) => this.handlePointerDown(e)
    this.onPointerMove = (e) => this.handlePointerMove(e)
    this.onPointerUp = (e) => this.handlePointerUp(e)
    this.onPointerLeave = () => this.handlePointerLeave()
    this.onWheel = (e) => this.handleWheel(e)
    el.addEventListener('pointerdown', this.onPointerDown)
    el.addEventListener('pointermove', this.onPointerMove)
    el.addEventListener('pointerup', this.onPointerUp)
    el.addEventListener('pointercancel', this.onPointerUp)
    el.addEventListener('pointerleave', this.onPointerLeave)
    el.addEventListener('wheel', this.onWheel, { passive: false })
  }

  /* ---------- 手势层：屏幕归一化坐标 0–1 ---------- */

  hoverAtScreen(nx, ny) {
    if (this.disposed) return null
    this.gestureMode = true
    this.userInteracted = true
    this.autoRotate = false
    this.inertia.yaw = 0
    this.inertia.pitch = 0
    const rect = this.renderer.domElement.getBoundingClientRect()
    const cx = rect.left + clamp(nx, 0, 1) * rect.width
    const cy = rect.top + clamp(ny, 0, 1) * rect.height
    this.pointerClient = { x: cx, y: cy }
    const hit = this.pickAtScreen(cx, cy)
    this.setPendingHover(hit, cx, cy)
    if (!hit) return null
    // 返回命中目标在屏幕上的归一化位置，让粒子聚焦被「吸」到光点上，
    // 手掌只需大致对准，微抖不会让聚焦点漂走。
    let sx = cx
    let sy = cy
    if (hit.screen) {
      sx = hit.screen.x
      sy = hit.screen.y
    } else {
      const world = hit.type === 'point'
        ? hit.entry.world
        : this.scratchV.copy(hit.station.hubPos).add(this.center)
      const p = world.clone().project(this.camera)
      sx = rect.left + (p.x * 0.5 + 0.5) * rect.width
      sy = rect.top + (-p.y * 0.5 + 0.5) * rect.height
    }
    return {
      x: clamp((sx - rect.left) / Math.max(1, rect.width), 0, 1),
      y: clamp((sy - rect.top) / Math.max(1, rect.height), 0, 1)
    }
  }

  beginTwoHand() {
    this.twoHandBase = { yaw: this.yaw, pitch: this.pitch, zoom: this.zoomFactor }
    this.cameraTween = null
    this.inertia.yaw = 0
    this.inertia.pitch = 0
    this.gestureMode = true
    this.userInteracted = true
    this.autoRotate = false
    this.clearHover()
  }

  gestureTwoHand(payload) {
    if (this.disposed) return
    if (!payload?.active) {
      this.twoHandBase = null
      return
    }
    if (!this.twoHandBase) this.beginTwoHand()
    const base = this.twoHandBase
    const ratio = clamp(Number(payload.ratio) || 1, 0.42, 2.4)
    const dx = clamp(Number(payload.dx) || 0, -0.7, 0.7)
    const dy = clamp(Number(payload.dy) || 0, -0.7, 0.7)
    this.zoomFactor = clamp(base.zoom / ratio, 0.5, 1.85)
    this.yaw = base.yaw - dx * 3.1
    this.pitch = clamp(base.pitch + dy * 1.85, -PITCH_LIMIT, PITCH_LIMIT)
    this.clearHover()
    this.updateCamera()
  }

  endTwoHand() {
    this.twoHandBase = null
  }

  // 单手张开手掌旋转：按帧增量转知识球，手感与拖拽一致。
  gestureRotate(payload) {
    if (this.disposed || !payload?.active) return
    const dx = clamp(Number(payload.dx) || 0, -0.2, 0.2)
    const dy = clamp(Number(payload.dy) || 0, -0.2, 0.2)
    this.gestureMode = true
    this.userInteracted = true
    this.autoRotate = false
    this.inertia.yaw = 0
    this.inertia.pitch = 0
    if (!dx && !dy) return
    this.yaw -= dx * 4.6
    this.pitch = clamp(this.pitch + dy * 2.8, -PITCH_LIMIT, PITCH_LIMIT)
    this.clearHover()
    this.updateCamera()
  }

  confirmHover() {
    if (this.disposed) return null
    const hit = this.pickAtScreen(this.pointerClient.x, this.pointerClient.y, 58)
    if (!hit) return null
    this.selectModule(hit.station.module.moduleId, hit.point?.id)
    this.pendingHoverKey = this.hoverKeyOf(hit)
    this.pendingHit = hit
    this.showHoverVisual(hit)
    this.onSelect(hit.station.module, hit.point || null)
    return { module: hit.station.module, point: hit.point || null }
  }

  gestureLeave() {
    this.clearHover()
  }

  setReduceMotion(v) {
    this.reduceMotion = !!v
    if (this.reduceMotion) this.autoRotate = false
  }

  /* ---------- 尺寸与销毁 ---------- */

  resize() {
    if (this.disposed) return
    const w = this.container.clientWidth || window.innerWidth
    const h = this.container.clientHeight || window.innerHeight
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h)
    this.viewW = w
    this.viewH = h
    this.fitDistance = this.computeFitDistance()
    this.updateCamera()
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.resizeObserver?.disconnect()
    const el = this.renderer.domElement
    el.removeEventListener('pointerdown', this.onPointerDown)
    el.removeEventListener('pointermove', this.onPointerMove)
    el.removeEventListener('pointerup', this.onPointerUp)
    el.removeEventListener('pointercancel', this.onPointerUp)
    el.removeEventListener('pointerleave', this.onPointerLeave)
    el.removeEventListener('wheel', this.onWheel)
    this.scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose()
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        mats.forEach((m) => {
          if (m.map) m.map.dispose()
          m.dispose()
        })
      }
    })
    this.softDot?.dispose()
    this.haloRing?.dispose()
    this.renderer.dispose()
    el.remove()
  }
}