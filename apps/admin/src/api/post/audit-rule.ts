import { requestEnvelope } from '@/composables/useRequest';

// 契约类型来自 @nest-article/shared（规则接口的路径与响应形状按方案第二节约定，与 server 侧同源）
import type {
  AuditAiConfigView,
  AuditAiVerdict,
  AuditRule,
  AuditRuleCurrent,
  PreviewAuditRulePayload,
  SaveAuditAiConfigPayload,
  SaveAuditRulePayload,
  TestAuditAiConfigPayload,
  TestAuditAiConfigResult
} from '@nest-article/shared';

/** 试跑是同步等待 AI 返回：server 单次请求超时默认 60s（AI_AUDIT_TIMEOUT_MS），客户端放宽到 90s 兜住往返开销 */
const PREVIEW_TIMEOUT_MS = 90000;

// 当前生效规则 + AI 接入状态（从未配置过规则时 rule 为 null）
// options.showMsg：队列只拿分类做筛选项，静默失败降级为不显示该筛选项
export function getCurrentAuditRule(options: { showMsg?: boolean } = {}) {
  return requestEnvelope<AuditRuleCurrent>({
    url: '/post/article/audit-rule/current',
    method: 'get',
    showMsg: options.showMsg
  });
}

// 版本历史（按版本降序，不分页）
export function listAuditRule() {
  return requestEnvelope<AuditRule[]>({
    url: '/post/article/audit-rule/list',
    method: 'get'
  });
}

// 某个版本的规则
export function getAuditRule(id: number | string, options: { showMsg?: boolean } = {}) {
  return requestEnvelope<AuditRule>({
    url: `/post/article/audit-rule/${id}`,
    method: 'get',
    showMsg: options.showMsg
  });
}

// 保存为新版本并立即生效（同时只有一条生效）
export function saveAuditRule(data: SaveAuditRulePayload) {
  return requestEnvelope<AuditRule>({
    url: '/post/article/audit-rule',
    method: 'post',
    data: data
  });
}

// 恢复某版本生效
export function activateAuditRule(id: number | string) {
  return requestEnvelope<AuditRule>({
    url: `/post/article/audit-rule/${id}/activate`,
    method: 'put'
  });
}

// 试跑：用表单里（尚未保存的）规则分析一篇文章，不落库
export function previewAuditRule(data: PreviewAuditRulePayload) {
  return requestEnvelope<AuditAiVerdict>({
    url: '/post/article/audit-rule/preview',
    method: 'post',
    data: data,
    timeout: PREVIEW_TIMEOUT_MS
  });
}

// AI 接入配置（只读视图：密钥只回显掩码）
export function getAiAuditConfig() {
  return requestEnvelope<AuditAiConfigView>({
    url: '/post/article/audit-rule/ai',
    method: 'get'
  });
}

// 保存 AI 接入配置（apiKey 留空表示不修改已保存的密钥；保存后立即热生效）
export function saveAiAuditConfig(data: SaveAuditAiConfigPayload) {
  return requestEnvelope<AuditAiConfigView>({
    url: '/post/article/audit-rule/ai',
    method: 'put',
    data: data
  });
}

// 清除数据库里的 AI 接入配置，回退到服务端环境变量
export function resetAiAuditConfig() {
  return requestEnvelope<AuditAiConfigView>({
    url: '/post/article/audit-rule/ai',
    method: 'delete'
  });
}

// 测试连接（字段留空用当前配置）
export function testAiAuditConfig(data: TestAuditAiConfigPayload = {}) {
  return requestEnvelope<TestAuditAiConfigResult>({
    url: '/post/article/audit-rule/ai/test',
    method: 'post',
    data,
    timeout: PREVIEW_TIMEOUT_MS
  });
}
