<!-- 创作者中心-粉丝管理：粉丝总数/互关数统计卡 + 全部/互关 tab + 昵称搜索 + 粉丝列表（行内可回关/取关） -->
<template>
  <div class="creator-fans">
    <div class="stat-cards">
      <div class="stat-card">
        <span class="stat-num">{{ fanNum }}</span>
        <span class="stat-label">粉丝总数</span>
      </div>
      <div class="stat-card">
        <span class="stat-num">{{ mutualNum }}</span>
        <span class="stat-label">互关粉丝</span>
      </div>
    </div>

    <div class="feed-panel">
      <div class="feed-header">
        <div class="tabs">
          <button class="tab" type="button" :class="{ active: activeTab === 'all' }" @click="switchTab('all')">全部粉丝</button>
          <button class="tab" type="button" :class="{ active: activeTab === 'mutual' }" @click="switchTab('mutual')">互关粉丝</button>
        </div>
        <div class="search-box">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
            <path d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z" />
          </svg>
          <input v-model="keyword" type="search" placeholder="搜索粉丝昵称" />
        </div>
      </div>

      <div v-if="users.length" class="row-list">
        <FollowUserRow v-for="item in users" :key="item.userId" :user-info="item" @click="goSpace(item)" @change="onRowChange" />
      </div>
      <CommonEmptyState v-else-if="!loading">{{ emptyText }}</CommonEmptyState>

      <CommonPagination :page="page" :total="total" :page-size="PAGE_SIZE" @update:page="loadFans" />
    </div>
  </div>
</template>

<script setup lang="ts">
import type { FanListResult, FanListType, FollowUserItem, ViewerFollowState } from '@nest-acticle/shared'

definePageMeta({
  layout: 'creator',
  middleware: 'auth',
  authNoToken: 'stay',
  authRestoreFail: 'stay'
})

const { isLoggedIn } = useUser()
const { fetchMyFans } = useFollow()

const PAGE_SIZE = 10

const activeTab = ref<FanListType>('all')
const keyword = ref('')
const searchKeyword = ref('')
// 头部统计随列表同请求返回（接口一次给出 fanNum/mutualNum）
const fanNum = ref(0)
const mutualNum = ref(0)

const fansList = usePagedList<FollowUserItem>(
  (params) =>
    fetchMyFans({
      ...params,
      type: activeTab.value,
      ...(searchKeyword.value ? { keyword: searchKeyword.value } : {})
    }),
  { pageSize: PAGE_SIZE, initialLoading: true }
)
const { page, total, list: users, loading, error } = fansList

// 统计只在被采纳的请求里回写：usePagedList 对过期响应返回 null，快速切 tab 不会用旧数据覆盖
const loadFans = async (target = 1) => {
  const data = (await fansList.load(target)) as FanListResult | null
  if (data) {
    fanNum.value = data.fanNum
    mutualNum.value = data.mutualNum
  }
}

// 昵称搜索：输入防抖 400ms 后真正生效（与专栏管理一致）
let searchTimer: ReturnType<typeof setTimeout> | null = null
watch(keyword, (value) => {
  if (searchTimer) {
    clearTimeout(searchTimer)
  }
  searchTimer = setTimeout(() => {
    searchKeyword.value = value.trim()
  }, 400)
})

watch(searchKeyword, () => loadFans(1))

const switchTab = (tab: FanListType) => {
  if (activeTab.value === tab) {
    return
  }
  activeTab.value = tab
  return loadFans(1)
}

// 行内回关/取关后回写行数据，并增量修正互关统计（按钮回读 status 后才上报，此时互关态已权威）
const onRowChange = (payload: { userId: number; state: ViewerFollowState; fanNum: number }) => {
  const row = users.value.find((item) => item.userId === payload.userId)
  if (!row) {
    return
  }
  const wasMutual = row.followState === 'mutual'
  row.fanNum = payload.fanNum
  row.followState = payload.state
  const isMutual = payload.state === 'mutual'
  if (wasMutual !== isMutual) {
    mutualNum.value = Math.max(0, mutualNum.value + (isMutual ? 1 : -1))
  }
}

const goSpace = (item: { userId: number }) => {
  return navigateTo({
    path: '/user/space',
    query: { id: String(item.userId) }
  })
}

const emptyText = computed(() => {
  if (error.value) {
    return error.value
  }
  if (searchKeyword.value) {
    return `没有找到昵称包含「${searchKeyword.value}」的粉丝`
  }
  return activeTab.value === 'mutual' ? '还没有互关粉丝，去关注那些关注你的读者吧' : '还没有粉丝，继续创作好内容吧'
})

// 登录态就绪后拉取（布局侧守卫登录后才渲染本页）
watch(
  isLoggedIn,
  (val) => {
    if (val) {
      loadFans(1)
    }
  },
  { immediate: true }
)
</script>

<style lang="less" scoped>
.stat-cards {
  display: flex;
  gap: 16px;
  margin-bottom: 16px;
}

.stat-card {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 20px 24px;
  background-color: var(--color-surface);
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-md);

  .stat-num {
    font-size: 26px;
    font-weight: 600;
    line-height: 32px;
    color: var(--color-text-1);
  }

  .stat-label {
    font-size: 13px;
    color: var(--color-text-3);
  }
}

.tabs {
  display: flex;
  align-items: center;
  gap: 20px;

  .tab {
    padding: 0 0 6px;
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    font-size: 15px;
    color: var(--color-text-2);
    cursor: pointer;
    transition:
      color 0.2s ease,
      border-color 0.2s ease;

    &:hover {
      color: var(--color-text-1);
    }

    &.active {
      border-color: var(--color-primary);
      color: var(--color-text-1);
      font-weight: 600;
    }
  }
}

// 昵称搜索框（与专栏管理同规格）
.search-box {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 240px;
  padding: 6px 12px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background-color: var(--color-bg);
  color: var(--color-text-3);
  transition: border-color 0.2s ease;

  &:focus-within {
    border-color: var(--color-primary);
  }

  input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: none;
    background: transparent;
    font-size: 13px;
    color: var(--color-text-1);

    &::placeholder {
      color: var(--color-text-3);
    }
  }
}
</style>
