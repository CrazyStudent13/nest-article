<!-- 审核抽屉中间主区域：把 AI 结论与逐条命中放到最显眼的位置（元信息/历史/处理区退到右侧窄栏）。
     只展示 AI 结论与审核人的逐条处理状态；批注原文高亮、编辑批注文字、要求修改/忽略在带批注的全屏预览里操作。
     审核记录有 AI 命中时，所有命中都处理完（decision 非空）才允许提交最终结论；有「要求修改」时只能驳回。 -->
<template>
  <div class="opinion-panel">
    <div class="opinion-panel__head">
      <div class="opinion-panel__heading">
        <span class="opinion-panel__title">AI 审核意见</span>
        <el-tag :type="statusTagType" disable-transitions effect="light" size="small">{{ statusText }}</el-tag>
      </div>
      <div class="opinion-panel__head-actions">
        <el-button v-if="reanalyzable" :loading="reanalyzing" link size="small" type="primary" @click="emit('reanalyze')">重新分析</el-button>
        <el-button plain size="small" type="primary" @click="emit('view-detail', null)">查看全文</el-button>
      </div>
    </div>

    <!-- 出了结论：风险等级 + 总体理由做主视觉，命中逐条列在下方等待处理 -->
    <template v-if="hasVerdict">
      <div class="opinion-verdict" :class="`opinion-verdict--${riskTone}`">
        <div class="opinion-verdict__level">
          <span class="opinion-verdict__level-label">风险等级</span>
          <el-tag :type="riskTagType(verdict.riskLevel)" disable-transitions effect="dark" size="large">{{ riskLabel(verdict.riskLevel) || '未知' }}</el-tag>
        </div>
        <p class="opinion-verdict__reason">{{ verdict.reason || 'AI 未给出总体理由' }}</p>
        <div class="opinion-verdict__meta">
          <div class="opinion-verdict__tags">
            <span class="opinion-verdict__meta-label">命中分类</span>
            <template v-if="verdict.tags?.length">
              <el-tag v-for="tag in verdict.tags" :key="tag" disable-transitions effect="plain" size="small" type="warning">{{ tagName(tag) }}</el-tag>
            </template>
            <span v-else class="opinion-verdict__muted">无</span>
          </div>
          <span v-if="metaText" class="opinion-verdict__meta-text">{{ metaText }}</span>
        </div>
      </div>

      <!-- 截断 / 图片提醒：AI 没看到的部分必须人工看详情 -->
      <el-alert v-if="verdict.truncated" class="opinion-panel__alert" :closable="false" show-icon title="正文超过送审长度上限，结尾部分没有送审，请人工查看尾部内容" type="warning" />
      <el-alert v-if="verdict.imageCount > 0" class="opinion-panel__alert" :closable="false" show-icon :title="`正文含 ${verdict.imageCount} 张图片：图片不在 AI 审核范围内，请人工查看。`" type="warning" />

      <div v-if="hits.length" class="opinion-hits">
        <div class="opinion-hits__head">
          <div class="opinion-hits__summary">
            <span class="opinion-hits__title">逐条批注</span>
            <span class="opinion-hits__count">共 {{ hits.length }} 条</span>
            <span v-if="actionable" class="opinion-hits__progress" :class="{ 'is-done': summary.allHandled }">已处理 {{ summary.handled }}/{{ hits.length }}</span>
          </div>
          <el-button v-if="actionable" :disabled="summary.allIgnored" size="small" @click="emit('ignore-all')">全部忽略</el-button>
        </div>
        <p v-if="actionable" class="opinion-hits__tip">点「查看详情」到原文里看标红位置并逐条选择「要求修改」或「忽略」；全部处理完才能提交审核结论。</p>
        <p v-else class="opinion-hits__tip">本条审核已办结，以下为审核时对每条 AI 批注的最终处理。</p>

        <div class="opinion-hit-list">
          <div v-for="(hit, index) in hits" :key="index" class="opinion-hit" :class="`opinion-hit--${decisionState(index)}`">
            <div class="opinion-hit__top">
              <span class="opinion-hit__no">{{ index + 1 }}</span>
              <span class="opinion-hit__tag">{{ tagName(hit.tag) }}</span>
              <el-tag :type="decisionTagType(index)" disable-transitions effect="plain" size="small">{{ decisionLabel(index) }}</el-tag>
              <el-button class="opinion-hit__detail" link size="small" type="primary" @click="emit('view-detail', index)">
                {{ actionable ? '查看详情' : '查看批注' }}
              </el-button>
            </div>
            <p class="opinion-hit__excerpt">“{{ hit.excerpt }}”</p>
            <p v-if="hit.note" class="opinion-hit__note">{{ hit.note }}</p>
          </div>
        </div>

        <div v-if="actionable" class="opinion-hits__state" :class="`is-${summaryTone}`">
          <template v-if="!summary.allHandled">还有 {{ summary.pending }} 条 AI 批注待确认，全部处理完才能提交审核结论。</template>
          <template v-else-if="summary.accepted > 0">已确认 {{ summary.accepted }} 条「要求修改」，将随驳回反馈给作者；本次需「驳回」退回修改。</template>
          <template v-else>全部 AI 批注已忽略，可以通过并发布。</template>
        </div>
      </div>
      <div v-else class="opinion-empty">
        <div class="opinion-empty__title">AI 没有提出需要逐条处理的批注</div>
        <p class="opinion-empty__text">
          {{ actionable ? '可直接「通过并发布」；仍建议先点右上角「查看全文」核对截图、图片与 AI 未覆盖的内容。' : '本条记录没有需要审核人处理的 AI 批注。' }}
        </p>
      </div>

      <div class="opinion-panel__foot">AI 结论仅供参考，是否通过以人工审核为准。</div>
    </template>

    <!-- AI 未接入 / 未给出结论：不显示成“没问题”，提示人工查看全文 -->
    <div v-else class="opinion-pending">
      <template v-if="isDisabled">
        <div class="opinion-pending__title">AI 辅助审核未开启</div>
        <p>没有 AI 结论，不影响人工审核。请点「查看全文」人工审阅后作出结论。</p>
      </template>
      <template v-else-if="isRunning">
        <div class="opinion-pending__title">{{ statusText }}，结论稍后自动显示</div>
        <p>AI 正在分析这篇文章，结论出来后会自动刷新；在结论出来前也可先查看全文人工审阅。</p>
      </template>
      <template v-else-if="isFailed">
        <div class="opinion-pending__title">AI 未能给出结论，不影响人工审核</div>
        <p>请点「查看全文」人工审阅后作出结论。</p>
        <p v-if="aiError" class="opinion-pending__error">{{ aiError }}</p>
      </template>
      <template v-else>
        <div class="opinion-pending__title">AI 未给出结论</div>
        <p>不影响人工审核，请点「查看全文」人工审阅后作出结论。</p>
      </template>
      <div class="opinion-panel__foot">AI 结论仅供参考，是否通过以人工审核为准。</div>
    </div>
  </div>
</template>

<script setup>
import { AuditAiStatusEnum, AuditRiskLevelEnum } from '@nest-article/shared';
import { computed } from 'vue';

import { riskLabel, riskTagType } from '@/composables/post/auditOptions';
import { useAuditDict } from '@/composables/post/useAuditDict';

const props = defineProps({
  aiEnabled: { type: Boolean, default: true },
  aiStatus: { type: String, default: undefined },
  aiError: { type: String, default: undefined },
  // AI 风险结论（AuditAiVerdict 形状）；未出结论为 null
  verdict: { type: Object, default: null },
  categories: { type: Array, default: () => [] },
  reanalyzable: { type: Boolean, default: false },
  reanalyzing: { type: Boolean, default: false },
  // 与 verdict.hits 下标一一对应的审核人处理结果：'' 待确认 / 'accept' 要求修改 / 'ignore' 忽略
  decisions: { type: Array, default: () => [] },
  // 是否可操作（待审核记录）：已办结记录只读回查，不显示忽略按钮/处理提示
  actionable: { type: Boolean, default: false }
});

const emit = defineEmits(['reanalyze', 'view-detail', 'ignore-all']);

const { aiStatusLabel } = useAuditDict();

const isDisabled = computed(() => props.aiEnabled === false || props.aiStatus === AuditAiStatusEnum.DISABLED);
const isRunning = computed(() => props.aiStatus === AuditAiStatusEnum.PENDING || props.aiStatus === AuditAiStatusEnum.RUNNING);
const isFailed = computed(() => props.aiStatus === AuditAiStatusEnum.FAILED);
const hasVerdict = computed(() => !!props.verdict);
const hits = computed(() => props.verdict?.hits || []);

const statusTagType = computed(() => {
  if (hasVerdict.value) return 'success';
  if (isDisabled.value) return 'info';
  if (isFailed.value) return 'danger';
  if (isRunning.value) return 'primary';
  return 'info';
});

const statusText = computed(() => {
  if (hasVerdict.value) return '已出结论';
  if (isDisabled.value) return aiStatusLabel(AuditAiStatusEnum.DISABLED);
  return aiStatusLabel(props.aiStatus) || '—';
});

const metaText = computed(() => {
  const verdict = props.verdict || {};
  return [verdict.model ? `模型 ${verdict.model}` : '', verdict.ruleId ? `规则 #${verdict.ruleId}` : ''].filter(Boolean).join(' · ');
});

const riskTone = computed(() => {
  const level = props.verdict?.riskLevel;
  if (level === AuditRiskLevelEnum.HIGH) return 'danger';
  if (level === AuditRiskLevelEnum.MEDIUM) return 'warning';
  if (level === AuditRiskLevelEnum.LOW) return 'primary';
  return 'none';
});

const tagName = (key) => props.categories?.find((item) => item.key === key)?.name || key;

const DECISION_META = {
  accept: { label: '要求修改', state: 'accept', tagType: 'danger' },
  ignore: { label: '忽略', state: 'ignore', tagType: 'info' }
};
const PENDING_META = { label: '待确认', state: 'pending', tagType: 'warning' };

const decisionOf = (index) => props.decisions[index] || '';
const decisionMeta = (index) => DECISION_META[decisionOf(index)] || PENDING_META;
const decisionState = (index) => decisionMeta(index).state;
const decisionLabel = (index) => decisionMeta(index).label;
const decisionTagType = (index) => decisionMeta(index).tagType;

const summary = computed(() => {
  const list = hits.value.map((_, index) => decisionOf(index));
  const handled = list.filter(Boolean).length;
  const accepted = list.filter((decision) => decision === 'accept').length;
  return { handled, pending: list.length - handled, accepted, allHandled: handled === list.length, allIgnored: list.length > 0 && handled === list.length && accepted === 0 };
});
const summaryTone = computed(() => (!summary.value.allHandled ? 'pending' : summary.value.accepted > 0 ? 'danger' : 'success'));
</script>

<style lang="scss" scoped>
.opinion-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  // 父级 review-main 是纵向 flex 滚动容器：必须禁止本面板收缩，否则面板盒子只有一屏高，
  // 内容虽溢出可滚，但 sticky 头部会被面板底边提前顶走（滚到后半段就消失）
  flex-shrink: 0;
  min-height: 100%;
  padding: 20px 24px 22px;
  box-sizing: border-box;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background-color: var(--el-bg-color);

  &__head {
    // 中间主区域滚动时固定顶部标题栏（AI 审核意见 / 状态 / 重新分析 / 查看全文），不跟着命中列表滚走
    position: sticky;
    top: 0;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    margin: -20px -24px 0;
    padding: 16px 24px 10px;
    border-bottom: 1px solid var(--el-border-color-lighter);
    border-radius: 7px 7px 0 0;
    background-color: var(--el-bg-color);
  }

  &__heading {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  &__title {
    font-size: 18px;
    font-weight: 600;
    color: var(--el-text-color-primary);
    letter-spacing: 0.01em;
  }

  &__head-actions {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  &__alert {
    margin: 0;
  }

  &__foot {
    margin-top: auto;
    padding-top: 10px;
    border-top: 1px dashed var(--el-border-color-lighter);
    font-size: 12px;
    color: var(--el-text-color-placeholder);
  }
}

.opinion-verdict {
  --opinion-accent: var(--el-color-info);
  --opinion-accent-soft: var(--el-fill-color-light);
  padding: 18px 20px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-left: 4px solid var(--opinion-accent);
  border-radius: 8px;
  background: linear-gradient(180deg, var(--opinion-accent-soft) 0%, var(--el-bg-color) 74%);

  &--danger {
    --opinion-accent: var(--el-color-danger);
    --opinion-accent-soft: var(--el-color-danger-light-9);
  }

  &--warning {
    --opinion-accent: var(--el-color-warning);
    --opinion-accent-soft: var(--el-color-warning-light-9);
  }

  &--primary {
    --opinion-accent: var(--el-color-primary);
    --opinion-accent-soft: var(--el-color-primary-light-9);
  }

  &__level {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  &__level-label {
    font-size: 13px;
    color: var(--el-text-color-secondary);
  }

  &__reason {
    margin: 14px 0 0;
    font-size: 18px;
    font-weight: 500;
    line-height: 1.65;
    color: var(--el-text-color-primary);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  &__meta {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px 16px;
    margin-top: 14px;
    font-size: 13px;
  }

  &__tags {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  &__meta-label,
  &__muted,
  &__meta-text {
    color: var(--el-text-color-secondary);
  }

  &__meta-text {
    font-size: 12px;
  }
}

.opinion-hits {
  display: flex;
  flex-direction: column;
  gap: 10px;

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  &__summary {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 8px;
  }

  &__title {
    font-size: 15px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__count {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  &__progress {
    font-size: 12px;
    font-weight: 600;
    color: var(--el-color-warning);

    &.is-done {
      color: var(--el-color-success);
    }
  }

  &__tip {
    margin: 0;
    font-size: 12px;
    line-height: 1.65;
    color: var(--el-text-color-secondary);
  }

  &__state {
    padding: 9px 12px;
    border-radius: 6px;
    font-size: 13px;
    line-height: 1.6;

    &.is-pending {
      color: var(--el-color-warning-dark-2);
      background-color: var(--el-color-warning-light-9);
    }

    &.is-danger {
      color: var(--el-color-danger-dark-2);
      background-color: var(--el-color-danger-light-9);
    }

    &.is-success {
      color: var(--el-color-success-dark-2);
      background-color: var(--el-color-success-light-9);
    }
  }
}

.opinion-hit-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.opinion-hit {
  --hit-accent: var(--el-color-warning);
  padding: 12px 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-left: 3px solid var(--hit-accent);
  border-radius: 8px;
  background-color: var(--el-bg-color);
  transition: box-shadow 0.15s ease;

  &:hover {
    box-shadow: 0 2px 10px rgba(31, 35, 41, 0.06);
  }

  &--accept {
    --hit-accent: var(--el-color-danger);
  }

  &--ignore {
    --hit-accent: var(--el-text-color-placeholder);

    .opinion-hit__excerpt,
    .opinion-hit__note {
      color: var(--el-text-color-secondary);
    }
  }

  &__top {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  &__no {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background-color: var(--el-fill-color);
    color: var(--el-text-color-regular);
    font-size: 12px;
    font-weight: 600;
  }

  &__tag {
    font-size: 13px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__detail {
    margin-left: auto;
  }

  &__excerpt {
    margin: 10px 0 0;
    padding-left: 10px;
    border-left: 2px solid var(--el-border-color);
    font-size: 14px;
    line-height: 1.7;
    color: var(--el-text-color-primary);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  &__note {
    margin: 7px 0 0;
    font-size: 13px;
    line-height: 1.7;
    color: var(--el-text-color-regular);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
}

.opinion-empty {
  padding: 22px 20px;
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
  text-align: center;

  &__title {
    font-size: 15px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__text {
    margin: 8px 0 0;
    font-size: 13px;
    line-height: 1.7;
    color: var(--el-text-color-secondary);
  }
}

.opinion-pending {
  padding: 24px 20px;
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.75;
  color: var(--el-text-color-regular);

  p {
    margin: 6px 0 0;
  }

  &__title {
    font-size: 16px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__error {
    color: var(--el-color-danger);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
}
</style>
