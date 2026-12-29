import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { In } from 'typeorm';
import { PublishStatusEnum } from '@nest-article/shared';
import { PostGameService } from './game.service';
import { CreatePostGameDto } from './dto/index';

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
      gameChain.getManyAndCount.mockResolvedValue([[{ id: 1, name: '艾尔登法环', aliases: '老头环' }], 1]);
      articleChain.getRawMany.mockResolvedValue([{ gameId: '1', articleCount: '5' }]);

      const res = await service.findAll({ pageNum: 1, pageSize: 10, name: '老头环' } as any);

      expect(gameChain.andWhere).toHaveBeenCalledWith(
        '(game.name LIKE :game_name_kw OR game.aliases LIKE :game_name_kw OR game.originalName LIKE :game_name_kw OR game.englishName LIKE :game_name_kw)',
        { game_name_kw: '%老头环%' },
      );
      expect(articleChain.andWhere).not.toHaveBeenCalledWith('article.publishStatus = :publishStatus', expect.anything());
      expect(res.data.list[0].articleCount).toBe(5);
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
      const newFields = ['originalName', 'officialName', 'englishName', 'genres', 'ageRating', 'languages', 'fileSize', 'version', 'publisher'];
      expect(detailSelect).toEqual(expect.arrayContaining(['description', 'developer', ...newFields]));
      expect(detailSelect).not.toEqual(expect.arrayContaining(['delFlag', 'status', 'updateBy', 'engine', 'playMode', 'platformNote', 'releaseNote']));

      await service.findGuestAll({ pageNum: 1, pageSize: 10 } as any);

      const listSelect = gameChain.select.mock.calls[0][0];
      expect(listSelect).toEqual(expect.arrayContaining(newFields.map((f) => `game.${f}`)));
      expect(listSelect).not.toEqual(expect.arrayContaining(['game.delFlag', 'game.status', 'game.updateBy']));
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
        aliases: '老头环,Elden Ring',
        platforms: 'PC,PS5',
        releaseDate: '2022-02-25',
        storeUrl: 'https://store.steampowered.com/app/1245620',
        developer: 'FromSoftware',
        description: '类魂动作角色扮演游戏。',
        sort: 10,
        status: '0',
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);

      const empty = plainToInstance(CreatePostGameDto, { name: '未定发售', releaseDate: '', storeUrl: '' });
      expect(await validate(empty)).toHaveLength(0);
    });

    it('简介超长被拦截', async () => {
      const dto = plainToInstance(CreatePostGameDto, { name: '游戏', description: '简'.repeat(5001) });

      const errors = await validate(dto);
      expect(errors.map((err) => err.property)).toEqual(['description']);
    });

    it('字典资料字段：正常填写通过，超长按字段拦截', async () => {
      const ok = plainToInstance(CreatePostGameDto, {
        name: '古式按摩店',
        originalName: '極道無賴：横浜マッサージ店編',
        officialName: '极道无赖：横滨按摩店篇',
        englishName: 'Yakuza Rogue: Yokohama Massage Parlor Chapter',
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
  });
});