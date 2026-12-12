import { requestEnvelope } from '@/composables/useRequest';

// 契约类型来自 @nest-article/shared（server DTO 的线格式镜像，与 client 同源）
import type { CommentLikeAdminItem, CommentLikeQueryParams, PageResult } from '@nest-article/shared';

// 查询评论点赞列表（管理端，服务端联被点赞的评论、评论人与所属文章）
export function listCommentLike(query: CommentLikeQueryParams) {
  return requestEnvelope<PageResult<CommentLikeAdminItem>>({
    url: '/post/commentLike/list',
    method: 'get',
    params: query
  });
}

// 批量删除评论点赞记录（点赞数为读时 COUNT，删除后前台计数自然回落；支持逗号分隔批量 id）
export function delCommentLike(ids: number | string | (number | string)[]) {
  return requestEnvelope({
    url: `/post/commentLike/batch/${ids}`,
    method: 'delete'
  });
}
