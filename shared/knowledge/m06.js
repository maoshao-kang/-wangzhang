// 模块 06：异步编程与事件循环（5 个知识点）
export default {
  moduleId: '6',
  moduleName: '异步编程与事件循环',
  order: 6,
  builtin: true,
  summary: '从回调到 Promise 再到 async/await，最后落到事件循环：微任务一定先于下一个宏任务。',
  points: [
    {
      id: '6.1',
      name: '回调函数与回调地狱',
      summary: '回调把函数交给另一个函数在合适的时机调用；多个依赖异步操作层层嵌套就是回调地狱。',
      bullets: [
        '同步回调如 forEach，异步回调如定时器、事件监听、请求完成。',
        '错误优先风格：回调第一个参数是错误对象。',
        '嵌套越深缩进越深，错误处理分散，流程难以复用。',
        'Promise 链与 async/await 把嵌套变成扁平的顺序代码。'
      ],
      pitfalls: [
        '忘记处理回调里的错误，异常被吞掉。',
        '在循环里直接使用 var 捕获回调变量。',
        '回调里抛出的异常不会被外层 try / catch 捕获（异步栈已断开）。'
      ],
      snippet: `function get(step, cb) {
  setTimeout(() => cb('结果' + step), 100);
}

get(1, (r1) => {
  get(2, (r2) => {
    get(3, (r3) => {
      console.log(r1, r2, r3);
    });
  });
});

setTimeout(() => console.log('三层嵌套至少耗时 300ms 左右'), 350);`,
      lang: 'js',
      examples: ['q-6-1']
    },
    {
      id: '6.2',
      name: 'Promise 的状态与链式调用',
      summary: 'Promise 有 pending / fulfilled / rejected 三种状态，状态只能变一次；then 返回新 Promise，错误沿链穿透到 catch。',
      bullets: [
        'then 注册成功与失败回调，回调的返回值会被自动包装成 Promise。',
        'catch 能接住链上任意一环的错误，then(res, rej) 只能处理当前这一环。',
        'finally 无论成功失败都执行且不改变结果。',
        '回调中抛出异常会自动变成 rejected。'
      ],
      pitfalls: [
        '忘记 return 链式调用中的 Promise，下一环拿不到结果。',
        '在 then 内部再嵌套 then，重新写出回调地狱。',
        '只写 then 不写 catch，错误会变成未处理的拒绝。'
      ],
      snippet: `Promise.resolve(1)
  .then(v => v + 1)
  .then(v => { throw new Error('出错了'); })
  .catch(e => {
    console.log('catch:', e.message);
    return 100;
  })
  .then(v => console.log('恢复后:', v))
  .finally(() => console.log('结束'));`,
      lang: 'js',
      examples: ['q-6-2']
    },
    {
      id: '6.3',
      name: 'Promise 组合：all、race、allSettled、any',
      summary: 'all 全成功或首个失败，allSettled 等全部结束，race 取最先结束，any 取第一个成功。',
      bullets: [
        'Promise.all 的失败是快速失败，之后的结果都不再返回。',
        'allSettled 返回每个任务的 status 与 value 或 reason，适合允许部分失败的批量操作。',
        'race 适合超时控制：超时 Promise 与请求 Promise 一起竞速。',
        'any 全部失败时抛出 AggregateError。'
      ],
      pitfalls: [
        '把互不依赖的请求逐个 await，实际变成串行，耗时是各段之和。',
        '用 all 做批量上传，一张图失败导致其余结果全丢。',
        'race 的败者不会被取消，只是结果被忽略。'
      ],
      snippet: `const ok = (v, t = 100) => new Promise(r => setTimeout(() => r(v), t));
const fail = (m, t = 50) => new Promise((_, j) => setTimeout(() => j(new Error(m)), t));

const tasks = [ok('A', 100), fail('B挂了', 50), ok('C', 150)];

Promise.all(tasks).catch(e => console.log('all 失败:', e.message));

Promise.allSettled(tasks).then(list => {
  console.log(list.map(x => x.status + ':' + (x.value ?? x.reason.message)));
});

const t0 = Date.now();
Promise.all([ok('x', 80), ok('y', 60)]).then(v => {
  console.log('并发结果', v, '耗时约', Date.now() - t0);
});`,
      lang: 'js',
      examples: ['q-6-3']
    },
    {
      id: '6.4',
      name: 'async 与 await',
      summary: 'async 函数总是返回 Promise，await 等待结果并在失败处抛出异常；await 暂停函数但不阻塞主线程。',
      bullets: [
        'return 的值被包装成 fulfilled，throw 的异常变成 rejected。',
        'await 失败时在 await 处抛出，用 try / catch 捕获，与同步代码一致。',
        '循环里逐个 await 是串行，需要并发时用 Promise.all。',
        'await 只能出现在 async 函数或模块顶层。'
      ],
      pitfalls: [
        '两个互不依赖的请求依次 await，白白增加耗时。',
        '在 forEach 回调里用 await，外层不会等待，循环提前结束。',
        '忘记 try / catch，页面出现未处理的 Promise 拒绝。'
      ],
      snippet: `const getUser = () => new Promise(r => setTimeout(() => r({ name: '张三' }), 50));
const getOrders = () => new Promise(r => setTimeout(() => r([{ id: 1 }, { id: 2 }]), 80));

async function main() {
  const t = Date.now();
  const [user, orders] = await Promise.all([getUser(), getOrders()]);
  console.log(user.name, orders.length, '耗时约', Date.now() - t);

  try {
    await Promise.reject(new Error('接口异常'));
  } catch (e) {
    console.log('捕获:', e.message);
  } finally {
    console.log('加载结束');
  }
}

main();`,
      lang: 'js',
      examples: ['q-6-4']
    },
    {
      id: '6.5',
      name: '事件循环：宏任务与微任务',
      summary: '同步代码执行完先清空所有微任务，再取一个宏任务，如此循环；setTimeout(fn, 0) 也要等微任务全部结束。',
      bullets: [
        '宏任务：整个 script、setTimeout、setInterval、I/O、UI 事件。',
        '微任务：Promise 的 then / catch / finally、queueMicrotask、MutationObserver。',
        'async 函数中 await 之前的代码同步执行，await 之后的代码进入微任务队列。',
        '每轮宏任务结束后都会清空微任务，新产生的微任务也要执行完。'
      ],
      pitfalls: [
        '以为 setTimeout(fn, 0) 会立即执行，实际上排在微任务之后。',
        '在微任务里不断产生新微任务，会饿死渲染与宏任务。',
        '把 Promise.resolve().then 当下一帧使用，时机与渲染无关。'
      ],
      snippet: `console.log('1');
setTimeout(() => console.log('2'), 0);

Promise.resolve().then(() => console.log('3'));

(async () => {
  console.log('4');
  await null;
  console.log('5');
})();

console.log('6');`,
      lang: 'js',
      examples: ['q-6-5']
    }
  ]
}