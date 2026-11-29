// 学习点：所有模型与贴图都用 Three.js 基础几何体 + CanvasTexture 现场生成，
// 不引用任何外部素材，离线单文件也能完整显示。
import * as THREE from 'three'

export function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 4) {
  const chars = [...String(text || '')]
  const lines = []
  let line = ''
  for (const ch of chars) {
    const test = line + ch
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line)
      line = ch
    } else {
      line = test
    }
  }
  if (line) lines.push(line)
  if (lines.length > maxLines) {
    lines.length = maxLines
    let last = lines[maxLines - 1]
    while (last.length && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1)
    lines[maxLines - 1] = last + '…'
  }
  lines.forEach((row, i) => ctx.fillText(row, x, y + i * lineHeight))
  return lines.length
}

export function makeCardTexture(letter, text, accent = '#57f2ff', isCode = false) {
  const w = 640
  const h = 380
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')

  ctx.clearRect(0, 0, w, h)
  const grad = ctx.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, 'rgba(7, 26, 42, 0.96)')
  grad.addColorStop(1, 'rgba(3, 10, 20, 0.92)')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.roundRect(10, 10, w - 20, h - 20, 22)
  ctx.fill()

  ctx.strokeStyle = accent
  ctx.globalAlpha = 0.75
  ctx.lineWidth = 3
  ctx.stroke()
  ctx.globalAlpha = 1

  ctx.strokeStyle = accent
  ctx.globalAlpha = 0.55
  ctx.lineWidth = 2
  const corner = 34
  ;[[24, 24, 1, 1], [w - 24, 24, -1, 1], [24, h - 24, 1, -1], [w - 24, h - 24, -1, -1]].forEach(([x, y, sx, sy]) => {
    ctx.beginPath()
    ctx.moveTo(x, y + sy * corner)
    ctx.lineTo(x, y)
    ctx.lineTo(x + sx * corner, y)
    ctx.stroke()
  })
  ctx.globalAlpha = 1

  ctx.font = '700 96px "Cascadia Code", Consolas, monospace'
  ctx.fillStyle = accent
  ctx.textBaseline = 'top'
  ctx.fillText(letter, 40, 34)
  ctx.font = '600 18px "Cascadia Code", Consolas, monospace'
  ctx.fillStyle = 'rgba(190, 228, 245, 0.55)'
  ctx.fillText('SELECT / 点击', 42, 152)

  if (isCode) {
    ctx.fillStyle = 'rgba(87, 242, 255, 0.06)'
    ctx.beginPath()
    ctx.roundRect(34, 170, w - 68, h - 226, 10)
    ctx.fill()
    ctx.strokeStyle = 'rgba(87, 242, 255, 0.28)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(34, 178)
    ctx.lineTo(34, h - 64)
    ctx.stroke()
    ctx.font = '500 32px "Cascadia Code", "Microsoft YaHei", Consolas, monospace'
    ctx.fillStyle = '#c9f7ff'
    wrapCanvasText(ctx, text, 48, 186, w - 96, 42, 4)
  } else {
    ctx.font = '500 36px "Microsoft YaHei", "PingFang SC", sans-serif'
    ctx.fillStyle = '#e9f8ff'
    wrapCanvasText(ctx, text, 42, 184, w - 84, 45, 4)
  }

  ctx.strokeStyle = 'rgba(87, 242, 255, 0.18)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(42, h - 48)
  ctx.lineTo(w - 42, h - 48)
  ctx.stroke()
  ctx.fillStyle = 'rgba(87, 242, 255, 0.45)'
  ctx.font = '500 18px "Cascadia Code", monospace'
  ctx.fillText('QUIZ.CORE // HOLOGRAM', 42, h - 38)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

export function makeGlowTexture(color = '#57f2ff') {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const hex = String(color).replace('#', '')
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex.slice(0, 6)
  const r = parseInt(full.slice(0, 2), 16) || 87
  const g = parseInt(full.slice(2, 4), 16) || 242
  const b = parseInt(full.slice(4, 6), 16) || 255
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 1)`)
  grad.addColorStop(0.25, `rgba(${r}, ${g}, ${b}, 0.85)`)
  grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, 0.16)`)
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function makeNebulaTexture(inner = 'rgba(87, 242, 255, 0.24)', outer = 'rgba(12, 30, 56, 0)') {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const grad = ctx.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 2)
  grad.addColorStop(0, inner)
  grad.addColorStop(0.45, inner.replace(/[\d.]+\)$/, '0.08)'))
  grad.addColorStop(1, outer)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function makeShip() {
  const g = new THREE.Group()
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xd7f2ff, metalness: 0.75, roughness: 0.28, emissive: 0x0a3d55, emissiveIntensity: 0.7
  })
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.38, 1.55, 4), bodyMat)
  body.rotation.x = -Math.PI / 2
  body.rotation.z = Math.PI / 4
  body.scale.z = 1.2
  g.add(body)

  const wingMat = new THREE.MeshStandardMaterial({
    color: 0x123b52, metalness: 0.6, roughness: 0.35, emissive: 0x0b6580, emissiveIntensity: 0.6, side: THREE.DoubleSide
  })
  const shape = new THREE.Shape()
  shape.moveTo(0.15, 0.5)
  shape.lineTo(1.25, -0.15)
  shape.lineTo(0.35, -0.65)
  shape.lineTo(0.1, -0.25)
  shape.closePath()
  const wingGeo = new THREE.ShapeGeometry(shape)
  const wingL = new THREE.Mesh(wingGeo, wingMat)
  wingL.rotation.x = -Math.PI / 2
  wingL.position.set(-0.05, -0.06, 0.25)
  const wingR = wingL.clone()
  wingR.scale.x = -1
  g.add(wingL, wingR)

  const cockpit = new THREE.Mesh(
    new THREE.SphereGeometry(0.19, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0x57f2ff, emissive: 0x57f2ff, emissiveIntensity: 1.6, metalness: 0.2, roughness: 0.1 })
  )
  cockpit.position.set(0, 0.12, 0.28)
  cockpit.scale.set(0.8, 0.5, 1.5)
  g.add(cockpit)

  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture('#57f2ff'), color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9
  }))
  glow.scale.set(0.85, 0.85, 0.85)
  glow.position.set(0, 0, 0.85)
  g.add(glow)

  const shield = new THREE.Mesh(
    new THREE.SphereGeometry(0.92, 18, 14),
    new THREE.MeshBasicMaterial({ color: 0x57f2ff, wireframe: true, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false })
  )
  shield.visible = false
  shield.name = 'shield'
  g.add(shield)

  g.userData.engine = glow
  g.userData.shield = shield
  return g
}

export function makeEnemy(type = 'scout') {
  const g = new THREE.Group()
  if (type === 'scout') {
    const mat = new THREE.MeshStandardMaterial({ color: 0x7a1428, metalness: 0.4, roughness: 0.4, emissive: 0xff3e63, emissiveIntensity: 0.65 })
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.15, 6), mat)
    body.rotation.x = Math.PI / 2
    g.add(body)
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffc2cd })
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), eyeMat)
    eye.position.z = 0.55
    g.add(eye)
    const wingGeo = new THREE.BoxGeometry(1.15, 0.04, 0.28)
    const wing = new THREE.Mesh(wingGeo, mat)
    wing.position.z = -0.1
    g.add(wing)
  } else if (type === 'gunner') {
    const mat = new THREE.MeshStandardMaterial({ color: 0x6b3f0c, metalness: 0.55, roughness: 0.35, emissive: 0xffb84d, emissiveIntensity: 0.55 })
    const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.58, 0), mat)
    body.scale.set(1, 1, 1.4)
    g.add(body)
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.78, 0.035, 6, 30),
      new THREE.MeshBasicMaterial({ color: 0xffb84d, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending })
    )
    ring.rotation.x = Math.PI / 2
    g.add(ring)
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.6, 6), mat)
    barrel.rotation.x = Math.PI / 2
    barrel.position.z = 0.75
    g.add(barrel)
  } else {
    const mat = new THREE.MeshStandardMaterial({ color: 0x45101e, metalness: 0.5, roughness: 0.5, emissive: 0x9e1734, emissiveIntensity: 0.5 })
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.82, 0), mat)
    body.scale.set(1.15, 0.8, 1)
    g.add(body)
    const plateGeo = new THREE.BoxGeometry(1.8, 0.08, 0.5)
    const plate = new THREE.Mesh(plateGeo, mat)
    plate.position.set(0, 0, 0.2)
    g.add(plate)
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xff6b85 })
    )
    core.position.z = 0.65
    g.add(core)
  }
  return g
}

export function makeBoss() {
  const g = new THREE.Group()
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x0a2233, metalness: 0.7, roughness: 0.25, emissive: 0x57f2ff, emissiveIntensity: 0.9
  })
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.15, 1), coreMat)
  core.name = 'core'
  g.add(core)

  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(1.95, 22, 16),
    new THREE.MeshBasicMaterial({ color: 0x57f2ff, wireframe: true, transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending })
  )
  g.add(shell)

  const rings = []
  const specs = [
    [2.5, 0x57f2ff, 0.42],
    [3.0, 0xffb84d, 0.3],
    [3.55, 0x9dff6a, 0.22]
  ]
  specs.forEach(([radius, color, opacity], i) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.035, 6, 64),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending })
    )
    ring.rotation.set(Math.PI / 2 + i * 0.5, i * 0.6, 0)
    ring.userData.baseColor = color
    ring.userData.speed = 0.18 + i * 0.1
    g.add(ring)
    rings.push(ring)
  })

  const light = new THREE.PointLight(0x57f2ff, 4.5, 18, 2)
  light.position.set(0, 0, 1)
  g.add(light)

  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture('#57f2ff'), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false
  }))
  glow.scale.set(8, 8, 8)
  g.add(glow)

  g.userData.core = core
  g.userData.coreMat = coreMat
  g.userData.shell = shell
  g.userData.rings = rings
  g.userData.light = light
  g.userData.glow = glow
  return g
}

export function disposeObject(root) {
  if (!root) return
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose?.()
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
    for (const m of mats) {
      for (const key of Object.keys(m)) {
        const v = m[key]
        if (v && v.isTexture) v.dispose?.()
      }
      m.dispose?.()
    }
  })
}