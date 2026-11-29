// 学习点：自定义背景只进 IndexedDB（体积大），属性进度 / 自建关卡进 localStorage。
// 上传图片只在浏览器本地裁剪，不上传服务器；背景不参与碰撞。

const DB_NAME = 'island-assets'
const STORE = 'backgrounds'
const LIMIT = 10

function openDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('浏览器不支持 IndexedDB'))
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'levelId' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('IndexedDB 打开失败'))
  })
}

async function tx(mode, fn) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const store = t.objectStore(STORE)
    const out = fn(store)
    t.oncomplete = () => {
      db.close()
      resolve(out?.result ?? out)
    }
    t.onerror = () => {
      db.close()
      reject(t.error || new Error('IndexedDB 操作失败'))
    }
  })
}

export async function listBackgrounds() {
  try {
    const rows = await tx('readonly', (store) => store.getAll())
    return Array.isArray(rows) ? rows : []
  } catch {
    return []
  }
}

export async function getBackground(levelId) {
  try {
    const row = await tx('readonly', (store) => store.get(levelId))
    return row || null
  } catch {
    return null
  }
}

export async function deleteBackground(levelId) {
  try {
    await tx('readwrite', (store) => store.delete(levelId))
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: e?.message || '删除失败' }
  }
}

export function validateImage(file) {
  if (!file) return { ok: false, reason: '没有选择文件' }
  const type = String(file.type || '').toLowerCase()
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) {
    return { ok: false, reason: '只接受 PNG / JPG / WebP，不接受 GIF / SVG' }
  }
  if (file.size > 5 * 1024 * 1024) return { ok: false, reason: '图片不能超过 5MB' }
  return { ok: true }
}

/** 中心裁剪 16:9 + 压缩，短边至少 720 */
export async function cropTo16x9(file) {
  const check = validateImage(file)
  if (!check.ok) return check
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error('图片解码失败'))
      image.src = url
    })
    if (Math.min(img.naturalWidth, img.naturalHeight) < 720) {
      return { ok: false, reason: '图片短边至少 720px，避免放大后模糊' }
    }
    const targetRatio = 16 / 9
    let sw = img.naturalWidth
    let sh = Math.round(sw / targetRatio)
    if (sh > img.naturalHeight) {
      sh = img.naturalHeight
      sw = Math.round(sh * targetRatio)
    }
    const sx = (img.naturalWidth - sw) / 2
    const sy = (img.naturalHeight - sh) / 2
    const outW = Math.min(1920, sw)
    const outH = Math.round(outW / targetRatio)
    const canvas = document.createElement('canvas')
    canvas.width = outW
    canvas.height = outH
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85))
    if (!blob) return { ok: false, reason: '图片压缩失败，请换一张试试' }
    return { ok: true, blob, width: outW, height: outH }
  } catch (e) {
    return { ok: false, reason: e?.message || '图片处理失败' }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function saveBackground(levelId, file) {
  const rows = await listBackgrounds()
  if (!rows.some((r) => r.levelId === levelId) && rows.length >= LIMIT) {
    return { ok: false, reason: `最多 ${LIMIT} 张自定义背景，请先删除不用的图` }
  }
  const cropped = await cropTo16x9(file)
  if (!cropped.ok) return cropped
  const row = { levelId, name: String(file.name || '自定义背景').slice(0, 60), blob: cropped.blob, updatedAt: Date.now() }
  try {
    await tx('readwrite', (store) => store.put(row))
    return { ok: true, row }
  } catch (e) {
    return { ok: false, reason: e?.message || '保存失败' }
  }
}
