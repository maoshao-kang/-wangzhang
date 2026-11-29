// 学习点：账号同步只搬运明确列出的学习数据，不碰登录态、代码草稿与设备相关缓存。
export const SYNC_KEYS = [
  'bank-questions-v1',
  'bank-specs-v1',
  'bank-knowledge-v1',
  'bank-user-points-v1',
  'bank-published-v1',
  'bank-hidden-points-v1',
  'bank-hidden-modules-v1',
  'bank-nickname',
  'learner-nickname-token',
  'progress-v1',
  'plane-spec-v1',
  'plane-settings',
  'hall-settings',
  'hall-gesture-intro-v1',
  'runner-settings',
  'island-settings',
  'keybindings-plane',
  'keybindings-runner',
  'keybindings-island',
  'runner-profile',
  'runner-practice',
  'runner-practice-spec-v1',
  'island-profile',
  'island-progress-v1',
  'island-custom-levels-v1'
]

export const SYNC_KEY_SET = new Set(SYNC_KEYS)
export const SYNC_PAYLOAD_LIMIT = 2.5 * 1024 * 1024

export function isSyncKey(key) {
  return SYNC_KEY_SET.has(String(key))
}

/** 服务端与客户端共用的清洗：只接收白名单键，值必须是字符串 */
export function sanitizeSyncData(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, reason: '同步数据必须是对象' }
  }
  const data = {}
  let bytes = 0
  for (const [key, value] of Object.entries(input)) {
    if (!isSyncKey(key)) continue
    if (typeof value !== 'string') return { ok: false, reason: `字段 ${key} 不是字符串` }
    bytes += key.length + value.length
    if (bytes > SYNC_PAYLOAD_LIMIT) return { ok: false, reason: '同步数据超过 2.5MB，请先清理题库或导出备份' }
    data[key] = value
  }
  return { ok: true, data, bytes }
}