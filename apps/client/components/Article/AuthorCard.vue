<!-- 文章详情页右侧作者信息卡：头像 + 昵称 + 文章/阅读/获赞三栏统计 + 关注按钮（掘金式布局，暂无签名数据先省略） -->
<template>
  <div class="author-card">
    <div class="author-head">
      <NuxtLink
        class="author-link"
        :title="`查看 ${authorName} 的空间`"
        :to="{ path: '/user/space', query: { id: String(props.author.userId || '') } }"
        :target="linkTarget"
        :rel="linkTarget === '_blank' ? 'noopener noreferrer' : undefined"
      >
        <span class="avatar">
          <img v-if="avatarUrl" :src="avatarUrl" :alt="authorName" />
          <span v-else class="avatar-fallback">{{ authorName.slice(0, 1) }}</span>
        </span>
        <span class="name">{{ authorName }}</span>
      </NuxtLink>
    </div>

    <div class="author-stats">
      <div class="stat">
        <span class="num">{{ stats.total }}</span>
        <span class="label">文章</span>
      </div>
      <div class="stat">
        <span class="num">{{ stats.reads }}</span>
        <span class="label">阅读</span>
      </div>
      <div class="stat">
        <span class="num">{{ stats.likes }}</span>
        <span class="label">获赞</span>
      </div>
    </div>

    <!-- 关注按钮：自己看自己的文章不渲染（登录态恢复前先按游客渲染，点击会引导登录） -->
    <FollowButton v-if="!isSelf && !!props.author.userId" class="author-follow" :target-user-id="props.author.userId!" />
  </div>
</template>

<script setup lang="ts">
interface AuthorInfo {
  userId?: number
  nickName?: string
  avatar?: string
}

const props = withDefaults(
  defineProps<{
    author?: AuthorInfo
    /** 空间入口的打开方式：详情页侧栏默认当前页，列表悬浮卡用 _blank 新窗口 */
    linkTarget?: '_self' | '_blank'
  }>(),
  {
    author: () => ({}),
    linkTarget: '_self'
  }
)

const config = useRuntimeConfig()
const { user } = useUser()
const authorName = computed(() => props.author.nickName || '佚名')
const avatarUrl = computed(() => toCoverUrl(config.public.apiBase, props.author.avatar))

// 是否作者本人：登录态恢复后比对 userId（SSR 阶段 user 为空，按钮先按游客渲染，水合后自行隐藏）
const isSelf = computed(() => !!user.value?.userId && user.value.userId === props.author.userId)

// 统计数据来自 guest 文章列表按 userId 过滤：total 即文章数，readNum/likeNum 求和即累计阅读/获赞。
// 取满全部页再求和（首页 100 条只是前 100 篇的数），页数上限 10（覆盖 1000 篇）防异常大 total 把请求拖死；
// useAsyncData 支持 SSR 首屏直出，作者切换（详情页 article.userInfo 变化）时经 watch 重取；
// 父组件保证仅在有 userId 时渲染本卡片（无 userId 时处理器直接返回空，不发请求）
const AUTHOR_STATS_PAGE_SIZE = 100
const AUTHOR_STATS_MAX_PAGES = 10

const { data: statsData } = await useAsyncData(
  `author-card-stats-${props.author.userId ?? 'none'}`,
  async () => {
    const userId = props.author.userId
    if (!userId) {
      return null
    }
    let reads = 0
    let likes = 0
    let total = 0
    for (let pageNum = 1; pageNum <= AUTHOR_STATS_MAX_PAGES; pageNum += 1) {
      const res = await $fetch<{ data?: { list?: Array<{ readNum?: number; likeNum?: number }>; total?: number } | null }>(
        `${config.public.apiBase}/api/post/article/guest/list`,
        { query: { userId, pageNum, pageSize: AUTHOR_STATS_PAGE_SIZE } }
      )
      const list = res.data?.list || []
      total = res.data?.total || total
      reads += list.reduce((sum, item) => sum + (item.readNum || 0), 0)
      likes += list.reduce((sum, item) => sum + (item.likeNum || 0), 0)
      // 取满：整页返回且 total 还有余量才翻下一页
      if (list.length < AUTHOR_STATS_PAGE_SIZE || total <= pageNum * AUTHOR_STATS_PAGE_SIZE) {
        break
      }
    }
    return { total, reads, likes }
  },
  {
    // 显式 immediate：挂载即取（SSR 首屏直出）；作者变化经 watch 重取
    immediate: true,
    watch: [() => props.author.userId],
    default: () => null
  }
)

const stats = computed(() => statsData.value || { total: 0, reads: 0, likes: 0 })
</script>

<style lang="less" scoped>
.author-card {
  padding: 16px;
  background-color: var(--color-surface);
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-md);
}

.author-head {
  .author-link {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .avatar {
    flex-shrink: 0;
    width: 46px;
    height: 46px;
    border-radius: 50%;
    overflow: hidden;

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    .avatar-fallback {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
      color: #fff;
      background-image: var(--gradient-brand);
    }
  }

  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 15px;
    font-weight: 600;
    color: var(--color-text-1);
    transition: color 0.2s ease;
  }

  .author-link:hover .name {
    color: var(--color-primary);
  }
}

.author-stats {
  display: flex;
  margin-top: 14px;

  .stat {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;

    .num {
      font-size: 16px;
      font-weight: 600;
      color: var(--color-text-1);
    }

    .label {
      font-size: 12px;
      color: var(--color-text-3);
    }
  }
}

// 关注按钮：统计行下方通栏（掘金作者卡同款位）
.author-follow {
  margin-top: 14px;
  width: 100%;
}
</style>
