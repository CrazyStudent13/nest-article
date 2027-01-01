import {
  detectStorePlatform,
  getGameStoreLinks,
  type GameStoreLink,
  type GameSyncAutoFilledItem,
  type GameSyncConflictItem,
  type GameSyncField,
} from '@nest-article/shared';

/** 同步来源抓取并清洗后的游戏资料（字段名与 PostGameEntity 属性一致） */
export interface GameSyncFetched {
  originalName?: string;
  developer?: string;
  publisher?: string;
  releaseDate?: string;
  languages?: string;
  ageRating?: string;
  fileSize?: string;
  genres?: string;
  platforms?: string;
  aliasesZhHans?: string;
  aliasesZhHant?: string;
  aliasesEn?: string;
  aliasesJa?: string;
  aliasesKo?: string;
  cover?: string;
  storeUrl?: string;
  descriptionZhHans?: string;
  descriptionZhHant?: string;
  descriptionEn?: string;
  descriptionJa?: string;
  descriptionKo?: string;
}

/** 参与同步判定的现有游戏字段 */
export interface GameSyncTarget {
  id?: number;
  steamAppId?: number | null;
  cover?: string | null;
  storeUrl?: string | null;
  storeLinks?: GameStoreLink[] | null;
  originalName?: string | null;
  developer?: string | null;
  publisher?: string | null;
  releaseDate?: string | null;
  languages?: string | null;
  ageRating?: string | null;
  fileSize?: string | null;
  genres?: string | null;
  platforms?: string | null;
  aliasesZhHans?: string | null;
  aliasesZhHant?: string | null;
  aliasesEn?: string | null;
  aliasesJa?: string | null;
  aliasesKo?: string | null;
  descriptionZhHans?: string | null;
  descriptionZhHant?: string | null;
  descriptionEn?: string | null;
  descriptionJa?: string | null;
  descriptionKo?: string | null;
}

export type GameSyncUpdates = Partial<
  Pick<
    GameSyncTarget,
    | 'cover'
    | 'storeLinks'
    | 'storeUrl'
    | 'originalName'
    | 'developer'
    | 'publisher'
    | 'releaseDate'
    | 'languages'
    | 'ageRating'
    | 'fileSize'
    | 'genres'
    | 'platforms'
    | 'aliasesZhHans'
    | 'aliasesZhHant'
    | 'aliasesEn'
    | 'aliasesJa'
    | 'aliasesKo'
    | 'descriptionZhHans'
    | 'descriptionZhHant'
    | 'descriptionEn'
    | 'descriptionJa'
    | 'descriptionKo'
  >
>;

export const GAME_SYNC_FIELD_LABELS: Record<GameSyncField, string> = {
  developer: '开发商',
  publisher: '发行商',
  releaseDate: '发售日期',
  languages: '支持语言',
  ageRating: '年龄分级',
  fileSize: '游戏容量',
  originalName: '首发名',
  cover: '封面',
  storeLinks: '商店链接',
  aliasesZhHans: '别名（简体中文）',
  aliasesZhHant: '别名（繁体中文）',
  aliasesEn: '别名（English）',
  aliasesJa: '别名（日本語）',
  aliasesKo: '别名（한국어）',
  genres: '类型',
  platforms: '发售平台',
  descriptionZhHans: '简介（简体中文）',
  descriptionZhHant: '简介（繁体中文）',
  descriptionEn: '简介（English）',
  descriptionJa: '简介（日本語）',
  descriptionKo: '简介（한국어）',
};

export type GameSyncConflictField =
  | 'developer'
  | 'publisher'
  | 'releaseDate'
  | 'languages'
  | 'ageRating'
  | 'fileSize'
  | 'descriptionZhHans'
  | 'descriptionZhHant'
  | 'descriptionEn'
  | 'descriptionJa'
  | 'descriptionKo';

export type GameSyncFillOnlyField = 'originalName' | 'cover' | 'storeLinks';

export type GameSyncMergeField =
  | 'aliasesZhHans'
  | 'aliasesZhHant'
  | 'aliasesEn'
  | 'aliasesJa'
  | 'aliasesKo'
  | 'genres'
  | 'platforms';

/** 参与「空值补齐 + 已有值冲突比对」的字段 */
export const GAME_SYNC_CONFLICT_FIELDS: GameSyncConflictField[] = [
  'developer',
  'publisher',
  'releaseDate',
  'languages',
  'ageRating',
  'fileSize',
  'descriptionZhHans',
  'descriptionZhHant',
  'descriptionEn',
  'descriptionJa',
  'descriptionKo',
];

/** 仅空值补齐、已有值不报冲突的字段（首发名/封面/商店链接差异不代表资料错误，避免噪声） */
export const GAME_SYNC_FILL_ONLY_FIELDS: GameSyncFillOnlyField[] = ['originalName', 'cover', 'storeLinks'];

/** 多值字段：保留现有值并追加缺失项（别名按语言补齐，类型/平台按字典项合并） */
export const GAME_SYNC_MERGE_FIELDS: GameSyncMergeField[] = [
  'aliasesZhHans',
  'aliasesZhHant',
  'aliasesEn',
  'aliasesJa',
  'aliasesKo',
  'genres',
  'platforms',
];

export const GAME_SYNC_FIELDS: GameSyncField[] = [
  'developer',
  'publisher',
  'releaseDate',
  'languages',
  'ageRating',
  'fileSize',
  'originalName',
  'cover',
  'storeLinks',
  'aliasesZhHans',
  'aliasesZhHant',
  'aliasesEn',
  'aliasesJa',
  'aliasesKo',
  'genres',
  'platforms',
  'descriptionZhHans',
  'descriptionZhHant',
  'descriptionEn',
  'descriptionJa',
  'descriptionKo',
];

export interface GameSyncDiff {
  updates: GameSyncUpdates;
  autoFilled: GameSyncAutoFilledItem[];
  conflicts: GameSyncConflictItem[];
}

const isBlank = (value: unknown): boolean => value == null || String(value).trim() === '';

/** 公司名多值分隔符统一（逗号/顿号/分号）并压缩空白，用于比对不用于落库 */
const normalizeCompany = (value?: string | null): string =>
  (value ?? '')
    .replace(/[、，;；]/g, ',')
    .split(',')
    .map((item) => item.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(',');

/** 语言列表按集合去重排序比对，避免顺序差异误报冲突 */
const normalizeLanguages = (value?: string | null): string =>
  Array.from(
    new Set(
      (value ?? '')
        .split(/[,，]/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  )
    .sort()
    .join(',');

/** 容量忽略空格、单位大小写与多余小数零后比对 */
const normalizeFileSize = (value?: string | null): string => {
  const text = (value ?? '').trim();
  const match = /^(\d+(?:[.,]\d+)?)\s*([a-zA-Z]+)$/.exec(text);
  if (!match) return text;
  const number = Number(match[1].replace(',', '.'));
  return Number.isFinite(number) ? `${number} ${match[2].toUpperCase()}` : text;
};

/** 简介忽略换行符风格与行尾空白后比对 */
const normalizeDescription = (value?: string | null): string =>
  (value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .trim();

const isSameFieldValue = (field: GameSyncConflictField, current: string, fetched: string): boolean => {
  if (field === 'developer' || field === 'publisher') {
    return normalizeCompany(current) === normalizeCompany(fetched);
  }
  if (field === 'languages') {
    return normalizeLanguages(current) === normalizeLanguages(fetched);
  }
  if (field === 'fileSize') {
    return normalizeFileSize(current) === normalizeFileSize(fetched);
  }
  if (field.startsWith('description')) {
    return normalizeDescription(current) === normalizeDescription(fetched);
  }
  return current.trim() === fetched.trim();
};

const splitCsvValues = (value?: string | null): string[] =>
  (value ?? '')
    .split(/[,，;；]/)
    .map((item) => item.trim())
    .filter(Boolean);

const MERGE_FIELD_MAX_LENGTH: Record<GameSyncMergeField, number> = {
  aliasesZhHans: 255,
  aliasesZhHant: 255,
  aliasesEn: 255,
  aliasesJa: 255,
  aliasesKo: 255,
  genres: 255,
  platforms: 128,
};

const STEAM_APP_LINK_PATTERN = /store\.steampowered\.com\/app\/(\d+)/i;
const DLSITE_WORK_LINK_PATTERN = /dlsite\.com\/\S*product_id\/([a-z]{2,4}\d{5,10})/i;

const trimStoreUrl = (url: string): string => url.trim().replace(/\/+$/, '');

/** 同一商店的链接去重比对：Steam 按 AppID、DLsite 按作品编号，忽略查询串与链接细节差异 */
const buildStoreLinkMatcher = (fetchedUrl: string): ((currentUrl: string) => boolean) | null => {
  const steamMatch = STEAM_APP_LINK_PATTERN.exec(fetchedUrl);
  if (steamMatch) {
    const appId = Number(steamMatch[1]);
    return (currentUrl) => {
      const match = STEAM_APP_LINK_PATTERN.exec(currentUrl);
      return !!match && Number(match[1]) === appId;
    };
  }
  const dlsiteMatch = DLSITE_WORK_LINK_PATTERN.exec(fetchedUrl);
  if (dlsiteMatch) {
    const workId = dlsiteMatch[1].toUpperCase();
    return (currentUrl) => {
      const match = DLSITE_WORK_LINK_PATTERN.exec(currentUrl);
      return !!match && match[1].toUpperCase() === workId;
    };
  }
  return null;
};

/**
 * 对比现有游戏资料与抓取资料：
 * - 冲突字段：空值自动写入；已有值与抓取值不同则保留现值并生成待处理冲突；一致忽略
 * - 仅补齐字段：首发名/封面仅在空时写入；商店链接缺少对应商店项时追加并同步首条 storeUrl
 * - 多值字段：别名/类型/平台保留现有值并追加缺失项（别名可与主名称相同），不产生冲突
 */
export function buildGameSyncDiff(game: GameSyncTarget, fetched: GameSyncFetched): GameSyncDiff {
  const updates: GameSyncUpdates = {};
  const autoFilled: GameSyncAutoFilledItem[] = [];
  const conflicts: GameSyncConflictItem[] = [];

  for (const field of GAME_SYNC_CONFLICT_FIELDS) {
    const fetchedValue = String(fetched[field] ?? '').trim();
    if (!fetchedValue) continue;
    const currentRaw = game[field] == null ? '' : String(game[field]);
    if (isBlank(currentRaw)) {
      updates[field] = fetchedValue;
      autoFilled.push({ field, label: GAME_SYNC_FIELD_LABELS[field], value: fetchedValue });
      continue;
    }
    if (!isSameFieldValue(field, currentRaw, fetchedValue)) {
      conflicts.push({
        field,
        label: GAME_SYNC_FIELD_LABELS[field],
        currentValue: currentRaw.trim(),
        suggestedValue: fetchedValue,
        status: 'pending',
      });
    }
  }

  const originalName = String(fetched.originalName ?? '').trim();
  if (
    originalName &&
    Array.from(originalName).length <= 255 &&
    isBlank(game.originalName)
  ) {
    updates.originalName = originalName;
    autoFilled.push({ field: 'originalName', label: GAME_SYNC_FIELD_LABELS.originalName, value: originalName });
  }

  for (const field of GAME_SYNC_MERGE_FIELDS) {
    const fetchedRaw = String(fetched[field] ?? '').trim();
    if (!fetchedRaw) continue;
    const fetchedTokens = splitCsvValues(fetchedRaw);
    if (fetchedTokens.length === 0) continue;
    const currentRaw = game[field] == null ? '' : String(game[field]);
    const currentTokens = splitCsvValues(currentRaw);
    const isAlias = field.startsWith('aliases');
    const seen = new Set(currentTokens.map((token) => (isAlias ? token.toLowerCase() : token)));
    const additions: string[] = [];
    for (const token of fetchedTokens) {
      const key = isAlias ? token.toLowerCase() : token;
      if (seen.has(key)) continue;
      seen.add(key);
      additions.push(token);
    }
    if (additions.length === 0) continue;
    const nextValue = [...currentTokens, ...additions].join(',');
    if (Array.from(nextValue).length > MERGE_FIELD_MAX_LENGTH[field]) continue;
    updates[field] = nextValue;
    autoFilled.push({ field, label: GAME_SYNC_FIELD_LABELS[field], value: nextValue });
  }

  const cover = String(fetched.cover ?? '').trim();
  if (cover && /^https?:\/\/\S+$/.test(cover) && isBlank(game.cover)) {
    updates.cover = cover;
    autoFilled.push({ field: 'cover', label: GAME_SYNC_FIELD_LABELS.cover, value: cover });
  }

  const storeUrl = String(fetched.storeUrl ?? '').trim();
  if (storeUrl && /^https?:\/\/\S+$/.test(storeUrl)) {
    const currentLinks = getGameStoreLinks(game);
    const fetchedKey = trimStoreUrl(storeUrl);
    const sameStoreLink = buildStoreLinkMatcher(storeUrl);
    const hasSameLink = currentLinks.some((link) => {
      const currentKey = trimStoreUrl(link.url || '');
      return currentKey === fetchedKey || (sameStoreLink ? sameStoreLink(currentKey) : false);
    });
    if (!hasSameLink) {
      const platform = detectStorePlatform(storeUrl) || '商店';
      const nextLinks: GameStoreLink[] = [...currentLinks, { platform, url: storeUrl }];
      updates.storeLinks = nextLinks;
      updates.storeUrl = nextLinks[0]?.url || storeUrl;
      autoFilled.push({ field: 'storeLinks', label: GAME_SYNC_FIELD_LABELS.storeLinks, value: storeUrl });
    }
  }

  return { updates, autoFilled, conflicts };
}

/** 定时同步挑选下一条：从未同步过的优先，其次最早同步过的；同时间按游戏 ID 升序保证轮转稳定 */
export function pickNextGameForSchedule<T extends { id: number }>(
  games: T[],
  lastSyncedAtByGame: Map<number, number>,
): T | undefined {
  if (games.length === 0) return undefined;
  return [...games].sort((a, b) => {
    const timeA = lastSyncedAtByGame.get(a.id) ?? 0;
    const timeB = lastSyncedAtByGame.get(b.id) ?? 0;
    return timeA - timeB || a.id - b.id;
  })[0];
}

/** 本地时区当月 1 日 00:00 的时间戳（按月校对窗口起点） */
export function getMonthStartTimestamp(now: Date = new Date()): number {
  return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
}

/**
 * 按月窗口挑选下一条：只考虑本月尚未同步过的游戏（最新同步记录早于当月起点，从未同步视为待同步），
 * 窗口内仍按「从未同步优先、其次最早同步、同时间 ID 升序」轮转；本月全部同步过后返回 undefined
 */
export function pickNextGameForMonthlySchedule<T extends { id: number }>(
  games: T[],
  lastSyncedAtByGame: Map<number, number>,
  now: Date = new Date(),
): T | undefined {
  const monthStart = getMonthStartTimestamp(now);
  const pending = games.filter((game) => (lastSyncedAtByGame.get(game.id) ?? 0) < monthStart);
  return pickNextGameForSchedule(pending, lastSyncedAtByGame);
}
