/**
 * 审核规则页的展示映射（风险分类级别 → el-tag 配色、分钟级时间）
 *
 * 级别取值与中文文案仍以 auditOptions.ts（server DTO 固定值）为准，这里只补规则页两处展示细节：
 * - 级别 tag 的颜色语义与 AI 风险等级对齐（高 = danger / 中 = warning / 低 = primary）
 * - 概览条的「更新于」精确到分钟（版本时间线仍用 formatTime 的秒级口径）
 */
import { formatTime } from '@/utils/format';

/** el-tag 的 type 取值 */
type TagType = 'primary' | 'success' | 'info' | 'warning' | 'danger';

/** 风险分类级别 → el-tag 配色；未知取值退回中性灰 */
export const levelTagType = (level?: string | null): TagType => {
  if (level === 'high') return 'danger';
  if (level === 'medium') return 'warning';
  if (level === 'low') return 'primary';
  return 'info';
};

/** 概览条时间：精确到分钟（无值时保持 formatTime 的占位符） */
export const formatMinute = (value?: string | number | Date | null, empty = '—'): string => {
  const text = formatTime(value, empty);
  return value ? text.slice(0, 16) : text;
};
