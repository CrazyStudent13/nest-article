import {
  buildAliasFieldsByLang,
  composeAliases,
  detectDescriptionLang,
  normalizeDescriptionLang,
  resolveDescription,
  splitAliasValues,
} from './description-lang.util';

describe('description-lang.util', () => {
  describe('normalizeDescriptionLang', () => {
    it('识别 5 种语言代码与常见 locale', () => {
      expect(normalizeDescriptionLang('zh-Hans')).toBe('zh-Hans');
      expect(normalizeDescriptionLang('zh-Hans-CN')).toBe('zh-Hans');
      expect(normalizeDescriptionLang('zh-cn')).toBe('zh-Hans');
      expect(normalizeDescriptionLang('zh_CN')).toBe('zh-Hans');
      expect(normalizeDescriptionLang('zh')).toBe('zh-Hans');
      expect(normalizeDescriptionLang('zh-Hant')).toBe('zh-Hant');
      expect(normalizeDescriptionLang('zh-TW')).toBe('zh-Hant');
      expect(normalizeDescriptionLang('zh_TW')).toBe('zh-Hant');
      expect(normalizeDescriptionLang('zh-HK')).toBe('zh-Hant');
      expect(normalizeDescriptionLang('en')).toBe('en');
      expect(normalizeDescriptionLang('en-US')).toBe('en');
      expect(normalizeDescriptionLang('en_US')).toBe('en');
      expect(normalizeDescriptionLang('ja-JP')).toBe('ja');
      expect(normalizeDescriptionLang('ja_JP')).toBe('ja');
      expect(normalizeDescriptionLang('ko-KR')).toBe('ko');
      expect(normalizeDescriptionLang('ko_KR')).toBe('ko');
    });

    it('无法识别的语言返回 null', () => {
      expect(normalizeDescriptionLang('fr')).toBeNull();
      expect(normalizeDescriptionLang('')).toBeNull();
      expect(normalizeDescriptionLang(null)).toBeNull();
      expect(normalizeDescriptionLang(undefined)).toBeNull();
    });
  });

  describe('detectDescriptionLang', () => {
    it('识别纯中文简介并区分简繁', () => {
      expect(detectDescriptionLang('这是一款动作角色扮演游戏，支持简体中文。')).toBe('zh-Hans');
      expect(detectDescriptionLang('這是一款動作角色扮演遊戲，支援繁體中文。')).toBe('zh-Hant');
    });

    it('识别日文与韩文', () => {
      expect(detectDescriptionLang('このゲームは冒険をテーマにしたアクションRPGです。')).toBe('ja');
      expect(detectDescriptionLang('이 게임은 모험을 주제로 한 액션 RPG입니다.')).toBe('ko');
    });

    it('识别英文', () => {
      expect(detectDescriptionLang('An action role-playing game set in a vast open world.')).toBe('en');
    });

    it('中文简介夹带英文游戏名时仍判为中文', () => {
      expect(
        detectDescriptionLang('知名的DRAGON BALL XENOVERSE推出续作──DRAGON BALL XENOVERSE 2，全新升级的视觉效果。'),
      ).toBe('zh-Hans');
    });

    it('中文简介含零星假名时仍判为中文', () => {
      expect(
        detectDescriptionLang('这是一款日系风格的角色扮演游戏，内容非常丰富，剧情也很感动，值得一玩の。'),
      ).toBe('zh-Hans');
    });

    it('英文简介含少量中文时仍判为英文', () => {
      expect(detectDescriptionLang('This is an adventure game 冒险。')).toBe('en');
    });

    it('没有可识别文字时返回 null', () => {
      expect(detectDescriptionLang('12345 !!! ---')).toBeNull();
      expect(detectDescriptionLang('')).toBeNull();
      expect(detectDescriptionLang(null)).toBeNull();
    });
  });

  describe('resolveDescription', () => {
    const game = {
      descriptionZhHans: '简体简介',
      descriptionZhHant: '繁體簡介',
      descriptionEn: 'English description',
      descriptionJa: null,
      descriptionKo: '',
    };

    it('按请求语言取对应列', () => {
      expect(resolveDescription(game, 'en')).toBe('English description');
      expect(resolveDescription(game, 'zh-TW')).toBe('繁體簡介');
    });

    it('请求语言缺失时按 zh-Hans → zh-Hant → en → ja → ko 回退', () => {
      expect(resolveDescription(game, 'ja')).toBe('简体简介');
      expect(resolveDescription({ descriptionEn: 'English only' }, 'ja')).toBe('English only');
      expect(resolveDescription({ descriptionZhHant: '繁體 only' })).toBe('繁體 only');
    });

    it('未指定或无法识别语言时按默认顺序取第一条非空简介', () => {
      expect(resolveDescription(game)).toBe('简体简介');
      expect(resolveDescription(game, 'fr')).toBe('简体简介');
      expect(resolveDescription({ descriptionKo: '한국어 소개' })).toBe('한국어 소개');
    });

    it('所有语言均为空时返回 null', () => {
      expect(resolveDescription({})).toBeNull();
      expect(resolveDescription({ descriptionZhHans: '   ', descriptionEn: null })).toBeNull();
    });
  });

  describe('splitAliasValues / composeAliases', () => {
    it('按中英文逗号、分号拆分并去空白', () => {
      expect(splitAliasValues('老头环, 艾尔登法环，Elden Ring;ELDEN RING；  金树')).toEqual([
        '老头环',
        '艾尔登法环',
        'Elden Ring',
        'ELDEN RING',
        '金树',
      ]);
      expect(splitAliasValues(null)).toEqual([]);
      expect(splitAliasValues(' , ； ')).toEqual([]);
    });

    it('按语言顺序聚合并忽略大小写去重', () => {
      expect(
        composeAliases({
          aliasesZhHans: '老头环,艾尔登法环',
          aliasesZhHant: '艾爾登法環',
          aliasesEn: 'Elden Ring, elDEN RING',
          aliasesJa: null,
          aliasesKo: '',
        }),
      ).toBe('老头环,艾尔登法环,艾爾登法環,Elden Ring');
      expect(composeAliases({})).toBeNull();
    });
  });

  describe('buildAliasFieldsByLang', () => {
    it('按文本语言归入 5 个语言列，跳过主名称、重复项并回落无文字别名为简中', () => {
      const fields = buildAliasFieldsByLang(
        ['演示游戏', '新游戏', '新遊戲', 'New Game', 'New Game', '新しいゲーム', '새 게임', '12345'],
        ' 演示游戏 ',
      );
      expect(fields).toEqual({
        aliasesZhHans: '新游戏,12345',
        aliasesZhHant: '新遊戲',
        aliasesEn: 'New Game',
        aliasesJa: '新しいゲーム',
        aliasesKo: '새 게임',
      });
    });

    it('同一语言列去重并限制在 255 字符内', () => {
      const first = '甲'.repeat(100);
      const second = '乙'.repeat(100);
      const third = '丙'.repeat(100);
      const fields = buildAliasFieldsByLang([first, second, first, third], '游戏');
      expect(fields.aliasesZhHans).toBe(`${first},${second}`);
      expect(Array.from(fields.aliasesZhHans ?? '').length).toBeLessThanOrEqual(255);
    });
  });
});
