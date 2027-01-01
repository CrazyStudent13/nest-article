import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { ResultData } from 'src/common/utils/result';
import { BusinessException } from 'src/common/exceptions/business.exception';
import {
  applyLike,
  assertContentOwnership,
  assertOwnership,
  assertValidGame,
  assertValidSubject,
  attachUserInfo,
  hasPermission,
  paginate,
} from 'src/common/query';
import { AuditRecordKindEnum, AuditStatusEnum, PublishStatusEnum } from '@nest-article/shared';
import { StatusEnum } from 'src/common/enum/index';
import { PostArticleEntity } from './entities/article.entity';
import { CreatePostArticleDto, UpdatePostArticleDto, UpdateArticleSubjectDto, ListPostArticleDto } from './dto/index';
import { UserDto } from 'src/module/system/user/user.decorator';
import { UserEntity } from 'src/module/system/user/entities/sys-user.entity';
import { PostReportEntity } from '../report/entities/report.entity';
import { PostFollowEntity } from '../follow/entities/follow.entity';
import { PostSubjectEntity } from '../subject/entities/subject.entity';
import { PostGameEntity } from '../game/entities/game.entity';
import { REPORT_TAKEDOWN_MESSAGES, findArticleReportTakedowns } from '../report/report.service';
import { SysNoticeEntity } from 'src/module/system/notice/entities/notice.entity';
import { RedisService } from 'src/module/common/redis/redis.service';
import { PostAuditService } from '../audit/audit.service';
import { AUDITABLE_KEYS, isContentChanged, isSchedulePending } from '../audit/audit.util';
import { UserRestrictionService } from 'src/module/system/restriction/user-restriction.service';

/**
 * 阅读上报防刷：登录用户按 uid、游客按 IP，对同一文章在窗口内只计一次
 * key 形如 read:dedup:{articleId}:uid:{userId} 或 read:dedup:{articleId}:ip:{ip}；TTL 单位秒（SET EX），窗口 24 小时
 */
const READ_DEDUP_KEY_PREFIX = 'read:dedup:';
const READ_DEDUP_EXPIRES_SECONDS = 24 * 60 * 60;

/**
 * 更新请求里的「无损键」：内容四字段（值未变时等于无操作）、专栏归属与游戏关联
 * （后两者不随审核快照冻结，文档允许作者不经审核直接调整）。
 * 禁言放行只认这些键——author / source / sort / scheduledPublishTime 等元数据确有变化时要过禁言校验，
 * 原样回传与现值一致的值等于无操作，不算
 */
const MUTE_PASSTHROUGH_KEYS: readonly string[] = [...AUDITABLE_KEYS, 'subjectId', 'gameId'];
/** 请求值与文章行现值是否相同：null / undefined / 空串视为同一个「空」 */
const isSameValue = (incoming: unknown, current: unknown): boolean => {
  const normalize = (value: unknown) => (value === undefined || value === null || value === '' ? null : value);
  return normalize(incoming) === normalize(current);
};

/**
 * 文章服务类
 * 提供文章的增删改查；发布与审核状态由审核记录驱动（见 PostAuditService）：
 * - 进入「已发布」只有两个入口：作者的审核记录被人工通过、管理角色直接发布（自动通过）
 * - 文章表上的审核四列是审核结论的缓存，这里不再单独写它们
 * - 定时发布：审核通过时尚未到点的文章停在「待发布（定时）」，到点由审核模块的后台任务发布；
 *   该状态下 scheduled_publish_time 非空，本服务只在离开该状态时清空它
 */
@Injectable()
export class PostArticleService {
  constructor(
    @InjectRepository(PostArticleEntity)
    private readonly postArticleRepository: Repository<PostArticleEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(PostReportEntity)
    private readonly reportRepo: Repository<PostReportEntity>,
    private readonly redisService: RedisService,
    @InjectRepository(PostSubjectEntity)
    private readonly postSubjectRepository: Repository<PostSubjectEntity>,
    @InjectRepository(PostGameEntity)
    private readonly postGameRepository: Repository<PostGameEntity>,
    private readonly auditService: PostAuditService,
    private readonly restrictionService: UserRestrictionService,
  ) {}

  /**
   * 创建文章
   * 状态/计数一律服务端写死，不信任请求体（publishStatus/auditStatus/计数列不在 Create DTO 内，
   * isDraft 为唯一受控例外——布尔标记携带不了伪造的状态值）：
   * - 管理角色（持 post:article:publish）缺省免审直发：直接已发布，并同事务写一条「管理直发、自动通过」的审核记录
   * - 其余情况（注册用户，或管理角色存草稿）一律落草稿：内容须经提交审核后才公开
   *   （文章审核上线前注册用户发文是免审直发；草稿在创作者中心可见，可继续编辑并提交审核）
   * @param createDto 创建文章的数据
   * @param user 当前登录用户信息
   * @returns 操作结果
   */
  async create(createDto: CreatePostArticleDto, user: UserDto) {
    // 从当前登录用户信息中获取 userId
    const userId = user.userId ?? user.user?.userId;
    // 禁言用户不得新建文章（草稿 / 直发都拦）；禁评不影响发文
    await this.restrictionService.assertAllowed(userId, 'publish');
    // scheduledPublishTime 第一期不消费（定时发布走提交审核，定时时间随审核记录冻结；管理端直发定时的打通见第二期）：
    // 剥离后不落文章行，避免把死值写进 scheduled_publish_time——该列非空即表示「待发布（定时）」
    const { isDraft, scheduledPublishTime, ...articleFields } = createDto;
    const hasPublishPerm = hasPermission(user, 'post:article:publish');

    await assertValidSubject(this.postSubjectRepository, createDto.subjectId, userId, user);
    await assertValidGame(this.postGameRepository, createDto.gameId);

    // 数据验证：检查描述字段是否过长（截断作用在剥离 isDraft 后的字段对象上）
    if (articleFields.desc && articleFields.desc.length > 255) {
      console.warn('⚠️ [创建文章] 描述字段过长，已截断');
      articleFields.desc = articleFields.desc.substring(0, 255);
    }

    // 未选专栏存 0 表示未归类、未选游戏存 0 表示未关联；userId 强制覆盖前端传来的任何值；isDraft 已解构剥离，不进入实体
    const articleData = {
      ...articleFields,
      subjectId: createDto.subjectId ?? 0,
      gameId: createDto.gameId ?? 0,
      userId,
      likeNum: 0,
      readNum: 0,
      commentNum: 0,
    };

    if (hasPublishPerm && !isDraft) {
      const now = new Date();
      const saved = await this.postArticleRepository.manager.transaction(async (manager) => {
        const article = await manager.save(
          PostArticleEntity,
          manager.create(PostArticleEntity, {
            ...articleData,
            publishStatus: PublishStatusEnum.PUBLISHED,
            auditStatus: AuditStatusEnum.APPROVED,
            publishTime: now,
          }),
        );
        await this.auditService.recordManagerApproval(manager, article, AuditRecordKindEnum.FIRST, userId);
        return article;
      });
      return ResultData.ok({ id: saved.id });
    }

    const article = this.postArticleRepository.create({
      ...articleData,
      publishStatus: PublishStatusEnum.DRAFT,
      auditStatus: AuditStatusEnum.NOT_SUBMITTED,
      publishTime: null,
    });

    await this.postArticleRepository.save(article);
    return ResultData.ok({ id: article.id });
  }

  /**
   * 查询文章列表（支持分页和条件筛选）
   * @param query 查询参数
   * @returns 文章列表和总数
   */
  async findAll(query: ListPostArticleDto) {
    const entity = this.buildListQuery(query, false);
    const [list, total] = await entity.getManyAndCount();

    // 批量为文章关联查询用户信息（一次 IN 查询替代逐行 findOne）
    const processedList = await attachUserInfo(list, this.userRepository);

    return ResultData.ok({
      list: processedList,
      total,
    });
  }

  /**
   * 查询文章详情
   * @param id 文章ID
   * @returns 文章详情
   */
  async findOne(id: number) {
    // 先查询文章基本信息
    const article = await this.postArticleRepository.findOne({
      where: { id, delFlag: '0' },
    });

    if (!article) {
      throw new BusinessException(500, '文章不存在');
    }

    // 根据文章中的 userId 查询用户详细信息
    const user = await this.userRepository.findOne({
      where: { userId: article.userId },
      select: ['userId', 'userName', 'nickName', 'avatar'],
    });

    // 处理可能的空值并提供默认值
    const processedArticle = {
      ...article,
      content: article.content || '',
      author: article.author || (user ? user.nickName : ''),
      publishTime: article.publishTime || null,
      userInfo: user
        ? {
            userId: user.userId,
            userName: user.userName,
            nickName: user.nickName,
            avatar: user.avatar || '',
          }
        : null,
    };

    // 将用户信息附加到文章数据中返回
    return ResultData.ok(processedArticle);
  }

  /**
   * 校验字段是否为文章实体的合法属性（防止 ORDER BY 注入）
   */
  private isArticleField(field: string): boolean {
    return this.postArticleRepository.metadata.columns.some((column) => column.propertyName === field);
  }

  /**
   * 构建文章列表查询（findAll/findGuestAll 公共部分，合并原先两套复制的 where 构造）：
   * where 条件、排序、分页收口为一处。
   * guest 版差异：仅 select 公开列（不含审核信息等内部数据）、默认仅返回已发布、
   * 不接收 publishStatus/auditStatus 查询参数、默认按发布时间倒序
   * @param guest true 游客版 / false 管理端版
   * @param selfView 游客版的本人视角：空间主人看自己的空间时，已发布 + 已下架都可见
   *                 （草稿仍只在创作者中心；访客维持仅已发布，不泄露下架文章存在性）
   * @param followedBy 关注 feed 视角的当前用户：传入时 inner join post_follow，只取我关注的作者，
   *                   且排序固定为发布时间倒序（不接受客户端指定排序字段）
   */
  private buildListQuery(query: ListPostArticleDto, guest: boolean, selfView = false, followedBy?: number) {
    const entity = this.postArticleRepository.createQueryBuilder('article');

    // 游客版仅返回公开列，不包含审核信息等内部数据（publishStatus 供本人视角渲染「已下架」标）
    if (guest) {
      entity.select([
        'article.id',
        'article.title',
        'article.desc',
        'article.subjectId',
        'article.gameId',
        'article.userId',
        'article.cover',
        'article.author',
        'article.source',
        'article.publishStatus',
        'article.publishTime',
        'article.likeNum',
        'article.readNum',
        'article.commentNum',
        'article.createTime',
      ]);
    }

    entity.where('article.delFlag = :delFlag', { delFlag: '0' });

    // 关注 feed：只取我关注的作者发布的文章。post_follow 对 (follower_id, following_id) 唯一，
    // inner join 不会产生重复行；未关注任何人时 join 结果为空，由前端引导去关注
    if (followedBy) {
      entity.innerJoin(
        PostFollowEntity,
        'follow',
        'follow.followingId = article.userId AND follow.followerId = :feedFollowerId',
        { feedFollowerId: followedBy },
      );
    }

    // 游客版默认仅返回已发布文章；本人视角放宽到已发布 + 已下架
    if (guest) {
      if (selfView) {
        entity.andWhere('article.publishStatus IN (:...statuses)', {
          statuses: [PublishStatusEnum.PUBLISHED, PublishStatusEnum.OFFLINE],
        });
      } else {
        entity.andWhere('article.publishStatus = :publishStatus', { publishStatus: PublishStatusEnum.PUBLISHED });
      }
    }

    // 按标题模糊搜索
    applyLike(entity, 'article.title', query.title);

    // 按专栏ID筛选
    if (query.subjectId) {
      entity.andWhere('article.subjectId = :subjectId', { subjectId: query.subjectId });
    }

    // 按游戏ID筛选
    if (query.gameId) {
      entity.andWhere('article.gameId = :gameId', { gameId: query.gameId });
    }

    // 按作者ID筛选
    if (query.userId) {
      entity.andWhere('article.userId = :userId', { userId: query.userId });
    }

    // 按发布/审核状态筛选（仅管理端查询参数，游客版不接收这两个过滤条件）
    if (!guest) {
      if (query.publishStatus) {
        entity.andWhere('article.publishStatus = :publishStatus', { publishStatus: query.publishStatus });
      }

      if (query.auditStatus) {
        entity.andWhere('article.auditStatus = :auditStatus', { auditStatus: query.auditStatus });
      }

      // 发布时间范围：统一按「发布时间列展示的那个时间」筛选——已发布文章命中实际 publishTime，
      // 待发布（定时）文章命中 scheduledPublishTime；两列互斥，OR 两端任一落入闭区间即命中
      if (query.params?.beginTime && query.params?.endTime) {
        entity.andWhere('(article.publishTime BETWEEN :beginTime AND :endTime OR article.scheduledPublishTime BETWEEN :beginTime AND :endTime)', {
          beginTime: query.params.beginTime,
          endTime: query.params.endTime,
        });
      }
    }

    // 按文章来源筛选
    if (query.source) {
      entity.andWhere('article.source = :source', { source: query.source });
    }

    // 排序（校验排序字段是否为文章实体的合法属性，防止 ORDER BY 注入）；游客版默认按发布时间倒序
    // 各分支都以 id 作次级排序兜底：主排序键同值的行（发布时间精确到秒、阅读数并列）在 skip/take 下
    // 没有确定先后，翻页会漏行或重行。此前只有关注 feed 加了兜底，首页、个人空间等列表仍是单键排序
    if (followedBy) {
      entity.orderBy('article.publishTime', 'DESC').addOrderBy('article.id', 'DESC');
    } else if (query.orderByColumn && query.isAsc && this.isArticleField(query.orderByColumn)) {
      const key = query.isAsc === 'ascending' ? 'ASC' : 'DESC';
      entity.orderBy(`article.${query.orderByColumn}`, key).addOrderBy('article.id', key);
    } else if (guest) {
      entity.orderBy('article.publishTime', 'DESC').addOrderBy('article.id', 'DESC');
    }

    // 分页
    return paginate(entity, query);
  }

  /**
   * 查询文章列表（游客，默认仅返回已发布文章，不包含审核信息等内部数据）
   * 带登录态且访问的是自己的空间（userId = 本人）时，已下架文章一并返回（本人可见性口径，
   * 与 guest/detail 的作者可见一致）；其他访问者维持仅已发布
   * @param query 查询参数
   * @param viewer 访问者登录态（可空）
   * @returns 文章列表和总数
   */
  async findGuestAll(query: ListPostArticleDto, viewer?: UserDto) {
    const selfView = !!viewer?.userId && query.userId === viewer.userId;
    const entity = this.buildListQuery(query, true, selfView);
    const [list, total] = await entity.getManyAndCount();

    // 批量为文章关联查询作者公开信息（仅昵称与头像，一次 IN 查询替代逐行 findOne）
    const processedList = await attachUserInfo(list, this.userRepository);

    return ResultData.ok({
      list: processedList,
      total,
    });
  }

  /**
   * 我的文章列表（登录用户，服务端强制 userId=本人）：创作者中心文章管理数据源
   * 与管理端 /list 的差异：不挂权限串（member 注册用户没有 post:article:list）且只能查自己；
   * 全状态可见（草稿/审核中/已发布/已下架），含审核字段（自己的数据无泄露问题），
   * 并回填待审核记录 id（pendingAuditId）与能否直接重新上架（canRepublish）
   */
  async findMyAll(query: ListPostArticleDto, user: UserDto) {
    // 覆盖查询参数里的 userId：只能查自己的，请求体指定他人 userId 无效
    query.userId = user.userId;
    const entity = this.buildListQuery(query, false);
    const [list, total] = await entity.getManyAndCount();

    const processedList = await attachUserInfo(list, this.userRepository);
    await this.auditService.attachArticleAuditState(processedList);

    return ResultData.ok({
      list: processedList,
      total,
    });
  }

  /**
   * 批量设置文章专栏归属（专栏侧「管理文章」：勾选加入，取消勾选移出）
   * - subjectId 非 0 时校验专栏存在且属于本人（管理员放行）；subjectId=0 表示移出专栏
   * - 文章必须全部存在且属于本人（管理员放行），防止借批量端点改动他人文章
   * - 幂等：重复提交相同归属不报错
   */
  async updateSubjectBatch(dto: UpdateArticleSubjectDto, user: UserDto) {
    const userId = user.userId ?? user.user?.userId;
    await assertValidSubject(this.postSubjectRepository, dto.subjectId, userId, user);

    const articleIds = [...new Set(dto.articleIds)];
    const articles = await this.postArticleRepository.find({
      where: { id: In(articleIds), delFlag: '0' },
      select: ['id', 'userId'],
    });
    if (articles.length !== articleIds.length) {
      throw new BusinessException(400, '部分文章不存在或已删除');
    }
    // 审核记录冻结了提交时的专栏归属，通过时覆盖回文章行：审核中调整专栏会被覆盖掉，直接拦下
    if (await this.auditService.hasPendingAudit(articleIds)) {
      throw new BusinessException(403, '所选文章中有审核中的文章，审核结束后再调整专栏');
    }
    if (articles.some((article) => !assertOwnership(user, article))) {
      throw new BusinessException(403, '无权操作他人文章');
    }

    await this.postArticleRepository.update({ id: In(articleIds) }, { subjectId: dto.subjectId });
    return ResultData.ok({ count: articleIds.length });
  }

  /**
   * 关注 feed（登录用户）：我关注的作者发布的文章，按发布时间倒序（同秒以 id 兜底）
   * 口径与游客列表一致：仅已发布、未删除，返回公开列；未关注任何作者时返回空列表
   */
  async findFollowAll(query: ListPostArticleDto, user: UserDto) {
    const entity = this.buildListQuery(query, true, false, user.userId);
    const [list, total] = await entity.getManyAndCount();

    const processedList = await attachUserInfo(list, this.userRepository);

    return ResultData.ok({
      list: processedList,
      total,
    });
  }

  /**
   * 查询文章详情（游客，仅返回已发布文章，不包含审核信息等内部数据）
   * 已下架文章对作者本人与后台角色（post:article:edit 权限）开放：
   * 接口带有效 token 时 guard 会填充 user（NotRequireAuth 可选鉴权口径），据此判定可见性；
   * 访客访问非已发布文章维持「不存在」，不泄露下架/草稿的存在性
   * @param id 文章ID
   * @param viewer 访问者登录态（可空）
   * @returns 文章详情
   */
  async findGuestOne(id: number, viewer?: UserDto) {
    const articleId = Number(id);
    if (!articleId) {
      throw new BusinessException(500, '文章不存在');
    }

    const article = await this.postArticleRepository.findOne({
      where: { id: articleId, delFlag: '0' },
      select: [
        'id',
        'title',
        'desc',
        'subjectId',
        'gameId',
        'userId',
        'content',
        'cover',
        'author',
        'source',
        'publishStatus',
        'publishTime',
        // 定时发布时间：作者在编辑器 / 详情页据此识别「定时发布中」并锁定内容
        'scheduledPublishTime',
        'likeNum',
        'readNum',
        'commentNum',
        'collectNum',
        'createTime',
      ],
    });

    if (!article) {
      throw new BusinessException(500, '文章不存在');
    }

    // 非已发布文章仅作者本人与后台角色可见；publishStatus 随行返回，前端据此出「已下架」横幅
    if (article.publishStatus !== PublishStatusEnum.PUBLISHED) {
      const allowed = (viewer?.userId && article.userId === viewer.userId) || hasPermission(viewer, 'post:article:edit');
      if (!allowed) {
        throw new BusinessException(500, '文章不存在');
      }
    }

    // 根据文章中的 userId 查询作者公开信息（仅昵称与头像，不暴露登录名）
    const user = await this.userRepository.findOne({
      where: { userId: article.userId },
      select: ['userId', 'nickName', 'avatar'],
    });

    const processedArticle = {
      ...article,
      content: article.content || '',
      author: article.author || (user ? user.nickName : ''),
      publishTime: article.publishTime || null,
      userInfo: user
        ? {
            userId: user.userId,
            nickName: user.nickName,
            avatar: user.avatar || '',
          }
        : null,
    };

    return ResultData.ok(processedArticle);
  }

  /**
   * 记录一次阅读（游客端详情页打开时调用）
   * 仅已发布未删除文章可计；原子自增避免并发丢失，返回自增后的最新阅读数
   * 防刷：登录用户按 uid 维度、游客按 IP 维度，对同一文章 24 小时内只计一次——
   * 先 SET NX EX 原子占键，占键成功才自增，并发重复请求只有一个能占到键；
   * 占键失败即重复上报，静默返回 ok（不增量、不报错，客户端无感）。
   * 登录态按用户去重而非 IP：同一出口 IP（NAT/公司网络）下多个账号的阅读互不吞计。
   * 占键后落库失败（如 DB 瞬断）会补偿释放键，客户端重试仍可计入；文章不存在/未发布属确定性拒绝，
   * 首次照常报错、键保留占住——重复请求静默返回、不再查库，避免随机 id 探测每次都打到数据库。
   * @param id 文章ID
   * @param ip 客户端 IP（游客去重维度）
   * @param userId 登录用户ID（优先作为去重维度）
   */
  async recordRead(id: number, ip: string, userId?: number) {
    if (!Number.isInteger(id) || id <= 0) {
      throw new BusinessException(400, '文章ID不合法');
    }

    const identity = userId ? `uid:${userId}` : `ip:${ip}`;
    const dedupKey = `${READ_DEDUP_KEY_PREFIX}${id}:${identity}`;
    const acquired = await this.redisService
      .getClient()
      .set(dedupKey, 1, 'EX', READ_DEDUP_EXPIRES_SECONDS, 'NX');
    if (!acquired) {
      return ResultData.ok();
    }

    let updated: { affected?: number | null };
    try {
      updated = await this.postArticleRepository
        .createQueryBuilder()
        .update(PostArticleEntity)
        .set({ readNum: () => 'read_num + 1' })
        .where('id = :id', { id })
        .andWhere('del_flag = :delFlag', { delFlag: '0' })
        .andWhere('publish_status = :publishStatus', { publishStatus: PublishStatusEnum.PUBLISHED })
        .execute();
    } catch (error) {
      // 占键后落库异常（DB 瞬断等）：补偿释放键再抛错，否则这次阅读被锁死 24 小时，客户端重试也计不上；
      // 释放失败不掩盖原始异常（键至多留到 TTL 过期）
      await this.redisService
        .getClient()
        .del(dedupKey)
        .catch(() => undefined);
      throw error;
    }

    if (!updated.affected) {
      throw new BusinessException(500, '文章不存在或未发布');
    }

    const fresh = await this.postArticleRepository.findOne({ where: { id }, select: ['readNum'] });
    return ResultData.ok({ readNum: fresh?.readNum ?? 0 });
  }

  /**
   * 更新文章（管理端抽屉 / 创作者中心上下架共用本端点）
   * 内容字段（标题/简介/正文/封面）受审核约束，专栏归属与上下架不受：
   * - 审核中的文章锁定内容（待审核记录存在时拒绝改内容，先撤回）与专栏归属、来源（提交时已随快照冻结，通过时会覆盖回文章行）
   * - 作者改已发布文章的内容走提交审核（修改稿通过前对外仍是旧版）；草稿 / 已下架文章可自由改
   * - publishStatus：管理角色（持 post:article:publish）可任意流转，直接发布与直接改内容都同事务
   *   补一条「管理直发、自动通过」的审核记录；作者仅能对自己的文章做已发布↔已下架自管理，
   *   重新上架要求当前内容已有通过结论，且因举报被下架的文章不能自行恢复（申诉走管理员）
   * - 元数据：无 publish 权限的作者对已发布过的文章经本端点只能调专栏归属与上下架——来源须提交审核修改，
   *   作者署名 / 排序等不在审核快照里的字段只允许管理角色改（定时发布时间不经本端点流转）；禁言放行只认未变的内容字段与专栏归属
   * publishTime 服务端落值（首次发布时补当前时间），不接受请求体指定
   * 写入一律带状态条件（未删除 + 读取时的发布状态与审核状态）：先查后写之间文章被并发提交审核、流转或删除时
   * affected=0，报「文章状态已变化，请刷新后重试」而不按过期的读取值落库
   * @param updateDto 更新数据
   * @param user 当前登录用户信息
   * @returns 操作结果
   */
  async update(updateDto: UpdatePostArticleDto, user: UserDto) {
    const { id, ...updateData } = updateDto;

    const article = await this.postArticleRepository.findOne({
      where: { id, delFlag: '0' },
    });

    if (!article) {
      throw new BusinessException(500, '文章不存在');
    }

    // 权限验证：只能更新自己的文章（超管与编辑除外——编辑可修改、上下架他人文章，删除仍走 assertOwnership）
    if (!assertContentOwnership(user, article)) {
      throw new BusinessException(403, '无权修改此文章');
    }

    // 确保不会更新 userId 字段；计数列不允许经通用更新修改（点赞/评论事务维护，DTO 已双重兜底）；
    // isDraft 仅创建时生效（Update 继承 Create 字段，更新路径剥离，不能借它改状态）；
    // auditStatus 已不在 Update DTO 内（审核结论只随审核记录流转），此处一并剥离兜底；
    // scheduledPublishTime 同样剥离：定时时间只经提交审核 / 定时发布端点流转，通用更新不直接写它
    const { userId, likeNum, readNum, commentNum, publishStatus, auditStatus, publishTime, isDraft, scheduledPublishTime, ...safeUpdateData } = updateData as any;

    // 关联专栏存在性与归属校验（防普通用户将文章挂入他人专栏）
    if (safeUpdateData.subjectId !== undefined) {
      await assertValidSubject(this.postSubjectRepository, safeUpdateData.subjectId, article.userId, user);
    }

    // 关联游戏存在性与可用状态校验（游戏库为全局目录，不做归属校验）
    if (safeUpdateData.gameId !== undefined) {
      await assertValidGame(this.postGameRepository, safeUpdateData.gameId);
    }

    // 数据验证：检查描述字段是否过长（截断先于内容变更判定，判定口径与落库一致）
    if (safeUpdateData.desc && safeUpdateData.desc.length > 255) {
      console.warn('⚠️ [更新文章] 描述字段过长，已截断');
      safeUpdateData.desc = safeUpdateData.desc.substring(0, 255);
    }

    const hasPublishPerm = hasPermission(user, 'post:article:publish');
    const contentChanged = isContentChanged(article, safeUpdateData);
    // 会落库的键里是否夹带了「无损键」以外、且确有变化的元数据（author / source / sort 等）；
    // 原样回传与现值一致的键等于无操作，不算夹带
    const carriesMetadata = Object.keys(safeUpdateData).some(
      (key) => safeUpdateData[key] !== undefined && !MUTE_PASSTHROUGH_KEYS.includes(key) && !isSameValue(safeUpdateData[key], article[key]),
    );
    // 禁言期间仅放行“止损型”操作：不改变内容的无操作请求，或本人把已发布文章下架（上下架共用本端点，提交时只带标题/专栏/状态）。
    // 放行只认无损键（内容四字段未变 + 专栏归属）：请求里夹带确有变化的 author / source / sort 等元数据时不放行，
    // 照常过禁言校验，否则禁言用户可以借「内容没变」的请求继续改线上文章的元数据；原样回传未变的键不算夹带。
    // 任何内容改动、重新上架、提交修改稿都会被 604 拦住；撤回审核 / 删除文章分别走 audit.withdraw 与 remove，不在此拦。
    const actorId = user.userId ?? user.user?.userId;
    const onlySelfUnpublish =
      !hasPublishPerm &&
      article.userId === actorId &&
      publishStatus === PublishStatusEnum.OFFLINE &&
      article.publishStatus === PublishStatusEnum.PUBLISHED &&
      !contentChanged &&
      !carriesMetadata;
    const noActualChange = !contentChanged && (publishStatus === undefined || publishStatus === article.publishStatus) && !carriesMetadata;
    if (!onlySelfUnpublish && !noActualChange) {
      await this.restrictionService.assertAllowed(actorId, 'publish');
    }
    const sourceChanged = safeUpdateData.source !== undefined && !isSameValue(safeUpdateData.source, article.source);
    // 无 publish 权限的作者（普通会员）对已发布过的文章（当前在线或曾发布，publishTime 非空）不能经本端点改元数据：
    // - 来源随审核快照生效（提交时冻结、通过时写回），直接改等于绕过审核，须走提交审核
    // - 作者署名 / 排序等不在审核快照里：改了之后已下架的文章可直接重新上架而不经审核，只允许管理角色改。
    //   会员端对已发布文章只发 title / subjectId / publishStatus（上下架），改内容与来源都走提交审核，不受影响
    if (!hasPublishPerm && article.publishTime && carriesMetadata) {
      if (sourceChanged) {
        throw new BusinessException(403, '文章来源随审核内容生效，请提交审核修改');
      }
      throw new BusinessException(403, '文章发布后作者署名等信息不支持自行修改，如需调整请联系管理员');
    }
    // 审核记录冻结了提交时的专栏归属与来源，通过时会覆盖回文章行：审核期间调整等于白调，
    // 与批量设置专栏端点同口径直接拦下（重发与现值一致的不算调整）
    const attributionChanged =
      (safeUpdateData.subjectId !== undefined && safeUpdateData.subjectId !== (article.subjectId ?? 0)) || sourceChanged;
    const pendingAudit =
      contentChanged || attributionChanged || publishStatus === PublishStatusEnum.PUBLISHED ? await this.auditService.hasPendingAudit([id]) : false;

    if (pendingAudit && contentChanged) {
      throw new BusinessException(403, '文章审核中，不能修改内容，请先撤回审核');
    }
    if (pendingAudit && attributionChanged) {
      throw new BusinessException(403, '文章审核中，审核结束后再调整专栏归属或来源');
    }
    if (pendingAudit && publishStatus === PublishStatusEnum.PUBLISHED && publishStatus !== article.publishStatus) {
      // 审核中的文章不能经通用更新直接发布，否则审核记录与文章状态脱节
      throw new BusinessException(403, '文章审核中，请先完成审核');
    }
    if (contentChanged && !hasPublishPerm && article.publishStatus === PublishStatusEnum.PUBLISHED) {
      throw new BusinessException(403, '已发布文章的内容修改请提交审核，通过前对外仍展示原内容');
    }
    // 定时发布中的文章：到点发出去的是文章行当前内容，作者改内容等于让未审内容上线（管理角色免审，不受限）
    if (contentChanged && !hasPublishPerm && isSchedulePending(article)) {
      throw new BusinessException(403, '定时发布中的文章不能修改内容，请先取消定时发布');
    }
    // 来源也随审核快照生效：定时中尚未发布（publishTime 为空），下面的已发布元数据限制覆盖不到，这里单独锁住
    if (sourceChanged && !hasPublishPerm && isSchedulePending(article)) {
      throw new BusinessException(403, '定时发布中的文章来源不可修改，请先取消定时发布');
    }

    const statusUpdate: Partial<PostArticleEntity> = {};
    if (publishStatus !== undefined && publishStatus !== article.publishStatus) {
      if (!hasPublishPerm) {
        const isOwner = article.userId === user.user?.userId;
        if (!isOwner) {
          throw new BusinessException(403, '无权变更发布状态');
        }
        if (![PublishStatusEnum.PUBLISHED, PublishStatusEnum.OFFLINE].includes(publishStatus)) {
          throw new BusinessException(500, '仅支持发布/下架状态切换');
        }
        // 只放行已发布↔已下架：草稿/待发布/审核中经通用更新改「已发布」会绕过审核
        const isRepublishAction = publishStatus === PublishStatusEnum.PUBLISHED && article.publishStatus === PublishStatusEnum.OFFLINE;
        if (!isRepublishAction && !(publishStatus === PublishStatusEnum.OFFLINE && article.publishStatus === PublishStatusEnum.PUBLISHED)) {
          throw new BusinessException(500, '仅支持已发布↔已下架切换');
        }
        if (isRepublishAction) {
          // 因举报下架的文章不允许作者自行恢复（复核前防反复横跳）：管理员核实成立后下架的长期拦截，
          // 大量举报自动下架的在待处理人数回落到阈值以下前拦截，口径见 findArticleReportTakedowns（与人工审核通过共用）
          const takedownReason = (await findArticleReportTakedowns(this.reportRepo.manager, [id])).get(id);
          if (takedownReason) {
            throw new BusinessException(403, REPORT_TAKEDOWN_MESSAGES[takedownReason]);
          }
          // 内容被改过（或从未过审）必须先提交审核：带上本次请求的内容字段一起判定
          if (!(await this.auditService.isContentApproved({ ...article, ...safeUpdateData } as PostArticleEntity))) {
            throw new BusinessException(403, '文章内容尚未通过审核，请先提交审核');
          }
        }
      }
      statusUpdate.publishStatus = publishStatus;
      if (publishStatus === PublishStatusEnum.PUBLISHED && !article.publishTime) {
        statusUpdate.publishTime = new Date();
      }
      // 离开「待发布（定时）」（管理角色直接发布 / 下架）：定时时间随之清空，保持「非空当且仅当定时待发布」
      if (article.scheduledPublishTime && publishStatus !== PublishStatusEnum.PENDING) {
        statusUpdate.scheduledPublishTime = null;
      }
    }

    // 写入条件带上读取时的文章状态（先查后写竞态）：上方的内容锁定、权限与审核结论判定都基于开头读到的那一行，
    // 读取后文章若被并发提交审核（audit_status → 审核中，行内已是提交稿）、审核结论写回、状态流转或软删除，
    // 这些判定就已过期。条件不满足时 affected=0 直接失败，调用方重试会重新走一遍判定——
    // 不会把内容写进审核中的文章，也不会把并发下架的文章按过期的读取值写回
    const expectedState = { id, delFlag: '0', publishStatus: article.publishStatus, auditStatus: article.auditStatus };

    // 无 publish 权限的作者自管理分支（发布↔下架自流转）：条件更新防 check-then-act 竞态——
    // 读取后文章被并发自动下架/管理员流转（publish_status 已非读取值）时 affected=0 直接失败，
    // 重试会重新走上方举报拦截、阈值检查与审核结论判定，不会绕过
    if (statusUpdate.publishStatus !== undefined && !hasPublishPerm) {
      const res = await this.postArticleRepository.update(
        { id, publishStatus: article.publishStatus },
        { ...safeUpdateData, ...statusUpdate },
      );
      if (!res.affected) {
        throw new BusinessException(500, '文章状态已变化，请刷新后重试');
      }
    } else if (hasPublishPerm && (contentChanged || statusUpdate.publishStatus === PublishStatusEnum.PUBLISHED)) {
      // 管理角色直接发布 / 直接改动内容：文章写入与自动通过记录同事务
      await this.postArticleRepository.manager.transaction(async (manager) => {
        const res = await manager.update(PostArticleEntity, expectedState, { ...safeUpdateData, ...statusUpdate });
        if (!res.affected) {
          throw new BusinessException(500, '文章状态已变化，请刷新后重试');
        }
        const next = { ...article, ...safeUpdateData, ...statusUpdate } as PostArticleEntity;
        if ((statusUpdate.publishStatus ?? article.publishStatus) === PublishStatusEnum.PUBLISHED) {
          await this.auditService.recordManagerApproval(
            manager,
            next,
            article.publishTime ? AuditRecordKindEnum.REVISION : AuditRecordKindEnum.FIRST,
            user.userId,
          );
        }
      });
    } else {
      // 草稿 / 已下架文章的内容与归属调整、原样保存：同样带状态条件
      const res = await this.postArticleRepository.update(expectedState, { ...safeUpdateData, ...statusUpdate });
      if (!res.affected) {
        throw new BusinessException(500, '文章状态已变化，请刷新后重试');
      }
    }

    // 恢复上架通知：管理端角色把已下架文章重新发布时，定向通知作者（sys_notice type=3 举报反馈通道）。
    // 作者自行恢复（无 publish 权限的自管理路径）不发——自己的动作自己知道
    if (
      statusUpdate.publishStatus === PublishStatusEnum.PUBLISHED &&
      article.publishStatus === PublishStatusEnum.OFFLINE &&
      hasPermission(user, 'post:article:publish') &&
      article.userId !== user.userId
    ) {
      try {
        await this.postArticleRepository.manager.insert(SysNoticeEntity, {
          noticeTitle: `你的文章《${article.title}》已恢复发布`,
          noticeType: '3',
          noticeContent: `你的文章《${article.title}》已由管理员恢复发布，现已对外可见。感谢你的理解与支持。`,
          userId: article.userId,
          status: StatusEnum.NORMAL,
          createBy: 'system',
        });
      } catch (error) {
        // 通知写入失败不阻断恢复发布的结果（文章状态已落库），仅记日志
        console.error(`[更新文章] 恢复发布通知写入失败 article=${id} author=${article.userId}`, error);
      }
    }

    return ResultData.ok();
  }

  /**
   * 删除文章（软删除，支持单个或多个）
   * 普通作者仅可删除未发布的草稿；已发布/已下架的文章只能下架，删除权仅超管保留
   * @param ids 文章ID或ID数组
   * @param user 当前登录用户信息
   * @returns 操作结果
   */
  async remove(ids: number | number[], user: UserDto) {
    // 统一转换为数组
    const idList = Array.isArray(ids) ? ids : [ids];

    if (!idList || idList.length === 0) {
      throw new BusinessException(400, '请选择要删除的文章');
    }

    // 获取所有要删除的文章
    const articles = await this.postArticleRepository.find({
      where: {
        id: In(idList),
        delFlag: '0',
      },
    });

    if (articles.length === 0) {
      throw new BusinessException(500, '未找到可删除的文章');
    }

    // 权限验证：只能删除自己的文章（管理员除外）；检查是否有不属于当前用户的文章
    const unauthorizedArticles = articles.filter((article) => !assertOwnership(user, article));
    if (unauthorizedArticles.length > 0) {
      throw new BusinessException(403, '无权删除部分文章');
    }

    // 已发布/已下架的文章不允许普通作者删除（保留文章与互动数据，只能走下架）；超管不受限
    if (!user?.roles?.includes('admin')) {
      const publishedArticles = articles.filter(
        (article) =>
          article.publishStatus === PublishStatusEnum.PUBLISHED || article.publishStatus === PublishStatusEnum.OFFLINE,
      );
      if (publishedArticles.length > 0) {
        throw new BusinessException(403, '已发布或已下架的文章不能删除');
      }
    }

    // 审核中的文章不能删除：否则待审核记录会指向一篇已删文章，审核人无从处理
    if (await this.auditService.hasPendingAudit(articles.map((article) => article.id))) {
      throw new BusinessException(403, '所选文章中有审核中的文章，请先撤回审核');
    }
    // 定时发布中的文章同样不能直接删除（与「仅草稿可删」同口径）：先取消定时回到草稿
    if (articles.some((article) => isSchedulePending(article))) {
      throw new BusinessException(403, '所选文章中有定时发布中的文章，请先取消定时发布');
    }

    // 批量软删除
    await this.postArticleRepository.update({ id: In(idList) }, { delFlag: '1' });

    return ResultData.ok();
  }
}
