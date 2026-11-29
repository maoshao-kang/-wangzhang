<script setup>
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const offline = __OFFLINE__
// 跑酷是独立页面；生产环境由 Express 挂在 /runner/，开发时用 5174 端口
const runnerHref = import.meta.env.DEV ? 'http://localhost:5174/' : new URL('runner/', document.baseURI).href

onMounted(() => {
  if (!offline) window.location.replace(runnerHref)
})
</script>

<template>
  <div class="placeholder deep-space">
    <button class="btn btn-ghost btn-sm" type="button" @click="router.push('/')">← 返回首页</button>
    <h1>C · 重力跑酷</h1>
    <template v-if="offline">
      <p>离线单文件不含联机跑酷。双击「启动游戏.bat」或运行 npm start，访问 /runner/ 即可建房开跑。</p>
      <button class="btn btn-ghost btn-sm" type="button" @click="router.push('/')">返回单机内容</button>
    </template>
    <template v-else>
      <p>正在进入联机跑酷…</p>
      <a class="btn btn-ghost btn-sm" :href="runnerHref">没有自动跳转？点这里进入</a>
    </template>
  </div>
</template>

<style scoped>
.placeholder { min-height: 100vh; padding: 40px; display: flex; flex-direction: column; gap: 16px; align-items: flex-start; }
.placeholder p { max-width: 560px; line-height: 1.9; color: #9fb4c7; }
</style>