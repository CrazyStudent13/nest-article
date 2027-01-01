<!-- 应用根组件：NuxtLayout 布局出口+NuxtPage；全局弹窗挂布局之外（登录/确认/Toast 包 ClientOnly 规避 SSR 水合差异），编辑器等独立布局也能用 -->
<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  <!-- 全局弹窗：挂布局之外，编辑器等独立布局也能用 -->
  <ClientOnly>
    <AuthModal />
    <CommonConfirmModal />
    <CommonToast />
    <!-- 全站右下角悬浮明暗切换：位于意见反馈入口上方，顶栏不再为它占位 -->
    <CommonThemeToggle />
    <!-- 全站右下角回顶部：右侧辅助列最上方，滚动超过一屏才出现，不再属于文章 ActionBar -->
    <CommonBackToTop />
    <!-- 全站右下角悬浮反馈入口：登录用户可提交，未登录点击弹登录框后自动开反馈弹窗（登录意图 pattern） -->
    <FeedbackWidget />
  </ClientOnly>
  <CommonImageCropModal />
</template>

<script setup lang="ts">
// 规范链接（canonical）与 og:url 全站只在这里声明一次（搜索结果页另加 noindex）；各页面只管标题与描述
useCanonical()
</script>
