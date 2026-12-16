import { requestEnvelope } from '@/composables/common/useRequest';

/** 服务端菜单树节点（RuoYi RouterVo，由 permission store 的 filterAsyncRouter 二次加工） */
export interface RouterMenuItem {
  name?: string;
  path?: string;
  component?: string;
  redirect?: string;
  hidden?: boolean;
  alwaysShow?: boolean;
  meta?: {
    title?: string;
    icon?: string;
    noCache?: boolean;
    link?: string;
  };
  children?: RouterMenuItem[];
}

// 获取路由
export const getRouters = () => {
  return requestEnvelope<RouterMenuItem[]>({
    url: '/getRouters',
    method: 'get'
  });
};
