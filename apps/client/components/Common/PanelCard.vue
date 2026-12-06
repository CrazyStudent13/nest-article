<!-- 通用卡片面板：列表/信息流类页面的统一卡片容器（白底卡片壳 + 可选头部栏）。
     头部栏左右双插槽：#head-left 放筛选/子栏切换/栏目标题，#head-right 放操作（全部已读/更多），
     传入任一头部插槽才渲染头部栏，两区各自 flex 收拢（多控件并排不会被拆到两端）；
     默认插槽为卡片主体（列表/空态/分页各自带样式）。
     收编原三处同构实现：base.less 的 .feed-panel/.feed-header 与通知页的 .notice-main/.panel-head
     （2026-12-06 拍板封装，存量 feed-panel 页面按需逐步迁入，头部栏 49px 规格全站一致） -->
<template>
  <section class="panel-card">
    <header v-if="$slots['head-left'] || $slots['head-right']" class="panel-card-head">
      <div class="panel-card-head-left"><slot name="head-left" /></div>
      <div class="panel-card-head-right"><slot name="head-right" /></div>
    </header>
    <slot />
  </section>
</template>

<style lang="less" scoped>
// 卡片壳：与原 .feed-panel 同规格（surface 底、细边框、中圆角、裁切圆角内溢出）
.panel-card {
  background-color: var(--color-surface);
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-md);
  overflow: hidden;
}

// 头部栏：49px 固定节奏，左区筛选/右区操作（筛选在左/操作在右），常驻不随主体空态隐藏
.panel-card-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  min-height: 49px;
  padding: 0 20px;
  border-bottom: 1px solid var(--color-border-light);
}

.panel-card-head-left,
.panel-card-head-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
</style>
