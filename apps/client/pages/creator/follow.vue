<!-- 创作者中心-关注与粉丝：粉丝/关注双 tab + 统计卡 + 昵称搜索 + 仅看互关 + 列表（行内回关/取消关注） -->
<template>
  <div class="creator-follow">
    <div class="stat-cards">
      <div class="stat-card">
        <span class="stat-num">{{ totalCount }}</span>
        <span class="stat-label">{{ section === 'fans' ? '粉丝总数' : '关注总数' }}</span>
      </div>
      <div class="stat-card">
        <span class="stat-num">{{ mutualNum }}</span>
        <span class="stat-label">互关</span>
      </div>
    </div>

    <div class="feed-panel">
      <div class="feed-header">
        <div class="tabs">
          <button class="tab" type="button" :class="{ active: section === 'fans' }" @click="switchSection('fans')">粉丝</button>
          <button class="tab" type="button" :class="{ active: section === 'following' }" @click="switchSection('following')">关注</button>
        </div>
        <div class="header-tools">
          <button
            class="mutual-toggle"
            type="button"
            :class="{ active: mutualOnly }"
            :aria-pressed="mutualOnly"
            @click="toggleMutual"
          >
            仅看互关
          </button>
          <div class="search-box">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
              <path d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z" />
            </svg>
            <input v-model="keyword" type="search" :placeholder="section === 'fans' ? '搜索粉丝昵称' : '搜索关注的人'" />
          </div>
        </div>
      </div>

      <div v-if="users.length" class="row-list">
        <FollowUserRow v-for="item in users" :key="item.userId" :user-info="item" @click="goSpace(item)" @change="onRowChange" />
      </div>
      <CommonEmptyState v-else-if="loading" text="加载中…" />
      <CommonEmptyState v-else-if="error">
        {{ error }}
        <button class="retry-btn" type="button" @click="loadRelations(page)">重试</button>
      </CommonEmptyState>
      <CommonEmptyState v-else>{{ emptyText }}</CommonEmptyState>

      <CommonPagination :page="page" :total="total" :page-size="PAGE_SIZE" @update:page="loadRelations" />
    </div>
  </div>
</template>

<script setup lang="ts">
import type { FollowUserItem, RelationListResult, RelationSection, ViewerFollowState } from '@nest-acticle/shared'

definePageMeta({
  layout: 'creator',
  middleware: 'auth',
  authNoToken: 'stay',
  authRestoreFail: 'stay'
})

const { isLoggedIn } = useUser()
const { fetchMyRelations } = useFollow()

const PAGE_SIZE = 10

const section = ref<RelationSection>('fans')
const mutualOnly = ref(false)
const keyword = ref('')
const searchKeyword = ref('')
// 头部统计随列表同请求返回（totalCount 为该方向总数，不随筛选变化）
const totalCount = ref(0)
const mutualNum = ref(0)

const relationList = usePagedList<FollowUserItem>(
  (params) =>
    fetchMyRelations(section.value, {
      ...params,
      ...(mutualOnly.value ? { type: 'mutual' } : {}),
      ...(searchKeyword.value ? { keyword: searchKeyword.value } : {})
    }),
  { pageSize: PAGE_SIZE, initialLoading: true }
)
const { page, total, list: users, loading, error } = relationList

// 统计只在被采纳的请求里回写：usePagedList 对过期响应返回 null，快速切 tab 不会用旧数据覆盖
const loadRelations = async (target = 1) => {
  const data = (await relationList.load(target)) as RelationListResult | null
  if (data) {
    totalCount.value = data.totalCount
    mutualNum.value = data.mutualNum
  }
}

const switchSection = (next: RelationSection) => {
  if (section.value === next) {
    return
  }
  section.value = next
  return loadRelations(1)
}

const toggleMutual = () => {
  mutualOnly.value = !mutualOnly.value
  return loadRelations(1)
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

watch(searchKeyword, () => loadRelations(1))

// 行内回关/取消关注后回写行数据，同步修正统计卡与「仅看互关」筛选列表
const onRowChange = (payload: { userId: number; state: ViewerFollowState; fanNum: number }) => {
  const row = users.value.find((item) => item.userId === payload.userId)
  if (!row) {
    return
  }
  const wasMutual = row.followState === 'mutual'
  const wasFollowing = row.followState === 'following' || wasMutual
  row.fanNum = payload.fanNum
  row.followState = payload.state
  const isMutual = payload.state === 'mutual'
  const isFollowing = payload.state === 'following' || isMutual
  if (wasMutual !== isMutual) {
    mutualNum.value = Math.max(0, mutualNum.value + (isMutual ? 1 : -1))
  }
  // 关注 tab 下总数反映「我关注的人数」，取关/重新关注同步增减（粉丝 tab 总数为关注我的人数，不受本人回关影响）
  if (section.value === 'following' && wasFollowing !== isFollowing) {
    totalCount.value = Math.max(0, totalCount.value + (isFollowing ? 1 : -1))
  }
  // 开启「仅看互关」后取消关注变为非互关：立即移出当前列表并修正总数；页空且非首页时回退一页
  if (mutualOnly.value && !isMutual) {
    users.value = users.value.filter((item) => item.userId !== payload.userId)
    total.value = Math.max(0, total.value - 1)
    if (!users.value.length && page.value > 1) {
      loadRelations(page.value - 1)
    }
  }
}

const goSpace = (item: { userId: number }) => {
  return navigateTo({
    path: '/user/space',
    query: { id: String(item.userId) }
  })
}

const emptyText = computed(() => {
  if (searchKeyword.value) {
    return `没有找到昵称包含「${searchKeyword.value}」的${section.value === 'fans' ? '粉丝' : '用户'}`
  }
  if (mutualOnly.value) {
    return section.value === 'fans' ? '还没有互关粉丝，去关注那些关注你的读者吧' : '还没有互关用户，去关注更多作者吧'
  }
  return section.value === 'fans' ? '还没有粉丝，继续创作好内容吧' : '还没有关注任何人，去发现喜欢的作者吧'
})

// 登录态就绪后拉取（布局侧守卫登录后才渲染本页）
watch(
  isLoggedIn,
  (val) => {
    if (val) {
      loadRelations(1)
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

.header-tools {
  display: flex;
  align-items: center;
  gap: 12px;
}

// 仅看互关开关：沿用全站 pill 小按键形态
.mutual-toggle {
  padding: 6px 14px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background-color: transparent;
  font-size: 13px;
  color: var(--color-text-2);
  cursor: pointer;
  white-space: nowrap;
  transition:
    color 0.2s ease,
    border-color 0.2s ease,
    background-color 0.2s ease;

  &:hover {
    color: var(--color-primary);
    border-color: var(--color-primary);
  }

  &.active {
    background-color: var(--color-primary-light);
    border-color: var(--color-primary);
    color: var(--color-primary);
  }
}

// 昵称搜索框（与专栏管理同规格）
.search-box {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 220px;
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

.retry-btn {
  display: block;
  margin: 12px auto 0;
  padding: 6px 16px;
  border: 0;
  border-radius: var(--radius-sm);
  background-color: var(--color-primary);
  font-size: 13px;
  color: #fff;
  cursor: pointer;
  transition: opacity 0.2s ease;

  &:hover {
    opacity: 0.9;
  }
}
</style>
