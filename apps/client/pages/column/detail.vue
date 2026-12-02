<!-- 专栏详情页：顶部专栏信息卡（封面/标题/简介/文章数）+专栏文章列表（首屏 10 条，"加载更多"手动翻页，到底提示"已经到底了"）；专栏下无文章时空态 -->
<template>
  <div class="column">
    <section class="column-header">
      <div class="header-top">
        <div class="cover">
          <img v-if="coverUrl" :src="coverUrl" :alt="subject.title || ''" />
          <div v-else class="cover-placeholder">
            <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true">
              <path d="M4 6h16v2H4V6zm0 5h16v2H4v-2zm0 5h10v2H4v-2z" />
            </svg>
          </div>
        </div>
        <div class="info">
          <h1 class="title">《{{ subject.title || '专栏详情' }}》</h1>
          <p v-if="subject.desc" class="desc">{{ subject.desc }}</p>
          <div class="meta">
            <span v-if="total">共 {{ total }} 篇文章</span>
            <span>{{ subject.subscriberCount || 0 }} 人订阅</span>
            <span v-if="createTime">{{ createTime }}</span>
          </div>
        </div>
        <!-- 非作者：订阅/已订阅（未登录点击弹登录框） -->
        <button
          v-if="!isOwner"
          class="subscribe-btn"
          :class="{ subscribed: subject.isSubscribed }"
          type="button"
          :disabled="subscribeBusy"
          @click="toggleSubscribe"
        >
          {{ subscribeBusy ? '处理中…' : subject.isSubscribed ? '已订阅' : '订阅' }}
        </button>
      </div>
    </section>

    <section class="feed-panel">
      <div class="feed-header">
        <h2 class="feed-title">专栏文章</h2>
        <button v-if="isOwner" class="manage-btn" type="button" @click="manageOpen = true">管理文章</button>
      </div>

        <template v-if="articles.length">
          <article-card
            v-for="item in articles"
            :key="item.id || item.title"
            :card-info="item"
            @click="handleRowClick(item)"
          />
        </template>
        <CommonEmptyState v-else>该专栏下还没有文章</CommonEmptyState>

      <div v-if="articles.length && !finished" class="feed-loadmore">
        <button class="loadmore-btn" type="button" :disabled="loading" @click="loadMore">
          {{ loading ? '加载中…' : loadError ? '加载失败，点击重试' : '加载更多' }}
        </button>
      </div>
      <p v-else-if="articles.length && finished && loadedMore" class="feed-end">已经到底了</p>
    </section>

    <!-- 作者本人：管理本专栏文章（勾选加入/取消移出） -->
    <CreatorColumnArticleModal v-if="manageOpen" :column="subject" @close="manageOpen = false" @saved="onArticlesSaved" />
  </div>
</template>

<script setup lang="ts">
import { formatDate } from '@nest-acticle/utils'
import type { Article, Subject } from '@nest-acticle/shared'

const route = useRoute()
const config = useRuntimeConfig()
const subjectId = computed(() => (route.query.id as string) || '')

const { data: subjectRes, refresh: refreshSubject } = await useFetch<{ data?: Subject | null }>(
  `${config.public.apiBase}/api/post/subject/guest/detail`,
  {
    query: {
      id: subjectId
    },
    default: () => ({ data: null })
  }
)

const subject = computed(() => subjectRes.value?.data || {})

useSeoMeta({
  title: () => (subject.value.title ? `《${subject.value.title}》 - 专栏 - ${SITE_NAME}` : `专栏详情 - ${SITE_NAME}`),
  ogTitle: () => subject.value.title || '专栏详情',
  description: () => subject.value.desc || `${SITE_NAME}的专栏详情页。`
})
const createTime = computed(() => formatDate(subject.value.createTime))
const coverUrl = computed(() => toCoverUrl(config.public.apiBase, subject.value.cover))

const { data: articleRes, refresh: refreshArticles } = await useFetch<{ data?: { list?: Article[]; total?: number } }>(
  `${config.public.apiBase}/api/post/article/guest/list`,
  {
    query: computed(() => ({
      subjectId: subjectId.value,
      pageNum: 1,
      pageSize: 10
    })),
    default: () => ({ data: { list: [] } })
  }
)

// 筛选条件只含 subjectId，pageNum/pageSize 由 useArticleFeed 统一管理
const { articles, total, loading, loadError, finished, loadedMore, loadMore, reset } = useArticleFeed(
  articleRes,
  computed(() => ({ subjectId: subjectId.value }))
)

// 作者本人显示「管理文章」入口：勾选加入/取消移出后刷新文章流与专栏统计
const { user, isLoggedIn, ensureUserRestored } = useUser()
const { fetchGuestSubjectDetail, subscribeSubject, unsubscribeSubject } = useSubject()
const isOwner = computed(() => !!subject.value.userId && isLoggedIn.value && user.value?.userId === subject.value.userId)
const manageOpen = ref(false)

// 登录态恢复后带 token 重拉详情，拿到 isSubscribed（SSR 直出恒 false）；失败保持公开数据
const refreshSubjectAuth = async () => {
  const id = subjectId.value
  if (!id || !user.value) {
    return
  }
  try {
    const fresh = await fetchGuestSubjectDetail(id)
    if (fresh && String(fresh.id) === String(subjectId.value)) {
      subjectRes.value = { data: fresh }
    }
  } catch {
    /* 静默：订阅状态缺失不影响阅读 */
  }
}

onMounted(async () => {
  await ensureUserRestored()
  refreshSubjectAuth()
})
watch(subjectId, () => {
  refreshSubjectAuth()
})

// 订阅/退订（未登录先弹登录框）
const { openLogin } = useAuthModal()
const subscribeBusy = ref(false)
const toggleSubscribe = async () => {
  const data = subjectRes.value?.data
  if (!data?.id) {
    return
  }
  if (!isLoggedIn.value) {
    openLogin()
    return
  }
  subscribeBusy.value = true
  try {
    const result = data.isSubscribed ? await unsubscribeSubject(data.id) : await subscribeSubject(data.id)
    data.isSubscribed = !!result?.subscribed
    if (result?.subscriberCount !== undefined) {
      data.subscriberCount = result.subscriberCount
    }
    showToast(data.isSubscribed ? '订阅成功' : '已退订', 'success')
  } catch (error: any) {
    showToast(error?.message || '操作失败，请稍后重试', 'error')
  } finally {
    subscribeBusy.value = false
  }
}

const onArticlesSaved = async () => {
  reset()
  await Promise.all([refreshArticles(), refreshSubject()])
}

const handleRowClick = (item: Article) => {
  return navigateTo({
    path: '/article/detail',
    query: {
      id: item.id
    }
  })
}
</script>

<style lang="less" scoped>
.column-header {
  padding: 24px;
  margin-bottom: 24px;
  background-color: var(--color-surface);
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-md);

  .header-top {
    display: flex;
    align-items: flex-start;
    gap: 20px;
  }

  .cover {
    flex-shrink: 0;
    width: 120px;
    height: 120px;
    border-radius: var(--radius-sm);
    overflow: hidden;
    background-color: var(--color-bg);

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    .cover-placeholder {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-text-3);
      background-color: var(--color-primary-light);
    }
  }

  .info {
    flex: 1;
    min-width: 0;

    .title {
      font-size: 20px;
      font-weight: 600;
      color: var(--color-text-1);
      margin-bottom: 8px;
    }

    .desc {
      font-size: 14px;
      line-height: 22px;
      color: var(--color-text-2);
      overflow: hidden;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }

    .meta {
      margin-top: 12px;
      display: flex;
      flex-wrap: wrap;
      gap: 4px 20px;
      font-size: 12px;
      color: var(--color-text-3);
    }
  }
}

// 作者本人入口：与专栏列表「加载更多」同款描边按钮
.manage-btn {
  padding: 5px 14px;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-sm);
  background-color: transparent;
  font-size: 13px;
  color: var(--color-primary);
  cursor: pointer;
  transition: background-color 0.2s ease;

  &:hover {
    background-color: var(--color-primary-light);
  }
}

// 非作者：订阅态按钮，已订阅用浅底
.subscribe-btn {
  flex-shrink: 0;
  padding: 5px 14px;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-sm);
  background-color: var(--color-primary);
  font-size: 13px;
  color: #fff;
  cursor: pointer;
  transition: opacity 0.2s ease;

  &:hover {
    opacity: 0.9;
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }

  &.subscribed {
    background-color: var(--color-primary-light);
    color: var(--color-primary);
  }
}
</style>
