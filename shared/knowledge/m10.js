// 模块 10：Vue 3 概述与工程化基础（3 个知识点）
export default {
  moduleId: '10',
  moduleName: 'Vue 3 概述与工程化基础',
  order: 10,
  builtin: true,
  summary: 'Vue 3 用数据驱动视图，组件由 template / script / style 三块组成，模板指令负责把状态映射到界面。',
  points: [
    {
      id: '10.1',
      name: 'Vue 3 的核心思想与 MVVM',
      summary: '只维护状态，框架负责同步视图；MVVM 中 Model 是响应式数据，View 是模板，ViewModel 是组件实例与响应式系统。',
      bullets: [
        '数据驱动视图：修改状态，依赖它的渲染副作用自动重新执行。',
        'Vue 3 用 Proxy 实现响应式，能拦截新增与删除属性。',
        '支持组合式 API 与 script setup，组件可以有多个根节点。',
        '编译器加入静态提升与 Patch Flag，更新性能更好。'
      ],
      pitfalls: [
        '直接操作 DOM 改界面，绕开状态，数据和视图不一致。',
        '以为 Vue 3 的响应式与 Vue 2 一样只监听已有属性。',
        '把非响应式的普通变量用在模板里，改了页面不更新。'
      ],
      snippet: `<script setup>
import { ref } from 'vue';

const msg = ref('Hello Vue3');
const change = () => (msg.value = '数据变了，视图自动更新');
</script>

<template>
  <p class="tip" @click="change">{{ msg }}</p>
</template>

<style>
.tip {
  cursor: pointer;
  color: #57f2ff;
  padding: 16px;
  border: 1px solid rgba(87, 242, 255, 0.4);
  border-radius: 10px;
  background: rgba(87, 242, 255, 0.06);
}
</style>`,
      lang: 'vue',
      examples: ['q-10-1']
    },
    {
      id: '10.2',
      name: 'Vite 创建项目与单文件组件结构',
      summary: 'Vite 开发时基于浏览器原生 ESM，启动与热更新快；.vue 文件由 @vitejs/plugin-vue 编译成渲染函数。',
      bullets: [
        'npm create vite@latest 选择 Vue 模板即可创建项目。',
        '单文件组件由 template、script、style 三块组成。',
        'script setup 顶层变量、函数和导入的组件自动暴露给模板。',
        'main.js 创建应用并挂载根组件，index.html 只保留挂载点。'
      ],
      pitfalls: [
        '在浏览器里直接打开 .vue 文件，没有编译插件无法运行。',
        '忘记 app.mount(#app) 或挂载点 id 写错，页面空白。',
        '把业务代码塞进 index.html，失去模块化与热更新。'
      ],
      snippet: `// 沙箱无法访问真实文件系统，这里用对象模拟三个文件的内容与挂载链路
const files = {
  'src/main.js': "import { createApp } from 'vue'; import App from './App.vue'; createApp(App).mount('#app');",
  'src/App.vue': '<script setup>import Hello from "./components/Hello.vue"</script><template><Hello msg="欢迎学习 Vue 3" /></template>',
  'src/components/Hello.vue': '<script setup>defineProps({ msg: String })</script><template><h2>{{ msg }}</h2></template>',
  'index.html': '<div id="app"></div><script type="module" src="/src/main.js"></script>'
};

for (const [name, content] of Object.entries(files)) {
  console.log(name, '→', content.length, '字符');
}
console.log('编译链路：.vue → @vitejs/plugin-vue → 渲染函数 → 真实 DOM');`,
      lang: 'js',
      examples: ['q-10-2']
    },
    {
      id: '10.3',
      name: '模板语法与常用指令',
      summary: '插值写表达式不写语句；v-if 真正销毁元素，v-show 只切 display；v-for 必须用稳定唯一的 key。',
      bullets: [
        'v-bind 简写为冒号，v-on 简写为 @，事件修饰符 prevent / stop / once。',
        'v-if 与 v-else-if / v-else 真正创建或销毁元素，频繁切换用 v-show。',
        'v-for 的 key 要唯一且稳定，不要用数组下标。',
        '同一元素不要同时使用 v-if 和 v-for，v-if 优先级更高会拿不到循环变量。'
      ],
      pitfalls: [
        '用下标作 key，删除中间项后输入框内容串行。',
        'v-if 和 v-for 写在同一元素上，访问 item 报未定义。',
        '在插值里写 if 语句，模板只支持表达式。'
      ],
      snippet: `<script setup>
import { ref } from 'vue';

const todos = ref([
  { id: 1, text: '背单词', done: false },
  { id: 2, text: '写代码', done: true }
]);
const showDone = ref(true);
</script>

<template>
  <div style="padding: 12px">
    <label><input type="checkbox" v-model="showDone" /> 显示已完成</label>
    <ul>
      <li
        v-for="t in todos"
        :key="t.id"
        v-show="showDone || !t.done"
        :class="{ done: t.done }"
      >
        {{ t.text }}
      </li>
    </ul>
  </div>
</template>

<style>
.done { text-decoration: line-through; color: #7d95a9; }
</style>`,
      lang: 'vue',
      examples: ['q-10-3']
    }
  ]
}