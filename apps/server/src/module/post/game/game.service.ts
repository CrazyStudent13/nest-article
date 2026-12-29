import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, SelectQueryBuilder } from 'typeorm';
import { ResultData } from 'src/common/utils/result';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { paginate } from 'src/common/query';
import { PublishStatusEnum } from '@nest-article/shared';
import { PostGameEntity } from './entities/game.entity';
import { PostArticleEntity } from '../article/entities/article.entity';
import { CreatePostGameDto, UpdatePostGameDto, ListPostGameDto } from './dto/index';
import { UserDto } from 'src/module/system/user/user.decorator';

const GUEST_GAME_FIELDS: Array<keyof PostGameEntity> = [
  'id', 'name', 'cover', 'icon', 'aliases', 'platforms', 'releaseDate', 'storeUrl', 'developer',
  'originalName', 'officialName', 'englishName', 'genres', 'ageRating', 'languages', 'fileSize', 'version', 'publisher',
  'description', 'sort', 'createTime',
];

@Injectable()
export class PostGameService {
  constructor(
    @InjectRepository(PostGameEntity)
    private readonly postGameRepository: Repository<PostGameEntity>,
    @InjectRepository(PostArticleEntity)
    private readonly postArticleRepository: Repository<PostArticleEntity>,
  ) {}

  async create(createDto: CreatePostGameDto, user: UserDto) {
    const operator = user.user?.nickName || user.user?.userName || user.username || '';
    const game = this.postGameRepository.create({
      ...createDto,
      releaseDate: createDto.releaseDate || null,
      createBy: operator,
    });
    await this.postGameRepository.save(game);
    return ResultData.ok();
  }

  async findAll(query: ListPostGameDto) {
    const entity = this.postGameRepository.createQueryBuilder('game');
    entity.where('game.delFlag = :delFlag', { delFlag: '0' });

    this.applyNameFilter(entity, query.name);
    this.applyListFilters(entity, query);

    if (query.status) {
      entity.andWhere('game.status = :status', { status: query.status });
    }

    // 排序（字段走实体属性校验，防止 ORDER BY 注入），默认按创建时间倒序
    if (query.orderByColumn && query.isAsc && this.isGameField(query.orderByColumn)) {
      const key = query.isAsc === 'ascending' ? 'ASC' : 'DESC';
      entity.orderBy(`game.${query.orderByColumn}`, key).addOrderBy('game.id', key);
    } else {
      entity.orderBy('game.createTime', 'DESC').addOrderBy('game.id', 'DESC');
    }

    paginate(entity, query);

    const [list, total] = await entity.getManyAndCount();

    // 批量统计各游戏关联文章数量（管理端口径：全部未删除文章，含草稿/待发布/已下架）
    const countMap = await this.countArticlesByGameMap(
      list.map((game) => game.id),
      false,
    );
    for (const game of list) {
      game.articleCount = countMap.get(game.id) ?? 0;
    }

    return ResultData.ok({ list, total });
  }

  async findOne(id: number) {
    const game = await this.postGameRepository.findOne({
      where: { id, delFlag: '0' },
    });

    if (!game) {
      throw new BusinessException(500, '游戏不存在');
    }

    const countMap = await this.countArticlesByGameMap([game.id], false);
    game.articleCount = countMap.get(game.id) ?? 0;

    return ResultData.ok(game);
  }

  async update(updateDto: UpdatePostGameDto, user: UserDto) {
    const { id, ...updateData } = updateDto;
    const game = await this.postGameRepository.findOne({ where: { id, delFlag: '0' } });

    if (!game) {
      throw new BusinessException(500, '游戏不存在');
    }

    await this.postGameRepository.update(
      { id },
      {
        ...updateData,
        releaseDate: updateData.releaseDate || null,
        updateBy: user.user?.nickName || user.user?.userName || user.username || '',
      },
    );
    return ResultData.ok();
  }

  async remove(ids: number | number[]) {
    const idList = Array.isArray(ids) ? ids : [ids];

    if (!idList || idList.length === 0) {
      throw new BusinessException(400, '请选择要删除的游戏');
    }

    const games = await this.postGameRepository.find({
      where: { id: In(idList), delFlag: '0' },
      select: ['id'],
    });

    if (games.length === 0) {
      throw new BusinessException(500, '未找到可删除的游戏');
    }

    // 批量软删除：已关联文章的 gameId 保留原值（与专栏删除同口径），游客端游戏详情查不到即不再展示关联标
    await this.postGameRepository.update({ id: In(idList) }, { delFlag: '1' });

    return ResultData.ok();
  }

  /**
   * 查询游戏列表（游客，仅返回正常状态的游戏，不含内部管理字段）
   * articleCount 为已发布文章的实时统计值
   */
  async findGuestAll(query: ListPostGameDto) {
    const entity = this.postGameRepository.createQueryBuilder('game');
    entity
      .select(GUEST_GAME_FIELDS.map((field) => `game.${String(field)}`))
      .where('game.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('game.status = :status', { status: '0' });

    this.applyNameFilter(entity, query.name);

    // 排序（字段走实体属性校验，防止 ORDER BY 注入），默认按创建时间倒序
    if (query.orderByColumn && query.isAsc && this.isGameField(query.orderByColumn)) {
      const key = query.isAsc === 'ascending' ? 'ASC' : 'DESC';
      entity.orderBy(`game.${query.orderByColumn}`, key).addOrderBy('game.id', key);
    } else {
      entity.orderBy('game.createTime', 'DESC').addOrderBy('game.id', 'DESC');
    }

    paginate(entity, query);

    const [list, total] = await entity.getManyAndCount();

    const countMap = await this.countArticlesByGameMap(
      list.map((game) => game.id),
      true,
    );
    const processedList = list.map((game) => ({
      ...game,
      articleCount: countMap.get(game.id) ?? 0,
    }));

    return ResultData.ok({ list: processedList, total });
  }

  /**
   * 查询游戏详情（游客，仅返回正常状态的游戏）
   */
  async findGuestOne(id: number) {
    const gameId = Number(id);
    if (!gameId) {
      throw new BusinessException(500, '游戏不存在');
    }

    const game = await this.postGameRepository.findOne({
      where: { id: gameId, delFlag: '0', status: '0' },
      select: GUEST_GAME_FIELDS,
    });

    if (!game) {
      throw new BusinessException(500, '游戏不存在');
    }

    const countMap = await this.countArticlesByGameMap([gameId], true);
    return ResultData.ok({ ...game, articleCount: countMap.get(gameId) ?? 0 });
  }

  /**
   * 名称模糊搜索：同时匹配名称、别名、原名与英文名（如搜「老头环」命中「艾尔登法环」）
   */
  private applyNameFilter(qb: SelectQueryBuilder<PostGameEntity>, name?: string) {
    if (name) {
      qb.andWhere(
        '(game.name LIKE :game_name_kw OR game.aliases LIKE :game_name_kw OR game.originalName LIKE :game_name_kw OR game.englishName LIKE :game_name_kw)',
        { game_name_kw: `%${name}%` },
      );
    }
  }

  /**
   * 管理端列表字段筛选：类型/平台/语言为 CSV 存储，按「包含所选值」模糊匹配；
   * 年龄判定为单值精确匹配；日期范围端点为纯日期时自动补当天收尾时间
   */
  private applyListFilters(qb: SelectQueryBuilder<PostGameEntity>, query: ListPostGameDto) {
    if (query.genres) {
      qb.andWhere('game.genres LIKE :list_genres', { list_genres: `%${query.genres}%` });
    }
    if (query.platforms) {
      qb.andWhere('game.platforms LIKE :list_platforms', { list_platforms: `%${query.platforms}%` });
    }
    if (query.languages) {
      qb.andWhere('game.languages LIKE :list_languages', { list_languages: `%${query.languages}%` });
    }
    if (query.ageRating) {
      qb.andWhere('game.ageRating = :list_age_rating', { list_age_rating: query.ageRating });
    }
    if (query.releaseDateBegin) {
      qb.andWhere('game.releaseDate >= :list_release_begin', { list_release_begin: query.releaseDateBegin });
    }
    if (query.releaseDateEnd) {
      qb.andWhere('game.releaseDate <= :list_release_end', { list_release_end: query.releaseDateEnd });
    }
    if (query.createTimeBegin) {
      qb.andWhere('game.createTime >= :list_create_begin', { list_create_begin: query.createTimeBegin });
    }
    if (query.createTimeEnd) {
      const end = query.createTimeEnd.length === 10 ? `${query.createTimeEnd} 23:59:59` : query.createTimeEnd;
      qb.andWhere('game.createTime <= :list_create_end', { list_create_end: end });
    }
  }

  /**
   * 校验字段是否为游戏实体的合法属性（防止 ORDER BY 注入）
   */
  private isGameField(field: string): boolean {
    return this.postGameRepository.metadata.columns.some((column) => column.propertyName === field);
  }

  /**
   * 批量统计多个游戏关联的文章数量：一次 GROUP BY gameId 聚合查询替代逐游戏 count（消 N+1）
   * 计数口径与专栏一致（delFlag='0'；publishedOnly 时再限定已发布），
   * 未关联文章的游戏不在聚合结果中，由调用方按 Map 缺键回填默认 0
   * @param gameIds 游戏 ID 列表
   * @param publishedOnly true 仅统计游客可见（已发布）文章 / false 统计全部未删除文章
   * @returns gameId → 文章数量映射
   */
  private async countArticlesByGameMap(gameIds: number[], publishedOnly: boolean): Promise<Map<number, number>> {
    const countMap = new Map<number, number>();
    if (gameIds.length === 0) {
      return countMap;
    }

    const qb = this.postArticleRepository
      .createQueryBuilder('article')
      .select('article.gameId', 'gameId')
      .addSelect('COUNT(article.id)', 'articleCount')
      .where('article.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('article.gameId IN (:...gameIds)', { gameIds });

    if (publishedOnly) {
      qb.andWhere('article.publishStatus = :publishStatus', { publishStatus: PublishStatusEnum.PUBLISHED });
    }

    const rows = await qb.groupBy('article.gameId').getRawMany();
    for (const row of rows) {
      countMap.set(Number(row.gameId), Number(row.articleCount));
    }
    return countMap;
  }
}