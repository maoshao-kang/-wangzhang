// 模块 07：ES6 进阶：迭代器、模块化与拷贝（4 个知识点）
export default {
  moduleId: '7',
  moduleName: 'ES6 进阶：迭代器、模块化与拷贝',
  order: 7,
  builtin: true,
  summary: '迭代协议让自定义结构支持 for...of，生成器表达惰性序列，模块化组织代码，深浅拷贝决定数据是否独立。',
  points: [
    {
      id: '7.1',
      name: '迭代器与可迭代协议',
      summary: '实现 Symbol.iterator 的对象可迭代，for...of、展开、解构、Array.from 都依赖它。',
      bullets: [
        'Symbol.iterator 调用后返回迭代器，迭代器的 next() 返回 { value, done }。',
        '数组、字符串、Map、Set、arguments、NodeList 都是可迭代对象，普通对象不是。',
        '每次遍历都会重新调用 Symbol.iterator，因此迭代器应每次返回新状态。',
        '给普通对象补上 Symbol.iterator，就能让它支持 for...of 与展开。'
      ],
      pitfalls: [
        '把游标写在对象属性上，第二次遍历会从末尾开始。',
        '自定义迭代器忘记返回 done: true，导致死循环。',
        '以为普通对象可以直接 for...of，实际会抛 TypeError。'
      ],
      snippet: `const range = {
  from: 1,
  to: 5,
  [Symbol.iterator]() {
    let cur = this.from;
    const to = this.to;
    return {
      next: () => cur <= to
        ? { value: cur++, done: false }
        : { value: undefined, done: true }
    };
  }
};

console.log([...range]);
console.log(Array.from(range));
for (const n of range) console.log('of:', n);`,
      lang: 'js',
      examples: ['q-7-1']
    },
    {
      id: '7.2',
      name: '生成器函数',
      summary: 'function* 调用后返回迭代器，next() 执行到下一个 yield 暂停；next 的参数会成为上一个 yield 的返回值。',
      bullets: [
        '调用生成器不会立即执行函数体，第一次 next 才开始执行。',
        'yield 暂停并返回值，next 传入的参数作为上一个 yield 表达式的结果。',
        'yield* 把迭代委托给另一个可迭代对象。',
        '适合惰性序列、无限序列、状态机与复杂遍历流程。'
      ],
      pitfalls: [
        '生成器不能用箭头函数定义，也不能用 new 调用。',
        '第一次 next 传入的参数没有上一个 yield 接收，会被忽略。',
        '生成器被消费完后继续 next，value 都是 undefined。'
      ],
      snippet: `function* idGen(start = 1) {
  let i = start;
  while (true) {
    const step = yield i;
    i = step ?? i + 1;
  }
}

const g = idGen(100);
console.log(g.next().value);
console.log(g.next().value);
console.log(g.next(10).value);

function* fib() {
  let [a, b] = [0, 1];
  while (true) {
    yield a;
    [a, b] = [b, a + b];
  }
}
const it = fib();
console.log([it.next().value, it.next().value, it.next().value, it.next().value]);`,
      lang: 'js',
      examples: ['q-7-2']
    },
    {
      id: '7.3',
      name: '模块化：export 与 import',
      summary: 'ES Module 一个文件一个模块，导出分命名与默认，import 是静态提升的只读绑定，动态加载用 import()。',
      bullets: [
        '一个模块可以有多个命名导出，但只能有一个默认导出，两者可混用。',
        '导入时用 as 重命名，避免与本地变量冲突。',
        'import 是静态的并被提升，导入的绑定只读，不能重新赋值。',
        '按条件或运行时加载用 import()，它返回 Promise。'
      ],
      pitfalls: [
        '同时混用 CommonJS 与 ESM，导致循环依赖或运行时错误。',
        '试图修改导入的绑定，直接报错。',
        '在普通 script 标签里使用 import，忘记加 type="module"。'
      ],
      snippet: `// 真实项目里这是两个文件：
// utils.js  -> export const sum = ...; export default function log() {}
// main.js   -> import log, { sum as add } from './utils.js'

// 沙箱内用对象模拟模块命名空间，便于直接运行
const utils = {
  sum: (a, b) => a + b,
  default: (msg) => console.log('[log]', msg)
};

const add = utils.sum;
utils.default(add(1, 2));

Promise.resolve({ default: (m) => console.log('[log]', m) })
  .then(m => m.default('动态加载'));`,
      lang: 'js',
      examples: ['q-7-3']
    },
    {
      id: '7.4',
      name: '深浅拷贝与 structuredClone',
      summary: '赋值只复制引用，浅拷贝复制第一层，深拷贝递归复制所有层级；structuredClone 支持循环引用但不支持函数。',
      bullets: [
        '浅拷贝常见方式：展开运算符、Object.assign、数组 slice / concat。',
        'JSON 深拷贝会丢失函数、undefined、Date 类型，数组中的 undefined 变 null。',
        '手写递归深拷贝要用 WeakMap 处理循环引用。',
        'structuredClone 支持 Date、Map、Set、RegExp 与循环引用，不支持函数与自定义原型。'
      ],
      pitfalls: [
        '用展开做深拷贝，嵌套对象被两边共享。',
        'JSON 深拷贝后日期失去方法，业务里非常常见。',
        '深拷贝含函数的配置对象直接抛错。'
      ],
      snippet: `function deepClone(obj, map = new WeakMap()) {
  if (obj === null || typeof obj !== 'object') return obj;
  if (map.has(obj)) return map.get(obj);

  const out = Array.isArray(obj) ? [] : Object.create(Object.getPrototypeOf(obj));
  map.set(obj, out);

  for (const key of Reflect.ownKeys(obj)) {
    out[key] = deepClone(obj[key], map);
  }
  return out;
}

const a = { list: [1, { x: 2 }], d: new Date() };
a.self = a;

const b = deepClone(a);
console.log(b.self === b);
console.log(b.list[1] !== a.list[1]);
console.log(b.d instanceof Date);

const shallow = { ...a };
console.log(shallow.list === a.list);`,
      lang: 'js',
      examples: ['q-7-4']
    }
  ]
}