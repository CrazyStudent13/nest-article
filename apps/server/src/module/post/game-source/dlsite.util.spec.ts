import {
  buildDlsiteFetched,
  normalizeDlsiteWorkId,
  parseDlsiteAgeRating,
  parseDlsiteCover,
  parseDlsiteGenres,
  parseDlsiteReleaseDate,
  resolveDlsiteSite,
} from './dlsite.util';

describe('normalizeDlsiteWorkId', () => {
  it('去空白转大写，非法格式返回空串', () => {
    expect(normalizeDlsiteWorkId(' rj01234567 ')).toBe('RJ01234567');
    expect(normalizeDlsiteWorkId('vj123456')).toBe('VJ123456');
    expect(normalizeDlsiteWorkId('bad')).toBe('');
    expect(normalizeDlsiteWorkId(null)).toBe('');
  });
});

describe('resolveDlsiteSite', () => {
  it('按编号前缀选择站点，未知前缀默认 maniax', () => {
    expect(resolveDlsiteSite('RJ01234567')).toBe('maniax');
    expect(resolveDlsiteSite('vj123456')).toBe('pro');
    expect(resolveDlsiteSite('BJ123456')).toBe('books');
    expect(resolveDlsiteSite('XX123456')).toBe('maniax');
  });
});

describe('parseDlsiteAgeRating', () => {
  it('按 age_category 映射为字典分级，缺省时按字符串兜底', () => {
    expect(parseDlsiteAgeRating({ age_category: 1 })).toBe('全年龄');
    expect(parseDlsiteAgeRating({ age_category: 2 })).toBe('16+');
    expect(parseDlsiteAgeRating({ age_category: 3 })).toBe('18+');
    expect(parseDlsiteAgeRating({ age_category_string: '全年齢向け' })).toBe('全年龄');
    expect(parseDlsiteAgeRating({ age_category_string: 'R15' })).toBe('16+');
    expect(parseDlsiteAgeRating({ age_category_string: 'R18' })).toBe('18+');
    expect(parseDlsiteAgeRating({})).toBeUndefined();
    expect(parseDlsiteAgeRating(null)).toBeUndefined();
  });
});

describe('parseDlsiteReleaseDate', () => {
  it('解析 regist_date 为 YYYY-MM-DD，非法日期返回 undefined', () => {
    expect(parseDlsiteReleaseDate('2024-05-17 00:00:00')).toBe('2024-05-17');
    expect(parseDlsiteReleaseDate('2024/5/7')).toBe('2024-05-07');
    expect(parseDlsiteReleaseDate('2024-02-31 00:00:00')).toBeUndefined();
    expect(parseDlsiteReleaseDate('')).toBeUndefined();
    expect(parseDlsiteReleaseDate(undefined)).toBeUndefined();
  });
});

describe('parseDlsiteGenres', () => {
  it('映射日文类型为字典值并去重，未收录类型忽略，R18 追加成人向', () => {
    expect(
      parseDlsiteGenres([
        'ロールプレイング',
        { id: 1, name: 'シミュレーション' },
        { name: 'ロールプレイング' },
        { name: '未収録タグ' },
        null,
      ]),
    ).toBe('角色扮演,模拟经营');
    expect(parseDlsiteGenres([{ name: 'ビジュアルノベル' }], true)).toBe('视觉小说,成人向');
    expect(parseDlsiteGenres([], true)).toBe('成人向');
    expect(parseDlsiteGenres([], false)).toBeUndefined();
    expect(parseDlsiteGenres(undefined)).toBeUndefined();
  });
});

describe('parseDlsiteCover', () => {
  it('支持对象/字符串与协议相对地址补全，非法或超长返回 undefined', () => {
    expect(parseDlsiteCover({ url: '//img.dlsite.jp/img.jpg' })).toBe('https://img.dlsite.jp/img.jpg');
    expect(parseDlsiteCover('https://img.dlsite.jp/img.jpg')).toBe('https://img.dlsite.jp/img.jpg');
    expect(parseDlsiteCover('javascript:alert(1)')).toBeUndefined();
    expect(parseDlsiteCover(`https://example.com/${'a'.repeat(300)}.jpg`)).toBeUndefined();
  });
});

describe('buildDlsiteFetched', () => {
  it('归一作品资料：首发名/日文别名、开发商、日期、分级、类型、封面、简介与商店链接', () => {
    const fetched = buildDlsiteFetched('RJ01234567', 'maniax', {
      work_name: 'サンプル &amp; 作品',
      maker_name: 'サンプルサークル',
      regist_date: '2024-05-17 00:00:00',
      age_category: 3,
      genres: [{ id: 1, name: 'ロールプレイング' }, { name: 'シミュレーション' }, { name: '未収録タグ' }],
      image_main: { url: '//img.dlsite.jp/modpub/images2/work/doujin/RJ01234567/RJ01234567_img_main.jpg' },
      intro_s: '<p>紹介文 &amp; 詳細</p>',
    });

    expect(fetched).toEqual({
      originalName: 'サンプル & 作品',
      aliasesJa: 'サンプル & 作品',
      developer: 'サンプルサークル',
      releaseDate: '2024-05-17',
      ageRating: '18+',
      genres: '角色扮演,模拟经营,成人向',
      platforms: 'DLsite',
      cover: 'https://img.dlsite.jp/modpub/images2/work/doujin/RJ01234567/RJ01234567_img_main.jpg',
      storeUrl: 'https://www.dlsite.com/maniax/work/=/product_id/RJ01234567.html',
      descriptionJa: '紹介文 & 詳細',
    });
    expect(fetched.languages).toBeUndefined();
    expect(fetched.fileSize).toBeUndefined();
    expect(fetched.publisher).toBeUndefined();
  });

  it('缺失字段不写入，R15 归入 16+，circle_name 兜底开发商，intro 兜底简介', () => {
    const fetched = buildDlsiteFetched('VJ123456', 'pro', {
      work_name_masked: 'マスク名',
      circle_name: 'サークル名',
      age_category_string: 'R15',
      intro: '概要',
    });

    expect(fetched).toEqual({
      platforms: 'DLsite',
      developer: 'サークル名',
      ageRating: '16+',
      descriptionJa: '概要',
      storeUrl: 'https://www.dlsite.com/pro/work/=/product_id/VJ123456.html',
    });
  });

  it('无响应数据时只返回商店链接', () => {
    expect(buildDlsiteFetched('bj123456', 'books', null)).toEqual({
      storeUrl: 'https://www.dlsite.com/books/work/=/product_id/BJ123456.html',
    });
  });
});
