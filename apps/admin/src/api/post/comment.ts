import { requestEnvelope } from '@/composables/common/useRequest';

// 契约类型来自 @nest-article/shared（server DTO 的线格式镜像，与 client 同源）
import type { CommentAdminItem, CommentQueryParams, PageResult } from '@nest-article/shared';

// 查询评论列表（管理端，服务端联文章标题与评论人昵称）
export function listComment(query: CommentQueryParams) {
  return requestEnvelope<PageResult<CommentAdminItem>>({
    url: '/post/comment/list',
    method: 'get',
    params: query
  });
}

// 批量删除评论（物理删除，删除带回复的评论时服务端级联删除全部后代并回减计数；支持逗号分隔批量 id）
export function delComment(ids: number | string | (number | string)[]) {
  return requestEnvelope({
    url: `/post/comment/batch/${ids}`,
    method: 'delete'
  });
}
