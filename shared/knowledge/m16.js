// 模块 16：网络请求与工程实践（3 个知识点）
export default {
  moduleId: '16',
  moduleName: '网络请求与工程实践',
  order: 16,
  builtin: true,
  summary: 'axios 实例与拦截器、Element Plus 表单校验，以及响应式与渲染层面的常见坑和优化手段。',
  points: [
    {
      id: '16.1',
      name: 'axios 封装与拦截器',
      summary: '创建 axios 实例统一 baseURL / timeout，请求拦截器注入 token，响应拦截器统一解包与处理 401。',
      bullets: [
        '响应拦截器返回 res.data，业务层不用每次写 .data。',
        '错误通过 Promise.reject 抛出，调用方仍可用 try / catch 捕获。',
        '并发请求用 Promise.all，重复请求可用 AbortController 取消。',
        '错误对象要区分网络错误、超时与 HTTP 状态码。'
      ],
      pitfalls: [
        '响应拦截器吞掉错误不 reject，调用方以为成功。',
        '401 在每个页面单独处理，重复代码且容易漏。',
        '上传大文件忘记设置超时与进度反馈。'
      ],
      snippet: `// 用 fetch 模拟带拦截器的请求模块（真实项目换成 axios.create）
const interceptors = {
  request: [(config) => {
    const token = 'demo-token';
    if (token) config.headers.Authorization = 'Bearer ' + token;
    return config;
  }],
  response: [
    (res) => res.data,
    (err) => {
      if (err.status === 401) console.log('统一跳转登录页');
      return Promise.reject(err);
    }
  ]
};

async function request(config) {
  let cfg = { ...config, headers: {} };
  for (const fn of interceptors.request) cfg = fn(cfg);

  if (cfg.url === '/users/1') {
    return interceptors.response[0]({ data: { name: '张三' }, status: 200 });
  }
  return interceptors.response[1]({ status: 401, message: '未授权' });
}

request({ url: '/users/1', method: 'get' })
  .then(user => console.log('用户:', user.name))
  .catch(e => console.log('失败:', e.message));

request({ url: '/orders', method: 'get' }).catch(e => console.log('失败码:', e.status));`,
      lang: 'js',
      examples: ['q-16-1']
    },
    {
      id: '16.2',
      name: 'Element Plus 组件库与表单校验',
      summary: 'el-form 通过 model 与 rules 驱动校验，el-form-item 的 prop 必须与 rules 的键一致，validate 返回 Promise。',
      bullets: [
        '全量引入简单但体积大，按需引入用 unplugin-vue-components 自动导入。',
        'prop 与 rules 键必须完全一致，否则规则不生效。',
        'trigger 控制触发时机，blur 表示失焦校验。',
        'validate 失败时 Promise reject，外层最好 try / catch。'
      ],
      pitfalls: [
        'prop 写错或漏写，表单看起来有规则却永远通过。',
        'await validate() 不接 catch，控制台出现未处理的拒绝。',
        '把 rules 写死成字符串而不是数组，校验规则不执行。'
      ],
      snippet: `// 模拟 el-form 的 model + rules + validate
const form = { name: '', age: 18 };
const rules = {
  name: [
    (v) => (v ? '' : '请输入姓名'),
    (v) => (v.length >= 2 && v.length <= 10 ? '' : '长度 2-10 个字符')
  ]
};

async function validate() {
  const errors = {};
  for (const [key, list] of Object.entries(rules)) {
    for (const rule of list) {
      const msg = rule(form[key]);
      if (msg) { errors[key] = msg; break; }
    }
  }
  if (Object.keys(errors).length) throw errors;
  return true;
}

form.name = '张';
validate().catch(e => console.log('校验失败:', e));

setTimeout(async () => {
  form.name = '张三';
  await validate();
  console.log('校验通过', form.name);
}, 80);`,
      lang: 'js',
      examples: ['q-16-2']
    },
    {
      id: '16.3',
      name: '常见坑与性能优化',
      summary: '响应式丢失、key 用下标、v-if 与 v-for 同级、直接改 props 是高频坑；优化先看渲染次数再加缓存。',
      bullets: [
        '解构 reactive 会丢失响应式；v-for 的 key 要用业务 id。',
        'v-if 不要与 v-for 写在同一元素上，用 template 包一层。',
        '大列表可用 v-memo、KeepAlive、路由懒加载、组件按需引入。',
        '用 shallowRef 保存不需要深层响应的大对象。'
      ],
      pitfalls: [
        '凭感觉加缓存，结果复杂度上升却没有性能收益。',
        '深层 watch 大对象，任何字段变化都触发回调。',
        '页面卡顿先怀疑框架，实际上是一次性渲染了几千条 DOM。'
      ],
      snippet: `// 用对比输出说明三个高频坑的后果
const list = [{ id: 'a', name: '第一项' }, { id: 'b', name: '第二项' }];

console.log('错误：key 用下标');
list.forEach((item, i) => console.log('  key=' + i, item.name));
list.splice(0, 1);
list.forEach((item, i) => console.log('  删除首项后 key=' + i, item.name, '→ 复用错位'));

console.log('正确：key 用业务 id');
['a', 'b'].forEach((id) => console.log('  key=' + id));

console.log('v-if 与 v-for 同级时，v-if 先执行拿不到 item');
console.log('正确写法：<template v-for> 包一层，内部再 v-if');

const props = { title: '旧标题' };
const bad = () => { props.title = '子组件直接改 props'; };
bad();
console.log('props 被篡改:', props.title, '→ 应基于 props 派生 computed 或本地 ref');`,
      lang: 'js',
      examples: ['q-16-3']
    }
  ]
}