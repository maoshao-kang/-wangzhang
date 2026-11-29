// 学习点：隔空手势是可选叠加层。手部识别交给本地 MediaPipe Hands：
// public/mediapipe/ 随项目分发 hands.js、wasm 与 tflite 模型，运行时只读本地文件，
// 从摄像头画面提取 21 个手部关键点；全部推理都在浏览器本机完成，
// 不上传画面，也不访问任何 CDN。本文件只负责「手势语义」：
// 食指伸出 = 移动准星，张开手掌 = 旋转知识球，捏合 / 握拳 = 选中，
// 双手掌距 = 缩放；粒子聚焦由 ParticleField 绘制。
import { HAND_BONES } from './handPose.js'

const VW = 160
const VH = 120
const HAND_SEND_MS = 66
const LOST_MS = 520
const RECENT_MS = 170
const CURSOR_LOST_MS = 340
const FIST_MS = 520
const FIST_RELEASE_MS = 320
const FIST_GRACE_MS = 180
const ROTATE_ARM_MS = 220
const TWO_HAND_HOLD_MS = 110
const TWO_HAND_RELEASE_MS = 240
const SKELETON_POINTS = 21
const TAU = Math.PI * 2

// MediaPipe Hands 的 21 个关键点：0 手腕，4 拇指尖，8 / 12 / 16 / 20 为四指指尖。
const FINGERS = [
  [5, 6, 8],
  [9, 10, 12],
  [13, 14, 16],
  [17, 18, 20]
]

function clamp(n, a, b) {
  return Math.min(b, Math.max(a, n))
}

function lerp(a, b, t) {
  return a + (b - a) * t
}

export default class GestureController {
  constructor(options = {}) {
    this.video = options.video || null
    this.overlay = options.overlay || null
    this.preview = options.preview || null
    this.onCursor = options.onCursor || (() => {})
    this.onFistProgress = options.onFistProgress || (() => {})
    this.onConfirm = options.onConfirm || (() => null)
    this.onStatus = options.onStatus || (() => {})
    this.onTwoHand = options.onTwoHand || (() => {})
    this.onHands = options.onHands || (() => {})
    this.onRotate = options.onRotate || (() => {})

    this.stream = null
    this.running = false
    this.ready = false
    this.mpHands = null
    this.scriptPromise = null
    this.sending = false
    this.lastSend = 0
    this.lastResultsAt = 0
    this.tracks = []
    this.nextTrackId = 1
    this.smooth = { x: 0.5, y: 0.5, ready: false }
    this.cursorVisible = false
    this.visible = false
    this.lastSeen = 0
    this.statusText = ''
    this.activeId = 0
    this.fistProgress = 0
    this.snapTarget = null
    this.twoHand = null
    this.twoHandSince = 0
    this.lastTwoSeen = 0
    this.rotateActive = false
    this.lastRotatePalm = null
    this.overlaySize = { w: 0, h: 0, dpr: 1 }
    this.previewSize = { w: 0, h: 0, dpr: 1 }
  }

  async start() {
    if (this.running) return true
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('当前浏览器不支持摄像头')
    if (!this.video) throw new Error('缺少视频容器')
    if (window.isSecureContext === false) {
      throw new Error('浏览器只允许 localhost 或 HTTPS 页面使用摄像头；局域网 IP 请改用 https 或在老师电脑本机打开')
    }

    this.running = true
    try {
      this.onStatus({ state: 'loading', text: '正在加载本地手势模型（首次约 1–3 秒）…' })
      await this.loadModel()
      if (!this.running) {
        this.closeModel()
        return false
      }

      this.onStatus({ state: 'loading', text: '正在申请摄像头…' })
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }
        })
      } catch (e) {
        const map = {
          NotAllowedError: '摄像头权限被拒绝，请在地址栏重新允许',
          NotFoundError: '没有找到可用的摄像头',
          NotReadableError: '摄像头被其它程序占用，请先关闭会议 / 相机软件',
          OverconstrainedError: '摄像头分辨率不支持，请换一个摄像头'
        }
        throw new Error(map[e?.name] || e?.message || '摄像头启动失败')
      }
      if (!this.running) {
        this.releaseStream()
        this.closeModel()
        return false
      }

      const video = this.video
      video.srcObject = this.stream
      video.muted = true
      video.playsInline = true
      try {
        await video.play()
      } catch { /* 部分浏览器需要用户手势，后续帧仍可分析 */ }
      await new Promise((resolve) => {
        if (video.readyState >= 2 && video.videoWidth) return resolve()
        const done = () => {
          video.removeEventListener('loadeddata', done)
          clearTimeout(timer)
          resolve()
        }
        const timer = setTimeout(done, 2500)
        video.addEventListener('loadeddata', done, { once: true })
      })
      if (!this.running) return false

      this.resetState()
      this.lastSend = 0
      this.loop = this.loop.bind(this)
      this.raf = requestAnimationFrame(this.loop)
      this.emitStatus('伸出食指移动准星 · 张开手掌旋转 · 捏合或握拳选中')
      return true
    } catch (e) {
      this.running = false
      this.releaseStream()
      if (this.video) this.video.srcObject = null
      throw e
    }
  }

  releaseStream() {
    try {
      this.stream?.getTracks().forEach((t) => t.stop())
    } catch { /* ignore */ }
    this.stream = null
  }

  /* ---------- 本地模型加载 ---------- */

  async loadModel() {
    if (this.mpHands) return
    if (!window.Hands) await this.loadScript()
    if (!window.Hands) throw new Error('本地手势模型未加载：mediapipe/hands.js')
    const base = new URL('mediapipe/', document.baseURI).href
    const hands = new window.Hands({ locateFile: (file) => base + file })
    hands.setOptions({
      maxNumHands: 2,
      modelComplexity: 1,
      minDetectionConfidence: 0.6,
      minTrackingConfidence: 0.55
    })
    hands.onResults((results) => this.handleResults(results))
    try {
      await hands.initialize()
    } catch (e) {
      try {
        const closing = hands.close()
        if (closing?.catch) closing.catch(() => {})
      } catch { /* ignore */ }
      throw new Error('本地手势模型初始化失败：' + (e?.message || 'wasm 或 tflite 加载出错'))
    }
    this.mpHands = hands
  }

  loadScript() {
    if (window.Hands) return Promise.resolve()
    if (this.scriptPromise) return this.scriptPromise
    const src = new URL('mediapipe/hands.js', document.baseURI).href
    this.scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = src
      script.async = true
      script.dataset.gestureHands = '1'
      script.addEventListener('load', () => resolve(), { once: true })
      script.addEventListener('error', () => {
        script.remove()
        this.scriptPromise = null
        reject(new Error('找不到本地手势模型文件：' + src))
      }, { once: true })
      document.head.appendChild(script)
    })
    return this.scriptPromise
  }

  /* ---------- 每帧循环：送帧给 MediaPipe + 光标计时 ---------- */

  loop(now) {
    if (!this.running) return
    this.pump(now)
    this.updateMode(now)
    this.drawSkeletons(now)
    this.raf = requestAnimationFrame(this.loop)
  }

  pump(now) {
    if (document.hidden || this.sending || !this.mpHands) return
    if (now - this.lastSend < HAND_SEND_MS) return
    const video = this.video
    if (!video || video.readyState < 2 || !video.videoWidth) return
    this.lastSend = now
    this.sending = true
    this.mpHands.send({ image: video })
      .catch(() => {})
      .finally(() => { this.sending = false })
  }

  /* ---------- 关键点 → 手势指标 ---------- */

  handleResults(results) {
    if (!this.running) return
    const now = performance.now()
    const sets = results?.multiHandLandmarks || []
    const detections = []
    for (let i = 0; i < sets.length && detections.length < 2; i++) {
      const det = this.describeHand(sets[i])
      if (det) detections.push(det)
    }
    this.matchTracks(detections, now)
    this.lastResultsAt = now
    if (!this.ready) {
      this.ready = true
      this.emitStatus('手势模型已就绪 · 伸出食指移动准星')
    }
  }

  // 关键点换算到 160×120 网格（与光标映射同一坐标系），并算出伸展 / 捏合 / 握拳 / 张掌。
  describeHand(lm) {
    if (!lm || lm.length < 21) return null
    const pts = new Array(21)
    for (let i = 0; i < 21; i++) {
      const p = lm[i]
      if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) return null
      pts[i] = [clamp(p.x, 0, 1) * VW, clamp(p.y, 0, 1) * VH]
    }
    let sx = 0
    let sy = 0
    for (const i of [0, 5, 9, 13, 17]) {
      sx += pts[i][0]
      sy += pts[i][1]
    }
    const palm = [sx / 5, sy / 5]
    const scale = Math.hypot(pts[0][0] - pts[9][0], pts[0][1] - pts[9][1])
    if (scale < 7) return null
    const d = (a, b) => Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1])
    const extended = FINGERS.map(([, pip, tip]) => d(tip, 0) > d(pip, 0) * 1.18 + scale * 0.05)
    const extendedCount = extended.filter(Boolean).length
    const pinch = d(4, 8) < scale * 0.6
    const fist = extendedCount === 0
    const pointing = extended[0] && !extended[1]
    const open = extendedCount >= 4 && !pinch
    return { pts, palm, scale, extended, extendedCount, pinch, fist, pointing, open }
  }

  matchTracks(detections, now) {
    const used = new Set()
    for (const det of detections) {
      let best = null
      let bestDist = 0.35
      for (const track of this.tracks) {
        if (used.has(track.id)) continue
        const dx = (det.palm[0] - track.palm[0]) / VW
        const dy = (det.palm[1] - track.palm[1]) / VH
        const dist = Math.hypot(dx, dy)
        if (dist < bestDist) {
          best = track
          bestDist = dist
        }
      }
      if (best) {
        used.add(best.id)
        this.applyDetection(best, det, now)
      } else {
        const track = {
          id: this.nextTrackId++,
          landmarks: det.pts.map((p) => [p[0], p[1]]),
          palm: [det.palm[0], det.palm[1]],
          metrics: det,
          openedOnce: det.pointing || det.open || det.extendedCount >= 1,
          confirmed: false,
          closedSince: 0,
          openSince: 0,
          rotSince: 0,
          lastSeen: now
        }
        this.tracks.push(track)
      }
    }
    this.tracks = this.tracks.filter((t) => now - t.lastSeen <= LOST_MS)
  }

  applyDetection(track, det, now) {
    const k = 0.6
    if (!track.landmarks.length) {
      track.landmarks = det.pts.map((p) => [p[0], p[1]])
    } else {
      track.landmarks = det.pts.map((p, i) => {
        const old = track.landmarks[i] || p
        return [lerp(old[0], p[0], k), lerp(old[1], p[1], k)]
      })
    }
    track.palm = [lerp(track.palm[0], det.palm[0], 0.5), lerp(track.palm[1], det.palm[1], 0.5)]
    track.metrics = det
    track.lastSeen = now
    // 记住这只手曾经张开过：直接抬拳入镜不会误触选中，而真手掌抖一帧也不会掉线。
    if (!track.openedOnce && (det.pointing || det.open || det.extendedCount >= 1)) {
      track.openedOnce = true
    }
  }

  /* ---------- 手势模式调度 ---------- */

  updateMode(now) {
    const recent = this.tracks
      .filter((t) => now - t.lastSeen <= RECENT_MS)
      .sort((a, b) => a.id - b.id)
    if (!recent.length) {
      this.endRotate()
      this.onHands({ count: 0, twoHand: !!this.twoHand })
      if (this.twoHand && now - this.lastTwoSeen > TWO_HAND_RELEASE_MS) this.endTwoHand()
      if (this.visible && now - this.lastSeen > CURSOR_LOST_MS) this.hide()
      return
    }
    this.visible = true
    this.lastSeen = now
    this.onHands({ count: recent.length, twoHand: !!this.twoHand })

    // 双手掌距 = 缩放；双手整体移动 = 平移旋转。
    if (recent.length >= 2) {
      this.endRotate()
      this.activeId = 0
      this.lastTwoSeen = now
      const pair = recent.slice(0, 2)
      if (!this.twoHand) {
        if (!this.twoHandSince) this.twoHandSince = now
        if (now - this.twoHandSince >= TWO_HAND_HOLD_MS) this.beginTwoHand(pair)
      } else {
        this.updateTwoHand(pair)
      }
      this.resetFist(pair)
      this.emitCursor({ visible: false })
      return
    }

    this.twoHandSince = 0
    if (this.twoHand) {
      if (now - this.lastTwoSeen > TWO_HAND_RELEASE_MS) this.endTwoHand()
      else return
    }

    const track = recent[0]
    const m = track.metrics
    this.activeId = track.id

    // 张开手掌 = 旋转知识球；刚选中的手先松开，避免顺手把球带转。
    if (m.open) {
      if (!track.rotSince) track.rotSince = now
      const armed = !track.confirmed && now - track.rotSince >= ROTATE_ARM_MS
      this.emitCursor({ visible: false })
      if (armed) {
        if (!this.rotateActive) {
          track.closedSince = 0
          track.openSince = 0
          this.fistProgress = 0
          this.onFistProgress(0)
        }
        this.updateRotate(track)
        this.emitStatus('张开手掌 · 左右上下挥动旋转知识球')
        return
      }
      this.endRotate()
      if (track.confirmed && now - track.rotSince >= FIST_RELEASE_MS) {
        track.confirmed = false
        this.fistProgress = 0
        this.onFistProgress(0)
        this.emitStatus('已松开 · 张开手掌旋转，伸出食指继续选择')
      } else if (!track.confirmed) {
        this.emitStatus('张开手掌 · 稍停一下开始旋转')
      }
      return
    }
    track.rotSince = 0
    this.endRotate()

    // 食指伸出 = 移动准星；捏合 / 握拳 = 选中。
    this.trackCursor(track, m)
    this.trackFist(track, now, m)
    if (!this.fistProgress) {
      if ((m.pinch || m.fist) && !track.openedOnce) {
        this.emitStatus('先张开手掌让光标出现，再捏合或握拳选中')
      } else if (m.pointing) {
        this.emitStatus(track.confirmed ? '已选中 · 张开手掌后可继续' : '食指瞄准 · 捏合或握拳保持 0.5 秒选中')
      } else if (track.openedOnce) {
        this.emitStatus('食指伸出移动准星 · 张开手掌旋转 · 捏合或握拳选中')
      } else {
        this.emitStatus('张开手掌挥动，出现青色准星后开始操作')
      }
    }
  }

  /* ---------- 准星 ---------- */

  cursorPoint(track, m) {
    // 食指伸出时准星跟着指尖走；食指收起时退回掌心。
    const p = m.extended[0] ? track.landmarks[8] : track.palm
    return {
      x: clamp(1 - p[0] / VW, 0, 1),
      y: clamp(p[1] / VH, 0, 1)
    }
  }

  trackCursor(track, m) {
    const p = this.cursorPoint(track, m)
    const locked = m.pinch || m.fist || track.confirmed
    if (!locked) {
      if (!this.smooth.ready) {
        this.smooth = { x: p.x, y: p.y, ready: true }
      } else {
        const dead = 0.004
        if (Math.abs(p.x - this.smooth.x) > dead) this.smooth.x += (p.x - this.smooth.x) * 0.28
        if (Math.abs(p.y - this.smooth.y) > dead) this.smooth.y += (p.y - this.smooth.y) * 0.28
      }
    } else if (!this.smooth.ready) {
      this.smooth = { x: p.x, y: p.y, ready: true }
    }
    this.emitCursor({
      visible: true,
      x: clamp(this.smooth.x, 0, 1),
      y: clamp(this.smooth.y, 0, 1),
      locked
    })
  }

  trackFist(track, now, m) {
    // 没张开过的手（直接抬拳入镜）不能触发选中。
    const closed = (m.pinch || m.fist) && !!track.openedOnce
    if (closed) {
      track.openSince = 0
      if (!track.closedSince) track.closedSince = now
      const held = now - track.closedSince
      if (!track.confirmed && held >= FIST_MS) {
        track.confirmed = true
        this.fistProgress = 0
        this.onFistProgress(0)
        const hit = this.onConfirm()
        this.emitStatus(hit ? '已选中 · 张开手掌后继续' : '没有对准光点 · 用食指把粒子聚焦到光点上')
        return
      }
      const progress = track.confirmed ? 0 : clamp(held / FIST_MS, 0, 1)
      this.fistProgress = progress
      this.onFistProgress(progress)
      if (progress > 0) {
        this.emitStatus(track.confirmed ? '已选中 · 张开手掌后继续' : '保持捏合 · 正在聚焦粒子')
      }
      return
    }

    if (!track.confirmed) {
      // 手指抖一下不算松开：张开超过 180ms 才清零进度。
      if (!track.openSince) track.openSince = now
      if (track.closedSince && now - track.openSince < FIST_GRACE_MS) {
        const held = now - track.closedSince
        const progress = clamp(held / FIST_MS, 0, 1)
        this.fistProgress = progress
        this.onFistProgress(progress)
        return
      }
      track.closedSince = 0
      track.openSince = 0
      if (this.fistProgress) {
        this.fistProgress = 0
        this.onFistProgress(0)
      }
      return
    }

    if (!track.openSince) track.openSince = now
    if (now - track.openSince < FIST_RELEASE_MS) return
    track.confirmed = false
    track.openSince = 0
    this.fistProgress = 0
    this.onFistProgress(0)
    this.emitStatus('食指瞄准 · 捏合或握拳保持 0.5 秒选中')
  }

  /* ---------- 单手旋转 ---------- */

  updateRotate(track) {
    const p = this.palmNorm(track)
    if (!this.rotateActive || !this.lastRotatePalm) {
      this.rotateActive = true
      this.lastRotatePalm = { x: p.x, y: p.y }
      this.onRotate({ active: true, begin: true, dx: 0, dy: 0 })
      return
    }
    const dx = clamp(p.x - this.lastRotatePalm.x, -0.12, 0.12)
    const dy = clamp(p.y - this.lastRotatePalm.y, -0.12, 0.12)
    this.lastRotatePalm = { x: p.x, y: p.y }
    if (Math.abs(dx) > 0.0008 || Math.abs(dy) > 0.0008) {
      this.onRotate({ active: true, begin: false, dx, dy })
    }
  }

  endRotate() {
    if (!this.rotateActive) return
    this.rotateActive = false
    this.lastRotatePalm = null
    this.onRotate({ active: false })
  }

  /* ---------- 双手缩放 / 平移 ---------- */

  beginTwoHand(tracks, now) {
    const pa = this.palmNorm(tracks[0])
    const pb = this.palmNorm(tracks[1])
    const span = Math.max(0.06, Math.hypot(pa.x - pb.x, pa.y - pb.y))
    const center = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 }
    this.twoHand = { baseSpan: span, baseCenter: center, ratio: 1 }
    this.activeId = 0
    this.snapTarget = null
    this.emitCursor({ visible: false })
    this.onFistProgress(0)
    this.emitStatus('双手模式 · 分开 / 合拢缩放，左右上下平移旋转')
    this.onTwoHand({ active: true, begin: true, ratio: 1, dx: 0, dy: 0, centerX: center.x, centerY: center.y, hands: [pa, pb] })
  }

  updateTwoHand(tracks) {
    if (!this.twoHand) return
    const a = this.palmNorm(tracks[0])
    const b = this.palmNorm(tracks[1])
    const span = Math.max(0.04, Math.hypot(a.x - b.x, a.y - b.y))
    const ratio = clamp(span / this.twoHand.baseSpan, 0.42, 2.4)
    const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    this.twoHand.ratio = lerp(this.twoHand.ratio, ratio, 0.32)
    const dx = center.x - this.twoHand.baseCenter.x
    const dy = center.y - this.twoHand.baseCenter.y
    this.onTwoHand({
      active: true,
      begin: false,
      ratio: this.twoHand.ratio,
      dx,
      dy,
      centerX: center.x,
      centerY: center.y,
      hands: [a, b]
    })
  }

  endTwoHand() {
    if (!this.twoHand) return
    this.twoHand = null
    this.twoHandSince = 0
    this.onTwoHand({ active: false })
    this.emitStatus('双手模式结束 · 单手继续选择知识点')
  }

  palmNorm(track) {
    const p = track.palm
    return { x: clamp(1 - p[0] / VW, 0, 1), y: clamp(p[1] / VH, 0, 1) }
  }

  resetFist(tracks) {
    for (const t of tracks) {
      t.closedSince = 0
      t.openSince = 0
      t.confirmed = false
    }
    this.fistProgress = 0
    this.onFistProgress(0)
  }

  setTarget(pos) {
    this.snapTarget = pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)
      ? { x: clamp(pos.x, 0, 1), y: clamp(pos.y, 0, 1) }
      : null
  }

  hide() {
    this.visible = false
    this.cursorVisible = false
    this.smooth.ready = false
    this.activeId = 0
    this.fistProgress = 0
    this.snapTarget = null
    this.onFistProgress(0)
    this.emitCursor({ visible: false })
    this.emitStatus('等待手掌进入画面…')
  }

  emitCursor(payload) {
    this.cursorVisible = !!payload?.visible
    this.onCursor(payload)
  }

  emitStatus(text) {
    if (!text || text === this.statusText) return
    this.statusText = text
    this.onStatus({ state: 'on', text })
  }

  /* ---------- 骨架绘制 ---------- */

  syncCanvas(canvas, store) {
    if (!canvas) return null
    const w = canvas.clientWidth || canvas.width
    const h = canvas.clientHeight || canvas.height
    if (!w || !h) return null
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    if (store.w !== w || store.h !== h || store.dpr !== dpr) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      store.w = w
      store.h = h
      store.dpr = dpr
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    return { ctx, w, h }
  }

  drawSkeletons(now) {
    if (!this.running) return
    const overlay = this.syncCanvas(this.overlay, this.overlaySize)
    const preview = this.syncCanvas(this.preview, this.previewSize)
    if (!overlay && !preview) return
    if (overlay) overlay.ctx.clearRect(0, 0, overlay.w, overlay.h)
    if (preview) preview.ctx.clearRect(0, 0, preview.w, preview.h)
    const map = preview
      ? this.makeMap(preview.w, preview.h, this.video?.videoWidth || 4, this.video?.videoHeight || 3, 'cover', false)
      : null
    for (const track of this.tracks) {
      const age = now - track.lastSeen
      if (age > LOST_MS || !track.landmarks.length) continue
      const alpha = age <= 120 ? 1 : clamp(1 - (age - 120) / (LOST_MS - 120), 0, 1)
      const closed = !!track.metrics?.pinch || !!track.metrics?.fist || !!track.confirmed
      if (preview && map) this.drawHand(preview.ctx, track, map, alpha, closed)
    }
    if (overlay) this.drawPageCursor(overlay.ctx, overlay.w, overlay.h, now)
  }

  // 页面上只显示准星：骨架仅画在摄像头小窗里，避免大骨架遮挡知识球与题目。

  // 页面准星：食指处的旋转光环 + 目标括角 + 捏合蓄力弧，粒子聚焦点即点击位置。
  drawPageCursor(ctx, w, h, now) {
    if (!this.cursorVisible || !this.smooth.ready) return
    const x = this.smooth.x * w
    const y = this.smooth.y * h
    const track = this.tracks.find((t) => t.id === this.activeId)
    const gold = this.fistProgress > 0 || !!track?.confirmed || !!track?.metrics?.pinch || !!track?.metrics?.fist
    const tone = gold ? '255, 184, 77' : '87, 242, 255'
    const t = now / 1000
    ctx.save()

    if (this.snapTarget) {
      const tx = this.snapTarget.x * w
      const ty = this.snapTarget.y * h
      ctx.strokeStyle = `rgba(${tone}, 0.45)`
      ctx.lineWidth = 1
      ctx.setLineDash([3, 7])
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(tx, ty)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.strokeStyle = `rgba(${tone}, 0.95)`
      ctx.lineWidth = 1.8
      const r = 15
      const arm = 6
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        ctx.beginPath()
        ctx.moveTo(tx + sx * r, ty + sy * (r - arm))
        ctx.lineTo(tx + sx * r, ty + sy * r)
        ctx.lineTo(tx + sx * (r - arm), ty + sy * r)
        ctx.stroke()
      }
    }

    const g = ctx.createRadialGradient(x, y, 0, x, y, 44)
    g.addColorStop(0, `rgba(${tone}, 0.26)`)
    g.addColorStop(1, `rgba(${tone}, 0)`)
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, 44, 0, TAU)
    ctx.fill()

    ctx.strokeStyle = `rgba(${tone}, 0.85)`
    ctx.lineWidth = 1.6
    ctx.setLineDash([5, 9])
    const spin = t * 0.9
    ctx.beginPath()
    ctx.arc(x, y, 26, spin, spin + TAU)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.beginPath()
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.moveTo(x + dx * 6, y + dy * 6)
      ctx.lineTo(x + dx * 13, y + dy * 13)
    }
    ctx.stroke()
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)'
    ctx.beginPath()
    ctx.arc(x, y, 2.4, 0, TAU)
    ctx.fill()

    if (this.fistProgress > 0) {
      ctx.strokeStyle = 'rgba(255, 184, 77, 0.98)'
      ctx.lineWidth = 3.2
      ctx.shadowColor = 'rgba(255, 184, 77, 0.9)'
      ctx.shadowBlur = 12
      ctx.beginPath()
      ctx.arc(x, y, 33, -Math.PI / 2, -Math.PI / 2 + TAU * this.fistProgress)
      ctx.stroke()
      ctx.shadowBlur = 0
    }
    ctx.restore()
  }

  makeMap(w, h, vw, vh, mode, mirror) {
    // 关键点网格固定为 4:3；PIP 里 video 使用 object-fit: cover，因此骨架也按 cover 居中裁剪。
    let scaleX = w / VW
    let scaleY = h / VH
    let offsetX = 0
    let offsetY = 0
    if (mode === 'cover') {
      const scale = Math.max(w / VW, h / VH)
      scaleX = scale
      scaleY = scale
      offsetX = (w - VW * scale) / 2
      offsetY = (h - VH * scale) / 2
    }
    return { w, h, scaleX, scaleY, offsetX, offsetY, mirror }
  }

  drawHand(ctx, track, map, alpha, closed) {
    // PIP 的 video 与画布都做了 CSS 镜像，所以这里用原始关键点坐标即可对齐。
    const pts = track.landmarks.map((p) => {
      const nx = p[0] / VW
      const ny = p[1] / VH
      const x = (map.mirror ? 1 - nx : nx) * VW * map.scaleX + map.offsetX
      return [x, ny * VH * map.scaleY + map.offsetY]
    })
    this.drawSkeletonPts(ctx, pts, alpha, closed, closed ? 2.8 : 2.2)
  }

  drawSkeletonPts(ctx, pts, alpha, closed, lineWidth) {
    const boneColor = closed ? '255, 176, 77' : '255, 148, 66'
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.shadowColor = `rgba(${boneColor}, 0.85)`
    ctx.shadowBlur = 7
    ctx.strokeStyle = `rgba(${boneColor}, 0.95)`
    ctx.lineWidth = lineWidth
    ctx.beginPath()
    for (const [a, b] of HAND_BONES) {
      if (!pts[a] || !pts[b]) continue
      ctx.moveTo(pts[a][0], pts[a][1])
      ctx.lineTo(pts[b][0], pts[b][1])
    }
    ctx.stroke()

    // 掌心淡淡的橙色面，让骨架更像照片里的手
    ctx.shadowBlur = 0
    ctx.fillStyle = `rgba(${boneColor}, 0.08)`
    ctx.beginPath()
    const palmIdx = [0, 5, 9, 13, 17]
    palmIdx.forEach((i, k) => {
      const p = pts[i]
      if (!p) return
      if (k === 0) ctx.moveTo(p[0], p[1])
      else ctx.lineTo(p[0], p[1])
    })
    ctx.closePath()
    ctx.fill()

    ctx.shadowColor = 'rgba(87, 242, 255, 0.9)'
    ctx.shadowBlur = 9
    for (let i = 0; i < Math.min(SKELETON_POINTS, pts.length); i++) {
      const p = pts[i]
      if (!p) continue
      const tip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20
      const wrist = i === 0
      ctx.beginPath()
      ctx.fillStyle = wrist ? '#d8fbff' : 'rgba(87, 242, 255, 0.98)'
      ctx.arc(p[0], p[1], wrist ? 3.6 : tip ? 2.6 : 2.1, 0, Math.PI * 2)
      ctx.fill()
      if (tip) {
        ctx.beginPath()
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)'
        ctx.lineWidth = 0.8
        ctx.arc(p[0], p[1], 4.2, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
    ctx.restore()
  }

  clearCanvases() {
    for (const entry of [
      [this.overlay, this.overlaySize],
      [this.preview, this.previewSize]
    ]) {
      const [canvas, store] = entry
      const ctx = canvas?.getContext('2d')
      if (ctx) ctx.clearRect(0, 0, store.w || canvas.width, store.h || canvas.height)
    }
  }

  resetState() {
    this.tracks = []
    this.nextTrackId = 1
    this.smooth = { x: 0.5, y: 0.5, ready: false }
    this.cursorVisible = false
    this.visible = false
    this.lastSeen = 0
    this.activeId = 0
    this.fistProgress = 0
    this.snapTarget = null
    this.twoHand = null
    this.twoHandSince = 0
    this.lastTwoSeen = 0
    this.rotateActive = false
    this.lastRotatePalm = null
    this.onFistProgress(0)
    this.emitCursor({ visible: false })
    this.onHands({ count: 0, twoHand: false })
    this.onRotate({ active: false })
    this.clearCanvases()
  }

  closeModel() {
    const hands = this.mpHands
    this.mpHands = null
    if (!hands) return
    try {
      const closing = hands.close()
      if (closing?.catch) closing.catch(() => {})
    } catch { /* ignore */ }
  }

  stop() {
    this.running = false
    cancelAnimationFrame(this.raf)
    this.releaseStream()
    this.endTwoHand()
    this.endRotate()
    this.visible = false
    this.statusText = ''
    this.ready = false
    this.closeModel()
    this.resetState()
    this.onTwoHand({ active: false })
    if (this.video) this.video.srcObject = null
    this.clearCanvases()
  }
}
