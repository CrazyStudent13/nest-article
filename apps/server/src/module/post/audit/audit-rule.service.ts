import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ResultData } from 'src/common/utils/result';
import { BusinessException } from 'src/common/exceptions/business.exception';
import type { AuditAiRuntime, AuditRule, AuditRuleCategory } from '@nest-article/shared';
import { PostArticleAuditRuleEntity } from './entities/audit-rule.entity';
import { PostArticleEntity } from '../article/entities/article.entity';
import { PreviewAuditRuleDto, SaveAuditRuleDto } from './dto/index';
import { PostAuditService } from './audit.service';
import { PostAuditAiAnalyzer } from './ai/audit-ai.analyzer';

/**
 * 规格化风险分类：key 不重复（重复抛 400），名称与判定说明不能是空白；只保留约定的四个字段
 * （多出来的属性既不进库，也不会被写进提示词）
 */
const normalizeCategories = (categories: AuditRuleCategory[]): AuditRuleCategory[] => {
  const seen = new Set<string>();
  return categories.map((item) => {
    const key = String(item.key ?? '').trim();
    const name = String(item.name ?? '').trim();
    const description = String(item.description ?? '').trim();
    if (seen.has(key)) {
      throw new BusinessException(400, `风险分类标识重复：${key}`);
    }
    if (!name) {
      throw new BusinessException(400, `风险分类 ${key} 的名称不能为空`);
    }
    if (!description) {
      throw new BusinessException(400, `风险分类 ${key} 的判定说明不能为空`);
    }
    seen.add(key);
    return { key, name, level: item.level, description };
  });
};

/**
 * 文章审核规则服务（一行 = 一个版本，同时只有一条生效）
 * - 保存：生成新版本并设为唯一生效；恢复：把某个旧版本设为唯一生效。两者都先锁住全部已有版本，
 *   并发的保存 / 恢复串行执行，不会算出相同的版本号，也不会出现两条生效
 * - 试跑：用当前生效版本或表单里尚未保存的规则分析一篇文章，结论不落库
 * - AI 接入状态只读返回（不含密钥），管理端规则页据此提示站长
 */
@Injectable()
export class PostAuditRuleService {
  private readonly logger = new Logger(PostAuditRuleService.name);

  constructor(
    @InjectRepository(PostArticleAuditRuleEntity)
    private readonly ruleRepo: Repository<PostArticleAuditRuleEntity>,
    @InjectRepository(PostArticleEntity)
    private readonly articleRepo: Repository<PostArticleEntity>,
    private readonly auditService: PostAuditService,
    private readonly analyzer: PostAuditAiAnalyzer,
    private readonly nestConfigService: ConfigService,
  ) {}

  /**
   * 当前生效的规则版本 + AI 接入状态（管理端规则页顶部）；从未有过生效版本时 rule 为 null
   */
  async findCurrent() {
    return ResultData.ok({ rule: this.toRule(await this.findActiveRule()), ai: this.getAiRuntime() });
  }

  /**
   * 版本历史，按版本号降序
   */
  async findList() {
    const rules = await this.ruleRepo.find({ order: { version: 'DESC' } });
    return ResultData.ok(rules.map((rule) => this.toRule(rule)));
  }

  /**
   * 某个版本详情
   * @param id 规则版本 id
   */
  async findOne(id: number) {
    const rule = await this.ruleRepo.findOne({ where: { id } });
    if (!rule) {
      throw new BusinessException(404, '规则版本不存在');
    }
    return ResultData.ok(this.toRule(rule));
  }

  /**
   * 保存为新版本并立即生效：版本号取当前最大值 + 1，其余版本全部置为不生效
   * @param dto 审核标准与风险分类
   * @param operatorName 当前操作者用户名（记入 createBy）
   */
  async save(dto: SaveAuditRuleDto, operatorName: string) {
    const standards = String(dto.standards ?? '').trim();
    if (!standards) {
      throw new BusinessException(400, '审核标准不能为空');
    }
    const categories = normalizeCategories(dto.categories);
    const createBy = operatorName || '';

    let rule: PostArticleAuditRuleEntity;
    try {
      rule = await this.ruleRepo.manager.transaction(async (manager) => {
        // 锁住全部已有版本后再算版本号、切换生效（悲观锁，事务提交即释放）
        const existing = await manager.find(PostArticleAuditRuleEntity, { lock: { mode: 'pessimistic_write' } });
        const version = existing.reduce((max, item) => Math.max(max, Number(item.version) || 0), 0) + 1;
        await manager.update(PostArticleAuditRuleEntity, { isActive: '1' }, { isActive: '0' });

        const created = await manager.save(
          PostArticleAuditRuleEntity,
          manager.create(PostArticleAuditRuleEntity, {
            version,
            standards,
            categories,
            note: dto.note?.trim() || null,
            isActive: '1',
            createBy,
          }),
        );
        // 回读一次，带上由数据库生成默认值的创建时间；回读不到时退回刚写入的行，避免整次保存白做
        const reloaded = await manager.findOne(PostArticleAuditRuleEntity, { where: { id: created.id } });
        return reloaded ?? created;
      });
    } catch (error) {
      // 表里一条版本都没有时锁不住「不存在的行」，两个并发保存会算出同一个版本号，由唯一索引 uk_audit_rule_version 兜底
      if ((error as { code?: string })?.code === 'ER_DUP_ENTRY') {
        throw new BusinessException(500, '规则版本保存冲突，请刷新后重试');
      }
      throw error;
    }

    this.logger.log(`审核规则新版本 ${rule.version} 已保存并生效，分类 ${categories.length} 个，操作人 ${createBy}`);
    return ResultData.ok(this.toRule(rule));
  }

  /**
   * 把某个已有版本设为唯一生效（恢复旧版本）
   * @param id 规则版本 id
   */
  async activate(id: number) {
    const rule = await this.ruleRepo.manager.transaction(async (manager) => {
      // 与保存同口径：先锁住全部版本，避免和并发的保存 / 恢复各切各的
      const existing = await manager.find(PostArticleAuditRuleEntity, { lock: { mode: 'pessimistic_write' } });
      const target = existing.find((item) => item.id === id);
      if (!target) {
        throw new BusinessException(404, '规则版本不存在');
      }
      await manager.update(PostArticleAuditRuleEntity, { isActive: '1' }, { isActive: '0' });
      await manager.update(PostArticleAuditRuleEntity, { id }, { isActive: '1' });
      return { ...target, isActive: '1' };
    });

    this.logger.log(`审核规则版本 ${rule.version}（id ${id}）已恢复生效`);
    return ResultData.ok(this.toRule(rule));
  }

  /**
   * 试跑：用规则分析一篇文章的当前内容，只返回结论、不落库
   * standards / categories 传了就用表单里的（尚未保存的）规则，没传的项取当前生效版本；
   * 用的是表单里的规则时结论的 ruleId 为 null
   * @param dto 文章 id 与（可选的）表单里的规则
   */
  async preview(dto: PreviewAuditRuleDto) {
    if (!this.auditService.isAiEnabled()) {
      throw new BusinessException(500, 'AI 辅助审核未启用，请先在服务端配置 AI_AUDIT_API_KEY');
    }
    const article = await this.articleRepo.findOne({
      where: { id: dto.articleId, delFlag: '0' },
      select: ['id', 'title', 'desc', 'content'],
    });
    if (!article) {
      throw new BusinessException(404, '文章不存在');
    }

    const current = await this.findActiveRule();
    const standards = dto.standards ?? current?.standards;
    const categories = dto.categories ? normalizeCategories(dto.categories) : current?.categories;
    if (!standards || !categories) {
      throw new BusinessException(400, '还没有生效的审核规则，请先填写审核标准与风险分类');
    }
    const usesDraftRule = dto.standards !== undefined || dto.categories !== undefined;

    try {
      const verdict = await this.analyzer.analyze(
        { title: article.title, desc: article.desc, content: article.content },
        { id: usesDraftRule ? null : current.id, standards, categories },
      );
      return ResultData.ok(verdict);
    } catch (error) {
      // 模型接口与输出格式的失败原因对正在配置规则的站长有诊断价值，带具体原因返回（文案里不含密钥与正文）
      const err = error as { msg?: string; message?: string } | null;
      throw new BusinessException(500, `试跑失败：${err?.msg || err?.message || '未知错误'}`);
    }
  }

  /**
   * 当前生效的规则版本，没有则返回 null
   * 按版本号降序取第一条：正常只有一条生效，数据被手工改乱时以最新的一版为准（后台 AI 任务也走这里取规则）
   */
  async findActiveRule(): Promise<PostArticleAuditRuleEntity | null> {
    return this.ruleRepo.findOne({ where: { isActive: '1' }, order: { version: 'DESC' } });
  }

  /**
   * AI 接入状态（只读）：是否启用、模型名与接口地址，不含密钥
   */
  private getAiRuntime(): AuditAiRuntime {
    const ai = this.nestConfigService.get<Record<string, any>>('aiAudit') || {};
    const baseUrl = ai.baseUrl || '';
    // 目前只支持 OpenAI 兼容接口：厂商展示名按接口地址推导（将来接多厂商时改成读显式的 provider 配置，
    // 管理端只按 provider 展示，不用跟着改判断逻辑）
    const provider = /deepseek/i.test(baseUrl) ? 'DeepSeek' : 'OpenAI 兼容';
    return { enabled: this.auditService.isAiEnabled(), provider, model: ai.model || '', baseUrl, apiFormat: 'openai-compatible' };
  }

  /**
   * 审核规则的线格式映射（契约见 shared 的 AuditRule）
   */
  private toRule(rule: PostArticleAuditRuleEntity | null): AuditRule | null {
    if (!rule) {
      return null;
    }
    return {
      id: rule.id,
      version: rule.version,
      standards: rule.standards,
      categories: rule.categories,
      note: rule.note ?? null,
      isActive: rule.isActive,
      createBy: rule.createBy,
      createTime: rule.createTime?.toISOString() ?? null,
    };
  }
}
