import { requestEnvelope } from '@/composables/common/useRequest';

// 契约类型来自 @nest-article/shared（server DTO 的线格式镜像，与 client 同源）
import type { LikeAdminItem, LikeQueryParams, PageResult } from '@nest-article/shared';

// 查询点赞列表（管理端：文章赞与评论赞并成一条时间线，type 取全部 / 文章 / 评论；服务端联文章标题/封面与点赞人昵称）
export function listLike(query: LikeQueryParams) {
  return requestEnvelope<PageResult<LikeAdminItem>>({
    url: '/post/like/list',
    method: 'get',
    params: query
  });
}

// 批量删除文章赞记录（服务端同步回减对应文章 like_num、下限 0；支持逗号分隔批量 id）
export function delLike(ids: number | string | (number | string)[]) {
  return requestEnvelope({
    url: `/post/like/batch/${ids}`,
    method: 'delete'
  });
}

// 批量删除评论赞记录（点赞数为读时 COUNT，删除后前台计数自然回落；支持逗号分隔批量 id）。
// 两张明细表的主键各自自增会重号，所以评论赞不并进 delLike，按类型各走各的接口
export function delCommentLike(ids: number | string | (number | string)[]) {
  return requestEnvelope({
    url: `/post/commentLike/batch/${ids}`,
    method: 'delete'
  });
}
