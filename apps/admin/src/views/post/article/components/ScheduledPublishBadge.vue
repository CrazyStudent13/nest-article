<!-- 管理端统一的定时发布标识：文章列表、审核队列、审核抽屉共用，橙色的「定时发布」标签 + 精确到分钟的定时时间 -->
<template>
  <span class="scheduled-publish-badge">
    <el-tag class="scheduled-publish-badge__tag" disable-transitions effect="light" size="small" type="warning">{{ label }}</el-tag>
    <span class="scheduled-publish-badge__time">{{ timeText }}</span>
  </span>
</template>

<script setup lang="ts">
import { formatDateTime } from '@nest-article/utils';

const props = withDefaults(
  defineProps<{
    /** 定时发布时间（ISO 串、Date 或列表已格式化字符串） */
    value: string | number | Date;
    /** 标签文案：列表用「定时」，审核场景用「定时发布」 */
    label?: string;
  }>(),
  { label: '定时' }
);

const timeText = computed(() => formatDateTime(props.value, 'YYYY-MM-DD HH:mm') || '—');
</script>

<style lang="scss" scoped>
.scheduled-publish-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  vertical-align: middle;
  white-space: nowrap;

  &__tag {
    flex-shrink: 0;
    margin: 0;
  }

  &__time {
    font-variant-numeric: tabular-nums;
    font-weight: 500;
    color: var(--el-text-color-primary);
  }
}
</style>
