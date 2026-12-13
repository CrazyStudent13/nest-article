import { AuditRiskLevelEnum } from '@nest-article/shared';
import type { AuditRuleCategory } from '@nest-article/shared';
import { PostAuditAiAnalyzer } from './audit-ai.analyzer';

/**
 * 分析执行器：审核队列的后台任务与规则页试跑共用的「提示词 → 模型 → 校验」
 * provider 与配置全部 mock，不发真实请求
 */
describe('PostAuditAiAnalyzer', () => {
  const provider = { chat: jest.fn() };
  const configService = { getSync: jest.fn() };
  const analyzer = new PostAuditAiAnalyzer(provider as any, configService as any);
  const categories: AuditRuleCategory[] = [{ key: 'spam', name: '垃圾广告', level: 'medium', description: '与主题无关的推广' }];
  const rule = { id: 7, standards: '审核标准', categories };
  const output = (overrides: Record<string, unknown> = {}) =>
    JSON.stringify({ riskLevel: '低', tags: ['spam'], reason: '含有推广。', hits: [{ excerpt: '可疑的推广话术', tag: 'spam', note: '外链' }], ...overrides });

  beforeEach(() => {
    jest.clearAllMocks();
    configService.getSync.mockReturnValue({ model: 'deepseek-flash', maxInputChars: 20000 });
    provider.chat.mockResolvedValue(output());
  });

  it('把提示词消息交给模型，返回带 model 与 ruleId 的结论', async () => {
    const verdict = await analyzer.analyze({ title: '标题', desc: null, content: '正文里有一句可疑的推广话术' }, rule);

    expect(provider.chat).toHaveBeenCalledTimes(1);
    const messages = provider.chat.mock.calls[0][0] as Array<{ role: string; content: string }>;
    expect(messages.map((message) => message.role)).toEqual(['system', 'user']);
    expect(messages[1].content).toContain('<article>\n标题：标题\n正文：');
    expect(verdict).toEqual({
      riskLevel: AuditRiskLevelEnum.LOW,
      tags: ['spam'],
      reason: '含有推广。',
      hits: [{ excerpt: '可疑的推广话术', tag: 'spam', note: '外链' }],
      truncated: false,
      imageCount: 0,
      model: 'deepseek-flash',
      ruleId: 7,
    });
  });

  it('试跑尚未保存的规则：ruleId 为 null', async () => {
    const verdict = await analyzer.analyze({ title: '标题', content: '正文' }, { id: null, standards: '表单里的标准', categories });

    expect(verdict.ruleId).toBeNull();
  });

  it('送审上限取自配置 AI_AUDIT_MAX_INPUT_CHARS', async () => {
    configService.getSync.mockReturnValue({ model: 'deepseek-flash', maxInputChars: 30 });

    const verdict = await analyzer.analyze({ title: '标题', content: '正文'.repeat(100) }, rule);

    expect(verdict.truncated).toBe(true);
  });

  it('模型输出不合规：抛错，错误信息里不带模型输出的原文', async () => {
    provider.chat.mockResolvedValue('抱歉，这篇文章的正文内容是……');

    const error = await analyzer.analyze({ title: '标题', content: '正文' }, rule).catch((e: Error) => e);
    expect((error as Error).message).toBe('模型返回的内容不是合法 JSON');
    expect((error as Error).message).not.toContain('正文内容');
  });

  it('模型接口失败：失败原因原样抛出，由调用方记失败或提示', async () => {
    provider.chat.mockRejectedValue(new Error('模型接口请求超时（60000ms）'));

    await expect(analyzer.analyze({ title: '标题', content: '正文' }, rule)).rejects.toThrow('模型接口请求超时（60000ms）');
  });
});
