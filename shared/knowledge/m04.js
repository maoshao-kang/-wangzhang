// 模块 04：作用域、this 与面向对象（4 个知识点）
export default {
  moduleId: '4',
  moduleName: '作用域、this 与面向对象',
  order: 4,
  builtin: true,
  summary: '作用域链、四种 this 绑定、原型链与 class，是 JS 面向对象与面试的高频核心。',
  points: [
    {
      id: '4.1',
      name: '作用域链与变量提升',
      summary: '变量查找沿作用域链由内向外；var 与函数声明会提升，let / const 也会提升但处于暂时性死区。',
      bullets: [
        '作用域分全局、函数、块级三种，内层能访问外层，外层不能访问内层。',
        'var 提升后初始化为 undefined；函数声明整体提升，可以提前调用。',
        'let / const 提升但不初始化，声明前访问抛 ReferenceError（TDZ）。',
        '函数表达式只提升变量名，值为 undefined，提前调用会抛 TypeError。'
      ],
      pitfalls: [
        '在 let 声明前访问同名变量，报错而不是 undefined。',
        '在函数内部不使用 var / let 直接赋值，非严格模式会创建全局变量。',
        '块级作用域里的函数声明在不同环境表现不同，优先用具名常量保存。'
      ],
      snippet: `console.log(a);
var a = 1;

try {
  console.log(b);
  let b = 2;
} catch (e) {
  console.log('捕获：', e.name);
}

foo();
function foo() { console.log('hoisted'); }

try {
  bar();
} catch (e) {
  console.log('捕获：', e.name);
}
var bar = () => console.log('bar');`,
      lang: 'js',
      examples: ['q-4-1']
    },
    {
      id: '4.2',
      name: 'this 指向与 call、apply、bind',
      summary: 'this 在运行时确定：默认绑定、隐式绑定、显式绑定、new 绑定，优先级 new > 显式 > 隐式 > 默认。',
      bullets: [
        '独立调用在严格模式下 this 为 undefined；obj.fn() 指向 obj。',
        'call 与 apply 立即执行，区别只是参数形式：call 逐个传，apply 传数组。',
        'bind 不执行，返回固定了 this 和部分参数的新函数。',
        '箭头函数不参与四种绑定，this 在定义时固定为外层作用域。'
      ],
      pitfalls: [
        '方法被解构赋值或作为回调传递后，this 丢失。',
        '用箭头函数写对象方法，this 不会指向对象。',
        'bind 之后再用 call 改 this 无效。'
      ],
      snippet: `const person = {
  name: '李四',
  intro(greet) { return greet + '，我是' + this.name; }
};
const other = { name: '王五' };

console.log(person.intro.call(other, '你好'));
console.log(person.intro.apply(other, ['早上好']));

const bound = person.intro.bind(other, '嗨');
console.log(bound());

const lost = person.intro;
console.log(lost('喂'));`,
      lang: 'js',
      examples: ['q-4-2']
    },
    {
      id: '4.3',
      name: '原型、原型链与 new 的过程',
      summary: '访问属性先查自身再沿原型链向上；new 做了四步：建空对象、挂原型、以它为 this 执行、返回对象或新对象。',
      bullets: [
        '每个对象都有内部原型，可通过 Object.getPrototypeOf 或 __proto__ 访问。',
        '函数额外拥有 prototype 属性，new 出来的实例的原型指向它。',
        'new 的四步：创建空对象、原型指向构造函数 prototype、以它为 this 执行、按返回值决定结果。',
        'instanceof 检查构造函数的 prototype 是否出现在对象的原型链上。'
      ],
      pitfalls: [
        '修改实例属性不会影响原型，修改原型会影响所有实例。',
        '构造函数显式返回对象会替换掉新实例，返回原始值则被忽略。',
        '用 __proto__ 直接改原型有性能与兼容风险，优先 Object.create。'
      ],
      snippet: `function Person(name) {
  this.name = name;
}
Person.prototype.say = function () {
  return 'hi ' + this.name;
};

function myNew(Fn, ...args) {
  const obj = Object.create(Fn.prototype);
  const ret = Fn.apply(obj, args);
  return ret && (typeof ret === 'object' || typeof ret === 'function') ? ret : obj;
}

const p = myNew(Person, '张三');
console.log(p.say());
console.log(p instanceof Person);
console.log(Object.getPrototypeOf(p) === Person.prototype);`,
      lang: 'js',
      examples: ['q-4-3']
    },
    {
      id: '4.4',
      name: 'class 语法与继承',
      summary: 'class 是原型继承的语法糖：必须 new 调用、方法不可枚举、静态成员属于类本身、私有字段用 # 声明。',
      bullets: [
        'constructor 里写实例属性，普通方法写在 prototype 上，static 修饰的属于类本身。',
        'extends 同时继承实例方法与静态方法，子类必须先 super() 才能使用 this。',
        'super.method() 调用父类原型方法，super() 调用父类构造函数。',
        '私有字段 #name 只能在类内部访问，外部读取会报语法错误。'
      ],
      pitfalls: [
        '子类构造器中先使用 this 再调用 super()，直接报错。',
        'class 方法内部的 this 在作为回调传递时会丢失。',
        '静态方法里的 this 指向调用它的类，不是父类。'
      ],
      snippet: `class Animal {
  #secret = 'gene';
  constructor(name) { this.name = name; }
  speak() { return this.name + ' 发出声音'; }
  static create(name) { return new this(name); }
  reveal() { return this.#secret; }
}

class Dog extends Animal {
  constructor(name, breed) {
    super(name);
    this.breed = breed;
  }
  speak() { return super.speak() + '，品种 ' + this.breed; }
}

const d = Dog.create('旺财');
d.breed = '柯基';
console.log(d.speak());
console.log(d.reveal());
console.log(d instanceof Animal);`,
      lang: 'js',
      examples: ['q-4-4']
    }
  ]
}