// 模块 05：对象、集合与内置对象（4 个知识点）
export default {
  moduleId: '5',
  moduleName: '对象、集合与内置对象',
  order: 5,
  builtin: true,
  summary: '对象的静态方法、解构展开、Map / Set 与 JSON 序列化，决定数据怎么存、怎么传、怎么复制。',
  points: [
    {
      id: '5.1',
      name: '对象操作与 Object 静态方法',
      summary: 'Object.keys / values / entries 取自身可枚举属性，assign 浅合并，freeze 冻结，defineProperty 定义特性。',
      bullets: [
        '判断自身属性用 Object.hasOwn，in 会沿原型链查找。',
        'Object.assign 后面的对象覆盖前面的同名属性，只合并第一层。',
        'Object.freeze 是浅冻结，嵌套对象仍可修改。',
        '计算属性名 [key] 让变量作为键名，封装配置对象时常用。'
      ],
      pitfalls: [
        '用 for...in 遍历对象会带上原型链属性，统计键值请用 Object.keys。',
        'freeze 后修改在非严格模式静默失败，容易误以为生效。',
        'delete 删不掉不可配置属性，也常用于数组会留下空洞。'
      ],
      snippet: `const defaults = { theme: 'light', fontSize: 14 };
const user = { fontSize: 16 };

const conf = Object.assign({}, defaults, user);
console.log(conf);

Object.freeze(conf);
conf.theme = 'dark';
console.log(conf.theme);
console.log(Object.isFrozen(conf));
console.log(Object.entries(conf));

const key = 'level';
const obj = { [key]: 3, name: '配置' };
console.log(obj);`,
      lang: 'js',
      examples: ['q-5-1']
    },
    {
      id: '5.2',
      name: '解构赋值与展开运算符',
      summary: '数组按下标、对象按属性名解构；展开运算符做浅拷贝与合并，嵌套对象仍然是共享引用。',
      bullets: [
        '解构支持默认值、重命名、嵌套和剩余，函数参数也可以直接解构。',
        '展开对象时后面的同名属性覆盖前面。',
        '展开只复制第一层，嵌套对象与数组仍是同一引用。',
        '剩余与展开语法相同，位置决定语义。'
      ],
      pitfalls: [
        '用展开做深拷贝，嵌套对象被两边同时修改。',
        '解构响应式对象后丢失响应式（Vue 中用 toRefs / storeToRefs）。',
        '重命名写法写反：{ name: userName } 中 userName 才是新变量。'
      ],
      snippet: `const res = { code: 0, data: { list: [{ id: 1, name: 'A' }], total: 1 } };
const { code, data: { list, total = 0 } } = res;

const first = { ...list[0], name: list[0].name + ' 同学' };
console.log(code, total, first);

const [a, ...restArr] = [1, 2, 3];
console.log(a, restArr);

const { name: userName = '匿名' } = list[0];
console.log(userName);`,
      lang: 'js',
      examples: ['q-5-2']
    },
    {
      id: '5.3',
      name: 'Map、Set 与 WeakMap',
      summary: 'Map 支持任意类型键并保持插入顺序，Set 天然去重，WeakMap 弱引用对象键，适合私有数据与缓存。',
      bullets: [
        'Map 常用 set / get / has / delete / clear，size 直接取数量。',
        'Set 存唯一值，可用 [...set] 去重，也支持并集、交集等集合运算。',
        'WeakMap 的键必须是对象且是弱引用，不能遍历，键被回收时自动释放。',
        '需要频繁增删或非字符串键时选 Map，而不是普通对象。'
      ],
      pitfalls: [
        '把对象当普通对象的键，会被转成 “[object Object]”。',
        'WeakMap 不能遍历、没有 size，选错结构会写不下去。',
        '用 Map 存大对象但从不 delete，内存同样会涨。'
      ],
      snippet: `const cache = new Map();
function fib(n) {
  if (n < 2) return n;
  if (cache.has(n)) return cache.get(n);
  const v = fib(n - 1) + fib(n - 2);
  cache.set(n, v);
  return v;
}
console.log(fib(30), cache.size);

const set = new Set([1, 2, 2, 3, 3]);
console.log([...set]);

const wm = new WeakMap();
const key = {};
wm.set(key, 'secret');
console.log(wm.get(key));
console.log(wm.has({}));`,
      lang: 'js',
      examples: ['q-5-3']
    },
    {
      id: '5.4',
      name: 'JSON 序列化与内置对象',
      summary: 'JSON.stringify / parse 会丢弃函数与 undefined，Date 变字符串；更完整的深拷贝用 structuredClone。',
      bullets: [
        'JSON 只支持字符串、数字、布尔、null、数组与对象，其余类型会被丢弃或降级。',
        'NaN 与 Infinity 序列化后变成 null，数组中的 undefined 也变成 null。',
        '循环引用会让 JSON.stringify 直接抛错。',
        'structuredClone 支持 Date、Map、Set 与循环引用，但不支持函数。'
      ],
      pitfalls: [
        '用 JSON 深拷贝 Date 后调用日期方法报错，因为它已经变成字符串。',
        'JSON.parse 解析脏数据会抛错，本地存储读取要 try / catch。',
        '把含函数的对象传给 structuredClone 会抛 DataCloneError。'
      ],
      snippet: `const src = {
  d: new Date('2026-11-28T08:30:00+08:00'),
  fn() {},
  u: undefined,
  n: NaN,
  arr: [1, undefined]
};

const copy = JSON.parse(JSON.stringify(src));
console.log(copy.d instanceof Date);
console.log('fn' in copy);
console.log('u' in copy);
console.log(copy.n);
console.log(copy.arr);

const c2 = structuredClone({ d: src.d, arr: [1, undefined] });
console.log(c2.d instanceof Date);
console.log(c2.arr);

console.log(Math.round(4.6), Math.max(1, 9, 3));
console.log(new Date(2026, 0, 15).getMonth());`,
      lang: 'js',
      examples: ['q-5-4']
    }
  ]
}