import { isURL } from 'class-validator';
import * as Lodash from 'lodash';
import * as UserConstants from 'src/module/system/user/user.constant';

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * 外链菜单地址解析：
 * - 相对路径（如 /manual/）按站点对外地址补全，避免种子写死 localhost；
 * - 遗留的 localhost / 127.0.0.1 绝对地址归一到站点对外地址，兼容已部署实例。
 */
export const resolveExternalMenuPath = (path: string, siteBaseUrl: string): string => {
  if (!path || !siteBaseUrl) {
    return path;
  }
  const base = `${siteBaseUrl.replace(/\/+$/, '')}/`;
  const hasProtocol = /^[a-z][a-z0-9+.-]*:/i.test(path);
  try {
    const resolved = new URL(path, base);
    if (!hasProtocol) {
      return resolved.href;
    }
    if (LOCAL_HOSTNAMES.has(resolved.hostname.toLowerCase())) {
      return new URL(`${resolved.pathname}${resolved.search}${resolved.hash}`, base).href;
    }
  } catch {
    return path;
  }
  return path;
};

/**
 * 菜单列表转树形结构
 * @param arr
 * @param siteBaseUrl 站点对外地址（app.clientBaseUrl），用于补全外链菜单的相对路径
 */
export const buildMenus = (arr, siteBaseUrl = '') => {
  //保证父级菜单排在前面
  arr.sort((a, b) => a.parentId - b.parentId);
  const kData = {}; // 以id做key的对象 暂时储存数据
  const lData = []; // 最终的数据 arr
  arr.forEach((m) => {
    m = {
      ...m,
      id: m.menuId,
      parentId: m.parentId,
    };
    kData[m.id] = {
      ...m,
      id: m.id,
      parentId: m.parentId,
    };
    if (m.parentId === 0) {
      lData.push(kData[m.id]);
    } else {
      kData[m.parentId] = kData[m.parentId] || {};
      kData[m.parentId].children = kData[m.parentId].children || [];
      kData[m.parentId].children.push(kData[m.id]);
    }
  });
  return formatTreeNodeBuildMenus(lData, siteBaseUrl);
};

/**
 * 格式化菜单数据
 * @param arr
 * @param siteBaseUrl 站点对外地址
 * @returns
 */
const formatTreeNodeBuildMenus = (menus: any[], siteBaseUrl = ''): any[] => {
  return menus.map((menu) => {
    const router: any = {};
    router.hidden = menu.visible === '1';
    router.name = getRouteName(menu);
    router.path = getRouterPath(menu, siteBaseUrl);
    router.component = getComponent(menu);
    router.query = menu.query;
    router.meta = setMeta(menu);

    if (menu.children && menu.children.length > 0 && menu.menuType === UserConstants.TYPE_DIR) {
      router.alwaysShow = true;
      router.redirect = 'noRedirect';
      router.children = formatTreeNodeBuildMenus(menu.children, siteBaseUrl);
    } else if (isMenuFrame(menu)) {
      router.meta = null;
      const childrenList = [];
      const childrenRouter: any = {};
      childrenRouter.path = menu.path;
      childrenRouter.component = menu.component;
      childrenRouter.name = Lodash.capitalize(menu.path);
      childrenRouter.meta = setMeta(menu);
      childrenRouter.query = menu.query;
      childrenList.push(childrenRouter);
      router.children = childrenList;
    } else if (menu.parentId === 0 && isInnerLink(menu)) {
      router.meta = {
        name: menu.name,
        icon: menu.icon,
      };
      router.path = '/';
      const childrenList = [];
      const childrenRouter: any = {};
      childrenRouter.path = innerLinkReplaceEach(menu.path);
      childrenRouter.component = UserConstants.INNER_LINK;
      childrenRouter.name = Lodash.capitalize(menu.name);
      childrenRouter.meta = {
        name: menu.name,
        icon: menu.icon,
        path: menu.path,
      };
      childrenList.push(childrenRouter);
      router.children = childrenList;
    }

    return router;
  });
};

/**
 * 设置meta信息
 */
const setMeta = (menu) => {
  const meta = {
    title: menu.menuName,
    icon: menu.icon,
    noCache: menu.isCache === '1',
  };

  if (isURL(menu.link)) {
    meta['link'] = menu.link;
  }

  return meta;
};

/**
 * 获取路由名称
 *
 * @param menu 菜单信息
 * @return 路由名称
 */
const getRouteName = (menu) => {
  let routerName = Lodash.capitalize(menu.path);
  // 非外链并且是一级目录（类型为目录）
  if (isMenuFrame(menu)) {
    routerName = '';
  }
  return routerName;
};
/**
 * 是否为菜单内部跳转
 *
 * @param menu 菜单信息
 * @return 结果
 */
const isMenuFrame = (menu): boolean => {
  return menu.parentId === 0 && menu.menuType === UserConstants.TYPE_MENU && menu.isFrame === UserConstants.NO_FRAME;
};

/**
 * 是否为内链组件
 *
 * @param menu 菜单信息
 * @return 结果
 */
const isInnerLink = (menu): boolean => {
  return menu.isFrame === UserConstants.NO_FRAME && isURL(menu.path);
};

/**
 * 是否为parent_view组件
 *
 * @param menu 菜单信息
 * @return 结果
 */
const isParentView = (menu): boolean => {
  return menu.parentId !== 0 && menu.menuType === UserConstants.TYPE_DIR;
};

/**
 * 获取组件信息
 *
 * @param menu 菜单信息
 * @return 组件信息
 */
const getComponent = (menu): string => {
  let component = UserConstants.LAYOUT;
  if (menu.component && !isMenuFrame(menu)) {
    component = menu.component;
  } else if (!menu.component && menu.parentId !== 0 && isInnerLink(menu)) {
    component = UserConstants.INNER_LINK;
  } else if (!menu.component && isParentView(menu)) {
    component = UserConstants.PARENT_VIEW;
  }
  return component;
};

/**
 * 内链域名特殊字符替换
 *
 * @return 替换后的内链域名
 */
const innerLinkReplaceEach = (path: string): string => {
  const replacements = [
    ['http://', ''],
    ['https://', ''],
    ['www.', ''],
    ['.', '/'],
    [':', '/'],
  ];

  // 遍历替换规则并应用到路径上
  for (const [oldValue, newValue] of replacements) {
    path = path.replace(new RegExp(oldValue, 'g'), newValue);
  }

  return path;
};

/**
 * 获取路由地址
 *
 * @param menu 菜单信息
 * @param siteBaseUrl 站点对外地址
 * @return 路由地址
 */
const getRouterPath = (menu, siteBaseUrl = ''): string => {
  // 外链：相对路径与遗留 localhost 地址统一按站点对外地址解析
  if (menu.isFrame === UserConstants.YES_FRAME) {
    return resolveExternalMenuPath(menu.path, siteBaseUrl);
  }
  let routerPath = menu.path;
  // 内链打开外网方式
  if (menu.parentId !== 0 && isInnerLink(menu)) {
    routerPath = innerLinkReplaceEach(routerPath);
  }
  // 非外链并且是一级目录（类型为目录）
  if (menu.parentId === 0 && menu.menuType === UserConstants.TYPE_DIR && menu.isFrame === UserConstants.NO_FRAME) {
    routerPath = '/' + menu.path;
  }
  // 非外链并且是一级目录（类型为菜单）
  else if (isMenuFrame(menu)) {
    routerPath = '/';
  }
  return routerPath;
};
