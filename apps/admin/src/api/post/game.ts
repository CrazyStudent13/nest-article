import { requestEnvelope } from '@/composables/common/useRequest';

// 契约类型来自 @nest-article/shared（server DTO 的线格式镜像，与 client 同源）
import type {
  Game,
  GameQueryParams,
  GameSyncField,
  GameSyncOverview,
  GameSyncResult,
  GameSyncSummary,
  PageResult
} from '@nest-article/shared';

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

export interface ResolveGameSyncConflictParams {
  recordId: number;
  field?: GameSyncField;
  action: 'adopt' | 'ignore';
}

// 游戏资料同步摘要（工具条待处理冲突角标）
export function getGameSyncSummary() {
  return requestEnvelope<GameSyncSummary>({
    url: '/post/game/sync/summary',
    method: 'get'
  });
}

// 游戏资料同步总览（冲突分组与最近同步记录）
export function getGameSyncOverview() {
  return requestEnvelope<GameSyncOverview>({
    url: '/post/game/sync/overview',
    method: 'get'
  });
}

// 手动同步单个游戏（Steam 五语言抓取耗时较长，单独放宽超时）
export function syncGame(gameId: number | string) {
  return requestEnvelope<GameSyncResult>({
    url: `/post/game/sync/${gameId}`,
    method: 'post',
    timeout: 30000
  });
}

// 处理同步冲突：adopt 采用抓取值写入游戏，ignore 仅标记忽略
export function resolveGameSyncConflict(data: ResolveGameSyncConflictParams) {
  return requestEnvelope<{ resolved: number; action: 'adopt' | 'ignore' }>({
    url: '/post/game/sync/conflict/resolve',
    method: 'post',
    data: data
  });
}