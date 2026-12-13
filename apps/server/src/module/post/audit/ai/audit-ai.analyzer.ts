import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuditAiVerdict } from '@nest-article/shared';
import { AuditAiProvider } from './openai-compatible.provider';
import { buildAuditPrompt, parseAuditVerdict } from './prompt.builder';
import type { AuditPromptInput, AuditPromptRule } from './prompt.builder';

/**
 * 文章 AI 风险分析的执行器：构造提示词 → 调模型 → 校验结论，产出一份可直接使用的 AuditAiVerdict
 * 审核队列的后台任务与规则页的试跑共用，保证两条路径用同一套提示词与校验规则
 */
@Injectable()
export class PostAuditAiAnalyzer {
  constructor(
    private readonly provider: AuditAiProvider,
    private readonly nestConfigService: ConfigService,
  ) {}

  /**
   * 分析一份内容：任何一步失败都抛 Error（文案里不含正文），由调用方决定是记一次失败还是提示审核人
   * @param input 送审内容
   * @param rule 使用的规则（试跑尚未保存的规则时 id 为 null）
   */
  async analyze(input: AuditPromptInput, rule: AuditPromptRule): Promise<AuditAiVerdict> {
    const ai = this.nestConfigService.get<Record<string, any>>('aiAudit') || {};
    const prompt = buildAuditPrompt(input, rule, Number(ai.maxInputChars));
    const raw = await this.provider.chat(prompt.messages);
    return { ...parseAuditVerdict(raw, prompt), model: ai.model || '', ruleId: rule.id };
  }
}
