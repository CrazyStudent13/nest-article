<!-- 游戏详情页：顶部游戏信息卡（封面/名称/别名/平台/发售日期/商店链接/文章数）+ 关联文章列表（首屏 10 条，"加载更多"手动翻页，到底提示"已经到底了"）；游戏下无文章时空态；游戏不存在时服务端渲染按 404 响应并 noindex -->
<template>
  <div class="game">
    <template v-if="hasGame">
      <section class="game-header">
        <div class="header-top">
          <div class="cover">
            <img v-if="coverUrl" :src="coverUrl" :alt="game.name || ''" />
            <div v-else class="cover-placeholder">
              <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="6" y1="12" x2="10" y2="12" />
                <line x1="8" y1="10" x2="8" y2="14" />
                <line x1="15" y1="13" x2="15.01" y2="13" />
                <line x1="18" y1="11" x2="18.01" y2="11" />
                <rect x="2" y="6" width="20" height="12" rx="2" />
              </svg>
            </div>
          </div>
          <div class="info">
            <h1 class="title">{{ game.name || '游戏详情' }}</h1>
            <div class="meta">
              <span v-if="game.aliases">别名：{{ game.aliases }}</span>
              <span v-if="game.platforms">平台：{{ game.platforms }}</span>
              <span>发售：{{ game.releaseDate || '未定' }}</span>
              <span v-if="articleTotal">共 {{ articleTotal }} 篇文章</span>
              <span v-if="createTime">收录于 {{ createTime }}</span>
            </div>
          </div>
          <!-- 商店/官网外链：服务端写入已限定 http/https，渲染前再兜底一次防脏值 -->
          <a v-if="storeUrl" class="store-btn" :href="storeUrl" target="_blank" rel="noopener noreferrer">商店页面</a>
        </div>
      </section>

      <section class="feed-panel">
        <div class="feed-header">
          <h2 class="feed-title">关联文章</h2>
          <div class="feed-tools">
            <CommonSearchBox
              v-model="keyword"
              placeholder="搜索关联文章"
              :maxlength="64"
              @input="onKeywordInput"
              @keyup.enter="applyKeyword"
            />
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
        <CommonEmptyState v-else>该游戏下还没有文章</CommonEmptyState>

        <div v-if="articles.length && !finished" class="feed-loadmore">
          <button class="loadmore-btn" type="button" :disabled="loading" @click="loadMore">
            {{ loading ? '加载中…' : loadError ? '加载失败，点击重试' : '加载更多' }}
          </button>
        </div>
        <p v-else-if="articles.length && finished && loadedMore" class="feed-end">已经到底了</p>
      </section>
    </template>

    <section v-else-if="gameStatus === 'pending'" class="feed-panel">
      <CommonEmptyState text="加载中…" />
    </section>

    <section v-else class="feed-panel game-not-found">
      <h1 class="not-found-title">游戏不存在</h1>
      <p class="not-found-desc">该游戏不存在或已下架</p>
      <NuxtLink class="btn primary not-found-action" to="/">返回首页</NuxtLink>
    </section>
  </div>
</template>

<script setup lang="ts">
import { formatDate } from '@nest-article/utils'
import type { Article, Game } from '@nest-article/shared'

const route = useRoute()
const config = useRuntimeConfig()
// 严格校验正整数 id：缺 id 或非数字时不发请求，防止空 gameId 透传文章列表拉出全站文章流
const validGameId = computed(() => {
  const raw = String(route.query.id ?? '').trim()
  if (!/^\d+$/.test(raw)) {
    return 0
  }
  const num = Number(raw)
  return Number.isSafeInteger(num) && num > 0 ? num : 0
})
const gameId = computed(() => (validGameId.value ? String(validGameId.value) : ''))

const { data: gameRes, refresh: refreshGame, status: gameStatus } = await useFetch<{ data?: Game | null }>(
  `${config.public.apiBase}/api/post/game/guest/detail`,
  {
    query: computed(() => ({
      id: gameId.value
    })),
    immediate: validGameId.value > 0,
    watch: false,
    default: () => ({ data: null })
  }
)

const game = computed(() => gameRes.value?.data || {})
const hasGame = computed(() => validGameId.value > 0 && !!gameRes.value?.data?.id)

// 游戏不存在 / id 无效时服务端渲染按 404 响应并声明 noindex；请求进行中不算「不存在」
useNotFoundStatus(() => !hasGame.value && gameStatus.value !== 'pending')

useSeoMeta({
  title: () => (game.value.name ? `${game.value.name} - 游戏 - ${SITE_NAME}` : `游戏详情 - ${SITE_NAME}`),
  ogTitle: () => game.value.name || '游戏详情',
  description: () => (game.value.name ? `${game.value.name} 的游戏信息与关联文章。` : `${SITE_NAME}的游戏详情页。`)
})
const createTime = computed(() => formatDate(game.value.createTime))
const coverUrl = computed(() => toCoverUrl(config.public.apiBase, game.value.cover))
// 商店链接只放行 http/https：服务端 DTO 写入时已校验，这里兜底防直改库的脏值渲染成 javascript: 链接
const storeUrl = computed(() => {
  const url = game.value.storeUrl || ''
  return /^https?:\/\//.test(url) ? url : ''
})

// 文章流筛选：标题搜索（400ms 防抖）+ 排序；gameId 之外的参数直接透传给 guest/list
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
  const filters: Record<string, any> = { gameId: gameId.value }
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
  // 仅当游戏存在时才拉取文章列表，防止无效/不存在 id 落空透传拉出全站文章
  immediate: hasGame.value,
  watch: false,
  default: () => ({ data: { list: [] } })
})

// 筛选条件与首屏查询共用，加载更多时自动携带搜索与排序参数
const { articles, total, loading, loadError, finished, loadedMore, loadMore, reset } = useArticleFeed(
  articleRes,
  feedFilters
)

// 搜索/排序变化时仅在有效游戏下重拉首屏文章
watch([appliedKeyword, sortKey], () => {
  if (hasGame.value) {
    refreshArticles()
  }
})

// 头部统计用游戏关联文章总数（guest 口径：已发布），不随搜索/排序的筛选结果变化
const articleTotal = computed(() => game.value.articleCount ?? total.value)

// SPA 切换游戏：先清空旧数据避免串游戏；无效 id 直接停在错误态不发请求，有效 id 先查游戏再拉文章
let switchSeq = 0
watch(validGameId, async (id) => {
  const seq = ++switchSeq
  if (keywordTimer) {
    clearTimeout(keywordTimer)
    keywordTimer = undefined
  }
  keyword.value = ''
  appliedKeyword.value = ''
  sortKey.value = 'latest'
  reset()
  gameRes.value = { data: null }
  articleRes.value = { data: { list: [] } }
  if (!id) {
    return
  }
  await refreshGame()
  if (seq !== switchSeq || !hasGame.value) {
    return
  }
  await refreshArticles()
})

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
.game-header {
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

// 商店/官网外链入口：与专栏页「管理文章」同款描边按钮
.store-btn {
  flex-shrink: 0;
  padding: 5px 14px;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-sm);
  background-color: transparent;
  font-size: 13px;
  color: var(--color-primary);
  cursor: pointer;
  text-decoration: none;
  transition: background-color 0.2s ease;

  &:hover {
    background-color: var(--color-primary-light);
  }
}

// 文章流工具条：标题搜索 + 排序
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

.sort-select {
  min-width: 108px;
}

@media (max-width: 640px) {
  .feed-header .feed-tools {
    width: 100%;
  }
}

// 游戏不存在 / 无效 id 错误态
.game-not-found {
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