// 学习点：键位用 event.code 记录，与键盘布局无关；
// 改键冲突、保留键、每动作 1–2 键都在这里校验，游戏类不出现硬编码键名。

import { reactive } from 'vue'

export const KEY_ACTIONS = {
  plane: [
    { action: 'moveUp', label: '上移' },
    { action: 'moveDown', label: '下移' },
    { action: 'moveLeft', label: '左移' },
    { action: 'moveRight', label: '右移' },
    { action: 'attack', label: '攻击' },
    { action: 'dash', label: '冲刺' },
    { action: 'pause', label: '暂停' },
    { action: 'custom', label: '打开自定义规则' },
    { action: 'submit', label: '提交答案' }
  ],
  runner: [
    { action: 'flip', label: '翻转重力' },
    { action: 'choice1', label: '选项 1' },
    { action: 'choice2', label: '选项 2' },
    { action: 'choice3', label: '选项 3' },
    { action: 'choice4', label: '选项 4' },
    { action: 'submit', label: '提交答案' },
    { action: 'pause', label: '暂停（单机）' },
    { action: 'custom', label: '打开自定义' }
  ],
  island: [
    { action: 'moveLeft', label: '向左移动' },
    { action: 'moveRight', label: '向右移动' },
    { action: 'jump', label: '跳跃' },
    { action: 'interact', label: '交互 / 打开书页' },
    { action: 'submit', label: '提交答案' },
    { action: 'pause', label: '暂停' },
    { action: 'custom', label: '打开自定义规则' }
  ]
}

export const DEFAULT_BINDINGS = {
  plane: {
    moveUp: ['KeyW', 'ArrowUp'],
    moveDown: ['KeyS', 'ArrowDown'],
    moveLeft: ['KeyA', 'ArrowLeft'],
    moveRight: ['KeyD', 'ArrowRight'],
    attack: ['KeyJ'],
    dash: ['KeyK'],
    pause: ['KeyP'],
    custom: ['KeyO'],
    submit: ['Enter']
  },
  runner: {
    flip: ['Space'],
    choice1: ['Digit1'],
    choice2: ['Digit2'],
    choice3: ['Digit3'],
    choice4: ['Digit4'],
    submit: ['Enter'],
    pause: ['KeyP'],
    custom: ['KeyO']
  },
  island: {
    moveLeft: ['KeyA', 'ArrowLeft'],
    moveRight: ['KeyD', 'ArrowRight'],
    jump: ['Space', 'KeyW'],
    interact: ['KeyE'],
    submit: ['Enter'],
    pause: ['KeyP'],
    custom: ['KeyO']
  }
}

/** 系统保留键：不参与改键 */
export const RESERVED_CODES = ['Escape', 'Tab', 'F5', 'F11', 'F12', 'MetaLeft', 'MetaRight']

const LABELS = {
  Space: '空格',
  Enter: '回车',
  NumpadEnter: '小键盘回车',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Escape: 'Esc',
  Tab: 'Tab',
  Backspace: '退格',
  ShiftLeft: '左Shift',
  ShiftRight: '右Shift',
  ControlLeft: '左Ctrl',
  ControlRight: '右Ctrl',
  AltLeft: '左Alt',
  AltRight: '右Alt'
}

export function codeLabel(code) {
  if (!code) return '—'
  if (LABELS[code]) return LABELS[code]
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  if (code.startsWith('Numpad')) return `小键盘${code.slice(6)}`
  return code
}

export function actionLabel(module, action) {
  return KEY_ACTIONS[module]?.find((a) => a.action === action)?.label || action
}

const STORAGE = { plane: 'keybindings-plane', runner: 'keybindings-runner', island: 'keybindings-island' }
const cache = new Map()

export function loadBindings(module) {
  const defs = DEFAULT_BINDINGS[module]
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE[module]) || 'null')
    if (saved?.bindings) {
      const out = {}
      for (const { action } of KEY_ACTIONS[module]) {
        const arr = saved.bindings[action]
        out[action] = Array.isArray(arr) && arr.length ? arr.slice(0, 2).map(String) : [...defs[action]]
      }
      return out
    }
  } catch {
    /* 脏数据回落默认 */
  }
  return JSON.parse(JSON.stringify(defs))
}

export function saveBindings(module, bindings) {
  try {
    localStorage.setItem(STORAGE[module], JSON.stringify({ schemaVersion: 1, module, bindings, updatedAt: Date.now() }))
  } catch { /* ignore */ }
}

/** 返回占用该键的动作名（用于冲突提示） */
export function ownerOf(bindings, code) {
  for (const [action, codes] of Object.entries(bindings)) {
    if (codes.includes(code)) return action
  }
  return null
}

/** 录制新键时的校验：保留键 / 修饰键 / 冲突 */
export function validateNewBinding(module, bindings, action, code, replaceIndex = null) {
  if (!code) return { ok: false, reason: '没有捕获到按键' }
  if (RESERVED_CODES.includes(code)) return { ok: false, reason: `${codeLabel(code)} 是系统保留键` }
  if (/^(Shift|Control|Alt|Meta)/.test(code)) return { ok: false, reason: '不接受修饰键或组合键，请单独按一个键' }
  const owner = ownerOf(bindings, code)
  if (owner && owner !== action) return { ok: false, reason: `已被「${actionLabel(module, owner)}」使用` }
  if (bindings[action]?.includes(code)) return { ok: false, reason: '这个键已经绑定了当前动作' }
  const list = bindings[action] || []
  const replacing = Number.isInteger(replaceIndex) && replaceIndex >= 0 && replaceIndex < list.length
  if (!replacing && list.length >= 2) return { ok: false, reason: '每个动作最多 2 个键，请先删一个' }
  return { ok: true }
}

export function useKeybindings(module) {
  if (!cache.has(module)) {
    const state = reactive({ bindings: loadBindings(module) })
    cache.set(module, {
      state,
      persist() {
        saveBindings(module, state.bindings)
      },
      setBinding(action, index, code) {
        const check = validateNewBinding(module, state.bindings, action, code, index)
        if (!check.ok) return check
        const list = [...(state.bindings[action] || [])]
        if (index === -1 || index >= list.length) list.push(code)
        else list[index] = code
        state.bindings[action] = list
        this.persist()
        return { ok: true }
      },
      removeKey(action, code) {
        const list = state.bindings[action] || []
        if (list.length <= 1) return { ok: false, reason: '每个动作至少保留 1 个键' }
        state.bindings[action] = list.filter((c) => c !== code)
        this.persist()
        return { ok: true }
      },
      reset() {
        const defs = JSON.parse(JSON.stringify(DEFAULT_BINDINGS[module]))
        for (const key of Object.keys(state.bindings)) delete state.bindings[key]
        Object.assign(state.bindings, defs)
        this.persist()
      }
    })
  }
  const api = cache.get(module)
  return {
    bindings: api.state.bindings,
    setBinding: api.setBinding.bind(api),
    removeKey: api.removeKey.bind(api),
    reset: api.reset.bind(api)
  }
}

/** 给 HUD 用的提示文本 */
export function hintOf(bindings, action, fallback = '—') {
  const codes = bindings?.[action]
  return codes?.length ? codes.map(codeLabel).join(' / ') : fallback
}