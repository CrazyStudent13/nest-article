import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { AUDIT_RISK_LEVEL_LABELS, AuditAiStatusEnum, AuditRecordStatusEnum, AuditRiskLevelEnum } from '@nest-article/shared';
import type { AuditAiVerdict } from '@nest-article/shared';
import { PostAuditRuleService } from '../audit-rule.service';
import { PostAuditService } from '../audit.service';
import { PostArticleAuditEntity } from '../entities/audit.entity';
import { PostAuditAiAnalyzer } from './audit-ai.analyzer';
import { AiAuditConfigService } from './ai-config.service';

/** 同一条记录最多分析的次数（含被回收的卡死与重启中断）：用完仍没有结论就标「失败」，由审核人手动重新分析 */
export const MAX_AI_ATTEMPTS = 2;

/** 「分析中」超过该时长（毫秒）仍无结果视为卡死：单次请求的超时远小于它，多半是进程被杀或结论写入中断 */
export const STUCK_RUNNING_MS = 5 * 60 * 1000;

/** 一轮内最多处理的记录数：队列有积压时分几轮消化，避免单轮长时间占着单飞标志 */
const MAX_RECORDS_PER_RUN = 10;

/** 抢占失败（被别的进程抢走）时最多换下一条重试的次数 */
const MAX_CLAIM_ATTEMPTS = 3;

/** 轮询间隔的兜底值与下限（毫秒）：配置缺失或过小时使用，过小会频繁打库 */
const DEFAULT_POLL_MS = 15000;
const MIN_POLL_MS = 1000;

/** ai_error 列长 500，留一点余量 */
const AI_ERROR_MAX_CHARS = 480;

/** 收尾时写进 ai_error 的说明 */
const INTERRUPTED_BY_RESTART = '服务重启时分析被中断';
const INTERRUPTED_STUCK = '分析中断（超过 5 分钟没有结果）';
const SKIPPED_REVIEWED = '审核已办结，未进行 AI 分析';

/**
 * 文章 AI 风险分析的后台任务
 * 每轮：回收卡死的记录 → 逐条「条件更新抢占 → 取当前生效规则 → 调模型 → 校验 → 写回结论」，直到队列为空或达到单轮上限
 * - 结论只是给审核人的参考：任何情况下都只在记录仍是「待审核」时写 AI 字段，从不改动审核记录的状态
 * - 抢占与写回都走条件更新，多进程同时轮询也不会重复写同一条结论
 * - 单飞标志保证同一时刻只有一轮在跑；提交 / 重新分析会通过 PostAuditService.registerAiRunner 注册的入口即时触发一轮
 * - 日志与 ai_error 只记记录 id、结论摘要和失败原因，不输出正文内容
 */
@Injectable()
export class PostAuditAiWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PostAuditAiWorker.name);
  private timer?: NodeJS.Timeout;
  /** 当前定时器在用的轮询间隔：每轮 tick 与配置里的 poll_ms 比对，变了就重建定时器 */
  private timerPollMs = DEFAULT_POLL_MS;
  /** 单飞标志：上一轮没跑完时，定时器触发与提交后的即时触发都直接跳过 */
  private running = false;
  /** 关闭中：在跑的一轮处理完手头这条就收尾 */
  private stopping = false;

  constructor(
    @InjectRepository(PostArticleAuditEntity)
    private readonly auditRepo: Repository<PostArticleAuditEntity>,
    private readonly auditService: PostAuditService,
    private readonly ruleService: PostAuditRuleService,
    private readonly analyzer: PostAuditAiAnalyzer,
    private readonly aiConfigService: AiAuditConfigService,
  ) {}

  /**
   * 启用状态来自管理端「AI 接入」里保存的数据库配置：
   * 定时器始终启动（未启用时每轮直接跳过），这样在管理端保存配置后最多一个轮询周期内自动开始分析，不用重启。
   */
  onApplicationBootstrap() {
    this.auditService.registerAiRunner({ kick: () => void this.runOnce() });
    this.schedule(this.getPollInterval());
    if (!this.auditService.isAiEnabled()) {
      // 新记录由提交接口直接标「未启用」；这里只等管理端保存配置后自动接手
      this.logger.log(`AI 辅助审核未启用（可在管理端「AI 接入」里配置），已起轮询等待启用（间隔 ${this.timerPollMs}ms）`);
      return;
    }
    this.logger.log(`AI 辅助审核后台任务已启动，轮询间隔 ${this.timerPollMs}ms`);
    // 启动即处理：先把上个进程遗留的「分析中」记录回收为「排队」，再跑第一轮（不等首个轮询周期）
    void this.runOnce(true);
  }

  /** 定时轮询：先刷新数据库配置（管理端保存后热生效），未启用时 runOnce 会直接返回 */
  private async tick() {
    try {
      await this.aiConfigService.refresh();
    } catch {
      // 刷新失败回退内存里的旧配置，不阻塞本轮
    }
    this.rescheduleIfPollIntervalChanged();
    await this.runOnce();
  }

  onApplicationShutdown() {
    this.stopping = true;
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  /** 按给定间隔起定时器；重复调用先清掉旧定时器，保证同一时刻只有一个 */
  private schedule(pollMs: number): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    this.timer = setInterval(() => void this.tick(), pollMs);
    this.timerPollMs = pollMs;
  }

  /**
   * 轮询间隔热生效：管理端改了 poll_ms 后，下一轮 tick 发现配置的间隔与定时器正在用的不同，就按新间隔重建定时器
   * （新周期从这一轮起算）；间隔没变不动定时器，关闭过程中不再重建
   */
  private rescheduleIfPollIntervalChanged(): void {
    if (!this.timer || this.stopping) {
      return;
    }
    const pollMs = this.getPollInterval();
    if (pollMs === this.timerPollMs) {
      return;
    }
    this.schedule(pollMs);
    this.logger.log(`AI 审核后台任务轮询间隔调整为 ${pollMs}ms`);
  }

  /**
   * 跑一轮：回收卡死的记录 → 收尾已办结的排队记录 → 逐条抢占并处理
   * 异常全部吞在轮内（只记日志），保证定时器触发与提交后的即时触发都不会产生未处理的 rejection
   * @param startup 是否为进程启动时的第一轮：此时不存在正在进行的分析，「分析中」的记录一律回收
   */
  private async runOnce(startup = false) {
    if (this.running || this.stopping) {
      return;
    }
    if (!this.auditService.isAiEnabled()) {
      return;
    }
    this.running = true;
    try {
      await this.recoverInterrupted(startup ? null : new Date(Date.now() - STUCK_RUNNING_MS));
      await this.closeReviewedQueued();
      for (let count = 0; count < MAX_RECORDS_PER_RUN && !this.stopping; count++) {
        const record = await this.claimOne();
        if (!record) {
          break;
        }
        await this.process(record);
      }
    } catch (error) {
      this.logger.error(`AI 审核后台任务本轮执行异常：${this.errorMessage(error)}`, (error as Error)?.stack);
    } finally {
      this.running = false;
    }
  }

  /**
   * 回收「分析中」的记录：一次回收算一次尝试，尝试次数用完的直接标「失败」——保证卡死与反复重启不会无限重试。
   * 两条语句按 ai_attempts 是否还剩机会划分，互不重叠；startedBefore 为 null 时不限开始时间
   * @param startedBefore 只回收开始时间早于它的记录；null 表示全部（进程启动时）
   */
  private async recoverInterrupted(startedBefore: Date | null) {
    const note = startedBefore ? INTERRUPTED_STUCK : INTERRUPTED_BY_RESTART;
    const scope = startedBefore ? 'AND ai_started_at < ?' : '';
    const tail = startedBefore ? [startedBefore] : [];
    await this.auditRepo.query(
      `UPDATE post_article_audit SET ai_status = ?, ai_attempts = COALESCE(ai_attempts, 0) + 1, ai_error = ?, ai_finished_at = ?
       WHERE ai_status = ? AND COALESCE(ai_attempts, 0) >= ? ${scope}`,
      [AuditAiStatusEnum.FAILED, `${note}，已达重试上限`, new Date(), AuditAiStatusEnum.RUNNING, MAX_AI_ATTEMPTS - 1, ...tail],
    );
    await this.auditRepo.query(
      `UPDATE post_article_audit SET ai_status = ?, ai_attempts = COALESCE(ai_attempts, 0) + 1, ai_error = ?, ai_started_at = NULL
       WHERE ai_status = ? AND COALESCE(ai_attempts, 0) < ? ${scope}`,
      [AuditAiStatusEnum.PENDING, `${note}，已回收重试`, AuditAiStatusEnum.RUNNING, MAX_AI_ATTEMPTS - 1, ...tail],
    );
  }

  /**
   * 排队期间就被办结（通过 / 驳回 / 撤回）的记录：AI 不会再分析它，
   * 把「排队中」收尾成「失败 + 说明」，避免审核人看到一条永远在排队的记录
   */
  private async closeReviewedQueued() {
    await this.auditRepo.update(
      { aiStatus: AuditAiStatusEnum.PENDING, status: Not(AuditRecordStatusEnum.PENDING) },
      { aiStatus: AuditAiStatusEnum.FAILED, aiError: SKIPPED_REVIEWED, aiFinishedAt: new Date() },
    );
  }

  /**
   * 抢占一条排队中的待审核记录：条件更新（仍是「排队 + 待审核」）把它置为「分析中」并写开始时间，
   * 受影响行数为 0 说明已被别的进程抢走或审核人已办结，换下一条再试
   * 先查后更有两个进程取到同一条的可能，靠条件更新保证只有一方抢到
   */
  private async claimOne(): Promise<PostArticleAuditEntity | null> {
    // 每次现拼条件对象：TypeORM 处理 where 时可能就地改写它，不复用同一个引用
    const queue = () => ({ aiStatus: AuditAiStatusEnum.PENDING, status: AuditRecordStatusEnum.PENDING });
    for (let attempt = 0; attempt < MAX_CLAIM_ATTEMPTS; attempt++) {
      const candidate = await this.auditRepo.findOne({ where: queue(), order: { id: 'ASC' }, select: ['id'] });
      if (!candidate) {
        return null;
      }
      const claimed = await this.auditRepo.update({ id: candidate.id, ...queue() }, { aiStatus: AuditAiStatusEnum.RUNNING, aiStartedAt: new Date() });
      if (claimed.affected) {
        // 抢到后才整行读取：正文可能很长，没抢到就不白取一次
        return this.auditRepo.findOne({ where: { id: candidate.id } });
      }
    }
    return null;
  }

  /**
   * 处理一条已抢到的记录：取当前生效规则 → 调模型 → 校验 → 写回结论
   * 失败则记一次尝试：没到上限放回队列等下一轮，到了就标「失败」
   */
  private async process(record: PostArticleAuditEntity) {
    const startedAt = Date.now();
    try {
      const rule = await this.ruleService.findActiveRule();
      if (!rule) {
        throw new Error('没有生效的审核规则，无法分析');
      }
      const verdict = await this.analyzer.analyze(record, { id: rule.id, standards: rule.standards, categories: rule.categories });
      await this.saveVerdict(record, verdict);
      this.logger.log(
        `审核记录 ${record.id} AI 分析完成：${AUDIT_RISK_LEVEL_LABELS[verdict.riskLevel as AuditRiskLevelEnum]}，` +
          `命中 ${verdict.tags.length} 个分类，耗时 ${Date.now() - startedAt}ms`,
      );
    } catch (error) {
      await this.markFailure(record, error);
    }
  }

  /**
   * 写回结论：条件带上「仍是待审核 + 分析中」，审核人已经处理过的记录不再覆盖
   */
  private async saveVerdict(record: PostArticleAuditEntity, verdict: AuditAiVerdict) {
    const saved = await this.auditRepo.update(
      { id: record.id, status: AuditRecordStatusEnum.PENDING, aiStatus: AuditAiStatusEnum.RUNNING },
      {
        riskLevel: verdict.riskLevel,
        riskTags: verdict.tags,
        aiReason: verdict.reason,
        aiHits: verdict.hits,
        aiModel: verdict.model,
        aiRuleId: verdict.ruleId,
        aiTruncated: verdict.truncated ? '1' : '0',
        aiStatus: AuditAiStatusEnum.DONE,
        aiError: null,
        aiFinishedAt: new Date(),
      },
    );
    if (!saved.affected) {
      // 分析期间审核人已经办结：结论作废，并把残留的「分析中」收尾，不留一条永远在分析中的记录
      await this.auditRepo.update(
        { id: record.id, aiStatus: AuditAiStatusEnum.RUNNING, status: Not(AuditRecordStatusEnum.PENDING) },
        { aiStatus: AuditAiStatusEnum.FAILED, aiError: SKIPPED_REVIEWED, aiFinishedAt: new Date() },
      );
      this.logger.log(`审核记录 ${record.id} 在 AI 分析期间已办结，结论未写入`);
    }
  }

  /**
   * 记一次失败的尝试：条件带上「分析中」，记录若已被回收或办结收尾，就不覆盖它们写入的状态
   */
  private async markFailure(record: PostArticleAuditEntity, error: unknown) {
    const attempts = (Number(record.aiAttempts) || 0) + 1;
    const exhausted = attempts >= MAX_AI_ATTEMPTS;
    this.logger.warn(`审核记录 ${record.id} AI 分析失败（第 ${attempts} 次）：${this.errorMessage(error)}`);
    try {
      await this.auditRepo.update(
        { id: record.id, aiStatus: AuditAiStatusEnum.RUNNING },
        exhausted
          ? { aiStatus: AuditAiStatusEnum.FAILED, aiAttempts: attempts, aiError: this.errorMessage(error), aiFinishedAt: new Date() }
          : { aiStatus: AuditAiStatusEnum.PENDING, aiAttempts: attempts, aiError: this.errorMessage(error), aiStartedAt: null },
      );
    } catch (dbError) {
      // 写不进去时记录仍是「分析中」，到时间会被卡死回收兜住
      this.logger.error(`审核记录 ${record.id} 写入 AI 失败状态时出错：${this.errorMessage(dbError)}`);
    }
  }

  /** 轮询间隔：配置缺失或小于下限时用默认值 */
  private getPollInterval(): number {
    const pollMs = this.aiConfigService.getSync().pollMs;
    return Number.isFinite(pollMs) && pollMs >= MIN_POLL_MS ? pollMs : DEFAULT_POLL_MS;
  }

  /** 失败原因：取 error 的 message，压成单行并截到 ai_error 列长以内 */
  private errorMessage(error: unknown): string {
    const err = error as { msg?: string; message?: string } | null;
    return String(err?.msg || err?.message || error || '未知错误')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, AI_ERROR_MAX_CHARS);
  }
}
