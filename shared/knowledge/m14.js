// 模块 14：路由 Vue Router（3 个知识点）
export default {
  moduleId: '14',
  moduleName: '路由 Vue Router',
  order: 14,
  builtin: true,
  summary: '创建路由、动态参数与编程式导航、全局守卫与懒加载，是单页应用页面组织的核心。',
  points: [
    {
      id: '14.1',
      name: '路由安装与基本配置',
      summary: 'createRouter 创建实例，createWebHistory 地址干净但需服务端回退，hash 模式无需配置。',
      bullets: [
        'routes 每项包含 path、component、name、meta、children。',
        'RouterView 是渲染出口，RouterLink 生成导航链接。',
        'main.js 中 app.use(router) 安装插件。',
        '懒加载组件用 () => import(...)，首屏只下载当前页面代码。'
      ],
      pitfalls: [
        '使用 history 模式却未配置服务端回退，刷新子路径 404。',
        '忘记 app.use(router)，RouterView 不渲染。',
        '路由 path 写错或重复，导航到错误组件。'
      ],
      snippet: `// 沙箱内用最小实现模拟路由表匹配（真实项目用 vue-router 的 createRouter）
const routes = [
  { path: '/', name: 'home', component: 'Home' },
  { path: '/about', name: 'about', component: 'About' },
  { path: '/user/:id', name: 'user', component: 'User' }
];

function match(path) {
  const segs = path.split('/').filter(Boolean);
  for (const r of routes) {
    const rsegs = r.path.split('/').filter(Boolean);
    if (!r.path.includes(':') && r.path !== path) continue;
    if (rsegs.length === segs.length) {
      const params = {};
      let ok = true;
      rsegs.forEach((s, i) => {
        if (s.startsWith(':')) params[s.slice(1)] = segs[i];
        else if (s !== segs[i]) ok = false;
      });
      if (ok) return { name: r.name, component: r.component, params };
    }
  }
  return null;
}

console.log(match('/'));
console.log(match('/about'));
console.log(match('/user/3'));
console.log('history 模式需要服务端把子路径回退到 index.html');`,
      lang: 'js',
      examples: ['q-14-1']
    },
    {
      id: '14.2',
      name: '声明式导航、编程式导航与动态路由',
      summary: 'RouterLink 声明式跳转，useRouter 的 push / replace 编程式跳转；params 属于路径，query 不影响路由匹配。',
      bullets: [
        'push 新增历史记录，replace 替换当前记录，back / go 控制历史。',
        'query 拼在问号后，适合分页、筛选；params 对应 /user/:id。',
        '动态路由用 useRoute().params 读取，配置 props: true 可直接作 props。',
        '命名路由配合对象形式跳转更稳，路径调整时不用改代码。'
      ],
      pitfalls: [
        'params 永远是字符串，直接做数字运算会出错。',
        'push 只传 params 不传 name 或 path，路由无法解析。',
        '刷新后 params 丢失，通常是用了不匹配的路径写法。'
      ],
      snippet: `// 模拟 useRouter().push 与 useRoute()
const historyStack = [];
function push(location) {
  historyStack.push(location);
  return buildPath(location);
}

function buildPath({ name, params = {}, query = {} }) {
  let path = name === 'user' ? '/user/' + params.id : '/' + name;
  const qs = new URLSearchParams(query).toString();
  return qs ? path + '?' + qs : path;
}

const path = push({ name: 'user', params: { id: 3 }, query: { page: 2 } });
console.log('跳转地址:', path);
console.log('历史记录数:', historyStack.length);

const route = { params: { id: '3' }, query: { page: '2' } };
console.log('读取 params.id:', route.params.id, typeof route.params.id);
console.log('读取 query.page:', route.query.page ?? 1);`,
      lang: 'js',
      examples: ['q-14-2']
    },
    {
      id: '14.3',
      name: '路由守卫与懒加载',
      summary: 'beforeEach 在每次导航前执行，返回 false 取消、返回路由对象重定向；权限写进 meta 统一判断。',
      bullets: [
        '全局前置守卫 router.beforeEach 接收 to 与 from。',
        'Vue Router 4 支持返回值式写法，不需要调用 next。',
        'meta.requiresAuth 标记需要登录的页面，守卫统一校验。',
        '组件内守卫 onBeforeRouteLeave 适合离开前确认。'
      ],
      pitfalls: [
        '在守卫里做耗时请求，拖慢所有导航。',
        '重定向时忘记把原地址放进 query，登录后回不到原页面。',
        'beforeEach 中既返回值又调用 next，行为冲突。'
      ],
      snippet: `// 模拟全局前置守卫 + 重定向
let token = null;

const routes = [
  { path: '/order', meta: { requiresAuth: true } },
  { path: '/login', meta: {} },
  { path: '/', meta: {} }
];

function beforeEach(to) {
  if (to.meta?.requiresAuth && !token) {
    return { path: '/login', query: { redirect: to.fullPath } };
  }
  return true;
}

const target = { path: '/order', fullPath: '/order', meta: { requiresAuth: true } };
console.log('未登录访问:', beforeEach(target));

token = 'demo-token';
console.log('登录后访问:', beforeEach(target));

const loginQuery = { redirect: '/order' };
console.log('登录成功回跳:', loginQuery.redirect);`,
      lang: 'js',
      examples: ['q-14-3']
    }
  ]
}