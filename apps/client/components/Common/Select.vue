<!-- 站内统一下拉：原生 select 的选项菜单由浏览器绘制、无法统一风格，这里自绘触发器与选项面板；
     值与选项值均按字符串处理，选项文案过长时在同一行省略 -->
<template>
  <div
    ref="rootRef"
    class="common-select"
    :class="{ open, disabled, 'common-select--sm': size === 'sm' }"
  >
    <button
      ref="triggerRef"
      class="common-select-trigger"
      type="button"
      :disabled="disabled"
      :aria-label="ariaLabel || undefined"
      aria-haspopup="listbox"
      :aria-expanded="open"
      @click="toggle"
    >
      <span class="common-select-label" :class="{ placeholder: !selected }">{{ displayLabel }}</span>
      <svg
        class="common-select-chevron"
        viewBox="0 0 24 24"
        width="12"
        height="12"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <polyline points="6 9 12 15 18 9" />
      </svg>
    </button>

    <ul v-show="open" class="common-select-menu" role="listbox" :aria-label="ariaLabel || undefined">
      <li v-for="item in options" :key="item.value">
        <button
          class="common-select-option"
          :class="{ active: item.value === model }"
          type="button"
          role="option"
          :aria-selected="item.value === model"
          :disabled="item.disabled"
          @click="pick(item)"
        >
          {{ item.label }}
        </button>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts" generic="T extends string">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

interface SelectOption<Value extends string = string> {
  value: Value
  label: string
  disabled?: boolean
}

const props = withDefaults(
  defineProps<{
    options: readonly SelectOption<T>[]
    placeholder?: string
    size?: 'sm' | 'md'
    disabled?: boolean
    ariaLabel?: string
  }>(),
  {
    placeholder: '',
    size: 'md',
    disabled: false,
    ariaLabel: ''
  }
)

const model = defineModel<T>({ required: true })
const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)

const selected = computed(() => props.options.find((item) => item.value === model.value))
const displayLabel = computed(() => selected.value?.label || props.placeholder)

const toggle = () => {
  if (!props.disabled) {
    open.value = !open.value
  }
}

const pick = (item: SelectOption<T>) => {
  if (item.disabled) {
    return
  }
  model.value = item.value
  open.value = false
  nextTick(() => triggerRef.value?.focus())
}

const onDocumentClick = (event: MouseEvent) => {
  if (open.value && rootRef.value && !rootRef.value.contains(event.target as Node)) {
    open.value = false
  }
}

const onDocumentKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && open.value) {
    open.value = false
    triggerRef.value?.focus()
  }
}

// 禁用或选项清空时收起，避免留下空面板
watch(
  () => [props.disabled, props.options.length] as const,
  ([disabled, count]) => {
    if (disabled || !count) {
      open.value = false
    }
  }
)

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onDocumentKeydown)
})
</script>

<style lang="less" scoped>
.common-select {
  position: relative;
  display: inline-block;
  max-width: 100%;

  &.disabled {
    cursor: not-allowed;
  }
}

.common-select-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  // 纵向内边距与行高对齐 CommonSearchBox 的输入框（13px 文本行盒 15px），并排时两者等高
  padding: 6px 12px;
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
  font-size: 13px;
  line-height: 15px;
  color: var(--color-text-1);
  cursor: pointer;
  transition: border-color 0.2s ease, background-color 0.2s ease;

  &:hover:not(:disabled),
  &:focus-visible {
    border-color: var(--color-border);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.65;
  }
}

.common-select.open .common-select-trigger {
  border-color: var(--color-primary);
  background-color: var(--color-surface);
}

.common-select-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &.placeholder {
    color: var(--color-text-3);
  }
}

.common-select-chevron {
  flex-shrink: 0;
  color: var(--color-text-3);
  transition: transform 0.2s ease;
}

.common-select.open .common-select-chevron {
  transform: rotate(180deg);
}

.common-select--sm .common-select-trigger {
  gap: 8px;
  padding: 5px 8px;
}

.common-select-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 30;
  min-width: 100%;
  margin: 0;
  padding: 4px;
  list-style: none;
  background-color: var(--color-surface);
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
}

.common-select-option {
  display: block;
  width: 100%;
  padding: 6px 10px;
  border: 0;
  border-radius: var(--radius-sm);
  background-color: transparent;
  font-size: 13px;
  color: var(--color-text-2);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;

  &:hover:not(:disabled) {
    background-color: var(--color-bg);
    color: var(--color-text-1);
  }

  &.active {
    background-color: var(--color-primary-light);
    color: var(--color-primary);
    font-weight: 500;
  }

  &:disabled {
    color: var(--color-text-3);
    cursor: not-allowed;
  }
}
</style>
