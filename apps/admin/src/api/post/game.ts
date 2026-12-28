import { requestEnvelope } from '@/composables/common/useRequest';

// 契约类型来自 @nest-article/shared（server DTO 的线格式镜像，与 client 同源）
import type { PageResult, Game, GameQueryParams } from '@nest-article/shared';

// 查询游戏列表
export function listGame(query: GameQueryParams) {
  return requestEnvelope<PageResult<Game>>({
    url: '/post/game/list',
    method: 'get',
    params: query
  });
}

// 查询游戏详细
export function getGame(gameId: number | string) {
  return requestEnvelope<Game>({
    url: `/post/game/${gameId}`,
    method: 'get'
  });
}

// 新增游戏（name 为 server CreatePostGameDto 必填）
export function addGame(data: Partial<Game> & { name: string }) {
  return requestEnvelope<Game>({
    url: '/post/game',
    method: 'post',
    data: data
  });
}

// 修改游戏（id/name 为 server UpdatePostGameDto 必填）
export function updateGame(data: Partial<Game> & { id: number; name: string }) {
  return requestEnvelope<Game>({
    url: '/post/game',
    method: 'put',
    data: data
  });
}

// 删除游戏（软删除；支持逗号分隔批量 id，useCrud 批量删除直接传 id 数组）
export function delGame(gameId: number | string | (number | string)[]) {
  return requestEnvelope({
    url: `/post/game/${gameId}`,
    method: 'delete'
  });
}