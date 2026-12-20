<!-- 用户处罚弹窗（从用户管理列表行内进入）：禁评（轻档，仅拦评论/回复）或禁言（重档，同时拦发文/更新/审核提交）。
     目标用户已确定，标题栏内直接展示用户信息胶囊；提交前弹出结构化确认（对象、类型、时长、原因与生效提示），
     同档顺延/升档/禁言生效中拒绝重复禁评均由服务端统一裁定。 -->
<template>
  <el-dialog v-model="visible" append-to-body :close-on-click-modal="false" width="min(720px, calc(100vw - 48px))">
    <template #header="{ titleId, titleClass }">
      <div class="grant-header">
        <span :id="titleId" :class="titleClass">用户处罚</span>
        <div v-if="presetUser" class="grant-target-chip">
          <span class="grant-target-chip__avatar">
            <img v-if="targetAvatar" alt="" :src="targetAvatar" @error="onAvatarError" />
            <template v-else>{{ targetInitial }}</template>
          </span>
          <span class="grant-target-chip__name">{{ targetDisplayName }}</span>
          <span v-if="targetAccount" class="grant-target-chip__account">{{ targetAccount }}</span>
          <span class="grant-target-chip__role">注册会员</span>
        </div>
      </div>
    </template>

    <el-form ref="formRef" label-position="top" :model="form" :rules="rules">
      <el-form-item label="处罚类型" prop="type">
        <el-radio-group v-model="form.type">
          <el-radio v-for="item in typeOptions" :key="item.value" :value="item.value">{{ item.label }}（{{ item.badge }}）</el-radio>
        </el-radio-group>
        <div class="grant-hint">{{ selectedType.scope }}；{{ selectedType.note }}</div>
      </el-form-item>

      <el-form-item label="处罚时长" prop="duration">
        <div class="grant-duration-row">
          <el-select v-model="form.duration" class="grant-duration-row__select" placeholder="请选择处罚时长">
            <el-option v-for="item in durationOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
          <el-date-picker
            v-if="form.duration === UserRestrictionDurationEnum.CUSTOM"
            v-model="form.endTime"
            class="grant-duration-row__picker"
            :default-time="customDefaultTime"
            :disabled-date="disablePastDate"
            placeholder="选择截止时间"
            type="datetime"
            value-format="YYYY-MM-DD HH:mm:ss"
          />
          <div v-else class="grant-duration-row__preview">
            <el-icon><Clock /></el-icon>
            <span>{{ durationPreview }}</span>
          </div>
        </div>
        <div class="grant-hint">到期自动恢复，无需重新登录；同档处罚未到期时从原到期时间顺延。</div>
      </el-form-item>

      <el-form-item label="处罚原因" prop="reason">
        <el-input
          v-model="form.reason"
          maxlength="255"
          :rows="3"
          resize="none"
          show-word-limit
          placeholder="写清具体违规事实，例如：在评论区多次发布广告引流"
          type="textarea"
        />
        <div class="grant-hint">将原文展示给被处罚用户，并写入站内「账号处罚」通知。</div>
      </el-form-item>
    </el-form>

    <template #footer>
      <div class="grant-footer">
        <el-button :loading="submitting" type="danger" @click="submit">确认处罚</el-button>
        <el-button @click="visible = false">取 消</el-button>
      </div>
    </template>
  </el-dialog>

  <GrantConfirmDialog
    v-model="confirmOpen"
    :duration="form.duration"
    :end-time="form.endTime"
    :reason="form.reason.trim()"
    :submitting="submitting"
    :type="form.type"
    :user="presetUser"
    @confirm="confirmGrant"
  />
</template>

<script setup lang="ts">
import { Clock } from '@element-plus/icons-vue';
import {
  USER_RESTRICTION_DURATION_LABELS,
  USER_RESTRICTION_DURATION_MS,
  USER_RESTRICTION_TYPE_LABELS,
  UserRestrictionDurationEnum,
  UserRestrictionTypeEnum
} from '@nest-article/shared';
import { useSubmitLock } from '@nest-article/ui';
import { formatDateTime } from '@nest-article/utils';

import { grantRestriction } from '@/api/system/restriction';
import { restrictionTypeLabel } from '@/composables/system/useRestrictionAdmin';

import GrantConfirmDialog from './GrantConfirmDialog.vue';
import { useRestrictionTarget } from './useRestrictionTarget';

import type { RestrictionTargetUser } from './useRestrictionTarget';

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    presetUser?: RestrictionTargetUser | null;
    /** 预填的处罚类型（默认禁评，更轻的处罚作为初始选择） */
    presetType?: string;
  }>(),
  { presetUser: null, presetType: UserRestrictionTypeEnum.COMMENT }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean);
  (e: 'success'): void;
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value)
});

const formRef = ref();
// 确认处罚提交锁：用户在确认弹窗里点「确认处罚」的同一时刻同步上锁（表单校验、打开确认弹窗不上锁）；
// submitting 即确认弹窗「确认处罚」与表单弹窗「确认处罚」的 loading，处罚请求结束才解锁，进行中的重复点击由锁忽略
const { busy: submitting, run: runGrant } = useSubmitLock();
const confirmOpen = ref(false);
const form = reactive<{
  type: string;
  duration: string;
  endTime: string;
  reason: string;
}>({
  type: UserRestrictionTypeEnum.COMMENT,
  duration: UserRestrictionDurationEnum.SEVEN_DAYS,
  endTime: '',
  reason: ''
});

const rules = {
  type: [{ required: true, message: '请选择处罚类型', trigger: 'change' }],
  duration: [{ required: true, message: '请选择处罚时长', trigger: 'change' }],
  reason: [
    { required: true, whitespace: true, message: '请填写处罚原因', trigger: 'blur' },
    { max: 255, message: '处罚原因不能超过 255 字', trigger: 'blur' }
  ]
};

const typeOptions = [
  {
    value: UserRestrictionTypeEnum.COMMENT,
    label: USER_RESTRICTION_TYPE_LABELS[UserRestrictionTypeEnum.COMMENT],
    badge: '轻档',
    scope: '仅限制评论与回复，其余功能不受影响',
    note: '生效期间可升级为禁言'
  },
  {
    value: UserRestrictionTypeEnum.MUTE,
    label: USER_RESTRICTION_TYPE_LABELS[UserRestrictionTypeEnum.MUTE],
    badge: '重档',
    scope: '限制评论、回复、发文与专栏',
    note: '生效中不能再叠加禁评'
  }
];
const selectedType = computed(() => typeOptions.find((item) => item.value === form.type) || typeOptions[0]);

const durationOptions = Object.values(UserRestrictionDurationEnum).map((value) => ({
  value,
  label: USER_RESTRICTION_DURATION_LABELS[value]
}));

const targetUserId = computed(() => props.presetUser?.userId);

const {
  displayName: targetDisplayName,
  account: targetAccount,
  initial: targetInitial,
  avatarUrl: targetAvatar,
  resetAvatar,
  onAvatarError
} = useRestrictionTarget(() => props.presetUser);

const durationPreview = computed(() => {
  if (form.duration === UserRestrictionDurationEnum.PERMANENT) {
    return '永久生效，需管理员手动解除';
  }
  const ms = (USER_RESTRICTION_DURATION_MS as Record<string, number>)[form.duration];
  return ms ? `预计解除时间：${formatDateTime(Date.now() + ms)}` : '';
});

/** 自定义截止时间默认落在当天 23:59:59，避免选日期后变成零点生效截止 */
const customDefaultTime = new Date(2000, 0, 1, 23, 59, 59);
const disablePastDate = (date: Date) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return date.getTime() < today.getTime();
};
const parseEndTime = (value: string) => new Date(value.replace(' ', 'T'));

const resetForm = () => {
  form.type = props.presetType || UserRestrictionTypeEnum.COMMENT;
  form.duration = UserRestrictionDurationEnum.SEVEN_DAYS;
  form.endTime = '';
  form.reason = '';
  resetAvatar();
  nextTick(() => formRef.value?.clearValidate?.());
};

watch(
  () => props.modelValue,
  (open) => {
    if (open) resetForm();
  }
);

const submit = async () => {
  const valid = await formRef.value?.validate?.().catch(() => false);
  if (!valid || !targetUserId.value) return;
  if (form.duration === UserRestrictionDurationEnum.CUSTOM) {
    if (!form.endTime) {
      ElMessage.warning('请选择自定义截止时间');
      return;
    }
    if (parseEndTime(form.endTime).getTime() <= Date.now()) {
      ElMessage.warning('自定义截止时间必须晚于当前时间');
      return;
    }
  }
  confirmOpen.value = true;
};

// 确认弹窗点「确认处罚」后提交：入口同步上锁（runGrant 在点击的同一时刻上锁，不落在请求之后）
const confirmGrant = () =>
  runGrant(async () => {
    if (!targetUserId.value) return;
    const typeLabel = restrictionTypeLabel(form.type);
    try {
      await grantRestriction({
        userId: targetUserId.value,
        type: form.type,
        duration: form.duration,
        ...(form.duration === UserRestrictionDurationEnum.CUSTOM
          ? { endTime: parseEndTime(form.endTime).toISOString() }
          : {}),
        reason: form.reason.trim()
      });
      ElMessage.success(`已对该用户执行${typeLabel}，站内处罚通知已发送`);
      confirmOpen.value = false;
      visible.value = false;
      emit('success');
    } catch {
      /* 请求层已弹出服务端提示；关闭确认层回到表单保留填写现场，便于调整后重试 */
      confirmOpen.value = false;
    }
  });
</script>

<style lang="scss">
@use './_grant-dialog.scss' as *;

.grant-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
}

.grant-target-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 4px 10px 4px 4px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 999px;
  background-color: var(--el-fill-color-lighter);
  line-height: 1.4;

  &__avatar {
    @include grant-target-avatar(26px);
  }

  &__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 140px;
    font-size: 13px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__account {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 180px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  &__role {
    flex-shrink: 0;
    margin-left: 2px;
    padding: 1px 7px;
    border-radius: 999px;
    background-color: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
    font-size: 11px;
    line-height: 1.5;
  }
}

.grant-duration-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;

  &__select {
    flex: 0 0 240px;
  }

  &__picker.el-date-editor {
    flex: 1;
    width: auto;
    min-width: 0;
  }

  &__preview {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    min-height: 32px;
    padding: 6px 12px;
    border-radius: 8px;
    background-color: var(--el-fill-color-lighter);
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--el-text-color-regular);

    .el-icon {
      flex-shrink: 0;
      font-size: 14px;
      color: var(--el-color-primary);
    }
  }
}

.grant-hint {
  width: 100%;
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

.grant-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

@media (max-width: 520px) {
  .grant-duration-row {
    flex-wrap: wrap;

    &__select,
    &__picker.el-date-editor,
    &__preview {
      flex: 1 1 100%;
    }
  }
}
</style>
