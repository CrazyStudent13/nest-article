// 游戏库：管理端维护的全局目录（无归属用户、无发布/审核流程），前台只读——
// 公开列表/详情走 guest 接口（仅正常状态游戏），任何作者都可把文章关联到游戏（服务端 assertValidGame 校验）
import type { Game, PageResult } from '@nest-article/shared'

export const useGame = () => {
  // 游戏公开列表（guest 接口，不要求登录）：名称模糊搜索同时匹配别名，articleCount 为已发布文章实时统计
  const fetchGuestGames = async (params: { pageNum?: number; pageSize?: number; name?: string }): Promise<PageResult<Game>> => {
    const res = await apiFetch<PageResult<Game>>('/api/post/game/guest/list', {
      query: { ...params }
    })
    return res.data ?? { list: [], total: 0 }
  }

  // 游戏公开详情（含已发布文章数 articleCount；停用/已删除的游戏服务端返回不存在）
  const fetchGuestGameDetail = async (id: number | string): Promise<Game | null> => {
    const res = await apiFetch<Game>('/api/post/game/guest/detail', {
      query: { id }
    })
    return res.data ?? null
  }

  return { fetchGuestGames, fetchGuestGameDetail }
}