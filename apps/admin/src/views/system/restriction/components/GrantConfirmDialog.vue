<!-- 处罚提交前的二次确认弹窗：用结构化摘要替代 ElMessageBox 长段纯文本。
     左侧用户卡（头像、昵称、账号）+ 右侧处罚标签与时长，原因单独一块，底部一行生效提示，
     避免把对象、类型、时长、原因、影响说明全部揉成一句话。 -->
<template>
  <el-dialog v-model="visible" append-to-body :close-on-click-modal="false" title="确认用户处罚" width="min(460px, calc(100vw - 32px))">
    <div class="grant-confirm__body">
      <div class="grant-confirm__target">
        <span class="grant-confirm__avatar">
          <img v-if="avatarUrl" alt="" :src="avatarUrl" @error="onAvatarError" />
          <template v-else>{{ initial }}</template>
        </span>
        <div class="grant-confirm__info">
          <div class="grant-confirm__name">{{ displayName }}</div>
          <div v-if="account" class="grant-confirm__account">{{ account }}</div>
        </div>
        <div class="grant-confirm__meta">
          <el-tag :type="isMute ? 'danger' : 'warning'" disable-transitions effect="light" size="small">{{ typeLabel }}</el-tag>
          <span class="grant-confirm__duration">{{ durationText }}</span>
        </div>
      </div>

      <div class="grant-confirm__reason">
        <div class="grant-confirm__reason-label">处罚原因</div>
        <div class="grant-confirm__reason-text">{{ reason || '—' }}</div>
      </div>
    </div>

    <template #footer>
      <div class="grant-confirm__footer">
        <span class="grant-confirm__hint">
          <el-icon><InfoFilled /></el-icon>
          <span>确认后立即生效并通知用户</span>
        </span>
        <div class="grant-confirm__actions">
          <el-button :loading="submitting" type="danger" @click="confirm">确认处罚</el-button>
          <el-button :disabled="submitting" @click="visible = false">返回修改</el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { InfoFilled } from '@element-plus/icons-vue';
import {
  USER_RESTRICTION_DURATION_LABELS,
  UserRestrictionDurationEnum,
  UserRestrictionTypeEnum
} from '@nest-article/shared';
import { formatDateTime } from '@nest-article/utils';

import { restrictionTypeLabel } from '@/composables/system/useRestrictionAdmin';

import { useRestrictionTarget, type RestrictionTargetUser } from './useRestrictionTarget';

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    user?: RestrictionTargetUser | null;
    type?: string;
    duration?: string;
    endTime?: string;
    reason?: string;
    submitting?: boolean;
  }>(),
  {
    user: null,
    type: UserRestrictionTypeEnum.COMMENT,
    duration: '',
    endTime: '',
    reason: '',
    submitting: false
  }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'confirm'): void;
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value)
});

const isMute = computed(() => props.type === UserRestrictionTypeEnum.MUTE);
const typeLabel = computed(() => restrictionTypeLabel(props.type));

const { displayName, account, initial, avatarUrl, resetAvatar, onAvatarError } = useRestrictionTarget(() => props.user);
watch(
  () => props.modelValue,
  (open) => {
    if (open) resetAvatar();
  }
);

const durationText = computed(() => {
  if (props.duration === UserRestrictionDurationEnum.CUSTOM) {
    const end = formatDateTime(props.endTime);
    return end ? `至 ${end}` : '自定义截止时间';
  }
  if (props.duration === UserRestrictionDurationEnum.PERMANENT) return '永久生效';
  return USER_RESTRICTION_DURATION_LABELS[props.duration as UserRestrictionDurationEnum] || props.duration;
});

// 只通知父级、不自行收起：emit 是同步调用，父级的提交锁在这次点击的同一时刻上锁并回传 submitting，
// 请求期间「确认处罚」loading、「返回修改」禁用，重复点击由锁忽略
const confirm = () => {
  emit('confirm');
};
</script>

<style lang="scss">
@use './_grant-dialog.scss' as *;

.grant-confirm {
  &__body {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  &__target {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 14px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 12px;
    background-color: var(--el-fill-color-lighter);
  }

  &__avatar {
    @include grant-target-avatar(36px, 14px);
  }

  &__info {
    flex: 1;
    min-width: 0;
  }

  &__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 14px;
    font-weight: 600;
    line-height: 1.45;
    color: var(--el-text-color-primary);
  }

  &__account {
    margin-top: 1px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  &__meta {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 5px;
    padding-left: 8px;
  }

  &__duration {
    font-size: 12px;
    line-height: 1.4;
    color: var(--el-text-color-regular);
    white-space: nowrap;
  }

  &__reason {
    padding: 10px 12px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 12px;
    background-color: var(--el-bg-color);
  }

  &__reason-label {
    margin-bottom: 4px;
    font-size: 12px;
    line-height: 1.4;
    color: var(--el-text-color-secondary);
  }

  &__reason-text {
    max-height: 92px;
    overflow-y: auto;
    font-size: 13px;
    line-height: 1.65;
    color: var(--el-text-color-regular);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  &__footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px 12px;
  }

  &__hint {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--el-text-color-secondary);

    .el-icon {
      flex-shrink: 0;
      font-size: 14px;
      color: var(--el-color-primary);
    }
  }

  &__actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-left: auto;
  }
}
</style>
