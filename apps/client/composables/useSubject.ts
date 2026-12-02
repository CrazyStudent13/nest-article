// 专栏：创作者中心的列表/新建/编辑/删除 + 公开（guest）列表/详情/订阅。
// 列表走 /my/list（登录即可、服务端强制只查自己；member 无 post:subject:list，管理端 /list 调了会 403）；
// 新建/编辑/删除要求登录态（服务端按创建者校验归属）；guest 列表/详情公开可看，订阅状态依赖 token
import type { PageResult, Subject } from '@nest-acticle/shared'

export const useSubject = () => {
  // 专栏列表（登录接口）：服务端强制 userId=当前登录用户（不认 query.userId），标题模糊搜索 + 排序分页
  const fetchSubjects = async (params: {
    pageNum?: number
    pageSize?: number
    orderByColumn?: string
    isAsc?: string
    title?: string
  }): Promise<PageResult<Subject>> => {
    const res = await apiFetch<PageResult<Subject>>('/api/post/subject/my/list', {
      query: { ...params }
    })
    return res.data ?? { list: [], total: 0 }
  }

  // 专栏公开列表（guest 接口，不要求登录）：带 userId 时查指定用户的专栏，不带时全量已发布专栏；
  // 带 token 时服务端回填 isSubscribed（apiFetch 自带 token，SSR useFetch 无 token 恒 false）
  const fetchGuestSubjects = async (params: { userId?: number; pageNum?: number; pageSize?: number }): Promise<PageResult<Subject>> => {
    const res = await apiFetch<PageResult<Subject>>('/api/post/subject/guest/list', {
      query: { ...params }
    })
    return res.data ?? { list: [], total: 0 }
  }

  // 专栏公开详情（带 token 时含 isSubscribed 与订阅人数）
  const fetchGuestSubjectDetail = async (id: number | string): Promise<Subject | null> => {
    const res = await apiFetch<Subject>('/api/post/subject/guest/detail', {
      query: { id }
    })
    return res.data ?? null
  }

  // 指定用户订阅的专栏列表（公开：我订阅的/他人的订阅列表，服务端只回已发布专栏）
  const fetchSubscribedSubjects = async (params: {
    userId: number
    pageNum?: number
    pageSize?: number
  }): Promise<PageResult<Subject>> => {
    const res = await apiFetch<PageResult<Subject>>('/api/post/subject/guest/subscribed', {
      query: { ...params }
    })
    return res.data ?? { list: [], total: 0 }
  }

  // 订阅专栏（服务端幂等；不能订阅自己的专栏）
  const subscribeSubject = async (id: number | string) => {
    const res = await apiFetch<{ subscribed: boolean; subscriberCount: number }>(`/api/post/subject/${id}/subscribe`, {
      method: 'POST'
    })
    return res.data ?? null
  }

  // 退订专栏（服务端幂等）
  const unsubscribeSubject = async (id: number | string) => {
    const res = await apiFetch<{ subscribed: boolean; subscriberCount: number }>(`/api/post/subject/${id}/subscribe`, {
      method: 'DELETE'
    })
    return res.data ?? null
  }

  // 新建专栏：publishStatus 由调用方决定（公开站新建须显式传 '2'，后端默认 '0' 草稿不对访客展示）
  const createSubject = async (payload: Partial<Subject> & { title: string }) => {
    await apiFetch('/api/post/subject', { method: 'POST', body: payload })
  }

  // 编辑为补丁式更新：只传变更字段（不传 publishStatus 保持原状态）
  const updateSubject = async (payload: Partial<Subject> & { id: number; title: string }) => {
    await apiFetch('/api/post/subject', { method: 'PUT', body: payload })
  }

  // 删除（软删除）
  const deleteSubject = async (id: number | string) => {
    await apiFetch(`/api/post/subject/${id}`, { method: 'DELETE' })
  }

  return { fetchSubjects, fetchGuestSubjects, fetchGuestSubjectDetail, fetchSubscribedSubjects, subscribeSubject, unsubscribeSubject, createSubject, updateSubject, deleteSubject }
}
