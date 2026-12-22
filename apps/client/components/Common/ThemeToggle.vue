<!-- 全站右下角悬浮明暗切换（app.vue ClientOnly 挂载，编辑器等独立布局也可见）：
     位于意见反馈圆钮上方（FeedbackWidget 常驻 right:28px bottom:28px），同为 44px 圆钮、垂直间距 12px；
     其上方 140px 是全站回顶部 BackToTop（滚动超过一屏才出现，见 Common/BackToTop.vue）；
     文章详情页 <=1200px 的 ActionBar 固定底栏出现时三枚圆钮依次上移，
     评论区「查看更多评论」胶囊再动态让位到辅助列上方（见 CommentSection .comment-more-fab）；
     原顶栏与窄屏菜单里的暗色入口已收编到这里，头部空间留给主导航 / 搜索 / 账号 -->
<template>
  <button
    class="theme-fab"
    :class="{ 'above-bottom-bar': aboveBottomBar }"
    type="button"
    :aria-label="isDark ? '切换到浅色模式' : '切换到深色模式'"
    :title="isDark ? '切换到浅色模式' : '切换到深色模式'"
    @click="toggleTheme"
  >
    <AppIcon :name="isDark ? 'sun' : 'moon'" :size="20" />
  </button>
</template>

<script setup lang="ts">
const route = useRoute()
const { isDark, setMode } = useTheme()

// 与 FeedbackWidget 同一判定：文章详情页 <=1200px 底部 ActionBar 固定占位时上移
const aboveBottomBar = computed(() => route.path === '/article/detail')

// 浅色 / 深色一键互切（跟随系统等完整选项仍在个人设置页的通用设置）
const toggleTheme = () => {
  setMode(isDark.value ? 'light' : 'dark')
}
</script>

<style lang="less" scoped>
// 常驻位：意见反馈上方 12px（feedback bottom 28 + 44 高 + 12 间距 = 84）
.theme-fab {
  position: fixed;
  right: 28px;
  bottom: 84px;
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

// 窄屏文章详情页：ActionBar 底栏 68px + 反馈圆钮 44px + 间距 12px = 124px，与 FeedbackWidget 配套
@media (max-width: 1200px) {
  .theme-fab.above-bottom-bar {
    right: 16px;
    bottom: calc(124px + env(safe-area-inset-bottom, 0px));
  }
}
</style>
