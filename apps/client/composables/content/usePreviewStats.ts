import type { PreviewAuthorStats } from '@nest-article/editor'

// 预览右栏作者卡统计（写作页发布前预览 / 创作者中心行预览共用）：
// guest 文章列表匿名公开口径聚合——带 token 会触发服务端「本人视角」把已下架文章计入统计，预览就不再等于读者所见
export const usePreviewStats = () => {
  const stats = ref<PreviewAuthorStats | null>(null)
  let requestSeq = 0

  const load = async (userId?: number) => {
    const seq = ++requestSeq
    stats.value = null
    if (!userId) return
    try {
      const res = await apiFetch<{ list?: Array<{ readNum?: number; likeNum?: number }>; total?: number }>('/api/post/article/guest/list', {
        query: { userId, pageNum: 1, pageSize: 100 },
        anonymous: true
      })
      if (seq !== requestSeq) return
      const list = res.data?.list || []
      stats.value = {
        total: res.data?.total || 0,
        reads: list.reduce((sum, item) => sum + (item.readNum || 0), 0),
        likes: list.reduce((sum, item) => sum + (item.likeNum || 0), 0)
      }
    } catch {
      if (seq === requestSeq) stats.value = null
    }
  }

  return { stats, load }
}
