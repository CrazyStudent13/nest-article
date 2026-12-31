import type { GameSyncFetched } from './game-sync.util';

export type SteamDetailsLang = 'english' | 'schinese' | 'tchinese' | 'japanese' | 'koreana';

export interface SteamAppDetailsPayload {
  name?: string;
  short_description?: string;
  detailed_description?: string;
  developers?: string[];
  publishers?: string[];
  release_date?: { coming_soon?: boolean; date?: string };
  supported_languages?: string;
  header_image?: string;
  required_age?: number | string;
  ratings?: Record<string, { rating?: string; required_age?: number | string } | null>;
  content_descriptors?: { ids?: Array<number | string>; notes?: string | null } | null;
  genres?: Array<{ id?: string; description?: string }>;
  pc_requirements?: { minimum?: string; recommended?: string } | string[] | null;
}

export const STEAM_DETAILS_LANGS: SteamDetailsLang[] = ['english', 'schinese', 'tchinese', 'japanese', 'koreana'];

export const STEAM_DESCRIPTION_FIELD_BY_LANG: Record<
  SteamDetailsLang,
  'descriptionEn' | 'descriptionZhHans' | 'descriptionZhHant' | 'descriptionJa' | 'descriptionKo'
> = {
  english: 'descriptionEn',
  schinese: 'descriptionZhHans',
  tchinese: 'descriptionZhHant',
  japanese: 'descriptionJa',
  koreana: 'descriptionKo',
};

export const STEAM_ALIAS_FIELD_BY_LANG: Record<
  SteamDetailsLang,
  'aliasesEn' | 'aliasesZhHans' | 'aliasesZhHant' | 'aliasesJa' | 'aliasesKo'
> = {
  english: 'aliasesEn',
  schinese: 'aliasesZhHans',
  tchinese: 'aliasesZhHant',
  japanese: 'aliasesJa',
  koreana: 'aliasesKo',
};

const STEAM_GENRE_NAME_MAP: Record<string, string> = {
  action: '动作',
  adventure: '冒险',
  casual: '休闲',
  rpg: '角色扮演',
  simulation: '模拟经营',
  strategy: '策略',
  sports: '体育',
  'sexual content': '成人向',
  'adult only': '成人向',
};

const DICTIONARY_LANGUAGE_ORDER = ['简体中文', '繁体中文', '日语', '英语', '韩语'];

const STEAM_LANGUAGE_NAME_MAP: Record<string, string> = {
  english: '英语',
  japanese: '日语',
  korean: '韩语',
  'simplified chinese': '简体中文',
  'chinese (simplified)': '简体中文',
  'traditional chinese': '繁体中文',
  'chinese (traditional)': '繁体中文',
};

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const trimByCodePoints = (value: string, maxLength: number): string =>
  Array.from(value).slice(0, maxLength).join('');

const decodeCodePoint = (codePoint: number): string =>
  Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : '';

/** 解码 Steam 文本里的常见 HTML 实体（先解 &amp; 之外的实体，避免二次解码） */
export function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => decodeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => decodeCodePoint(Number(dec)))
    .replace(/&amp;/gi, '&');
}

/** 清洗 Steam HTML 简介为纯文本：去脚本样式与标签、保留换行、解码实体并限制长度 */
export function cleanSteamText(value?: string | null, maxLength = 5000): string {
  const raw = (value ?? '').trim();
  if (!raw) return '';
  const withBreaks = raw
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<[^>]*>/g, '');
  const normalized = decodeHtmlEntities(withBreaks)
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return trimByCodePoints(normalized, maxLength);
}

/** 解析 Steam 发售日期为 YYYY-MM-DD；仅年份/季度或无法识别时返回 undefined */
export function parseSteamReleaseDate(raw?: string | null): string | undefined {
  const text = (raw ?? '').trim();
  if (!text) return undefined;

  const format = (year: number, month: number, day: number): string | undefined => {
    if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
      return undefined;
    }
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };

  const ymd = /^(\d{4})\s*[年/.-]\s*(\d{1,2})\s*[月/.-]\s*(\d{1,2})\s*日?$/.exec(text);
  if (ymd) return format(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));

  const dayMonthYear = /^(\d{1,2})\s+([a-zA-Z]+)\.?,?\s+(\d{4})$/.exec(text);
  if (dayMonthYear) {
    const month = MONTHS[dayMonthYear[2].slice(0, 3).toLowerCase()];
    if (month) return format(Number(dayMonthYear[3]), month, Number(dayMonthYear[1]));
  }

  const monthDayYear = /^([a-zA-Z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(text);
  if (monthDayYear) {
    const month = MONTHS[monthDayYear[1].slice(0, 3).toLowerCase()];
    if (month) return format(Number(monthDayYear[3]), month, Number(monthDayYear[2]));
  }

  return undefined;
}

/**
 * 解析 Steam supported_languages 为字典 game_language 的逗号串（仅保留字典已有的 5 种语言，按字典顺序输出）
 * 输入含 HTML 标签与 * 音频标记，先处理 <br> 再按逗号拆项
 */
export function parseSteamSupportedLanguages(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const plain = decodeHtmlEntities(
    raw
      .replace(/<br\s*\/?>/gi, ',')
      .replace(/<[^>]*>/g, ''),
  );
  const matched = new Set<string>();
  for (const token of plain.split(',')) {
    const name = token
      .replace(/\*+$/g, '')
      .trim()
      .toLowerCase();
    const label = STEAM_LANGUAGE_NAME_MAP[name];
    if (label) matched.add(label);
  }
  const languages = DICTIONARY_LANGUAGE_ORDER.filter((label) => matched.has(label));
  return languages.length ? languages.join(',') : undefined;
}

const normalizeCompanyNames = (names?: string[]): string =>
  trimByCodePoints(
    (names ?? [])
      .map((name) =>
        decodeHtmlEntities(String(name ?? ''))
          .replace(/\s+/g, ' ')
          .trim(),
      )
      .filter(Boolean)
      .join('、'),
    128,
  );

const cleanSteamName = (value?: string | null): string =>
  trimByCodePoints(
    decodeHtmlEntities(String(value ?? '').replace(/<[^>]*>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim(),
    255,
  );

/**
 * 解析 Steam 年龄限制为字典 game_age_rating 值：
 * 汇总 required_age 与各评级机构的 required_age/数字分级取最高年龄，
 * 并结合 content_descriptors：含裸露/色情内容（1/3/4）固定 18+，暴力或成人内容（2/5）至少 16+
 */
export function parseSteamAgeRating(
  payload?: Pick<SteamAppDetailsPayload, 'required_age' | 'ratings' | 'content_descriptors'> | null,
): string | undefined {
  if (!payload) return undefined;
  const ages: number[] = [];
  let hasAgeSignal = false;
  const hasRaw = (value: unknown) => value !== undefined && value !== null && String(value).trim() !== '';
  const addAge = (value: unknown) => {
    const age = typeof value === 'number' ? value : Number(String(value ?? '').trim());
    if (!Number.isFinite(age) || age < 0 || age > 30) return;
    hasAgeSignal = true;
    ages.push(age);
  };

  if (hasRaw(payload.required_age)) addAge(payload.required_age);
  for (const entry of Object.values(payload.ratings ?? {})) {
    if (!entry || typeof entry !== 'object') continue;
    if (hasRaw(entry.required_age)) addAge(entry.required_age);
    const rating = String(entry.rating ?? '').trim();
    if (/^\d{1,2}$/.test(rating)) addAge(rating);
    else if (/^(r18|z)$/i.test(rating)) {
      hasAgeSignal = true;
      ages.push(18);
    }
  }

  const descriptorIds = new Set(
    (Array.isArray(payload.content_descriptors?.ids) ? payload.content_descriptors.ids : [])
      .map((id) => Number(id))
      .filter((id) => Number.isFinite(id)),
  );
  // 1=部分裸露或色情内容 2=频繁暴力或血腥 3=仅限成人的色情内容 4=频繁裸露或色情内容 5=常见成人内容
  if ([1, 3, 4].some((id) => descriptorIds.has(id))) return '18+';
  let descriptorFloor = 0;
  if ([2, 5].some((id) => descriptorIds.has(id))) {
    descriptorFloor = 16;
    hasAgeSignal = true;
  }

  if (!hasAgeSignal) return undefined;
  const maxAge = Math.max(ages.length > 0 ? Math.max(...ages) : 0, descriptorFloor);
  if (maxAge <= 0) return '全年龄';
  if (maxAge <= 12) return '12+';
  if (maxAge <= 14) return '14+';
  if (maxAge <= 16) return '16+';
  return '18+';
}

/** 从 Steam PC 配置要求中解析 Minimal/推荐配置的硬盘容量，输出「数值 单位」（GB/MB/KB） */
export function parseSteamFileSize(
  requirements?: SteamAppDetailsPayload['pc_requirements'],
): string | undefined {
  if (!requirements) return undefined;
  let html = '';
  if (typeof requirements === 'string') {
    html = requirements;
  } else if (Array.isArray(requirements)) {
    return undefined;
  } else {
    html = [requirements.minimum, requirements.recommended]
      .filter((item): item is string => typeof item === 'string')
      .join('\n');
  }
  if (!html.trim()) return undefined;

  const plain = decodeHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(li|p|div)>/gi, '\n')
      .replace(/<[^>]*>/g, ' '),
  ).replace(/\s+/g, ' ');
  const match =
    /(?:storage(?:\s+space)?|hard\s+drive(?:\s+space)?|hard\s+disk(?:\s+space)?)\s*[:：-]?\s*(\d+(?:[.,]\d+)?)\s*(GB|MB|KB)\b/i.exec(
      plain,
    );
  if (!match) return undefined;
  const number = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(number) || number <= 0) return undefined;
  return `${number} ${match[2].toUpperCase()}`;
}

/** 映射 Steam 英文类型为字典 game_genre 值，忽略未收录类型 */
export function parseSteamGenres(genres?: SteamAppDetailsPayload['genres']): string | undefined {
  if (!Array.isArray(genres)) return undefined;
  const matched: string[] = [];
  for (const item of genres) {
    const description =
      typeof item === 'string' ? item : (item as { description?: string } | null)?.description;
    const label = STEAM_GENRE_NAME_MAP[String(description ?? '').trim().toLowerCase()];
    if (label && !matched.includes(label)) matched.push(label);
  }
  return matched.length > 0 ? matched.join(',') : undefined;
}

const pickSteamDescription = (payload?: SteamAppDetailsPayload | null): string =>
  cleanSteamText(payload?.short_description, 5000) || cleanSteamText(payload?.detailed_description, 5000);

/** 把 Steam 五语言 appdetails 响应归一为同步字段（基础信息取英文响应，简介与名称按语言分别提取） */
export function buildSteamFetched(
  steamAppId: number,
  detailsByLang: Partial<Record<SteamDetailsLang, SteamAppDetailsPayload | null>>,
): GameSyncFetched {
  const base = STEAM_DETAILS_LANGS.map((lang) => detailsByLang[lang]).find((item): item is SteamAppDetailsPayload => !!item);
  const storeUrl = `https://store.steampowered.com/app/${steamAppId}/`;
  const out: GameSyncFetched = { storeUrl };
  if (!base) return out;

  const originalName = cleanSteamName(base.name);
  if (originalName) out.originalName = originalName;
  const developer = normalizeCompanyNames(base.developers);
  if (developer) out.developer = developer;
  const publisher = normalizeCompanyNames(base.publishers);
  if (publisher) out.publisher = publisher;
  const releaseDate = parseSteamReleaseDate(base.release_date?.date);
  if (releaseDate) out.releaseDate = releaseDate;
  const languages = parseSteamSupportedLanguages(base.supported_languages);
  if (languages) out.languages = languages;
  const ageRating = parseSteamAgeRating(base);
  if (ageRating) out.ageRating = ageRating;
  const fileSize = parseSteamFileSize(base.pc_requirements);
  if (fileSize) out.fileSize = fileSize;
  const genres = parseSteamGenres(base.genres);
  if (genres) out.genres = genres;
  out.platforms = 'Steam';

  const headerImage = String(base.header_image ?? '').trim();
  if (headerImage && /^https?:\/\/\S+$/.test(headerImage) && Array.from(headerImage).length <= 255) {
    out.cover = headerImage;
  }

  const englishNameKey = cleanSteamName(detailsByLang.english?.name).toLowerCase();
  const englishDescription = pickSteamDescription(detailsByLang.english);
  for (const lang of STEAM_DETAILS_LANGS) {
    const payload = detailsByLang[lang];
    const name = cleanSteamName(payload?.name);
    // Steam 对缺少本地化的语言会直接回退返回英文内容，与英文相同则不再写入别名/简介造成重复
    if (name && (lang === 'english' || !englishNameKey || name.toLowerCase() !== englishNameKey)) {
      out[STEAM_ALIAS_FIELD_BY_LANG[lang]] = name;
    }
    const description = pickSteamDescription(payload);
    if (description && (lang === 'english' || !englishDescription || description !== englishDescription)) {
      out[STEAM_DESCRIPTION_FIELD_BY_LANG[lang]] = description;
    }
  }
  return out;
}
