<!-- 新增用户处罚弹窗：禁评（轻档，仅拦评论/回复）或禁言（重档，同时拦发文/更新/审核提交）。
     从用户管理行进入时目标用户已确定，标题栏内直接展示用户信息胶囊；从处罚页独立新增时先搜索选择纯注册会员。
     提交前弹出结构化确认（对象、类型、时长、原因与生效提示）；同档顺延/升档/禁言生效中拒绝重复禁评均由服务端统一裁定。 -->
<template>
  <el-dialog v-model="visible" align-center append-to-body class="grant-dialog" :close-on-click-modal="false" width="min(720px, calc(100vw - 48px))">
    <template #header>
      <div class="grant-header">
        <div class="grant-header__heading">
          <span class="grant-header__icon">
            <el-icon><WarningFilled /></el-icon>
          </span>
          <h3 class="grant-header__title">{{ hasPreset ? '用户处罚' : '新增处罚' }}</h3>
        </div>
        <div v-if="hasPreset" class="grant-target-chip">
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

    <el-form ref="formRef" class="grant-form" label-position="top" :model="form" :rules="rules">
      <el-form-item v-if="!hasPreset" label="处罚用户" prop="userId">
        <el-select
          v-model="form.userId"
          :loading="membersLoading"
          filterable
          :remote-method="loadMembers"
          remote
          reserve-keyword
          placeholder="输入昵称或账号搜索注册会员"
          style="width: 100%"
          @focus="ensureMemberOptions"
        >
          <el-option v-for="item in memberOptions" :key="item.userId" :label="formatMember(item)" :value="item.userId" />
        </el-select>
        <div class="grant-hint">仅可处罚普通注册会员。</div>
      </el-form-item>

      <el-form-item label="处罚类型" prop="type">
        <el-radio-group v-model="form.type" class="grant-types">
          <el-radio v-for="item in typeOptions" :key="item.value" :value="item.value" class="grant-type">
            <span class="grant-type__icon">
              <el-icon><component :is="item.icon" /></el-icon>
            </span>
            <span class="grant-type__body">
              <span class="grant-type__head">
                <span class="grant-type__title">{{ item.label }}</span>
                <span class="grant-type__badge">{{ item.badge }}</span>
              </span>
              <span class="grant-type__scope">{{ item.scope }}</span>
              <span class="grant-type__note">{{ item.note }}</span>
            </span>
            <el-icon v-if="form.type === item.value" class="grant-type__check"><CircleCheckFilled /></el-icon>
          </el-radio>
        </el-radio-group>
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
        <el-button @click="visible = false">取 消</el-button>
        <el-button :loading="submitting" type="danger" @click="submit">确认处罚</el-button>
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
    :user="selectedMember"
    @confirm="confirmGrant"
  />
</template>

<script setup lang="ts">
import { ChatDotRound, CircleCheckFilled, Clock, Mute, WarningFilled } from '@element-plus/icons-vue';
import {
  USER_RESTRICTION_DURATION_LABELS,
  USER_RESTRICTION_DURATION_MS,
  USER_RESTRICTION_TYPE_LABELS,
  UserRestrictionDurationEnum,
  UserRestrictionTypeEnum
} from '@nest-article/shared';
import { formatDateTime } from '@nest-article/utils';

import { grantRestriction, searchRestrictionMembers, type RestrictionMemberOption } from '@/api/system/restriction';
import { restrictionTypeLabel } from '@/composables/system/useRestrictionAdmin';

import GrantConfirmDialog from './GrantConfirmDialog.vue';
import { restrictionTargetAccount, restrictionTargetName, useRestrictionTarget } from './useRestrictionTarget';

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
  (e: 'update:modelValue', value: boolean): void;
  (e: 'success'): void;
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value)
});

const formRef = ref();
const submitting = ref(false);
const confirmOpen = ref(false);
const membersLoading = ref(false);
const memberOptions = ref<RestrictionMemberOption[]>([]);
const form = reactive<{
  userId: number | undefined;
  type: string;
  duration: string;
  endTime: string;
  reason: string;
}>({
  userId: undefined,
  type: UserRestrictionTypeEnum.COMMENT,
  duration: UserRestrictionDurationEnum.SEVEN_DAYS,
  endTime: '',
  reason: ''
});

const rules = {
  userId: [{ required: true, message: '请选择处罚用户', trigger: 'change' }],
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
    icon: ChatDotRound,
    scope: '仅限制评论与回复，其余功能不受影响',
    note: '生效期间可升级为禁言'
  },
  {
    value: UserRestrictionTypeEnum.MUTE,
    label: USER_RESTRICTION_TYPE_LABELS[UserRestrictionTypeEnum.MUTE],
    badge: '重档',
    icon: Mute,
    scope: '限制评论、回复、发文与专栏',
    note: '生效中不能再叠加禁评'
  }
];

const durationOptions = Object.values(UserRestrictionDurationEnum).map((value) => ({
  value,
  label: USER_RESTRICTION_DURATION_LABELS[value]
}));

const hasPreset = computed(() => !!props.presetUser?.userId);
const formatMember = (member?: RestrictionTargetUser | null) => {
  if (!member) return '';
  const account = restrictionTargetAccount(member);
  return account ? `${restrictionTargetName(member)}（${account}）` : restrictionTargetName(member);
};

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

const selectedMember = computed(
  () => props.presetUser || memberOptions.value.find((item) => item.userId === form.userId) || null
);

const resetForm = () => {
  form.userId = props.presetUser?.userId;
  form.type = props.presetType || UserRestrictionTypeEnum.COMMENT;
  form.duration = UserRestrictionDurationEnum.SEVEN_DAYS;
  form.endTime = '';
  form.reason = '';
  memberOptions.value = [];
  resetAvatar();
  nextTick(() => formRef.value?.clearValidate?.());
};

watch(
  () => props.modelValue,
  (open) => {
    if (open) resetForm();
  }
);

const loadMembers = async (keyword = '') => {
  membersLoading.value = true;
  try {
    const res = await searchRestrictionMembers(keyword);
    memberOptions.value = res.data ?? [];
  } catch {
    /* 请求层已提示错误，保留当前候选项 */
  } finally {
    membersLoading.value = false;
  }
};

const ensureMemberOptions = () => {
  if (!memberOptions.value.length) loadMembers('');
};

const submit = async () => {
  const valid = await formRef.value?.validate?.().catch(() => false);
  if (!valid) return;
  if (!form.userId) return;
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

const confirmGrant = async () => {
  if (!form.userId) return;
  const typeLabel = restrictionTypeLabel(form.type);
  submitting.value = true;
  try {
    await grantRestriction({
      userId: form.userId,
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
  } finally {
    submitting.value = false;
  }
};
</script>

<style lang="scss">
@use './_grant-dialog.scss' as *;

.grant-dialog.el-dialog {
  @include grant-dialog-chrome(18px 24px 20px, 14px 24px 18px, true);
}

.grant-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
  padding-right: 36px;

  &__heading {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  &__icon {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 9px;
    font-size: 18px;
    color: var(--el-color-warning);
    background-color: var(--el-color-warning-light-9);
  }

  &__title {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    line-height: 1.4;
    color: var(--el-text-color-primary);
    white-space: nowrap;
  }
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

.grant-form {
  .el-form-item {
    margin-bottom: 20px;

    &:last-child {
      margin-bottom: 4px;
    }
  }

  .el-form-item__label {
    height: auto;
    margin-bottom: 8px;
    padding: 0 0 0 2px;
    font-size: 13px;
    font-weight: 600;
    line-height: 1.4;
    color: var(--el-text-color-regular);
  }
}

.grant-types {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: stretch;
  gap: 12px;
  width: 100%;
}

.grant-type.el-radio {
  position: relative;
  display: flex;
  align-items: flex-start;
  align-self: stretch;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  margin: 0;
  padding: 14px;
  border: 1px solid var(--el-border-color);
  border-radius: 12px;
  background-color: var(--el-bg-color);
  white-space: normal;
  transition:
    border-color 0.18s ease,
    background-color 0.18s ease,
    box-shadow 0.18s ease;

  &:hover {
    border-color: var(--el-color-primary-light-5);
  }

  .el-radio__input {
    display: none;
  }

  .el-radio__label {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    width: 100%;
    padding-left: 0;
    font-weight: inherit;
    line-height: normal;
    color: inherit;
    white-space: normal;
  }

  &.is-checked {
    border-color: var(--el-color-primary);
    background-color: var(--el-color-primary-light-9);
    box-shadow: 0 0 0 3px var(--el-color-primary-light-9);

    .grant-type__icon {
      background-color: var(--el-bg-color);
      color: var(--el-color-primary);
    }

    .grant-type__badge {
      background-color: var(--el-bg-color);
      color: var(--el-color-primary);
    }
  }
}

.grant-type__icon {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background-color: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
  font-size: 18px;
  transition:
    background-color 0.18s ease,
    color 0.18s ease;
}

.grant-type__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding-right: 14px;
}

.grant-type__head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.grant-type__title {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--el-text-color-primary);
}

.grant-type__badge {
  padding: 1px 7px;
  border-radius: 999px;
  background-color: var(--el-fill-color);
  color: var(--el-text-color-secondary);
  font-size: 11px;
  line-height: 1.5;
  transition:
    background-color 0.18s ease,
    color 0.18s ease;
}

.grant-type__scope {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
}

.grant-type__note {
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

.grant-type__check {
  position: absolute;
  top: 10px;
  right: 10px;
  font-size: 16px;
  color: var(--el-color-primary);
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
  .grant-types {
    grid-template-columns: 1fr;
  }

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
