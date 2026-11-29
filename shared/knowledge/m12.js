// 模块 12：组件化开发（5 个知识点）
export default {
  moduleId: '12',
  moduleName: '组件化开发',
  order: 12,
  builtin: true,
  summary: 'props 单向传值、事件回传、插槽扩展、生命周期管理副作用、provide/inject 跨层共享。',
  points: [
    {
      id: '12.1',
      name: 'props 传递与校验',
      summary: 'props 是父向子的唯一入口，遵循单向数据流；对象与数组的默认值必须用工厂函数。',
      bullets: [
        'defineProps 声明类型、默认值、必填与自定义校验。',
        '对象 / 数组默认值用工厂函数，保证每个实例独立。',
        '未声明为 props 的属性进入 attrs，可用 useAttrs 获取。',
        '需要基于 props 派生状态时用 computed 或复制到本地 ref。'
      ],
      pitfalls: [
        '子组件直接修改 props，破坏单向数据流并触发警告。',
        '对象默认值写成 default: []，多个实例共享同一个数组。',
        '数字用 price="199" 传成字符串，触发类型警告。'
      ],
      snippet: `<script setup>
import { ref } from 'vue';

const ChildCard = {
  props: {
    title: { type: String, required: true },
    price: { type: Number, default: 0 },
    tags: { type: Array, default: () => [] }
  },
  template: \`<div class="card">
    <h3>{{ title }}</h3>
    <p>￥{{ price.toFixed(2) }}</p>
    <span v-for="t in tags" :key="t" class="tagx">{{ t }}</span>
  </div>\`
};
</script>

<template>
  <ChildCard title="机械键盘" :price="199" :tags="['热插拔', '无线']" />
</template>

<style>
.card { padding: 14px; border: 1px solid #57f2ff55; border-radius: 10px; }
.tagx { margin-right: 8px; color: #ffb84d; }
</style>`,
      lang: 'vue',
      examples: ['q-12-1']
    },
    {
      id: '12.2',
      name: '自定义事件与组件 v-model',
      summary: '子组件用 defineEmits 声明事件再 emit，父组件用 @ 监听；组件 v-model 等价于 modelValue + update:modelValue。',
      bullets: [
        '事件名模板中用 kebab-case，声明时可用 camelCase，Vue 自动匹配。',
        '组件 v-model 编译为 :model-value 与 @update:model-value。',
        '多个 v-model 用 v-model:title 形式。',
        '子组件不能改 props，必须先算出新值再 emit。'
      ],
      pitfalls: [
        '子组件直接给 props 赋值而不是 emit。',
        'emit 的事件名与父组件监听名大小写不一致导致不触发。',
        'v-model 绑定的值不是 ref 或不可写，更新被吞掉。'
      ],
      snippet: `<script setup>
import { ref } from 'vue';

const Counter = {
  props: { modelValue: { type: Number, default: 0 } },
  emits: ['update:modelValue', 'change'],
  setup(props, { emit }) {
    const add = () => {
      const v = props.modelValue + 1;
      emit('update:modelValue', v);
      emit('change', v);
    };
    return { add };
  },
  template: '<button @click="add">点击计数：{{ modelValue }}</button>'
};

const count = ref(0);
const log = ref('');
</script>

<template>
  <div style="padding: 12px">
    <Counter v-model="count" @change="v => (log = '最近一次新值：' + v)" />
    <p>{{ log }}</p>
  </div>
</template>`,
      lang: 'vue',
      examples: ['q-12-2']
    },
    {
      id: '12.3',
      name: '插槽：默认、具名与作用域插槽',
      summary: '默认插槽填充组件内容，具名插槽填充固定分区，作用域插槽把子组件数据交给父组件决定怎么渲染。',
      bullets: [
        '父组件用 #name 填充具名插槽，子组件用 <slot name> 声明。',
        '作用域插槽由子组件通过属性传出数据，父组件解构接收。',
        '插槽内容在父组件作用域编译，可以访问父组件的数据。',
        '$slots 可判断某个插槽是否传入，决定是否渲染外层容器。'
      ],
      pitfalls: [
        '子组件作用域插槽没有传数据，父组件解构得到 undefined。',
        '以为插槽内容能访问子组件内部变量（除插槽 props 外不能）。',
        '具名插槽的 name 写错，内容落进默认插槽或直接不显示。'
      ],
      snippet: `<script setup>
const MyList = {
  props: { items: { type: Array, default: () => [] } },
  template: \`<ul>
    <li v-for="(item, i) in items" :key="i">
      <slot :item="item" :index="i">默认：{{ item }}</slot>
    </li>
  </ul>\`
};
</script>

<template>
  <MyList :items="['A', 'B']">
    <template #default="{ item, index }">
      <span style="color: #57f2ff">{{ index + 1 }}. {{ item }}</span>
    </template>
  </MyList>
</template>`,
      lang: 'vue',
      examples: ['q-12-3']
    },
    {
      id: '12.4',
      name: '生命周期钩子',
      summary: 'onMounted 时 DOM 已就绪，适合发请求与启动定时器；onUnmounted 负责清理定时器、事件与未完成请求。',
      bullets: [
        '组合式 API 用 onBeforeMount / onMounted / onBeforeUpdate / onUpdated / onBeforeUnmount / onUnmounted 注册。',
        '生命周期钩子必须在 setup 同步阶段调用，异步回调里注册无效。',
        '父子挂载顺序：父 beforeMount → 子 mounted → 父 mounted；卸载顺序相反。',
        'SSR 环境下只有 onMounted 之后的代码能保证 DOM 存在。'
      ],
      pitfalls: [
        '定时器不在 onUnmounted 清理，组件销毁后仍在跑。',
        '在 setTimeout 里注册 onMounted，钩子不会生效。',
        '在 onMounted 之前访问模板 ref，得到 null。'
      ],
      snippet: `<script setup>
import { ref, onMounted, onUnmounted } from 'vue';

const now = ref('');
let timer = null;

onMounted(() => {
  now.value = new Date().toLocaleTimeString();
  timer = setInterval(() => {
    now.value = new Date().toLocaleTimeString();
  }, 1000);
});

onUnmounted(() => clearInterval(timer));
</script>

<template>
  <p style="padding: 12px">当前时间：{{ now }}（每秒更新）</p>
</template>`,
      lang: 'vue',
      examples: ['q-12-4']
    },
    {
      id: '12.5',
      name: 'provide 与 inject 依赖注入',
      summary: '祖先 provide、后代 inject，跨越任意层级；键推荐 Symbol，值可以是 ref 从而保持响应式。',
      bullets: [
        'provide 的键用 Symbol 避免字符串冲突，inject 第二参数是默认值。',
        'inject 只能在 setup 中同步调用。',
        '适合主题、语言、尺寸这类全局配置，不适合替代状态管理。',
        '组件库内部常用它实现全局配置向下传递。'
      ],
      pitfalls: [
        'inject 时字符串键与 provide 不一致，拿到 undefined。',
        'inject 没有默认值，独立使用组件时崩溃。',
        '把深层业务状态都塞进 provide，追踪来源困难。'
      ],
      snippet: `<script setup>
import { provide, inject, ref, computed } from 'vue';

const theme = ref('dark');

const Badge = {
  setup() {
    const injected = inject('theme', 'light');
    const color = computed(() => (injected.value === 'dark' ? '#57f2ff' : '#333'));
    return { injected, color };
  },
  template: '<p :style="{ color }">当前主题：{{ injected }}</p>'
};

provide('theme', theme);
const toggle = () => (theme.value = theme.value === 'dark' ? 'light' : 'dark');
</script>

<template>
  <div style="padding: 12px">
    <Badge />
    <button @click="toggle">切换主题</button>
  </div>
</template>`,
      lang: 'vue',
      examples: ['q-12-5']
    }
  ]
}