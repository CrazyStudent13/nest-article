import { detect } from 'traditional-or-simplified-modified';
import { GAME_DESCRIPTION_LANGS, GameDescriptionLang } from '@nest-article/shared';

export interface GameDescriptionFields {
  descriptionZhHans?: string | null;
  descriptionZhHant?: string | null;
  descriptionEn?: string | null;
  descriptionJa?: string | null;
  descriptionKo?: string | null;
}

export const DESCRIPTION_FIELD_BY_LANG: Record<GameDescriptionLang, keyof GameDescriptionFields> = {
  'zh-Hans': 'descriptionZhHans',
  'zh-Hant': 'descriptionZhHant',
  en: 'descriptionEn',
  ja: 'descriptionJa',
  ko: 'descriptionKo',
};

export const DESCRIPTION_FIELDS: Array<keyof GameDescriptionFields> = GAME_DESCRIPTION_LANGS.map(
  (lang) => DESCRIPTION_FIELD_BY_LANG[lang],
);

/** 把 5 种语言代码或常见 locale（zh-CN、en-US 等）归一到简介语言列，无法识别返回 null */
export function normalizeDescriptionLang(lang?: string | null): GameDescriptionLang | null {
  const key = (lang ?? '').trim().toLowerCase().replace(/_/g, '-');
  if (!key) return null;
  if (key === 'zh' || key.startsWith('zh-hans') || key === 'zh-cn' || key === 'zh-sg') return 'zh-Hans';
  if (key.startsWith('zh-hant') || key === 'zh-tw' || key === 'zh-hk' || key === 'zh-mo') return 'zh-Hant';
  if (key === 'en' || key.startsWith('en-')) return 'en';
  if (key === 'ja' || key.startsWith('ja-')) return 'ja';
  if (key === 'ko' || key.startsWith('ko-')) return 'ko';
  return null;
}

const isHangul = (cp: number) =>
  (cp >= 0x1100 && cp <= 0x11ff) || (cp >= 0x3130 && cp <= 0x318f) || (cp >= 0xa960 && cp <= 0xa97f) || (cp >= 0xac00 && cp <= 0xd7ff);
const isKana = (cp: number) =>
  (cp >= 0x3040 && cp <= 0x309f) || (cp >= 0x30a0 && cp <= 0x30ff) || (cp >= 0x31f0 && cp <= 0x31ff) || (cp >= 0xff66 && cp <= 0xff9f);
const isHan = (cp: number) =>
  (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0x20000 && cp <= 0x2ebef) || (cp >= 0x2f800 && cp <= 0x2fa1f);
const isLatin = (ch: string) => /\p{Script=Latin}/u.test(ch);

/**
 * 识别游戏简介的主语言（zh-Hans / zh-Hant / en / ja / ko），无有效文字返回 null
 *
 * 混排按主语言多数决：英文按「拉丁词数 × 2」计权，避免中文简介里夹带英文游戏名被误判为英文；
 * 假名占比达到 10% 才视为日文，避免中文里零星日文假名/注音被误判为日文；
 * 简繁按繁简字符数多者决定，相同或无差异时归简体中文
 */
export function detectDescriptionLang(text?: string | null): GameDescriptionLang | null {
  const value = text ?? '';
  let han = 0;
  let kana = 0;
  let hangul = 0;
  let latinWords = 0;
  let inLatin = false;
  for (const ch of value) {
    const cp = ch.codePointAt(0);
    if (isHangul(cp)) {
      hangul++;
      inLatin = false;
    } else if (isKana(cp)) {
      kana++;
      inLatin = false;
    } else if (isHan(cp)) {
      han++;
      inLatin = false;
    } else if (isLatin(ch)) {
      if (!inLatin) latinWords++;
      inLatin = true;
    } else {
      inLatin = false;
    }
  }
  if (han + kana + hangul + latinWords === 0) {
    return null;
  }

  const jaActive = kana > 0 && kana * 10 >= kana + han;
  const japanese = jaActive ? kana + han : 0;
  const chinese = jaActive ? 0 : han;
  const korean = hangul;
  const english = latinWords * 2;
  const cjk = Math.max(japanese, chinese, korean);

  if (cjk > 0 && cjk >= english) {
    if (korean === cjk) return 'ko';
    if (japanese === cjk) return 'ja';
    const result = detect(value);
    return result.traditionalCharacters > result.simplifiedCharacters ? 'zh-Hant' : 'zh-Hans';
  }
  return 'en';
}

/** 按请求语言取简介，缺失时按 zh-Hans → zh-Hant → en → ja → ko 回退，全部为空返回 null */
export function resolveDescription(game: GameDescriptionFields, lang?: string | null): string | null {
  const preferred = normalizeDescriptionLang(lang);
  const order: GameDescriptionLang[] = preferred
    ? [preferred, ...GAME_DESCRIPTION_LANGS.filter((item) => item !== preferred)]
    : [...GAME_DESCRIPTION_LANGS];
  for (const item of order) {
    const value = game[DESCRIPTION_FIELD_BY_LANG[item]];
    if (typeof value === 'string' && value.trim() !== '') {
      return value;
    }
  }
  return null;
}
