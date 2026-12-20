// 创作者文章管理：文章列表（登录接口，按 userId 过滤）、上下架、删除、审核提交/撤回/最近记录，另含指定用户的公开（guest）列表。
// publishStatus/auditStatus 只能经专门端点流转、计数由服务端维护（服务端 DTO 已剥离这些可写字段），
// 上下架走 PUT 补丁式更新（title/subjectId 为 DTO 必填）；会员的发布与内容修改一律走审核提交端点
import type {
  Article,
  ArticleAuditLatest,
  ArticleScheduleActionPayload,
  PageResult,
  RescheduleArticlePayload,
  SubmitArticleAuditPayload
} from '@nest-article/shared'

export const useArticleManage = () => {
  // 我的文章列表（创作者中心数据源）：走 /my/list（服务端强制只查当前登录人，不挂权限串）——
  // 注册用户角色（member）没有 post:article:list，管理端 /list 不能用；
  // 状态 tab（publishStatus/auditStatus）、标题模糊搜索、排序、分页全部 query 透传，
  // userId 参数保留透传但服务端会强制覆盖为登录人；每行回填 pendingAuditId/canRepublish 供列表拼审核状态
  const fetchArticles = async (params: {
    userId: number
    pageNum?: number
    pageSize?: number
    orderByColumn?: string
    isAsc?: string
    title?: string
    publishStatus?: string
    auditStatus?: string
  }): Promise<PageResult<Article>> => {
    const res = await apiFetch<PageResult<Article>>('/api/post/article/my/list', {
      query: { ...params }
    })
    return res.data ?? { list: [], total: 0 }
  }

  // 指定用户的已发布文章列表（guest 公开接口，不要求登录）：个人空间文章栏用，标题搜索 + 时间正/倒序
  const fetchGuestArticles = async (params: {
    userId: number
    pageNum?: number
    pageSize?: number
    orderByColumn?: string
    isAsc?: string
    title?: string
  }): Promise<PageResult<Article>> => {
    const res = await apiFetch<PageResult<Article>>('/api/post/article/guest/list', {
      query: { ...params }
    })
    return res.data ?? { list: [], total: 0 }
  }

  // 提交审核（会员发布/修改的唯一入口）：新文章不带 articleId；已有文章带 articleId——
  // 草稿/已下架更新内容后送审，已发布文章只生成修改稿快照（线上旧版在通过前不变）。
  // 已发布文章的 PUT /api/post/article 改内容会被服务端 403 拒绝，不能再走那条路
  const submitArticleAudit = async (payload: SubmitArticleAuditPayload) => {
    const res = await apiFetch<{ articleId: number; auditId: number }>('/api/post/article/audit/submit', {
      method: 'POST',
      body: payload
    })
    return res.data
  }

  // 撤回待审核的提交：首次发布回草稿（曾发布过回已下架），修改稿的线上旧版不动（服务端按记录类型处理）
  const withdrawArticleAudit = async (auditId: number) => {
    await apiFetch(`/api/post/article/audit/${auditId}/withdraw`, { method: 'POST' })
  }

  // 我的最近一条审核记录（编辑器载入用）：待审核 / 未通过 / 已撤回 / 已通过都返回，从未提交过为 null
  const fetchLatestAudit = async (articleId: number | string): Promise<ArticleAuditLatest | null> => {
    const res = await apiFetch<ArticleAuditLatest | null>('/api/post/article/audit/my/latest', {
      query: { articleId }
    })
    return res.data ?? null
  }

  // 下架/重新发布：PUT 补丁式更新，只传状态字段（title/subjectId 为 DTO 必填）不影响内容
  const updateArticle = async (payload: { id: number; title: string; subjectId?: number; publishStatus: string }) => {
    await apiFetch('/api/post/article', { method: 'PUT', body: payload })
  }

  // 批量设置专栏归属（专栏侧管理文章：勾选加入；subjectId=0 表示移出专栏）
  const updateArticleSubjectBatch = async (payload: { subjectId: number; articleIds: number[] }) => {
    await apiFetch('/api/post/article/subject', { method: 'PUT', body: payload })
  }

  // 删除（软删除）：普通用户仅可删除草稿（已发布/已下架只能下架，服务端 403 拒绝）；审核中 / 定时发布中的文章需先撤回 / 取消定时
  const deleteArticle = async (id: number | string) => {
    await apiFetch(`/api/post/article/${id}`, { method: 'DELETE' })
  }

  // ---------- 定时发布（内容已过审、等待到点）：只能操作本人处于「待发布（定时）」的文章 ----------
  // 三个作者动作都是 PUT + JSON body，统一走同一条薄封装
  const scheduleAction = async (path: string, payload: RescheduleArticlePayload | ArticleScheduleActionPayload) => {
    await apiFetch(path, { method: 'PUT', body: payload })
  }
  // 修改定时时间：可选窗口与提交时相同（8 小时后至 7 天内），服务端同样校验
  const rescheduleArticle = (payload: RescheduleArticlePayload) => scheduleAction('/api/post/article/schedule', payload)
  // 立即发布：内容已过审无需再审；禁言期服务端 604 拦截
  const publishArticleNow = (payload: ArticleScheduleActionPayload) => scheduleAction('/api/post/article/schedule/publish-now', payload)
  // 取消定时：文章回草稿、审核状态回到未提交（与撤回审核同一回退口径），要发需重新提交审核；禁言期也可取消
  const cancelArticleSchedule = (payload: ArticleScheduleActionPayload) => scheduleAction('/api/post/article/schedule/cancel', payload)

  return {
    fetchArticles,
    fetchGuestArticles,
    submitArticleAudit,
    withdrawArticleAudit,
    fetchLatestAudit,
    updateArticle,
    updateArticleSubjectBatch,
    deleteArticle,
    rescheduleArticle,
    publishArticleNow,
    cancelArticleSchedule
  }
}

// 内容管理角色判定：角色 key 含 admin 或 editor（与服务端 common/query 的 isContentManager 同口径）。
// 管理角色发文免审直发（按钮保持「发布/保存」），会员发布与修改走审核提交
export const useContentManager = () => {
  const { user } = useUser()
  return computed(() => {
    const roles = user.value?.roles || []
    return roles.includes('admin') || roles.includes('editor')
  })
}
