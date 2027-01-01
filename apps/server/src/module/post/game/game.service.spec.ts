import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { In } from 'typeorm';
import { PublishStatusEnum } from '@nest-article/shared';
import { PostGameService } from './game.service';
import { CreatePostGameDto, PushGameInfoDto } from './dto/index';

/**
 * 游戏库服务核心路径：
 * - 全局目录无归属语义：create/update/remove 不做 userId 校验，删除为软删除且不动文章关联
 * - 名称搜索同时匹配名称与别名；articleCount 管理端统计全部未删除文章、游客端只统计已发布
 * - 游客接口仅暴露正常状态（status='0'）且未删除的游戏，字段白名单不含内部管理列
 */
describe('PostGameService', () => {
  const makeChain = () => {
    const chain: Record<string, jest.Mock> = {};
    for (const step of ['where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take', 'select', 'addSelect', 'groupBy']) {
      chain[step] = jest.fn().mockReturnValue(chain);
    }
    chain.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
    chain.getRawMany = jest.fn().mockResolvedValue([]);
    return chain;
  };

  let gameChain: ReturnType<typeof makeChain>;
  let articleChain: ReturnType<typeof makeChain>;
  const gameRepo = {
    createQueryBuilder: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
    update: jest.fn(),
    metadata: { columns: [{ propertyName: 'createTime' }, { propertyName: 'sort' }, { propertyName: 'name' }] },
  };
  const articleRepo = {
    createQueryBuilder: jest.fn(),
  };
  const admin = {
    userId: 1,
    username: 'admin',
    user: { userId: 1, userName: 'admin', nickName: '超管' },
    roles: ['admin'],
    permissions: ['*:*:*'],
  } as any;

  let service: PostGameService;

  beforeEach(() => {
    jest.resetAllMocks();
    gameChain = makeChain();
    articleChain = makeChain();
    gameRepo.createQueryBuilder.mockReturnValue(gameChain);
    articleRepo.createQueryBuilder.mockReturnValue(articleChain);
    service = new PostGameService(gameRepo as any, articleRepo as any);
  });

  describe('findAll（管理端）', () => {
    it('名称搜索同时匹配名称与别名，文章数统计不限发布状态', async () => {
      gameChain.getManyAndCount.mockResolvedValue([[{ id: 1, name: '艾尔登法环', aliasesZhHans: '老头环' }], 1]);
      articleChain.getRawMany.mockResolvedValue([{ gameId: '1', articleCount: '5' }]);

      const res = await service.findAll({ pageNum: 1, pageSize: 10, name: '老头环' } as any);

      expect(gameChain.andWhere).toHaveBeenCalledWith(
        '(game.name LIKE :game_name_kw OR game.originalName LIKE :game_name_kw OR game.aliasesZhHans LIKE :game_name_kw OR game.aliasesZhHant LIKE :game_name_kw OR game.aliasesEn LIKE :game_name_kw OR game.aliasesJa LIKE :game_name_kw OR game.aliasesKo LIKE :game_name_kw)',
        { game_name_kw: '%老头环%' },
      );
      expect(articleChain.andWhere).not.toHaveBeenCalledWith('article.publishStatus = :publishStatus', expect.anything());
      expect(res.data.list[0].articleCount).toBe(5);
      expect(res.data.list[0].aliases).toBe('老头环');
    });

    it('非法 orderByColumn 回退默认排序，不拼进 SQL（防 ORDER BY 注入）', async () => {
      gameChain.getManyAndCount.mockResolvedValue([[], 0]);

      await service.findAll({ pageNum: 1, pageSize: 10, orderByColumn: 'name; DROP TABLE post_game', isAsc: 'ascending' } as any);

      expect(gameChain.orderBy).toHaveBeenCalledWith('game.createTime', 'DESC');
      expect(gameChain.orderBy).not.toHaveBeenCalledWith(expect.stringContaining('DROP TABLE'), expect.anything());
    });
  });

  describe('findGuestAll / findGuestOne（游客端）', () => {
    it('列表仅返回正常状态游戏，文章数只统计已发布', async () => {
      gameChain.getManyAndCount.mockResolvedValue([[{ id: 1, name: '游戏A' }], 1]);
      articleChain.getRawMany.mockResolvedValue([{ gameId: '1', articleCount: '3' }]);

      const res = await service.findGuestAll({ pageNum: 1, pageSize: 10 } as any);

      expect(gameChain.andWhere).toHaveBeenCalledWith('game.status = :status', { status: '0' });
      expect(articleChain.andWhere).toHaveBeenCalledWith('article.publishStatus = :publishStatus', {
        publishStatus: PublishStatusEnum.PUBLISHED,
      });
      expect(res.data.list[0].articleCount).toBe(3);
    });

    it('详情：停用或已删除的游戏对游客不可见', async () => {
      gameRepo.findOne.mockResolvedValue(null);

      await expect(service.findGuestOne(9)).rejects.toMatchObject({ code: 500, msg: '游戏不存在' });
      expect(gameRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 9, delFlag: '0', status: '0' } }),
      );
      expect(articleChain.getRawMany).not.toHaveBeenCalled();
    });

    it('详情：正常游戏回填已发布文章数', async () => {
      gameRepo.findOne.mockResolvedValue({ id: 9, name: '游戏B' });
      articleChain.getRawMany.mockResolvedValue([{ gameId: '9', articleCount: '2' }]);

      const res = await service.findGuestOne(9);

      expect(res.data.articleCount).toBe(2);
    });

    it('详情与列表：游客字段白名单包含新增资料字段，不含内部管理列', async () => {
      gameRepo.findOne.mockResolvedValue({ id: 9, name: '游戏B' });
      articleChain.getRawMany.mockResolvedValue([]);

      await service.findGuestOne(9);

      const detailSelect = gameRepo.findOne.mock.calls[0][0].select;
      const newFields = ['originalName', 'genres', 'ageRating', 'languages', 'fileSize', 'version', 'publisher', 'icon', 'steamAppId', 'dlsiteId', 'updateTime'];
      const aliasFields = ['aliasesZhHans', 'aliasesZhHant', 'aliasesEn', 'aliasesJa', 'aliasesKo'];
      const descriptionFields = ['descriptionZhHans', 'descriptionZhHant', 'descriptionEn', 'descriptionJa', 'descriptionKo'];
      expect(detailSelect).toEqual(expect.arrayContaining([...descriptionFields, ...aliasFields, 'developer', ...newFields]));
      expect(detailSelect).not.toEqual(expect.arrayContaining(['aliases', 'officialName', 'englishName']));
      expect(detailSelect).not.toEqual(expect.arrayContaining(['delFlag', 'status', 'updateBy', 'engine', 'playMode', 'platformNote', 'releaseNote']));

      await service.findGuestAll({ pageNum: 1, pageSize: 10 } as any);

      const listSelect = gameChain.select.mock.calls[0][0];
      expect(listSelect).toEqual(expect.arrayContaining(newFields.map((f) => `game.${f}`)));
      expect(listSelect).toEqual(expect.arrayContaining(aliasFields.map((f) => `game.${f}`)));
      expect(listSelect).toEqual(expect.arrayContaining(descriptionFields.map((f) => `game.${f}`)));
      expect(listSelect).not.toEqual(expect.arrayContaining(['game.aliases', 'game.officialName', 'game.englishName']));
      expect(listSelect).not.toEqual(expect.arrayContaining(['game.delFlag', 'game.status', 'game.updateBy']));
    });

    it('详情：按 lang 解析 description，缺省简体中文优先并回退，同时返回 5 个语言原列', async () => {
      gameRepo.findOne.mockResolvedValue({
        id: 9,
        name: '游戏B',
        descriptionZhHans: '简体简介',
        descriptionZhHant: '繁體簡介',
        descriptionEn: 'English description',
        descriptionJa: null,
        descriptionKo: null,
      });
      articleChain.getRawMany.mockResolvedValue([]);

      const zh = await service.findGuestOne(9);
      expect(zh.data.description).toBe('简体简介');
      expect(zh.data.descriptionEn).toBe('English description');

      const en = await service.findGuestOne(9, 'en-US');
      expect(en.data.description).toBe('English description');

      const ja = await service.findGuestOne(9, 'ja');
      expect(ja.data.description).toBe('简体简介');
    });

    it('详情：各语言简介均为空时 description 为 null', async () => {
      gameRepo.findOne.mockResolvedValue({ id: 9, name: '游戏B', descriptionZhHans: null });

      const res = await service.findGuestOne(9);

      expect(res.data.description).toBeNull();
    });

    it('列表：只返回解析后的 description，剔除 5 个语言原列', async () => {
      gameChain.getManyAndCount.mockResolvedValue([
        [
          {
            id: 1,
            name: '游戏A',
            aliasesZhHans: '简中别名',
            aliasesZhHant: null,
            aliasesEn: 'English Alias',
            aliasesJa: null,
            aliasesKo: null,
            descriptionZhHans: '简体简介',
            descriptionZhHant: null,
            descriptionEn: 'English description',
            descriptionJa: null,
            descriptionKo: null,
          },
        ],
        1,
      ]);
      articleChain.getRawMany.mockResolvedValue([]);

      const res = await service.findGuestAll({ pageNum: 1, pageSize: 10, lang: 'en' } as any);

      expect(res.data.list[0].description).toBe('English description');
      expect(res.data.list[0].aliases).toBe('简中别名,English Alias');
      expect(res.data.list[0].aliasesZhHans).toBe('简中别名');
      expect(res.data.list[0]).not.toHaveProperty('descriptionZhHans');
      expect(res.data.list[0]).not.toHaveProperty('descriptionZhHant');
      expect(res.data.list[0]).not.toHaveProperty('descriptionEn');
      expect(res.data.list[0]).not.toHaveProperty('descriptionJa');
      expect(res.data.list[0]).not.toHaveProperty('descriptionKo');
    });
  });

  describe('create / update / remove', () => {
    it('create：releaseDate 空串归一为 null，createBy 取操作人昵称', async () => {
      gameRepo.create.mockImplementation((data) => data);
      gameRepo.save.mockResolvedValue({});

      await service.create({ name: '新游戏', releaseDate: '' } as any, admin);

      expect(gameRepo.create).toHaveBeenCalledWith(expect.objectContaining({ name: '新游戏', releaseDate: null, createBy: '超管' }));
    });

    it('update：游戏不存在拒绝写库；releaseDate 空串归一为 null', async () => {
      gameRepo.findOne.mockResolvedValue(null);
      await expect(service.update({ id: 5, name: '改名' } as any, admin)).rejects.toMatchObject({ code: 500, msg: '游戏不存在' });
      expect(gameRepo.update).not.toHaveBeenCalled();

      gameRepo.findOne.mockResolvedValue({ id: 5, name: '旧名' });
      gameRepo.update.mockResolvedValue({ affected: 1 });
      await service.update({ id: 5, name: '新名', releaseDate: '' } as any, admin);

      expect(gameRepo.update).toHaveBeenCalledWith({ id: 5 }, expect.objectContaining({ name: '新名', releaseDate: null, updateBy: '超管' }));
    });

    it('create/update：dlsiteId 去空白转大写，空值归一为 null，未传字段不覆盖', async () => {
      gameRepo.create.mockImplementation((data) => data);
      gameRepo.save.mockResolvedValue({});
      gameRepo.findOne.mockResolvedValue({ id: 5, name: '旧名' });
      gameRepo.update.mockResolvedValue({ affected: 1 });

      await service.create({ name: 'DLsite 游戏', dlsiteId: ' rj01234567 ' } as any, admin);
      expect(gameRepo.create).toHaveBeenCalledWith(expect.objectContaining({ dlsiteId: 'RJ01234567' }));

      await service.update({ id: 5, name: '改名', dlsiteId: 'vj123456' } as any, admin);
      expect(gameRepo.update).toHaveBeenLastCalledWith(
        { id: 5 },
        expect.objectContaining({ name: '改名', dlsiteId: 'VJ123456', updateBy: '超管' }),
      );

      await service.update({ id: 5, name: '清空编号', dlsiteId: null } as any, admin);
      expect(gameRepo.update).toHaveBeenLastCalledWith(
        { id: 5 },
        expect.objectContaining({ dlsiteId: null }),
      );

      await service.update({ id: 5, name: '只改名字' } as any, admin);
      expect(gameRepo.update).toHaveBeenLastCalledWith(
        { id: 5 },
        expect.not.objectContaining({ dlsiteId: expect.anything() }),
      );
    });

    it('storeLinks 多链接去空去重并同步首条到 storeUrl，清空列表同时清空 storeUrl', async () => {
      gameRepo.create.mockImplementation((data) => data);
      gameRepo.save.mockResolvedValue({});
      gameRepo.findOne.mockResolvedValue({ id: 5 });
      gameRepo.update.mockResolvedValue({ affected: 1 });

      await service.create(
        {
          name: '多平台游戏',
          storeLinks: [
            { platform: 'Steam', url: 'https://store.steampowered.com/app/1' },
            { platform: 'Steam', url: 'https://store.steampowered.com/app/1' },
            { platform: '', url: 'https://www.dlsite.com/maniax/work/=/product_id/RJ1.html' },
            { platform: '空行', url: '' },
          ],
        } as any,
        admin,
      );
      expect(gameRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          storeLinks: [
            { platform: 'Steam', url: 'https://store.steampowered.com/app/1' },
            { platform: 'DLsite', url: 'https://www.dlsite.com/maniax/work/=/product_id/RJ1.html' },
          ],
          storeUrl: 'https://store.steampowered.com/app/1',
        }),
      );

      await service.update({ id: 5, storeLinks: [] } as any, admin);
      expect(gameRepo.update).toHaveBeenCalledWith({ id: 5 }, expect.objectContaining({ storeLinks: null, storeUrl: null }));

      await service.update({ id: 5, name: '只改名字' } as any, admin);
      expect(gameRepo.update).toHaveBeenLastCalledWith({ id: 5 }, expect.not.objectContaining({ storeLinks: expect.anything() }));
    });

    it('remove：批量软删除，不触碰文章表（已关联文章的 gameId 保留原值）', async () => {
      gameRepo.find.mockResolvedValue([{ id: 1 }, { id: 2 }]);
      gameRepo.update.mockResolvedValue({ affected: 2 });

      await service.remove([1, 2]);

      expect(gameRepo.update).toHaveBeenCalledWith({ id: In([1, 2]) }, { delFlag: '1' });
      expect(articleRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('remove：无可删除游戏时报错，不执行软删除', async () => {
      gameRepo.find.mockResolvedValue([]);

      await expect(service.remove([99])).rejects.toMatchObject({ code: 500, msg: '未找到可删除的游戏' });
      expect(gameRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('CreatePostGameDto 校验约束', () => {
    it('合法输入通过校验（releaseDate/storeUrl 空串放行）', async () => {
      const dto = plainToInstance(CreatePostGameDto, {
        name: '艾尔登法环',
        aliasesZhHans: '老头环,艾尔登法环',
        aliasesEn: 'Elden Ring',
        platforms: 'PC,PS5',
        releaseDate: '2022-02-25',
        storeUrl: 'https://store.steampowered.com/app/1245620',
        developer: 'FromSoftware',
        descriptionZhHans: '类魂动作角色扮演游戏。',
        descriptionEn: 'A dark fantasy action RPG.',
        sort: 10,
        status: '0',
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);

      const empty = plainToInstance(CreatePostGameDto, { name: '未定发售', releaseDate: '', storeUrl: '' });
      expect(await validate(empty)).toHaveLength(0);
    });

    it('多语言简介超长被拦截', async () => {
      const dto = plainToInstance(CreatePostGameDto, {
        name: '游戏',
        descriptionZhHans: '简'.repeat(5001),
        descriptionZhHant: '繁'.repeat(5001),
        descriptionEn: 'e'.repeat(5001),
        descriptionJa: 'あ'.repeat(5001),
        descriptionKo: '한'.repeat(5001),
      });

      const errors = await validate(dto);
      expect(errors.map((err) => err.property).sort()).toEqual(
        ['descriptionEn', 'descriptionJa', 'descriptionKo', 'descriptionZhHans', 'descriptionZhHant'].sort(),
      );
    });

    it('多语言别名/译名超长被拦截', async () => {
      const dto = plainToInstance(CreatePostGameDto, {
        name: '游戏',
        aliasesZhHans: '名'.repeat(256),
        aliasesZhHant: '名'.repeat(256),
        aliasesEn: 'n'.repeat(256),
        aliasesJa: 'あ'.repeat(256),
        aliasesKo: '한'.repeat(256),
      });

      const errors = await validate(dto);
      expect(errors.map((err) => err.property).sort()).toEqual(
        ['aliasesEn', 'aliasesJa', 'aliasesKo', 'aliasesZhHans', 'aliasesZhHant'].sort(),
      );
    });

    it('字典资料字段：正常填写通过，超长按字段拦截', async () => {
      const ok = plainToInstance(CreatePostGameDto, {
        name: '古式按摩店',
        originalName: '極道無賴：横浜マッサージ店編',
        aliasesZhHans: '极道无赖：横滨按摩店篇',
        aliasesEn: 'Yakuza Rogue: Yokohama Massage Parlor Chapter',
        genres: '模拟经营,策略,成人向',
        ageRating: '18+',
        platforms: 'Steam,DLsite',
        languages: '日语,简体中文',
        fileSize: '1.12 GB',
        version: 'v1.0',
        publisher: 'WAKUWAKU',
      });
      expect(await validate(ok)).toHaveLength(0);

      const tooLong = plainToInstance(CreatePostGameDto, { name: '游戏', ageRating: '长'.repeat(33), platforms: '长'.repeat(129) });
      const errors = await validate(tooLong);
      expect(errors.map((err) => err.property).sort()).toEqual(['ageRating', 'platforms']);
    });

    it('steamAppId：合法正整数通过，0 与非整数被拦截', async () => {
      const ok = plainToInstance(CreatePostGameDto, { name: '艾尔登法环', steamAppId: 1245620 });
      expect(await validate(ok)).toHaveLength(0);

      const zero = plainToInstance(CreatePostGameDto, { name: '游戏', steamAppId: 0 });
      expect((await validate(zero)).map((err) => err.property)).toEqual(['steamAppId']);

      const notInt = plainToInstance(CreatePostGameDto, { name: '游戏', steamAppId: 'abc' });
      expect((await validate(notInt)).map((err) => err.property)).toEqual(['steamAppId']);
    });

    it('dlsiteId：字母前缀加数字通过，空串放行，非法格式被拦截', async () => {
      const upper = plainToInstance(CreatePostGameDto, { name: 'DLsite 游戏', dlsiteId: 'RJ01234567' });
      expect(await validate(upper)).toHaveLength(0);

      const lower = plainToInstance(CreatePostGameDto, { name: 'DLsite 游戏', dlsiteId: 'vj123456' });
      expect(await validate(lower)).toHaveLength(0);

      const empty = plainToInstance(CreatePostGameDto, { name: '未定编号', dlsiteId: '' });
      expect(await validate(empty)).toHaveLength(0);

      const bad = plainToInstance(CreatePostGameDto, { name: '游戏', dlsiteId: 'https://www.dlsite.com/maniax/work/=/product_id/RJ01234567.html' });
      expect((await validate(bad)).map((err) => err.property)).toEqual(['dlsiteId']);

      const short = plainToInstance(CreatePostGameDto, { name: '游戏', dlsiteId: 'RJ12' });
      expect((await validate(short)).map((err) => err.property)).toEqual(['dlsiteId']);
    });

    it('非法日期格式、javascript: 链接、超长名称、负 sort 均被拦截', async () => {
      const dto = plainToInstance(CreatePostGameDto, {
        name: '长'.repeat(129),
        releaseDate: '2022/02/25',
        storeUrl: 'javascript:alert(1)',
        sort: -1,
      });

      const errors = await validate(dto);
      const props = errors.map((err) => err.property).sort();
      expect(props).toEqual(['name', 'releaseDate', 'sort', 'storeUrl']);
    });

    it('storeLinks 列表嵌套校验：非法 url、空 platform、超量条目被拦截', async () => {
      const ok = plainToInstance(CreatePostGameDto, {
        name: '多平台游戏',
        storeLinks: [
          { platform: 'Steam', url: 'https://store.steampowered.com/app/1' },
          { platform: 'DLsite', url: 'https://www.dlsite.com/maniax/work/=/product_id/RJ1.html' },
        ],
      });
      expect(await validate(ok)).toHaveLength(0);

      const bad = plainToInstance(CreatePostGameDto, {
        name: '游戏',
        storeLinks: [
          { platform: '', url: 'javascript:alert(1)' },
          { platform: 'Epic', url: 'not-a-url' },
        ],
      });
      const errors = await validate(bad);
      expect(errors.map((err) => err.property)).toEqual(['storeLinks']);
    });
  });

  describe('pushInfo（游戏资料推送远端比对）', () => {
    const remoteGames = [
      {
        id: 1,
        name: '艾尔登法环',
        originalName: 'ELDEN RING',
        aliasesZhHans: '艾尔登法环：官方，老头环，黄金树幽影',
        aliasesZhHant: null,
        aliasesEn: 'Elden Ring; elDEN ring',
        aliasesJa: null,
        aliasesKo: null,
        steamAppId: 1245620,
      },
      {
        id: 2,
        name: '黑神话：悟空',
        originalName: null,
        aliasesZhHans: null,
        aliasesZhHant: null,
        aliasesEn: 'Black Myth: Wukong',
        aliasesJa: null,
        aliasesKo: null,
        steamAppId: 2358720,
      },
    ];

    it('steamAppId 命中且名称一致：matched，返回远端信息', async () => {
      gameRepo.find.mockResolvedValue(remoteGames);

      const res = await service.pushInfo({
        games: [{ steamAppId: 1245620, name: '  艾尔登法环  ', aliases: ['ELDEN RING'], source: 'steam' }],
      } as any);

      expect(res.data.summary).toEqual({ total: 1, matched: 1, conflict: 0, unmatched: 0, created: 0, enriched: 0 });
      expect(res.data.results[0]).toEqual({
        steamAppId: 1245620,
        name: '  艾尔登法环  ',
        status: 'matched',
        gameId: 1,
        matchedBy: 'steamAppId',
        remoteName: '艾尔登法环',
        remoteNames: ['艾尔登法环', 'ELDEN RING', '艾尔登法环：官方', '老头环', '黄金树幽影'],
      });
    });

    it('无 steamAppId 或未命中时按名称匹配：远端别名/首发名/忽略大小写与首尾空格命中 matched', async () => {
      gameRepo.find.mockResolvedValue(remoteGames);

      const res = await service.pushInfo({
        games: [
          { name: '  elden ring  ' },
          { name: '老头环' },
          { steamAppId: 999, name: '黑神话：悟空' },
        ],
      } as any);

      expect(res.data.results.map((r: any) => [r.status, r.gameId, r.matchedBy])).toEqual([
        ['matched', 1, 'name'],
        ['matched', 1, 'name'],
        ['matched', 2, 'name'],
      ]);
      expect(res.data.summary).toEqual({ total: 3, matched: 3, conflict: 0, unmatched: 0, created: 0, enriched: 0 });
    });

    it('命中远端但推送主名称不在远端已知名称集合：conflict', async () => {
      gameRepo.find.mockResolvedValue(remoteGames);

      const res = await service.pushInfo({
        games: [
          { steamAppId: 1245620, name: '艾尔登法环 重制版' },
          { name: '未知译名', aliases: ['ELDEN RING'] },
        ],
      } as any);

      expect(res.data.results[0]).toEqual({
        steamAppId: 1245620,
        name: '艾尔登法环 重制版',
        status: 'conflict',
        gameId: 1,
        matchedBy: 'steamAppId',
        remoteName: '艾尔登法环',
        remoteNames: ['艾尔登法环', 'ELDEN RING', '艾尔登法环：官方', '老头环', '黄金树幽影'],
      });
      expect(res.data.results[1]).toMatchObject({
        status: 'conflict',
        gameId: 1,
        matchedBy: 'name',
        remoteName: '艾尔登法环',
      });
      expect(res.data.summary).toEqual({ total: 2, matched: 0, conflict: 2, unmatched: 0, created: 0, enriched: 0 });
    });

    it('未命中且没带 steamAppId：unmatched，不写库，不带 gameId/matchedBy/remoteName/remoteNames', async () => {
      gameRepo.find.mockResolvedValue(remoteGames);

      const res = await service.pushInfo({
        games: [{ name: '不存在的游戏', aliases: ['Nope'] }],
      } as any);

      expect(res.data.summary).toEqual({ total: 1, matched: 0, conflict: 0, unmatched: 1, created: 0, enriched: 0 });
      expect(res.data.results[0]).toEqual({ name: '不存在的游戏', status: 'unmatched' });
      expect(res.data.results[0]).not.toHaveProperty('gameId');
      expect(res.data.results[0]).not.toHaveProperty('matchedBy');
      expect(res.data.results[0]).not.toHaveProperty('remoteName');
      expect(res.data.results[0]).not.toHaveProperty('remoteNames');
      expect(gameRepo.create).not.toHaveBeenCalled();
      expect(gameRepo.save).not.toHaveBeenCalled();
    });

    it('未命中且带 steamAppId：按推送资料入库并返回 created', async () => {
      gameRepo.find.mockResolvedValue(remoteGames);
      gameRepo.create.mockImplementation((data) => ({ ...data }));
      gameRepo.save.mockImplementation(async (data) => ({ ...data, id: 46 }));

      const res = await service.pushInfo(
        {
          games: [
            {
              steamAppId: 1234567,
              name: '  新游戏  ',
              aliases: ['New Game', '新游戏', 'New Game'],
              source: 'steam',
            },
          ],
        } as any,
        admin,
      );

      expect(res.data.summary).toEqual({ total: 1, matched: 0, conflict: 0, unmatched: 0, created: 1, enriched: 0 });
      expect(res.data.results[0]).toEqual({
        steamAppId: 1234567,
        name: '  新游戏  ',
        status: 'created',
        gameId: 46,
        remoteName: '新游戏',
        remoteNames: ['新游戏', 'New Game'],
      });
      expect(gameRepo.create).toHaveBeenCalledWith({
        name: '新游戏',
        aliasesEn: 'New Game',
        platforms: 'Steam',
        steamAppId: 1234567,
        storeUrl: 'https://store.steampowered.com/app/1234567/',
        storeLinks: [{ platform: 'Steam', url: 'https://store.steampowered.com/app/1234567/' }],
        createBy: '超管',
      });
      expect(gameRepo.save).toHaveBeenCalledTimes(1);
    });

    it('同批重复的未收录游戏只入库一次，后续条目命中新建记录', async () => {
      gameRepo.find.mockResolvedValue([]);
      gameRepo.create.mockImplementation((data) => ({ ...data }));
      gameRepo.save.mockImplementation(async (data) => ({ ...data, id: 51 }));

      const res = await service.pushInfo({
        games: [
          { steamAppId: 300000, name: '批量游戏', aliases: ['Batch Game'], source: 'steam' },
          { steamAppId: 300000, name: '批量游戏', aliases: ['Batch Game'], source: 'steam' },
        ],
      } as any);

      expect(res.data.summary).toEqual({ total: 2, matched: 1, conflict: 0, unmatched: 0, created: 1, enriched: 0 });
      expect(res.data.results[0]).toMatchObject({ status: 'created', gameId: 51 });
      expect(res.data.results[1]).toMatchObject({ status: 'matched', gameId: 51, matchedBy: 'steamAppId' });
      expect(gameRepo.save).toHaveBeenCalledTimes(1);
    });

    it('入库别名按语言分列，各语言内去重并限制在 varchar(255) 内', async () => {
      gameRepo.find.mockResolvedValue([]);
      gameRepo.create.mockImplementation((data) => ({ ...data }));
      gameRepo.save.mockImplementation(async (data) => ({ ...data, id: 52 }));
      const first = '甲'.repeat(100);
      const second = '乙'.repeat(100);
      const third = '丙'.repeat(100);

      await service.pushInfo({
        games: [
          {
            steamAppId: 300001,
            name: '长别名游戏',
            aliases: ['', '长别名游戏', first, second, first, third],
          },
        ],
      } as any);

      const created = gameRepo.create.mock.calls[0][0];
      expect(created.aliasesZhHans).toBe(`${first},${second}`);
      expect(Array.from(created.aliasesZhHans as string).length).toBeLessThanOrEqual(255);
      expect(created).not.toHaveProperty('aliasesEn');
    });

    it('推送多语言别名按文本语言自动归入对应语言列，并跳过与主名称相同的值', async () => {
      gameRepo.find.mockResolvedValue([]);
      gameRepo.create.mockImplementation((data) => ({ ...data }));
      gameRepo.save.mockImplementation(async (data) => ({ ...data, id: 54 }));

      await service.pushInfo({
        games: [
          {
            steamAppId: 300002,
            name: '多语言别名',
            aliases: ['多语言别名', '新游戏', '新遊戲', 'New Game', '新しいゲーム', '새 게임', 'New Game'],
          },
        ],
      } as any);

      const created = gameRepo.create.mock.calls[0][0];
      expect(created.aliasesZhHans).toBe('新游戏');
      expect(created.aliasesZhHant).toBe('新遊戲');
      expect(created.aliasesEn).toBe('New Game');
      expect(created.aliasesJa).toBe('新しいゲーム');
      expect(created.aliasesKo).toBe('새 게임');
    });

    it('summary 自洽且 results 顺序与请求 games 一致', async () => {
      gameRepo.find.mockResolvedValue(remoteGames);

      const res = await service.pushInfo({
        games: [
          { name: '不存在' },
          { steamAppId: 2358720, name: '黑神话：悟空 改名' },
          { name: 'Black Myth: Wukong' },
        ],
      } as any);

      expect(res.data.results.map((r: any) => r.name)).toEqual(['不存在', '黑神话：悟空 改名', 'Black Myth: Wukong']);
      expect(res.data.results.map((r: any) => r.status)).toEqual(['unmatched', 'conflict', 'matched']);
      expect(res.data.summary).toEqual({ total: 3, matched: 1, conflict: 1, unmatched: 1, created: 0, enriched: 0 });
    });

    it('仅查询正常状态游戏（delFlag=0 且 status=0），无 AppID 的未收录游戏不写库', async () => {
      gameRepo.find.mockResolvedValue([]);

      const res = await service.pushInfo({ games: [{ name: '任意游戏' }] } as any);

      expect(gameRepo.find).toHaveBeenCalledWith({
        where: { delFlag: '0', status: '0' },
        select: [
          'id', 'name', 'originalName', 'steamAppId',
          'aliasesZhHans', 'aliasesZhHant', 'aliasesEn', 'aliasesJa', 'aliasesKo',
          'cover', 'icon', 'releaseDate', 'developer', 'publisher', 'genres', 'languages',
          'descriptionZhHans', 'descriptionZhHant', 'descriptionEn', 'descriptionJa', 'descriptionKo',
        ],
        order: { id: 'ASC' },
      });
      expect(gameRepo.update).not.toHaveBeenCalled();
      expect(gameRepo.create).not.toHaveBeenCalled();
      expect(gameRepo.save).not.toHaveBeenCalled();
      expect(res.data.results[0].status).toBe('unmatched');
    });

    it('同一 steamAppId 或同名命中多条远端游戏时取 id 最小的一条', async () => {
      gameRepo.find.mockResolvedValue([
        { id: 7, name: '同名游戏', steamAppId: 100 },
        { id: 3, name: '同名游戏', steamAppId: 100 },
        { id: 5, name: '其它名称', steamAppId: 200 },
      ]);

      const res = await service.pushInfo({
        games: [
          { steamAppId: 100, name: '同名游戏' },
          { name: '同名游戏' },
        ],
      } as any);

      expect(res.data.results[0]).toMatchObject({ status: 'matched', gameId: 3, matchedBy: 'steamAppId' });
      expect(res.data.results[1]).toMatchObject({ status: 'matched', gameId: 3, matchedBy: 'name' });
    });

    it('未收录 Steam 游戏入库时带上补充资料（封面、图标、首发日期、开发商、发行商、类型、语言、简介）', async () => {
      gameRepo.find.mockResolvedValue([]);
      gameRepo.create.mockImplementation((data) => ({ ...data }));
      gameRepo.save.mockImplementation(async (data) => ({ ...data, id: 53 }));

      const res = await service.pushInfo(
        {
          games: [
            {
              steamAppId: 1234567,
              name: '新游戏',
              aliases: ['New Game'],
              source: 'steam',
              cover: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1234567/header.jpg',
              icon: '/profile/game/icon/new-game_123.png',
              releaseDate: '2021-11-11',
              developer: '开发商A、开发商B',
              publisher: '发行商',
              genres: '冒险,模拟经营',
              languages: '简体中文,英语',
              description: '一段简介',
            },
          ],
        } as any,
        admin,
      );

      expect(res.data.results[0]).toMatchObject({ status: 'created', gameId: 53 });
      expect(res.data.summary).toEqual({ total: 1, matched: 0, conflict: 0, unmatched: 0, created: 1, enriched: 0 });
      expect(gameRepo.create).toHaveBeenCalledWith({
        name: '新游戏',
        aliasesEn: 'New Game',
        platforms: 'Steam',
        steamAppId: 1234567,
        storeUrl: 'https://store.steampowered.com/app/1234567/',
        storeLinks: [{ platform: 'Steam', url: 'https://store.steampowered.com/app/1234567/' }],
        cover: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1234567/header.jpg',
        icon: '/profile/game/icon/new-game_123.png',
        releaseDate: '2021-11-11',
        developer: '开发商A、开发商B',
        publisher: '发行商',
        genres: '冒险,模拟经营',
        languages: '简体中文,英语',
        descriptionZhHans: '一段简介',
        createBy: '超管',
      });
    });

    it('命中已收录游戏时只补齐空字段，不覆盖远端已有资料', async () => {
      gameRepo.find.mockResolvedValue([
        {
          id: 10,
          name: '示例游戏',
          steamAppId: 100,
          aliasesZhHans: null,
          aliasesZhHant: null,
          aliasesEn: null,
          aliasesJa: null,
          aliasesKo: null,
          cover: 'https://remote.example/cover.jpg',
          icon: null,
          releaseDate: null,
          developer: '',
          publisher: null,
          genres: null,
          languages: null,
          descriptionZhHans: null,
          descriptionZhHant: null,
          descriptionEn: null,
          descriptionJa: null,
          descriptionKo: null,
        },
      ]);

      const res = await service.pushInfo(
        {
          games: [
            {
              steamAppId: 100,
              name: '示例游戏',
              aliases: ['Sample'],
              source: 'steam',
              cover: 'https://steam.example/cover.jpg',
              icon: '/profile/game/icon/sample_1.png',
              releaseDate: '2021-11-11',
              developer: 'Steam 开发商',
              publisher: 'Steam 发行商',
              genres: '冒险',
              languages: '简体中文',
              description: 'Steam 简介',
            },
          ],
        } as any,
        admin,
      );

      expect(res.data.results[0]).toMatchObject({ status: 'matched', gameId: 10, enriched: true });
      expect(res.data.summary).toEqual({ total: 1, matched: 1, conflict: 0, unmatched: 0, created: 0, enriched: 1 });
      expect(gameRepo.update).toHaveBeenCalledWith(
        { id: 10 },
        {
          aliasesEn: 'Sample',
          icon: '/profile/game/icon/sample_1.png',
          releaseDate: '2021-11-11',
          developer: 'Steam 开发商',
          publisher: 'Steam 发行商',
          genres: '冒险',
          languages: '简体中文',
          descriptionZhHans: 'Steam 简介',
          updateBy: '超管',
        },
      );
    });

    it('命中无 steamAppId 的游戏时也会补齐缺失图标', async () => {
      gameRepo.find.mockResolvedValue([
        { id: 12, name: '本地游戏', steamAppId: null, aliasesZhHans: '已有别名', icon: null },
      ]);

      const res = await service.pushInfo(
        {
          games: [{ name: '本地游戏', icon: '/profile/game/icon/local_1.png' }],
        } as any,
        admin,
      );

      expect(res.data.results[0]).toMatchObject({ status: 'matched', gameId: 12, enriched: true });
      expect(gameRepo.update).toHaveBeenCalledWith(
        { id: 12 },
        { icon: '/profile/game/icon/local_1.png', updateBy: '超管' },
      );
    });

    it('命中已收录且资料齐全时不写库，也不标记 enriched', async () => {
      gameRepo.find.mockResolvedValue([
        {
          id: 11,
          name: '完整游戏',
          steamAppId: 101,
          aliasesZhHans: '已有别名',
          aliasesZhHant: null,
          aliasesEn: 'Old Alias',
          aliasesJa: null,
          aliasesKo: null,
          cover: 'https://remote.example/cover.jpg',
          icon: '/profile/game/icon/old.png',
          releaseDate: '2020-01-02',
          developer: '原开发商',
          publisher: '原发行商',
          genres: '动作',
          languages: '简体中文',
          descriptionZhHans: '原简介',
          descriptionZhHant: null,
          descriptionEn: null,
          descriptionJa: null,
          descriptionKo: null,
        },
      ]);

      const res = await service.pushInfo(
        {
          games: [
            {
              steamAppId: 101,
              name: '完整游戏',
              aliases: ['New Alias'],
              source: 'steam',
              cover: 'https://steam.example/cover.jpg',
              icon: '/profile/game/icon/new.png',
              releaseDate: '2021-11-11',
              developer: '新开发商',
              publisher: '新发行商',
              genres: '冒险',
              languages: '英语',
              description: '新简介',
            },
          ],
        } as any,
        admin,
      );

      expect(res.data.results[0].status).toBe('matched');
      expect(res.data.results[0]).not.toHaveProperty('enriched');
      expect(res.data.summary).toEqual({ total: 1, matched: 1, conflict: 0, unmatched: 0, created: 0, enriched: 0 });
      expect(gameRepo.update).not.toHaveBeenCalled();
    });

    it('推送简介按主语言自动归入对应语言列，无有效文字时忽略简介', async () => {
      gameRepo.find.mockResolvedValue([]);
      gameRepo.create.mockImplementation((data) => ({ ...data }));
      let nextId = 60;
      gameRepo.save.mockImplementation(async (data) => ({ ...data, id: nextId++ }));

      await service.pushInfo({
        games: [
          { steamAppId: 400001, name: 'English Game', description: 'An adventure game set in a fantasy world.' },
          { steamAppId: 400002, name: '中文游戏', description: '这是一款动作角色扮演游戏。' },
          { steamAppId: 400003, name: '无语言游戏', description: '12345 !!!' },
        ],
      } as any);

      expect(gameRepo.create.mock.calls[0][0].descriptionEn).toBe('An adventure game set in a fantasy world.');
      expect(gameRepo.create.mock.calls[0][0]).not.toHaveProperty('descriptionZhHans');
      expect(gameRepo.create.mock.calls[1][0].descriptionZhHans).toBe('这是一款动作角色扮演游戏。');
      expect(gameRepo.create.mock.calls[2][0]).not.toHaveProperty('descriptionZhHans');
      expect(gameRepo.create.mock.calls[2][0]).not.toHaveProperty('descriptionEn');
    });

    it('推送简介显式 descriptionLang 优先于自动识别，并按语言列独立补空', async () => {
      gameRepo.find.mockResolvedValue([
        {
          id: 20,
          name: '多语言游戏',
          steamAppId: 500,
          aliasesZhHans: '已有别名',
          cover: 'https://remote.example/cover.jpg',
          icon: '/profile/game/icon/old.png',
          releaseDate: '2020-01-01',
          developer: '开发商',
          publisher: '发行商',
          genres: '动作',
          languages: '简体中文',
          descriptionZhHans: '已有简中',
          descriptionZhHant: null,
          descriptionEn: null,
          descriptionJa: null,
          descriptionKo: null,
        },
      ]);
      gameRepo.update.mockResolvedValue({ affected: 1 });

      const res = await service.pushInfo(
        {
          games: [
            {
              steamAppId: 500,
              name: '多语言游戏',
              description: '这段中文被显式标为日文',
              descriptionLang: 'ja',
            },
          ],
        } as any,
        admin,
      );

      expect(res.data.results[0]).toMatchObject({ status: 'matched', gameId: 20, enriched: true });
      expect(gameRepo.update).toHaveBeenCalledWith(
        { id: 20 },
        { descriptionJa: '这段中文被显式标为日文', updateBy: '超管' },
      );
    });

    it('已收录游戏补齐多语言别名时按语言列独立判空，不覆盖已有语言列', async () => {
      gameRepo.find.mockResolvedValue([
        {
          id: 22,
          name: '双语别名游戏',
          steamAppId: 502,
          aliasesZhHans: '已有别名',
          aliasesZhHant: null,
          aliasesEn: null,
          aliasesJa: null,
          aliasesKo: null,
        },
      ]);
      gameRepo.update.mockResolvedValue({ affected: 1 });

      const res = await service.pushInfo(
        {
          games: [
            {
              steamAppId: 502,
              name: '双语别名游戏',
              aliases: ['新简体别名', 'New Alias', '新しい別名'],
            },
          ],
        } as any,
        admin,
      );

      expect(res.data.results[0]).toMatchObject({ status: 'matched', gameId: 22, enriched: true });
      expect(gameRepo.update).toHaveBeenCalledWith(
        { id: 22 },
        { aliasesEn: 'New Alias', aliasesJa: '新しい別名', updateBy: '超管' },
      );
    });

    it('已收录游戏有简中简介时仍可补齐英文简介', async () => {
      gameRepo.find.mockResolvedValue([
        {
          id: 21,
          name: '双语游戏',
          steamAppId: 501,
          aliasesZhHans: '已有别名',
          cover: 'https://remote.example/cover.jpg',
          icon: '/profile/game/icon/old.png',
          releaseDate: '2020-01-01',
          developer: '开发商',
          publisher: '发行商',
          genres: '动作',
          languages: '简体中文',
          descriptionZhHans: '已有简中',
          descriptionZhHant: null,
          descriptionEn: null,
          descriptionJa: null,
          descriptionKo: null,
        },
      ]);
      gameRepo.update.mockResolvedValue({ affected: 1 });

      const res = await service.pushInfo(
        {
          games: [{ steamAppId: 501, name: '双语游戏', description: 'A fantasy adventure game.' }],
        } as any,
        admin,
      );

      expect(res.data.results[0]).toMatchObject({ status: 'matched', gameId: 21, enriched: true });
      expect(gameRepo.update).toHaveBeenCalledWith(
        { id: 21 },
        { descriptionEn: 'A fantasy adventure game.', updateBy: '超管' },
      );
    });
  });

  describe('PushGameInfoDto 校验约束', () => {
    it('合法请求通过校验', async () => {
      const dto = plainToInstance(PushGameInfoDto, {
        games: [
          { steamAppId: 1245620, name: '艾尔登法环', aliases: ['ELDEN RING', '黄金树幽影'], source: 'steam' },
          { name: '其它游戏' },
        ],
      });

      expect(await validate(dto)).toHaveLength(0);
    });

    it('games 必填且数量须为 1..200 条', async () => {
      const missing = plainToInstance(PushGameInfoDto, {});
      expect((await validate(missing)).map((err) => err.property)).toContain('games');

      const empty = plainToInstance(PushGameInfoDto, { games: [] });
      expect((await validate(empty)).map((err) => err.property)).toContain('games');

      const tooMany = plainToInstance(PushGameInfoDto, {
        games: Array.from({ length: 201 }, (_, i) => ({ name: `游戏${i}` })),
      });
      expect((await validate(tooMany)).map((err) => err.property)).toContain('games');
    });

    it('条目字段约束：name 1..128、steamAppId 1..2147483647、aliases 至多 20 条且每条 1..255、source 1..32', async () => {
      const bad = plainToInstance(PushGameInfoDto, {
        games: [{ name: '', steamAppId: 0, aliases: ['', '长'.repeat(256)], source: 's'.repeat(33) }],
      });
      const itemErrors = (await validate(bad))[0].children?.[0]?.children ?? [];
      const props = Array.from(new Set(itemErrors.map((err) => err.property))).sort();
      expect(props).toEqual(['aliases', 'name', 'source', 'steamAppId']);

      const tooManyAliases = plainToInstance(PushGameInfoDto, {
        games: [{ name: '游戏', aliases: Array.from({ length: 21 }, (_, i) => `别名${i}`) }],
      });
      const aliasErrors = (await validate(tooManyAliases))[0].children?.[0]?.children ?? [];
      expect(aliasErrors.map((err) => err.property)).toContain('aliases');

      const longName = plainToInstance(PushGameInfoDto, { games: [{ name: '名'.repeat(129) }] });
      const nameErrors = (await validate(longName))[0].children?.[0]?.children ?? [];
      expect(nameErrors.map((err) => err.property)).toEqual(['name']);
    });

    it('补充资料字段约束：封面链接、首发日期格式与各文本长度上限', async () => {
      const bad = plainToInstance(PushGameInfoDto, {
        games: [
          {
            name: '游戏',
            cover: 'ftp://example.com/cover.jpg',
            icon: 'game/icon/example.png',
            releaseDate: '2021/11/11',
            developer: '开'.repeat(129),
            publisher: '发'.repeat(129),
            genres: '类'.repeat(256),
            languages: '语'.repeat(129),
            description: '简'.repeat(5001),
            descriptionLang: 'fr',
          },
        ],
      });
      const itemErrors = (await validate(bad))[0].children?.[0]?.children ?? [];
      const props = Array.from(new Set(itemErrors.map((err) => err.property))).sort();
      expect(props).toEqual(['cover', 'description', 'descriptionLang', 'developer', 'genres', 'icon', 'languages', 'publisher', 'releaseDate']);

      const ok = plainToInstance(PushGameInfoDto, {
        games: [
          {
            name: '游戏',
            cover: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/570/header.jpg',
            icon: '/profile/game/icon/example_1.png',
            releaseDate: '2021-11-11',
            developer: 'Valve',
            publisher: 'Valve',
            genres: '动作',
            languages: '简体中文,英语',
            description: '简介',
            descriptionLang: 'zh-Hant',
          },
        ],
      });
      expect(await validate(ok)).toHaveLength(0);
    });
  });
});