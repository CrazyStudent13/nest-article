<!-- 窄屏站点信息页脚：v1.7.1 移除全站页脚后，站点信息只剩首页右侧栏 CommonFooterInfo 承载，
     ≤1000px 下右栏 display:none，手机/窄窗口访客在站内找不到用户协议与隐私政策（合规内容）。
     挂 default 布局底部，仅 ≤1000px 显示（与首页右栏隐藏断点一致，桌面端维持 v1.7.1 决策不恢复全站页脚）；
     阅读页（文章/通知详情）经 definePageMeta({ hideSiteFooter: true }) 在布局层排除，正文卡保持撑满视口。
     注意 Nuxt 路径前缀注册名：模板引用必须写 <CommonSiteFooterLinks />，写 <SiteFooterLinks /> 会解析失败渲染成空白条 -->
<template>
  <footer class="site-footer">
    <div class="inner">
      <nav class="links">
        <NuxtLink to="/about">关于</NuxtLink>
        <a href="/agreement.html" target="_blank" rel="noopener">用户协议</a>
        <a href="/privacy.html" target="_blank" rel="noopener">隐私政策</a>
        <a :href="`mailto:${SITE_EMAIL}`">联系邮箱</a>
      </nav>
      <p class="copyright">©2026 {{ SITE_NAME }}</p>
    </div>
  </footer>
</template>

<style lang="less" scoped>
.site-footer {
  // 默认隐藏：桌面端站点信息由首页右侧栏承载（v1.7.1 决策），下方媒体查询窄屏放开
  display: none;
  width: 100%;
  background-color: var(--color-surface);
  border-top: 1px solid var(--color-border-light);

  .inner {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    max-width: var(--container-width);
    margin: 0 auto;
    padding: 20px 16px 24px;
  }

  .links {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px 20px;

    a {
      font-size: 13px;
      color: var(--color-text-2);
      transition: color 0.2s ease;
    }

    a:hover {
      color: var(--color-primary);
    }
  }

  .copyright {
    font-size: 12px;
    color: var(--color-text-3);
  }
}

// 仅窄屏显示（display 由本组件自身控制，布局层只管挂载）；断点与首页右栏隐藏（1000px）一致
@media (max-width: 1000px) {
  .site-footer {
    display: block;
  }
}
</style>
