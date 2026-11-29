// 学习点：Vue 代码在 sandbox="allow-scripts"（无 allow-same-origin）的 iframe 中运行；
// CSP 禁止一切网络请求，控制台输出通过 postMessage 回传，父页面只做展示与判定。
import { compileSFC } from './sfc.js'
import vueRuntimeRaw from 'vue/dist/vue.global.prod.js?raw'

const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "connect-src 'none'",
  "media-src 'none'",
  "frame-src 'none'"
].join('; ')

const BASE_CSS = `
html, body { margin: 0; padding: 0; background: transparent; }
body { color: #dff3ff; font-family: "Segoe UI", "Microsoft YaHei", sans-serif; font-size: 13px; padding: 8px; }
button { font: inherit; cursor: pointer; }
`

function escapeClosing(text, tag) {
  return String(text).replace(new RegExp('</' + tag, 'gi'), '<\\/' + tag)
}

function buildHtml({ code, styles, token }) {
  const runtime = escapeClosing(vueRuntimeRaw, 'script')
  const userCode = escapeClosing(code, 'script')
  const userStyle = escapeClosing(styles || '', 'style')
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<style>${BASE_CSS}\n${userStyle}</style>
</head>
<body>
<div id="app"></div>
<script>${runtime}</script>
<script>
(function () {
  var token = ${JSON.stringify(token)}
  var logs = []
  var chars = 0
  function fmt(v) {
    if (typeof v === 'string') return v
    if (v === undefined) return 'undefined'
    if (v === null) return 'null'
    if (typeof v === 'function') return '[函数 ' + (v.name || '匿名') + ']'
    if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v)
    if (v instanceof Error) return v.name + ': ' + v.message
    try {
      var seen = new WeakSet()
      return JSON.stringify(v, function (k, val) {
        if (typeof val === 'object' && val !== null) {
          if (seen.has(val)) return '[循环引用]'
          seen.add(val)
        }
        return val
      })
    } catch (e) { return String(v) }
  }
  function send(type, payload) {
    parent.postMessage(Object.assign({ channel: 'vue-sandbox', token: token, type: type }, payload || {}), '*')
  }
  function push(level, args) {
    if (logs.length >= 200 || chars > 20000) return
    var text = Array.prototype.map.call(args, fmt).join(' ')
    if (text.length > 2000) text = text.slice(0, 2000) + '…'
    var line = level === 'log' ? text : '[' + level + '] ' + text
    logs.push(line)
    chars += line.length
    send('log', { text: line, level: level })
  }
  console.log = function () { push('log', arguments) }
  console.info = function () { push('info', arguments) }
  console.warn = function () { push('warn', arguments) }
  console.error = function () { push('error', arguments) }
  console.table = function () { push('log', arguments) }
  window.addEventListener('error', function (e) {
    send('error', { message: e.message || '脚本错误' })
  })
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason
    send('error', { message: '未处理的 Promise 拒绝：' + (r && r.message ? r.message : String(r)) })
  })
  try {
${userCode}
    var app = Vue.createApp(__sfc__)
    app.config.errorHandler = function (err) {
      send('error', { message: '组件运行时错误：' + (err && err.message ? err.message : String(err)) })
      if (err && err.stack) push('error', [err.stack])
    }
    app.config.warnHandler = function (msg) { push('warn', [msg]) }
    app.mount('#app')
    var el = document.getElementById('app')
    send('done', {
      logs: logs,
      text: el ? String(el.innerText || '') : ''
    })
  } catch (err) {
    send('error', {
      message: (err && err.name ? err.name + ': ' : '') + (err && err.message ? err.message : String(err)),
      logs: logs
    })
  }
})()
</script>
</body>
</html>`
}

/**
 * 在 container 中运行一段 Vue SFC，返回日志与渲染文本。
 * iframe 会保留用于预览，下一次运行覆盖。
 */
export async function runVue(container, source, { timeout = 3000 } = {}) {
  const started = performance.now()
  const token = 'vs-' + Math.random().toString(36).slice(2, 12)
  let compiled
  try {
    compiled = await compileSFC(source)
  } catch (e) {
    return { logs: [], text: '', error: e?.message || '编译失败', duration: Math.round(performance.now() - started), compileError: true }
  }
  if (!container) return { logs: [], text: '', error: '缺少预览容器', duration: 0 }

  container.innerHTML = ''
  const iframe = document.createElement('iframe')
  iframe.className = 'sandbox-frame'
  iframe.setAttribute('sandbox', 'allow-scripts')
  iframe.setAttribute('referrerpolicy', 'no-referrer')
  iframe.setAttribute('title', 'Vue 代码沙箱')
  iframe.srcdoc = buildHtml({ ...compiled, token })

  return new Promise((resolve) => {
    const logs = []
    const errors = []
    let settled = false
    let timer = 0
    let graceTimer = 0

    const cleanup = () => {
      clearTimeout(timer)
      clearTimeout(graceTimer)
      window.removeEventListener('message', onMessage)
    }
    const finish = (extra) => {
      if (settled) return
      settled = true
      cleanup()
      resolve({
        logs: [...logs],
        text: '',
        error: '',
        duration: Math.round(performance.now() - started),
        stylesNote: compiled.scoped ? 'scoped 样式在沙箱中等同全局样式' : '',
        ...extra
      })
    }
    const onMessage = (event) => {
      if (event.source !== iframe.contentWindow) return
      const data = event.data || {}
      if (data.channel !== 'vue-sandbox' || data.token !== token) return
      if (data.type === 'log') {
        if (logs.length < 200) logs.push(String(data.text ?? ''))
        return
      }
      if (data.type === 'error') {
        if (errors.length < 5) errors.push(String(data.message || '运行出错'))
        clearTimeout(graceTimer)
        graceTimer = setTimeout(() => {
          if (!settled) finish({ error: errors.join('；'), text: '' })
        }, 400)
        return
      }
      if (data.type === 'done') {
        if (Array.isArray(data.logs) && data.logs.length > logs.length) {
          logs.length = 0
          logs.push(...data.logs.map(String))
        }
        finish({
          text: String(data.text || ''),
          error: errors.join('；')
        })
      }
    }

    window.addEventListener('message', onMessage)
    container.appendChild(iframe)
    timer = setTimeout(() => {
      try {
        iframe.srcdoc = '<!doctype html><title>已终止</title>'
        iframe.remove()
      } catch { /* ignore */ }
      finish({ error: `运行超过 ${timeout} 秒，已终止（检查死循环或未结束的动画）`, timeout: true })
    }, Math.max(1000, timeout * 1000))
  })
}