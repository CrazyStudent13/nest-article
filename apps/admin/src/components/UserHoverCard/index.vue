<!-- 通用用户悬浮资料卡：把用户对象（或只带部分字段的用户信息）作为 user 传入，悬浮触发元素即展示资料。
     默认触发元素是用户账号文本；调用方可传 #reference 插槽换成自己的触发元素（如昵称、头像等）。
     资料卡内置头像、昵称、性别、邮箱 / 登录账号、签名、注册 / 登录信息、备注、处罚原因与解封时间；
     处罚中自动把昵称与邮箱标红并在邮箱后展示处罚状态标签。 -->
<template>
  <el-popover placement="top-start" :width="340" trigger="hover" :show-after="150" :hide-after="80" popper-class="user-card-popper">
    <template #reference>
      <slot name="reference" :user="user">
        <span class="user-account-trigger" :class="{ 'is-restricted': !!user.activeRestriction }">{{ user.userName || user.nickName || '用户' }}</span>
      </slot>
    </template>
    <div class="user-card">
      <div class="user-card__head">
        <el-avatar :size="52" :src="getUserAvatar(user.avatar || '')" />
        <div class="user-card__ident">
          <div class="user-card__name-row">
            <span class="user-card__nick" :class="{ 'is-restricted': !!user.activeRestriction }">{{ user.nickName || '未设置昵称' }}</span>
            <span v-if="sexSuffix(user.sex)" class="user-card__sex">{{ sexSuffix(user.sex) }}</span>
            <el-tag
              v-if="user.activeRestriction && !cardEmail(user)"
              :type="user.activeRestriction.type === 'mute' ? 'danger' : 'warning'"
              class="user-card__tag"
              disable-transitions
              effect="light"
              size="small"
            >
              {{ restrictionLabel(user.activeRestriction.type) }}中
            </el-tag>
          </div>
          <div v-if="cardEmail(user)" class="user-card__email-row">
            <span class="user-card__email" :class="{ 'is-restricted': !!user.activeRestriction }">{{ cardEmail(user) }}</span>
            <el-tag
              v-if="user.activeRestriction"
              :type="user.activeRestriction.type === 'mute' ? 'danger' : 'warning'"
              class="user-card__tag"
              disable-transitions
              effect="light"
              size="small"
            >
              {{ restrictionLabel(user.activeRestriction.type) }}中
            </el-tag>
          </div>
        </div>
      </div>
      <p class="user-card__signature">{{ user.signature || '未填写个性签名' }}</p>
      <el-descriptions class="user-card__descriptions" :column="1" size="small" label-width="64px">
        <el-descriptions-item v-if="cardAccount(user)" label="登录账号">{{ cardAccount(user) }}</el-descriptions-item>
        <el-descriptions-item label="注册时间">{{ formatDateTime(user.createTime) || '—' }}</el-descriptions-item>
        <el-descriptions-item label="最后登录">{{ formatDateTime(user.loginDate) || '—' }}</el-descriptions-item>
        <el-descriptions-item label="登录地点">{{ user.loginIp || '—' }}</el-descriptions-item>
        <el-descriptions-item v-if="user.remark" label="备注信息">{{ user.remark }}</el-descriptions-item>
        <el-descriptions-item v-if="user.status === '1' && user.stopReason" class-name="is-danger" label="停用原因">{{ user.stopReason }}</el-descriptions-item>
        <el-descriptions-item v-if="user.activeRestriction" :label="`${restrictionLabel(user.activeRestriction.type)}原因`" class-name="is-danger">
          {{ user.activeRestriction.reason }}
        </el-descriptions-item>
        <el-descriptions-item v-if="user.activeRestriction" class-name="is-danger" label="解封时间">{{ restrictionEndText(user.activeRestriction) }}</el-descriptions-item>
      </el-descriptions>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { USER_RESTRICTION_TYPE_LABELS } from '@nest-article/shared';
import { formatDateTime } from '@nest-article/utils';

import { useDict } from '@/composables/useDict';
import { getUserAvatar } from '@/utils/image';

import type { UserHoverCardUser } from './types';

defineProps<{
  user: UserHoverCardUser;
}>();

const { getDictLabel } = useDict('sys_user_sex');
const restrictionLabel = (type?: string | null) =>
  (type && USER_RESTRICTION_TYPE_LABELS[type as keyof typeof USER_RESTRICTION_TYPE_LABELS]) || type || '处罚';
const restrictionEndText = (restriction: NonNullable<UserHoverCardUser['activeRestriction']>) =>
  restriction.endTime ? formatDateTime(restriction.endTime) || '—' : '永久（需管理员解除）';
const sexLabel = (value?: string | null) => {
  if (value === undefined || value === null || value === '') return '未知';
  return String(getDictLabel('sys_user_sex', value) ?? '未知');
};
// 与 client 个人空间同款：性别以括号后缀跟在昵称旁，未设置时不展示
const sexSuffix = (value?: string | null) => (value === undefined || value === null || value === '' ? '' : `（${sexLabel(value)}）`);
const sameCardText = (a?: string | null, b?: string | null) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
// 昵称已作卡片主标题：邮箱/登录账号与昵称或邮箱重复时不再单列（如邮箱注册用户的昵称就是邮箱）
const cardEmail = (user: UserHoverCardUser) => ((user.email || '').trim() && !sameCardText(user.email, user.nickName) ? user.email || '' : '');
const cardAccount = (user: UserHoverCardUser) =>
  (user.userName || '').trim() && !sameCardText(user.userName, user.nickName) && !sameCardText(user.userName, user.email) ? user.userName || '' : '';
</script>

<style lang="scss" scoped>
.user-account-trigger {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: middle;
  cursor: help;
  border-bottom: 1px dashed var(--el-border-color);

  &:hover {
    color: var(--el-color-primary);
    border-bottom-color: currentColor;
  }

  &.is-restricted {
    color: var(--el-color-danger);
    font-weight: 600;
    border-bottom-color: currentColor;
  }
}

// 用户账号悬浮资料卡：头像 / 昵称 / 邮箱 / 签名 + 私密资料汇总（弹层 teleport 到 body，样式随插槽内容走 scoped）
.user-card {
  color: var(--el-text-color-primary);
  font-size: 13px;
  line-height: 1.6;
  text-align: left;
}

.user-card__head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.user-card__ident {
  flex: 1;
  min-width: 0;
}

.user-card__name-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.user-card__nick {
  min-width: 0;
  overflow: hidden;
  color: var(--el-text-color-primary);
  font-size: 15px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-card__sex {
  flex-shrink: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  font-weight: 400;
}

.user-card__email-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  margin-top: 2px;
  min-width: 0;
}

.user-card__email {
  min-width: 0;
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-card__nick.is-restricted,
.user-card__email.is-restricted {
  color: var(--el-color-danger);
}

.user-card__tag {
  flex-shrink: 0;
}

.user-card__signature {
  margin: 10px 0 0;
  padding: 7px 10px;
  border-left: 2px solid var(--el-color-primary-light-5);
  border-radius: 0 4px 4px 0;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.user-card__descriptions {
  margin-top: 10px;

  :deep(.el-descriptions__content.is-danger) {
    color: var(--el-color-danger);
  }
}
</style>
