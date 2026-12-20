import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, LessThanOrEqual, MoreThan, Repository } from 'typeorm';
import { AuditStatusEnum, PublishStatusEnum, UserRestrictionTypeEnum } from '@nest-article/shared';
import { ResultData } from 'src/common/utils/result';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { StatusEnum } from 'src/common/enum/index';
import { SysNoticeEntity } from 'src/module/system/notice/entities/notice.entity';
import { UserDto } from 'src/module/system/user/user.decorator';
import { UserRestrictionService } from 'src/module/system/restriction/user-restriction.service';
import { PostArticleEntity } from '../article/entities/article.entity';
import { RescheduleArticleDto } from './dto/index';
import { AUDIT_NOTICE_TYPE, SCHEDULE_WINDOW_MESSAGE, formatScheduleTime, isSchedulePending, isScheduleTimeInWindow, normalizeNoticeArticleTitle, revertArticleState } from './audit.util';

/** 一轮最多发布的篇数：到点文章积压（如停机后重启）时分批消化 */
const PUBLISH_BATCH_SIZE = 100;

/**
 * 文章定时发布服务（先审后时的「时」）
 *
 * 文章处于「待发布（定时）」（publish_status=1 + audit_status=2 + scheduled_publish_time 非空，见 isSchedulePending）时：
 * - 后台任务 PostArticleScheduleWorker 每轮调 publishDue：把到点的文章置为已发布
 * - 作者可改时间 / 立即发布 / 取消定时；取消与撤回审核同一回退口径，回草稿后需重新提交审核
 * - 该状态下内容对作者锁定（PostArticleService.update / PostAuditService.submit 把关），到点发出去的恒为过审的那份
 *
 * 进入「已发布」统一走 publishScheduled：条件更新保证并发改时间 / 取消 / 删除 / 管理端流转时不会重复发或发错
 */
@Injectable()
export class PostArticleScheduleService {
  private readonly logger = new Logger(PostArticleScheduleService.name);

  constructor(
    @InjectRepository(PostArticleEntity)
    private readonly articleRepo: Repository<PostArticleEntity>,
    private readonly restrictionService: UserRestrictionService,
  ) {}

  /**
   * 作者修改定时发布时间（过审后、到点前）
   * 可选窗口与提交时相同（内容虽已过审，规则不做区分：窗口内更早的时间只能走立即发布）
   * @param dto 文章 id 与新的定时时间
   * @param user 当前登录用户（须为作者）
   */
  async reschedule(dto: RescheduleArticleDto, user: UserDto) {
    const userId = user.userId ?? user.user?.userId;
    const scheduledAt = new Date(dto.scheduledPublishTime);
    if (!isScheduleTimeInWindow(scheduledAt)) {
      throw new BusinessException(400, SCHEDULE_WINDOW_MESSAGE);
    }

    await this.articleRepo.manager.transaction(async (manager) => {
      const article = await this.lockScheduledArticle(manager, dto.id, userId);
      // 条件带上原定时时间：恰好在到点发布的同时改时间，以后提交的为准（后台任务的条件更新会落空）
      const res = await manager.update(PostArticleEntity, { id: article.id, scheduledPublishTime: article.scheduledPublishTime }, { scheduledPublishTime: scheduledAt });
      if (!res.affected) {
        throw new BusinessException(500, '文章状态已变化，请刷新后重试');
      }
    });

    this.logger.log(`用户 ${userId} 修改文章 ${dto.id} 的定时发布时间`);
    return ResultData.ok();
  }

  /**
   * 作者立即发布定时中的文章（内容已过审，无需再审）
   * 禁言期不能发布（与提交审核同口径）；自己操作不发通知
   * @param id 文章 id
   * @param user 当前登录用户（须为作者）
   */
  async publishNow(id: number, user: UserDto) {
    const userId = user.userId ?? user.user?.userId;
    await this.restrictionService.assertAllowed(userId, 'publish');

    await this.articleRepo.manager.transaction(async (manager) => {
      const article = await this.lockScheduledArticle(manager, id, userId);
      if (!(await this.publishScheduled(manager, article, new Date(), false))) {
        throw new BusinessException(500, '文章状态已变化，请刷新后重试');
      }
    });

    this.logger.log(`用户 ${userId} 立即发布定时中的文章 ${id}`);
    return ResultData.ok();
  }

  /**
   * 作者取消定时发布：文章回到草稿、审核结论缓存清空（与撤回审核同一回退口径），要发需重新提交审核
   * 禁言期同样可取消（止损型操作不拦）
   * @param id 文章 id
   * @param user 当前登录用户（须为作者）
   */
  async cancel(id: number, user: UserDto) {
    const userId = user.userId ?? user.user?.userId;

    await this.articleRepo.manager.transaction(async (manager) => {
      const article = await this.lockScheduledArticle(manager, id, userId);
      await manager.update(
        PostArticleEntity,
        { id: article.id },
        {
          ...revertArticleState(article, { status: AuditStatusEnum.NOT_SUBMITTED }),
          scheduledPublishTime: null,
        },
      );
    });

    this.logger.log(`用户 ${userId} 取消文章 ${id} 的定时发布`);
    return ResultData.ok();
  }

  /**
   * 发布所有到点的定时文章（后台任务每轮调用）
   * 查询条件即索引 idx_scheduled_publish_time 的范围扫描；停机期间到点的文章在重启后的首轮补发
   * @param now 基准时间（默认当前）
   * @returns 本轮实际发布的篇数
   */
  async publishDue(now: Date = new Date()): Promise<number> {
    let published = 0;
    let lastId = 0;
    // 用自增 id 游标消费完本轮所有到点行：禁言暂缓 / 单篇失败的行留在库里，但不能占住队首饿死后面的文章
    for (;;) {
      const due = await this.articleRepo.find({
        where: {
          id: MoreThan(lastId),
          delFlag: '0',
          publishStatus: PublishStatusEnum.PENDING,
          auditStatus: AuditStatusEnum.APPROVED,
          scheduledPublishTime: LessThanOrEqual(now),
        },
        select: ['id', 'userId', 'title', 'scheduledPublishTime'],
        order: { id: 'ASC' },
        take: PUBLISH_BATCH_SIZE,
      });
      if (!due.length) break;
      lastId = due[due.length - 1].id;
      // 本批作者一次批查当前生效处罚（原为逐篇查询）：只有禁言拦截，禁评不影响发文
      const activeRestrictions = await this.restrictionService.getActiveMap(
        [...new Set(due.map((article) => article.userId))],
        now,
      );
      for (const article of due) {
        try {
          // 到点时作者处于禁言期：不发布、留在待发布，禁言结束后的下一轮自动补发
          if (activeRestrictions.get(article.userId)?.type === UserRestrictionTypeEnum.MUTE) {
            continue;
          }
          const done = await this.articleRepo.manager.transaction((manager) => this.publishScheduled(manager, article, now, true));
          if (done) {
            published += 1;
          }
        } catch (error) {
          // 单篇失败不影响同批其余文章：状态未变，下一轮仍会命中重试
          this.logger.error(`定时发布文章 ${article.id} 失败：${(error as Error)?.message}`, (error as Error)?.stack);
        }
      }
      if (due.length < PUBLISH_BATCH_SIZE) break;
    }
    return published;
  }

  /**
   * 事务内锁定并校验一篇定时发布中的文章：锁行使其与后台任务的到点发布互斥（后到的一方条件更新落空），
   * 须为本人文章且处于「待发布（定时）」
   * @param manager 事务管理器
   * @param id 文章 id
   * @param userId 操作人 userId
   */
  private async lockScheduledArticle(manager: EntityManager, id: number, userId: number): Promise<PostArticleEntity> {
    const article = await manager.findOne(PostArticleEntity, {
      where: { id, delFlag: '0' },
      lock: { mode: 'pessimistic_write' },
    });
    if (!article) {
      throw new BusinessException(500, '文章不存在');
    }
    if (article.userId !== userId) {
      throw new BusinessException(403, '只能操作自己的文章');
    }
    if (!isSchedulePending(article)) {
      throw new BusinessException(500, '文章不在定时发布中，请刷新后重试');
    }
    return article;
  }

  /**
   * 把一篇定时中的文章置为已发布（进入「已发布」的统一出口，通用更新端点不放行作者自行发布）
   * 条件带上「仍是定时待发布 + 从未发布过 + 定时时间未变」：读到的文章若已被并发改时间 / 取消 / 删除 / 发布，
   * affected=0 直接放弃，不会发出一篇状态已经变了的文章。发布时间落实际发布时刻
   * @param manager 事务管理器
   * @param article 读到的定时文章（至少含 id / userId / title / scheduledPublishTime）
   * @param now 发布时刻
   * @param notify 是否给作者发到点通知（后台任务发，作者自己点的立即发布不发）
   * @returns 是否本次调用完成了发布
   */
  private async publishScheduled(manager: EntityManager, article: Pick<PostArticleEntity, 'id' | 'userId' | 'title' | 'scheduledPublishTime'>, now: Date, notify: boolean): Promise<boolean> {
    const res = await manager.update(
      PostArticleEntity,
      {
        id: article.id,
        publishStatus: PublishStatusEnum.PENDING,
        auditStatus: AuditStatusEnum.APPROVED,
        publishTime: IsNull(),
        delFlag: '0',
        scheduledPublishTime: article.scheduledPublishTime,
      },
      { publishStatus: PublishStatusEnum.PUBLISHED, publishTime: now, scheduledPublishTime: null },
    );
    if (!res.affected) {
      return false;
    }
    if (notify) {
      // 通知写入失败随事务回滚（文章留在待发布，下一轮重试），不留「已发布但没通知」以外的中间态
      await manager.insert(SysNoticeEntity, {
        noticeTitle: `你的文章《${normalizeNoticeArticleTitle(article.title)}》已定时发布`,
        noticeContent: `你的文章《${article.title}》已按定时设置（${formatScheduleTime(article.scheduledPublishTime)}）自动发布：[点击查看](/article/detail?id=${article.id})`,
        noticeType: AUDIT_NOTICE_TYPE,
        userId: article.userId,
        status: StatusEnum.NORMAL,
        createBy: 'system',
      });
    }
    return true;
  }
}
