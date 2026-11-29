<!-- 关于页：站点定位、内容板块与联系方式 -->
<template>
  <div class="about">
    <header class="hero">
      <h1 class="title">关于{{ SITE_NAME }}</h1>
      <p class="subtitle">{{ SITE_DESC }}</p>
    </header>

    <section class="block">
      <h2>我们做什么</h2>
      <p>{{ SITE_NAME }} 是一个由玩家维护的内容小站，主要分享以下内容：</p>
      <ul>
        <li>游戏资讯：新作动态、版本更新与行业消息</li>
        <li>玩家攻略：流程要点、隐藏要素与实用技巧</li>
        <li>游戏评测：上手体验与选购参考</li>
        <li>存档分享：收集整理的存档与资源</li>
      </ul>
    </section>

    <section class="block">
      <h2>版权与免责</h2>
      <p>本站大部分下载资源收集于网络，只做学习和交流使用，版权归原作者所有。</p>
      <p>若本站发布的内容侵犯到您的权益，请通过下方邮箱联系站长，我们将及时下架相关内容。</p>
    </section>

    <section class="block">
      <h2>联系我们</h2>
      <p>站务与侵权处理邮箱：<a :href="`mailto:${SITE_EMAIL}`">{{ SITE_EMAIL }}</a></p>
    </section>

    <NuxtLink to="/" class="back-btn">返回首页</NuxtLink>
  </div>
</template>

<script setup lang="ts">
useSeoMeta({
  title: `关于我们 - ${SITE_NAME}`,
  description: `了解${SITE_NAME}：站点定位、内容板块与联系方式。`
})
</script>

<style lang="less" scoped>
.about {
  max-width: 720px;
  margin: 0 auto;
  padding: 32px 0 48px;

  .hero {
    margin-bottom: 28px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border-light);

    .title {
      font-size: 24px;
      font-weight: 600;
      color: var(--color-text-1);
      margin-bottom: 8px;
    }

    .subtitle {
      font-size: 14px;
      line-height: 22px;
      color: var(--color-text-3);
    }
  }

  .block {
    margin-bottom: 24px;

    h2 {
      font-size: 17px;
      font-weight: 600;
      color: var(--color-text-1);
      margin-bottom: 10px;
    }

    p,
    li {
      font-size: 14px;
      line-height: 26px;
      color: var(--color-text-2);
    }

    ul {
      margin: 6px 0 0 20px;
      list-style: disc;
    }

    a {
      color: var(--color-primary);
    }
  }

  .back-btn {
    display: inline-block;
    padding: 8px 24px;
    border-radius: var(--radius-sm);
    background-color: var(--color-primary);
    color: #fff;
    font-size: 14px;
    transition: background-color 0.2s ease;

    &:hover {
      background-color: var(--color-primary-hover);
    }
  }
}
</style>
