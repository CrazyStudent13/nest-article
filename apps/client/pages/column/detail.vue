<!-- 专栏详情页：顶部专栏信息卡（封面/标题/简介/文章数）+专栏文章列表（首屏 10 条，"加载更多"手动翻页，到底提示"已经到底了"）；专栏下无文章时空态 -->
<template>
  <div class="column">
    <template v-if="hasSubject">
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
              <span v-if="authorName">
                作者：
                <NuxtLink v-if="authorHref" class="author-link" :to="authorHref">{{ authorName }}</NuxtLink>
                <template v-else>{{ authorName }}</template>
              </span>
              <span v-if="articleTotal">共 {{ articleTotal }} 篇文章</span>
              <span>{{ subject.subscriberCount || 0 }} 人订阅</span>
              <span v-if="createTime">{{ createTime }}</span>
            </div>
          </div>
          <!-- 非作者：订阅/已订阅（未登录点击弹登录框）；作者：管理本专栏文章 -->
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
          <button v-else class="manage-btn" type="button" @click="manageOpen = true">管理文章</button>
        </div>
      </section>

      <section class="feed-panel">
        <div class="feed-header">
          <h2 class="feed-title">专栏文章</h2>
          <div class="feed-tools">
            <div class="article-search">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <line x1="16.5" y1="16.5" x2="21" y2="21" />
              </svg>
              <input
                v-model="keyword"
                class="search-input"
                type="search"
                placeholder="搜索专栏文章"
                maxlength="64"
                @input="onKeywordInput"
                @keyup.enter="applyKeyword"
              />
            </div>
            <CommonSelect v-model="sortKey" class="sort-select" :options="sortOptions" aria-label="文章排序" />
          </div>
        </div>

        <template v-if="articles.length">
          <article-card
            v-for="item in articles"
            :key="item.id || item.title"
            :card-info="item"
            @click="handleRowClick(item)"
          />
        </template>
        <CommonEmptyState v-else-if="articleStatus === 'pending'">加载中…</CommonEmptyState>
        <CommonEmptyState v-else-if="appliedKeyword">未找到与“{{ appliedKeyword }}”相关的文章</CommonEmptyState>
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
    </template>

    <section v-else-if="subjectStatus === 'pending'" class="feed-panel">
      <CommonEmptyState text="加载中…" />
    </section>

    <section v-else class="feed-panel column-not-found">
      <h1 class="not-found-title">专栏不存在</h1>
      <p class="not-found-desc">该专栏不存在或已被删除</p>
      <NuxtLink class="btn primary not-found-action" to="/column/list">返回专栏列表</NuxtLink>
    </section>
  </div>
</template>

<script setup lang="ts">
import { formatDate } from '@nest-acticle/utils'
import type { Article, Subject } from '@nest-acticle/shared'

const route = useRoute()
const config = useRuntimeConfig()
// 严格校验正整数 id：缺 id 或非数字时不发请求，防止空 subjectId 透传文章列表拉出全站文章流
const validSubjectId = computed(() => {
  const raw = String(route.query.id ?? '').trim()
  if (!/^\d+$/.test(raw)) {
    return 0
  }
  const num = Number(raw)
  return Number.isSafeInteger(num) && num > 0 ? num : 0
})
const subjectId = computed(() => (validSubjectId.value ? String(validSubjectId.value) : ''))

const { data: subjectRes, refresh: refreshSubject, status: subjectStatus } = await useFetch<{ data?: Subject | null }>(
  `${config.public.apiBase}/api/post/subject/guest/detail`,
  {
    query: computed(() => ({
      id: subjectId.value
    })),
    immediate: validSubjectId.value > 0,
    watch: false,
    default: () => ({ data: null })
  }
)

const subject = computed(() => subjectRes.value?.data || {})
const hasSubject = computed(() => validSubjectId.value > 0 && !!subjectRes.value?.data?.id)

useSeoMeta({
  title: () => (subject.value.title ? `《${subject.value.title}》 - 专栏 - ${SITE_NAME}` : `专栏详情 - ${SITE_NAME}`),
  ogTitle: () => subject.value.title || '专栏详情',
  description: () => subject.value.desc || `${SITE_NAME}的专栏详情页。`
})
const createTime = computed(() => formatDate(subject.value.createTime))
const coverUrl = computed(() => toCoverUrl(config.public.apiBase, subject.value.cover))
const authorName = computed(() => subject.value.author || '')
const authorHref = computed(() => (subject.value.userId ? `/user/space?id=${subject.value.userId}` : ''))

// 文章流筛选：标题搜索（400ms 防抖）+ 排序；subjectId 之外的参数直接透传给 guest/list
const keyword = ref('')
const appliedKeyword = ref('')
const sortOptions = [
  { value: 'latest', label: '最新发布' },
  { value: 'oldest', label: '最早发布' },
  { value: 'reads', label: '最多阅读' },
  { value: 'likes', label: '最多点赞' }
] as const
type SortKey = (typeof sortOptions)[number]['value']
const sortKey = ref<SortKey>('latest')
let keywordTimer: ReturnType<typeof setTimeout> | undefined
const applyKeyword = () => {
  if (keywordTimer) {
    clearTimeout(keywordTimer)
    keywordTimer = undefined
  }
  appliedKeyword.value = keyword.value.trim()
}
const onKeywordInput = () => {
  if (keywordTimer) {
    clearTimeout(keywordTimer)
  }
  keywordTimer = setTimeout(applyKeyword, 400)
}
onBeforeUnmount(() => {
  if (keywordTimer) {
    clearTimeout(keywordTimer)
  }
})

const feedFilters = computed(() => {
  const filters: Record<string, any> = { subjectId: subjectId.value }
  if (appliedKeyword.value) {
    filters.title = appliedKeyword.value
  }
  // 最新发布走服务端默认（publishTime DESC），其余显式传排序字段
  if (sortKey.value === 'oldest') {
    filters.orderByColumn = 'publishTime'
    filters.isAsc = 'ascending'
  } else if (sortKey.value === 'reads') {
    filters.orderByColumn = 'readNum'
    filters.isAsc = 'descending'
  } else if (sortKey.value === 'likes') {
    filters.orderByColumn = 'likeNum'
    filters.isAsc = 'descending'
  }
  return filters
})

const { data: articleRes, refresh: refreshArticles, status: articleStatus } = await useFetch<{
  data?: { list?: Article[]; total?: number }
}>(`${config.public.apiBase}/api/post/article/guest/list`, {
  query: computed(() => ({
    ...feedFilters.value,
    pageNum: 1,
    pageSize: 10
  })),
  // 仅当专栏存在时才拉取文章列表，防止无效/不存在 id 落空透传拉出全站文章
  immediate: hasSubject.value,
  watch: false,
  default: () => ({ data: { list: [] } })
})

// 筛选条件与首屏查询共用，加载更多时自动携带搜索与排序参数
const { articles, total, loading, loadError, finished, loadedMore, loadMore, reset } = useArticleFeed(
  articleRes,
  feedFilters
)

// 搜索/排序变化时仅在有效专栏下重拉首屏文章
watch([appliedKeyword, sortKey], () => {
  if (hasSubject.value) {
    refreshArticles()
  }
})

// 头部统计用专栏总数，不随搜索/排序的筛选结果变化
const articleTotal = computed(() => subject.value.articleCount ?? total.value)

// 作者本人显示「管理文章」入口：勾选加入/取消移出后刷新文章流与专栏统计
const { user, isLoggedIn, ensureUserRestored } = useUser()
const { fetchGuestSubjectDetail, subscribeSubject, unsubscribeSubject } = useSubject()
const isOwner = computed(() => !!subject.value.userId && isLoggedIn.value && user.value?.userId === subject.value.userId)
const manageOpen = ref(false)

// 登录态恢复后带 token 重拉详情，拿到 isSubscribed（SSR 直出恒 false）；失败保持公开数据
const refreshSubjectAuth = async () => {
  const id = subjectId.value
  if (!id || !user.value || !hasSubject.value) {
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

// SPA 切换专栏：先清空旧数据避免串专栏；无效 id 直接停在错误态不发请求，有效 id 先查专栏再拉文章
let switchSeq = 0
watch(validSubjectId, async (id) => {
  const seq = ++switchSeq
  if (keywordTimer) {
    clearTimeout(keywordTimer)
    keywordTimer = undefined
  }
  keyword.value = ''
  appliedKeyword.value = ''
  sortKey.value = 'latest'
  manageOpen.value = false
  reset()
  subjectRes.value = { data: null }
  articleRes.value = { data: { list: [] } }
  if (!id) {
    return
  }
  await refreshSubject()
  if (seq !== switchSeq || !hasSubject.value) {
    return
  }
  await Promise.all([refreshArticles(), refreshSubjectAuth()])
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

// 头部作者：可点进个人空间
.author-link {
  color: var(--color-text-2);
  transition: color 0.2s ease;

  &:hover {
    color: var(--color-primary);
  }
}

// 文章流工具条：标题搜索 + 排序 + 作者管理入口
.feed-header {
  flex-wrap: wrap;
  gap: 10px;

  .feed-tools {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }
}

.article-search {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 200px;
  padding: 0 10px;
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
  color: var(--color-text-3);
  transition: border-color 0.2s ease;

  &:focus-within {
    border-color: var(--color-primary);
  }

  .search-input {
    flex: 1;
    min-width: 0;
    padding: 6px 0;
    border: 0;
    background-color: transparent;
    font-size: 13px;
    color: var(--color-text-1);
    outline: none;

    &::placeholder {
      color: var(--color-text-3);
    }
  }
}

.sort-select {
  min-width: 108px;
}

@media (max-width: 640px) {
  .feed-header .feed-tools {
    width: 100%;
  }

  .article-search {
    flex: 1;
    width: auto;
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

// 专栏不存在 / 无效 id 错误态
.column-not-found {
  padding: 64px 24px;
  text-align: center;

  .not-found-title {
    margin: 0 0 8px;
    font-size: 18px;
    font-weight: 600;
    color: var(--color-text-1);
  }

  .not-found-desc {
    margin: 0 0 20px;
    font-size: 14px;
    color: var(--color-text-3);
  }

  .not-found-action {
    display: inline-block;
    padding: 7px 18px;
    border-radius: var(--radius-sm);
    background-color: var(--color-primary);
    font-size: 13px;
    color: #fff;
    transition: opacity 0.2s ease;

    &:hover {
      opacity: 0.9;
    }
  }
}
</style>
