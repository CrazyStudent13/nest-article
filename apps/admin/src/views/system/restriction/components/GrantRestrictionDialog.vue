<!-- 新增用户处罚弹窗：禁评（轻档，仅拦评论/回复）或禁言（重档，同时拦发文/更新/审核提交）。
     从用户管理行进入时目标用户已确定，标题直接展示账号、不再重复选择；从处罚页独立新增时先搜索选择纯注册会员。
     提交前的二次确认写清处罚类型、对象、时长与原因；同档顺延/升档/禁言生效中拒绝重复禁评均由服务端统一裁定。 -->
<template>
  <el-dialog v-model="visible" append-to-body :close-on-click-modal="false" :title="dialogTitle" width="600px">
    <el-form ref="formRef" :model="form" :rules="rules" label-width="96px">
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
          <el-radio v-for="item in typeOptions" :key="item.value" :label="item.value" border>
            <span class="grant-type__label">{{ item.label }}</span>
            <el-tag :type="item.tag" effect="light" size="small">{{ item.badge }}</el-tag>
          </el-radio>
        </el-radio-group>
        <div class="grant-scope" :class="{ 'is-danger': form.type === UserRestrictionTypeEnum.MUTE }">
          {{ selectedType.summary }}
        </div>
      </el-form-item>

      <el-form-item label="处罚时长" prop="duration">
        <el-select v-model="form.duration" placeholder="请选择处罚时长" style="width: 240px">
          <el-option v-for="item in durationOptions" :key="item.value" :label="item.label" :value="item.value" />
        </el-select>
        <el-date-picker
          v-if="form.duration === UserRestrictionDurationEnum.CUSTOM"
          v-model="form.endTime"
          class="grant-custom-time"
          placeholder="选择截止时间"
          type="datetime"
          value-format="YYYY-MM-DD HH:mm:ss"
        />
        <div class="grant-hint">
          到期自动恢复，无需重新登录；同档处罚未到期时从原到期时间顺延。
        </div>
      </el-form-item>

      <el-form-item label="处罚原因" prop="reason">
        <el-input
          v-model="form.reason"
          maxlength="255"
          :rows="3"
          show-word-limit
          placeholder="写清具体违规事实，例如：在评论区多次发布广告引流"
          type="textarea"
        />
        <div class="grant-hint">将原文展示给被处罚用户，并写入站内「账号处罚」通知。</div>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">取 消</el-button>
      <el-button :loading="submitting" type="danger" @click="submit">确认处罚</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import {
  USER_RESTRICTION_DURATION_LABELS,
  USER_RESTRICTION_TYPE_LABELS,
  UserRestrictionDurationEnum,
  UserRestrictionTypeEnum
} from '@nest-article/shared';
import { formatDateTime } from '@nest-article/utils';

import { grantRestriction, searchRestrictionMembers, type RestrictionMemberOption } from '@/api/system/restriction';

import type { UserRestrictionDurationEnum as DurationType, UserRestrictionTypeEnum as TypeType } from '@nest-article/shared';

interface PresetMember {
  userId: number;
  userName?: string;
  nickName?: string;
}

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    presetUser?: PresetMember | null;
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
    tag: 'warning' as const,
    summary: '仅限制评论和回复，其余功能不受影响；生效期间可升为禁言。'
  },
  {
    value: UserRestrictionTypeEnum.MUTE,
    label: USER_RESTRICTION_TYPE_LABELS[UserRestrictionTypeEnum.MUTE],
    badge: '重档',
    tag: 'danger' as const,
    summary: '限制评论/回复、发文与专栏，其余功能不受影响；禁言生效中不能再叠加禁评。'
  }
];

const durationOptions = (
  Object.values(UserRestrictionDurationEnum) as DurationType[]
).map((value) => ({
  value,
  label: USER_RESTRICTION_DURATION_LABELS[value as UserRestrictionDurationEnum]
}));

const selectedType = computed(() => typeOptions.find((item) => item.value === form.type) || typeOptions[0]);
const hasPreset = computed(() => !!props.presetUser?.userId);
const formatMember = (member?: PresetMember | RestrictionMemberOption | null) => {
  if (!member) return '';
  const nickName = (member.nickName || '').trim();
  const userName = (member.userName || '').trim();
  if (nickName && userName && nickName !== userName) return `${nickName}（${userName}）`;
  return userName || nickName || `用户 #${member.userId}`;
};
const dialogTitle = computed(() => (hasPreset.value ? `新增用户处罚 · ${formatMember(props.presetUser)}` : '新增用户处罚'));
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
    if (new Date(form.endTime.replace(' ', 'T')).getTime() <= Date.now()) {
      ElMessage.warning('自定义截止时间必须晚于当前时间');
      return;
    }
  }
  const targetLabel = selectedMember.value ? formatMember(selectedMember.value) : `用户 #${form.userId}`;
  const typeLabel = USER_RESTRICTION_TYPE_LABELS[form.type as TypeType] || form.type;
  const durationLabel = USER_RESTRICTION_DURATION_LABELS[form.duration as UserRestrictionDurationEnum] || form.duration;
  const timeText =
    form.duration === UserRestrictionDurationEnum.CUSTOM ? `${durationLabel}：${formatDateTime(form.endTime)}` : durationLabel;
  try {
    await ElMessageBox.confirm(
      `确认对「${targetLabel}」处以【${typeLabel}】吗？处罚时长：${timeText}。原因：${form.reason.trim()}。生效后会立即限制相关操作并发送站内通知，请确认事实与原因无误。`,
      '确认用户处罚',
      { confirmButtonText: '确认处罚', cancelButtonText: '取消', type: 'warning' }
    );
  } catch {
    return;
  }

  submitting.value = true;
  try {
    await grantRestriction({
      userId: form.userId,
      type: form.type,
      duration: form.duration,
      ...(form.duration === UserRestrictionDurationEnum.CUSTOM
        ? { endTime: new Date(form.endTime.replace(' ', 'T')).toISOString() }
        : {}),
      reason: form.reason.trim()
    });
    ElMessage.success(`已对该用户执行${typeLabel}，站内处罚通知已发送`);
    visible.value = false;
    emit('success');
  } catch {
    /* 业务失败（非会员、已有更重处罚、时间非法等）由请求层弹出服务端提示，保留填写现场 */
  } finally {
    submitting.value = false;
  }
};
</script>

<style lang="scss" scoped>
.grant-hint {
  width: 100%;
  margin-top: 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}

.grant-types {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;

  :deep(.el-radio) {
    height: auto;
    min-height: 36px;
    margin-right: 0;
    padding: 7px 12px;
  }
}

.grant-type__label {
  margin-right: 6px;
  font-weight: 600;
}

.grant-scope {
  width: 100%;
  margin-top: 8px;
  padding: 8px 12px;
  border-radius: 6px;
  background: var(--el-color-warning-light-9);
  color: var(--el-text-color-regular);
  font-size: 13px;
  line-height: 1.65;

  &.is-danger {
    background: var(--el-color-danger-light-9);
  }
}

.grant-custom-time {
  margin-left: 10px;
  width: 200px !important;
}
</style>
