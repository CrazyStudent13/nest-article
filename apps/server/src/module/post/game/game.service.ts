import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, SelectQueryBuilder } from 'typeorm';
import { ResultData } from 'src/common/utils/result';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { paginate } from 'src/common/query';
import { detectStorePlatform, PublishStatusEnum, type GameStoreLink } from '@nest-article/shared';
import { PostGameEntity } from './entities/game.entity';
import { PostArticleEntity } from '../article/entities/article.entity';
import { CreatePostGameDto, UpdatePostGameDto, ListPostGameDto, PushGameInfoDto, GuestListPostGameDto } from './dto/index';
import { ALIAS_FIELDS, DESCRIPTION_FIELD_BY_LANG, DESCRIPTION_FIELDS, buildAliasFieldsByLang, composeAliases, detectDescriptionLang, resolveDescription, splitAliasValues } from './description-lang.util';
import { UserDto } from 'src/module/system/user/user.decorator';

export type PushGameMatchStatus = 'matched' | 'conflict' | 'unmatched' | 'created';

export interface PushGameInfoResult {
  steamAppId?: number;
  name: string;
  status: PushGameMatchStatus;
  gameId?: number;
  matchedBy?: 'steamAppId' | 'name';
  remoteName?: string;
  remoteNames?: string[];
  enriched?: boolean;
}

export interface PushGameInfoSummary {
  total: number;
  matched: number;
  conflict: number;
  unmatched: number;
  created: number;
  enriched: number;
}

interface RemoteGameIndex {
  id: number;
  name: string;
  steamAppId: number | null;
  remoteNames: string[];
  normalizedNames: Set<string>;
  game: PostGameEntity;
}

type PushedGameMetadata = Pick<
  PostGameEntity,
  | 'cover' | 'icon' | 'releaseDate' | 'developer' | 'publisher' | 'genres' | 'languages'
  | 'descriptionZhHans' | 'descriptionZhHant' | 'descriptionEn' | 'descriptionJa' | 'descriptionKo'
>;

// store_links 为主数据源，同时把首条 url 同步到旧 store_url 列，保证旧读取方拿到一致数据
const buildStoreLinkColumns = (
  storeLinks?: Array<{ platform: string; url: string }> | null,
  storeUrl?: string | null,
): { storeLinks: GameStoreLink[] | null; storeUrl: string | null } => {
  const source: Array<{ platform: string; url: string }> = Array.isArray(storeLinks)
    ? storeLinks
    : storeUrl
      ? [{ platform: '', url: storeUrl }]
      : [];
  const seen = new Set<string>();
  const links: GameStoreLink[] = [];
  for (const item of source) {
    const url = String(item?.url || '').trim();
    if (!url) continue;
    const platform = String(item?.platform || '').trim() || detectStorePlatform(url) || '商店';
    const key = `${platform}\n${url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ platform, url });
  }
  return { storeLinks: links.length ? links : null, storeUrl: links[0]?.url || null };
};

const GUEST_GAME_FIELDS: Array<keyof PostGameEntity> = [
  'id', 'name', 'cover', 'icon', 'platforms', 'releaseDate', 'storeUrl', 'storeLinks', 'steamAppId', 'developer',
  'originalName', 'aliasesZhHans', 'aliasesZhHant', 'aliasesEn', 'aliasesJa', 'aliasesKo',
  'genres', 'ageRating', 'languages', 'fileSize', 'version', 'publisher',
  'descriptionZhHans', 'descriptionZhHant', 'descriptionEn', 'descriptionJa', 'descriptionKo', 'sort', 'createTime', 'updateTime',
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
      ...buildStoreLinkColumns(createDto.storeLinks, createDto.storeUrl),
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
    this.applySort(entity, query);

    if (query.status) {
      entity.andWhere('game.status = :status', { status: query.status });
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
      game.description = resolveDescription(game);
      game.aliases = composeAliases(game);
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
    game.description = resolveDescription(game);
    game.aliases = composeAliases(game);

    return ResultData.ok(game);
  }

  async update(updateDto: UpdatePostGameDto, user: UserDto) {
    const { id, ...updateData } = updateDto;
    const game = await this.postGameRepository.findOne({ where: { id, delFlag: '0' } });

    if (!game) {
      throw new BusinessException(500, '游戏不存在');
    }

    const linkColumns =
      updateData.storeLinks !== undefined || updateData.storeUrl !== undefined
        ? buildStoreLinkColumns(updateData.storeLinks, updateData.storeUrl)
        : {};
    await this.postGameRepository.update(
      { id },
      {
        ...updateData,
        ...linkColumns,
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
   * 列表只带按 lang 解析后的 description（不回传 5 个语言原列，控制分页体积）；
   * articleCount 为已发布文章的实时统计值
   */
  async findGuestAll(query: GuestListPostGameDto) {
    const entity = this.postGameRepository.createQueryBuilder('game');
    entity
      .select(GUEST_GAME_FIELDS.map((field) => `game.${String(field)}`))
      .where('game.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('game.status = :status', { status: '0' });

    this.applyNameFilter(entity, query.name);
    this.applySort(entity, query);

    paginate(entity, query);

    const [list, total] = await entity.getManyAndCount();

    const countMap = await this.countArticlesByGameMap(
      list.map((game) => game.id),
      true,
    );
    const processedList = list.map((game) => {
      const description = resolveDescription(game, query.lang);
      for (const field of DESCRIPTION_FIELDS) {
        delete game[field];
      }
      return {
        ...game,
        aliases: composeAliases(game),
        description,
        articleCount: countMap.get(game.id) ?? 0,
      };
    });

    return ResultData.ok({ list: processedList, total });
  }

  /**
   * 查询游戏详情（游客，仅返回正常状态的游戏）
   * 详情回传 5 个语言简介原列与 5 个语言别名/译名列，并附按 lang 解析的 description 及聚合 aliases 供当前展示直接使用
   */
  async findGuestOne(id: number, lang?: string) {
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
    return ResultData.ok({
      ...game,
      aliases: composeAliases(game),
      description: resolveDescription(game, lang),
      articleCount: countMap.get(gameId) ?? 0,
    });
  }

  /**
   * 游戏资料推送与远端比对：已收录的正常游戏只读比对（一致/冲突）并用推送资料补齐空字段，
   * 未收录且带 Steam AppID 的游戏按推送资料收录进游戏库并标记 created；
   * 结果顺序与请求 games 一致
   */
  async pushInfo(dto: PushGameInfoDto, user?: UserDto) {
    const games = await this.postGameRepository.find({
      where: { delFlag: '0', status: '0' },
      select: [
        'id', 'name', 'originalName', 'steamAppId',
        'aliasesZhHans', 'aliasesZhHant', 'aliasesEn', 'aliasesJa', 'aliasesKo',
        'cover', 'icon', 'releaseDate', 'developer', 'publisher', 'genres', 'languages',
        'descriptionZhHans', 'descriptionZhHant', 'descriptionEn', 'descriptionJa', 'descriptionKo',
      ],
      order: { id: 'ASC' },
    });

    const remoteGames: RemoteGameIndex[] = games.map((game) => {
      const remoteNames = this.collectGameKnownNames(game);
      return {
        id: game.id,
        name: game.name,
        steamAppId: game.steamAppId ?? null,
        remoteNames,
        normalizedNames: new Set(remoteNames.map((name) => name.toLowerCase())),
        game,
      };
    });

    const bySteamAppId = new Map<number, RemoteGameIndex>();
    const byName = new Map<string, RemoteGameIndex>();
    const indexRemote = (game: RemoteGameIndex) => {
      if (game.steamAppId != null) {
        const prev = bySteamAppId.get(game.steamAppId);
        if (!prev || game.id < prev.id) {
          bySteamAppId.set(game.steamAppId, game);
        }
      }
      for (const name of game.normalizedNames) {
        const prev = byName.get(name);
        if (!prev || game.id < prev.id) {
          byName.set(name, game);
        }
      }
    };
    remoteGames.forEach(indexRemote);

    const summary: PushGameInfoSummary = { total: 0, matched: 0, conflict: 0, unmatched: 0, created: 0, enriched: 0 };
    const results: PushGameInfoResult[] = [];
    const operator = user?.user?.nickName || user?.user?.userName || user?.username || '';

    for (const item of dto.games) {
      let remote: RemoteGameIndex | undefined;
      let matchedBy: 'steamAppId' | 'name' | undefined;

      if (item.steamAppId != null) {
        remote = bySteamAppId.get(item.steamAppId);
        if (remote) {
          matchedBy = 'steamAppId';
        }
      }

      if (!remote) {
        const pushedNames = [item.name, ...(item.aliases ?? [])]
          .map((name) => this.normalizeGameName(name))
          .filter((name) => !!name);
        let candidate: RemoteGameIndex | undefined;
        for (const name of pushedNames) {
          const found = byName.get(name);
          if (found && (!candidate || found.id < candidate.id)) {
            candidate = found;
          }
        }
        if (candidate) {
          remote = candidate;
          matchedBy = 'name';
        }
      }

      if (!remote) {
        const created = await this.createPushedGame(item, operator);
        if (created) {
          const remoteNames = this.collectGameKnownNames(created);
          indexRemote({
            id: created.id,
            name: created.name,
            steamAppId: created.steamAppId ?? null,
            remoteNames,
            normalizedNames: new Set(remoteNames.map((name) => name.toLowerCase())),
            game: created,
          });
          results.push({
            steamAppId: item.steamAppId,
            name: item.name,
            status: 'created',
            gameId: created.id,
            remoteName: created.name,
            remoteNames,
          });
          summary.created += 1;
          continue;
        }
        results.push({
          steamAppId: item.steamAppId,
          name: item.name,
          status: 'unmatched',
        });
        summary.unmatched += 1;
        continue;
      }

      const status = remote.normalizedNames.has(this.normalizeGameName(item.name)) ? 'matched' : 'conflict';
      const enriched = await this.fillRemoteGame(remote.game, item, operator);
      if (enriched) {
        summary.enriched += 1;
      }
      results.push({
        steamAppId: item.steamAppId,
        name: item.name,
        status,
        gameId: remote.id,
        matchedBy,
        remoteName: remote.name,
        remoteNames: remote.remoteNames,
        ...(enriched ? { enriched: true } : {}),
      });
      summary[status] += 1;
    }

    summary.total = results.length;
    return ResultData.ok({ summary, results });
  }

  /**
   * 未收录的 Steam 游戏按推送资料入库：只收带 Steam AppID 且名称非空的条目，
   * 别名按文本语言自动归入 5 个语言列，每列限制在 varchar(255) 内
   */
  private async createPushedGame(item: PushGameInfoDto['games'][number], operator: string): Promise<PostGameEntity | null> {
    const name = item.name.trim();
    if (!name || item.steamAppId == null) {
      return null;
    }
    const storeUrl = `https://store.steampowered.com/app/${item.steamAppId}/`;
    const entity = this.postGameRepository.create({
      name,
      ...buildAliasFieldsByLang(item.aliases ?? [], name),
      platforms: 'Steam',
      steamAppId: item.steamAppId,
      storeUrl,
      storeLinks: [{ platform: 'Steam', url: storeUrl }],
      ...this.pushedMetadata(item),
      createBy: operator,
    });
    return this.postGameRepository.save(entity);
  }

  /**
   * 已收录的游戏只补空字段（封面、图标、首发日期、开发商、发行商、类型、支持语言、各语言简介、各语言别名/译名、Steam AppID），
   * 不覆盖远端已有资料；简介与别名均按语言列独立判空，不同语言可分别补齐
   */
  private async fillRemoteGame(
    game: PostGameEntity,
    item: PushGameInfoDto['games'][number],
    operator: string,
  ): Promise<boolean> {
    const updates: Partial<PostGameEntity> = {};
    if (item.steamAppId != null && this.isBlankField(game.steamAppId)) {
      updates.steamAppId = item.steamAppId;
    }
    const aliasFields = buildAliasFieldsByLang(item.aliases ?? [], game.name);
    for (const field of ALIAS_FIELDS) {
      const value = aliasFields[field];
      if (value && this.isBlankField(game[field])) {
        updates[field] = value;
      }
    }
    const metadata = this.pushedMetadata(item);
    if (metadata.cover && this.isBlankField(game.cover)) updates.cover = metadata.cover;
    if (metadata.icon && this.isBlankField(game.icon)) updates.icon = metadata.icon;
    if (metadata.releaseDate && this.isBlankField(game.releaseDate)) updates.releaseDate = metadata.releaseDate;
    if (metadata.developer && this.isBlankField(game.developer)) updates.developer = metadata.developer;
    if (metadata.publisher && this.isBlankField(game.publisher)) updates.publisher = metadata.publisher;
    if (metadata.genres && this.isBlankField(game.genres)) updates.genres = metadata.genres;
    if (metadata.languages && this.isBlankField(game.languages)) updates.languages = metadata.languages;
    for (const field of DESCRIPTION_FIELDS) {
      const value = metadata[field];
      if (value && this.isBlankField(game[field])) {
        updates[field] = value;
      }
    }
    if (Object.keys(updates).length === 0) {
      return false;
    }
    updates.updateBy = operator;
    await this.postGameRepository.update({ id: game.id }, updates);
    Object.assign(game, updates);
    return true;
  }

  /** 从推送条目里挑出合法且有值的补充资料字段，空值不返回 */
  private pushedMetadata(item: PushGameInfoDto['games'][number]): Partial<PushedGameMetadata> {
    const out: Partial<PushedGameMetadata> = {};
    const cover = this.cleanPushedText(item.cover, 255);
    if (cover && /^https?:\/\/\S+$/.test(cover)) {
      out.cover = cover;
    }
    const icon = this.cleanPushedText(item.icon, 255);
    if (icon && /^(https?:\/\/\S+|\/profile\/[^\s"'<>]+)$/.test(icon)) {
      out.icon = icon;
    }
    const releaseDate = this.cleanPushedText(item.releaseDate, 10);
    if (releaseDate && /^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) {
      out.releaseDate = releaseDate;
    }
    const developer = this.cleanPushedText(item.developer, 128);
    if (developer) out.developer = developer;
    const publisher = this.cleanPushedText(item.publisher, 128);
    if (publisher) out.publisher = publisher;
    const genres = this.cleanPushedText(item.genres, 255);
    if (genres) out.genres = genres;
    const languages = this.cleanPushedText(item.languages, 128);
    if (languages) out.languages = languages;
    const description = this.cleanPushedText(item.description, 5000);
    if (description) {
      const lang = item.descriptionLang ?? detectDescriptionLang(description);
      if (lang) {
        out[DESCRIPTION_FIELD_BY_LANG[lang]] = description;
      }
    }
    return out;
  }

  private cleanPushedText(value: string | undefined | null, max: number): string {
    const trimmed = (value ?? '').trim();
    if (!trimmed) return '';
    return Array.from(trimmed).slice(0, max).join('');
  }

  private isBlankField(value: unknown): boolean {
    return value == null || String(value).trim() === '';
  }

  /**
   * 远端游戏已知名称：主名称、首发名及按逗号/分号拆分的 5 个语言别名/译名列
   * 按归一化后的名称去重，保留首次出现的原始写法与顺序
   */
  private collectGameKnownNames(game: PostGameEntity): string[] {
    const aliasParts = ALIAS_FIELDS.flatMap((field) => splitAliasValues(game[field]));
    const rawNames = [game.name, game.originalName, ...aliasParts];
    const seen = new Set<string>();
    const names: string[] = [];
    for (const raw of rawNames) {
      const trimmed = (raw ?? '').trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      names.push(trimmed);
    }
    return names;
  }

  private normalizeGameName(name?: string | null): string {
    return (name ?? '').trim().toLowerCase();
  }

  /**
   * 名称模糊搜索：同时匹配主名称、首发名与 5 个语言别名/译名列（如搜「老头环」命中「艾尔登法环」）
   */
  private applyNameFilter(qb: SelectQueryBuilder<PostGameEntity>, name?: string) {
    if (name) {
      qb.andWhere(
        '(game.name LIKE :game_name_kw OR game.originalName LIKE :game_name_kw OR game.aliasesZhHans LIKE :game_name_kw OR game.aliasesZhHant LIKE :game_name_kw OR game.aliasesEn LIKE :game_name_kw OR game.aliasesJa LIKE :game_name_kw OR game.aliasesKo LIKE :game_name_kw)',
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
   * 列表排序：字段走实体属性白名单校验（防止 ORDER BY 注入），默认按创建时间倒序
   */
  private applySort(qb: SelectQueryBuilder<PostGameEntity>, query: ListPostGameDto) {
    if (query.orderByColumn && query.isAsc && this.isGameField(query.orderByColumn)) {
      const key = query.isAsc === 'ascending' ? 'ASC' : 'DESC';
      qb.orderBy(`game.${query.orderByColumn}`, key).addOrderBy('game.id', key);
    } else {
      qb.orderBy('game.createTime', 'DESC').addOrderBy('game.id', 'DESC');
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