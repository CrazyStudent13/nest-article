import type { PreviewAuthorStats } from '@nest-article/editor'

// 预览右栏作者卡统计（写作页发布前预览 / 创作者中心行预览共用）：
// guest 文章列表匿名公开口径聚合——带 token 会触发服务端「本人视角」把已下架文章计入统计，预览就不再等于读者所见
// 阅读/获赞取满全部页再求和：首页（100 条）只是前 100 篇的数，作者超过一页时会少算；
// 页数上限 10（覆盖 1000 篇）防异常大 total 把请求拖死，超出即按已取页求和
const STATS_PAGE_SIZE = 100
const STATS_MAX_PAGES = 10

export const usePreviewStats = () => {
  const stats = ref<PreviewAuthorStats | null>(null)
  let requestSeq = 0

  const load = async (userId?: number) => {
    const seq = ++requestSeq
    stats.value = null
    if (!userId) return
    try {
      let reads = 0
      let likes = 0
      let total = 0
      for (let pageNum = 1; pageNum <= STATS_MAX_PAGES; pageNum += 1) {
        const res = await apiFetch<{ list?: Array<{ readNum?: number; likeNum?: number }>; total?: number }>('/api/post/article/guest/list', {
          query: { userId, pageNum, pageSize: STATS_PAGE_SIZE },
          anonymous: true
        })
        // 过期响应（更晚的一次 load 已发起）：不落任何副作用
        if (seq !== requestSeq) return
        const list = res.data?.list || []
        total = res.data?.total || total
        reads += list.reduce((sum, item) => sum + (item.readNum || 0), 0)
        likes += list.reduce((sum, item) => sum + (item.likeNum || 0), 0)
        // 取满：整页返回且 total 还有余量才翻下一页
        if (list.length < STATS_PAGE_SIZE || total <= pageNum * STATS_PAGE_SIZE) {
          break
        }
      }
      if (seq !== requestSeq) return
      stats.value = { total, reads, likes }
    } catch {
      if (seq === requestSeq) stats.value = null
    }
  }

  return { stats, load }
}
