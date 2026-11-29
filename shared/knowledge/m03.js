// 模块 03：函数与闭包（3 个知识点）
export default {
  moduleId: '3',
  moduleName: '函数与闭包',
  order: 3,
  builtin: true,
  summary: '函数的三种写法、参数处理与闭包，是理解 this、异步回调和组件逻辑复用的基础。',
  points: [
    {
      id: '3.1',
      name: '函数声明、函数表达式与箭头函数',
      summary: '函数声明会整体提升，函数表达式不提升；箭头函数没有自己的 this、arguments 与 prototype，不能 new。',
      bullets: [
        '函数声明在代码执行前整体提升，可以在定义之前调用。',
        '函数表达式赋给变量，只提升变量名，提前调用会抛 TypeError。',
        '箭头函数的 this 来自定义时所在的词法作用域，适合回调和需要保留外层 this 的场景。',
        '箭头函数返回对象字面量时必须加圆括号，否则花括号会被当成函数体。'
      ],
      pitfalls: [
        '把箭头函数当对象方法，this 不会指向该对象。',
        '在箭头函数里访问 arguments 会拿到外层的，而不是自己的参数列表。',
        '返回对象时漏写圆括号，得到 undefined。'
      ],
      snippet: `const obj = {
  name: 'Vue',
  arrow() {
    setTimeout(() => console.log('箭头:', this.name), 0);
  },
  normal() {
    setTimeout(function () {
      console.log('普通:', this?.name);
    }, 0);
  }
};

obj.arrow();
obj.normal();

const make = (a, b) => ({ sum: a + b });
console.log(make(1, 2));`,
      lang: 'js',
      examples: ['q-3-1']
    },
    {
      id: '3.2',
      name: '参数：默认值、剩余参数与 arguments',
      summary: '默认参数只在实参为 undefined 时生效，剩余参数把多余实参收集为真数组，arguments 是类数组且箭头函数没有。',
      bullets: [
        '默认参数只在传入 undefined 时启用，传 null 不会触发默认值。',
        '剩余参数 ...rest 必须是最后一个参数，得到的是真正的数组。',
        '对象参数按引用副本传递：函数内改属性会影响外部对象，重新赋值参数不会。',
        '函数 length 只统计第一个默认参数之前的形参个数。'
      ],
      pitfalls: [
        '以为传 null 会走默认值，结果拿到 null 参与计算。',
        '剩余参数之后继续写普通参数会直接语法报错。',
        '在箭头函数里使用 arguments，读到的是外层函数的。'
      ],
      snippet: `function sum(base = 0, ...nums) {
  return nums.reduce((acc, n) => acc + n, base);
}

console.log(sum(undefined, 1, 2, 3));
console.log(sum(10, 1, 2, 3));
console.log(sum.length);

function rename(user) {
  user.name = '李四';
}
const u = { name: '张三' };
rename(u);
console.log(u.name);`,
      lang: 'js',
      examples: ['q-3-2']
    },
    {
      id: '3.3',
      name: '闭包：原理、应用与内存问题',
      summary: '闭包是函数与其词法环境的组合；内层函数引用外层变量并在外部执行，这些变量就不会被回收。',
      bullets: [
        '形成闭包需要三个条件：函数嵌套、内层引用外层变量、内层函数在外层作用域之外被执行。',
        '典型用途：封装私有变量、计数器、缓存、防抖节流、柯里化、模块模式。',
        '风险是长期持有大对象造成内存泄漏，或者在循环中捕获同一个变量。',
        '需要释放时把引用置为 null，或让闭包所在作用域自然结束。'
      ],
      pitfalls: [
        '循环里用 var 捕获变量，所有闭包共享同一个绑定。',
        '闭包持有大数组或 DOM 引用却没有释放，页面越用越卡。',
        '用闭包改写 this，忘记保留调用上下文。'
      ],
      snippet: `function once(fn) {
  let done = false;
  let result;
  return function (...args) {
    if (!done) {
      done = true;
      result = fn.apply(this, args);
    }
    return result;
  };
}

const init = once((x) => {
  console.log('真正执行一次，参数', x);
  return x * 2;
});

console.log(init(5));
console.log(init(8));`,
      lang: 'js',
      examples: ['q-3-3']
    }
  ]
}