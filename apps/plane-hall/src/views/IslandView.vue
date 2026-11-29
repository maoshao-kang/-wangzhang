<script setup>
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const offline = __OFFLINE__
// 超级AI 是独立构建；生产环境由 Express 挂在 /island/，开发时用 5175 端口
const islandHref = import.meta.env.DEV ? 'http://localhost:5175/' : new URL('island/', document.baseURI).href

onMounted(() => {
  if (!offline) window.location.replace(islandHref)
})
</script>

<template>
  <div class="placeholder deep-space">
    <button class="btn btn-ghost btn-sm" type="button" @click="router.push('/')">← 返回首页</button>
    <h1>E · 超级AI</h1>
    <template v-if="offline">
      <p>离线单文件不含超级AI横版闯关。运行 npm run build:island 后再执行 npm start，或双击「启动游戏.bat」，访问 /island/ 即可进入知识冒险岛。</p>
      <button class="btn btn-ghost btn-sm" type="button" @click="router.push('/')">返回单机内容</button>
    </template>
    <template v-else>
      <p>正在进入知识冒险岛…</p>
      <a class="btn btn-ghost btn-sm" :href="islandHref">没有自动跳转？点这里进入</a>
    </template>
  </div>
</template>

<style scoped>
.placeholder { min-height: 100vh; padding: 40px; display: flex; flex-direction: column; gap: 16px; align-items: flex-start; }
.placeholder p { max-width: 560px; line-height: 1.9; color: #9fb4c7; }
</style>
