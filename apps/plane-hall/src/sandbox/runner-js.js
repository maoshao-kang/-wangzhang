// 学习点：JS 沙箱运行在 Worker 中，主动禁用网络与存储，
// 超时直接 terminate，不阻塞主线程，也不污染页面全局。
const WORKER_SOURCE = `
self.fetch = function () { throw new Error('沙箱内禁止访问网络') }
self.XMLHttpRequest = undefined
self.WebSocket = undefined
self.EventSource = undefined
self.importScripts = function () { throw new Error('沙箱内禁止加载外部脚本') }
self.indexedDB = undefined
self.caches = undefined

function fmt(v) {
  if (typeof v === 'string') return v
  if (v === undefined) return 'undefined'
  if (v === null) return 'null'
  if (typeof v === 'function') return '[函数 ' + (v.name || '匿名') + ']'
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v)
  if (v instanceof Error) return v.name + ': ' + v.message
  try {
    const seen = new WeakSet()
    return JSON.stringify(v, (k, val) => {
      if (typeof val === 'object' && val !== null) {
        if (seen.has(val)) return '[循环引用]'
        seen.add(val)
      }
      return val
    })
  } catch {
    return String(v)
  }
}

self.onmessage = function (e) {
  const data = e.data || {}
  if (data.type !== 'run') return
  const runId = data.runId
  const logs = []
  let chars = 0
  function send(type, payload) {
    self.postMessage(Object.assign({ runId: runId, type: type }, payload || {}))
  }
  function push(level, args) {
    if (logs.length >= 200 || chars > 20000) return
    let text = Array.prototype.map.call(args, fmt).join(' ')
    if (text.length > 2000) text = text.slice(0, 2000) + '…'
    const line = level === 'log' ? text : '[' + level + '] ' + text
    logs.push(line)
    chars += line.length
    send('log', { text: line, level: level })
  }
  const fakeConsole = {
    log: function () { push('log', arguments) },
    info: function () { push('info', arguments) },
    warn: function () { push('warn', arguments) },
    error: function () { push('error', arguments) },
    table: function () { push('log', arguments) },
    debug: function () { push('log', arguments) }
  }
  const banned = function () { throw new Error('沙箱内禁止访问网络') }
  try {
    const fn = new Function('console', 'fetch', 'XMLHttpRequest', 'WebSocket', '"use strict";' + data.code)
    fn(fakeConsole, banned, banned, banned)
    send('done', { logs: logs })
  } catch (err) {
    const message = (err && err.name ? err.name + ': ' : '') + (err && err.message ? err.message : String(err))
    send('error', { message: message, logs: logs })
  }
}
`

export function runJs(code, { timeout = 2000 } = {}) {
  return new Promise((resolve) => {
    let worker = null
    let blobUrl = ''
    let timer = 0
    let settled = false
    const logs = []
    const started = performance.now()

    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        worker?.terminate()
      } catch { /* ignore */ }
      if (blobUrl) URL.revokeObjectURL(blobUrl)
      resolve({ logs: [...logs], duration: Math.round(performance.now() - started), text: logs.join('\n'), ...result })
    }

    try {
      const blob = new Blob([WORKER_SOURCE], { type: 'text/javascript' })
      blobUrl = URL.createObjectURL(blob)
      worker = new Worker(blobUrl)
    } catch (e) {
      finish({ error: '浏览器不支持 Worker 沙箱：' + (e?.message || '') })
      return
    }

    const runId = 'jr-' + Math.random().toString(36).slice(2, 10)
    worker.onmessage = (event) => {
      const data = event.data || {}
      if (data.runId !== runId) return
      if (data.type === 'log') {
        if (logs.length < 200) logs.push(String(data.text ?? ''))
        return
      }
      if (data.type === 'done') {
        if (Array.isArray(data.logs) && data.logs.length > logs.length) {
          logs.length = 0
          logs.push(...data.logs.map(String))
        }
        finish({ text: logs.join('\n'), ok: true })
        return
      }
      if (data.type === 'error') {
        if (Array.isArray(data.logs) && data.logs.length > logs.length) {
          logs.length = 0
          logs.push(...data.logs.map(String))
        }
        finish({ error: String(data.message || '运行出错'), text: logs.join('\n'), ok: false })
      }
    }
    worker.onerror = (event) => {
      finish({ error: '沙箱异常：' + (event?.message || '未知错误') })
    }
    timer = setTimeout(() => {
      finish({ error: `运行超过 ${timeout} 秒，已终止（检查死循环）`, timeout: true })
    }, Math.max(800, timeout * 1000))
    worker.postMessage({ type: 'run', runId, code: String(code ?? '') })
  })
}