<!-- 公共小标签：实底浅色 + 小圆角，样式取自文章卡的来源标（原创/转载/翻译/整理）——需要同款标签的地方一律用它，不要在各自组件里再写一份；
     外边距与基线微调属于版面，由使用方按场景补（文章卡里来源标右留 6px、相对 16px 标题上提 2px） -->
<template>
  <span class="common-tag" :class="[`tone-${tone}`, `size-${size}`]"><slot /></span>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    /** 配色：primary 蓝 / warning 橙 / success 绿 / purple 紫 / danger 红（已下架） */
    tone?: 'primary' | 'warning' | 'success' | 'purple' | 'danger'
    /** sm：信息流卡内（11px 字）；md：详情页元信息行（12px 字，左右内边距略宽） */
    size?: 'sm' | 'md'
  }>(),
  {
    tone: 'primary',
    size: 'sm'
  }
)
</script>

<style lang="less" scoped>
.common-tag {
  display: inline-block;
  padding: 0 6px;
  border-radius: var(--radius-sm);
  font-size: 11px;
  font-weight: 400;
  line-height: 18px;
  white-space: nowrap;

  &.size-md {
    padding: 1px 8px;
    font-size: 12px;
  }

  &.tone-primary {
    color: var(--color-primary);
    background-color: var(--color-primary-light);
  }

  &.tone-warning {
    color: #e6832d;
    background-color: rgba(230, 131, 45, 0.12);
  }

  &.tone-success {
    color: #3fb060;
    background-color: rgba(63, 176, 96, 0.12);
  }

  &.tone-purple {
    color: #7c5cff;
    background-color: rgba(124, 92, 255, 0.12);
  }

  &.tone-danger {
    color: #d1242f;
    background-color: rgba(240, 65, 66, 0.08);
  }
}
</style>
