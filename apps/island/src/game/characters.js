// 学习点：10 个 AI 智能体只改外观，移动速度 / 跳跃力 / 碰撞盒完全一致。
// 角色立绘来自跑酷角色素材包（AI 产品拟人化同人立绘），禁止使用任何官方 Logo 或原版素材。

import * as THREE from 'three'

const SPRITE_H = 1.78
const DEFAULT_ASPECT = 0.62

export const CHARACTER_LIST = [
  { id: 'chatgpt', name: '白龙', short: 'ChatGPT', color: 0xe9f2ff, accent: 0x9fe8ff, desc: '银白长裙 · 龙角', file: '01_chatgpt.webp' },
  { id: 'claude', name: 'Claude', short: 'Claude', color: 0xe0663d, accent: 0xffcf9e, desc: '橙红书卷 · 长裙', file: '02_claude.webp' },
  { id: 'gemini', name: 'Gemini', short: 'Gemini', color: 0x9b7bff, accent: 0x6ef2ff, desc: '星月猫耳 · 紫发', file: '03_gemini.webp' },
  { id: 'grok', name: 'Grok', short: 'Grok', color: 0xe6c264, accent: 0xfff2c2, desc: '金发黑角 · 黑金礼服', file: '04_grok.webp' },
  { id: 'deepseek', name: '小蓝鲸', short: 'DeepSeek', color: 0x5d8ef7, accent: 0xa8dcff, desc: '蓝鲸女仆 · 白围裙', file: '05_deepseek.webp' },
  { id: 'glm', name: 'GLM', short: 'GLM', color: 0xd7dbe8, accent: 0x8b95a8, desc: '黑狼 · 黑白长裙', file: '06_glm.webp' },
  { id: 'qwen', name: '千问', short: 'Qwen', color: 0x6f9bff, accent: 0xcfe4ff, desc: '蓝扇 · 蓝白汉服', file: '07_qwen.webp' },
  { id: 'kimi', name: 'Kimi', short: 'Kimi', color: 0xc3b2ff, accent: 0xffe8ff, desc: '月牙 · 银紫洋装', file: '08_kimi.webp' },
  { id: 'wenxin', name: '文心一言', short: '文心', color: 0x5f8fe6, accent: 0xe8f4ff, desc: '竹卷 · 蓝白长裙', file: '09_wenxin.webp' },
  { id: 'doubao', name: '豆包本包', short: '豆包', color: 0xf2c64f, accent: 0xfff3b8, desc: '黄团子 · 招手', file: '10_doubao.webp' }
]

export const CHAR_MAP = Object.fromEntries(CHARACTER_LIST.map((c) => [c.id, c]))

const ASSET_BASE = new URL(import.meta.env.BASE_URL || './', document.baseURI)

export function characterArtUrl(character) {
  const data = typeof character === 'string' ? CHAR_MAP[character] : character
  if (!data?.file) return ''
  try {
    return new URL(`characters/${data.file}`, ASSET_BASE).href
  } catch {
    return `characters/${data.file}`
  }
}

export function buildCharacter(characterId) {
  const data = CHAR_MAP[characterId] || CHAR_MAP.deepseek
  const root = new THREE.Group()
  const visual = new THREE.Group()
  root.add(visual)

  const material = new THREE.MeshBasicMaterial({
    transparent: true,
    alphaTest: 0.04,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide
  })
  const sprite = new THREE.Mesh(new THREE.PlaneGeometry(SPRITE_H * DEFAULT_ASPECT, SPRITE_H), material)
  sprite.position.set(0, SPRITE_H / 2, 0)
  sprite.renderOrder = 6
  visual.add(sprite)

  const texture = new THREE.TextureLoader().load(characterArtUrl(data), (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace
    const img = tex.image
    if (!img?.width || !img?.height) return
    const aspect = img.width / img.height
    sprite.geometry.dispose()
    sprite.geometry = new THREE.PlaneGeometry(SPRITE_H * aspect, SPRITE_H)
    sprite.position.y = SPRITE_H / 2
  })
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  material.map = texture
  material.needsUpdate = true

  // 脚下光环与投影，立绘本身不参与碰撞
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.36, 0.5, 22),
    new THREE.MeshBasicMaterial({
      color: data.accent,
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false
    })
  )
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.03
  root.add(ring)

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.38, 20),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.24, depthWrite: false, toneMapped: false })
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.015
  shadow.scale.set(1, 0.42, 1)
  root.add(shadow)

  root.userData.character = data
  return { root, visual, sprite, material, data, ring, shadow }
}

/** 立牌动画：跑动时上下起伏 + 轻微摆动，待机时呼吸浮动 */
export function animateCharacter(model, t, running, dt) {
  if (!model) return
  const v = model.visual
  if (running) {
    const phase = Math.sin(t * 11)
    v.position.y = Math.abs(phase) * 0.07
    v.rotation.z = phase * 0.035
    v.scale.y = 1 + Math.sin(t * 22) * 0.015
  } else {
    v.position.y = 0.015 + Math.sin(t * 2.1) * 0.018
    v.rotation.z = Math.sin(t * 1.6) * 0.012
    v.scale.y = 1 + Math.sin(t * 2.1) * 0.008
  }
  model.ring.material.opacity = 0.3 + Math.sin(t * 4) * 0.1
  model.ring.scale.setScalar(1 + Math.sin(t * 4) * 0.04)
  model.shadow.material.opacity = 0.24 - v.position.y * 0.5
}
