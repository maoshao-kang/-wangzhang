// 模块 11：响应式系统（4 个知识点）
export default {
  moduleId: '11',
  moduleName: '响应式系统',
  order: 11,
  builtin: true,
  summary: 'ref / reactive、computed、watch 与 Proxy 依赖收集，是 Vue 3 组合式开发的地基。',
  points: [
    {
      id: '11.1',
      name: 'ref 与 reactive 的选择',
      summary: 'ref 能包装任意类型并用 .value 读写（模板自动解包），reactive 只接受对象与数组；解构 reactive 会丢失响应式。',
      bullets: [
        'ref 适合基本类型、需要整体替换的对象，日常开发推荐以 ref 为主。',
        'reactive 返回 Proxy，访问属性不需要 .value。',
        '解构 reactive 得到普通值，要用 toRefs 转成 ref 才能保持响应式。',
        '大对象或不需要深层响应时用 shallowRef / shallowReactive。'
      ],
      pitfalls: [
        'const { count } = reactive({count:0})，之后 count++ 页面不更新。',
        '把 ref 当普通值直接赋值，忘记 .value（脚本里）。',
        'ref 作为数组元素或 Map 值时不会自动解包。'
      ],
      snippet: `<script setup>
import { reactive, toRefs } from 'vue';

const state = reactive({ count: 0, name: '张三' });
const { count, name } = toRefs(state);

function inc() {
  count.value++;
}
</script>

<template>
  <div style="padding: 12px">
    <p>{{ count }} - {{ name }}</p>
    <button @click="inc">+1</button>
  </div>
</template>`,
      lang: 'vue',
      examples: ['q-11-1']
    },
    {
      id: '11.2',
      name: 'computed 计算属性',
      summary: 'computed 根据依赖缓存计算结果，只读返回 ref；需要写入时传 get / set，内部只做纯计算。',
      bullets: [
        '依赖不变时直接返回缓存，避免重复计算。',
        '模板中自动解包，脚本里需要 .value。',
        '可写计算属性同时提供 get 与 set。',
        '依赖必须是响应式数据，否则不会触发更新。'
      ],
      pitfalls: [
        '在 computed 里发请求或修改其他状态，产生难追踪的副作用。',
        '依赖非响应式变量，值变了页面不更新。',
        '把 computed 当方法频繁调用并期待每次重算（其实会命中缓存）。'
      ],
      snippet: `<script setup>
import { ref, computed } from 'vue';

const price = ref(100);
const qty = ref(2);
const discount = ref(0.9);

const total = computed(() => price.value * qty.value * discount.value);

const isDiscount = computed({
  get: () => discount.value === 0.9,
  set: (val) => { discount.value = val ? 0.9 : 1; }
});
</script>

<template>
  <div style="padding: 12px">
    <p>总价：{{ total }}</p>
    <label><input type="checkbox" v-model="isDiscount" /> 九折</label>
  </div>
</template>`,
      lang: 'vue',
      examples: ['q-11-2']
    },
    {
      id: '11.3',
      name: 'watch 与 watchEffect',
      summary: 'watch 显式侦听数据源、默认懒执行；watchEffect 自动收集依赖并立即执行；onCleanup 清理上一次副作用。',
      bullets: [
        'immediate 让 watch 首次立即执行，deep 深度侦听对象内部变化。',
        '监听多个源时传数组，回调参数是新旧值数组。',
        '两者都返回停止函数，组件卸载时自动停止。',
        'flush 控制时机，pre 在渲染前，post 在渲染后。'
      ],
      pitfalls: [
        'watch 没加 deep 却期待对象内部变化被侦听。',
        '异步请求回来时旧结果覆盖新结果，没有用 onCleanup 取消。',
        '在 watch 回调里修改被侦听的源，造成循环触发。'
      ],
      snippet: `<script setup>
import { ref, watch } from 'vue';

const keyword = ref('');
const result = ref([]);
let timer = null;

watch(keyword, (kw, old, onCleanup) => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    result.value = kw ? kw + '-结果1 / ' + kw + '-结果2' : [];
  }, 300);
  onCleanup(() => clearTimeout(timer));
}, { immediate: true });
</script>

<template>
  <div style="padding: 12px">
    <input v-model="keyword" placeholder="输入关键词，300ms 后出结果" />
    <p>{{ result }}</p>
  </div>
</template>`,
      lang: 'vue',
      examples: ['q-11-3']
    },
    {
      id: '11.4',
      name: '响应式原理：Proxy 与依赖收集',
      summary: '读取数据时 track 记录副作用，修改数据时 trigger 取出副作用重新执行；模板渲染函数本质上就是一个副作用。',
      bullets: [
        'Proxy 代理整个对象，配合 Reflect 转发默认行为。',
        '能拦截 get、set、deleteProperty、has、ownKeys 等操作。',
        '依赖表结构：target → key → 副作用集合。',
        'Vue 内部还加入调度器、批量更新与渲染队列。'
      ],
      pitfalls: [
        '以为 Vue 3 仍然递归遍历所有属性（那是 Vue 2 的做法）。',
        '在 effect 外部读取响应式数据，收集不到依赖。',
        '直接改原始对象而不是代理对象，不会触发更新。'
      ],
      snippet: `let activeEffect = null;
const targetMap = new WeakMap();

function track(target, key) {
  if (!activeEffect) return;
  let deps = targetMap.get(target);
  if (!deps) targetMap.set(target, deps = new Map());
  let set = deps.get(key);
  if (!set) deps.set(key, set = new Set());
  set.add(activeEffect);
}

function trigger(target, key) {
  targetMap.get(target)?.get(key)?.forEach(fn => fn());
}

function reactive(obj) {
  return new Proxy(obj, {
    get(t, k, r) { track(t, k); return Reflect.get(t, k, r); },
    set(t, k, v, r) { const ok = Reflect.set(t, k, v, r); trigger(t, k); return ok; }
  });
}

function effect(fn) {
  activeEffect = fn;
  fn();
  activeEffect = null;
}

const state = reactive({ n: 1 });
effect(() => console.log('视图更新 n =', state.n));
state.n = 2;
state.n = 3;`,
      lang: 'js',
      examples: ['q-11-4']
    }
  ]
}