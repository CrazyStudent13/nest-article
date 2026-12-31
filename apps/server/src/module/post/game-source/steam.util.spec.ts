import {
  buildSteamFetched,
  cleanSteamText,
  decodeHtmlEntities,
  parseSteamAgeRating,
  parseSteamFileSize,
  parseSteamGenres,
  parseSteamReleaseDate,
  parseSteamSupportedLanguages,
} from './steam.util';

describe('cleanSteamText', () => {
  it('去除脚本样式与标签并保留段落换行、解码实体', () => {
    const html =
      '<style>.x{color:red}</style><script>alert(1)</script><p>第一段 &amp; &quot;引号&quot;</p><br><ul><li>条目一</li><li>条目二</li></ul><p>最后&nbsp;一段</p>';
    const text = cleanSteamText(html);
    expect(text).not.toContain('<p>');
    expect(text).not.toContain('alert');
    expect(text).not.toContain('color:red');
    expect(text).toContain('第一段 & "引号"');
    expect(text).toContain('• 条目一');
    expect(text).toContain('• 条目二');
    expect(text).toContain('最后 一段');
    expect(text).not.toContain('\u00a0');
  });

  it('空值返回空串，超长按字符截断', () => {
    expect(cleanSteamText('')).toBe('');
    expect(cleanSteamText(null)).toBe('');
    expect(cleanSteamText('a'.repeat(20), 5)).toBe('aaaaa');
  });
});

describe('decodeHtmlEntities', () => {
  it('解码常见命名与数字实体且不二次解码', () => {
    expect(decodeHtmlEntities('&lt;b&gt; &#39; &#x4e2d; &amp;nbsp;')).toBe('<b> \' 中 &nbsp;');
  });
});

describe('parseSteamReleaseDate', () => {
  it('解析英文、中文与数字格式日期', () => {
    expect(parseSteamReleaseDate('11 Jun, 2025')).toBe('2025-06-11');
    expect(parseSteamReleaseDate('Jun 11, 2025')).toBe('2025-06-11');
    expect(parseSteamReleaseDate('2025 年 6 月 11 日')).toBe('2025-06-11');
    expect(parseSteamReleaseDate('2025/6/1')).toBe('2025-06-01');
    expect(parseSteamReleaseDate('2025-06-11')).toBe('2025-06-11');
  });

  it('仅年份、季度或非法日期返回 undefined', () => {
    expect(parseSteamReleaseDate('2025')).toBeUndefined();
    expect(parseSteamReleaseDate('Q3 2025')).toBeUndefined();
    expect(parseSteamReleaseDate('11 Jun, 2025')).toBe('2025-06-11');
    expect(parseSteamReleaseDate('31 Feb, 2025')).toBeUndefined();
    expect(parseSteamReleaseDate('')).toBeUndefined();
    expect(parseSteamReleaseDate(undefined)).toBeUndefined();
  });
});

describe('parseSteamSupportedLanguages', () => {
  it('清洗标签与星号并按字典顺序映射已有语言，忽略未收录语言', () => {
    const raw =
      'English, French, <strong>Simplified Chinese</strong>, <strong>Traditional Chinese</strong>, <strong>Japanese</strong>*, Korean<br>*languages with full audio support';
    expect(parseSteamSupportedLanguages(raw)).toBe('简体中文,繁体中文,日语,英语,韩语');
  });

  it('兼容 Chinese (Simplified) 写法，无匹配返回 undefined', () => {
    expect(parseSteamSupportedLanguages('Chinese (Simplified), Chinese (Traditional), Korean')).toBe(
      '简体中文,繁体中文,韩语',
    );
    expect(parseSteamSupportedLanguages('French, German')).toBeUndefined();
    expect(parseSteamSupportedLanguages('')).toBeUndefined();
  });
});

describe('parseSteamAgeRating', () => {
  it('取 required_age 与各评级机构年龄的最高值并归入字典档位', () => {
    expect(
      parseSteamAgeRating({
        required_age: '17',
        ratings: {
          esrb: { rating: 'm', required_age: '17' },
          pegi: { rating: '18', required_age: '18' },
          kgrb: { rating: '19', required_age: '19' },
        },
      }),
    ).toBe('18+');
    expect(
      parseSteamAgeRating({
        required_age: 0,
        ratings: {
          dejus: { rating: '14', required_age: '14' },
          steam_germany: { rating: '16', required_age: '16' },
        },
      }),
    ).toBe('16+');
    expect(parseSteamAgeRating({ required_age: '12', ratings: { dejus: { rating: '12', required_age: '12' } } })).toBe(
      '12+',
    );
    expect(parseSteamAgeRating({ ratings: { usk: { rating: '16', required_age: 15 } } })).toBe('16+');
  });

  it('Steam 明确标注 0 岁或空评级对象时映射全年龄，无任何分级信号返回 undefined', () => {
    expect(parseSteamAgeRating({ required_age: 0, ratings: {} })).toBe('全年龄');
    expect(parseSteamAgeRating({ required_age: '0' })).toBe('全年龄');
    expect(parseSteamAgeRating({ ratings: { csrr: { rating: 'r18' } } })).toBe('18+');
    expect(parseSteamAgeRating({})).toBeUndefined();
    expect(parseSteamAgeRating({ ratings: {} })).toBeUndefined();
    expect(parseSteamAgeRating(undefined)).toBeUndefined();
  });

  it('内容描述含裸露或色情内容时覆盖地区评级为 18+，暴力或成人内容至少 16+', () => {
    expect(
      parseSteamAgeRating({
        required_age: 0,
        ratings: {
          dejus: { rating: '12', required_age: '12' },
          steam_germany: { rating: '12', required_age: '12' },
        },
        content_descriptors: { ids: [1, 5] },
      }),
    ).toBe('18+');
    expect(parseSteamAgeRating({ content_descriptors: { ids: [3] } })).toBe('18+');
    expect(parseSteamAgeRating({ content_descriptors: { ids: [2, 5] } })).toBe('16+');
    expect(parseSteamAgeRating({ required_age: 0, ratings: {}, content_descriptors: { ids: [] } })).toBe('全年龄');
  });
});

describe('parseSteamFileSize', () => {
  it('从最低/推荐配置中提取 Storage 或 Hard Drive 容量并归一为「数值 单位」', () => {
    expect(
      parseSteamFileSize({
        minimum: '<strong>Minimum:</strong><br><ul><li><strong>Storage:</strong> 75 GB available space</li></ul>',
      }),
    ).toBe('75 GB');
    expect(parseSteamFileSize({ minimum: '<li><strong>Storage:</strong> 200 MB available space</li>' })).toBe('200 MB');
    expect(parseSteamFileSize({ minimum: 'Hard Drive: 4 GB available space' })).toBe('4 GB');
    expect(parseSteamFileSize({ minimum: 'Hard Disk Space: 1.5 GB' })).toBe('1.5 GB');
    expect(parseSteamFileSize({ minimum: 'Hard Drive: 1,5 GB' })).toBe('1.5 GB');
  });

  it('最低配置无容量时回退推荐配置，不误取内存容量', () => {
    expect(
      parseSteamFileSize({
        minimum: '<li><strong>Memory:</strong> 16 GB RAM</li>',
        recommended: '<li><strong>Storage:</strong> 40 GB available space</li>',
      }),
    ).toBe('40 GB');
    expect(parseSteamFileSize({ minimum: '<li><strong>Memory:</strong> 16 GB RAM</li>' })).toBeUndefined();
    expect(parseSteamFileSize(null)).toBeUndefined();
    expect(parseSteamFileSize([])).toBeUndefined();
  });
});

describe('parseSteamGenres', () => {
  it('按 Steam 顺序映射字典类型，忽略未收录类型并去重', () => {
    expect(
      parseSteamGenres([
        { description: 'Action' },
        { description: 'Adventure' },
        { description: 'Indie' },
        { description: 'RPG' },
        { description: 'Action' },
      ]),
    ).toBe('动作,冒险,角色扮演');
    expect(parseSteamGenres([{ description: 'Simulation' }, { description: 'Strategy' }, { description: 'Sports' }])).toBe(
      '模拟经营,策略,体育',
    );
    expect(parseSteamGenres([{ description: 'Indie' }, { description: 'Early Access' }])).toBeUndefined();
    expect(parseSteamGenres([])).toBeUndefined();
    expect(parseSteamGenres(undefined)).toBeUndefined();
  });
});

describe('buildSteamFetched', () => {
  it('基础字段取英文响应，简介与语言名称按各语言提取，并解析分级/容量/类型/平台', () => {
    const fetched = buildSteamFetched(3489700, {
      english: {
        name: 'Stellar Blade™',
        developers: ['SHIFT UP Corporation'],
        publishers: ['PlayStation Publishing LLC (excluding China)'],
        release_date: { date: '11 Jun, 2025' },
        supported_languages: 'English, <strong>Simplified Chinese</strong>, Japanese, Korean',
        header_image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3489700/header.jpg',
        required_age: '17',
        ratings: {
          pegi: { rating: '18', required_age: '18' },
          kgrb: { rating: '19', required_age: '19' },
        },
        genres: [{ description: 'Action' }, { description: 'Adventure' }, { description: 'Indie' }, { description: 'RPG' }],
        pc_requirements: {
          minimum: '<strong>Minimum:</strong><br><ul><li><strong>Storage:</strong> 75 GB available space</li></ul>',
        },
        short_description: 'English short',
        detailed_description: '<p>English detailed</p>',
      },
      schinese: {
        name: '剑星',
        short_description: '',
        detailed_description: '<p>中文详情</p>',
      },
      tchinese: {
        name: '劍星',
      },
      japanese: {
        name: 'Stellar Blade™',
        short_description: '日本語紹介',
      },
      koreana: {
        name: '스텔라 블레이드™',
      },
    });

    expect(fetched.originalName).toBe('Stellar Blade™');
    expect(fetched.developer).toBe('SHIFT UP Corporation');
    expect(fetched.publisher).toBe('PlayStation Publishing LLC (excluding China)');
    expect(fetched.releaseDate).toBe('2025-06-11');
    expect(fetched.languages).toBe('简体中文,日语,英语,韩语');
    expect(fetched.ageRating).toBe('18+');
    expect(fetched.fileSize).toBe('75 GB');
    expect(fetched.genres).toBe('动作,冒险,角色扮演');
    expect(fetched.platforms).toBe('Steam');
    expect(fetched.cover).toBe('https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3489700/header.jpg');
    expect(fetched.storeUrl).toBe('https://store.steampowered.com/app/3489700/');
    expect(fetched.aliasesEn).toBe('Stellar Blade™');
    expect(fetched.aliasesZhHans).toBe('剑星');
    expect(fetched.aliasesZhHant).toBe('劍星');
    expect(fetched.aliasesJa).toBeUndefined();
    expect(fetched.aliasesKo).toBe('스텔라 블레이드™');
    expect(fetched.descriptionEn).toBe('English short');
    expect(fetched.descriptionZhHans).toBe('中文详情');
    expect(fetched.descriptionZhHant).toBeUndefined();
    expect(fetched.descriptionJa).toBe('日本語紹介');
    expect(fetched.descriptionKo).toBeUndefined();
  });

  it('名称清洗 HTML 实体并压缩空白', () => {
    const fetched = buildSteamFetched(123, {
      english: { name: '  A &amp; B  ' },
      schinese: { name: ' 甲&nbsp;乙 ' },
    });
    expect(fetched.originalName).toBe('A & B');
    expect(fetched.aliasesEn).toBe('A & B');
    expect(fetched.aliasesZhHans).toBe('甲 乙');
  });

  it('未提供本地化的语言回退英文时不重复写入别名与简介，色情内容描述覆盖评级为 18+', () => {
    const fetched = buildSteamFetched(2495450, {
      english: {
        name: 'Winter Memories',
        short_description: 'English description',
        required_age: 0,
        ratings: {
          dejus: { rating: '12', required_age: '12' },
          steam_germany: { rating: '12', required_age: '12' },
        },
        content_descriptors: { ids: [1, 5] },
      },
      schinese: { name: '冬日狂想曲', short_description: '中文简介' },
      tchinese: { name: 'Winter Memories', short_description: 'English description' },
      japanese: { name: 'あまえんぼ冬', short_description: '日本語紹介' },
      koreana: { name: 'Winter Memories', short_description: 'English description' },
    });
    expect(fetched.originalName).toBe('Winter Memories');
    expect(fetched.ageRating).toBe('18+');
    expect(fetched.aliasesZhHans).toBe('冬日狂想曲');
    expect(fetched.aliasesEn).toBe('Winter Memories');
    expect(fetched.aliasesJa).toBe('あまえんぼ冬');
    expect(fetched.aliasesZhHant).toBeUndefined();
    expect(fetched.aliasesKo).toBeUndefined();
    expect(fetched.descriptionZhHans).toBe('中文简介');
    expect(fetched.descriptionEn).toBe('English description');
    expect(fetched.descriptionJa).toBe('日本語紹介');
    expect(fetched.descriptionZhHant).toBeUndefined();
    expect(fetched.descriptionKo).toBeUndefined();
  });

  it('无任何语言响应时仍返回商店链接', () => {
    expect(buildSteamFetched(123, { english: null })).toEqual({
      storeUrl: 'https://store.steampowered.com/app/123/',
    });
  });
});
