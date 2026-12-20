import { USER_RESTRICTION_TYPE_LABELS } from '@nest-article/shared';
import { useSubmitLock } from '@nest-article/ui';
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

// 解除处罚提交锁：用户在确认框里点「确认解除」后才上锁（runRevokeRestriction 在确认框关闭后才调用，确认框开着时按钮不显示 loading），
// busy 即解除请求进行中；用户管理列表与用户处罚页共用这一把锁（admin 无 SSR，模块级单例与 useLogin 的登录锁同口径）
export const { busy: revokingRestriction, run: runRevokeRestriction } = useSubmitLock();
// 正在解除的处罚 id：行内「解除」按钮只在自己那一行显示 loading（互斥由 revokingRestriction 负责）
export const revokingRestrictionId = ref<number | null>(null);

/**
 * 解除处罚二次确认 + 调用解除接口（用户管理行内与用户处罚页共用）
 * 确认框开着时不上锁；用户点「确认解除」后才上锁，确认框关闭到请求结束之间 revokingRestriction 为 true，行内「解除」按钮据此显示 loading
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
  // 用户确认后才上锁：进行中被锁忽略的调用（返回 undefined）按未发起处理，调用方不刷新列表
  const revoked = await runRevokeRestriction(async () => {
    revokingRestrictionId.value = restriction.id;
    try {
      await revokeRestriction(restriction.id, reason || undefined);
      ElMessage.success('处罚已解除，解除通知已发送');
      return true;
    } catch {
      return false;
    } finally {
      revokingRestrictionId.value = null;
    }
  });
  return revoked ?? null;
};
