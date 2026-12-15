<!-- AI 风险结论卡（审核抽屉 / 审核规则页试跑共用）：只做参考信息展示，不做任何审核决定。
     AI 状态文案走数据字典（useAuditDict.ts，字典优先、共享枚举文案兜底），取值见 AuditAiStatusEnum：
     DISABLED / PENDING / RUNNING 给对应提示，FAILED 展示失败原因（可重新分析），
     出了结论展示风险等级、命中分类、理由、命中文案、模型与规则版本、截断提醒与正文图片数。
     verdict 为 AuditAiVerdict 形状（审核记录由抽屉把 riskLevel / riskTags 等列拼成同一形状）；
     tags / hits 里带的是分类 key，传 categories 可显示成分类名称 -->
<template>
  <div class="ai-card">
    <div class="ai-card__header">
      <span class="ai-card__title">AI 风险参考</span>
      <el-tag :type="statusTagType" disable-transitions effect="light" size="small">{{ statusText }}</el-tag>
      <el-button v-if="reanalyzable" :loading="reanalyzing" link size="small" type="primary" @click="emit('reanalyze')">重新分析</el-button>
    </div>

    <!-- 出了结论：优先展示（即使 AI 后来被停用，当时的结论对审核人仍有参考价值） -->
    <template v-if="hasVerdict">
      <div class="ai-card__row">
        <span class="ai-card__label">风险等级</span>
        <el-tag :type="riskTagType(verdict.riskLevel)" disable-transitions effect="dark" size="small">{{ riskLabel(verdict.riskLevel) || '未知' }}</el-tag>
        <span v-if="metaText" class="ai-card__meta">{{ metaText }}</span>
      </div>
      <div class="ai-card__row">
        <span class="ai-card__label">命中分类</span>
        <div v-if="verdict.tags?.length" class="ai-card__tags">
          <el-tag v-for="tag in verdict.tags" :key="tag" disable-transitions effect="plain" size="small" type="warning">{{ tagName(tag) }}</el-tag>
        </div>
        <span v-else class="ai-card__hint">无</span>
      </div>
      <div class="ai-card__row">
        <span class="ai-card__label">理由</span>
        <span class="ai-card__text">{{ verdict.reason || '—' }}</span>
      </div>
      <div v-if="verdict.hits?.length" class="ai-card__row">
        <span class="ai-card__label">命中文案</span>
        <ul class="ai-card__hits">
          <li v-for="(hit, index) in verdict.hits" :key="index" class="ai-card__hit">
            <span class="ai-card__hit-tag">{{ tagName(hit.tag) }}</span>
            <span class="ai-card__excerpt">{{ hit.excerpt }}</span>
            <span v-if="hit.note" class="ai-card__note">{{ hit.note }}</span>
          </li>
        </ul>
      </div>
      <!-- 截断提醒：送审正文被截过，尾部内容 AI 没看到，需要人工补看 -->
      <el-alert v-if="verdict.truncated" class="ai-card__alert" :closable="false" show-icon title="正文超过送审长度上限，结尾部分没有送审，请人工查看尾部内容" type="warning" />
      <div v-if="verdict.imageCount > 0" class="ai-card__hint ai-card__images">正文含 {{ verdict.imageCount }} 张图片：图片不在 AI 审核范围内，请人工查看。</div>
    </template>

    <!-- AI 未接入（aiEnabled=false 或 aiStatus=DISABLED）：服务端没配置 AI 接入参数，记录不经过 AI 分析 -->
    <div v-else-if="isDisabled" class="ai-card__hint">AI 辅助审核未开启，没有 AI 结论，不影响人工审核。</div>

    <!-- PENDING / RUNNING：结论异步补上 -->
    <div v-else-if="isRunning" class="ai-card__hint">{{ statusText }}，结论出来后会自动显示。</div>

    <!-- FAILED：不影响人工审核 -->
    <div v-else-if="isFailed" class="ai-card__failure">
      <div>AI 未能给出结论，不影响人工审核。</div>
      <div v-if="aiError" class="ai-card__error">{{ aiError }}</div>
    </div>

    <div v-else class="ai-card__hint">AI 未给出结论，不影响人工审核。</div>

    <div class="ai-card__foot">AI 结论仅供参考，是否通过以人工审核为准。</div>
  </div>
</template>

<script setup>
import { AuditAiStatusEnum } from '@nest-article/shared';

import { riskLabel, riskTagType } from '@/composables/post/auditOptions';
import { useAuditDict } from '@/composables/post/useAuditDict';

const props = defineProps({
  // AI 分析状态，取值见 AuditAiStatusEnum（试跑场景由调用方按请求进度给出）
  aiStatus: { type: String, default: undefined },
  // AI 风险结论（AuditAiVerdict 形状）；未出结论为 null
  verdict: { type: Object, default: null },
  // 失败原因（aiStatus=FAILED 时展示）
  aiError: { type: String, default: undefined },
  // 服务端是否启用 AI 辅助审核；不传按已启用处理（DISABLED 的提示改由 aiStatus 判定）
  aiEnabled: { type: Boolean, default: true },
  // 为 true 时显示「重新分析」按钮（点击 emit reanalyze）
  reanalyzable: { type: Boolean, default: false },
  // 重新分析请求进行中
  reanalyzing: { type: Boolean, default: false },
  // 规则里的风险分类（key / name），用于把结论里的分类 key 显示成名称
  categories: { type: Array, default: () => [] }
});

const emit = defineEmits(['reanalyze']);

// AI 分析状态文案：字典优先，字典缺失时回落到共享枚举文案
const { aiStatusLabel } = useAuditDict();

const isDisabled = computed(() => props.aiEnabled === false || props.aiStatus === AuditAiStatusEnum.DISABLED);
const isRunning = computed(() => props.aiStatus === AuditAiStatusEnum.PENDING || props.aiStatus === AuditAiStatusEnum.RUNNING);
const isFailed = computed(() => props.aiStatus === AuditAiStatusEnum.FAILED);
// 调用方给了结论就展示（审核记录在 aiStatus=DONE 时才有，试跑在请求成功后才有）
const hasVerdict = computed(() => !!props.verdict);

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

// 模型与规则版本：试跑用未保存的规则时没有规则 id，只显示模型
const metaText = computed(() => {
  const verdict = props.verdict || {};
  return [verdict.model ? `模型 ${verdict.model}` : '', verdict.ruleId ? `规则 #${verdict.ruleId}` : ''].filter(Boolean).join(' · ');
});

const tagName = (key) => props.categories?.find((item) => item.key === key)?.name || key;
</script>

<style lang="scss" scoped>
.ai-card {
  padding: 12px 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background-color: var(--el-bg-color);
  font-size: 13px;
  color: var(--el-text-color-regular);

  &__header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
  }

  &__title {
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin-top: 8px;
  }

  // 左侧字段名定宽，右侧内容对齐
  &__label {
    flex-shrink: 0;
    width: 56px;
    line-height: 20px;
    color: var(--el-text-color-secondary);
  }

  &__tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  // AI 理由等长文本：保留换行，长串不撑破卡片
  &__text {
    flex: 1;
    min-width: 0;
    line-height: 20px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  &__meta {
    line-height: 20px;
    color: var(--el-text-color-secondary);
  }

  &__hits {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  // 命中文案：正文原片段（深色）+ 模型的一句说明（浅色）
  &__hit {
    padding: 6px 8px;
    border-radius: 4px;
    background-color: var(--el-fill-color-light);
    line-height: 20px;
    overflow-wrap: anywhere;
  }

  &__hit-tag {
    margin-right: 6px;
    color: var(--el-color-warning);
  }

  &__excerpt {
    color: var(--el-text-color-primary);
  }

  &__note {
    display: block;
    color: var(--el-text-color-secondary);
  }

  &__hint {
    line-height: 20px;
    color: var(--el-text-color-secondary);
  }

  &__images {
    margin-top: 8px;
  }

  &__error {
    margin-top: 4px;
    color: var(--el-color-danger);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  &__alert {
    margin-top: 10px;
  }

  &__foot {
    margin-top: 10px;
    padding-top: 8px;
    border-top: 1px dashed var(--el-border-color-lighter);
    font-size: 12px;
    color: var(--el-text-color-placeholder);
  }
}
</style>
