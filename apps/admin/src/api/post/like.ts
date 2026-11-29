import { requestEnvelope } from '@/composables/useRequest';

// 契约类型来自 @nest-acticle/shared（server DTO 的线格式镜像，与 client 同源）
import type { LikeAdminItem, LikeQueryParams, PageResult } from '@nest-acticle/shared';

// 查询点赞列表（管理端，服务端联文章标题/封面与点赞人昵称）
export function listLike(query: LikeQueryParams) {
  return requestEnvelope<PageResult<LikeAdminItem>>({
    url: '/post/like/list',
    method: 'get',
    params: query
  });
}

// 批量删除点赞记录（服务端同步回减对应文章 like_num、下限 0；支持逗号分隔批量 id）
export function delLike(ids: number | string | (number | string)[]) {
  return requestEnvelope({
    url: `/post/like/batch/${ids}`,
    method: 'delete'
  });
}
