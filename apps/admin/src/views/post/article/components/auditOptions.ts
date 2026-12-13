/**
 * 文章审核的展示映射与选项（审核队列 / 审核抽屉 / AI 结论卡 / 审核规则页共用）
 *
 * 状态、类型、AI 分析的文案与筛选项已改由同目录 useAuditDict.ts 提供（字典优先、共享枚举文案兜底），
 * 本文件只保留三块字典不覆盖的内容：
 * - 标签配色（风险等级与审核记录状态，颜色语义与共享枚举绑定，不随字典漂移）
 * - 风险等级 / 风险分类级别的下拉选项（风险等级不字典化，规则页的级别选项是 server DTO 固定值）
 * - 筛选用的特殊取值（状态「全部」）与共享包没给文案的渠道名称
 *
 * 取值常量与中文文案表以 @nest-article/shared 的 Audit*Enum 与 AUDIT_*_LABELS 为准。
 */
import { AUDIT_RISK_LEVEL_LABELS, AuditChannelEnum, AuditRiskLevelEnum } from '@nest-article/shared';

/** 下拉选项的统一形状 */
export interface AuditOption {
  value: string;
  label: string;
}

/** el-tag 的 type 取值 */
type TagType = 'primary' | 'success' | 'info' | 'warning' | 'danger';

/** 按取值查文案；查不到或没有取值时原样返回（空值返回空串） */
const labelOf = (labels: Readonly<Record<string, string>>, value?: string | null): string => (value ? labels[value] ?? value : '');

/** 审核队列「状态」筛选的全部状态取值（server ListArticleAuditDto 的特殊值：不过滤状态） */
export const AUDIT_STATUS_ALL = 'all';

/** 风险等级筛选按严重程度排（高 → 低），「未给出结论」垫底（server 按 risk_level IS NULL 过滤） */
export const AUDIT_RISK_OPTIONS: AuditOption[] = [
  ...[AuditRiskLevelEnum.HIGH, AuditRiskLevelEnum.MEDIUM, AuditRiskLevelEnum.LOW, AuditRiskLevelEnum.NONE].map((value) => ({
    value,
    label: AUDIT_RISK_LEVEL_LABELS[value],
  })),
  { value: 'none', label: '未给出结论' },
];

/** 风险分类的严重级别选项（规则页表格下拉），取值与 server AuditRuleCategoryDto.level 一致 */
export const AUDIT_LEVEL_OPTIONS: AuditOption[] = [
  { value: 'low', label: '低' },
  { value: 'medium', label: '中' },
  { value: 'high', label: '高' },
];

/** AI 风险等级 → 标签配色（「无风险」取中性灰：AI 结论只是参考，不用绿色给出「可以放行」的暗示） */
export const riskTagType = (level?: string | null): TagType => {
  if (level === AuditRiskLevelEnum.HIGH) return 'danger';
  if (level === AuditRiskLevelEnum.MEDIUM) return 'warning';
  if (level === AuditRiskLevelEnum.LOW) return 'primary';
  return 'info';
};

export const riskLabel = (level?: string | null) => labelOf(AUDIT_RISK_LEVEL_LABELS, level);

export const levelLabel = (level?: string | null) => AUDIT_LEVEL_OPTIONS.find((item) => item.value === level)?.label ?? level ?? '';

/** 审核记录来源渠道文案：共享包只给了 AuditChannelEnum 取值常量、没有文案表，管理端本地补一份 */
const AUDIT_CHANNEL_LABELS: Record<string, string> = {
  [AuditChannelEnum.MANUAL]: '作者提交',
  [AuditChannelEnum.MANAGER]: '管理角色直发',
  [AuditChannelEnum.LEGACY]: '存量文章迁入',
};

export const channelLabel = (channel?: string | null) => AUDIT_CHANNEL_LABELS[channel || ''] ?? channel ?? '';
