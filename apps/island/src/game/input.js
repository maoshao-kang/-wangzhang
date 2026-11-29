// 学习点：游戏内只认 action，不硬编码 KeyA / Space；键位来自平台统一设置面板。

export class InputManager {
  constructor(bindings) {
    this.bindings = bindings || {}
    this.down = new Set()
    this.presses = new Set()
    this.enabled = true
    this.touch = {}
    this.onKeyDown = this.onKeyDown.bind(this)
    this.onKeyUp = this.onKeyUp.bind(this)
    this.onBlur = this.onBlur.bind(this)
    window.addEventListener('keydown', this.onKeyDown, { capture: true })
    window.addEventListener('keyup', this.onKeyUp, { capture: true })
    window.addEventListener('blur', this.onBlur)
  }

  setBindings(bindings) {
    this.bindings = bindings || {}
  }

  setEnabled(v) {
    this.enabled = !!v
    if (!v) {
      this.down.clear()
      this.presses.clear()
    }
  }

  actionOf(code) {
    for (const [action, codes] of Object.entries(this.bindings)) {
      if (Array.isArray(codes) && codes.includes(code)) return action
    }
    return null
  }

  isTyping(e) {
    const el = e.target
    if (!el || !(el instanceof HTMLElement)) return false
    return el.matches('input, textarea, select, [contenteditable="true"]')
  }

  onKeyDown(e) {
    if (!this.enabled || this.isTyping(e)) return
    const action = this.actionOf(e.code)
    if (!action) return
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault()
    if (!e.repeat) this.presses.add(action)
    this.down.add(action)
  }

  onKeyUp(e) {
    const action = this.actionOf(e.code)
    if (!action) return
    this.down.delete(action)
  }

  onBlur() {
    this.down.clear()
    this.presses.clear()
  }

  isDown(action) {
    return this.enabled && (this.down.has(action) || !!this.touch[action])
  }

  pressed(action) {
    if (!this.enabled) return false
    if (this.presses.has(action)) {
      this.presses.delete(action)
      return true
    }
    return false
  }

  setTouch(action, value) {
    if (value) this.touch[action] = true
    else delete this.touch[action]
    if (value) this.presses.add(action)
  }

  clearPressed() {
    this.presses.clear()
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown, { capture: true })
    window.removeEventListener('keyup', this.onKeyUp, { capture: true })
    window.removeEventListener('blur', this.onBlur)
  }
}
