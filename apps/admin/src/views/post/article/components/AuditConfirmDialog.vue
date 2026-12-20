<!-- 审核结论二次确认弹窗（通过 / 驳回共用）：
     不再用 ElMessageBox + 大段纯文本换行；改成结构化排版——标题与图标、文章名、结果影响说明、
     AI 风险提示块（仅通过且中/高风险时）、驳回批注/备注说明，底部危险/主按钮区分动作。
     点「确定」后弹窗不自行收起：只 emit confirm，由父级的提交锁同步上锁并回传 submitting，
     确定按钮在请求期间保持 loading、取消不可点，请求结束（成功 / 失败）后由父级收起。 -->
<template>
  <el-dialog v-model="visible" append-to-body align-center class="audit-confirm-dialog" :close-on-click-modal="false" width="min(500px, calc(100vw - 32px))">
    <template #header>
      <div class="audit-confirm__header" :class="isApprove ? 'is-approve' : 'is-reject'">
        <span class="audit-confirm__icon">
          <el-icon><component :is="isApprove ? CircleCheckFilled : CircleCloseFilled" /></el-icon>
        </span>
        <div class="audit-confirm__heading">
          <div class="audit-confirm__eyebrow">{{ isApprove ? '通过确认' : '驳回确认' }}</div>
          <h3 class="audit-confirm__title">{{ isApprove ? `确认通过${targetName}` : `确认驳回${targetName}` }}？</h3>
        </div>
      </div>
    </template>

    <div class="audit-confirm__body">
      <div class="audit-confirm__article">《{{ title }}》</div>

      <template v-if="isApprove">
        <div class="audit-confirm__effect" :class="{ 'is-offline': offline }">
          <el-icon><InfoFilled /></el-icon>
          <span>{{ effectText }}</span>
        </div>

        <div v-if="aiRiskTone" class="audit-confirm__risk" :class="`is-${aiRiskTone}`">
          <div class="audit-confirm__risk-head">
            <el-icon><WarningFilled /></el-icon>
            <span class="audit-confirm__risk-title">AI 风险提示</span>
            <el-tag :type="riskTagType(riskLevel)" disable-transitions effect="dark" size="small">{{ riskLabel(riskLevel) }}</el-tag>
          </div>
          <p class="audit-confirm__risk-reason">{{ aiReason || 'AI 未给出具体理由' }}</p>
          <p class="audit-confirm__risk-foot">AI 结论仅供参考，请确认已人工核对正文。</p>
        </div>
      </template>

      <template v-else>
        <div class="audit-confirm__effect" :class="{ 'is-reject': acceptedCount > 0 }">
          <el-icon><InfoFilled /></el-icon>
          <span>{{ rejectEffectText }}</span>
        </div>

        <div v-if="remark" class="audit-confirm__remark">
          <div class="audit-confirm__remark-label">总体备注</div>
          <div class="audit-confirm__remark-text">{{ remark }}</div>
        </div>

        <p class="audit-confirm__hint">审核结果会通过系统通知发送给作者。</p>
      </template>
    </div>

    <template #footer>
      <div class="audit-confirm__footer">
        <el-button :disabled="submitting" @click="visible = false">取 消</el-button>
        <el-button :loading="submitting" :type="isApprove ? 'primary' : 'danger'" @click="confirm">
          {{ isApprove ? '确定通过' : '确定驳回' }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup>
import { CircleCheckFilled, CircleCloseFilled, InfoFilled, WarningFilled } from '@element-plus/icons-vue';
import { AuditReviewActionEnum, AuditRiskLevelEnum } from '@nest-article/shared';

import { riskLabel, riskTagType } from '@/composables/post/auditOptions';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  action: { type: String, default: AuditReviewActionEnum.APPROVE },
  title: { type: String, default: '' },
  targetName: { type: String, default: '这篇文章' },
  // 通过后会发生什么（首次发布对外发布 / 修改稿替换线上 / 已下架保持下架）
  effectText: { type: String, default: '' },
  offline: { type: Boolean, default: false },
  riskLevel: { type: String, default: null },
  aiReason: { type: String, default: '' },
  // 驳回时确认的「要求修改」批注条数（>0 时说明会把批注反馈给作者）
  acceptedCount: { type: Number, default: 0 },
  // 驳回时填写的总体备注（有值时展示在弹窗内）
  remark: { type: String, default: '' },
  // 审核请求进行中（父级提交锁的 busy）：确定按钮 loading、取消不可点；弹窗开着但还没点确定时为 false
  submitting: { type: Boolean, default: false }
});

const emit = defineEmits(['update:modelValue', 'confirm']);

const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
});

const isApprove = computed(() => props.action === AuditReviewActionEnum.APPROVE);
const aiRiskTone = computed(() => {
  if (!isApprove.value || ![AuditRiskLevelEnum.MEDIUM, AuditRiskLevelEnum.HIGH].includes(props.riskLevel)) return '';
  return props.riskLevel === AuditRiskLevelEnum.HIGH ? 'danger' : 'warning';
});
const rejectEffectText = computed(() => (props.acceptedCount > 0 ? `将退回作者修改，并把 ${props.acceptedCount} 条「要求修改」批注反馈给作者。` : '将退回作者修改。'));

// 只通知父级、不自行收起：emit 是同步调用，父级的提交锁在这次点击的同一时刻上锁并回传 submitting，
// 请求期间弹窗保持打开（确定按钮 loading），请求结束后由父级收起
const confirm = () => {
  emit('confirm');
};
</script>

<style lang="scss">
.audit-confirm-dialog.el-dialog {
  // 覆写全局「弹窗贴近顶部 margin-top:6vh !important」，让 align-center 的 flex 居中真正生效
  margin: auto !important;
  padding: 0;
  overflow: hidden;
  border-radius: 14px;
  box-shadow: 0 18px 48px rgba(31, 35, 41, 0.18);

  .el-dialog__header {
    padding: 22px 24px 0;
    margin-right: 0;
  }

  .el-dialog__headerbtn {
    top: 16px;
    right: 16px;
    width: 32px;
    height: 32px;
    border-radius: 8px;
    font-size: 18px;

    &:hover {
      background-color: var(--el-fill-color-light);
    }
  }

  .el-dialog__body {
    padding: 14px 24px 20px;
  }

  .el-dialog__footer {
    padding: 0 24px 20px;
  }
}

.audit-confirm {
  &__header {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding-right: 24px;
  }

  &__icon {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 38px;
    margin-top: 1px;
    border-radius: 10px;
    font-size: 24px;
  }

  &__header.is-approve &__icon {
    color: var(--el-color-success);
    background-color: var(--el-color-success-light-9);
  }

  &__header.is-reject &__icon {
    color: var(--el-color-danger);
    background-color: var(--el-color-danger-light-9);
  }

  &__heading {
    min-width: 0;
  }

  &__eyebrow {
    margin-bottom: 2px;
    font-size: 12px;
    letter-spacing: 0.04em;
    color: var(--el-text-color-secondary);
  }

  &__title {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    line-height: 1.45;
    color: var(--el-text-color-primary);
  }

  &__body {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  &__article {
    font-size: 16px;
    font-weight: 600;
    line-height: 1.5;
    color: var(--el-text-color-primary);
    overflow-wrap: anywhere;
  }

  &__effect {
    --effect-accent: var(--el-color-primary);
    --effect-soft: var(--el-color-primary-light-9);
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 8px;
    background-color: var(--effect-soft);
    font-size: 13px;
    line-height: 1.65;
    color: var(--el-text-color-regular);

    .el-icon {
      flex-shrink: 0;
      margin-top: 3px;
      font-size: 15px;
      color: var(--effect-accent);
    }

    &.is-offline {
      --effect-accent: var(--el-color-warning);
      --effect-soft: var(--el-color-warning-light-9);
      color: var(--el-color-warning-dark-2);
    }

    &.is-reject {
      --effect-accent: var(--el-color-danger);
      --effect-soft: var(--el-color-danger-light-9);
      color: var(--el-color-danger-dark-2);
    }
  }

  &__risk {
    --risk-tone: var(--el-color-warning);
    padding: 12px 14px;
    border: 1px solid var(--el-color-warning-light-7);
    border-radius: 8px;
    background-color: var(--el-color-warning-light-9);

    &.is-danger {
      --risk-tone: var(--el-color-danger);
      border-color: var(--el-color-danger-light-7);
      background-color: var(--el-color-danger-light-9);
    }
  }

  &__risk-head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--el-text-color-primary);

    .el-icon {
      font-size: 16px;
      color: var(--risk-tone);
    }
  }

  &__risk-reason {
    margin: 8px 0 0;
    font-size: 13px;
    line-height: 1.7;
    color: var(--el-text-color-regular);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  &__risk-foot {
    margin: 9px 0 0;
    padding-top: 8px;
    border-top: 1px dashed var(--el-border-color);
    font-size: 12px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
  }

  &__remark {
    padding: 10px 12px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
    background-color: var(--el-fill-color-lighter);
  }

  &__remark-label {
    margin-bottom: 4px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  &__remark-text {
    font-size: 13px;
    line-height: 1.65;
    color: var(--el-text-color-regular);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  &__hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
  }

  &__footer {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
  }
}
</style>
