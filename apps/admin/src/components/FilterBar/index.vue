<!-- 通用列表筛选外壳：浅灰圆角面板承载主筛选条件与操作按钮，
     低频条件放进 #more 插槽并按需展开（#more 存在时才显示「更多筛选」按钮与折叠区）；
     搜索/重置按钮由外壳统一渲染并 emit，页面只负责绑定字段与传入 moreActive 计数，
     折叠区有生效条件时在按钮上显示徽标，避免隐藏条件被忽略。 -->
<template>
  <section class="list-filter">
    <el-form class="list-filter__form" @submit.prevent>
      <div class="list-filter__bar">
        <div class="list-filter__fields">
          <slot />
        </div>
        <div class="list-filter__actions">
          <el-button :icon="Search" :loading="loading" type="primary" @click="emit('search')">搜索</el-button>
          <el-button :icon="Refresh" :loading="loading" @click="emit('reset')">重置</el-button>
          <el-button
            v-if="hasMore"
            class="list-filter__toggle"
            :aria-expanded="moreOpen"
            :plain="moreActive > 0"
            :type="moreActive > 0 ? 'primary' : 'default'"
            @click="moreOpen = !moreOpen"
          >
            <span>更多筛选</span>
            <span v-if="moreActive > 0" class="list-filter__count">{{ moreActive }}</span>
            <el-icon class="list-filter__chevron" :class="{ 'is-open': moreOpen }"><ArrowDown /></el-icon>
          </el-button>
        </div>
      </div>
      <div v-if="hasMore" v-show="moreOpen" class="list-filter__more">
        <div class="list-filter__fields">
          <slot name="more" />
        </div>
      </div>
    </el-form>
  </section>
</template>

<script setup lang="ts">
import { ArrowDown, Refresh, Search } from '@element-plus/icons-vue';

withDefaults(
  defineProps<{
    loading?: boolean;
    /** 折叠区当前生效的筛选条件数量，>0 时在「更多筛选」旁显示徽标 */
    moreActive?: number;
  }>(),
  { loading: false, moreActive: 0 }
);

const emit = defineEmits<{
  (e: 'search'): void;
  (e: 'reset'): void;
}>();

const slots = useSlots();
const hasMore = computed(() => Boolean(slots.more));
const moreOpen = ref(false);
</script>

<style lang="scss">
.list-filter {
  --filter-label-width: 56px;
  --filter-control-width: 180px;
  --filter-date-width: 256px;
  margin-bottom: 12px;
  padding: 12px 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background-color: var(--el-fill-color-lighter);

  &__form {
    display: block;
  }

  &__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 10px 16px;
  }

  &__fields {
    display: flex;
    flex: 1 1 520px;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 18px;
    min-width: 0;
  }

  &__actions {
    display: flex;
    flex-shrink: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-left: auto;

    .el-button + .el-button {
      margin-left: 0;
    }
  }

  &__more {
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px dashed var(--el-border-color);
  }

  &__toggle {
    .list-filter__count {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 16px;
      height: 16px;
      margin-left: 5px;
      padding: 0 5px;
      border-radius: 999px;
      background-color: var(--el-color-primary);
      color: #fff;
      font-size: 11px;
      line-height: 1;
    }

    .list-filter__chevron {
      margin-left: 4px;
      transition: transform 0.2s ease;

      &.is-open {
        transform: rotate(180deg);
      }
    }
  }

  // 统一筛选字段与控件尺寸，页面不再逐个写 inline width
  .el-form-item {
    display: inline-flex;
    align-items: center;
    margin: 0;
  }

  .el-form-item__label {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    min-width: var(--filter-label-width);
    height: 32px;
    margin: 0 8px 0 0;
    padding: 0;
    font-size: 13px;
    font-weight: 500;
    line-height: 32px;
    color: var(--el-text-color-regular);
    white-space: nowrap;
  }

  .el-form-item__content {
    flex: none;
    min-width: 0;
    line-height: 32px;
  }

  .list-filter__fields {
    .el-input,
    .el-select {
      width: var(--filter-control-width);
    }

    .el-date-editor {
      flex: none;
      width: var(--filter-date-width) !important;
    }
  }
}
</style>
