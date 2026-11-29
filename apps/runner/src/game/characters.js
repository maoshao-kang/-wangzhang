// 学习点：十个角色只是立绘外观不同，hitbox / 速度 / 生命完全一致。
// 2.5D 侧视里用面向镜头的透明立牌（PlaneGeometry + WebP），
// 翻转仍由根节点绕脚底旋转 π，所以倒挂时人物跟着倒过来。
import * as THREE from 'three'

export const CHARACTER_HEIGHT = 1.5
const ASSET_BASE = import.meta.env.BASE_URL || './'

export const CHARACTER_LIST = [
  { id: 'chatgpt', name: 'ChatGPT 白龙', short: 'ChatGPT', file: 'characters/01_chatgpt.webp', color: 0xe9f2ff, accent: 0x9fe8ff, trail: 0xcfeaff, desc: '白龙 · 银白长裙' },
  { id: 'claude', name: 'Claude 橙红书卷', short: 'Claude', file: 'characters/02_claude.webp', color: 0xe0663d, accent: 0xffcf9e, trail: 0xff9a5e, desc: '橙红书卷 · 长裙' },
  { id: 'gemini', name: 'Gemini 星月猫耳', short: 'Gemini', file: 'characters/03_gemini.webp', color: 0x9b7bff, accent: 0x6ef2ff, trail: 0xb79bff, desc: '星月猫耳 · 紫发' },
  { id: 'grok', name: 'Grok 金发黑角', short: 'Grok', file: 'characters/04_grok.webp', color: 0xe6c264, accent: 0xfff2c2, trail: 0xffd166, desc: '金发黑角 · 黑金礼服' },
  { id: 'deepseek', name: 'DeepSeek 蓝鲸女仆', short: 'DeepSeek', file: 'characters/05_deepseek.webp', color: 0x5d8ef7, accent: 0xa8dcff, trail: 0x6fb7ff, desc: '蓝鲸女仆 · 白围裙' },
  { id: 'glm', name: 'GLM 黑狼', short: 'GLM', file: 'characters/06_glm.webp', color: 0xd7dbe8, accent: 0x8b95a8, trail: 0xc9d4e6, desc: '黑狼 · 黑白长裙' },
  { id: 'qwen', name: 'Qwen 蓝扇', short: 'Qwen', file: 'characters/07_qwen.webp', color: 0x6f9bff, accent: 0xcfe4ff, trail: 0x8fb8ff, desc: '蓝扇 · 蓝白汉服' },
  { id: 'kimi', name: 'Kimi 月牙', short: 'Kimi', file: 'characters/08_kimi.webp', color: 0xc3b2ff, accent: 0xffe8ff, trail: 0xd9c8ff, desc: '月牙 · 银紫洋装' },
  { id: 'wenxin', name: '文心一言 竹卷', short: '文心', file: 'characters/09_wenxin.webp', color: 0x5f8fe6, accent: 0xe8f4ff, trail: 0x87b6ff, desc: '竹卷 · 蓝白长裙' },
  { id: 'doubao', name: '豆包 黄团子', short: '豆包', file: 'characters/10_doubao.webp', color: 0xf2c64f, accent: 0xfff3b8, trail: 0xffd95e, desc: '黄团子 · 招手' }
]

export const CHAR_MAP = Object.fromEntries(CHARACTER_LIST.map((c) => [c.id, c]))

/** 构建一个站立在「脚底原点」的角色组；group.rotation.z = π 表示倒挂 */
export function buildRunner(characterId, opts = {}) {
  const data = CHAR_MAP[characterId] || CHAR_MAP.deepseek
  const ghost = !!opts.ghost
  const group = new THREE.Group()
  group.userData.character = data
  const visual = new THREE.Group()
  group.add(visual)

  // 贴图没加载完之前先显示同色剪影，本地 WebP 一般几十毫秒内就绪。
  const baseAspect = 0.7
  const material = new THREE.MeshBasicMaterial({
    color: data.color,
    transparent: true,
    opacity: ghost ? 0.3 : 0.6,
    alphaTest: 0.03,
    depthWrite: false,
    toneMapped: false
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(CHARACTER_HEIGHT * baseAspect, CHARACTER_HEIGHT), material)
  mesh.position.set(0, CHARACTER_HEIGHT / 2, 0)
  mesh.renderOrder = 4
  visual.add(mesh)

  new THREE.TextureLoader().load(ASSET_BASE + data.file, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    material.map = tex
    material.color.set(0xffffff)
    material.opacity = ghost ? 0.4 : 1
    material.needsUpdate = true
    const img = tex.image
    if (img?.width && img?.height) mesh.scale.x = img.width / img.height / baseAspect
  })

  return { group, visual, flames: [], legs: [], arms: [], data }
}
