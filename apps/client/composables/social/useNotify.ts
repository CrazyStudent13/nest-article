// 互动通知：铃铛红标未读计数 + 已读水位打点 + 收到的评论流。
// 刷新时机刻意克制（不轮询/不监路由）：头部挂载、登录成功两处各拉一次；
// 未登录不拉取且清零（退出后不残留计数）。已读打点在通知中心逐栏进入时按分类清。
// 接口只要求 JWT，调用方须保证登录态（AppHeader 已登录区块 / 通知页 auth middleware）
// system=系统通知（全员公告 + 定向通知如举报反馈/反馈回复）同样计红标，采用逐条已读接口（read-notices / read-all-notices），不走 markRead
import type { NotifyUnreadCount, PageResult, ReceivedCommentItem, UpdateNoticeItem } from '@nest-article/shared'

const EMPTY_UNREAD: NotifyUnreadCount = { comment: 0, like: 0, collect: 0, follow: 0, update: 0, system: 0, total: 0 }

// 可通过 /post/notify/read 水位打点清零的互动分类（与后端 MarkReadDto 白名单一致，不含 system）
export type NotifyCategoryKey = 'comment' | 'like' | 'collect' | 'follow' | 'update'

export const useNotify = () => {
  // 全局未读数：useState 跨组件共享，AppHeader 与通知中心页读写同一份
  const unread = useState<NotifyUnreadCount>('notify-unread', () => ({ ...EMPTY_UNREAD }))
  // 已读打点版本：每次水位打点成功 +1，未读数请求据此识别「算于打点之前」的过期数据（见 refreshBadge）
  const readVersion = useState<number>('notify-read-version', () => 0)

  // 本地清零未读计数（退出登录 / token 失效清态时调用，防止换号后角标短暂残留上一账号未读数）
  const resetUnread = () => {
    unread.value = { ...EMPTY_UNREAD }
  }

  // 未读计数：仅登录后拉取；失败静默——角标缺失不打扰主流程，下次刷新/登录再取。
  // 硬加载通知页时，头部的这次拉取与页面进栏的已读打点同时发出、相隔只有几毫秒：若未读数在服务端算于
  // 水位推高之前、响应却晚于打点的本地清零到达，直接写入会把刚清掉的角标盖回来。
  // 所以请求发出时记下打点版本，响应回来版本已变就丢弃重拉（最多三回，仍对不上则保留本地已清零的结果）
  const refreshBadge = async () => {
    const { isLoggedIn } = useUser()
    if (!isLoggedIn.value) {
      resetUnread()
      return
    }
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const version = readVersion.value
        const res = await apiFetch<NotifyUnreadCount>('/api/post/notify/unread/count')
        if (!res.data) {
          return
        }
        if (version === readVersion.value) {
          unread.value = res.data
          return
        }
      }
    } catch {
      /* 静默 */
    }
  }

  // 标记已读：通知中心进入互动分类栏时调用（逐栏清零）；category 缺省=全部互动分类推平。
  // 本地同步扣减/清零，不回读服务端（后端口径与未读计数一致）；打点成功后推进版本，在途的未读数请求会自行重拉
  const markRead = async (category?: NotifyCategoryKey) => {
    await apiFetch('/api/post/notify/read', {
      method: 'POST',
      body: category ? { category } : undefined
    })
    readVersion.value += 1
    unread.value = category
      ? { ...unread.value, [category]: 0, total: Math.max(0, unread.value.total - unread.value[category]) }
      : { ...EMPTY_UNREAD, system: unread.value.system, total: unread.value.system }
  }

  // 系统通知逐条标已读（进详情页标单条）：
  // 本地不精确扣减（标已读后剩余未读数由 refreshBadge 回读校准——逐条模型本地算不准）
  const markNoticesRead = async (noticeIds: number[]) => {
    if (!noticeIds.length) {
      return
    }
    await apiFetch('/api/post/notify/read-notices', {
      method: 'POST',
      body: { noticeIds }
    })
  }

  // 系统通知全部标已读（列表「全部已读」按钮），角标经 refreshBadge 回读清零
  const markAllNoticesRead = async () => {
    await apiFetch('/api/post/notify/read-all-notices', { method: 'POST' })
  }

  // 收到的评论流（他人评论我的文章/回复我的评论），分页拉取
  const fetchReceivedComments = async (params: { pageNum?: number; pageSize?: number }): Promise<PageResult<ReceivedCommentItem>> => {
    const res = await apiFetch<PageResult<ReceivedCommentItem>>('/api/post/comment/received/list', {
      query: { ...params }
    })
    return res.data ?? { list: [], total: 0 }
  }

  // 更新通知流（通知中心「更新通知」栏）：我订阅的专栏与我关注的作者在订阅、关注之后发布的新文章；
  // keyword 按文章标题 / 作者昵称在来源口径内模糊筛选
  const fetchUpdates = async (params: { pageNum?: number; pageSize?: number; keyword?: string }): Promise<PageResult<UpdateNoticeItem>> => {
    const res = await apiFetch<PageResult<UpdateNoticeItem>>('/api/post/notify/update/list', {
      query: { ...params }
    })
    return res.data ?? { list: [], total: 0 }
  }

  return { unread, resetUnread, refreshBadge, markRead, markNoticesRead, markAllNoticesRead, fetchReceivedComments, fetchUpdates }
}
