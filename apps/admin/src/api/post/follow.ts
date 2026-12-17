import { requestEnvelope } from '@/composables/common/useRequest';

// 契约类型来自 @nest-article/shared（server DTO 的线格式镜像，与 client 同源）
import type { FollowAdminItem, FollowQueryParams, PageResult } from '@nest-article/shared';

// 查询关注关系列表（管理端，服务端联关注人/被关注人昵称）
export function listFollow(query: FollowQueryParams) {
  return requestEnvelope<PageResult<FollowAdminItem>>({
    url: '/post/follow/list',
    method: 'get',
    params: query
  });
}

// 批量删除关注关系（物理删除取关；支持逗号分隔批量 id）
export function delFollow(ids: number | string | (number | string)[]) {
  return requestEnvelope({
    url: `/post/follow/batch/${ids}`,
    method: 'delete'
  });
}
