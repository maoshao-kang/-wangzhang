// 模块 08：Web API：DOM、事件与存储（3 个知识点）
export default {
  moduleId: '8',
  moduleName: 'Web API：DOM、事件与存储',
  order: 8,
  builtin: true,
  summary: 'DOM 查询与节点操作、事件流与委托、本地存储与地址参数，是页面与浏览器交互的入口。',
  points: [
    {
      id: '8.1',
      name: 'DOM 查询与节点操作',
      summary: 'querySelectorAll 返回静态 NodeList，innerHTML 有 XSS 风险，纯文本用 textContent，样式操作优先 classList。',
      bullets: [
        'querySelector / querySelectorAll 支持 CSS 选择器；getElementById 更快。',
        'children、parentElement、nextElementSibling 只包含元素节点。',
        '批量渲染常用 innerHTML，但拼接用户输入前必须转义。',
        'dataset 读写 data-* 属性，getBoundingClientRect 取位置尺寸。'
      ],
      pitfalls: [
        '把用户输入直接拼进 innerHTML，造成 XSS。',
        '用 childNodes 统计子元素，会把文本节点也算进去。',
        'querySelectorAll 是静态列表，文档更新后不会自动变化。'
      ],
      snippet: `// 沙箱没有真实 DOM，这里用对象模拟节点结构，演示同一套查询与属性访问逻辑
const el = {
  tag: 'li',
  attrs: { 'data-id': '1' },
  textContent: '苹果',
  classList: {
    list: [],
    add(c) { this.list.push(c); },
    contains(c) { return this.list.includes(c); }
  },
  get dataset() {
    return { id: this.attrs['data-id'] };
  }
};

const ul = { tag: 'ul', children: [el], firstElementChild: el };
console.log(ul.children.length);
ul.firstElementChild.classList.add('active');
console.log(ul.firstElementChild.classList.contains('active'));
console.log(ul.firstElementChild.dataset.id);
console.log(ul.firstElementChild.textContent);`,
      lang: 'js',
      examples: ['q-8-1']
    },
    {
      id: '8.2',
      name: '事件流与事件委托',
      summary: '事件经过捕获、目标、冒泡三个阶段；把监听器绑在父元素上利用冒泡统一处理子元素事件，就是事件委托。',
      bullets: [
        'addEventListener 第三个参数为 true 时在捕获阶段触发，默认是冒泡。',
        'stopPropagation 阻止继续传播，preventDefault 阻止默认行为，两者作用不同。',
        '事件委托让动态新增的子元素无需重新绑定。',
        'e.target 是实际点击的最深层元素，用 closest 找最近的父级目标。'
      ],
      pitfalls: [
        '直接读 e.target.dataset.id，点到子元素时拿到 undefined。',
        '用 stopPropagation 阻止冒泡，导致父级委托失效。',
        '滚动性能敏感场景没有使用 passive: true。'
      ],
      snippet: `// 用最小对象树模拟冒泡与事件委托，真实环境换成 document.querySelector
const span = { tag: 'span', parent: null };
const li = { tag: 'li', id: '2', name: '香蕉', parent: null, children: [span] };
const ul = { tag: 'ul', parent: null, children: [li] };
span.parent = li;
li.parent = ul;

function closest(node, tag) {
  while (node) {
    if (node.tag === tag) return node;
    node = node.parent;
  }
  return null;
}

// 委托给 ul 的监听器
function onUlClick(e) {
  const item = closest(e.target, 'li');
  if (!item) return;
  console.log('点击了', item.id, item.name);
}

onUlClick({ target: span });  // 点在 span 上，冒泡到 ul
onUlClick({ target: li });    // 点在 li 上`,
      lang: 'js',
      examples: ['q-8-2']
    },
    {
      id: '8.3',
      name: 'BOM 与本地存储',
      summary: 'location 管地址、history 管历史、navigator 读环境；localStorage 只能存字符串，读取必须 try / catch 兼容脏数据。',
      bullets: [
        'location.search 与 hash 常用于读取地址参数，URLSearchParams 解析查询串。',
        'localStorage 同源隔离、容量约 5MB；sessionStorage 关标签页即清空。',
        '对象要先 JSON.stringify 再存，读取时 JSON.parse(null) 返回 null。',
        'storage 事件可以让多个标签页同步状态。'
      ],
      pitfalls: [
        '直接存对象，实际存进去的是 “[object Object]”。',
        '读取时不 try / catch，一条脏数据让整页脚本崩溃。',
        '以为 localStorage 是异步的，大对象写入会阻塞主线程。'
      ],
      snippet: `// 沙箱禁用了真实 localStorage，用 Map 模拟同样的读写与容错
const store = new Map();
const storage = {
  setItem: (k, v) => store.set(k, String(v)),
  getItem: (k) => (store.has(k) ? store.get(k) : null)
};

const KEY = 'pref';
const save = (v) => storage.setItem(KEY, JSON.stringify(v));
const load = (def) => {
  try {
    return JSON.parse(storage.getItem(KEY)) ?? def;
  } catch {
    return def;
  }
};

save({ theme: 'dark', size: 14 });
console.log(load({}));

storage.setItem(KEY, '{坏数据');
console.log(load({ theme: 'light' }));

const qs = '?page=2&tag=vue';
console.log([...new URLSearchParams(qs).entries()]);`,
      lang: 'js',
      examples: ['q-8-3']
    }
  ]
}