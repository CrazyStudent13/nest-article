<!-- 全站右下角回顶部（app.vue ClientOnly 挂载，编辑器等独立布局也可见）：
     从文章左侧 ActionBar 抽出，属于任何长页面通用的页面级辅助按钮（文章 / 列表 / 专栏都可用）；
     位于右侧辅助按钮列最上方：意见反馈 28 → 明暗切换 ThemeToggle 84 → 回顶部 140（均 44px 圆钮、间距 12px）；
     仅在滚动超过一屏后出现，文章详情页 <=1200px 的 ActionBar 底栏出现时与另外两钮一起上移。 -->
<template>
  <button
    v-show="visible"
    class="back-to-top-fab"
    :class="{ 'above-bottom-bar': aboveBottomBar }"
    type="button"
    title="回到顶部"
    aria-label="回到顶部"
    @click="backTop"
  >
    <AppIcon name="arrow-up" :size="20" />
  </button>
</template>

<script setup lang="ts">
const route = useRoute()
const { visible, update } = useBackToTop()

const aboveBottomBar = computed(() => route.path === '/article/detail')

const backTop = () => {
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

// 路由切换后滚动位置归零/恢复：再算一次显隐（滚动事件未触发时也能隐藏）
watch(
  () => route.fullPath,
  () => {
    nextTick(update)
  }
)

onMounted(() => {
  window.addEventListener('scroll', update, { passive: true })
  update()
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', update)
})
</script>

<style lang="less" scoped>
// 右侧辅助列最上方：意见反馈 28 → 明暗切换 84 → 回顶部 140（间距 12px）
.back-to-top-fab {
  position: fixed;
  right: 28px;
  bottom: 140px;
  z-index: 95;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--color-border-light);
  border-radius: 50%;
  background-color: var(--color-surface);
  color: var(--color-text-2);
  box-shadow: var(--shadow-2);
  cursor: pointer;
  transition:
    color 0.2s ease,
    border-color 0.2s ease,
    transform 0.2s ease;

  &:hover {
    color: var(--color-primary);
    border-color: var(--color-primary);
    transform: translateY(-1px);
  }
}

// 窄屏文章详情页：ActionBar 底栏 68px + 反馈 44 + 12 + 明暗 44 + 12 = 180px，与 ThemeToggle 配套
@media (max-width: 1200px) {
  .back-to-top-fab.above-bottom-bar {
    right: 16px;
    bottom: calc(180px + env(safe-area-inset-bottom, 0px));
  }
}
</style>
