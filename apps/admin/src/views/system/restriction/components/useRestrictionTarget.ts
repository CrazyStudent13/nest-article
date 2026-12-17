import { computed, ref } from 'vue';

import { getUserAvatar } from '@/utils/image';

/** 处罚目标用户最小展示字段（用户列表行、会员搜索选项与确认弹窗共用） */
export interface RestrictionTargetUser {
  userId?: number;
  userName?: string;
  nickName?: string;
  avatar?: string | null;
}

/** 处罚目标展示名：昵称优先、账号兜底、最后退回用户编号 */
export const restrictionTargetName = (user?: RestrictionTargetUser | null) =>
  (user?.nickName || '').trim() || (user?.userName || '').trim() || (user?.userId ? `用户 #${user.userId}` : '未选择用户');

/** 昵称作主标题时，仅当登录账号与昵称不同才单独展示账号 */
export const restrictionTargetAccount = (user?: RestrictionTargetUser | null) => {
  const nickName = (user?.nickName || '').trim();
  const userName = (user?.userName || '').trim();
  return nickName && userName && nickName !== userName ? userName : '';
};

/** 处罚目标用户的展示名、账号、头像与首字回退（新增处罚弹窗与二次确认弹窗共用） */
export const useRestrictionTarget = (source: () => RestrictionTargetUser | null | undefined) => {
  const avatarFailed = ref(false);
  const displayName = computed(() => restrictionTargetName(source()));
  const account = computed(() => restrictionTargetAccount(source()));
  const initial = computed(() => displayName.value.slice(0, 1).toUpperCase());
  const avatarUrl = computed(() => {
    if (avatarFailed.value) return '';
    const avatar = (source()?.avatar || '').trim();
    return avatar ? getUserAvatar(avatar) : '';
  });
  return {
    displayName,
    account,
    initial,
    avatarUrl,
    resetAvatar: () => {
      avatarFailed.value = false;
    },
    onAvatarError: () => {
      avatarFailed.value = true;
    }
  };
};
