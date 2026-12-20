import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { ResultData } from 'src/common/utils/result';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { applyLike, assertContentOwnership, assertOwnership, hasPermission, paginate } from 'src/common/query';
import { PostSubjectEntity } from './entities/subject.entity';
import { PostSubjectSubEntity } from './entities/subject-sub.entity';
import { PostArticleEntity } from '../article/entities/article.entity';
import { CreatePostSubjectDto, UpdatePostSubjectDto, ListPostSubjectDto, PublishStatusEnum } from './dto/index';
import { UserDto } from 'src/module/system/user/user.decorator';
import { UserRestrictionService } from 'src/module/system/restriction/user-restriction.service';
import { SpacePrivacyService } from 'src/module/system/user/space-privacy.service';

@Injectable()
export class PostSubjectService {
  constructor(
    @InjectRepository(PostSubjectEntity)
    private readonly postSubjectRepository: Repository<PostSubjectEntity>,
    @InjectRepository(PostSubjectSubEntity)
    private readonly postSubjectSubRepository: Repository<PostSubjectSubEntity>,
    @InjectRepository(PostArticleEntity)
    private readonly postArticleRepository: Repository<PostArticleEntity>,
    private readonly restrictionService: UserRestrictionService,
    private readonly spacePrivacyService: SpacePrivacyService,
  ) {}

  async create(createDto: CreatePostSubjectDto, user: UserDto) {
    // 从当前登录用户信息中获取 userId 与作者昵称（不信任请求体的 author，防冒用他人昵称）
    const userId = user.userId ?? user.user?.userId;
    const author = user.user?.nickName || user.user?.userName || user.username || '';
    // 禁言期间不得新建专栏（禁评不影响）
    await this.restrictionService.assertAllowed(userId, 'publish');

    const { auditStatus, scheduledPublishTime, ...rest } = createDto;
    const payload: Partial<PostSubjectEntity> = {
      ...rest,
      userId,
      author,
      ...(scheduledPublishTime ? { scheduledPublishTime: new Date(scheduledPublishTime) } : {}),
    };

    // init.sql 当前未设独立 post:subject:audit 菜单；项 1 已从 member 收回 post:subject:list（201），
    // 以 post:subject:list 作为后台专栏管理角色判据（超管 *:*:* 通配放行），无权限时剥离 auditStatus 落表默认 '0'
    if (auditStatus !== undefined && hasPermission(user, 'post:subject:list')) {
      payload.auditStatus = auditStatus;
    }

    const subject = this.postSubjectRepository.create(payload);

    await this.postSubjectRepository.save(subject);
    return ResultData.ok();
  }

  async findAll(query: ListPostSubjectDto) {
    return this.querySubjectList(query);
  }

  /**
   * 我的专栏列表（登录用户，服务端强制 userId=本人）：创作者中心专栏管理数据源
   * 与管理端 /list 的差异：不挂权限串（member 注册用户没有 post:subject:list）且只能查自己；
   * 请求参数里指定的他人 userId 会被强制覆盖
   */
  async findMyAll(query: ListPostSubjectDto, user: UserDto) {
    const userId = user.userId ?? user.user?.userId;
    return this.querySubjectList({ ...query, userId });
  }

  /**
   * 专栏列表查询公共实现（findAll / findMyAll 共用）：条件筛选、排序、分页与文章数批量回填
   */
  private async querySubjectList(query: ListPostSubjectDto) {
    const entity = this.postSubjectRepository.createQueryBuilder('subject');
    entity.where('subject.delFlag = :delFlag', { delFlag: '0' });

    applyLike(entity, 'subject.title', query.title);

    if (query.userId) {
      entity.andWhere('subject.userId = :userId', { userId: query.userId });
    }

    if (query.publishStatus) {
      entity.andWhere('subject.publishStatus = :publishStatus', { publishStatus: query.publishStatus });
    }

    if (query.auditStatus) {
      entity.andWhere('subject.auditStatus = :auditStatus', { auditStatus: query.auditStatus });
    }

    if (query.orderByColumn && query.isAsc && this.isSubjectField(query.orderByColumn)) {
      const key = query.isAsc === 'ascending' ? 'ASC' : 'DESC';
      entity.orderBy(`subject.${query.orderByColumn}`, key);
    }

    paginate(entity, query);

    const [list, total] = await entity.getManyAndCount();

    // 批量统计各专栏文章数量（一次聚合查询替代逐专栏 count，未关联文章的专栏回填默认 0）
    const countMap = await this.countArticlesBySubjectMap(
      list.map((subject) => subject.id),
      false,
    );
    for (const subject of list) {
      subject.articleCount = countMap.get(subject.id) ?? 0;
    }

    return ResultData.ok({ list, total });
  }

  async findOne(id: number) {
    const subject = await this.postSubjectRepository.findOne({
      where: { id, delFlag: '0' },
    });

    if (!subject) {
      throw new BusinessException(500, '专栏不存在');
    }

    return ResultData.ok(subject);
  }

  /**
   * 校验字段是否为专栏实体的合法属性（防止 ORDER BY 注入）
   */
  private isSubjectField(field: string): boolean {
    return this.postSubjectRepository.metadata.columns.some((column) => column.propertyName === field);
  }

  /**
   * 批量统计多个专栏的文章数量：一次 GROUP BY subjectId 聚合查询替代逐专栏 count（消 N+1）
   * 计数口径与既有逐条 count 一致（delFlag = '0'；publishedOnly 时再限定已发布），
   * 未关联文章的专栏不在聚合结果中，由调用方按 Map 缺键回填默认 0（与既有逐条 count 返回 0 一致）
   * @param subjectIds 专栏 ID 列表
   * @param publishedOnly true 仅统计游客可见（已发布）文章 / false 统计全部未删除文章
   * @returns subjectId → 文章数量映射
   */
  private async countArticlesBySubjectMap(subjectIds: number[], publishedOnly: boolean): Promise<Map<number, number>> {
    const countMap = new Map<number, number>();
    if (subjectIds.length === 0) {
      return countMap;
    }

    const qb = this.postArticleRepository
      .createQueryBuilder('article')
      .select('article.subjectId', 'subjectId')
      .addSelect('COUNT(article.id)', 'articleCount')
      .where('article.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('article.subjectId IN (:...subjectIds)', { subjectIds });

    if (publishedOnly) {
      qb.andWhere('article.publishStatus = :publishStatus', { publishStatus: PublishStatusEnum.PUBLISHED });
    }

    const rows = await qb.groupBy('article.subjectId').getRawMany();
    for (const row of rows) {
      // COUNT 经 Number 归一，与既有 count() 返回数值类型一致
      countMap.set(Number(row.subjectId), Number(row.articleCount));
    }
    return countMap;
  }

  /**
   * 统计专栏下游客可见（已发布）的文章数量
   */
  private async countGuestArticles(subjectId: number): Promise<number> {
    return this.postArticleRepository.count({
      where: { subjectId, delFlag: '0', publishStatus: PublishStatusEnum.PUBLISHED },
    });
  }

  /**
   * 查询专栏列表（游客，仅返回已发布专栏，不包含审核信息等内部数据）
   * 登录态（携带 token 可选）批量回填 isSubscribed，供列表订阅按钮展示当前状态
   * @param query 查询参数
   * @param user 可选登录用户（游客不传）
   * @returns 专栏列表和总数
   */
  async findGuestAll(query: ListPostSubjectDto, user?: UserDto) {
    const entity = this.postSubjectRepository.createQueryBuilder('subject');
    entity
      .select([
        'subject.id',
        'subject.title',
        'subject.desc',
        'subject.userId',
        'subject.cover',
        'subject.author',
        'subject.subscriberCount',
        'subject.createTime',
      ])
      .where('subject.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('subject.status = :status', { status: '0' })
      .andWhere('subject.publishStatus = :publishStatus', { publishStatus: PublishStatusEnum.PUBLISHED });

    applyLike(entity, 'subject.title', query.title);

    if (query.userId) {
      entity.andWhere('subject.userId = :userId', { userId: query.userId });
    }

    // 排序（字段走实体属性校验，防止 ORDER BY 注入），默认按创建时间倒序
    if (query.orderByColumn && query.isAsc && this.isSubjectField(query.orderByColumn)) {
      const key = query.isAsc === 'ascending' ? 'ASC' : 'DESC';
      entity.orderBy(`subject.${query.orderByColumn}`, key);
    } else {
      entity.orderBy('subject.createTime', 'DESC');
    }

    paginate(entity, query);

    const [list, total] = await entity.getManyAndCount();

    // 批量统计各专栏游客可见（已发布）的文章数量（一次聚合查询替代逐专栏 count，未关联文章的专栏回填默认 0）
    const countMap = await this.countArticlesBySubjectMap(
      list.map((subject) => subject.id),
      true,
    );
    const subscribedIds = await this.subscribedIdSet(
      user?.userId,
      list.map((subject) => subject.id),
    );
    const processedList = list.map((subject) => ({
      ...subject,
      articleCount: countMap.get(subject.id) ?? 0,
      isSubscribed: subscribedIds.has(subject.id),
    }));

    return ResultData.ok({ list: processedList, total });
  }

  /**
   * 查询专栏详情（游客，仅返回已发布专栏，不包含审核信息等内部数据）
   * 登录态额外返回 isSubscribed；subscriberCount 直接取专栏表冗余计数
   * @param id 专栏ID
   * @param user 可选登录用户（游客不传）
   * @returns 专栏详情
   */
  async findGuestOne(id: number, user?: UserDto) {
    const subjectId = Number(id);
    if (!subjectId) {
      throw new BusinessException(500, '专栏不存在');
    }

    const subject = await this.postSubjectRepository.findOne({
      where: { id: subjectId, delFlag: '0', status: '0', publishStatus: PublishStatusEnum.PUBLISHED },
      select: ['id', 'title', 'desc', 'userId', 'cover', 'author', 'subscriberCount', 'createTime'],
    });

    if (!subject) {
      throw new BusinessException(500, '专栏不存在');
    }

    const articleCount = await this.countGuestArticles(subjectId);
    const isSubscribed = user?.userId
      ? !!(await this.postSubjectSubRepository.findOne({
          where: { subjectId, userId: user.userId },
          select: ['id'],
        }))
      : false;

    return ResultData.ok({ ...subject, articleCount, isSubscribed });
  }

  /**
   * 批量判断当前登录者订阅了哪些专栏（列表页一次查询回填，避免逐卡查询）
   */
  private async subscribedIdSet(userId: number | undefined, subjectIds: number[]): Promise<Set<number>> {
    if (!userId || subjectIds.length === 0) {
      return new Set<number>();
    }
    const rows = await this.postSubjectSubRepository.find({
      where: { userId, subjectId: In(subjectIds) },
      select: ['subjectId'],
    });
    return new Set(rows.map((row) => row.subjectId));
  }

  /**
   * 订阅专栏（幂等：已订阅直接返回当前状态；仅已发布专栏可订阅）
   * 不能订阅自己的专栏：订阅是「关注他人内容」语义，自订阅只会让订阅数虚高
   */
  async subscribe(subjectId: number, userId: number) {
    return this.postSubjectRepository.manager.transaction(async (manager) => {
      const subject = await manager.findOne(PostSubjectEntity, { where: { id: subjectId, delFlag: '0' } });
      if (!subject) {
        throw new BusinessException(500, '专栏不存在');
      }
      if (subject.status !== '0' || subject.publishStatus !== PublishStatusEnum.PUBLISHED) {
        throw new BusinessException(400, '专栏未发布，不可订阅');
      }
      if (subject.userId === userId) {
        throw new BusinessException(400, '不能订阅自己的专栏');
      }

      const inserted: any = await manager.query(
        'INSERT IGNORE INTO post_subject_sub (subject_id, user_id) VALUES (?, ?)',
        [subjectId, userId],
      );
      if (inserted?.affectedRows) {
        await manager.increment(PostSubjectEntity, { id: subjectId }, 'subscriberCount', 1);
      }

      const fresh = await manager.findOne(PostSubjectEntity, { where: { id: subjectId }, select: ['subscriberCount'] });
      return ResultData.ok({ subscribed: true, subscriberCount: fresh?.subscriberCount ?? subject.subscriberCount });
    });
  }

  /**
   * 退订专栏（幂等：未订阅直接返回当前状态）
   * 不校验发布状态：专栏下架后订阅者仍应能退订
   */
  async unsubscribe(subjectId: number, userId: number) {
    return this.postSubjectRepository.manager.transaction(async (manager) => {
      const subject = await manager.findOne(PostSubjectEntity, { where: { id: subjectId, delFlag: '0' } });
      if (!subject) {
        throw new BusinessException(500, '专栏不存在');
      }

      const removed = await manager.delete(PostSubjectSubEntity, { subjectId, userId });
      if (removed.affected) {
        await manager
          .createQueryBuilder()
          .update(PostSubjectEntity)
          .set({ subscriberCount: () => 'GREATEST(subscriber_count - 1, 0)' })
          .where('id = :id', { id: subjectId })
          .execute();
      }

      const fresh = await manager.findOne(PostSubjectEntity, { where: { id: subjectId }, select: ['subscriberCount'] });
      return ResultData.ok({ subscribed: false, subscriberCount: fresh?.subscriberCount ?? subject.subscriberCount });
    });
  }

  /**
   * 指定用户订阅的专栏列表（guest/subscribed：我订阅的/他人的订阅列表，本人/访客共用）
   * 只回已发布专栏（下架/删除后自动从列表消失），按订阅时间倒序；
   * isSubscribed 按当前登录者计算（访客看他人订阅列表时不再误显示已订阅）
   */
  async findGuestSubscribed(query: ListPostSubjectDto, user?: UserDto) {
    const userId = query.userId;
    if (!userId) {
      throw new BusinessException(400, '缺少用户ID');
    }
    // 空间「收藏集」模块的描述包含「订阅的专栏与收藏集」：collect 隐藏时订阅专栏列表一并对非本人拒绝
    await this.spacePrivacyService.assertVisible(userId, 'collect', user?.userId);

    const entity = this.postSubjectSubRepository.createQueryBuilder('sub');
    entity
      .innerJoin(PostSubjectEntity, 'subject', 'subject.id = sub.subjectId')
      .addSelect([
        'subject.id',
        'subject.title',
        'subject.desc',
        'subject.userId',
        'subject.cover',
        'subject.author',
        'subject.subscriberCount',
        'subject.createTime',
        'subject.updateTime',
      ])
      .where('sub.userId = :userId', { userId })
      .andWhere('subject.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('subject.status = :status', { status: '0' })
      .andWhere('subject.publishStatus = :publishStatus', { publishStatus: PublishStatusEnum.PUBLISHED });

    paginate(entity, query);
    entity.orderBy('sub.createTime', 'DESC');

    const { raw } = await entity.getRawAndEntities();
    const total = await entity.getCount();

    // raw 键格式为「别名_数据库列名」
    const list = raw.map((row: Record<string, any>): Record<string, any> => ({
      id: row.subject_id,
      title: row.subject_title,
      desc: row.subject_desc,
      userId: row.subject_user_id,
      cover: row.subject_cover,
      author: row.subject_author,
      subscriberCount: row.subject_subscriber_count,
      createTime: row.subject_create_time,
      updateTime: row.subject_update_time,
    }));

    const subscribedIds = await this.subscribedIdSet(
      user?.userId,
      list.map((item) => item.id),
    );
    for (const item of list) {
      item.isSubscribed = subscribedIds.has(item.id);
    }

    const countMap = await this.countArticlesBySubjectMap(
      list.map((item) => item.id),
      true,
    );
    for (const item of list) {
      item.articleCount = countMap.get(item.id) ?? 0;
    }

    return ResultData.ok({ list, total });
  }

  async update(updateDto: UpdatePostSubjectDto, user: UserDto) {
    const { id, ...rawUpdateData } = updateDto;
    const subject = await this.postSubjectRepository.findOne({ where: { id, delFlag: '0' } });

    if (!subject) {
      throw new BusinessException(500, '专栏不存在');
    }

    // 权限验证：只能更新自己的专栏（超管与编辑除外——编辑可修改他人专栏，删除仍走 assertOwnership）
    if (!assertContentOwnership(user, subject)) {
      throw new BusinessException(403, '无权修改此专栏');
    }
    // 禁言期间不得更新专栏；删除仍走 remove 不拦（允许止损清理）
    await this.restrictionService.assertAllowed(user.userId ?? user.user?.userId, 'publish');

    const { auditStatus, author, scheduledPublishTime, ...rest } = rawUpdateData;
    const updateData: Partial<PostSubjectEntity> = {
      ...rest,
      ...(scheduledPublishTime !== undefined ? { scheduledPublishTime: scheduledPublishTime ? new Date(scheduledPublishTime) : null } : {}),
    };

    // 非后台专栏管理角色剥离 auditStatus 与 author（防止绕过 create 强制昵称与自写审核状态）
    if (hasPermission(user, 'post:subject:list')) {
      if (auditStatus !== undefined) {
        updateData.auditStatus = auditStatus;
      }
      if (author !== undefined) {
        updateData.author = author;
      }
    }

    await this.postSubjectRepository.update({ id }, updateData);
    return ResultData.ok();
  }

  async remove(ids: number | number[], user: UserDto) {
    // 统一转换为数组
    const idList = Array.isArray(ids) ? ids : [ids];

    if (!idList || idList.length === 0) {
      throw new BusinessException(400, '请选择要删除的专栏');
    }

    // 获取所有要删除的专栏
    const subjects = await this.postSubjectRepository.find({
      where: {
        id: In(idList),
        delFlag: '0',
      },
    });

    if (subjects.length === 0) {
      throw new BusinessException(500, '未找到可删除的专栏');
    }

    // 权限验证：只能删除自己的专栏（管理员除外）；检查是否有不属于当前用户的专栏
    const unauthorized = subjects.filter((subject) => !assertOwnership(user, subject));
    if (unauthorized.length > 0) {
      throw new BusinessException(403, '无权删除部分专栏');
    }

    // 批量软删除
    await this.postSubjectRepository.update({ id: In(idList) }, { delFlag: '1' });

    return ResultData.ok();
  }
}
