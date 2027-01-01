import type { GameSyncFetched } from './game-sync.util';
import { cleanSourceText, decodeHtmlEntities, trimByCodePoints } from './text.util';

export type DlsiteSite = 'maniax' | 'pro' | 'books';

export interface DlsiteProductPayload {
  workno?: string;
  work_name?: string;
  work_name_masked?: string;
  maker_name?: string;
  circle_name?: string;
  regist_date?: string;
  age_category?: number | string | null;
  age_category_string?: string;
  genres?: Array<string | { id?: number | string; name?: string } | null>;
  image_main?: string | { url?: string } | null;
  intro_s?: string;
  intro?: string;
  description?: string;
}

export const DLSITE_WORK_ID_PATTERN = /^[A-Za-z]{2,4}\d{5,10}$/;

/** 归一 DLsite 作品编号：去空白转大写；格式不合法返回空串 */
export function normalizeDlsiteWorkId(raw?: string | null): string {
  const value = String(raw ?? '').trim().toUpperCase();
  return DLSITE_WORK_ID_PATTERN.test(value) ? value : '';
}

/** 按作品编号前缀推断 DLsite 站点路径：RJ 同人（maniax）、VJ 美少女游戏（pro）、BJ 漫画（books），其余默认 maniax */
export function resolveDlsiteSite(workno: string): DlsiteSite {
  const prefix = String(workno ?? '').trim().slice(0, 2).toUpperCase();
  if (prefix === 'VJ') return 'pro';
  if (prefix === 'BJ') return 'books';
  return 'maniax';
}

export function buildDlsiteWorkUrl(workno: string, site: DlsiteSite = resolveDlsiteSite(workno)): string {
  return `https://www.dlsite.com/${site}/work/=/product_id/${workno}.html`;
}

const DLSITE_AGE_RATING_MAP: Record<string, string> = {
  '1': '全年龄',
  '2': '16+',
  '3': '18+',
};

/** 解析 DLsite 年龄分级为字典 game_age_rating 值：1 全年龄、2（R15）归入 16+ 档、3（R18）为 18+ */
export function parseDlsiteAgeRating(
  product?: Pick<DlsiteProductPayload, 'age_category' | 'age_category_string'> | null,
): string | undefined {
  if (!product) return undefined;
  const code = product.age_category == null ? '' : String(product.age_category).trim();
  if (code && DLSITE_AGE_RATING_MAP[code]) {
    return DLSITE_AGE_RATING_MAP[code];
  }
  const text = String(product.age_category_string ?? '').trim().toLowerCase();
  if (!text) return undefined;
  if (/r-?18|18禁|成人/.test(text)) return '18+';
  if (/r-?15|15歳/.test(text)) return '16+';
  if (/全年/.test(text)) return '全年龄';
  return undefined;
}

const DLSITE_GENRE_NAME_MAP: Record<string, string> = {
  ロールプレイング: '角色扮演',
  rpg: '角色扮演',
  シミュレーション: '模拟经营',
  アドベンチャー: '冒险',
  アクション: '动作',
  パズル: '解谜',
  ビジュアルノベル: '视觉小说',
  デジタルノベル: '视觉小说',
  サウンドノベル: '视觉小说',
  ノベル: '视觉小说',
  シューティング: '射击',
  カード: '卡牌',
  ホラー: '恐怖',
  ストラテジー: '策略',
  ローグライク: '肉鸽',
  サバイバル: '生存',
  ミステリー: '悬疑',
  サスペンス: '悬疑',
  音楽: '音乐',
  スポーツ: '体育',
  恋愛育成: '恋爱养成',
  育成: '恋爱养成',
  放置: '放置',
};

const normalizeGenreKey = (value: string): string => value.replace(/[\s\u3000]+/g, '').toLowerCase();

/** 映射 DLsite 日文类型为字典 game_genre 值，忽略未收录类型；R18 作品追加「成人向」 */
export function parseDlsiteGenres(
  genres?: DlsiteProductPayload['genres'],
  includeAdult = false,
): string | undefined {
  const matched: string[] = [];
  if (Array.isArray(genres)) {
    for (const item of genres) {
      const name = typeof item === 'string' ? item : item?.name;
      const label = DLSITE_GENRE_NAME_MAP[normalizeGenreKey(String(name ?? ''))];
      if (label && !matched.includes(label)) matched.push(label);
    }
  }
  if (includeAdult && !matched.includes('成人向')) matched.push('成人向');
  return matched.length > 0 ? matched.join(',') : undefined;
}

/** 解析 regist_date（形如 2024-05-17 00:00:00）为 YYYY-MM-DD；非法返回 undefined */
export function parseDlsiteReleaseDate(raw?: string | null): string | undefined {
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(String(raw ?? '').trim());
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return undefined;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** 解析封面地址：image_main 可能是对象或字符串，协议相对地址补 https:，超长或非法返回 undefined */
export function parseDlsiteCover(imageMain?: DlsiteProductPayload['image_main']): string | undefined {
  const raw = typeof imageMain === 'string' ? imageMain : imageMain?.url;
  let url = String(raw ?? '').trim();
  if (url.startsWith('//')) url = `https:${url}`;
  if (!url || !/^https?:\/\/\S+$/.test(url) || Array.from(url).length > 255) return undefined;
  return url;
}

const cleanDlsiteName = (value?: string | null, maxLength = 255): string =>
  trimByCodePoints(
    decodeHtmlEntities(String(value ?? '').replace(/<[^>]*>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim(),
    maxLength,
  );

const pickDlsiteDescription = (product: DlsiteProductPayload): string =>
  cleanSourceText(product.intro_s, 5000) ||
  cleanSourceText(product.intro, 5000) ||
  cleanSourceText(product.description, 5000);

/** 把 DLsite product.json 响应归一为同步字段（作品名写入首发名与日文别名，简介写入日文简介） */
export function buildDlsiteFetched(
  workno: string,
  site: DlsiteSite,
  product?: DlsiteProductPayload | null,
): GameSyncFetched {
  const normalizedWorkno = normalizeDlsiteWorkId(workno) || String(workno ?? '').trim().toUpperCase();
  const out: GameSyncFetched = { storeUrl: buildDlsiteWorkUrl(normalizedWorkno, site) };
  if (!product) return out;

  out.platforms = 'DLsite';

  const workName = cleanDlsiteName(product.work_name);
  if (workName) {
    out.originalName = workName;
    out.aliasesJa = workName;
  }
  const developer = cleanDlsiteName(product.maker_name, 128) || cleanDlsiteName(product.circle_name, 128);
  if (developer) out.developer = developer;
  const releaseDate = parseDlsiteReleaseDate(product.regist_date);
  if (releaseDate) out.releaseDate = releaseDate;
  const ageRating = parseDlsiteAgeRating(product);
  if (ageRating) out.ageRating = ageRating;
  const genres = parseDlsiteGenres(product.genres, ageRating === '18+');
  if (genres) out.genres = genres;
  const cover = parseDlsiteCover(product.image_main);
  if (cover) out.cover = cover;
  const description = pickDlsiteDescription(product);
  if (description) out.descriptionJa = description;
  return out;
}
