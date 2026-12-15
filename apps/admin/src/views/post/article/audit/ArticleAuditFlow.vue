<!-- 文章审核流程条：把文章审核记录通过 articleAuditFlow 适配成通用 AuditFlowView，再交给通用 audit-flow 组件渲染 -->
<template>
  <AuditFlow :layout="ARTICLE_AUDIT_FLOW_LAYOUT" :view="view" />
</template>

<script setup lang="ts">
import { computed } from 'vue';

import AuditFlow from '@/components/audit-flow/AuditFlow.vue';
import { useAuditDict } from '@/composables/post/useAuditDict';

import { ARTICLE_AUDIT_FLOW_LAYOUT, buildArticleAuditFlowView } from './articleAuditFlow';

const props = defineProps<{
  /** 文章审核记录（detail.record） */
  record: Record<string, any> | null;
  /** AI 是否已接入（detail.aiEnabled） */
  aiEnabled?: boolean;
  /** 文章当前线上行（detail.live） */
  live?: Record<string, any> | null;
}>();

// 状态 / 类型 / AI 分析状态文案走字典，与队列、抽屉保持同一套说法
const { aiStatusLabel, kindLabel, statusLabel } = useAuditDict();

const view = computed(() =>
  buildArticleAuditFlowView(props.record, {
    aiEnabled: props.aiEnabled,
    live: props.live,
    labels: { aiStatusLabel, kindLabel, statusLabel }
  })
);
</script>
