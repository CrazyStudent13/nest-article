<!-- 通用搜索框：放大镜 + 描边输入框，全站列表/弹窗搜索统一规格（--radius-sm 小圆角）
     size 控制宽度档位：sm=150 / md=220（默认）/ lg=240 / full=占满一行；
     ≤640px 时除 full 外统一收窄到 150，页面无需再写响应式覆盖
     回车等原生事件随属性透传到根元素（input 冒泡） -->
<template>
  <label class="search-box" :class="`search-box--${size}`">
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
      <path
        d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z"
      />
    </svg>
    <input
      :value="modelValue"
      type="search"
      :placeholder="placeholder"
      :maxlength="maxlength"
      @input="onInput"
    />
  </label>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    modelValue: string
    placeholder?: string
    maxlength?: number | string
    /** 宽度档位：sm 150px / md 220px（默认）/ lg 240px / full 100% */
    size?: 'sm' | 'md' | 'lg' | 'full'
  }>(),
  { size: 'md' }
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
}>()

const onInput = (event: Event) => {
  emit('update:modelValue', (event.target as HTMLInputElement).value)
}
</script>

<style lang="less" scoped>
.search-box {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 220px;
  padding: 6px 10px;
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
  color: var(--color-text-3);
  transition: border-color 0.2s ease;

  // 窄屏统一收窄，避免挤压同行的按钮/筛选项
  @media (max-width: 640px) {
    width: 150px;
  }

  &--sm {
    width: 150px;
  }

  &--lg {
    width: 240px;

    @media (max-width: 640px) {
      width: 150px;
    }
  }

  &--full {
    width: 100%;
  }

  &:focus-within {
    border-color: var(--color-primary);
  }

  svg {
    flex-shrink: 0;
  }

  input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: none;
    background-color: transparent;
    font-size: 13px;
    color: var(--color-text-1);

    &::placeholder {
      color: var(--color-text-3);
    }
  }
}
</style>
