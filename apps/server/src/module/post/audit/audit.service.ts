import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Not, Repository } from 'typeorm';
import {
  ArticleSourceEnum,
  AuditAiStatusEnum,
  AuditChannelEnum,
  AuditRecordKindEnum,
  AuditRecordStatusEnum,
  AuditReviewActionEnum,
  AuditReviewAnnotationDecisionEnum,
  AuditStatusEnum,
  PublishStatusEnum,
} from '@nest-article/shared';
import type { AuditAiHit, AuditReviewAnnotation, AuditRuleCategory } from '@nest-article/shared';
import { ResultData } from 'src/common/utils/result';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { applyLike, assertValidGame, assertValidSubject, isContentManager, paginate } from 'src/common/query';
import { StatusEnum } from 'src/common/enum/index';
import { RedisService } from 'src/module/common/redis/redis.service';
import { UserEntity } from 'src/module/system/user/entities/sys-user.entity';
import { SysNoticeEntity } from 'src/module/system/notice/entities/notice.entity';
import { UserDto } from 'src/module/system/user/user.decorator';
import { PostArticleEntity } from '../article/entities/article.entity';
import { PostSubjectEntity } from '../subject/entities/subject.entity';
import { PostGameEntity } from '../game/entities/game.entity';
import { PostArticleAuditEntity } from './entities/audit.entity';
import { PostArticleAuditRuleEntity } from './entities/audit-rule.entity';
import { ListArticleAuditDto, ReviewArticleAuditDto, SubmitArticleAuditDto } from './dto/index';
import {
  AUDIT_NOTICE_TYPE,
  SCHEDULE_WINDOW_MESSAGE,
  computeContentHash,
  countContentImages,
  formatScheduleTime,
  isSchedulePending,
  isScheduleTimeInWindow,
  normalizeContent,
  normalizeNoticeArticleTitle,
  parseJsonColumn,
  revertArticleState,
} from './audit.util';
import { AiAuditConfigService } from './ai/ai-config.service';
import { UserRestrictionService } from 'src/module/system/restriction/user-restriction.service';
import { findArticleReportTakedowns } from '../report/report.service';
import type { ReportTakedownReason } from '../report/report.service';

/** 提交审核频控：每用户每小时上限（防反复提交/撤回刷模型调用；先占额后处理，与举报/反馈同口径） */
const MAX_AUDIT_SUBMITS_PER_HOUR = 10;
const AUDIT_SUBMIT_RATE_WINDOW_MS = 60 * 60 * 1000;
const AUDIT_SUBMIT_RATE_KEY_PREFIX = 'audit:submit:rate:';

/**
 * 提交限频计数：自增与补过期时间在同一段 Lua 里原子执行（Redis 单线程串行执行脚本，中间不会插入其它命令，
 * 也不会出现「自增成功、补过期没发出去」的中间态）
 * - 键没有过期时间（首次自增，或历史遗留的永不过期计数键）时补上窗口长度：固定窗口从第一次提交算起，
 *   之后的提交不续期
 * - 不用 RedisService.incr：它是先 INCR 再按返回值补 PEXPIRE 的两条命令，进程在两条之间崩溃 / 连接断开
 *   会留下永不过期的计数键，用户从此被永久限频（返回值不再是 1，之后也不会再补过期）
 */
const AUDIT_SUBMIT_RATE_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if redis.call('PTTL', KEYS[1]) < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return count
`;

/** 提交并发锁：同人同一时刻只处理一笔提交（防双击重复建文章），秒级过期兜底 */
const AUDIT_SUBMIT_LOCK_KEY_PREFIX = 'audit:submit:lock:';
const AUDIT_SUBMIT_LOCK_SECONDS = 5;

/** 管理角色直接发布/修改时自动通过记录的备注 */
const MANAGER_APPROVAL_REMARK = '管理角色直接发布';

/** 存量文章迁入记录的备注 */
const LEGACY_APPROVAL_REMARK = '存量文章，文章审核上线时直接视为已通过';

/** 存量回填每批处理的文章数 */
const BACKFILL_BATCH_SIZE = 200;

/** 审核详情里返回的同文章历史记录条数上限 */
const HISTORY_LIMIT = 20;

/**
 * 审核详情历史列表要取的列：与 toRecord 输出的键一一对应（不含正文，也不含输出里没有的 aiAttempts / aiStartedAt）
 * 历史一次最多取 HISTORY_LIMIT 条，正文是 longtext 且管理端历史列表不展示——不裁列会把 20 份全文读出来白丢；
 * toRecord 加输出字段时要同步补进来（单测对照历史行输出的键）
 */
const HISTORY_SELECT: Array<keyof PostArticleAuditEntity> = [
  'id',
  'articleId',
  'userId',
  'kind',
  'channel',
  'status',
  'title',
  'desc',
  'cover',
  'contentHash',
  'subjectId',
  'source',
  'scheduledPublishTime',
  'reviewUserId',
  'reviewTime',
  'reviewRemark',
  'reviewAnnotations',
  'aiStatus',
  'riskLevel',
  'riskTags',
  'aiReason',
  'aiHits',
  'aiModel',
  'aiRuleId',
  'aiTruncated',
  'aiError',
  'aiFinishedAt',
  'createTime',
  'finishTime',
];

/** AI 后台分析的触发入口（由 PostAuditAiWorker 注册；未启用 AI 时为空） */
export interface AuditAiRunner {
  kick(): void;
}

/**
 * 文章审核服务
 *
 * 一条审核记录 = 作者的一次提交（冻结内容快照），状态机：
 * 待审核 → 已通过 / 未通过 / 已撤回（三种终态不可逆）
 * - 提交：新文章直接建成「待发布」，草稿/已下架文章先写入内容，已发布文章只存修改稿（线上旧版不动）
 * - 通过：快照覆盖文章行并发布（首次发布写入发布时间）；已下架的文章保持下架——含审核期间被下架的修改稿，
 *   以及因举报下架后重新提交的（显式写回已下架，恢复发布须申诉）
 * - 驳回：无「要求修改」批注时理由必填，有批注时可直接以批注退回；修改稿驳回不动线上内容
 * - 人工结论全部走条件更新（status='0'）做乐观锁，与通知同事务落库（同举报/反馈处理口径）
 *
 * 文章表上的 audit_status 等四列是「最新审核结论」的缓存，随记录在同一事务里更新，
 * 事实以本表为准；对外内容恒等于最近一条通过记录的快照
 *
 * 定时发布（先审后时）：作者提交首发文章时可带 scheduledPublishTime（随记录冻结，仅限 8 小时后至 7 天内）；
 * 人工通过时尚未到点 → 文章转「待发布（定时）」由 PostArticleScheduleWorker 到点发布，
 * 已过点（审核晚了）→ 通过即发布。过审后的改时间 / 立即发布 / 取消定时见 PostArticleScheduleService
 */
@Injectable()
export class PostAuditService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PostAuditService.name);

  private aiRunner: AuditAiRunner | null = null;

  constructor(
    @InjectRepository(PostArticleAuditEntity)
    private readonly auditRepo: Repository<PostArticleAuditEntity>,
    @InjectRepository(PostArticleEntity)
    private readonly articleRepo: Repository<PostArticleEntity>,
    @InjectRepository(PostSubjectEntity)
    private readonly subjectRepo: Repository<PostSubjectEntity>,
    @InjectRepository(PostGameEntity)
    private readonly gameRepo: Repository<PostGameEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly redisService: RedisService,
    private readonly aiConfigService: AiAuditConfigService,
    private readonly restrictionService: UserRestrictionService,
  ) {}

  /**
   * 注册 AI 后台分析入口（PostAuditAiWorker 启动时调用）
   */
  registerAiRunner(runner: AuditAiRunner) {
    this.aiRunner = runner;
  }

  /**
   * AI 辅助审核是否可用：接口地址、密钥、模型三项齐全才算启用；未启用时新记录直接标「未启用」
   */
  isAiEnabled(): boolean {
    return this.aiConfigService.getSync().enabled;
  }

  /**
   * 服务启动时回填存量文章：放到后台执行，不阻塞启动——存量文章多时要分多批跑完，
   * 不能让服务为此晚开始监听；回填幂等可重入（中途停机下次启动接着跑），失败只记日志
   */
  async onApplicationBootstrap() {
    // 不 await：钩子立即返回，回填在后台跑完；拒绝在这里兜住，不会变成未处理的 Promise 拒绝
    void this.backfillLegacyApproved().catch((error) => {
      this.logger.error(`存量文章审核状态回填失败：${(error as Error)?.message}`, error as Error);
    });
  }

  /**
   * 作者提交审核（新建 / 草稿 / 已下架 / 已发布 四种入口合一）
   * - 新文章：直接建成「待发布 + 审核中」
   * - 草稿 / 已下架：内容写入文章行，状态置「待发布 + 审核中」
   * - 已发布：文章行不动（对外仍是旧版），只生成修改稿快照
   * - 定时发布：首发文章可带 scheduledPublishTime（随记录冻结，8 小时后至 7 天内），
   *   通过时未到点转「待发布（定时）」、已过点直接发布；已下架文章与修改稿不支持
   * 同一文章同时至多一条待审核记录：先锁文章行再查待审核，防并发提交产生两条
   * @param dto 提交内容
   * @param user 当前登录用户（作者）
   */
  async submit(dto: SubmitArticleAuditDto, user: UserDto) {
    const userId = user.userId ?? user.user?.userId;
    // 禁言不得提交新文章 / 修改稿审核：必须在限频自增与抢并发锁之前拦截，避免被拒也消耗配额
    await this.restrictionService.assertAllowed(userId, 'publish');
    const snapshot = normalizeContent(dto);
    if (!snapshot.title) {
      throw new BusinessException(400, '请先填写文章标题');
    }
    if (!snapshot.content) {
      throw new BusinessException(400, '请先填写文章内容');
    }
    // 定时发布时间先于限频自增校验：格式不合法在 DTO 层已拦，这里只看是否落在可选窗口内
    const scheduledAt = dto.scheduledPublishTime ? new Date(dto.scheduledPublishTime) : null;
    if (scheduledAt && !isScheduleTimeInWindow(scheduledAt)) {
      throw new BusinessException(400, SCHEDULE_WINDOW_MESSAGE);
    }

    const submitted = (await this.redisService
      .getClient()
      .eval(AUDIT_SUBMIT_RATE_SCRIPT, 1, `${AUDIT_SUBMIT_RATE_KEY_PREFIX}${userId}`, AUDIT_SUBMIT_RATE_WINDOW_MS)) as number;
    if (submitted > MAX_AUDIT_SUBMITS_PER_HOUR) {
      throw new BusinessException(429, `提交过于频繁，每小时最多提交 ${MAX_AUDIT_SUBMITS_PER_HOUR} 次审核`);
    }

    // 并发锁：抢不到直接拒绝（不等待），锁由秒级过期兜底，不依赖释放成功
    const lockKey = `${AUDIT_SUBMIT_LOCK_KEY_PREFIX}${userId}`;
    const locked = await this.redisService.getClient().set(lockKey, 1, 'EX', AUDIT_SUBMIT_LOCK_SECONDS, 'NX');
    if (!locked) {
      throw new BusinessException(429, '上一笔提交正在处理，请稍后再试');
    }

    try {
      const result = await this.auditRepo.manager.transaction(async (manager) => {
        const article = dto.articleId
          ? await manager.findOne(PostArticleEntity, {
              where: { id: dto.articleId, delFlag: '0' },
              lock: { mode: 'pessimistic_write' },
            })
          : null;
        if (dto.articleId && !article) {
          throw new BusinessException(500, '文章不存在');
        }
        if (article && article.userId !== userId) {
          throw new BusinessException(403, '只能提交自己的文章');
        }

        const pending = article
          ? await manager.findOne(PostArticleAuditEntity, {
              where: { articleId: article.id, status: AuditRecordStatusEnum.PENDING },
              select: ['id'],
            })
          : null;
        if (pending) {
          throw new BusinessException(500, '该文章已有审核中的提交，请先撤回');
        }
        // 定时发布中的文章：内容已过审并锁定，到点发出去的必须是过审的那份，要先取消定时才能重新提交
        if (isSchedulePending(article)) {
          throw new BusinessException(403, '定时发布中的文章不能重新提交，请先取消定时发布');
        }
        // 定时发布仅限首发：已发布文章的修改稿、已下架文章都不支持
        if (scheduledAt && article && (article.publishTime || article.publishStatus === PublishStatusEnum.OFFLINE)) {
          throw new BusinessException(400, '仅首发文章支持定时发布');
        }

        const isRevision = article?.publishStatus === PublishStatusEnum.PUBLISHED;
        if (isRevision && computeContentHash(article) === computeContentHash(snapshot)) {
          throw new BusinessException(500, '内容没有变化，无需提交审核；专栏归属可在创作者中心直接调整');
        }

        // 专栏归属以文章作者为准；未传专栏时沿用文章原专栏（新文章为未归类）
        const subjectId = dto.subjectId !== undefined ? dto.subjectId : article?.subjectId ?? 0;
        await assertValidSubject(this.subjectRepo, subjectId, article?.userId ?? userId, user);
        // 游戏关联不随审核快照冻结（全局目录、无归属语义）：提交即写入文章行，未传时沿用文章原关联
        const gameId = dto.gameId !== undefined ? dto.gameId : article?.gameId ?? 0;
        await assertValidGame(this.gameRepo, gameId);
        const source = dto.source ?? article?.source ?? ArticleSourceEnum.ORIGINAL;

        let articleId = article?.id;
        if (!article) {
          const created = await manager.save(
            PostArticleEntity,
            manager.create(PostArticleEntity, {
              title: snapshot.title,
              desc: snapshot.desc || null,
              content: snapshot.content,
              cover: snapshot.cover || null,
              subjectId,
              gameId,
              source,
              userId,
              publishStatus: PublishStatusEnum.PENDING,
              auditStatus: AuditStatusEnum.AUDITING,
              publishTime: null,
              likeNum: 0,
              readNum: 0,
              commentNum: 0,
              collectNum: 0,
            }),
          );
          articleId = created.id;
        } else if (!isRevision) {
          await manager.update(
            PostArticleEntity,
            { id: article.id },
            {
              title: snapshot.title,
              desc: snapshot.desc || null,
              content: snapshot.content,
              cover: snapshot.cover || null,
              subjectId,
              gameId,
              source,
              publishStatus: PublishStatusEnum.PENDING,
              auditStatus: AuditStatusEnum.AUDITING,
              // 定时时间只随审核记录走：文章行的 scheduled_publish_time 仅在「待发布（定时）」状态非空
              scheduledPublishTime: null,
            },
          );
        }

        const record = await manager.save(
          PostArticleAuditEntity,
          manager.create(PostArticleAuditEntity, {
            articleId,
            userId,
            kind: isRevision ? AuditRecordKindEnum.REVISION : AuditRecordKindEnum.FIRST,
            channel: AuditChannelEnum.MANUAL,
            status: AuditRecordStatusEnum.PENDING,
            title: snapshot.title,
            desc: snapshot.desc || null,
            content: snapshot.content,
            cover: snapshot.cover || null,
            contentHash: computeContentHash(snapshot),
            subjectId,
            source,
            scheduledPublishTime: scheduledAt,
            aiStatus: this.isAiEnabled() ? AuditAiStatusEnum.PENDING : AuditAiStatusEnum.DISABLED,
            aiTruncated: '0',
            aiAttempts: 0,
          }),
        );

        // 修改稿：文章行内容不动，只把审核结论缓存置为审核中；游戏关联不冻结，随提交直接生效
        if (isRevision) {
          await manager.update(PostArticleEntity, { id: articleId }, { auditStatus: AuditStatusEnum.AUDITING, gameId });
        }

        return { articleId, auditId: record.id };
      });

      this.logger.log(`用户 ${userId} 提交文章 ${result.articleId} 审核（记录 ${result.auditId}）`);
      // 提交后立即触发一次 AI 分析（不等下一轮轮询；未启用 AI 时为空操作）
      this.aiRunner?.kick();
      return ResultData.ok(result);
    } finally {
      await this.redisService
        .getClient()
        .del(lockKey)
        .catch(() => undefined);
    }
  }

  /**
   * 作者撤回待审核的提交
   * - 首次发布：文章回到提交前的非公开状态（从未发布过为草稿，否则为已下架）
   * - 修改稿：线上旧版不动，审核结论缓存恢复为已通过
   * @param auditId 审核记录 id
   * @param user 当前登录用户（须为提交人）
   */
  async withdraw(auditId: number, user: UserDto) {
    const userId = user.userId ?? user.user?.userId;

    return this.auditRepo.manager.transaction(async (manager) => {
      const record = await manager.findOne(PostArticleAuditEntity, { where: { id: auditId } });
      if (!record) {
        throw new BusinessException(500, '审核记录不存在');
      }
      if (record.userId !== userId) {
        throw new BusinessException(403, '无权操作此审核记录');
      }

      const res = await manager.update(
        PostArticleAuditEntity,
        { id: auditId, status: AuditRecordStatusEnum.PENDING },
        { status: AuditRecordStatusEnum.WITHDRAWN, finishTime: new Date() },
      );
      if (!res.affected) {
        throw new BusinessException(500, '该审核已结束，无法撤回');
      }

      const article = await manager.findOne(PostArticleEntity, { where: { id: record.articleId, delFlag: '0' } });
      if (article) {
        if (record.kind === AuditRecordKindEnum.REVISION) {
          // 修改稿：线上旧版继续在线（发布状态与文章内容都不动），审核结论缓存恢复为已通过
          await manager.update(
            PostArticleEntity,
            { id: article.id },
            { auditStatus: AuditStatusEnum.APPROVED, auditRemark: null },
          );
        } else {
          await manager.update(
            PostArticleEntity,
            { id: article.id },
            revertArticleState(article, { status: AuditStatusEnum.NOT_SUBMITTED }),
          );
        }
      }

      this.logger.log(`用户 ${userId} 撤回文章 ${record.articleId} 的审核记录 ${auditId}`);
      return ResultData.ok();
    });
  }

  /**
   * 人工审核（通过 / 驳回）
   * - 通过：快照（含专栏归属与来源）覆盖文章行；未下架的置为已发布并补首次发布时间，已下架的保持下架
   *   （含因举报下架后重新提交的：提交时文章行被置为待发布，这里写回已下架，通知说明恢复须申诉）；
   *   提交时选了定时且尚未到点的转「待发布（定时）」，已过点（审核晚了）的通过即发布
   * - 驳回：没有「要求修改」批注时理由必填；有「要求修改」批注时可直接以批注作为退回理由（总体理由可不再另写）；
   *   修改稿驳回不动线上内容，首次发布驳回回到提交前的非公开状态
   * - 逐条批注：记录有 AI 命中时每条必须标为 accept（要求修改）或 ignore（忽略）；有 accept 时整体只能驳回。
   *   审核人确认后的批注随审核记录落库：管理端回查看完整处理结果，作者端只在驳回时拿到 accept 的条目
   * - 结论与作者通知同事务落库；条件更新（status='0'）保证并发审核只有一方生效
   * - 通过时文章行的更新同样带状态条件（未删除 + 读取时的发布状态）：读取后被并发下架 / 删除则回滚报错，
   *   不把已下架的文章写回已发布，重试时按最新状态走「保持下架」
   * @param dto 审核动作与理由
   * @param reviewerUserId 审核人 userId
   */
  async review(dto: ReviewArticleAuditDto, reviewerUserId: number) {
    const approve = dto.action === AuditReviewActionEnum.APPROVE;
    const remark = dto.remark?.trim() || '';
    const annotationInputs = Array.isArray(dto.annotations) ? dto.annotations : [];
    const hasAcceptedInput = annotationInputs.some((item) => item?.decision === AuditReviewAnnotationDecisionEnum.ACCEPT);
    if (!approve && !remark && !hasAcceptedInput) {
      throw new BusinessException(500, '请填写驳回理由');
    }

    return this.auditRepo.manager.transaction(async (manager) => {
      const record = await manager.findOne(PostArticleAuditEntity, { where: { id: dto.auditId } });
      if (!record) {
        throw new BusinessException(500, '审核记录不存在');
      }
      const article = await manager.findOne(PostArticleEntity, { where: { id: record.articleId, delFlag: '0' } });
      if (!article) {
        throw new BusinessException(500, '文章已删除，无法审核');
      }

      // AI 只审文字：正文含图片时，通过前必须由审核人确认已人工看过图片（前端有勾选框，这里防绕过接口直接调）
      const imageCount = countContentImages(record.content);
      if (approve && imageCount > 0 && dto.imagesReviewed !== true) {
        throw new BusinessException(400, `正文含 ${imageCount} 张图片，AI 不审核图片内容，请人工查看图片后再通过`);
      }

      // 只有 AI 结论完成时 aiHits 才是本次有效命中（重新分析中可能残留上一次的命中，不作为本次审核依据）
      const hits: AuditAiHit[] = record.aiStatus === AuditAiStatusEnum.DONE && Array.isArray(record.aiHits) ? record.aiHits : [];
      let reviewAnnotations: AuditReviewAnnotation[] | null = null;
      let acceptedCount = 0;
      if (hits.length) {
        if (annotationInputs.length !== hits.length) {
          throw new BusinessException(400, '请先逐条处理全部 AI 批注（要求修改或忽略）再提交审核结论');
        }
        // 分类展示名以分析时所用规则版本为准；规则版本取不到时退回分类 key
        const rule = record.aiRuleId
          ? await manager.findOne(PostArticleAuditRuleEntity, { where: { id: record.aiRuleId } })
          : null;
        const categories: AuditRuleCategory[] = parseJsonColumn<AuditRuleCategory[] | null>(rule?.categories, null) || [];
        const seen = new Set<number>();
        const collected: AuditReviewAnnotation[] = [];
        for (const input of annotationInputs) {
          const index = input?.hitIndex;
          if (!Number.isInteger(index) || index < 0 || index >= hits.length || seen.has(index)) {
            throw new BusinessException(400, 'AI 批注处理结果与当前记录不一致，请刷新后重试');
          }
          if (input.decision !== AuditReviewAnnotationDecisionEnum.ACCEPT && input.decision !== AuditReviewAnnotationDecisionEnum.IGNORE) {
            throw new BusinessException(400, 'AI 批注处理结果不合法');
          }
          seen.add(index);
          const hit = hits[index];
          const inputNote = typeof input.note === 'string' ? input.note.trim() : '';
          const note = Array.from(inputNote || hit.note || '').slice(0, 200).join('');
          collected.push({
            hitIndex: index,
            decision: input.decision,
            tag: hit.tag,
            label: categories.find((item) => item?.key === hit.tag)?.name || hit.tag,
            excerpt: hit.excerpt,
            note,
          });
        }
        collected.sort((a, b) => a.hitIndex - b.hitIndex);
        reviewAnnotations = collected;
        acceptedCount = collected.filter((item) => item.decision === AuditReviewAnnotationDecisionEnum.ACCEPT).length;
        if (approve && acceptedCount > 0) {
          throw new BusinessException(400, `有 ${acceptedCount} 条批注标记为「要求修改」，请驳回并退回作者修改`);
        }
      } else {
        if (annotationInputs.length) {
          throw new BusinessException(400, '当前审核记录没有需要处理的 AI 批注');
        }
      }
      // 无可反馈的「要求修改」批注时，驳回理由必填（有批注时可直接以批注退回，无需另写理由）
      if (!approve && !remark && acceptedCount === 0) {
        throw new BusinessException(500, '请填写驳回理由');
      }

      const now = new Date();
      const articleRemark = remark || null;
      const res = await manager.update(
        PostArticleAuditEntity,
        { id: record.id, status: AuditRecordStatusEnum.PENDING },
        {
          status: approve ? AuditRecordStatusEnum.APPROVED : AuditRecordStatusEnum.REJECTED,
          reviewUserId: reviewerUserId,
          reviewTime: now,
          reviewRemark: articleRemark,
          reviewAnnotations,
          finishTime: now,
        },
      );
      if (!res.affected) {
        throw new BusinessException(500, '该审核已处理，请刷新后查看');
      }

      const isRevision = record.kind === AuditRecordKindEnum.REVISION;
      const conclusion = { auditUserId: reviewerUserId, auditTime: now };
      // 通过时保持下架的文章都只更新内容，不借审核通过重新上线：
      // - 审核期间被下架的修改稿（作者自行下架 / 举报处置下架）：线上旧版已被下架，发布状态写回现值
      // - 因举报下架后作者重新提交的：提交时文章行已被置为「待发布」，这里显式写回已下架——
      //   不写回就会按首次发布直接上线（举报拦截原本只在作者自行重新上架的入口上）
      // 从未发布的草稿、作者自愿下架后的重新提交不受影响，照常通过即上线
      const staysOffline = article.publishStatus === PublishStatusEnum.OFFLINE;
      // 只对当前未在线的文章判定：在线文章（如举报处理后已被管理员恢复）留有成立下架的举报也维持在线
      const takenDownByReport =
        approve &&
        article.publishStatus !== PublishStatusEnum.PUBLISHED &&
        (await findArticleReportTakedowns(manager, [article.id])).has(article.id);

      // 定时发布：通过时尚未到点 → 转待发布（定时），由后台任务到点发布；已过点（审核晚了）→ 立即发布。
      // 保持下架的（审核期间被下架 / 因举报下架后重新提交）不转定时：这类文章本就不支持定时，这里防御性排除
      const scheduledAt = record.scheduledPublishTime ? new Date(record.scheduledPublishTime) : null;
      const toSchedule = !!scheduledAt && scheduledAt.getTime() > now.getTime() && !staysOffline && !takenDownByReport;

      if (approve) {
        // 状态条件带上读取时的发布状态：读取后文章被并发下架（举报处置 / 管理员流转）或删除时 affected=0，
        // 整个事务回滚（审核记录仍是待审核），不会把已下架的文章按过期的读取值写回已发布；审核人刷新后重试即可，
        // 重试时读到的是已下架，走上面「保持下架」的分支
        const approved = await manager.update(
          PostArticleEntity,
          { id: article.id, delFlag: '0', publishStatus: article.publishStatus },
          {
            title: record.title,
            desc: record.desc,
            content: record.content,
            cover: record.cover,
            subjectId: record.subjectId ?? article.subjectId,
            source: record.source ?? article.source,
            // 保持下架时显式写回（不依赖行上的现值）；定时提交且尚未到点的转「待发布（定时）」；其余置为已发布并补首次发布时间
            ...(staysOffline || takenDownByReport
              ? { publishStatus: PublishStatusEnum.OFFLINE }
              : toSchedule
                ? { publishStatus: PublishStatusEnum.PENDING, scheduledPublishTime: scheduledAt }
                : { publishStatus: PublishStatusEnum.PUBLISHED, ...(article.publishTime ? {} : { publishTime: now }) }),
            ...conclusion,
            auditStatus: AuditStatusEnum.APPROVED,
            auditRemark: null,
          },
        );
        if (!approved.affected) {
          throw new BusinessException(500, '文章状态已变化，请刷新后重试');
        }
      } else if (isRevision) {
        await manager.update(PostArticleEntity, { id: article.id }, { ...conclusion, auditStatus: AuditStatusEnum.REJECTED, auditRemark: articleRemark });
      } else {
        await manager.update(
          PostArticleEntity,
          { id: article.id },
          revertArticleState(article, { ...conclusion, status: AuditStatusEnum.REJECTED, auditRemark: articleRemark }),
        );
      }

      await manager.insert(SysNoticeEntity, {
        ...this.buildResultNotice(record, article, approve, staysOffline, remark, acceptedCount, takenDownByReport, toSchedule ? scheduledAt : null),
        noticeType: AUDIT_NOTICE_TYPE,
        userId: record.userId,
        status: StatusEnum.NORMAL,
        createBy: 'system',
      });

      this.logger.log(`审核记录 ${record.id} 处理完成：${approve ? '通过' : '驳回'}，处理人 ${reviewerUserId}`);
      return ResultData.ok();
    });
  }

  /**
   * 审核队列（管理端）
   * 不传 status 默认只看待审核：AI 风险等级降序（未出结论的排最后）、同等级按提交时间升序（先来先审）；
   * 指定其它状态按提交时间倒序
   * @param query 查询参数
   */
  async findList(query: ListArticleAuditDto) {
    const status = query.status || AuditRecordStatusEnum.PENDING;
    const entity = this.auditRepo.createQueryBuilder('audit');
    entity
      .select([
        'audit.id',
        'audit.articleId',
        'audit.userId',
        'audit.kind',
        'audit.channel',
        'audit.status',
        'audit.title',
        'audit.desc',
        'audit.cover',
        // 定时提交的冻结时间：队列行据此区分「通过即发布」与「通过后转待发布（定时）」
        'audit.scheduledPublishTime',
        'audit.reviewUserId',
        'audit.reviewTime',
        'audit.reviewRemark',
        'audit.aiStatus',
        'audit.riskLevel',
        'audit.riskTags',
        'audit.aiReason',
        'audit.aiModel',
        'audit.aiRuleId',
        'audit.aiTruncated',
        'audit.aiError',
        'audit.aiFinishedAt',
        'audit.createTime',
        'audit.finishTime',
      ])
      .leftJoin(UserEntity, 'author', 'author.userId = audit.userId')
      .leftJoin(UserEntity, 'reviewer', 'reviewer.userId = audit.reviewUserId')
      .leftJoin(PostArticleEntity, 'article', 'article.id = audit.articleId')
      .addSelect(['author.nickName', 'reviewer.nickName', 'article.publishStatus', 'article.delFlag'])
      .where('audit.channel = :channel', { channel: AuditChannelEnum.MANUAL });

    if (status !== 'all') {
      entity.andWhere('audit.status = :status', { status });
    }
    if (query.kind) {
      entity.andWhere('audit.kind = :kind', { kind: query.kind });
    }
    if (query.riskLevel === 'none') {
      entity.andWhere('audit.riskLevel IS NULL');
    } else if (query.riskLevel) {
      entity.andWhere('audit.riskLevel = :riskLevel', { riskLevel: query.riskLevel });
    }
    if (query.aiStatus) {
      entity.andWhere('audit.aiStatus = :aiStatus', { aiStatus: query.aiStatus });
    }
    // risk_tags 是 JSON 数组列，按成员精确匹配
    if (query.riskTag) {
      entity.andWhere('JSON_CONTAINS(audit.risk_tags, JSON_QUOTE(:riskTag))', { riskTag: query.riskTag });
    }
    applyLike(entity, 'audit.title', query.title);
    applyLike(entity, 'author.nickName', query.authorName);

    paginate(entity, query);

    if (status === AuditRecordStatusEnum.PENDING) {
      // MySQL 的 DESC 把 NULL 排在最后：未出结论的记录自然落到队列尾部
      entity.orderBy('audit.riskLevel', 'DESC').addOrderBy('audit.createTime', 'ASC').addOrderBy('audit.id', 'ASC');
    } else {
      entity.orderBy('audit.createTime', 'DESC').addOrderBy('audit.id', 'DESC');
    }

    const { raw, entities } = await entity.getRawAndEntities();
    const total = await entity.getCount();
    // raw 键格式为「别名_数据库列名」（如 author_nick_name，非驼峰属性名），与实体数组按下标一一对应；
    // 同口径参考 report.service.ts 的 row.report_reporter_id、like.service.ts 的 row.article_title
    const list = entities.map((record, index) => ({
      ...this.toRecord(record),
      authorName: raw[index]?.author_nick_name ?? null,
      reviewerName: raw[index]?.reviewer_nick_name ?? null,
      articlePublishStatus: raw[index]?.article_del_flag === '0' ? raw[index]?.article_publish_status : null,
      takenDownByReport: false,
    }));
    // 队列行回填「因举报下架」：这类文章通过审核也保持下架（恢复须申诉），管理端据此提示审核人
    const takenDown = await this.loadTakenDownByReport(entities.map((record, index) => ({ articleId: record.articleId, publishStatus: list[index].articlePublishStatus })));
    for (const row of list) {
      row.takenDownByReport = takenDown.has(row.articleId);
    }

    return ResultData.ok({ list, total });
  }

  /**
   * 审核详情（管理端）：记录全文 + 文章当前线上内容（修改稿对比用）+ 同文章历史 + AI 接入状态
   * @param auditId 审核记录 id
   */
  async findDetail(auditId: number) {
    const record = await this.auditRepo.findOne({ where: { id: auditId } });
    if (!record) {
      throw new BusinessException(500, '审核记录不存在');
    }

    const article = await this.articleRepo.findOne({
      where: { id: record.articleId },
      select: ['id', 'title', 'desc', 'content', 'cover', 'publishStatus', 'publishTime', 'delFlag'],
    });
    const live = article && article.delFlag === '0' ? article : null;

    const history = await this.auditRepo.find({
      where: { articleId: record.articleId, id: Not(auditId) },
      select: HISTORY_SELECT,
      order: { id: 'DESC' },
      take: HISTORY_LIMIT,
    });

    const names = await this.loadUserNames([
      record.userId,
      record.reviewUserId,
      ...history.map((item) => item.reviewUserId),
    ]);

    return ResultData.ok({
      record: {
        ...this.toRecord(record, true),
        authorName: names.get(record.userId) ?? null,
        reviewerName: record.reviewUserId ? (names.get(record.reviewUserId) ?? null) : null,
        articlePublishStatus: live?.publishStatus ?? null,
        imageCount: countContentImages(record.content),
        // 文章因举报下架：这条提交通过后也保持下架（恢复须申诉）
        takenDownByReport: (
          await this.loadTakenDownByReport([{ articleId: record.articleId, publishStatus: live?.publishStatus ?? null }])
        ).has(record.articleId),
      },
      live: live
        ? {
            title: live.title,
            desc: live.desc ?? null,
            content: live.content || '',
            cover: live.cover ?? null,
            publishStatus: live.publishStatus,
            publishTime: live.publishTime ?? null,
          }
        : null,
      history: history.map((item) => ({
        ...this.toRecord(item),
        reviewerName: item.reviewUserId ? (names.get(item.reviewUserId) ?? null) : null,
      })),
      aiEnabled: this.isAiEnabled(),
    });
  }

  /**
   * 作者视角的最近一条审核记录（编辑器载入用）
   * 返回该文章最近一次作者提交（含待审核 / 未通过 / 已撤回），从未提交过时 data 为 null；
   * 管理直发与存量迁入的自动通过记录不算作者提交，不返回
   * @param articleId 文章 id
   * @param user 当前登录用户（须为作者或内容管理角色）
   */
  async findMyLatest(articleId: number, user: UserDto) {
    if (!Number.isInteger(articleId) || articleId <= 0) {
      throw new BusinessException(400, '文章ID不合法');
    }

    const article = await this.articleRepo.findOne({ where: { id: articleId, delFlag: '0' }, select: ['id', 'userId'] });
    if (!article) {
      throw new BusinessException(500, '文章不存在');
    }
    if (article.userId !== user.userId && !isContentManager(user)) {
      throw new BusinessException(403, '无权查看此文章的审核记录');
    }

    const record = await this.auditRepo.findOne({
      where: { articleId, channel: AuditChannelEnum.MANUAL },
      order: { id: 'DESC' },
    });
    if (!record) {
      return ResultData.ok(null);
    }

    return ResultData.ok({
      id: record.id,
      articleId: record.articleId,
      kind: record.kind,
      status: record.status,
      title: record.title,
      desc: record.desc ?? '',
      content: record.content || '',
      cover: record.cover ?? '',
      // 提交稿的专栏归属快照（可能与线上文章当前专栏不同：修改稿审核期间文章行仍是旧版）
      subjectId: record.subjectId ?? null,
      reviewRemark: record.reviewRemark ?? null,
      reviewTime: record.reviewTime ?? null,
      createTime: record.createTime,
      // 作者只看审核人确认「要求修改」的批注，且只在驳回时返回；忽略项与原始 AI 命中永不返回给作者
      feedbackAnnotations:
        record.status === AuditRecordStatusEnum.REJECTED
          ? (parseJsonColumn<AuditReviewAnnotation[] | null>(record.reviewAnnotations, null) || [])
              .filter((item) => item.decision === AuditReviewAnnotationDecisionEnum.ACCEPT)
              .map((item) => ({ tag: item.tag, label: item.label, excerpt: item.excerpt, note: item.note }))
          : [],
    });
  }

  /**
   * 重新 AI 分析（审核人手动触发：AI 失败，或换了规则版本想让新规则再跑一次）
   * 只对待审核、且当前不在分析中的记录生效；重置后立即触发一次分析
   * @param auditId 审核记录 id
   */
  async reanalyze(auditId: number) {
    const record = await this.auditRepo.findOne({ where: { id: auditId } });
    if (!record) {
      throw new BusinessException(500, '审核记录不存在');
    }
    if (record.status !== AuditRecordStatusEnum.PENDING) {
      throw new BusinessException(500, '该审核已结束，无需重新分析');
    }
    if (!this.isAiEnabled()) {
      throw new BusinessException(500, 'AI 辅助审核未启用');
    }
    if (record.aiStatus === AuditAiStatusEnum.RUNNING) {
      throw new BusinessException(500, 'AI 正在分析中，请稍后刷新查看');
    }

    await this.auditRepo.update(
      { id: auditId },
      { aiStatus: AuditAiStatusEnum.PENDING, aiAttempts: 0, aiError: null, aiStartedAt: null },
    );
    this.aiRunner?.kick();
    return ResultData.ok();
  }

  /**
   * 待审核计数（工作台待办源）：只数作者提交走人工的记录
   */
  async countPending() {
    return this.auditRepo.count({ where: { status: AuditRecordStatusEnum.PENDING, channel: AuditChannelEnum.MANUAL } });
  }

  /**
   * 已处理计数（工作台已办 tab 徽标）：人工审核过的通过 / 未通过均计；
   * 管理直发的自动通过与存量迁入不是人工处理，不计
   */
  async countDone() {
    return this.auditRepo.count({
      where: { status: In([AuditRecordStatusEnum.APPROVED, AuditRecordStatusEnum.REJECTED]), channel: AuditChannelEnum.MANUAL },
    });
  }

  /**
   * 文章当前内容是否已有通过结论：最近一条通过记录的哈希与文章当前内容一致
   * 作者「已下架 → 重新上架」的放行依据（内容被改过就必须重新提交审核）
   * @param article 文章当前内容（可携带尚未落库的更新字段）
   */
  async isContentApproved(article: PostArticleEntity) {
    const approved = await this.auditRepo.findOne({
      where: { articleId: article.id, status: AuditRecordStatusEnum.APPROVED },
      order: { id: 'DESC' },
      select: ['id', 'contentHash'],
    });
    return !!approved && approved.contentHash === computeContentHash(article);
  }

  /**
   * 给定的文章里是否有待审核的记录
   * 文章更新（内容锁定）/ 删除前的判断
   * @param articleIds 文章 id 列表
   */
  async hasPendingAudit(articleIds: number[]) {
    const ids = [...new Set(articleIds)].filter(Boolean);
    if (!ids.length) {
      return false;
    }
    const pending = await this.auditRepo.findOne({
      where: { articleId: In(ids), status: AuditRecordStatusEnum.PENDING },
      select: ['id'],
    });
    return !!pending;
  }

  /**
   * 管理角色直接发布 / 直接修改内容时写一条自动通过的记录（与文章写入同事务）
   * 内容相对最近一条通过记录没有变化时不重复写（如只做上下架、原样保存）
   * @param manager 事务管理器
   * @param article 写入后的文章内容
   * @param kind 首次发布 / 修改已发布文章
   * @param operatorId 操作者 userId
   * @returns 是否新写了记录
   */
  async recordManagerApproval(manager: EntityManager, article: PostArticleEntity, kind: AuditRecordKindEnum, operatorId: number) {
    const contentHash = computeContentHash(article);
    const latest = await manager.findOne(PostArticleAuditEntity, {
      where: { articleId: article.id, status: AuditRecordStatusEnum.APPROVED },
      order: { id: 'DESC' },
      select: ['id', 'contentHash'],
    });
    if (latest?.contentHash === contentHash) {
      return false;
    }

    const now = new Date();
    const content = normalizeContent(article);
    await manager.insert(PostArticleAuditEntity, {
      articleId: article.id,
      userId: article.userId,
      kind,
      channel: AuditChannelEnum.MANAGER,
      status: AuditRecordStatusEnum.APPROVED,
      title: content.title,
      desc: content.desc || null,
      content: content.content,
      cover: content.cover || null,
      contentHash,
      subjectId: article.subjectId ?? 0,
      source: article.source ?? ArticleSourceEnum.ORIGINAL,
      reviewUserId: operatorId,
      reviewTime: now,
      reviewRemark: MANAGER_APPROVAL_REMARK,
      aiStatus: AuditAiStatusEnum.DISABLED,
      aiTruncated: '0',
      aiAttempts: 0,
      finishTime: now,
    });
    await manager.update(PostArticleEntity, { id: article.id }, { auditStatus: AuditStatusEnum.APPROVED, auditUserId: operatorId, auditTime: now, auditRemark: null });
    return true;
  }

  /**
   * 作者文章列表的审核状态回填：待审核记录 id + 已下架文章能否直接重新上架
   * 一次 IN 批查替代逐行查（消 N+1），就地写回行对象
   * @param list 文章行（须含 id / publishStatus 与内容字段）
   */
  async attachArticleAuditState<T extends PostArticleEntity>(list: T[]) {
    const articleIds = [...new Set(list.map((item) => item.id).filter(Boolean))];
    if (!articleIds.length) {
      return;
    }

    const [pendings, approveds] = await Promise.all([
      this.auditRepo.find({ where: { articleId: In(articleIds), status: AuditRecordStatusEnum.PENDING }, select: ['id', 'articleId'] }),
      // id 倒序后每篇文章取到的第一条即最近一条通过记录
      this.auditRepo.find({
        where: { articleId: In(articleIds), status: AuditRecordStatusEnum.APPROVED },
        order: { id: 'DESC' },
        select: ['id', 'articleId', 'contentHash'],
      }),
    ]);
    const pendingMap = new Map(pendings.map((item) => [item.articleId, item.id]));
    const approvedHash = new Map<number, string>();
    for (const item of approveds) {
      if (!approvedHash.has(item.articleId)) {
        approvedHash.set(item.articleId, item.contentHash);
      }
    }

    for (const article of list) {
      article.pendingAuditId = pendingMap.get(article.id) ?? null;
      article.canRepublish =
        article.publishStatus === PublishStatusEnum.OFFLINE && !pendingMap.has(article.id) && approvedHash.get(article.id) === computeContentHash(article);
    }
  }

  /**
   * 批量取用户昵称（作者 / 审核人），一次 IN 查询替代逐行查；空值 id 直接忽略
   * @param userIds 用户 id 列表（可含空值与重复）
   * @returns userId → nickName
   */
  private async loadUserNames(userIds: Array<number | null | undefined>) {
    const ids = [...new Set(userIds.filter((id): id is number => !!id))];
    const names = new Map<number, string>();
    if (!ids.length) {
      return names;
    }
    const users = await this.userRepo.find({ where: { userId: In(ids) }, select: ['userId', 'nickName'] });
    for (const user of users) {
      names.set(user.userId, user.nickName);
    }
    return names;
  }

  /**
   * 回填「因举报下架」标记（审核队列行与详情用，判定口径见 findArticleReportTakedowns）：
   * 只查当前未在线的文章——在线文章不会被审核通过改成下架，文章已删的也无从恢复；
   * 没有需要查的文章时不发查询
   * @param targets 文章 id 与当前发布状态的配对（发布状态为 null 表示文章已删）
   * @returns 因举报下架的文章 id 集合（值为下架原因）
   */
  private async loadTakenDownByReport(targets: Array<{ articleId: number; publishStatus: string | null }>): Promise<Map<number, ReportTakedownReason>> {
    const offlineArticleIds = targets.filter((item) => item.publishStatus && item.publishStatus !== PublishStatusEnum.PUBLISHED).map((item) => item.articleId);
    return findArticleReportTakedowns(this.auditRepo.manager, offlineArticleIds);
  }

  /**
   * 存量文章回填：已发布 / 已下架且没有任何通过记录的文章，各补一条「存量迁入、已通过」的记录
   * 不补基线的话，这些文章第一次下架再上架就会被当成「未审内容」拦下；
   * 幂等：写入前在事务内锁文章行并复核没有通过记录，多实例同时启动或重复执行都只写一条
   */
  private async backfillLegacyApproved() {
    let total = 0;
    for (;;) {
      const rows: Array<{ id: number | string }> = await this.articleRepo
        .createQueryBuilder('article')
        .leftJoin(PostArticleAuditEntity, 'approved', 'approved.articleId = article.id AND approved.status = :approved', {
          approved: AuditRecordStatusEnum.APPROVED,
        })
        .select('article.id', 'id')
        .where('article.delFlag = :delFlag', { delFlag: '0' })
        .andWhere('article.publishStatus IN (:...statuses)', { statuses: [PublishStatusEnum.PUBLISHED, PublishStatusEnum.OFFLINE] })
        .andWhere('approved.id IS NULL')
        .orderBy('article.id', 'ASC')
        .limit(BACKFILL_BATCH_SIZE)
        .getRawMany();
      if (!rows.length) {
        break;
      }

      const articleIds = rows.map((row) => Number(row.id));
      const now = new Date();
      // 幂等写入：候选查询（没有通过记录）与写入之间没有唯一约束兜底，多实例同时启动会各写一条。
      // 事务内先按 id 升序锁住这批文章行，再复核「确实没有通过记录」才补——后到的实例会等先到的提交，
      // 复核时已能看到对方写的通过记录而跳过；复核用锁定读（读最新已提交版本），不受本事务快照影响
      const backfilled = await this.auditRepo.manager.transaction(async (manager) => {
        const articles = await manager.find(PostArticleEntity, {
          where: { id: In(articleIds), delFlag: '0', publishStatus: In([PublishStatusEnum.PUBLISHED, PublishStatusEnum.OFFLINE]) },
          order: { id: 'ASC' },
          lock: { mode: 'pessimistic_write' },
        });
        if (!articles.length) {
          return [] as PostArticleEntity[];
        }
        const approved = await manager.find(PostArticleAuditEntity, {
          where: { articleId: In(articles.map((article) => article.id)), status: AuditRecordStatusEnum.APPROVED },
          select: ['articleId'],
          lock: { mode: 'pessimistic_write' },
        });
        const approvedArticleIds = new Set(approved.map((item) => item.articleId));
        // 候选查询后状态已变（被删除 / 流转）或已被别的实例补过的文章不再补
        const targets = articles.filter((article) => !approvedArticleIds.has(article.id));
        for (const article of targets) {
          const content = normalizeContent(article);
          await manager.insert(PostArticleAuditEntity, {
            articleId: article.id,
            userId: article.userId,
            kind: AuditRecordKindEnum.FIRST,
            channel: AuditChannelEnum.LEGACY,
            status: AuditRecordStatusEnum.APPROVED,
            title: content.title,
            desc: content.desc || null,
            content: content.content,
            cover: content.cover || null,
            contentHash: computeContentHash(article),
            subjectId: null,
            source: null,
            reviewRemark: LEGACY_APPROVAL_REMARK,
            aiStatus: AuditAiStatusEnum.DISABLED,
            aiTruncated: '0',
            aiAttempts: 0,
            finishTime: now,
          });
        }
        if (targets.length) {
          await manager.update(PostArticleEntity, { id: In(targets.map((article) => article.id)) }, { auditStatus: AuditStatusEnum.APPROVED });
        }
        return targets;
      });

      total += backfilled.length;
      if (rows.length < BACKFILL_BATCH_SIZE) {
        break;
      }
    }

    if (total) {
      this.logger.log(`存量文章审核状态回填完成：${total} 篇已发布/已下架文章视为已通过`);
    }
  }

  /**
   * 审核结果通知文案（Markdown 正文，通知详情页渲染）：
   * 标题带文章标题摘要（通知列表只显示标题，多篇时可区分），正文带理由或文章链接
   * @param takenDownByReport 通过时文章因举报下架而保持下架（与审核期间被下架的 staysOffline 文案不同：恢复须申诉，不能自行重新上架）
   * @param scheduledAt 非 null 表示文章转入「待发布（定时）」（通过时尚未到点的定时提交）
   */
  private buildResultNotice(
    record: PostArticleAuditEntity,
    article: PostArticleEntity,
    approve: boolean,
    staysOffline: boolean,
    remark: string,
    annotationCount = 0,
    takenDownByReport = false,
    scheduledAt: Date | null = null,
  ) {
    const articleName = normalizeNoticeArticleTitle(record.title);
    const articleLink = `[点击查看](/article/detail?id=${article.id})`;
    const title = `《${record.title}》`;

    if (approve && takenDownByReport) {
      return {
        noticeTitle: `你的文章《${articleName}》已通过审核，因举报下架保持下架`,
        noticeContent: `你的文章${title}已通过审核，内容已更新：${articleLink}。但文章因举报被下架，本次通过后仍保持下架、不会重新上线；如需恢复发布，请联系管理员申诉。`,
      };
    }
    if (approve && scheduledAt) {
      return {
        noticeTitle: `你的文章《${articleName}》已通过审核，将定时发布`,
        noticeContent: `你的文章${title}已通过审核，将按你设定的时间（${formatScheduleTime(scheduledAt)}）自动发布：${articleLink}`,
      };
    }
    if (approve && staysOffline) {
      return {
        noticeTitle: `你的文章《${articleName}》修改已通过审核`,
        noticeContent: `你的文章${title}的修改已通过审核并更新。文章当前处于已下架状态，如需对外展示请重新上架。`,
      };
    }
    if (approve && record.kind === AuditRecordKindEnum.REVISION) {
      return {
        noticeTitle: `你的文章《${articleName}》修改已通过审核`,
        noticeContent: `你的文章${title}的修改已通过审核，现已更新为最新内容：${articleLink}`,
      };
    }
    if (approve) {
      // 选了定时但审核在定时时间之后才通过：通过即发布，文案里说明原定时间已过
      const missedSchedule = record.scheduledPublishTime ? '原定的定时发布时间已过，审核通过后已立即发布。' : '';
      return {
        noticeTitle: `你的文章《${articleName}》已通过审核`,
        noticeContent: `你的文章${title}已通过审核并发布：${articleLink}${missedSchedule}`,
      };
    }
    const reasonBlock = remark ? `\n\n**原因：**\n\n${remark}` : '';
    const annotationHint = annotationCount > 0 ? `\n\n本次共有 ${annotationCount} 条「要求修改」批注，请进入编辑器打开该文章查看批注并逐条修改。` : '';
    if (record.kind === AuditRecordKindEnum.REVISION) {
      return {
        noticeTitle: `你的文章《${articleName}》修改未通过审核`,
        noticeContent: `你的文章${title}的修改未通过审核，当前对外展示的仍是原内容。${reasonBlock}${annotationHint}\n\n修改后可在创作者中心重新提交审核。`,
      };
    }
    return {
      noticeTitle: `你的文章《${articleName}》未通过审核`,
      noticeContent: `你的文章${title}未通过审核。${reasonBlock}${annotationHint}\n\n修改后可在创作者中心重新提交审核。`,
    };
  }

  /**
   * 审核记录的线格式映射（JSON 列统一解析；列表不取正文）
   * @param record 实体
   * @param withContent 是否带正文
   */
  private toRecord(record: PostArticleAuditEntity, withContent = false) {
    return {
      id: record.id,
      articleId: record.articleId,
      userId: record.userId,
      kind: record.kind,
      channel: record.channel,
      status: record.status,
      title: record.title,
      desc: record.desc ?? null,
      ...(withContent ? { content: record.content || '' } : {}),
      cover: record.cover ?? null,
      contentHash: record.contentHash,
      subjectId: record.subjectId ?? null,
      source: record.source ?? null,
      scheduledPublishTime: record.scheduledPublishTime ?? null,
      reviewUserId: record.reviewUserId ?? null,
      reviewTime: record.reviewTime ?? null,
      reviewRemark: record.reviewRemark ?? null,
      reviewAnnotations: parseJsonColumn<AuditReviewAnnotation[] | null>(record.reviewAnnotations, null),
      aiStatus: record.aiStatus,
      riskLevel: record.riskLevel ?? null,
      riskTags: parseJsonColumn<string[] | null>(record.riskTags, null),
      aiReason: record.aiReason ?? null,
      aiHits: parseJsonColumn(record.aiHits, null),
      aiModel: record.aiModel ?? null,
      aiRuleId: record.aiRuleId ?? null,
      aiTruncated: record.aiTruncated ?? '0',
      aiError: record.aiError ?? null,
      aiFinishedAt: record.aiFinishedAt ?? null,
      createTime: record.createTime,
      finishTime: record.finishTime ?? null,
    };
  }
}
