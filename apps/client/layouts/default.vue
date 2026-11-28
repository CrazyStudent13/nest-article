<!-- 全站默认布局：吸顶站头+内容区；站点信息（关于/协议/举报邮箱/版权）由首页右侧栏 CommonFooterInfo
     统一展示（掘金式），全站不渲染底部页脚——页脚信息与侧栏重复且曾因组件名解析失败渲染成空白条，各页底部灰底直接铺满 -->
<template>
  <div class="app">
    <AppHeader />

    <main class="app-main">
      <slot />
    </main>
  </div>
</template>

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
