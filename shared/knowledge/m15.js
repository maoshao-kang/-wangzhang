// 模块 15：状态管理 Pinia（3 个知识点）
export default {
  moduleId: '15',
  moduleName: '状态管理 Pinia',
  order: 15,
  builtin: true,
  summary: 'defineStore 定义单例状态，getter 缓存派生值，action 处理同步与异步逻辑；解构要经 storeToRefs。',
  points: [
    {
      id: '15.1',
      name: 'store 的定义与使用',
      summary: 'defineStore 第一个参数是全局唯一 id；选项式用 state / getters / actions，组合式直接用 ref / computed / 函数。',
      bullets: [
        'useXxxStore() 返回单例，同一 id 整个应用共享一份状态。',
        '直接解构 state 或 getter 会丢失响应式，需要 storeToRefs。',
        'action 是普通函数，可以直接解构。',
        'Pinia 允许直接修改 state，不需要 commit。'
      ],
      pitfalls: [
        '不同 store 用了相同 id，状态互相覆盖。',
        '在组件外调用 useXxxStore 时没有安装 Pinia，运行报错。',
        '直接解构 state，点击按钮页面不更新。'
      ],
      snippet: `// 用闭包模拟 Pinia 的单例 store（组合式写法）
function defineStore(id, setup) {
  const registry = new Map();
  return function useStore() {
    if (!registry.has(id)) registry.set(id, setup());
    return registry.get(id);
  };
}

const useCartStore = defineStore('cart', () => {
  const items = [];
  let total = 0;

  function recompute() {
    total = items.reduce((s, i) => s + i.price * i.qty, 0);
  }

  function add(item) {
    const old = items.find(i => i.id === item.id);
    if (old) old.qty++;
    else items.push({ ...item, qty: 1 });
    recompute();
  }

  return { items, add, get total() { return total; } };
});

const cartA = useCartStore();
const cartB = useCartStore();
console.log('是否同一实例:', cartA === cartB);

cartA.add({ id: 1, price: 100 });
cartB.add({ id: 1, price: 100 });
console.log('件数:', cartA.items.length, '总价:', cartA.total);`,
      lang: 'js',
      examples: ['q-15-1']
    },
    {
      id: '15.2',
      name: 'getters、actions 与跨 store 调用',
      summary: 'getter 类似 computed 会缓存，可依赖其他 getter；action 支持异步，内部通过 this 访问 state 与 action。',
      bullets: [
        '需要传参的 getter 返回一个函数，调用时才计算。',
        'action 内可以直接调用另一个 useXxxStore() 获取同一实例。',
        '$subscribe 监听状态变化，适合持久化与日志。',
        '$reset 只在选项式写法中可用。'
      ],
      pitfalls: [
        '在 getter 里修改 state，造成更新循环。',
        '把异步请求写在 getter 里，依赖变化时会重复请求。',
        '以为 action 解构后会丢失 this（Pinia 的 action 是绑定的）。'
      ],
      snippet: `// 模拟选项式 store：state / getters / actions
const useUserStore = {
  state: () => ({ name: '', roles: [] }),
  getters: {
    isAdmin: (state) => state.roles.includes('admin'),
    hasRole: (state) => (role) => state.roles.includes(role)
  },
  actions: {
    async login() {
      await new Promise(r => setTimeout(r, 50));
      this.name = '张三';
      this.roles = ['admin'];
    }
  }
};

const store = useUserStore.state();
Object.assign(store, {
  isAdmin: () => useUserStore.getters.isAdmin(store),
  hasRole: (r) => useUserStore.getters.hasRole(store)(r),
  login: useUserStore.actions.login.bind(store)
});

store.login().then(() => {
  console.log(store.name, store.isAdmin(), store.hasRole('editor'));
});`,
      lang: 'js',
      examples: ['q-15-2']
    },
    {
      id: '15.3',
      name: '在组件中的正确用法',
      summary: 'setup 顶层获取 store，解构 state / getter 用 storeToRefs 保留响应式，action 直接解构；调试用 Devtools 的 Pinia 面板。',
      bullets: [
        '不要在模板里反复调用 useXxxStore，虽返回同一实例但难阅读。',
        'storeToRefs 把 state 与 getter 转成 ref，解构后仍与 store 同步。',
        'action 是函数，不需要响应式包装。',
        'SSR 场景每个请求创建新的 store 实例，避免数据互相污染。'
      ],
      pitfalls: [
        'const { items, total } = cart，得到普通值，之后不更新。',
        '在组件卸载后仍持有 store 引用并修改，造成意外状态。',
        '在 SSR 中使用全局单例 store，用户数据串号。'
      ],
      snippet: `// 用 getter 访问器模拟 storeToRefs：保持与源 store 的联动
function reactiveStore() {
  const state = { count: 0 };
  const inc = () => state.count++;
  return { state, inc };
}

function storeToRefs(store) {
  return {
    count: {
      get value() { return store.state.count; },
      set value(v) { store.state.count = v; }
    }
  };
}

const cart = reactiveStore();
const { count } = storeToRefs(cart);
console.log('初始:', count.value);
cart.inc();
console.log('store 更新后:', count.value);

// 错误对照：直接解构拿到的是快照
const { count: snapshot } = cart.state;
cart.inc();
console.log('快照不会更新:', snapshot, '真实值:', count.value);`,
      lang: 'js',
      examples: ['q-15-3']
    }
  ]
}