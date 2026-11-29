// 内置题库 · 选择题（覆盖对应知识点，选项 id 与答案都用 id，打乱顺序也不会错位）
const c = (id, module, point, difficulty, stem, options, answer, explain, codeBlock = '') => ({
  id, schemaVersion: 1, source: 'builtin', module, points: [point], type: 'choice', difficulty,
  stem, codeBlock, options: options.map((text, i) => ({ id: 'abcd'[i], text, code: /[{};=()]|=>|console|function/.test(text) })), answer, explain, tags: []
})

export default [
  c('q-1-1', '1', '1.1', 1,
    '下面代码的输出是？',
    ['0 1 2', '3 3 3', 'undefined undefined undefined', '抛出 ReferenceError'],
    'b',
    'var 在函数（此处为全局）作用域只有一份绑定，三个 setTimeout 回调读取同一个 i，循环结束时 i 已经是 3，因此都打印 3。把 var 改成 let，每次迭代会创建新绑定，才会输出 0 1 2。',
    "for (var i = 0; i < 3; i++) {\n  setTimeout(() => console.log(i), 0);\n}"),

  c('q-1-2', '1', '1.2', 1,
    '要准确判断一个值是不是数组，最可靠的是？',
    ['typeof v === "array"', 'Array.isArray(v)', 'typeof v === "object"', 'v instanceof Array'],
    'b',
    'typeof 数组返回 object，无法区分；typeof "array" 根本不存在。Array.isArray 基于内部类型标记，跨 iframe 也可靠。instanceof Array 依赖当前环境的原型链，跨 iframe 会失效。'),

  c('q-1-3', '1', '1.3', 2,
    '下列表达式的结果，全部为 true 的一组是？',
    [
      '[] == false；Object.is(NaN, NaN)',
      'null === undefined；NaN === NaN',
      '0 === -0；Object.is(0, -0)',
      '"1" === 1；[] == false'
    ],
    'a',
    '[] == false：空数组转成空字符串再转成 0，false 也转成 0，因此为 true；NaN 只能通过 Object.is 判断，自比为 true。null 与 undefined 松散相等但严格不等；NaN === NaN 为 false；0 === -0 为 true 而 Object.is(0,-0) 为 false；"1" === 1 为 false。'),

  c('q-2-1', '2', '2.1', 2,
    '接口返回 age: 0，要保留 0 作为有效年龄、只在 null 或 undefined 时用 18 兜底，应使用？',
    ['age || 18', 'age ?? 18', 'age && 18', 'age ? 18 : age'],
    'b',
    '|| 把所有假值（0、空字符串、false）都替换成右侧；?? 只在 null / undefined 时取右侧，能保留 0。这是表单与统计场景最常见的坑。'),

  c('q-2-2', '2', '2.2', 2,
    '关于 for...in 与 for...of，说法正确的是？',
    [
      'for...of 遍历键名，for...in 遍历值',
      'for...in 用于数组时拿到字符串下标，还会枚举自定义属性',
      '普通对象可以直接用 for...of 遍历',
      'for...of 会遍历原型链上的可枚举属性'
    ],
    'b',
    'for...in 拿到键名，数组下标是字符串，且会枚举出 arr.extra 这类自定义属性；for...of 依赖迭代协议只产出元素值。普通对象没有 Symbol.iterator，不能直接 for...of。'),

  c('q-2-3', '2', '2.3', 2,
    '[10, 9, 1].sort() 的结果是？',
    ['[1, 9, 10]', '[1, 10, 9]', '[10, 9, 1]', '抛出错误'],
    'b',
    'sort 不传比较函数时把所有元素转成字符串逐字符比较，"10" < "9"，所以 10 排在 9 前面。数字排序必须传 (a, b) => a - b。'),

  c('q-3-1', '3', '3.1', 2,
    '对象方法里用 setTimeout(function () { console.log(this) }, 0)，严格模式下 this 是？',
    ['该对象', 'undefined', 'window', '定时器对象'],
    'b',
    '普通函数的 this 由调用方式决定，定时器回调是独立调用，严格模式下 this 为 undefined。若外层需要保留对象 this，应改用箭头函数或在外层先保存 this / 使用 bind。'),

  c('q-3-2', '3', '3.2', 1,
    'function sum(base = 0, ...nums) {} 的 sum.length 是？',
    ['0', '1', '2', 'NaN'],
    'b',
    '函数 length 只统计第一个带默认值参数之前的形参个数，因此 base 计入为 1，剩余参数不计入。'),

  c('q-4-1', '4', '4.1', 1,
    '下面代码的输出是？',
    ['undefined', '1', 'ReferenceError', 'null'],
    'a',
    'var a 的声明被提升到作用域顶部并初始化为 undefined，赋值发生在打印之后，因此第一次打印 undefined。若把 var 换成 let，则会因暂时性死区抛 ReferenceError。',
    "console.log(a);\nvar a = 1;"),

  c('q-4-2', '4', '4.2', 2,
    '下面哪个方法不会立即执行函数，而是返回固定了 this 的新函数？',
    ['fn.call(obj)', 'fn.apply(obj, [])', 'fn.bind(obj)', 'obj.fn()'],
    'c',
    'call 与 apply 立即执行，区别只是参数形式；bind 返回新函数并预先固定 this 与部分参数，调用时才执行。new 绑定与显式绑定的优先级高于隐式绑定。'),

  c('q-5-1', '5', '5.1', 2,
    '关于 Object.freeze(conf)，说法正确的是？',
    [
      'conf 及其嵌套对象都不能再修改',
      'conf 的第一层属性不能再修改，嵌套对象仍可修改',
      'freeze 会删除 conf 的所有属性',
      'freeze 只对数组有效'
    ],
    'b',
    'freeze 是浅冻结，只作用于对象自身的第一层属性；嵌套对象仍是普通引用，可以修改。严格模式下修改被冻结属性会抛 TypeError，非严格模式静默失败。'),

  c('q-5-3', '5', '5.3', 2,
    '关于 WeakMap，说法正确的是？',
    [
      '键可以是任意类型，并且可以遍历',
      '键必须是对象，弱引用，不能遍历',
      '键必须是字符串，和普通对象一样',
      '有 size 属性可以取数量'
    ],
    'b',
    'WeakMap 的键必须是对象且为弱引用，不能遍历、没有 size。键被垃圾回收时对应值自动释放，适合保存私有数据与缓存。需要遍历或统计数量时应使用 Map。'),

  c('q-6-3', '6', '6.3', 2,
    '三个请求中有一个失败，但仍希望拿到全部任务的状态与结果，应该用？',
    ['Promise.all', 'Promise.race', 'Promise.allSettled', 'Promise.any'],
    'c',
    'all 遇到第一个失败立即 reject，其余结果丢失；allSettled 等全部结束，逐个返回 status 与 value 或 reason，适合允许部分失败的批量操作。any 返回第一个成功的，全失败抛 AggregateError。'),

  c('q-6-5', '6', '6.5', 3,
    '下面代码的输出顺序是？',
    ['1 6 4 3 5 2', '1 4 6 2 3 5', '1 6 4 2 3 5', '1 4 6 3 5 2'],
    'a',
    '同步阶段打印 1、6；async 函数立即执行到 await 之前打印 4。微任务队列中先注册的 then 打印 3，再执行 await 的续体打印 5。微任务清空后才执行 setTimeout 宏任务打印 2。',
    "console.log('1');\nsetTimeout(() => console.log('2'), 0);\nPromise.resolve().then(() => console.log('3'));\n(async () => { console.log('4'); await null; console.log('5'); })();\nconsole.log('6');"),

  c('q-7-1', '7', '7.1', 2,
    '让一个普通对象支持 for...of，需要实现什么？',
    ['toString 方法', 'Symbol.iterator 方法', 'length 属性', 'forEach 方法'],
    'b',
    '可迭代协议要求对象实现 Symbol.iterator，调用后返回带 next() 的迭代器，next 返回 { value, done }。for...of、展开、解构、Array.from 都依赖它。'),

  c('q-7-3', '7', '7.3', 2,
    '关于 ES Module 的 import，说法正确的是？',
    [
      '导入的绑定可以重新赋值',
      'import 是静态的，会被提升到模块顶部',
      'import 语句可以写在 if 分支里按条件执行',
      '一个模块只能有一个命名导出'
    ],
    'b',
    'import 是静态声明并被提升，导入的绑定只读。按条件或运行时加载要用 import()，它返回 Promise。一个模块可以有多个命名导出，但默认导出只能有一个。'),

  c('q-8-2', '8', '8.2', 2,
    '在 ul 上做事件委托处理 li 点击，点到 li 内部的 span 时，怎样拿到所属的 li？',
    ['e.target.parentNode', 'e.target.closest("li")', 'e.currentTarget.dataset.id', 'document.querySelectorAll("li")[0]'],
    'b',
    'e.target 是实际点击的最深层元素（可能是 span），closest 向上找最近的 li 才能拿到整条记录。e.currentTarget 是绑定监听的 ul，不是被点的条目。'),

  c('q-9-1', '9', '9.1', 1,
    '搜索框输入时希望停止输入 300ms 后才发起请求，应该使用？',
    ['节流 throttle', '防抖 debounce', 'requestAnimationFrame', 'Promise.race'],
    'b',
    '防抖在停止触发 delay 毫秒后才执行一次，适合搜索联想与输入校验；节流是固定间隔内最多执行一次，适合滚动、拖拽这类持续高频事件。'),

  c('q-10-2', '10', '10.2', 1,
    '关于单文件组件（SFC），说法正确的是？',
    [
      '浏览器可以直接运行 .vue 文件',
      'script setup 顶层的变量与导入的组件会自动暴露给模板',
      'index.html 里应该写全部业务模板',
      '必须在每个组件里手动 return 所有变量'
    ],
    'b',
    '.vue 文件需要 @vitejs/plugin-vue 编译成渲染函数，浏览器不能直接运行。script setup 的顶层绑定自动暴露给模板，不需要手动 return；index.html 只保留挂载点。'),

  c('q-10-3', '10', '10.3', 2,
    'v-for 渲染列表时，key 的最佳选择是？',
    ['数组下标', '随机数', '业务数据的唯一稳定 id', '不写 key'],
    'c',
    '用下标作 key，删除中间项时后续元素会复用错位，输入框内容可能串行；随机数每次渲染都变，等于完全放弃复用。key 要唯一且稳定，优先业务 id。'),

  c('q-11-1', '11', '11.1', 2,
    'const { count } = reactive({ count: 0 }) 之后 count++，页面不更新，正确改法是？',
    ['改成 let { count }，再自增', '用 toRefs 解构，count.value++', '把 reactive 换成普通对象', '在模板里直接调用 count++'],
    'b',
    '直接解构 reactive 得到的是普通值，与代理对象失去联系；toRefs 把每个属性包装成 ref，内部仍指向原对象的属性，读写都会经过代理，因此保持响应式。'),

  c('q-11-2', '11', '11.2', 2,
    '关于 computed，说法正确的是？',
    [
      '每次访问都会重新计算',
      '依赖不变时直接返回缓存，依赖变化才重算',
      '可以在 computed 里发请求',
      'computed 返回普通字符串或数字'
    ],
    'b',
    'computed 根据依赖缓存结果，依赖不变不重算。它返回只读 ref（模板自动解包、脚本需 .value）。内部只应做纯计算，发请求等副作用应放在 watch 中。'),

  c('q-11-4', '11', '11.4', 3,
    'Vue 3 响应式系统的核心流程是？',
    [
      '递归遍历所有属性并 defineProperty',
      'Proxy 拦截 get 时 track 收集依赖，set 时 trigger 触发更新',
      '定时轮询比较数据是否变化',
      '每次更新都重新创建整个应用'
    ],
    'b',
    'Vue 2 用 Object.defineProperty 递归定义 getter / setter；Vue 3 用 Proxy 代理整个对象，get 拦截时 track 把当前副作用存入依赖表，set 时 trigger 取出并执行。模板渲染函数本质上就是一个副作用。'),

  c('q-12-1', '12', '12.1', 2,
    '声明 props 时，对象或数组的默认值应该怎么写？',
    ['default: []', 'default: {}', 'default: () => []', 'default: null 即可'],
    'c',
    '对象与数组的默认值必须用工厂函数返回，否则多个组件实例会共享同一个引用，一个实例修改会影响全部实例。数字、字符串、布尔值可以直接写默认值。'),

  c('q-12-3', '12', '12.3', 2,
    '作用域插槽的数据流向是？',
    [
      '父组件把数据传给子组件插槽内容',
      '子组件通过 slot 属性把数据传给父组件提供的插槽内容',
      '插槽内容可以直接访问子组件的所有内部变量',
      '作用域插槽只能用于 v-for'
    ],
    'b',
    '作用域插槽由子组件掌握数据结构、父组件掌握展示方式：子组件在 slot 上绑定属性，父组件用 #default="{ item }" 解构接收。插槽内容在父组件作用域编译，不能访问子组件内部其他变量。'),

  c('q-12-4', '12', '12.4', 1,
    '组件卸载时清理定时器，应该写在哪个钩子？',
    ['onMounted', 'onUpdated', 'onUnmounted', 'onBeforeMount'],
    'c',
    'onUnmounted 在组件卸载后调用，适合清理定时器、解绑事件、取消未完成请求。onMounted 用于启动这些副作用；忘记清理会导致内存泄漏与对已销毁实例的访问。'),

  c('q-12-5', '12', '12.5', 2,
    '关于 provide 与 inject，说法正确的是？',
    [
      'inject 可以在任意异步回调里调用',
      'inject 只能在 setup 中同步调用，找不到键时可用第二个参数兜底',
      'provide 只能传递字符串',
      'provide/inject 用来替代 Pinia 管理所有业务状态'
    ],
    'b',
    'inject 必须在 setup 同步阶段调用；provide 可以传 ref 保持响应式，键推荐 Symbol 避免冲突。它适合主题、语言这类跨层配置，深层业务状态更适合 Pinia。'),

  c('q-13-1', '13', '13.1', 2,
    'defineExpose 的作用是？',
    [
      '把组件注册为全局组件',
      '显式暴露属性或方法，父组件通过模板 ref 只能访问暴露的内容',
      '定义 props 的类型',
      '让组件支持 v-model'
    ],
    'b',
    'script setup 中的内容默认封闭在组件内部，父组件通过 ref 拿到的实例只能访问 defineExpose 暴露的成员。defineProps / defineEmits / defineExpose 都是编译宏，不需要 import。'),

  c('q-13-4', '13', '13.4', 2,
    '在 script setup 中声明一个局部自定义指令，正确的写法是？',
    ['const Focus = { mounted() {} }', 'const vFocus = { mounted() {} }', 'directive("focus", {})', 'export const focus = {}'],
    'b',
    '局部指令以 v 开头的变量名声明，模板中写 v-focus；Vue 会把 vFocus 识别为 focus 指令。全局注册用 app.directive("focus", ...)，注册名不带 v 前缀。'),

  c('q-14-2', '14', '14.2', 2,
    '动态路由 /user/:id 中，组件里读到的 params.id 类型是？',
    ['数字', '字符串', '取决于路由配置的类型', 'undefined'],
    'b',
    '路由 params 永远解析为字符串。"3" 参与数字运算前要先 Number() 转换。query 参数同样都是字符串，分页、筛选要自行转换类型。'),

  c('q-15-2', '15', '15.2', 2,
    '在 user store 的 action 里要使用 cart store，正确做法是？',
    [
      '在 action 里直接调用 useCartStore()',
      '把 cart 的 state 复制一份到 user store',
      '通过 window.cart 访问',
      '必须用事件总线通知'
    ],
    'a',
    'Pinia 的 useXxxStore() 返回同一实例，跨 store 直接在 action 中调用即可。复制 state 会导致两份数据不同步；Pinia 设计上就允许 store 之间组合调用。'),

  c('q-16-3', '16', '16.3', 2,
    '下面哪种写法是明确需要修正的？',
    [
      'v-for 的 key 使用业务 id',
      'v-if 与 v-for 写在同一元素上，key 使用数组下标',
      '用 shallowRef 保存不需要深层响应的大对象',
      '用 KeepAlive 缓存需要保留状态的页面'
    ],
    'b',
    'v-if 的优先级高于 v-for，同级时 v-if 执行时拿不到循环变量，会报未定义；key 用下标在增删列表时会复用错位。正确做法是用 <template v-for> 包住，内部再写 v-if，key 用业务 id。')
]