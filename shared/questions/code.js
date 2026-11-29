// 内置题库 · 代码题（在沙箱里运行后按控制台输出判定；不联网、不能操作页面）
const code = (id, module, point, difficulty, stem, language, starter, expected, explain) => ({
  id, schemaVersion: 1, source: 'builtin', module, points: [point], type: 'code', difficulty,
  stem, codeBlock: '', language, starter, expected, tests: [], explain, tags: []
})

export default [
  code('q-13-3', '13', '13.3', 3,
    '补全 addLine：数据变化后等待 DOM 更新，并把列表滚动到底部。页面加载会自动调用两次，控制台输出「已滚动到底部」即为通过。',
    'vue',
    `<script setup>
import { ref, nextTick, onMounted } from 'vue'

const list = ref(['第一行', '第二行', '第三行'])
const boxRef = ref(null)

async function addLine() {
  list.value.push('新的一行 ' + list.value.length)
  // TODO：等待 DOM 更新后，把 boxRef.value.scrollTop 设为 scrollHeight
  // 然后打印正确的结果
}

onMounted(async () => {
  await addLine()
  await addLine()
  const el = boxRef.value
  if (el && el.scrollTop > 0) console.log('已滚动到底部')
  else console.log('未滚动')
})
</script>

<template>
  <div class="demo">
    <div ref="boxRef" class="list">
      <p v-for="line in list" :key="line">{{ line }}</p>
    </div>
  </div>
</template>

<style>
.demo { font-family: sans-serif; color: #0b1a2a; }
.list { height: 44px; overflow: auto; border: 1px solid #57f2ff; padding: 4px; }
</style>`,
    '已滚动到底部',
    '修改响应式数据后 DOM 不会同步更新，需要 await nextTick() 再读取元素尺寸并设置 scrollTop。直接改数据后立刻读取 scrollHeight 会拿到旧布局。'),

  code('q-16-1', '16', '16.1', 2,
    '实现 buildAuth(config, token)：返回一个新的 config，headers 中注入 Authorization 为 Bearer 加 token，不能修改原对象。运行后输出应为预期 JSON。',
    'js',
    `const config = { url: '/api/profile', headers: { 'X-Demo': '1' } }

function buildAuth(config, token) {
  // TODO：返回新对象，保留原有 headers，并注入 Authorization
  return config
}

console.log(JSON.stringify(buildAuth(config, 'demo-token').headers))`,
    '{"X-Demo":"1","Authorization":"Bearer demo-token"}',
    '请求拦截器的本质就是合并配置：展开原对象与 headers 得到新对象，避免污染调用方传入的配置；再把 token 拼成 Bearer 格式写入 Authorization 头。')
]