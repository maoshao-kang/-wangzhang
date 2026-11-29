// 模块 09：常见手写题与性能优化（2 个知识点）
export default {
  moduleId: '9',
  moduleName: '常见手写题与性能优化',
  order: 9,
  builtin: true,
  summary: '防抖与节流控制执行频率，手写 Promise.all 理解并发等待与结果顺序。',
  points: [
    {
      id: '9.1',
      name: '防抖与节流',
      summary: '防抖在停止触发 delay 毫秒后执行一次，节流在固定间隔内最多执行一次；两者都要保留 this 与参数。',
      bullets: [
        '防抖适合搜索联想、输入校验、窗口缩放结束后的处理。',
        '节流适合滚动加载、拖拽、高频点击。',
        '防抖可加立即执行选项，节流分首执行与尾执行策略。',
        '组件卸载前要取消定时器，避免操作已销毁的 DOM。'
      ],
      pitfalls: [
        '在返回的函数里直接调用 fn()，丢失了 this。',
        '防抖不保存参数，最后一次调用的参数丢失。',
        '节流实现只记录最后一次时间，导致尾部调用被丢掉。'
      ],
      snippet: `function debounce(fn, delay = 300) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

function throttle(fn, wait = 100) {
  let last = 0;
  return function (...args) {
    const now = Date.now();
    if (now - last >= wait) {
      last = now;
      fn.apply(this, args);
    }
  };
}

const d = debounce((n) => console.log('debounce', n), 100);
const t = throttle((n) => console.log('throttle', n), 100);

for (let i = 0; i < 5; i++) {
  d(i);
  t(i);
}
setTimeout(() => console.log('约 150ms 后检查：debounce 只执行最后一次'), 160);`,
      lang: 'js',
      examples: ['q-9-1']
    },
    {
      id: '9.2',
      name: '手写 Promise.all',
      summary: 'Promise.all 全成功按原顺序返回结果数组，任一失败立即失败，空数组立即 resolve。',
      bullets: [
        '用 Promise.resolve 包装非 Promise 值。',
        '用下标保存结果，保证返回顺序与传入顺序一致。',
        '用计数器判断是否全部完成。',
        '任一任务失败时直接 reject，不必等待其余任务。'
      ],
      pitfalls: [
        '用 push 收集结果，顺序会变成完成顺序。',
        '空数组没有处理，永远 pending。',
        '失败时还在等待其他任务，导致调用方迟迟拿不到错误。'
      ],
      snippet: `function myAll(iterable) {
  const ps = Array.from(iterable);
  return new Promise((resolve, reject) => {
    const result = [];
    let count = 0;
    if (ps.length === 0) return resolve([]);

    ps.forEach((p, i) => {
      Promise.resolve(p).then(
        (value) => {
          result[i] = value;
          if (++count === ps.length) resolve(result);
        },
        reject
      );
    });
  });
}

myAll([Promise.resolve(1), 2, new Promise(r => setTimeout(() => r(3), 50))])
  .then(v => console.log(v));

myAll([]).then(v => console.log('空数组:', v));

myAll([Promise.resolve('ok'), Promise.reject(new Error('失败'))])
  .catch(e => console.log('快速失败:', e.message));`,
      lang: 'js',
      examples: ['q-9-2']
    }
  ]
}