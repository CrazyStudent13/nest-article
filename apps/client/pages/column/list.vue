<!-- 专栏列表页：最新（SSR 直出）/ 订阅（登录后懒加载）双 tab，无限滚动；点击行跳专栏详情 -->
<template>
  <div class="feed-panel">
    <div class="feed-header">
      <div class="feed-tabs">
        <button class="feed-tab" :class="{ active: feedTab === 'latest' }" type="button" @click="switchTab('latest')">最新</button>
        <button class="feed-tab" :class="{ active: feedTab === 'subscribed' }" type="button" @click="switchTab('subscribed')">订阅</button>
      </div>
      <span v-if="currentTotal" class="feed-count">共 {{ currentTotal }} 个</span>
    </div>

    <template v-if="currentSubjects.length">
      <column-card
        v-for="item in currentSubjects"
        :key="item.id || item.title"
        :column-info="item"
        @click="handleRowClick(item)"
        @change="onSubscribeChange"
      />
    </template>

    <template v-else-if="feedTab === 'subscribed'">
      <CommonEmptyState v-if="subscribedPageLoading">加载中…</CommonEmptyState>
      <CommonEmptyState v-else-if="currentError">
        订阅列表加载失败
        <button class="btn primary empty-action" type="button" @click="retryCurrent">重试</button>
      </CommonEmptyState>
      <CommonEmptyState v-else>
        还没有订阅专栏
        <button class="btn primary empty-action" type="button" @click="switchTab('latest')">看看最新专栏</button>
      </CommonEmptyState>
    </template>

    <template v-else>
      <CommonEmptyState v-if="latestPageLoading">加载中…</CommonEmptyState>
      <CommonEmptyState v-else-if="latestInitialError">
        专栏列表加载失败
        <button class="btn primary empty-action" type="button" @click="retryCurrent">重试</button>
      </CommonEmptyState>
      <CommonEmptyState v-else>暂无专栏，敬请期待</CommonEmptyState>
    </template>

    <!-- 无限滚动：哨兵进入视口自动追加；出错时显示手动重试 -->
    <div v-show="currentSubjects.length" ref="sentinelRef" class="feed-sentinel" />
    <div v-if="currentError && currentSubjects.length" class="feed-loadmore">
      <button class="loadmore-btn" type="button" :disabled="currentLoading" @click="retryCurrent">
        {{ currentLoading ? '加载中…' : '加载失败，点击重试' }}
      </button>
    </div>
    <p v-if="currentSubjects.length && currentFinished && currentLoadedMore" class="feed-end">已经到底了</p>
  </div>
</template>

<script setup lang="ts">
import type { Subject } from '@nest-article/shared'

useSeoMeta({
  title: `专栏 - ${SITE_NAME}`,
  ogTitle: '专栏',
  description: `${SITE_NAME}的专栏频道，系列化的游戏内容合集。`
})

const config = useRuntimeConfig()

// 最新：SSR 首屏 10 条（服务端默认按创建时间倒序），后续页由 useSubjectFeed 追加
const latestFilters = computed(() => ({}))
const {
  data: latestRes,
  error: latestFetchError,
  status: latestFetchStatus,
  refresh: refreshLatest
} = await useFetch<{ code?: number; data?: { list?: Subject[]; total?: number } }>(
  `${config.public.apiBase}/api/post/subject/guest/list`,
  {
    query: {
      pageNum: 1,
      pageSize: 10
    },
    default: () => ({ data: { list: [], total: 0 } })
  }
)
const latestRetryLoading = ref(false)
const latestRetryError = ref(false)
const latestPageLoading = computed(() => latestFetchStatus.value === 'pending' || latestRetryLoading.value)
const latestInitialError = computed(
  () =>
    latestRetryError.value ||
    Boolean(latestFetchError.value) ||
    (latestRes.value?.code != null && latestRes.value.code !== 200)
)

const {
  subjects: latestSubjects,
  total: latestTotal,
  loading: latestLoading,
  loadError: latestError,
  finished: latestFinished,
  loadedMore: latestLoadedMore,
  loadMore: latestLoadMore,
  reset: latestReset
} = useSubjectFeed(latestRes, latestFilters, 10)

// 订阅：登录后按需拉取第 1 页，之后翻页交给 useSubjectFeed
const { user, isLoggedIn, ensureUserRestored } = useUser()
const { isOpen: authModalOpen, openLogin } = useAuthModal()
const { fetchGuestSubjects, fetchSubscribedSubjects } = useSubject()

const feedTab = ref<'latest' | 'subscribed'>('latest')
const subscribedInitial = ref<{ data?: { list?: Subject[]; total?: number } } | null>(null)
const subscribedLoaded = ref(false)
const subscribedPageLoading = ref(false)
const subscribedPageError = ref('')
const subscribedFilters = computed(() => (user.value?.userId ? { userId: user.value.userId } : {}))

const {
  subjects: subscribedSubjects,
  total: subscribedTotal,
  loading: subscribedLoading,
  loadError: subscribedError,
  finished: subscribedFinished,
  loadedMore: subscribedLoadedMore,
  loadMore: subscribedLoadMore,
  reset: subscribedReset,
  remove: subscribedRemove
} = useSubjectFeed(subscribedInitial, subscribedFilters, 10, '/api/post/subject/guest/subscribed')

// 每次进入订阅栏都重拉第 1 页：在其他栏退订/新订阅后回来能立即保持一致
const loadSubscribedFirstPage = async () => {
  const userId = user.value?.userId
  if (!userId) {
    return
  }
  subscribedPageLoading.value = true
  subscribedPageError.value = ''
  try {
    const page = await fetchSubscribedSubjects({ userId, pageNum: 1, pageSize: 10 })
    subscribedReset()
    subscribedInitial.value = { data: { list: page.list, total: page.total } }
    subscribedLoaded.value = true
  } catch (error: any) {
    subscribedPageError.value = error?.message || '加载失败'
  } finally {
    subscribedPageLoading.value = false
  }
}

// 当前 tab 的统一视图：两栏 feed 实例按 tab 转发，模板只消费 current*
const currentSubjects = computed(() =>
  feedTab.value === 'latest' ? latestSubjects.value : subscribedSubjects.value
)
const currentTotal = computed(() => (feedTab.value === 'latest' ? latestTotal.value : subscribedTotal.value))
const currentLoading = computed(() =>
  feedTab.value === 'latest' ? latestLoading.value : subscribedPageLoading.value || subscribedLoading.value
)
const currentError = computed(() =>
  feedTab.value === 'latest' ? latestError.value : subscribedPageError.value || subscribedError.value
)
const currentFinished = computed(() =>
  feedTab.value === 'latest' ? latestFinished.value : subscribedFinished.value
)
const currentLoadedMore = computed(() =>
  feedTab.value === 'latest' ? latestLoadedMore.value : subscribedLoadedMore.value
)

// ---------- 无限滚动：哨兵进入视口自动加载下一页，追加后若仍在视口内继续加载 ----------
const sentinelRef = ref<HTMLElement | null>(null)
let observer: IntersectionObserver | null = null

const maybeLoadMore = () => {
  if (currentLoading.value || currentFinished.value || currentError.value || !currentSubjects.value.length) {
    return
  }
  const el = sentinelRef.value
  if (el && el.getBoundingClientRect().top < window.innerHeight + 200) {
    const next = feedTab.value === 'latest' ? latestLoadMore() : subscribedLoadMore()
    next.then(() => maybeLoadMore())
  }
}

// 切 tab：订阅栏先静默恢复登录态，未登录弹登录框并记住意图，登录成功后自动切入
const pendingSubscribed = ref(false)

const enterSubscribedTab = async () => {
  feedTab.value = 'subscribed'
  await loadSubscribedFirstPage()
  await nextTick()
  maybeLoadMore()
}

const switchTab = async (tab: 'latest' | 'subscribed') => {
  if (feedTab.value === tab) {
    return
  }
  if (tab === 'subscribed') {
    await ensureUserRestored()
    if (!isLoggedIn.value) {
      pendingSubscribed.value = true
      openLogin()
      return
    }
    await enterSubscribedTab()
    return
  }
  feedTab.value = 'latest'
  await nextTick()
  maybeLoadMore()
}

// 登录态切换：登录成功接住进入订阅栏的意图；退出登录作废订阅数据并回到最新
watch(isLoggedIn, (loggedIn) => {
  if (loggedIn) {
    if (pendingSubscribed.value) {
      pendingSubscribed.value = false
      enterSubscribedTab()
    }
    return
  }
  pendingSubscribed.value = false
  subscribedReset()
  subscribedInitial.value = null
  subscribedLoaded.value = false
  subscribedPageError.value = ''
  if (feedTab.value === 'subscribed') {
    feedTab.value = 'latest'
  }
})

// 关掉登录弹窗但没登录：放弃进入订阅栏的意图
watch(authModalOpen, (open) => {
  if (!open && !isLoggedIn.value) {
    pendingSubscribed.value = false
  }
})

// 失败重试：首屏加载失败重拉第 1 页，其余情况重试当前栏的追加页
const retryCurrent = async () => {
  if (feedTab.value === 'subscribed' && !subscribedLoaded.value) {
    await loadSubscribedFirstPage()
  } else if (feedTab.value === 'latest' && !latestSubjects.value.length && latestInitialError.value) {
    latestRetryLoading.value = true
    latestRetryError.value = false
    try {
      if (user.value) {
        const page = await fetchGuestSubjects({ pageNum: 1, pageSize: 10 })
        latestReset()
        latestRes.value = { code: 200, data: { list: page.list, total: page.total } }
        latestFetchError.value = undefined
      } else {
        await refreshLatest()
      }
    } catch {
      latestRetryError.value = true
    } finally {
      latestRetryLoading.value = false
    }
  } else {
    await (feedTab.value === 'latest' ? latestLoadMore() : subscribedLoadMore())
  }
  await nextTick()
  maybeLoadMore()
}

onMounted(async () => {
  observer = new IntersectionObserver(
    (entries) => {
      if (entries[0]?.isIntersecting) {
        maybeLoadMore()
      }
    },
    { rootMargin: '200px' }
  )
  if (sentinelRef.value) {
    observer.observe(sentinelRef.value)
  }

  // SSR 无 token：先恢复登录态并按需带 token 重拉最新栏回填 isSubscribed（再触发 maybeLoadMore，配合 useSubjectFeed seq 守卫彻底消除竞态）
  await ensureUserRestored()
  if (user.value) {
    try {
      const page = await fetchGuestSubjects({ pageNum: 1, pageSize: 10 })
      latestReset()
      latestRes.value = { code: 200, data: { list: page.list, total: page.total } }
      latestFetchError.value = undefined
      latestRetryError.value = false
    } catch {
      /* 静默：订阅状态缺失不影响浏览 */
    }
  }
  await nextTick()
  maybeLoadMore()
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
})

// 卡内订阅/退订后同步两栏的订阅态；订阅栏内退订则直接移除该行
const onSubscribeChange = (payload: { subjectId?: number; subscribed: boolean; subscriberCount: number }) => {
  const sync = (item: Subject) => {
    if (item.id === payload.subjectId) {
      item.isSubscribed = payload.subscribed
      item.subscriberCount = payload.subscriberCount
    }
  }
  latestSubjects.value.forEach(sync)
  subscribedSubjects.value.forEach(sync)
  if (!payload.subscribed && feedTab.value === 'subscribed') {
    subscribedRemove(payload.subjectId)
  }
}

const handleRowClick = (item: Subject) => {
  return navigateTo({
    path: '/column/detail',
    query: {
      id: item.id
    }
  })
}
</script>

<style lang="less" scoped>
// 头部 tabs：与首页同款文字 tab + 短圆条下划线（骑在头部边框线上——tab 组撑满 49px 头部高度，做法与原因见首页）
.feed-header {
  padding-bottom: 0;
  align-items: stretch;

  .feed-tabs {
    display: flex;
    align-items: stretch;
    gap: 20px;
  }

  .feed-tab {
    position: relative;
    display: flex;
    align-items: center;
    padding: 0 2px;
    border: 0;
    background-color: transparent;
    font-size: 14px;
    color: var(--color-text-2);
    cursor: pointer;
    transition: color 0.2s ease;

    &:hover {
      color: var(--color-text-1);
    }

    &.active {
      color: var(--color-primary);
      font-weight: 500;
    }

    &::after {
      content: '';
      position: absolute;
      left: 50%;
      bottom: -2px;
      transform: translateX(-50%);
      width: 28px;
      height: 3px;
      border-radius: 2px;
      background-color: transparent;
      transition: background-color 0.2s ease;
    }

    &.active::after {
      background-color: var(--color-primary);
    }
  }

  .feed-count {
    display: flex;
    align-items: center;
    font-size: 13px;
    color: var(--color-text-3);
  }
}

// 无限滚动哨兵：仅撑起触发区域
.feed-sentinel {
  height: 1px;
}

// 空态里的动作按钮：块级居中
.empty-action {
  display: block;
  margin: 12px auto 0;
}
</style>
