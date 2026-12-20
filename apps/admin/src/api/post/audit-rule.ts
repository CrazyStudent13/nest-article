import { requestEnvelope } from '@/composables/common/useRequest';

// 契约类型来自 @nest-article/shared（规则接口的路径与响应形状按方案第二节约定，与 server 侧同源）
import type {
  AuditAiConfigItem,
  AuditAiVerdict,
  AuditRule,
  AuditRuleCurrent,
  PreviewAuditRulePayload,
  SaveAuditAiConfigPayload,
  SaveAuditRulePayload,
  TestAuditAiConfigPayload,
  TestAuditAiConfigResult
} from '@nest-article/shared';

/** 试跑是同步等待 AI 返回：server 单次请求超时默认 60s（管理端「AI 接入」里可调），客户端放宽到 90s 兜住往返开销 */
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

// 试跑：用表单里（尚未保存的）规则分析一篇文章，不落库；options.signal 供调用方中止在途请求（中止后请求层静默失败、不弹提示）
export function previewAuditRule(data: PreviewAuditRulePayload, options: { signal?: AbortSignal } = {}) {
  return requestEnvelope<AuditAiVerdict>({
    url: '/post/article/audit-rule/preview',
    method: 'post',
    data: data,
    timeout: PREVIEW_TIMEOUT_MS,
    signal: options.signal
  });
}

// AI 接入配置列表（多行：每行一套 接口地址 / 模型 / 密钥 / 高级设置，同一时间只有一行使用中）
export function listAiAuditConfigs() {
  return requestEnvelope<AuditAiConfigItem[]>({
    url: '/post/article/audit-rule/ai',
    method: 'get'
  });
}

// 新建配置（密钥加密落库；勾选使用中会停用其它行，立即热生效）
export function createAiAuditConfig(data: SaveAuditAiConfigPayload) {
  return requestEnvelope<AuditAiConfigItem>({
    url: '/post/article/audit-rule/ai',
    method: 'post',
    data: data
  });
}

// 编辑配置（apiKey 留空表示不修改已保存的密钥）
export function updateAiAuditConfig(id: number | string, data: SaveAuditAiConfigPayload) {
  return requestEnvelope<AuditAiConfigItem>({
    url: `/post/article/audit-rule/ai/${id}`,
    method: 'put',
    data: data
  });
}

// 切换某行配置是否使用中（启用一行会停用其它行）
export function setAiAuditConfigEnabled(id: number | string, enabled: boolean) {
  return requestEnvelope<AuditAiConfigItem>({
    url: `/post/article/audit-rule/ai/${id}/enabled`,
    method: 'put',
    data: { enabled }
  });
}

// 删除配置（删掉使用中的那行时 AI 关闭）
export function removeAiAuditConfig(id: number | string) {
  return requestEnvelope<void>({
    url: `/post/article/audit-rule/ai/${id}`,
    method: 'delete'
  });
}

// 测试连接（优先用入参字段；带 id 时用该行已保存的密钥）
export function testAiAuditConfig(data: TestAuditAiConfigPayload = {}) {
  return requestEnvelope<TestAuditAiConfigResult>({
    url: '/post/article/audit-rule/ai/test',
    method: 'post',
    data,
    timeout: PREVIEW_TIMEOUT_MS
  });
}

