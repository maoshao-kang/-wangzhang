// 学习点：输入层把 event.code 映射成「动作」，
// 游戏只问 isDown('attack')，改键后无需改任何游戏代码。

import { loadBindings } from '../settings/keybindings.js'

function isTypingTarget(el) {
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true
}

export class Input {
  constructor(module) {
    this.module = module
    this.bindings = loadBindings(module)
    this.down = new Set()
    this.justPressed = new Set()
    this.codeToAction = new Map()
    this.enabled = true
    this.attached = false
    this.virtualDown = new Set()
    this.virtualPressed = new Set()
    this.staticBlock = false
    this.buildMap()

    this.onKeyDown = this.handleKeyDown.bind(this)
    this.onKeyUp = this.handleKeyUp.bind(this)
    this.onBlur = () => {
      this.down.clear()
      this.justPressed.clear()
    }
  }

  buildMap() {
    this.codeToAction.clear()
    for (const [action, codes] of Object.entries(this.bindings || {})) {
      for (const code of codes) this.codeToAction.set(code, action)
    }
  }

  setBindings(bindings) {
    this.bindings = bindings
    this.buildMap()
  }

  attach(target = window) {
    if (this.attached) return
    this.target = target
    target.addEventListener('keydown', this.onKeyDown)
    target.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
    this.attached = true
  }

  detach() {
    if (!this.attached) return
    this.target.removeEventListener('keydown', this.onKeyDown)
    this.target.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    this.attached = false
    this.down.clear()
    this.justPressed.clear()
  }

  /** 面板打开 / 暂停时禁用玩法按键 */
  setEnabled(enabled) {
    this.enabled = !!enabled
    if (!this.enabled) {
      this.down.clear()
      this.justPressed.clear()
      this.virtualDown.clear()
    }
  }

  /** 全局输入框遮挡（弹窗里的输入框不在 activeElement 上时也能用） */
  setInputBlocked(blocked) {
    this.staticBlock = !!blocked
  }

  handleKeyDown(e) {
    if (!this.enabled || this.staticBlock) return
    if (e.repeat) return
    if (isTypingTarget(e.target) || isTypingTarget(document.activeElement)) return
    const action = this.codeToAction.get(e.code)
    if (!action) return
    // 避免空格/方向键滚动页面
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(e.code)) {
      e.preventDefault()
    }
    this.down.add(action)
    this.justPressed.add(action)
  }

  handleKeyUp(e) {
    const action = this.codeToAction.get(e.code)
    if (!action) return
    this.down.delete(action)
  }

  isDown(action) {
    return this.enabled && (this.down.has(action) || this.virtualDown.has(action))
  }

  /** 本帧刚按下（读取一次后由 endFrame 清空） */
  pressed(action) {
    if (!this.enabled) return false
    return this.justPressed.has(action) || this.virtualPressed.has(action)
  }

  /** 触屏按钮：按下 / 松开 */
  setVirtual(action, downState) {
    if (downState) {
      if (!this.virtualDown.has(action)) this.virtualPressed.add(action)
      this.virtualDown.add(action)
    } else {
      this.virtualDown.delete(action)
    }
  }

  endFrame() {
    this.justPressed.clear()
    this.virtualPressed.clear()
  }

  /** 给外部 UI 查询当前生效的键位文案 */
  keysOf(action) {
    return this.bindings?.[action] || []
  }
}