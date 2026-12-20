import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, IsNull, Repository } from 'typeorm';
import {
  USER_RESTRICTED_CODE,
  USER_RESTRICTION_DURATION_MS,
  USER_RESTRICTION_TYPE_LABELS,
  UserRestrictionDurationEnum,
  UserRestrictionStatusEnum,
  UserRestrictionTypeEnum,
} from '@nest-article/shared';
import type { ActiveUserRestriction, UserRestrictionAdminItem } from '@nest-article/shared';
import { ResultData } from 'src/common/utils/result';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { applyLike, paginate } from 'src/common/query';
import { StatusEnum } from 'src/common/enum/index';
import { UserEntity } from 'src/module/system/user/entities/sys-user.entity';
import { SysNoticeEntity } from 'src/module/system/notice/entities/notice.entity';
import { UserRestrictionEntity } from './entities/user-restriction.entity';
import { GrantUserRestrictionDto, ListUserRestrictionDto } from './dto/index';

/** 处罚通知类型（sys_notice.notice_type=6，字典 sys_notice_type） */
export const RESTRICTION_NOTICE_TYPE = '6';
/** 仅普通注册会员角色可被处罚；拥有任何其他角色（admin / common / editor 等后台账号）一律拒绝 */
const MEMBER_ROLE_KEY = 'member';
const DEFAULT_REVOKE_REASON = '管理员解除';

export type UserRestrictionCapability = 'comment' | 'publish';

export interface GrantRestrictionOptions {
  /** manual=管理端直接处罚；report=举报处理联动 */
  source?: 'manual' | 'report';
  sourceId?: number | null;
}

/**
 * 用户禁评 / 禁言服务
 *
 * 职责收口：
 * - 生效查询与写入口校验（assertAllowed）：不缓存、不依赖 Redis 会话快照，授予/解除/到期均即时生效
 * - 管理端授予 / 解除 / 历史列表；授予、通知同事务落库（通知失败则处罚不生效）
 * - 举报处理联动：PostReportService 在自身事务内调用 grantInTransaction，保证结论与处罚原子提交
 *
 * 两档语义（@nest-article/shared UserRestrictionTypeEnum）：
 * - comment 禁评：仅拦评论 / 回复；
 * - mute 禁言：拦评论 / 回复 + 新建/更新文章专栏、提交文章审核、上架；撤回/下架/删除/调整归属不拦。
 * 同一用户同一时刻只保留一条生效处罚：同档再次处罚按原到期时间顺延；禁评可升级为禁言；
 * 禁言生效中拒绝再发禁评。旧记录标“被替代”保留，完整历史可回溯。
 * 并发授予（管理端与举报联动同时处罚同一用户）由目标用户行上的行锁串行，不会出现两条同时生效。
 */
@Injectable()
export class UserRestrictionService {
  constructor(
    @InjectRepository(UserRestrictionEntity)
    private readonly restrictionRepo: Repository<UserRestrictionEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {}

  /**
   * 写入口校验：命中生效处罚时抛 604（HTTP 403），data.restriction 带类型、原因、生效与到期时间。
   * - capability=comment：禁评或禁言都拒绝；
   * - capability=publish：仅禁言拒绝（禁评仍可发文）。
   */
  async assertAllowed(userId: number, capability: UserRestrictionCapability, now: Date = new Date()): Promise<void> {
    const active = await this.getActiveRestriction(userId, now);
    if (!active) {
      return;
    }
    const blocked =
      active.type === UserRestrictionTypeEnum.MUTE ||
      (active.type === UserRestrictionTypeEnum.COMMENT && capability === 'comment');
    if (!blocked) {
      return;
    }
    const typeLabel = USER_RESTRICTION_TYPE_LABELS[active.type as UserRestrictionTypeEnum] || active.type;
    const actionText = capability === 'comment' ? '发表评论或回复' : '新建、更新、发布文章或专栏，或提交文章审核';
    const endText = active.endTime ? this.formatTime(active.endTime) : '永久（需管理员解除）';
    throw new BusinessException(
      USER_RESTRICTED_CODE,
      `你当前处于${typeLabel}期，暂不能${actionText}。处罚原因：${active.reason}；解除时间：${endText}`,
      { restriction: active },
    );
  }

  /**
   * 当前生效处罚（数据库实时判定）：无则 null；若因历史脏数据出现多条，优先禁言，其次较晚到期的一条。
   */
  async getActiveRestriction(userId: number, now: Date = new Date()): Promise<ActiveUserRestriction | null> {
    if (!userId) return null;
    const rows = await this.restrictionRepo.find({ where: { userId, revokedAt: IsNull() } });
    const active = this.pickEffective(rows, now);
    return active ? this.toActive(active) : null;
  }

  /**
   * 整页用户列表一次批查当前生效处罚：userId -> 生效处罚摘要，无生效记录的 userId 不在 Map 中。
   */
  async getActiveMap(userIds: number[], now: Date = new Date()): Promise<Map<number, ActiveUserRestriction>> {
    const ids = [...new Set((userIds || []).filter((id) => Number.isInteger(id) && id > 0))];
    const map = new Map<number, ActiveUserRestriction>();
    if (!ids.length) return map;
    const rows = await this.restrictionRepo.find({ where: { userId: In(ids), revokedAt: IsNull() } });
    const grouped = new Map<number, UserRestrictionEntity[]>();
    for (const row of rows) {
      const bucket = grouped.get(row.userId) ?? [];
      bucket.push(row);
      grouped.set(row.userId, bucket);
    }
    for (const [userId, bucket] of grouped) {
      const effective = this.pickEffective(bucket, now);
      if (effective) map.set(userId, this.toActive(effective));
    }
    return map;
  }

  /**
   * 用户管理列表「处罚」入口的门控：只把“有 member 角色且没有其他后台角色”的账号标为可处罚，
   * 与 grantInTransaction 的目标校验同口径（后台账号不在处罚面）。
   */
  async getRestrictableUserIds(userIds: number[]): Promise<Set<number>> {
    const ids = [...new Set((userIds || []).filter((id) => Number.isInteger(id) && id > 0))];
    if (!ids.length) return new Set();
    const placeholders = ids.map(() => '?').join(',');
    const rows = await this.userRepo.query(
      `SELECT ur.user_id AS userId FROM sys_user_role ur INNER JOIN sys_role r ON r.role_id = ur.role_id AND r.del_flag = '0' WHERE ur.user_id IN (${placeholders}) GROUP BY ur.user_id HAVING COUNT(*) = 1 AND MAX(r.role_key) = ?`,
      [...ids, MEMBER_ROLE_KEY],
    );
    return new Set((rows || []).map((row: any) => Number(row.userId ?? row.user_id)));
  }

  /**
   * 管理端新增处罚（独立入口）
   */
  async grant(dto: GrantUserRestrictionDto, operatorId: number) {
    const saved = await this.restrictionRepo.manager.transaction(async (manager) => {
      return this.grantInTransaction(manager, dto, operatorId, { source: 'manual', sourceId: null });
    });
    return ResultData.ok({ id: saved.id });
  }

  /**
   * 事务内授予处罚（管理端独立入口与举报处理联动共用）
   * 必须在调用方事务 manager 内执行：锁目标用户行 + 加锁读旧记录 + 关旧记录 + 插新记录 + 写处罚通知同事务，失败一起回滚。
   * 同一用户的并发授予靠目标用户行上的排他锁串行（锁在事务提交时才释放，脱离事务调用等于没加锁）。
   */
  async grantInTransaction(
    manager: EntityManager,
    dto: GrantUserRestrictionDto,
    operatorId: number,
    options: GrantRestrictionOptions = {},
  ): Promise<UserRestrictionEntity> {
    const userId = Number(dto.userId);
    const type = dto.type;
    const duration = dto.duration;
    const reason = String(dto.reason ?? '').trim();
    if (!Number.isInteger(userId) || userId < 1) {
      throw new BusinessException(400, '请选择要处罚的用户');
    }
    if (type !== UserRestrictionTypeEnum.COMMENT && type !== UserRestrictionTypeEnum.MUTE) {
      throw new BusinessException(400, '处罚类型不合法');
    }
    if (
      ![UserRestrictionDurationEnum.ONE_HOUR, UserRestrictionDurationEnum.ONE_DAY, UserRestrictionDurationEnum.SEVEN_DAYS, UserRestrictionDurationEnum.THIRTY_DAYS, UserRestrictionDurationEnum.PERMANENT, UserRestrictionDurationEnum.CUSTOM].includes(
        duration as UserRestrictionDurationEnum,
      )
    ) {
      throw new BusinessException(400, '处罚时长不合法');
    }
    if (!reason) {
      throw new BusinessException(400, '请填写处罚原因');
    }
    if (reason.length > 255) {
      throw new BusinessException(400, '处罚原因不能超过 255 字');
    }

    // 仅注册会员可作为处罚目标：后台账号（admin / common / editor 等）即便能登录前台也不在处罚面
    // 读目标用户行时加排他锁（SELECT … FOR UPDATE，随调用方事务提交释放）：同一用户的授予（管理端入口与举报联动）
    // 在这里排队串行，后面的读旧记录、关旧插新都排在拿到锁之后，两个并发授予不会各自看不到对方而留下两条同时生效
    const target = await manager.findOne(UserEntity, {
      where: { userId, delFlag: '0' },
      select: ['userId', 'nickName'],
      lock: { mode: 'pessimistic_write' },
    });
    if (!target) {
      throw new BusinessException(400, '被处罚用户不存在');
    }
    const roleRows = await manager.query(
      "SELECT r.role_key AS roleKey FROM sys_user_role ur INNER JOIN sys_role r ON r.role_id = ur.role_id WHERE ur.user_id = ? AND r.del_flag = '0'",
      [userId],
    );
    const roleKeys: string[] = (roleRows || []).map((row: any) => row.roleKey ?? row.role_key);
    if (!roleKeys.length || roleKeys.some((key) => key !== MEMBER_ROLE_KEY)) {
      throw new BusinessException(400, '仅注册会员账号可被禁评或禁言');
    }

    const now = new Date();
    // 旧记录同样用加锁读：举报联动的事务在调用本方法之前已经做过普通查询，可重复读的快照早已建立，
    // 等锁期间别的事务提交的新处罚在快照里不可见；加锁读取的是拿到锁之后最新已提交的状态
    const existingRows = await manager.find(UserRestrictionEntity, {
      where: { userId, revokedAt: IsNull() },
      lock: { mode: 'pessimistic_write' },
    });
    const activeRows = existingRows.filter((row) => this.isActive(row, now));
    const current = this.pickEffective(activeRows, now);

    if (current?.type === UserRestrictionTypeEnum.MUTE && type === UserRestrictionTypeEnum.COMMENT) {
      throw new BusinessException(400, '当前已有更重的禁言处罚生效中，无需再禁评');
    }

    const grantedEnd = this.resolveEndTime(duration, dto.endTime, now);
    let nextEnd = grantedEnd;
    let revokeReason = '被新处罚替代';
    const currentSameType = activeRows.find((row) => row.type === type) ?? null;
    if (currentSameType) {
      // 同档顺延：固定时长从原到期时间起加；永久保持永久；自定义截止时间作为新的绝对到期时间，须晚于原到期时间
      if (currentSameType.endTime === null) {
        nextEnd = null;
      } else if (duration === UserRestrictionDurationEnum.PERMANENT) {
        nextEnd = null;
      } else if (duration === UserRestrictionDurationEnum.CUSTOM) {
        if (!nextEnd || nextEnd.getTime() <= new Date(currentSameType.endTime).getTime()) {
          throw new BusinessException(400, `自定义截止时间需晚于当前处罚到期时间（${this.formatTime(currentSameType.endTime)}）`);
        }
      } else {
        const extendMs = USER_RESTRICTION_DURATION_MS[duration as keyof typeof USER_RESTRICTION_DURATION_MS];
        nextEnd = new Date(new Date(currentSameType.endTime).getTime() + extendMs);
      }
      revokeReason = '同档顺延，被新处罚替代';
    } else if (current?.type === UserRestrictionTypeEnum.COMMENT && type === UserRestrictionTypeEnum.MUTE) {
      // 升档：禁评立刻被禁言替代，新禁言从当前时刻按所选时长计算
      revokeReason = '升级为禁言，被新处罚替代';
    }

    // 关掉当前仍生效的旧记录（保留历史），再插入新记录
    for (const row of activeRows) {
      await manager.update(
        UserRestrictionEntity,
        { id: row.id },
        { revokedAt: now, revokedBy: operatorId, revokeReason },
      );
    }

    const entity = manager.create(UserRestrictionEntity, {
      userId,
      type,
      reason,
      startTime: now,
      endTime: nextEnd,
      grantedBy: operatorId,
      source: options.source ?? 'manual',
      sourceId: options.sourceId ?? null,
      revokedAt: null,
      revokedBy: null,
      revokeReason: null,
    });
    const saved = await manager.save(UserRestrictionEntity, entity);
    // 必须通知：通知写清类型、具体原因、生效/解除时间与受限范围；同事务保证“授予成功必有一张通知”
    await manager.insert(SysNoticeEntity, this.buildGrantNotice(saved));
    return saved;
  }

  /**
   * 管理端解除生效中的处罚：保留原记录，仅写解除信息；同事务写解除通知。
   * 已到期（无需解除）或已解除/被替代的记录拒绝重复操作。
   */
  async revoke(id: number, operatorId: number, reason?: string) {
    await this.restrictionRepo.manager.transaction(async (manager) => {
      const row = await manager.findOne(UserRestrictionEntity, { where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!row) {
        throw new BusinessException(400, '处罚记录不存在');
      }
      const now = new Date();
      if (row.revokedAt) {
        throw new BusinessException(400, '该处罚已解除或被新处罚替代，请勿重复操作');
      }
      if (!this.isActive(row, now)) {
        throw new BusinessException(400, '该处罚已到期，无需解除');
      }
      const revokeReason = String(reason ?? '').trim() || DEFAULT_REVOKE_REASON;
      const res = await manager.update(
        UserRestrictionEntity,
        { id, revokedAt: IsNull() },
        { revokedAt: now, revokedBy: operatorId, revokeReason: revokeReason.slice(0, 255) },
      );
      if (!res.affected) {
        throw new BusinessException(400, '该处罚状态已变化，请刷新后重试');
      }
      await manager.insert(SysNoticeEntity, this.buildRevokeNotice({ ...row, revokedAt: now, revokeReason }));
    });
    return ResultData.ok();
  }

  /**
   * 新增处罚弹窗的用户选择器：只返回可被处罚的纯注册会员（有 member 角色且没有任何其他角色）。
   * 管理账号（admin / common / editor 等）不出现在候选中，服务端 grantInTransaction 仍会二次校验。
   */
  async findMemberOptions(keyword?: string) {
    const qb = this.userRepo
      .createQueryBuilder('user')
      .select(['user.userId', 'user.userName', 'user.nickName'])
      .where('user.delFlag = :delFlag', { delFlag: '0' })
      .andWhere(
        "EXISTS (SELECT 1 FROM sys_user_role member_ur INNER JOIN sys_role member_r ON member_r.role_id = member_ur.role_id WHERE member_ur.user_id = user.userId AND member_r.role_key = :memberRole AND member_r.del_flag = '0')",
        { memberRole: MEMBER_ROLE_KEY },
      )
      .andWhere(
        "NOT EXISTS (SELECT 1 FROM sys_user_role other_ur INNER JOIN sys_role other_r ON other_r.role_id = other_ur.role_id WHERE other_ur.user_id = user.userId AND other_r.del_flag = '0' AND other_r.role_key <> :memberRoleOnly)",
        { memberRoleOnly: MEMBER_ROLE_KEY },
      );
    const kw = String(keyword ?? '').trim().slice(0, 50);
    if (kw) {
      qb.andWhere('(user.userName LIKE :memberKeyword OR user.nickName LIKE :memberKeyword)', { memberKeyword: `%${kw}%` });
    }
    qb.orderBy('user.userId', 'ASC').take(50);
    const list = await qb.getMany();
    return ResultData.ok(list.map((user) => ({ userId: user.userId, userName: user.userName, nickName: user.nickName })));
  }

  /**
   * 管理端处罚记录列表（分页 + 状态推导）
   */
  async findList(query: ListUserRestrictionDto) {
    const now = new Date();
    const qb = this.restrictionRepo.createQueryBuilder('restriction');
    qb.leftJoin(UserEntity, 'target', 'target.userId = restriction.userId');
    if (query.userId) qb.andWhere('restriction.userId = :userId', { userId: query.userId });
    if (query.type) qb.andWhere('restriction.type = :type', { type: query.type });
    if (query.source) qb.andWhere('restriction.source = :source', { source: query.source });
    applyLike(qb, 'target.nickName', query.nickName);
    applyLike(qb, 'target.userName', query.userName);
    const keyword = String(query.keyword ?? '').trim();
    if (keyword) {
      qb.andWhere('(target.nickName LIKE :keyword OR target.userName LIKE :keyword)', { keyword: `%${keyword}%` });
    }

    if (query.status === UserRestrictionStatusEnum.ACTIVE) {
      qb.andWhere('restriction.revokedAt IS NULL').andWhere('(restriction.endTime IS NULL OR restriction.endTime > :now)', { now });
    } else if (query.status === UserRestrictionStatusEnum.EXPIRED) {
      qb.andWhere('restriction.revokedAt IS NULL').andWhere('restriction.endTime IS NOT NULL').andWhere('restriction.endTime <= :now', { now });
    } else if (query.status === UserRestrictionStatusEnum.REVOKED) {
      qb.andWhere('restriction.revokedAt IS NOT NULL');
    }
    if (query.params?.beginTime && query.params?.endTime) {
      qb.andWhere('restriction.startTime BETWEEN :start AND :end', { start: query.params.beginTime, end: query.params.endTime });
    }
    qb.orderBy('restriction.createTime', 'DESC').addOrderBy('restriction.id', 'DESC');
    paginate(qb, query);
    const [rows, total] = await qb.getManyAndCount();

    const userIds = new Set<number>();
    for (const row of rows) {
      userIds.add(row.userId);
      if (row.grantedBy) userIds.add(row.grantedBy);
      if (row.revokedBy) userIds.add(row.revokedBy);
    }
    const users = userIds.size
      ? await this.userRepo.find({
          where: { userId: In([...userIds]) },
          select: [
            'userId',
            'nickName',
            'userName',
            'avatar',
            'signature',
            'email',
            'sex',
            'status',
            'stopReason',
            'remark',
            'createTime',
            'loginDate',
            'loginIp',
          ],
        })
      : [];
    const nameMap = new Map(users.map((user) => [user.userId, user]));
    // 被处罚用户当前实际生效的处罚（资料卡展示用；命中历史行时也能反映用户当前状态）
    const activeRestrictionMap = await this.getActiveMap(rows.map((row) => row.userId), now);
    const list: UserRestrictionAdminItem[] = rows.map((row) => {
      const target = nameMap.get(row.userId);
      const grantor = nameMap.get(row.grantedBy);
      const revoker = row.revokedBy ? nameMap.get(row.revokedBy) : null;
      return {
        ...this.toActive(row),
        userId: row.userId,
        userNickName: target?.nickName ?? null,
        userName: target?.userName ?? null,
        userInfo: target
          ? {
              userId: target.userId,
              userName: target.userName ?? null,
              nickName: target.nickName ?? null,
              avatar: target.avatar ?? null,
              signature: target.signature ?? null,
              email: target.email ?? null,
              sex: target.sex ?? null,
              status: target.status ?? null,
              stopReason: target.stopReason ?? null,
              remark: target.remark ?? null,
              createTime: this.toIso(target.createTime),
              loginDate: this.toIso(target.loginDate),
              loginIp: target.loginIp ?? null,
              activeRestriction: activeRestrictionMap.get(row.userId) ?? null,
            }
          : null,
        grantedBy: row.grantedBy,
        grantedByName: grantor?.nickName ?? grantor?.userName ?? null,
        source: row.source,
        sourceId: row.sourceId ?? null,
        status: this.deriveStatus(row, now),
        revokedAt: this.toIso(row.revokedAt),
        revokedBy: row.revokedBy ?? null,
        revokedByName: revoker?.nickName ?? revoker?.userName ?? null,
        revokeReason: row.revokeReason ?? null,
        createTime: this.toIso(row.createTime),
      };
    });
    return ResultData.ok({ list, total });
  }

  /** 供单测/外部判断状态 */
  deriveStatus(row: Pick<UserRestrictionEntity, 'revokedAt' | 'endTime'>, now: Date = new Date()): UserRestrictionStatusEnum {
    if (row.revokedAt) return UserRestrictionStatusEnum.REVOKED;
    if (this.isActive(row as UserRestrictionEntity, now)) return UserRestrictionStatusEnum.ACTIVE;
    return UserRestrictionStatusEnum.EXPIRED;
  }

  /** 序列化为共享的当前生效处罚形状（日期 ISO，永久 endTime=null） */
  toActive(row: UserRestrictionEntity): ActiveUserRestriction {
    return {
      id: row.id,
      type: row.type,
      reason: row.reason,
      startTime: this.toIso(row.startTime),
      endTime: this.toIso(row.endTime),
    };
  }

  /** 通知正文：明确写出处罚类型、原因、生效时间、解除时间、受限范围与仍可做的操作 */
  buildGrantNotice(row: UserRestrictionEntity): Partial<SysNoticeEntity> {
    const typeLabel = USER_RESTRICTION_TYPE_LABELS[row.type as UserRestrictionTypeEnum] || row.type;
    const endText = row.endTime ? this.formatTime(row.endTime) : '永久有效（需管理员解除）';
    const scope =
      row.type === UserRestrictionTypeEnum.MUTE
        ? '禁言期间，你不能发表评论或回复，也不能新建、编辑、发布文章或专栏，或提交文章审核、上架文章。点赞、关注、收藏、反馈、举报等操作不受影响；仍可撤回审核、下架或删除自己的内容。'
        : '禁评期间，你不能发表评论或回复。仍可正常发布和更新文章、专栏，点赞、关注、收藏、反馈、举报等操作不受影响。';
    return {
      noticeTitle: `你的账号已被${typeLabel}`,
      noticeType: RESTRICTION_NOTICE_TYPE,
      noticeContent: [
        `你的账号因以下原因被处以**${typeLabel}**：`,
        '',
        `- **处罚原因**：${this.sanitizeReason(row.reason)}`,
        `- **生效时间**：${this.formatTime(row.startTime)}`,
        `- **解除时间**：${endText}`,
        '',
        scope,
        '',
        '如有疑问，请联系管理员申诉。',
      ].join('\n'),
      userId: row.userId,
      status: StatusEnum.NORMAL,
      createBy: 'system',
    };
  }

  private buildRevokeNotice(row: UserRestrictionEntity): Partial<SysNoticeEntity> {
    const typeLabel = USER_RESTRICTION_TYPE_LABELS[row.type as UserRestrictionTypeEnum] || row.type;
    return {
      noticeTitle: '你的账号处罚已解除',
      noticeType: RESTRICTION_NOTICE_TYPE,
      noticeContent: [
        `你的账号**${typeLabel}**处罚已于 ${this.formatTime(row.revokedAt)} 解除，相关发言与发文权限已恢复。`,
        '',
        `- **原处罚原因**：${this.sanitizeReason(row.reason)}`,
        `- **解除说明**：${this.sanitizeReason(row.revokeReason || DEFAULT_REVOKE_REASON)}`,
        '',
        '请遵守社区规范，感谢你的理解与配合。',
      ].join('\n'),
      userId: row.userId,
      status: StatusEnum.NORMAL,
      createBy: 'system',
    };
  }

  private sanitizeReason(reason: string): string {
    return String(reason ?? '')
      .replace(/\r?\n/g, ' ')
      .trim();
  }

  private resolveEndTime(duration: string, rawEndTime: string | undefined, now: Date): Date | null {
    if (duration === UserRestrictionDurationEnum.PERMANENT) return null;
    if (duration === UserRestrictionDurationEnum.CUSTOM) {
      const parsed = rawEndTime ? new Date(rawEndTime) : null;
      if (!parsed || Number.isNaN(parsed.getTime())) {
        throw new BusinessException(400, '请选择合法的自定义截止时间');
      }
      if (parsed.getTime() <= now.getTime()) {
        throw new BusinessException(400, '自定义截止时间必须晚于当前时间');
      }
      return parsed;
    }
    const ms = USER_RESTRICTION_DURATION_MS[duration as keyof typeof USER_RESTRICTION_DURATION_MS];
    if (!ms) {
      throw new BusinessException(400, '处罚时长不合法');
    }
    return new Date(now.getTime() + ms);
  }

  private isActive(row: Pick<UserRestrictionEntity, 'revokedAt' | 'endTime'>, now: Date): boolean {
    if (row.revokedAt) return false;
    if (row.endTime === null || row.endTime === undefined) return true;
    return new Date(row.endTime).getTime() > now.getTime();
  }

  private pickEffective(rows: UserRestrictionEntity[], now: Date): UserRestrictionEntity | null {
    const active = rows.filter((row) => this.isActive(row, now));
    if (!active.length) return null;
    const weight = (type: string) => (type === UserRestrictionTypeEnum.MUTE ? 2 : type === UserRestrictionTypeEnum.COMMENT ? 1 : 0);
    return active.sort((a, b) => {
      const diff = weight(b.type) - weight(a.type);
      if (diff !== 0) return diff;
      const aEnd = a.endTime ? new Date(a.endTime).getTime() : Number.MAX_SAFE_INTEGER;
      const bEnd = b.endTime ? new Date(b.endTime).getTime() : Number.MAX_SAFE_INTEGER;
      return bEnd - aEnd;
    })[0];
  }

  private toIso(value: Date | string | null | undefined): string | null {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }

  /** 通知/错误提示统一展示北京时间，避免服务端容器 UTC 导致用户看到早 8 小时的时间 */
  private formatTime(value: Date | string | null | undefined): string {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
  }
}
