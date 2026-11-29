// 学习点：浏览器端用 @vue/compiler-sfc 编译 <script setup>，
// 编译后把 vue 的导入改写为从 window.Vue 解构，避免沙箱内发起模块请求。
let compilerPromise = null

function getCompiler() {
  if (!compilerPromise) compilerPromise = import('@vue/compiler-sfc')
  return compilerPromise
}

function transformVueImports(code) {
  let out = code.replace(/import\s*\{([\s\S]*?)\}\s*from\s*['"]vue['"];?/g, (_, names) => {
    const list = names
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const m = s.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/)
        return m ? `${m[1]}: ${m[2]}` : s
      })
    return `const { ${list.join(', ')} } = window.Vue;`
  })
  out = out.replace(/import\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s+from\s*['"]vue['"];?/g, 'const $1 = window.Vue;')
  out = out.replace(/import\s+([A-Za-z_$][\w$]*)\s+from\s*['"]vue['"];?/g, 'const $1 = window.Vue;')
  return out
}

export async function compileSFC(source) {
  const raw = String(source || '')
  const { parse, compileScript } = await getCompiler()
  let src = raw
  let parsed = parse(src, { filename: 'App.vue' })

  if (parsed.errors?.length) {
    throw new Error('解析失败：' + parsed.errors.map((e) => e.message || String(e)).join('；'))
  }
  let { descriptor } = parsed
  if (/<script[^>]*\blang=["']ts["']/.test(src)) {
    throw new Error('沙箱只支持 JavaScript，请去掉 <script lang="ts">')
  }
  if (!descriptor.script && !descriptor.scriptSetup) {
    if (!descriptor.template) throw new Error('至少需要 <template> 或 <script setup>')
    src = '<script setup></script>\n' + src
    parsed = parse(src, { filename: 'App.vue' })
    descriptor = parsed.descriptor
  }
  if (!descriptor.scriptSetup) {
    throw new Error('沙箱只支持 <script setup> 写法，请把逻辑移入 <script setup>')
  }

  let compiled
  try {
    compiled = compileScript(descriptor, {
      id: 'sfc-' + Math.random().toString(36).slice(2, 8),
      inlineTemplate: true,
      genDefaultAs: '__sfc__'
    })
  } catch (e) {
    throw new Error('编译失败：' + (e?.message || e))
  }

  let code = transformVueImports(compiled.content)
  if (/^\s*import\s/m.test(code)) {
    throw new Error('沙箱不支持导入其他模块，请把依赖写在同一个文件里')
  }
  if (!code.includes('__sfc__')) throw new Error('没有生成组件实例，请检查代码')

  const styles = descriptor.styles.map((s) => s.content).join('\n')
  const scoped = descriptor.styles.some((s) => s.scoped)
  return { code, styles, scoped }
}