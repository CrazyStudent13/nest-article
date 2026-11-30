<!-- 全站默认布局：吸顶站头+内容区；桌面端站点信息（关于/协议/举报邮箱/版权）由首页右侧栏 CommonFooterInfo
     统一展示（掘金式），全站不渲染页脚——页脚信息与侧栏重复且曾因组件名解析失败渲染成空白条，各页底部灰底直接铺满；
     ≤1000px 下右栏隐藏，站点信息改由底部 CommonSiteFooterLinks 承载（组件内 media query 控制仅窄屏显示），
     阅读页经页面级 definePageMeta({ hideSiteFooter: true }) 排除，正文卡保持撑满视口 -->
<template>
  <div class="app">
    <AppHeader />

    <main class="app-main">
      <slot />
    </main>

    <!-- 窄屏站点信息页脚：显示与否由组件内 media query 控制，阅读页在布局层按页面 meta 排除 -->
    <CommonSiteFooterLinks v-if="!hideSiteFooter" />
  </div>
</template>

<script setup lang="ts">
const route = useRoute()

// 阅读页（文章/通知详情）声明 hideSiteFooter：正文卡按「视口-站头」计算撑满视口，底部保持灰底不留页脚
const hideSiteFooter = computed(() => route.meta.hideSiteFooter === true)
</script>

<style lang="less" scoped>
.app {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background-color: var(--color-bg);
}

.app-main {
  flex: 1;
  width: 100%;
  max-width: var(--container-width);
  margin: 0 auto;
  padding: 24px 16px 40px;
}
</style>
