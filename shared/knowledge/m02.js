// 模块 02：运算符与流程控制（3 个知识点）
export default {
  moduleId: '2',
  moduleName: '运算符与流程控制',
  order: 2,
  builtin: true,
  summary: '短路运算、空值合并、可选链与三大数组方法，是日常业务代码里出现频率最高的语法。',
  points: [
    {
      id: '2.1',
      name: '逻辑短路、空值合并与可选链',
      summary: '&& / || 返回操作数本身而不是布尔值，?? 只在 null / undefined 时兜底，?. 让深层访问短路不报错。',
      bullets: [
        'a && b 在 a 为假值时返回 a，否则返回 b；a || b 在 a 为真值时返回 a，否则返回 b。',
        '?? 只在左侧为 null 或 undefined 时取右侧，能保留 0、空字符串和 false。',
        '可选链 ?. 在中间某一环为 null / undefined 时直接返回 undefined。',
        '?? 不能与 ||、&& 直接混用而不加括号，否则是语法错误。'
      ],
      pitfalls: [
        '年龄、数量、开关状态用 || 设默认值，会把 0 和 false 错误地替换掉。',
        '可选链只防 null / undefined，访问不存在的普通属性仍然得到 undefined，不会报错。',
        '把可选链写在赋值左侧是无效写法。'
      ],
      snippet: `const res = { data: { user: { name: '张三', age: 0, tags: null } } };

const name = res?.data?.user?.name ?? '匿名';
const age = res.data.user.age ?? 18;
const tags = res.data.user.tags || ['新用户'];

console.log(name, age, tags.length);
console.log(0 || '默认值');
console.log(0 ?? '默认值');
console.log(res?.data?.list?.[0]?.id);`,
      lang: 'js',
      examples: ['q-2-1']
    },
    {
      id: '2.2',
      name: '分支与循环：for、for...in、for...of',
      summary: 'for...in 遍历键名（含原型链可枚举属性），for...of 按迭代器遍历值；遍历对象更推荐 Object.keys / values / entries。',
      bullets: [
        'for 适合次数已知的循环，while 与 do...while 适合条件驱动；break / continue 控制流程。',
        'for...in 拿到字符串形式的键名，用于数组时还可能读到自定义属性。',
        'for...of 依赖迭代协议，适用于数组、字符串、Map、Set、arguments、NodeList，不能直接遍历普通对象。',
        '同时需要索引和值时，用 entries() 配合 for...of 解构。'
      ],
      pitfalls: [
        '用 for...in 遍历数组，会遍历到原型链上可枚举的属性，顺序也不保证。',
        '普通对象没有 Symbol.iterator，直接 for...of 会抛 TypeError。',
        '循环里 await 会串行执行，耗时叠加，需要并发时用 Promise.all。'
      ],
      snippet: `const arr = ['a', 'b', 'c'];
arr.extra = 'x';

for (const k in arr) console.log('in 键:', k);
for (const v of arr) console.log('of 值:', v);

console.log(Object.keys(arr));

for (const [i, v] of arr.entries()) {
  console.log('entries:', i, v);
}`,
      lang: 'js',
      examples: ['q-2-2']
    },
    {
      id: '2.3',
      name: '数组核心方法：map、filter、reduce',
      summary: 'map 等长映射、filter 条件筛选、reduce 累积为单值；这些方法都不改变原数组，sort 默认按字符串排序。',
      bullets: [
        'map / filter / reduce / find / some / every / forEach 都不修改原数组。',
        '会改变原数组的方法：push、pop、shift、unshift、splice、sort、reverse、fill。',
        '返回新数组的方法：slice、concat、flat、flatMap。',
        'reduce 的第二个参数是累加初值，不传会在空数组上报错。'
      ],
      pitfalls: [
        'sort 不传比较函数会按字符串排序，10 会排在 9 前面。',
        'forEach 没有返回值，想得到新数组要用 map。',
        '在 reduce 里直接修改外部变量，可读性差；优先返回新累积值。'
      ],
      snippet: `const orders = [
  { id: 1, goods: '图书', price: 45, paid: true },
  { id: 2, goods: '键盘', price: 199, paid: false },
  { id: 3, goods: '图书', price: 58, paid: true }
];

const paid = orders.filter(o => o.paid);
const total = paid.reduce((sum, o) => sum + o.price, 0);
const byGoods = orders.reduce((acc, o) => {
  (acc[o.goods] ??= []).push(o.price);
  return acc;
}, {});

console.log(paid.length, total);
console.log(JSON.stringify(byGoods));
console.log([10, 9, 1].sort());
console.log([10, 9, 1].sort((a, b) => a - b));`,
      lang: 'js',
      examples: ['q-2-3']
    }
  ]
}