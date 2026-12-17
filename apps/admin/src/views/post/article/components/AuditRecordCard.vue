<!-- 审核记录时间线里的单条只读记录卡片（当前待审核记录 / 已办结记录 / 历史记录统一复用）：
     首行固定为《文章标题》+ 来源字典标签 + ⓘ 元信息 tooltip，右侧仅保留状态标签（当前待审核记录省略，
     该状态已在抽屉顶部展示）；记录类型、渠道、提交/办结信息统一放到次行左对齐排列，避免窄栏里右侧内容折行错位。
     已办结记录额外展示审核人、办结时间与备注；总体备注的输入区由抽屉独立展示，不塞进记录卡片。 -->
<template>
  <div class="audit-record-card" :class="{ 'is-current': current }">
    <!-- 首行：标题 + 来源字典标签 + ⓘ 元信息按钮；右侧仅状态标签 -->
    <div class="audit-record-card__title-row">
      <span class="audit-record-card__title">《{{ item.title }}》</span>
      <dict-tag type="post_article_source" :value="item.source" />
      <el-tooltip :show-after="120" :hide-after="60" :trigger="['hover', 'focus']" effect="light" placement="bottom-start">
        <button type="button" class="audit-record-card__meta-trigger" :aria-label="metaAriaLabel">
          <el-icon><InfoFilled /></el-icon>
        </button>
        <template #content>
          <div class="audit-record-tooltip">
            <div class="audit-record-tooltip__row">
              <span class="audit-record-tooltip__label">提交时间</span>
              <span class="audit-record-tooltip__value">{{ submitTimeText }}</span>
            </div>
            <div class="audit-record-tooltip__row">
              <span class="audit-record-tooltip__label">作者</span>
              <span class="audit-record-tooltip__value">{{ authorName }}</span>
            </div>
            <div class="audit-record-tooltip__row">
              <span class="audit-record-tooltip__label">专栏</span>
              <span class="audit-record-tooltip__value">{{ subjectText }}</span>
            </div>
            <div class="audit-record-tooltip__row">
              <span class="audit-record-tooltip__label">来源</span>
              <span class="audit-record-tooltip__value">{{ sourceText }}</span>
            </div>
          </div>
        </template>
      </el-tooltip>
      <span v-if="showStatus" class="audit-record-card__status">
        <dict-tag type="post_audit_record_status" :value="item.status" />
      </span>
    </div>

    <!-- 次行：记录类型 + 渠道标签 + 提交时间（待审核）/ 审核人或撤回信息与办结时间（已办结） -->
    <div class="audit-record-card__meta">
      <span class="audit-record-card__kind">{{ kindText }}</span>
      <el-tag v-if="item.channel !== AuditChannelEnum.MANUAL" disable-transitions effect="plain" size="small" type="info">
        {{ channelLabel(item.channel) }}
      </el-tag>
      <span v-if="isPending" class="audit-record-card__time">提交于 {{ submitTimeText }}</span>
      <template v-else>
        <span>{{ isWithdrawn ? '作者撤回' : `审核人 ${item.reviewerName || '—'}` }}</span>
        <span class="audit-record-card__time">{{ isWithdrawn ? '撤回于' : '办结于' }} {{ finishTimeText }}</span>
      </template>
    </div>

    <div v-if="item.reviewRemark" class="audit-record-card__remark">{{ item.reviewRemark }}</div>
  </div>
</template>

<script setup>
import { InfoFilled } from '@element-plus/icons-vue';
import { AuditChannelEnum, AuditRecordStatusEnum } from '@nest-article/shared';
import { formatDateTime } from '@nest-article/utils';

import { channelLabel } from '@/composables/post/auditOptions';
import { useAuditDict } from '@/composables/post/useAuditDict';

const props = defineProps({
  // 审核记录（列表/历史里的 ArticleAuditRecord 行 + 回填字段）
  item: { type: Object, required: true },
  // 是否为当前抽屉正在查看的那条记录（当前记录卡片白底高亮，历史记录用浅灰底）
  current: { type: Boolean, default: false },
  // 作者昵称：历史记录不带 authorName，由父级用当前记录的作者统一传入（同一篇文章同一作者）
  authorName: { type: String, default: '已注销用户' },
  // 本条记录提交时的专栏名（当前修改稿由父级附上「原：…」差异）
  subjectText: { type: String, default: '未归类' },
  // tooltip 里的来源说明（当前修改稿可附「原：…」差异；历史记录为来源字典文案）
  sourceText: { type: String, default: '' }
});

const { kindLabel } = useAuditDict();

const isPending = computed(() => props.item.status === AuditRecordStatusEnum.PENDING);
const isWithdrawn = computed(() => props.item.status === AuditRecordStatusEnum.WITHDRAWN);
// 当前待审核记录的状态在抽屉顶部标题栏已展示，卡片内不再重复；已办结记录/历史记录保留状态标签
const showStatus = computed(() => !(props.current && isPending.value));
const kindText = computed(() => kindLabel(props.item.kind));
const submitTimeText = computed(() => formatDateTime(props.item.createTime) || '—');
const finishTimeText = computed(() => formatDateTime(props.item.finishTime) || '—');
const metaAriaLabel = computed(() => `查看提交时间、作者、专栏和来源信息：${submitTimeText.value}，${props.authorName}，${props.subjectText}，${props.sourceText}`);
</script>

<style lang="scss" scoped>
.audit-record-card {
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
  padding: 10px 12px 11px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background-color: var(--el-fill-color-lighter);

  // 当前记录排在最上：白底 + 主色浅描边，和下方浅灰历史卡片区分主次
  &.is-current {
    border-color: var(--el-color-primary-light-5);
    background-color: var(--el-bg-color);
    box-shadow: 0 1px 4px rgba(31, 35, 41, 0.06);
  }

  // 统一首行：《文章标题》+ 来源字典标签 + ⓘ，右侧仅状态标签
  &__title-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 6px;
    min-width: 0;
  }

  &__title {
    font-size: 14px;
    font-weight: 600;
    line-height: 1.5;
    color: var(--el-text-color-primary);
    overflow-wrap: anywhere;
  }

  &__status {
    display: inline-flex;
    flex-shrink: 0;
    margin-left: auto;
  }

  &__kind {
    flex-shrink: 0;
  }

  &__meta-trigger {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background-color: transparent;
    color: var(--el-text-color-placeholder);
    font-size: 14px;
    cursor: help;
    transition:
      color 0.15s ease,
      background-color 0.15s ease;

    &:hover,
    &:focus-visible {
      color: var(--el-color-primary);
      background-color: var(--el-color-primary-light-9);
      outline: none;
    }
  }

  &__meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 2px 8px;
    margin-top: 6px;
    font-size: 12px;
    line-height: 1.55;
    color: var(--el-text-color-secondary);
  }

  &__time {
    white-space: nowrap;
  }

  // 备注灰底块：驳回理由 / 自动通过的说明
  &__remark {
    margin-top: 8px;
    padding: 8px 10px;
    border-radius: 6px;
    background-color: var(--el-fill-color);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
}

// ⓘ tooltip 内容（slot 内容随本组件作用域；teleport 到 body 后仍带 data-v 属性）
.audit-record-tooltip {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 184px;
  max-width: 280px;
  padding: 1px 0;
  font-size: 12px;
  line-height: 1.55;

  &__row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }

  &__label {
    flex: none;
    width: 48px;
    color: var(--el-text-color-secondary);
  }

  &__value {
    min-width: 0;
    color: var(--el-text-color-primary);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
}
</style>
