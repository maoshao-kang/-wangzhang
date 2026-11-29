// 模块 01：JavaScript 基础语法与数据类型（4 个知识点）
export default {
  moduleId: '1',
  moduleName: 'JavaScript 基础语法与数据类型',
  order: 1,
  builtin: true,
  summary: '变量声明、七种原始类型、类型转换与模板字符串，是写任何 JS 代码的起点。',
  points: [
    {
      id: '1.1',
      name: '变量声明：let、const 与 var',
      summary: 'var 是函数作用域且会提升，let / const 是块级作用域并带暂时性死区；默认 const，需要重新赋值时再用 let。',
      bullets: [
        'var 在函数或全局作用域内只有一份绑定，声明提升并初始化为 undefined，同一作用域可重复声明。',
        'let / const 属于块级作用域，声明前访问抛出 ReferenceError，这就是暂时性死区（TDZ）。',
        'const 必须在声明时初始化，绑定不可重新赋值，但对象和数组内部的内容仍然可以修改。',
        '工程约定：默认用 const，确实需要重新赋值才改用 let，不再使用 var。'
      ],
      pitfalls: [
        '循环中用 var 注册定时器或事件回调，所有回调共享同一个变量，最后都读到循环结束后的值。',
        '把 const 理解成「值完全不可变」：const 对象里的属性仍然能改，只是不能再指向新对象。',
        '在 if 块里用 let 声明，块外访问会直接报错，而不是 undefined。'
      ],
      snippet: `// var 共享一份绑定，let 每次迭代都是新绑定
for (var i = 0; i < 3; i++) {
  setTimeout(() => console.log('var:', i), 0);
}

for (let j = 0; j < 3; j++) {
  setTimeout(() => console.log('let:', j), 0);
}

try {
  console.log(k);
  let k = 1;
} catch (e) {
  console.log('捕获：', e.name);
}`,
      lang: 'js',
      examples: ['q-1-1']
    },
    {
      id: '1.2',
      name: '数据类型与类型判断',
      summary: '七种原始类型按值传递，其余都是对象；typeof 有 null 与 function 两个历史特例，精确判断用 Object.prototype.toString。',
      bullets: [
        '原始类型：undefined、null、boolean、number、string、symbol、bigint，不可变、按值传递。',
        '对象类型包括对象、数组、函数、日期、正则等，按引用传递。',
        'typeof null 返回 object、typeof 函数返回 function，是两个历史遗留特例。',
        'Object.prototype.toString.call(v) 读取内部类型标记，跨 iframe 也能可靠判断。'
      ],
      pitfalls: [
        'typeof 无法区分数组、日期、正则，它们都返回 object。',
        'NaN 的类型同样是 number，判断要用 Number.isNaN 或 Object.is。',
        'instanceof 比较的是当前环境的原型链，跨 iframe 会失效。'
      ],
      snippet: `function detectType(v) {
  if (v === null) return 'null';
  if (typeof v === 'function') return 'function';
  return Object.prototype.toString.call(v).slice(8, -1).toLowerCase();
}

console.log(detectType(null));
console.log(detectType([]));
console.log(detectType(new Date()));
console.log(detectType(/abc/));
console.log(detectType(NaN));
console.log(typeof (() => {}));`,
      lang: 'js',
      examples: ['q-1-2']
    },
    {
      id: '1.3',
      name: '类型转换与相等判断',
      summary: '加号遇字符串就拼接，减乘除会转数字；== 先做类型转换而 === 不做，NaN 与正负零要用 Object.is 判断。',
      bullets: [
        '显式转换常用 Number()、String()、Boolean() 与 parseInt / parseFloat。',
        '假值只有 false、0、-0、0n、空字符串、null、undefined、NaN，空数组与空对象都是真值。',
        '宽松相等 ==：null 只与 undefined 相等，布尔值转数字，字符串与数字比较时字符串转数字。',
        'Object.is 与 === 的差别只在 NaN 和正负零，判断这两个特殊值用 Object.is。'
      ],
      pitfalls: [
        'Number(“”) 是 0，Number(“12px”) 是 NaN，不要把两者混为一谈。',
        '[] == false 为 true：空数组先转成空字符串再转成 0。',
        'NaN === NaN 为 false，任何值与 NaN 比较都不相等。'
      ],
      snippet: `console.log(1 + '2');               // 数字转字符串，拼接
console.log('5' - 2);               // 字符串转数字
console.log(null == undefined);     // true：规定相等
console.log(null === undefined);    // false：类型不同
console.log([] == false);           // true：双方都转数字 0
console.log(Object.is(NaN, NaN));   // true
console.log(NaN === NaN);           // false
console.log(Object.is(0, -0));      // false
console.log(0 === -0);              // true`,
      lang: 'js',
      examples: ['q-1-3']
    },
    {
      id: '1.4',
      name: '字符串与模板字符串',
      summary: '模板字符串支持插值、换行与表达式；字符串方法都返回新字符串，replace 默认只替换第一个匹配。',
      bullets: [
        'slice 支持负数下标，substring 会把负数当 0；split / join 负责拆分与拼接。',
        'includes、startsWith、endsWith 做包含与前后缀判断。',
        'replace 只替换第一个匹配，全局替换要传带 g 的正则或改用 replaceAll。',
        'padStart / padEnd 常用于日期、编号与金额补齐位数。'
      ],
      pitfalls: [
        '字符串不可变，方法返回值必须接住，否则相当于什么都没做。',
        '取扩展名时用 lastIndexOf 定位最后一个点，比 split(‘.’) 更稳妥。',
        '模板字符串里的表达式会在每次执行时求值，复杂计算建议先算好再插值。'
      ],
      snippet: `const raw = '2026-11-28 08:30:00';
const [date, time] = raw.split(' ');
const [y, m, d] = date.split('-').map(Number);
const hm = time.split(':').slice(0, 2).join(':');

console.log(String(y) + '年' + String(m).padStart(2, '0') + '月' +
  String(d).padStart(2, '0') + '日 ' + hm);

const file = 'report.final.pdf';
console.log(file.slice(file.lastIndexOf('.') + 1));`,
      lang: 'js',
      examples: ['q-1-4']
    }
  ]
}