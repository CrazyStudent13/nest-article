import { createWebHistory, createRouter, RouteRecordRaw } from 'vue-router';

/* Layout */
import Layout from '@/layout/index.vue';

/**
 * Note: 路由配置项
 *
 * hidden: true                     // 当设置 true 的时候该路由不会再侧边栏出现 如401，login等页面，或者如一些编辑页面/edit/1
 * alwaysShow: true                 // 当你一个路由下面的 children 声明的路由大于1个时，自动会变成嵌套的模式--如组件页面
 *                                  // 只有一个时，会将那个子路由当做根路由显示在侧边栏--如引导页面
 *                                  // 若你想不管路由下面的 children 声明的个数都显示你的根路由
 *                                  // 你可以设置 alwaysShow: true，这样它就会忽略之前定义的规则，一直显示根路由
 * redirect: noRedirect             // 当设置 noRedirect 的时候该路由在面包屑导航中不可被点击
 * name:'router-name'               // 设定路由的名字，一定要填写不然使用<keep-alive>时会出现各种问题
 * query: '{"id": 1, "name": "ry"}' // 访问路由的默认传递参数
 * roles: ['admin', 'common']       // 访问路由的角色权限
 * permissions: ['a:a:a', 'b:b:b']  // 访问路由的菜单权限
 * meta : {
    noCache: true                   // 如果设置为true，则不会被 <keep-alive> 缓存(默认 false)
    title: 'title'                  // 设置该路由在侧边栏和面包屑中展示的名字
    icon: 'svg-name'                // 设置该路由的图标，对应路径src/assets/icons/svg
    breadcrumb: false               // 如果设置为false，则不会在breadcrumb面包屑中显示
    activeMenu: '/system/user'      // 当路由设置了该属性，则会高亮相对应的侧边栏。
  }
 */

// 扩展路由元信息类型（导出供 SidebarItem/permission 等消费）
export interface AppRouteMeta {
  title?: string;
  icon?: string;
  noCache?: boolean;
  breadcrumb?: boolean;
  activeMenu?: string;
  affix?: boolean;
  /** 内链路由目标地址（iframe 承载，InnerLink/TagsView 判定用） */
  link?: string;
}

// vue-router 官方 meta 扩展机制：让 RouteMeta 与 AppRouteMeta 字段对齐（自身索引签名保留），
// 路由对象直传 TagView 形参（TagsView/useTab）与 RouteRecordRaw→AppRouteRecordRaw（permission）不再报"无公共属性"
declare module 'vue-router' {
  interface RouteMeta extends AppRouteMeta {}
}

// 扩展路由记录类型（导出供 SidebarItem/permission 等消费）。
// 必须用分布式条件类型而非 interface + Omit：RouteRecordRaw 是多成员联合（SingleView/Redirect/...），
// 非分发的 Omit 会把各成员 redirect 形状混合成含 path?: unknown 的怪类型，连自身赋值都过不了
export type AppRouteRecordRaw<T extends RouteRecordRaw = RouteRecordRaw> = T extends RouteRecordRaw
  ? Omit<T, 'meta' | 'children'> & {
      hidden?: boolean;
      permissions?: string[];
      alwaysShow?: boolean;
      /** 菜单默认查询参数（JSON 字符串，resolvePath/TopNav 解析后并入跳转） */
      query?: string;
      /** 顶栏模式运行时回填的父级路径（TopNav childrenMenus 写入） */
      parentPath?: string;
      meta?: AppRouteMeta;
      // 不用 AppRouteRecordRaw[] 递归：vue-router 的 children 成员联合与 Omit 交叉在深度递归下
      // 组合爆炸不可判定（Redirect 成员的 props?: never 反向污染匹配），children 元素结构交给运行时
      children?: any[];
    }
  : never;

// 公共路由
export const constantRoutes: AppRouteRecordRaw[] = [
  {
    path: '/redirect',
    component: Layout,
    hidden: true,
    children: [
      {
        path: '/redirect/:path(.*)',
        component: () => import('@/views/redirect/index.vue')
      }
    ]
  },
  {
    path: '/login',
    component: () => import('@/views/login.vue'),
    hidden: true
  },
  {
    path: '/post/article-editor',
    component: () => import('@/views/post/article/editor.vue'),
    hidden: true,
    permissions: ['post:article:edit', 'post:article:add'],
    meta: { title: '文章编辑器' }
  },
  {
    path: '/:pathMatch(.*)*',
    component: () => import('@/views/error/404.vue'),
    hidden: true
  },
  {
    path: '/401',
    component: () => import('@/views/error/401.vue'),
    hidden: true
  },
  {
    path: '',
    component: Layout,
    redirect: '/index',
    children: [
      {
        path: '/index',
        component: () => import('@/views/index.vue'),
        name: 'Index',
        meta: { title: '工作区', icon: 'dashboard', affix: true }
      }
    ]
  },
  {
    path: '/user',
    component: Layout,
    hidden: true,
    redirect: 'noredirect',
    children: [
      {
        path: 'profile',
        component: () => import('@/views/system/user/profile/index.vue'),
        name: 'Profile',
        meta: { title: '个人中心', icon: 'user' }
      }
    ]
  }
];

// 动态路由，基于用户权限动态去加载
export const dynamicRoutes: AppRouteRecordRaw[] = [
  {
    path: '/system/user-auth',
    component: Layout,
    hidden: true,
    permissions: ['system:user:edit'],
    children: [
      {
        path: 'role/:userId(\\d+)',
        component: () => import('@/views/system/user/authRole.vue'),
        name: 'AuthRole',
        meta: { title: '分配角色', activeMenu: '/system/user' }
      }
    ]
  },
  {
    path: '/system/role-auth',
    component: Layout,
    hidden: true,
    permissions: ['system:role:edit'],
    children: [
      {
        path: 'user/:roleId(\\d+)',
        component: () => import('@/views/system/role/authUser.vue'),
        name: 'AuthUser',
        meta: { title: '分配用户', activeMenu: '/system/role' }
      }
    ]
  },
  {
    path: '/monitor/job-log',
    component: Layout,
    hidden: true,
    permissions: ['monitor:job:list'],
    children: [
      {
        path: 'index/:jobId(\\d+)',
        component: () => import('@/views/monitor/job/log.vue'),
        name: 'JobLog',
        meta: { title: '调度日志', activeMenu: '/monitor/job' }
      }
    ]
  },
  {
    path: '/tool/error-page',
    component: Layout,
    hidden: false,
    alwaysShow: true,
    permissions: ['tool:error:list'],
    meta: { title: '错误页面', icon: 'error' },
    children: [
      {
        path: '401',
        component: () => import('@/views/error/401.vue'),
        name: 'Error401',
        meta: { title: '401 未授权', icon: 'error' }
      },
      {
        path: '404',
        component: () => import('@/views/error/404.vue'),
        name: 'Error404',
        meta: { title: '404 未找到', icon: 'error' }
      }
    ]
  }
];

const router = createRouter({
  history: createWebHistory(),
  routes: constantRoutes as RouteRecordRaw[],
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) {
      return savedPosition;
    } else {
      return { top: 0 };
    }
  }
});

// 全局路由错误处理
router.onError((error) => {
  console.error('路由错误:', error);

  // 检查是否是组件加载失败
  const isChunkLoadError = error.message?.includes('Failed to fetch') || error.message?.includes('loading chunk') || error.message?.includes('Importing a module script failed');

  if (isChunkLoadError) {
    // 组件加载失败，可能是网络问题或资源不存在
    console.warn('页面组件加载失败，可能是网络问题或文件不存在');
    // 这里可以添加重试逻辑或跳转到错误页面
  }
});

export default router;
