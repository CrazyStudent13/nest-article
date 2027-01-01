/**
 * 游戏相关的线格式类型
 *
 * 契约来源（修改任一侧时必须同步）：
 * - apps/server/src/module/post/game/entities/game.entity.ts
 * - apps/server/src/module/post/game/game.service.ts（articleCount 实时统计挂载）
 * - apps/server/src/module/post/game/dto/index.ts（ListPostGameDto）
 */
import type { PagingParams } from './api';

/** 游戏简介与别名/译名的语言（BCP-47 简写；与 post_game 的 5 个简介列、5 个别名列一一对应，数组顺序即缺省回退优先级） */
export const GAME_DESCRIPTION_LANGS = ['zh-Hans', 'zh-Hant', 'en', 'ja', 'ko'] as const;
export type GameDescriptionLang = (typeof GAME_DESCRIPTION_LANGS)[number];

/** 商店链接项（platform 为商店/平台名，如 Steam、DLsite） */
export interface GameStoreLink {
  platform: string;
  url: string;
}

const STORE_PLATFORM_DOMAINS: Array<[RegExp, string]> = [
  [/store\.steampowered\.com|steamcommunity\.com/i, 'Steam'],
  [/dlsite\.com/i, 'DLsite'],
  [/fanza\.co\.jp|dmm\.com/i, 'FANZA'],
  [/epicgames\.com/i, 'Epic'],
  [/gog\.com/i, 'GOG'],
  [/itch\.io/i, 'itch.io'],
  [/booth\.pm/i, 'BOOTH'],
];

const HTTP_URL_PATTERN = /^https?:\/\/\S+$/;

/** 按域名识别商店平台名，未识别返回空串（由调用方决定兜底文案） */
export function detectStorePlatform(url: string): string {
  return STORE_PLATFORM_DOMAINS.find(([pattern]) => pattern.test(url))?.[1] || '';
}

/** 展示端读取商店链接：只放行 http/https，优先 storeLinks，旧数据回退单链接 storeUrl */
export function getGameStoreLinks(source: { storeLinks?: GameStoreLink[] | null; storeUrl?: string | null }): GameStoreLink[] {
  const list = Array.isArray(source.storeLinks) ? source.storeLinks : [];
  const valid = list.filter((item) => item?.url && HTTP_URL_PATTERN.test(item.url));
  if (valid.length) return valid;
  const legacy = source.storeUrl || '';
  return HTTP_URL_PATTERN.test(legacy) ? [{ platform: '商店页面', url: legacy }] : [];
}

/**
 * 游戏资料同步字段名（server PostGameEntity 属性名；覆盖同步来源可抓取的资料字段）
 */
export type GameSyncField =
  | 'developer'
  | 'publisher'
  | 'releaseDate'
  | 'languages'
  | 'ageRating'
  | 'fileSize'
  | 'originalName'
  | 'cover'
  | 'storeLinks'
  | 'aliasesZhHans'
  | 'aliasesZhHant'
  | 'aliasesEn'
  | 'aliasesJa'
  | 'aliasesKo'
  | 'genres'
  | 'platforms'
  | 'descriptionZhHans'
  | 'descriptionZhHant'
  | 'descriptionEn'
  | 'descriptionJa'
  | 'descriptionKo';

/** 同步自动补齐的记录项（只读审计） */
export interface GameSyncAutoFilledItem {
  field: GameSyncField;
  label: string;
  value: string;
}

/** 同步冲突项（库里已有值且与抓取值不一致，保留现值等待采用或忽略） */
export interface GameSyncConflictItem {
  field: GameSyncField;
  label: string;
  currentValue: string;
  suggestedValue: string;
  status: 'pending' | 'adopted' | 'ignored';
}

/** 冲突提醒分组中的冲突条目（带所属同步记录 ID） */
export interface GameSyncConflictEntry extends GameSyncConflictItem {
  recordId: number;
}

/** 冲突提醒按游戏分组（取每个游戏最新一次同步记录中的待处理冲突） */
export interface GameSyncConflictGroup {
  gameId: number;
  gameName: string;
  gameIcon: string | null;
  recordId: number;
  syncedAt: string | null;
  conflicts: GameSyncConflictEntry[];
}

/** 同步记录列表项（最近历史，供自动补齐审计与失败排查） */
export interface GameSyncRecordItem {
  id: number;
  gameId: number;
  gameName: string;
  gameIcon: string | null;
  source: string;
  triggerType: GameSyncTriggerType;
  operator: string;
  status: 'success' | 'failed';
  errorMessage: string | null;
  autoFilled: GameSyncAutoFilledItem[];
  autoFilledCount: number;
  conflictCount: number;
  pendingConflictCount: number;
  syncedAt: string | null;
}

export type GameSyncTriggerType = 'manual' | 'schedule';

export interface GameSyncSummary {
  pendingGames: number;
  pendingConflicts: number;
  totalRecords: number;
  failedRecords: number;
}

export interface GameSyncOverview {
  summary: GameSyncSummary;
  conflictGroups: GameSyncConflictGroup[];
  records: GameSyncRecordItem[];
}

/** 单条手动同步结果 */
export interface GameSyncResult {
  recordId: number;
  gameId: number;
  gameName: string;
  autoFilled: GameSyncAutoFilledItem[];
  conflicts: GameSyncConflictItem[];
}

/**
 * 游戏线格式类型（PostGameEntity 的 JSON 序列化形状）
 *
 * 游戏库是管理端维护的全局目录（无归属用户、无发布/审核流程），任何作者都可把文章关联到正常状态的游戏。
 * articleCount 为非表列的实时统计值（guest 端点只计已发布文章）；为兼容表单模型等局部场景字段全部可选。
 */
export interface Game {
  id?: number;
  /** 游戏主名称（前台与列表展示名） */
  name?: string;
  /** 封面（相对上传路径，展示时需拼 apiBase） */
  cover?: string;
  /** 游戏图标（方形小图，相对上传路径，用于列表缩略与外部应用对齐） */
  icon?: string;
  /** 全部语言别名/译名的聚合串（只读兼容字段：server 按语言顺序拼接 5 个语言别名列返回） */
  aliases?: string | null;
  /** 别名/译名（简体中文，多个用逗号分隔） */
  aliasesZhHans?: string;
  /** 别名/译名（繁体中文，多个用逗号分隔） */
  aliasesZhHant?: string;
  /** 别名/译名（英文，多个用逗号分隔） */
  aliasesEn?: string;
  /** 别名/译名（日文，多个用逗号分隔） */
  aliasesJa?: string;
  /** 别名/译名（韩文，多个用逗号分隔） */
  aliasesKo?: string;
  /** 发售平台/售卖商店（字典 game_platform 的值，如 Steam、DLsite，多个用逗号分隔） */
  platforms?: string;
  /** 发售日期（YYYY-MM-DD，未定为 null） */
  releaseDate?: string | null;
  /** 首条商店链接（由 storeLinks 首项自动同步，兼容旧版单链接读取） */
  storeUrl?: string | null;
  /** 商店链接列表（支持多平台售卖链接） */
  storeLinks?: GameStoreLink[] | null;
  /** Steam AppID（外部应用匹配键，SaveHub 等外部应用按此对齐；管理端可从商店链接自动识别） */
  steamAppId?: number;
  /** DLsite 作品编号（外部来源匹配键，如 RJ01234567；管理端可从商店链接自动识别） */
  dlsiteId?: string;
  /** 首发名（游戏首发时的原始名称） */
  originalName?: string;
  /** 类型（字典 game_genre 的值，多个用逗号分隔） */
  genres?: string;
  /** 年龄判定（字典 game_age_rating 的值，如 18+） */
  ageRating?: string;
  /** 支持语言（字典 game_language 的值，多个用逗号分隔） */
  languages?: string;
  /** 游戏容量（如 1.12 GB） */
  fileSize?: string;
  /** 版本号（如 v1.0） */
  version?: string;
  /** 发行商 */
  publisher?: string;
  /** 开发商 */
  developer?: string;
  /** 游戏简介（简体中文） */
  descriptionZhHans?: string;
  /** 游戏简介（繁体中文） */
  descriptionZhHant?: string;
  /** 游戏简介（英文） */
  descriptionEn?: string;
  /** 游戏简介（日文） */
  descriptionJa?: string;
  /** 游戏简介（韩文） */
  descriptionKo?: string;
  /** 游戏简介的解析展示文本（server 按 lang 或默认回退链从各语言简介列解析；游客详情另含各语言原字段） */
  description?: string;
  /** 关联文章数量（server 恒返回，guest 端点为已发布文章的实时统计值） */
  articleCount?: number;
  sort?: number;
  /** 以下为 BaseEntity 通用列 */
  delFlag?: string;
  /** 数据状态（0 正常 1 停用） */
  status?: string;
  createBy?: string;
  createTime?: string | null;
  updateBy?: string;
  updateTime?: string | null;
  remark?: string;
}

/**
 * 游戏列表查询参数（对应 server ListPostGameDto）
 */
export interface GameQueryParams extends PagingParams {
  /** 游戏主名称模糊搜索（同时匹配首发名与 5 个语言别名/译名列） */
  name?: string;
  /** 数据状态（0 正常 1 停用） */
  status?: string;
  /** 类型（字典 game_genre 值，包含匹配） */
  genres?: string;
  /** 发售平台（字典 game_platform 值，包含匹配） */
  platforms?: string;
  /** 年龄判定（字典 game_age_rating 值，精确匹配） */
  ageRating?: string;
  /** 支持语言（字典 game_language 值，包含匹配） */
  languages?: string;
  /** 发售日期起（YYYY-MM-DD，含当天） */
  releaseDateBegin?: string;
  /** 发售日期止（YYYY-MM-DD，含当天） */
  releaseDateEnd?: string;
  /** 录入时间起（YYYY-MM-DD 或完整时间） */
  createTimeBegin?: string;
  /** 录入时间止（YYYY-MM-DD 或完整时间，纯日期自动含当天收尾） */
  createTimeEnd?: string;
  /** 简介语言（游客接口可选：zh-Hans / zh-Hant / en / ja / ko 或常见 locale，如 zh-CN、en-US；缺省按简体中文优先回退） */
  lang?: string;
}
