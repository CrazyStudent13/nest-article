// 评论点赞：点赞/取消/批量状态要求登录态；收到的评论赞按登录态过滤（通知中心赞和收藏栏）。
// 点赞数不落冗余列，服务端读时 COUNT——动作响应回读最新计数，调用方以返回值校准本地乐观态
import type { CommentLikeActionResult, CommentLikeStatusResult, PageResult, ReceivedCommentLikeItem } from '@nest-article/shared'

export const useCommentLike = () => {
  const likeComment = async (commentId: number | string): Promise<CommentLikeActionResult | null> => {
    const res = await apiFetch<CommentLikeActionResult>(`/api/post/commentLike/${commentId}`, { method: 'POST' })
    return res.data ?? null
  }

  const unlikeComment = async (commentId: number | string): Promise<CommentLikeActionResult | null> => {
    const res = await apiFetch<CommentLikeActionResult>(`/api/post/commentLike/${commentId}`, { method: 'DELETE' })
    return res.data ?? null
  }

  // 批量状态：当前用户在一批评论中已赞过的评论 id（评论区列表加载后 / 登录态就绪时调用；服务端单次上限 500 个）。
  // 静默 401：登录态尚未恢复时不清态不弹框，由调用方保持未赞态
  const fetchCommentLikeStatus = async (commentIds: number[]): Promise<number[]> => {
    if (!commentIds.length) {
      return []
    }
    const res = await apiFetch<CommentLikeStatusResult>('/api/post/commentLike/status', {
      query: { ids: commentIds.join(',') },
      silent401: true
    })
    return res.data?.likedIds ?? []
  }

  // 收到的评论赞（通知中心赞和收藏栏）：他人点赞我发表的评论，最新在前
  const fetchReceivedCommentLikes = async (params: {
    pageNum?: number
    pageSize?: number
  }): Promise<PageResult<ReceivedCommentLikeItem>> => {
    const res = await apiFetch<PageResult<ReceivedCommentLikeItem>>('/api/post/commentLike/received/list', {
      query: { ...params }
    })
    return res.data ?? { list: [], total: 0 }
  }

  return { likeComment, unlikeComment, fetchCommentLikeStatus, fetchReceivedCommentLikes }
}
