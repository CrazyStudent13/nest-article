/**
 * 审核规则页的展示映射（风险分类级别 → el-tag 配色）
 *
 * 级别取值与中文文案仍以 auditOptions.ts（server DTO 固定值）为准，这里只补风险分类级别 tag 的配色：
 * - 级别 tag 的颜色语义与 AI 风险等级对齐（高 = danger / 中 = warning / 低 = primary）
 */
/** el-tag 的 type 取值 */
type TagType = 'primary' | 'success' | 'info' | 'warning' | 'danger';

/** 风险分类级别 → el-tag 配色；未知取值退回中性灰 */
export const levelTagType = (level?: string | null): TagType => {
  if (level === 'high') return 'danger';
  if (level === 'medium') return 'warning';
  if (level === 'low') return 'primary';
  return 'info';
};
