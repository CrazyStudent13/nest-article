<template>
  <div
    class="sync-value"
    :class="{ 'is-expanded': expanded, 'is-clickable': isLong }"
    @click="handleClick"
  >
    <span class="sync-value__text">{{ value || '—' }}</span>
    <span v-if="isLong" class="sync-value__toggle">{{ expanded ? '收起' : '展开全部' }}</span>
  </div>
</template>

<script setup>
const props = defineProps({
  value: { type: String, default: '' },
  expanded: { type: Boolean, default: false }
});
const emit = defineEmits(['toggle']);

const isLong = computed(() => {
  const text = String(props.value ?? '');
  return text.length > 120 || text.includes('\n');
});

const handleClick = () => {
  if (isLong.value) emit('toggle');
};
</script>

<style lang="scss" scoped>
.sync-value {
  display: -webkit-box;
  overflow: hidden;
  color: var(--el-text-color-primary);
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;

  &.is-clickable {
    cursor: pointer;

    &:hover {
      color: var(--el-color-primary);
    }
  }

  &.is-expanded {
    display: block;
    overflow: visible;
    -webkit-line-clamp: unset;
  }

  &__toggle {
    display: block;
    margin-top: 2px;
    color: var(--el-color-primary);
    font-size: 12px;
  }
}
</style>
