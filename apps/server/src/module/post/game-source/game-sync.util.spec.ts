import { getGameStoreLinks } from '@nest-article/shared';
import {
  buildGameSyncDiff,
  getMonthStartTimestamp,
  pickNextGameForMonthlySchedule,
  pickNextGameForSchedule,
} from './game-sync.util';

describe('buildGameSyncDiff', () => {
  const fetchedBase = {
    developer: 'SHIFT UP Corporation',
    publisher: 'PlayStation Publishing LLC',
    releaseDate: '2025-06-11',
    languages: '简体中文,繁体中文,日语,英语,韩语',
    cover: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3489700/header.jpg',
    storeUrl: 'https://store.steampowered.com/app/3489700/',
    descriptionZhHans: '中文简介',
    descriptionEn: 'English description',
  };

  it('空字段自动补齐并记录 autoFilled，更新内容不含已有值字段', () => {
    const diff = buildGameSyncDiff({ id: 1, developer: '   ' }, fetchedBase);

    expect(diff.updates.developer).toBe('SHIFT UP Corporation');
    expect(diff.updates.cover).toBe(fetchedBase.cover);
    expect(diff.updates.storeLinks).toEqual([
      { platform: 'Steam', url: 'https://store.steampowered.com/app/3489700/' },
    ]);
    expect(diff.updates.storeUrl).toBe('https://store.steampowered.com/app/3489700/');
    expect(diff.conflicts).toEqual([]);
    expect(diff.autoFilled.map((item) => item.field)).toEqual([
      'developer',
      'publisher',
      'releaseDate',
      'languages',
      'descriptionZhHans',
      'descriptionEn',
      'cover',
      'storeLinks',
    ]);
  });

  it('已有值且与抓取不同保留现值并生成待处理冲突', () => {
    const diff = buildGameSyncDiff(
      { id: 1, developer: '其他开发商', releaseDate: '2024-01-01' },
      { developer: 'SHIFT UP Corporation', releaseDate: '2025-06-11' },
    );

    expect(diff.updates).toEqual({});
    expect(diff.conflicts).toEqual([
      {
        field: 'developer',
        label: '开发商',
        currentValue: '其他开发商',
        suggestedValue: 'SHIFT UP Corporation',
        status: 'pending',
      },
      {
        field: 'releaseDate',
        label: '发售日期',
        currentValue: '2024-01-01',
        suggestedValue: '2025-06-11',
        status: 'pending',
      },
    ]);
  });

  it('公司分隔符、语言顺序、简介换行差异归一化后视为一致', () => {
    const diff = buildGameSyncDiff(
      {
        id: 1,
        developer: 'SHIFT UP Corporation',
        publisher: 'A、B',
        languages: '韩语,英语,日语,繁体中文,简体中文',
        descriptionEn: 'Line 1\r\nLine 2',
      },
      {
        developer: ' SHIFT UP Corporation ',
        publisher: 'A, B',
        languages: '简体中文, 繁体中文,日语,英语,韩语',
        descriptionEn: 'Line 1\nLine 2',
      },
    );

    expect(diff.conflicts).toEqual([]);
    expect(diff.autoFilled).toEqual([]);
  });

  it('封面仅在空值时补齐，已有封面不产生冲突', () => {
    const emptyDiff = buildGameSyncDiff({ cover: '' }, { cover: fetchedBase.cover });
    expect(emptyDiff.updates.cover).toBe(fetchedBase.cover);
    expect(emptyDiff.conflicts).toEqual([]);

    const keptDiff = buildGameSyncDiff({ cover: 'https://example.com/custom.jpg' }, { cover: fetchedBase.cover });
    expect(keptDiff.updates.cover).toBeUndefined();
    expect(keptDiff.autoFilled).toEqual([]);
    expect(keptDiff.conflicts).toEqual([]);
  });

  it('商店链接缺少 Steam 项时追加并保持首条为 storeUrl，已有 Steam 链接不重复追加', () => {
    const appended = buildGameSyncDiff(
      {
        steamAppId: 3489700,
        storeUrl: 'https://store.steampowered.com/app/3489700/',
        storeLinks: [{ platform: 'DLsite', url: 'https://www.dlsite.com/maniax/work/=/product_id/RJ000000.html' }],
      },
      {
        storeUrl: 'https://store.steampowered.com/app/3489700/',
      },
    );
    expect(appended.updates.storeLinks).toEqual([
      { platform: 'DLsite', url: 'https://www.dlsite.com/maniax/work/=/product_id/RJ000000.html' },
      { platform: 'Steam', url: 'https://store.steampowered.com/app/3489700/' },
    ]);
    expect(appended.updates.storeUrl).toBe('https://www.dlsite.com/maniax/work/=/product_id/RJ000000.html');
    expect(getGameStoreLinks({ storeLinks: appended.updates.storeLinks }).length).toBe(2);

    const existing = buildGameSyncDiff(
      {
        steamAppId: 3489700,
        storeLinks: [{ platform: 'Steam', url: 'https://store.steampowered.com/app/3489700/?l=schinese' }],
      },
      { storeUrl: 'https://store.steampowered.com/app/3489700/' },
    );
    expect(existing.updates.storeLinks).toBeUndefined();
    expect(existing.autoFilled).toEqual([]);
  });

  it('商店链接为 DLsite 时按作品编号去重，缺少时追加 DLsite 平台项', () => {
    const fetchedUrl = 'https://www.dlsite.com/maniax/work/=/product_id/RJ01234567.html';
    const appended = buildGameSyncDiff({ id: 1, storeLinks: [] }, { storeUrl: fetchedUrl });
    expect(appended.updates.storeLinks).toEqual([{ platform: 'DLsite', url: fetchedUrl }]);
    expect(appended.updates.storeUrl).toBe(fetchedUrl);

    const existing = buildGameSyncDiff(
      {
        id: 1,
        storeLinks: [
          { platform: 'DLsite', url: 'https://www.dlsite.com/pro/work/=/product_id/rj01234567.html?locale=zh_CN' },
        ],
      },
      { storeUrl: fetchedUrl },
    );
    expect(existing.updates.storeLinks).toBeUndefined();
    expect(existing.autoFilled).toEqual([]);
  });

  it('抓取值为空时跳过字段，不产生冲突或补齐', () => {
    const diff = buildGameSyncDiff({ developer: '现有开发商' }, { developer: '', publisher: '   ' });
    expect(diff.updates).toEqual({});
    expect(diff.autoFilled).toEqual([]);
    expect(diff.conflicts).toEqual([]);
  });

  it('首发名仅在空值时补齐，已有值不覆盖也不产生冲突', () => {
    const filled = buildGameSyncDiff({ id: 1, originalName: '' }, { originalName: 'Stellar Blade™' });
    expect(filled.updates.originalName).toBe('Stellar Blade™');
    expect(filled.autoFilled).toEqual([{ field: 'originalName', label: '首发名', value: 'Stellar Blade™' }]);
    expect(filled.conflicts).toEqual([]);

    const kept = buildGameSyncDiff(
      { id: 1, originalName: '现有首发名' },
      { originalName: 'Stellar Blade™' },
    );
    expect(kept.updates.originalName).toBeUndefined();
    expect(kept.autoFilled).toEqual([]);
    expect(kept.conflicts).toEqual([]);
  });

  it('年龄分级与游戏容量按冲突字段处理，容量忽略空格/单位大小写差异', () => {
    const filled = buildGameSyncDiff(
      { id: 1, ageRating: '', fileSize: null },
      { ageRating: '18+', fileSize: '75 GB' },
    );
    expect(filled.updates).toMatchObject({ ageRating: '18+', fileSize: '75 GB' });
    expect(filled.autoFilled.map((item) => item.field)).toEqual(['ageRating', 'fileSize']);

    const same = buildGameSyncDiff(
      { id: 1, ageRating: '18+', fileSize: '60GB' },
      { ageRating: '18+', fileSize: '60 GB' },
    );
    expect(same.updates).toEqual({});
    expect(same.conflicts).toEqual([]);

    const conflicted = buildGameSyncDiff(
      { id: 1, ageRating: '12+', fileSize: '60 GB' },
      { ageRating: '18+', fileSize: '75 GB' },
    );
    expect(conflicted.updates).toEqual({});
    expect(conflicted.conflicts).toEqual([
      {
        field: 'ageRating',
        label: '年龄分级',
        currentValue: '12+',
        suggestedValue: '18+',
        status: 'pending',
      },
      {
        field: 'fileSize',
        label: '游戏容量',
        currentValue: '60 GB',
        suggestedValue: '75 GB',
        status: 'pending',
      },
    ]);
  });

  it('多语言别名按语言补齐或追加，保留现有别名并与主名称相同的语言也补齐', () => {
    const diff = buildGameSyncDiff(
      {
        id: 48,
        aliasesZhHans: null,
        aliasesZhHant: null,
        aliasesEn: 'Stellar Blade',
        aliasesJa: null,
        aliasesKo: null,
      },
      {
        aliasesZhHans: '剑星',
        aliasesZhHant: '劍星',
        aliasesEn: 'Stellar Blade™',
        aliasesJa: 'Stellar Blade™',
        aliasesKo: '스텔라 블레이드™',
      },
    );

    expect(diff.updates.aliasesZhHans).toBe('剑星');
    expect(diff.updates.aliasesZhHant).toBe('劍星');
    expect(diff.updates.aliasesEn).toBe('Stellar Blade,Stellar Blade™');
    expect(diff.updates.aliasesJa).toBe('Stellar Blade™');
    expect(diff.updates.aliasesKo).toBe('스텔라 블레이드™');
    expect(diff.autoFilled.map((item) => item.field)).toEqual([
      'aliasesZhHans',
      'aliasesZhHant',
      'aliasesEn',
      'aliasesJa',
      'aliasesKo',
    ]);
    expect(diff.conflicts).toEqual([]);
  });

  it('已有别名包含抓取名称（忽略大小写）时不重复写入，与主名称相同的别名仍补齐', () => {
    const diff = buildGameSyncDiff(
      {
        id: 1,
        aliasesZhHans: '老头环',
        aliasesEn: 'ELDEN RING,elden ring',
      },
      {
        aliasesZhHans: '艾尔登法环',
        aliasesEn: 'Elden Ring',
      },
    );
    expect(diff.updates).toEqual({ aliasesZhHans: '老头环,艾尔登法环' });
    expect(diff.autoFilled).toEqual([
      { field: 'aliasesZhHans', label: '别名（简体中文）', value: '老头环,艾尔登法环' },
    ]);
    expect(diff.conflicts).toEqual([]);
  });

  it('类型与发售平台合并追加缺失项并保留现有顺序', () => {
    const diff = buildGameSyncDiff(
      {
        id: 1,
        genres: '角色扮演,视觉小说',
        platforms: 'DLsite',
      },
      {
        genres: '冒险,休闲,角色扮演',
        platforms: 'Steam',
      },
    );

    expect(diff.updates.genres).toBe('角色扮演,视觉小说,冒险,休闲');
    expect(diff.updates.platforms).toBe('DLsite,Steam');
    expect(diff.autoFilled).toEqual([
      { field: 'genres', label: '类型', value: '角色扮演,视觉小说,冒险,休闲' },
      { field: 'platforms', label: '发售平台', value: 'DLsite,Steam' },
    ]);
    expect(diff.conflicts).toEqual([]);

    const unchanged = buildGameSyncDiff(
      { id: 1, genres: '动作,冒险,角色扮演', platforms: 'Steam,DLsite' },
      { genres: '动作,冒险,角色扮演', platforms: 'Steam' },
    );
    expect(unchanged.updates).toEqual({});
    expect(unchanged.autoFilled).toEqual([]);
  });

  it('别名追加后超过字段长度上限时跳过，不写入超长值', () => {
    const existing = Array.from({ length: 50 }, (_, index) => `别名${index}`).join(',');
    const diff = buildGameSyncDiff(
      { id: 1, aliasesZhHans: existing },
      { aliasesZhHans: '这是一个会导致超出字段长度限制的新别名' },
    );
    expect(Array.from(existing).length).toBeLessThanOrEqual(255);
    expect(diff.updates.aliasesZhHans).toBeUndefined();
    expect(diff.autoFilled).toEqual([]);
  });
});

describe('pickNextGameForSchedule', () => {
  it('从未同步过的优先，其次最早同步过的，同时间按 ID 升序', () => {
    const games = [
      { id: 1 },
      { id: 2 },
      { id: 3 },
      { id: 4 },
    ];
    const map = new Map<number, number>([
      [1, 1000],
      [2, 3000],
      [4, 2000],
    ]);
    expect(pickNextGameForSchedule(games, map)?.id).toBe(3);

    const tied = new Map<number, number>([
      [1, 1000],
      [2, 1000],
      [3, 2000],
      [4, 1000],
    ]);
    expect(pickNextGameForSchedule(games, tied)?.id).toBe(1);
    expect(pickNextGameForSchedule([], new Map())).toBeUndefined();
  });
});

describe('pickNextGameForMonthlySchedule', () => {
  const now = new Date(2027, 0, 15, 12, 0, 0);
  const monthStart = new Date(2027, 0, 1, 0, 0, 0).getTime();

  it('窗口起点为本地时区当月 1 日 00:00', () => {
    expect(getMonthStartTimestamp(now)).toBe(monthStart);
  });

  it('只保留本月未同步过的游戏，窗口内按从未同步优先、其次最早同步与 ID 升序', () => {
    const games = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const map = new Map<number, number>([
      [1, monthStart - 1],
      [2, monthStart],
      [3, 0],
    ]);

    expect(pickNextGameForMonthlySchedule(games, map, now)?.id).toBe(3);

    map.set(3, monthStart + 1000);
    expect(pickNextGameForMonthlySchedule(games, map, now)?.id).toBe(1);

    map.set(1, monthStart + 2000);
    expect(pickNextGameForMonthlySchedule(games, map, now)).toBeUndefined();
  });

  it('进入下个月后，上个月已同步的游戏重新进入待校对窗口', () => {
    const games = [{ id: 1 }, { id: 2 }];
    const map = new Map<number, number>([
      [1, monthStart + 1000],
      [2, monthStart + 2000],
    ]);
    expect(pickNextGameForMonthlySchedule(games, map, now)).toBeUndefined();
    expect(pickNextGameForMonthlySchedule(games, map, new Date(2027, 1, 1, 0, 0, 0))?.id).toBe(1);
  });
});
