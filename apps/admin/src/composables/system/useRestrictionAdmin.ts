import { USER_RESTRICTION_TYPE_LABELS } from '@nest-article/shared';
import { formatDateTime } from '@nest-article/utils';

import { revokeRestriction } from '@/api/system/restriction';

import type { ActiveUserRestriction } from '@nest-article/shared';

type RestrictionEndSource = Pick<ActiveUserRestriction, 'endTime'>;
type RestrictionTipSource = Pick<ActiveUserRestriction, 'type' | 'reason' | 'endTime'>;

/** 处罚类型展示名（共享枚举兜底原文，未知类型不丢） */
export const restrictionTypeLabel = (type?: string | null) =>
  (type && USER_RESTRICTION_TYPE_LABELS[type as keyof typeof USER_RESTRICTION_TYPE_LABELS]) || type || '处罚';

/** 解封时间文案：永久处罚明确标注需管理员解除 */
export const restrictionEndText = (restriction: RestrictionEndSource) =>
  restriction.endTime ? formatDateTime(restriction.endTime) || '—' : '永久（需管理员解除）';

/** 用户管理列表处罚徽标的悬浮提示 */
export const restrictionTip = (restriction: RestrictionTipSource) =>
  `${restrictionTypeLabel(restriction.type)}原因：${restriction.reason}；解除时间：${restrictionEndText(restriction)}`;

/**
 * 解除处罚二次确认 + 调用解除接口（用户管理行内与用户处罚页共用）
 * @returns null=用户取消；true=解除成功；false=解除失败（请求层已提示，调用方可刷新列表还原状态）
 */
export const confirmRevokeRestriction = async (
  restriction: Pick<ActiveUserRestriction, 'id' | 'type' | 'endTime'>,
  targetName?: string | null,
): Promise<boolean | null> => {
  const label = restrictionTypeLabel(restriction.type);
  let reason = '';
  try {
    const result = await ElMessageBox.prompt(
      `确认解除「${targetName || '该用户'}」的${label}处罚吗？解除后相关权限立即恢复，并向用户发送解除通知。`,
      `解除${label}处罚`,
      {
        confirmButtonText: '确认解除',
        cancelButtonText: '取消',
        type: 'warning',
        inputPlaceholder: '解除原因（可选，会写入历史与用户通知）',
        inputValue: '',
        inputValidator: (value) => !value || value.length <= 255 || '解除原因不能超过 255 字',
      },
    );
    reason = (result.value || '').trim();
  } catch {
    return null;
  }
  try {
    await revokeRestriction(restriction.id, reason || undefined);
    ElMessage.success('处罚已解除，解除通知已发送');
    return true;
  } catch {
    return false;
  }
};
