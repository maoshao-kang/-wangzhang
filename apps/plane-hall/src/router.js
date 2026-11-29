import { createRouter, createWebHashHistory } from 'vue-router'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('./views/HomeView.vue'), meta: { title: '星码实验室' } },
    { path: '/plane', name: 'plane', component: () => import('./views/PlaneView.vue'), meta: { title: '3D 飞机大战' } },
    { path: '/hall', name: 'hall', component: () => import('./views/HallView.vue'), meta: { title: '3D 知识展厅' } },
    { path: '/bank', name: 'bank', component: () => import('./views/BankView.vue'), meta: { title: '题库工坊' } },
    { path: '/runner', name: 'runner', component: () => import('./views/RunnerView.vue'), meta: { title: '重力跑酷' } },
    { path: '/island', name: 'island', component: () => import('./views/IslandView.vue'), meta: { title: '超级AI · 知识冒险岛' } },
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ],
  scrollBehavior: () => ({ top: 0 })
})

router.afterEach((to) => {
  document.title = `${to.meta?.title || '星码实验室'} · AI 学习游戏平台`
})

export default router