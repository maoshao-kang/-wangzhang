// 模块 13：组合式 API 进阶（4 个知识点）
export default {
  moduleId: '13',
  moduleName: '组合式 API 进阶',
  order: 13,
  builtin: true,
  summary: 'script setup 编译宏、composables 逻辑复用、模板引用与 nextTick、自定义指令直接操作 DOM。',
  points: [
    {
      id: '13.1',
      name: 'script setup 与编译宏',
      summary: 'script setup 是编译期语法糖；defineProps / defineEmits / defineExpose 是宏，无需 import，也不能先赋值再用。',
      bullets: [
        '顶层声明会自动暴露给模板，省去手动 return。',
        'defineExpose 显式暴露属性或方法，父组件拿到的实例只能访问暴露部分。',
        'script setup 可与普通 script 共存，后者用于声明 name、inheritAttrs。',
        '编译宏在编译阶段被移除，不能当作运行时的普通函数使用。'
      ],
      pitfalls: [
        '把 defineProps 的返回值当成需要 import 的函数。',
        '父组件直接访问子组件内部变量，忘了 defineExpose。',
        '在普通 script 里使用 defineExpose，报未定义。'
      ],
      snippet: `// 模板引用 + defineExpose 的访问链路（沙箱内用对象模拟组件实例）
function createChild() {
  let n = 0;
  const vm = {
    get n() { return n; },
    inc() { n++; }
  };
  // defineExpose({ inc, n }) 只暴露这两个成员
  const exposed = { inc: vm.inc, get n() { return vm.n; } };
  const privateSecret = '外部不可见';
  return { exposed, privateSecret };
}

const child = createChild();
child.exposed.inc();
console.log('暴露的 n =', child.exposed.n);
console.log('未暴露的 privateSecret 只能内部访问');
console.log('父组件只能访问 defineExpose 暴露的内容');`,
      lang: 'js',
      examples: ['q-13-1']
    },
    {
      id: '13.2',
      name: '组合式函数 composables',
      summary: '以 use 开头的函数，内部使用 ref / computed / watch 并返回响应式状态与方法，是替代 mixin 的逻辑复用方式。',
      bullets: [
        '组合式函数必须在 setup 或另一个组合式函数中同步调用。',
        '参数可以传 ref，让内部逻辑与外部状态联动。',
        '每次调用得到独立的响应式状态，多个组件互不干扰。',
        '相比 mixin 来源清晰、无命名冲突、便于组合。'
      ],
      pitfalls: [
        '在异步回调里调用组合式函数，生命周期绑定丢失。',
        '把 ref 解构到普通变量后忘记 .value，读写都失效。',
        '组合式函数里直接操作全局单例，导致多个组件共享意外状态。'
      ],
      snippet: `<script setup>
import { ref, computed } from 'vue';

function useCounter(initial = 0, step = 1) {
  const count = ref(initial);
  const double = computed(() => count.value * 2);
  const inc = () => (count.value += step);
  const reset = () => (count.value = initial);
  return { count, double, inc, reset };
}

const a = useCounter(5, 2);
const b = useCounter(0, 1);
</script>

<template>
  <div style="padding: 12px">
    <p>计数器 A：{{ a.count }}，双倍 {{ a.double }}</p>
    <button @click="a.inc">A +2</button>
    <button @click="a.reset">A 重置</button>
    <hr />
    <p>计数器 B：{{ b.count }}，双倍 {{ b.double }}</p>
    <button @click="b.inc">B +1</button>
  </div>
</template>`,
      lang: 'vue',
      examples: ['q-13-2']
    },
    {
      id: '13.3',
      name: '模板引用与 nextTick',
      summary: '模板里 ref="xxx"，挂载后才能拿到 DOM 或组件实例；数据更新后 DOM 是异步刷新的，要读新 DOM 用 await nextTick()。',
      bullets: [
        'ref 变量初始化为 null，onMounted 之后才能访问。',
        'v-for 中使用同名 ref 会得到数组，也可用函数形式精确收集。',
        'Vue 把 DOM 更新放入异步队列批量执行。',
        'nextTick 在队列刷新后 resolve，适合滚动、聚焦、测量尺寸。'
      ],
      pitfalls: [
        '在 setup 同步阶段访问 ref.value，得到 null。',
        '修改数据后立刻读 scrollHeight，拿到的是旧高度。',
        '以为 nextTick 是固定延时，改用 setTimeout 猜时机。'
      ],
      snippet: `<script setup>
import { ref, nextTick, onMounted } from 'vue';

const inputRef = ref(null);
const listRef = ref(null);
const items = ref(['A']);

onMounted(() => inputRef.value?.focus());

async function add() {
  items.value.push('B');
  await nextTick();
  listRef.value.scrollTop = listRef.value.scrollHeight;
}
</script>

<template>
  <div style="padding: 12px">
    <input ref="inputRef" placeholder="加载后自动聚焦" />
    <ul ref="listRef" style="height: 80px; overflow: auto; border: 1px solid #57f2ff33">
      <li v-for="(i, idx) in items" :key="idx">{{ i }}</li>
    </ul>
    <button @click="add">新增并滚动到底部</button>
  </div>
</template>`,
      lang: 'vue',
      examples: ['q-13-3']
    },
    {
      id: '13.4',
      name: '自定义指令',
      summary: '以 v 开头的变量就是局部指令；指令对象在 mounted / updated 等钩子里直接操作 DOM，卸载时要清理副作用。',
      bullets: [
        '局部指令在 script setup 中声明以 v 开头的变量，模板直接写 v-指令名。',
        '全局指令用 app.directive 注册，适合多处复用。',
        'binding 包含 value、oldValue、arg、modifiers。',
        '指令修改过的样式或绑定的事件要在 unmounted 时清理。'
      ],
      pitfalls: [
        '局部指令变量名不以 v 开头，模板无法识别。',
        '每次 updated 都重复绑定事件，导致一次点击触发多次。',
        '指令里直接改 DOM 后，数据与视图失去同步。'
      ],
      snippet: `<script setup>
const vFocus = {
  mounted(el, binding) {
    if (binding.value !== false) el.focus();
  },
  updated(el, binding) {
    if (binding.value && binding.value !== binding.oldValue) el.focus();
  }
};
</script>

<template>
  <div style="padding: 12px">
    <input v-focus="true" placeholder="自动聚焦" />
    <input v-focus="false" placeholder="不聚焦" />
  </div>
</template>`,
      lang: 'vue',
      examples: ['q-13-4']
    }
  ]
}