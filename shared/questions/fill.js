// 内置题库 · 填空题（accept 支持多个等价写法，判定前会统一全半角、大小写与空白）
const f = (id, module, point, difficulty, stem, blanks, explain, codeBlock = '') => ({
  id, schemaVersion: 1, source: 'builtin', module, points: [point], type: 'fill', difficulty,
  stem, codeBlock, blanks, explain, tags: []
})

export default [
  f('q-1-4', '1', '1.4', 1,
    "'2026-11-28'.split('-').map(Number) 的结果是 [2026, 11, {{1}}]；'7'.padStart(3, '0') 的结果是 {{2}}。",
    [
      { id: 1, accept: ['28'], placeholder: '日期最后一段的数字' },
      { id: 2, accept: ['007'], placeholder: '补零后的字符串' }
    ],
    'split 按分隔符切成字符串数组，map(Number) 再逐项转成数字；padStart(3, "0") 在左侧补 0 直到总长度为 3，因此 "7" 变成 "007"。'),

  f('q-3-3', '3', '3.3', 2,
    '下面的 once 包装器第二次调用 init(8) 时返回 {{1}}，因为闭包中的 done 已经变成 {{2}}。',
    [
      { id: 1, accept: ['10'], placeholder: '数字结果' },
      { id: 2, accept: ['true', '真'], placeholder: '布尔值' }
    ],
    'inner 函数始终引用同一份 done，第一次调用后 done 被置为 true；第二次直接返回首次结果。闭包保存的是变量本身而不是值的拷贝，这是实现只执行一次、计数器、私有状态的基础。',
    'function once(fn) {\n  let done = false\n  let result\n  return function (n) {\n    if (!done) {\n      done = true\n      result = fn(n)\n    }\n    return result\n  }\n}\nconst init = once((n) => n + 2)\nconsole.log(init(5))'),

  f('q-4-3', '4', '4.3', 3,
    '手写 new 时，先用 Object.{{1}}(Fn.prototype) 创建新对象，把构造函数的 this 指向它；若构造函数返回的是原始值，则最终返回{{2}}。',
    [
      { id: 1, accept: ['create'], placeholder: '方法名' },
      { id: 2, accept: ['新对象', '对象', 'obj', '实例', '创建的对象'], placeholder: '返回什么' }
    ],
    'new 的四个步骤：创建对象、链接原型、以新对象为 this 执行构造函数、返回。构造函数显式返回对象时以该对象为准；返回原始值则忽略，仍返回创建的新对象。'),

  f('q-5-2', '5', '5.2', 2,
    "const { name: userName = '匿名' } = { name: 'Ada' } 后 userName 为 {{1}}；const [first, ...rest] = [1, 2, 3] 后 rest 为 {{2}}。",
    [
      { id: 1, accept: ['Ada', 'ada'], placeholder: '字符串' },
      { id: 2, accept: ['[2,3]', '[2, 3]', '2,3', '2, 3'], placeholder: '数组' }
    ],
    '对象解构可以重命名并设置默认值，默认值只在对应属性为 undefined 时生效；数组解构用剩余元素收集成新数组。'),

  f('q-6-1', '6', '6.1', 1,
    '多个异步操作有先后依赖时，回调层层嵌套会形成{{1}}；把结果连续传递的现代方案是改用{{2}}。',
    [
      { id: 1, accept: ['回调地狱', '嵌套地狱', 'callback hell'], placeholder: '四个字' },
      { id: 2, accept: ['Promise', 'promise', 'async/await', 'async await', 'async'], placeholder: '一种方案' }
    ],
    '回调嵌套让错误处理与阅读顺序都变差。Promise 用 then 链把嵌套变扁平，每个 then 返回新 Promise；async/await 再把它写成同步代码的样子，错误统一用 try/catch 捕获。'),

  f('q-7-4', '7', '7.4', 3,
    '用 JSON.parse(JSON.stringify(obj)) 深拷贝后，copy.date instanceof Date 为 {{1}}，因为它把 Date 变成了字符串；而 structuredClone 支持 Date、Map 与循环引用，拷贝后为 {{2}}。',
    [
      { id: 1, accept: ['false', '假'], placeholder: 'true 或 false' },
      { id: 2, accept: ['true', '真'], placeholder: 'true 或 false' }
    ],
    'JSON 深拷贝会丢失 undefined、函数、Symbol，Date 退化为字符串，Map / Set 变成空对象，遇到循环引用直接抛错。structuredClone 支持这些结构，但同样不能克隆函数，也不能克隆 DOM 节点。'),

  f('q-8-3', '8', '8.3', 2,
    'localStorage 只能存{{1}}，存对象前要先 JSON.stringify；读取时应使用 try/{{2}} 处理被篡改或损坏的脏数据。',
    [
      { id: 1, accept: ['字符串', 'string', '文本'], placeholder: '一种类型' },
      { id: 2, accept: ['catch'], placeholder: '关键字' }
    ],
    'localStorage 的键和值都只能是字符串，读取时再 JSON.parse 还原。数据可能被手改或版本不兼容，parse 会抛错，因此必须用 try/catch 包裹，失败时回退到默认值。'),

  f('q-10-1', '10', '10.1', 1,
    'Vue 3 中修改 ref 的 {{1}} 属性会触发视图更新；在模板中直接写变量名即可，因为模板会自动{{2}}。',
    [
      { id: 1, accept: ['value'], placeholder: '属性名' },
      { id: 2, accept: ['解包', '解引用', 'unwrap'], placeholder: '自动做什么' }
    ],
    'ref 在脚本中必须通过 .value 读写，在模板顶层会自动解包；对象用 reactive 则不需要 .value。数据变化后由响应式系统调度渲染函数重新执行，这就是数据驱动视图。'),

  f('q-11-3', '11', '11.3', 2,
    'watch 的 {{1}} 选项让回调在首次绑定时立即执行一次；onCleanup 注册的函数用于清理{{2}}次监听产生的副作用。',
    [
      { id: 1, accept: ['immediate'], placeholder: '选项名' },
      { id: 2, accept: ['上一', '上一次', '前一次', '前一次回调'], placeholder: '哪一次' }
    ],
    'immediate: true 适合初始化时就要拉取数据的场景；watch 的回调第三个参数 onCleanup 会在下次回调执行前或停止监听时调用，用来取消上一次的定时器或请求，避免竞态。'),

  f('q-14-1', '14', '14.1', 2,
    'createWeb{{1}} 基于真实路径，地址干净但部署时需要服务端回退到 index.html；createWeb{{2}} 带 # 号，不需要额外配置，适合静态托管与本地文件。',
    [
      { id: 1, accept: ['History', 'history'], placeholder: '模式名' },
      { id: 2, accept: ['Hash', 'hash'], placeholder: '模式名' }
    ],
    'History 模式路径美观、便于分享，但刷新子路径会 404，必须配置 fallback。Hash 模式的内容在 # 之后，浏览器不会发给服务器，因此纯静态也能正常工作。本项目离线版使用 hash 模式。'),

  f('q-15-1', '15', '15.1', 1,
    'Pinia 使用 define{{1}} 定义 store，第一个参数是全局唯一的 {{2}}，同时作为开发者工具中的名称。',
    [
      { id: 1, accept: ['Store', 'store'], placeholder: '函数名' },
      { id: 2, accept: ['id', '标识', 'ID'], placeholder: '参数含义' }
    ],
    'defineStore(id, setup) 返回 useXxxStore 函数。id 必须全局唯一，多个 store 不能重名。setup 形式与组件 script setup 类似，返回的 ref 就是 state，函数就是 action，computed 就是 getter。'),

  f('q-16-2', '16', '16.2', 2,
    'el-form-item 的 {{1}} 属性必须与 rules 中的字段名一致，校验才会生效；formRef.validate() 返回一个{{2}}，成功时 resolve 为 true。',
    [
      { id: 1, accept: ['prop'], placeholder: '属性名' },
      { id: 2, accept: ['Promise', 'promise', '承诺'], placeholder: '返回值类型' }
    ],
    'Element Plus 的表单校验由 form 的 rules 与每个 item 的 prop 关联。validate 不传回调时返回 Promise，校验失败 reject，因此提交前应 await 并 try/catch；也可以传回调拿到 valid 与错误字段。')
]