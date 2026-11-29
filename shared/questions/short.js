// 内置题库 · 问答题（按关键词覆盖判定，默认命中 60% 即通过）
const s = (id, module, point, difficulty, stem, reference, keywords, explain = '') => ({
  id, schemaVersion: 1, source: 'builtin', module, points: [point], type: 'short', difficulty,
  stem, codeBlock: '', reference, keywords,
  minKeywords: Math.max(1, Math.ceil(keywords.length * 0.6)), explain, tags: []
})

export default [
  s('q-4-4', '4', '4.4', 2,
    'class 子类构造函数中 super() 做了哪些事？何时可以省略？',
    'super() 用于调用父类构造函数，初始化父类实例上的属性，并把子类的 this 绑定到新对象上；在 super 之前不能访问 this。如果子类没有写 constructor，会自动生成并透传全部参数去调用 super。子类定义了 constructor 时必须在使用 this 之前调用一次 super，否则运行时报错。',
    ['父类', '构造函数', 'this', 'constructor']),

  s('q-5-4', '5', '5.4', 3,
    'JSON.parse(JSON.stringify(obj)) 深拷贝有哪些局限？有哪些替代方案？',
    '局限：undefined、函数、Symbol 会被丢弃；Date 变成字符串；Map、Set 变成普通空对象；NaN、Infinity 变成 null；遇到循环引用直接抛错；无法保留原型链。替代方案：structuredClone 支持 Date、Map、Set 与循环引用，但同样不能克隆函数；复杂对象可以手写递归深拷贝并处理循环引用；类实例可提供 clone 方法。',
    ['Date', '函数', '循环引用', 'structuredClone', 'undefined']),

  s('q-6-2', '6', '6.2', 2,
    'Promise.then 的返回值是什么？catch 与 then 的第二个参数有什么区别？',
    'then 总是返回一个新的 Promise，它的状态由回调的返回值决定：返回普通值则新 Promise 兑现，返回 Promise 则等待其落定，抛错则新 Promise 拒绝。因此可以链式调用。catch(fn) 等价于 then(undefined, fn)，但它能捕获链上更早的任何一次失败；then 的第二个参数只处理当前 Promise 的拒绝，捕获不到第一个回调内部抛出的错误。',
    ['新Promise', '链式', 'catch', '全部', '拒绝']),

  s('q-6-4', '6', '6.4', 3,
    'async/await 中把多个互不依赖的请求依次 await 有什么问题？如何优化？',
    '依次 await 会让请求串行执行，总耗时约为各请求耗时之和。若请求之间没有依赖，可以先同时发起请求，把得到的 Promise 放进数组，再用 Promise.all 一起等待，总耗时取决于最慢的一个；如果允许部分失败则用 allSettled。同时要注意在循环里 await 同样会串行，应改为 map 生成 Promise 数组后再统一等待。',
    ['串行', '并发', 'Promise.all', '耗时']),

  s('q-7-2', '7', '7.2', 3,
    '生成器函数中 yield 与 next 的交互机制是什么？next 的参数去了哪里？',
    '调用生成器函数不会立刻执行函数体，而是返回一个迭代器。每次调用 next(arg) 才继续执行到下一个 yield，yield 后面的值作为本次 next 返回的 value，done 表示是否结束。next 传入的参数会成为上一个 yield 表达式的返回值，因此可以用来从外部向生成器内部传值。第一次 next 的参数会被丢弃。',
    ['执行', 'yield', 'next', '参数', '迭代器']),

  s('q-8-1', '8', '8.1', 2,
    '为什么用 innerHTML 直接拼接用户输入有风险？应该怎样防护？',
    'innerHTML 会把字符串当作 HTML 解析，用户输入中若带有 img onerror 或 script 之类的片段，就可能执行脚本，造成 XSS，窃取登录态或篡改页面。防护要点：优先用 textContent 或 createElement 设置纯文本；必须渲染 HTML 时先对特殊字符转义；对富文本使用可信的白名单清洗库；不要把用户输入拼进事件属性或 URL。',
    ['XSS', '转义', 'textContent', '用户输入']),

  s('q-9-2', '9', '9.2', 3,
    '手写 Promise.all 时，有哪些关键处理点？',
    '要点：用 Promise.resolve 包裹每个入参，兼容普通值与 Promise；结果数组必须保持与输入相同的顺序，不能用 push；用计数器统计完成数量，全部完成才 resolve；任意一个 reject 立即 reject；空数组应立刻 resolve 为空数组。',
    ['Promise.resolve', '顺序', '计数', 'reject', '空数组']),

  s('q-12-2', '12', '12.2', 2,
    '组件上的 v-model 是如何实现的？',
    '组件 v-model 本质是语法糖：父组件把 modelValue 作为 prop 传入，并监听 update:modelValue 事件，收到新值后更新自己的状态。子组件不能直接改 prop，而是通过 emit("update:modelValue", 新值) 通知父组件。多个 v-model 可以用 v-model:title 这类带参数的写法，对应 prop title 与事件 update:title。',
    ['modelValue', 'update:modelValue', 'prop', 'emit']),

  s('q-13-2', '13', '13.2', 3,
    '什么是组合式函数？它相比 mixin 解决了什么问题？',
    '组合式函数是以 use 开头的普通函数，内部使用 ref、computed、生命周期等组合式 API 封装可复用的响应式逻辑，返回状态与方法。相比 mixin：数据来源清晰，调用方能看到返回的每个成员；不会发生命名冲突；可以显式传参、多次调用得到互相独立的状态；便于类型推断与测试。',
    ['use', '复用', '响应式', '命名冲突', '来源']),

  s('q-14-3', '14', '14.3', 2,
    '如何用全局前置守卫实现登录校验，并在登录后跳回原页面？',
    '在 router.beforeEach 中判断目标路由是否需要认证（可通过 meta.requiresAuth），若未登录则 next({ path: "/login", query: { redirect: to.fullPath } }) 携带原地址；登录成功后读取 route.query.redirect 并 router.replace 回去。必须保证守卫的每个分支都调用 next 或返回结果，否则导航会挂起。',
    ['beforeEach', 'meta', 'redirect', 'query', 'next']),

  s('q-15-3', '15', '15.3', 3,
    '为什么直接解构 Pinia store 会丢失响应式？怎样解决？',
    'store 实例本身是 reactive 对象，直接 const { count } = useCounterStore() 拿到的是当前值的快照，只是普通数字，后续 store 更新不会同步到该变量。解决方式是用 storeToRefs(store) 把 state 与 getter 转成 ref 后再解构，模板仍可直接使用；方法不需要响应式，直接解构 store 上的 action 即可。',
    ['storeToRefs', '解构', '响应式', 'ref', '快照'])
]