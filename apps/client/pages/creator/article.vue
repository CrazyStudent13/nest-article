<!-- 创作者中心-文章管理：状态 tab + 标题搜索 + 分页列表，操作含 编辑/下架/发布/删除 -->
<template>
  <div class="creator-article">
    <div class="feed-panel">
      <div class="tab-bar">
        <div class="tab-items">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            class="tab-item"
            :class="{ active: activeTab === tab.key }"
            type="button"
            @click="switchTab(tab.key)"
          >
            {{ tab.label }}{{ countText(tab.key) }}
          </button>
        </div>
        <div class="tab-tools">
          <div class="search-box">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
              <path d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z" />
            </svg>
            <input v-model="keyword" type="search" placeholder="请输入标题关键字" />
          </div>
        </div>
      </div>

      <div v-if="displayRows.length" class="row-list">
        <CreatorArticleRow
          v-for="row in displayRows"
          :key="rowKey(row)"
          :article="row"
          :local="isLocalRow(row)"
          :subject-name="subjectMap[row.subjectId ?? 0]"
          @edit="goEdit(row)"
          @toggle="togglePublish(row)"
          @remove="removeRow(row)"
        />
      </div>
      <CommonEmptyState v-else>{{ loading ? '加载中…' : emptyText }}</CommonEmptyState>

      <CommonPagination v-if="rows.length" v-model:page="pageNum" :total="total" :page-size="PAGE_SIZE" />
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Article } from '@nest-acticle/shared'
import { readDrafts, writeDrafts, type DraftItem } from '~/composables/useDraftBox'

definePageMeta({
  layout: 'creator',
  middleware: 'auth',
  authNoToken: 'stay',
  authRestoreFail: 'stay'
})

// 行数据契约见 @nest-acticle/shared 的 Article（publishStatus/auditStatus 取值注释也在包内）

const { user, isLoggedIn } = useUser()
const { fetchArticles, updateArticle, deleteArticle } = useArticleManage()
const { fetchSubjects } = useSubject()

const PAGE_SIZE = 20
// 审核中 tab 的合并查询拉取上限：后端 auditStatus 仅支持单值，两个状态各拉一次在前端合并分页
const AUDIT_FETCH_SIZE = 100

// 状态 tab：待发布当前发文链路不会产生，不放假 tab；草稿箱/审核中按用户习惯放已发布左侧
const tabs = [
  { key: 'all', label: '全部' },
  { key: '0', label: '草稿箱' },
  { key: 'auditing', label: '审核中' },
  { key: '2', label: '已发布' },
  { key: '3', label: '已下架' }
] as const
type TabKey = (typeof tabs)[number]['key']

const activeTab = ref<TabKey>('all')
const keyword = ref('')
const searchKeyword = ref('')
const rows = ref<Article[]>([])
const total = ref(0)
const pageNum = ref(1)
const loading = ref(false)
const loadError = ref('')

// 本地草稿：编辑器 localStorage 自动保存的未落库内容，草稿箱 tab 置顶合并展示（仅本机，跨设备不同步）
type LocalRow = Article & { localDraftId: string }
const localDrafts = ref<DraftItem[]>([])
const refreshLocalDrafts = () => {
  const userId = user.value?.userId
  localDrafts.value = userId
    ? readDrafts()
        .filter((d) => d.userId === userId && !d.articleId)
        .sort((a, b) => b.updateTime - a.updateTime)
    : []
}
const localRows = computed<LocalRow[]>(() => {
  if (activeTab.value !== '0' || pageNum.value !== 1) {
    return []
  }
  const kw = searchKeyword.value.trim().toLowerCase()
  return localDrafts.value
    .filter((d) => !kw || (d.title || '').toLowerCase().includes(kw))
    .map((d) => ({
      title: d.title || '无标题',
      publishStatus: '0',
      createTime: new Date(d.updateTime).toISOString(),
      localDraftId: d.id
    }))
})
const displayRows = computed(() => (activeTab.value === '0' && pageNum.value === 1 ? [...localRows.value, ...rows.value] : rows.value))
const isLocalRow = (row: Article) => !!(row as LocalRow).localDraftId
const rowKey = (row: Article) => (row as LocalRow).localDraftId || row.id

// 各 tab 的文章数量：进页与写操作后刷新（只取 total，pageSize=1 最小开销）；审核中 = 审核中 + 审核失败 之和
const counts = ref<Record<TabKey, number> | null>(null)
const countText = (key: TabKey) => {
  const value = counts.value?.[key]
  if (value === undefined) {
    return ''
  }
  // 草稿箱数量含本机自动保存的本地草稿
  return `（${key === '0' ? value + localDrafts.value.length : value}）`
}
const loadCounts = async () => {
  if (!user.value) {
    return
  }
  try {
    const base = { userId: user.value.userId, pageNum: 1, pageSize: 1 }
    const countQuery = (overrides: Record<string, any>) =>
      fetchArticles({ ...base, ...overrides }).then((data) => data.total ?? 0)
    const [all, published, draft, offline, auditing, rejected] = await Promise.all([
      countQuery({}),
      countQuery({ publishStatus: '2' }),
      countQuery({ publishStatus: '0' }),
      countQuery({ publishStatus: '3' }),
      countQuery({ auditStatus: '1' }),
      countQuery({ auditStatus: '3' })
    ])
    counts.value = { all, '2': published, '0': draft, '3': offline, auditing: auditing + rejected }
  } catch {
    // 数量加载失败不阻塞列表，tab 不显示括号数字
  }
}

// 组装基础查询条件（userId 固定只查自己的文章；调用点均在 user 就绪守卫之后）
const buildQuery = (overrides: Record<string, any>) => {
  return {
    userId: user.value!.userId,
    pageNum: pageNum.value,
    pageSize: PAGE_SIZE,
    orderByColumn: 'createTime',
    isAsc: 'descending',
    ...(searchKeyword.value ? { title: searchKeyword.value } : {}),
    ...overrides
  }
}

// 拉取当前页数据：审核中 tab 合并「审核中 + 审核失败」两个状态后前端分页，其余按 publishStatus 直查
const loadList = async () => {
  if (!user.value) {
    return
  }
  loading.value = true
  loadError.value = ''
  try {
    if (activeTab.value === 'auditing') {
      const base = {
        userId: user.value.userId,
        pageNum: 1,
        pageSize: AUDIT_FETCH_SIZE,
        orderByColumn: 'createTime',
        isAsc: 'descending',
        ...(searchKeyword.value ? { title: searchKeyword.value } : {})
      }
      const [auditing, rejected] = await Promise.all([
        fetchArticles({ ...base, auditStatus: '1' }),
        fetchArticles({ ...base, auditStatus: '3' })
      ])
      const merged = [...(auditing.list || []), ...(rejected.list || [])].sort((a, b) =>
        (b.createTime || '').localeCompare(a.createTime || '')
      )
      total.value = merged.length
      rows.value = merged.slice((pageNum.value - 1) * PAGE_SIZE, pageNum.value * PAGE_SIZE)
    } else {
      const data = await fetchArticles(buildQuery(activeTab.value === 'all' ? {} : { publishStatus: activeTab.value }))
      rows.value = data.list || []
      total.value = data.total ?? rows.value.length
    }
  } catch (error: any) {
    loadError.value = error?.message || '加载失败，请稍后重试'
    rows.value = []
    showToast(loadError.value, 'error')
  } finally {
    loading.value = false
  }
}

const switchTab = (key: TabKey) => {
  if (activeTab.value === key) {
    return
  }
  activeTab.value = key
  pageNum.value = 1
  rows.value = []
  loadError.value = ''
  return loadList()
}

// 标题搜索：输入防抖 400ms 后真正生效
let searchTimer: ReturnType<typeof setTimeout> | null = null
watch(keyword, (value) => {
  if (searchTimer) {
    clearTimeout(searchTimer)
  }
  searchTimer = setTimeout(() => {
    const next = value.trim()
    if (next === searchKeyword.value) {
      return
    }
    searchKeyword.value = next
  }, 400)
})

watch(searchKeyword, () => {
  pageNum.value = 1
  rows.value = []
  return loadList()
})

// 分页翻页
watch(pageNum, () => {
  return loadList()
})

// 专栏名映射：一次拉全量自己的专栏，行卡按 subjectId 查名（查不到则不展示，孤儿引用兜底）
const subjectMap = ref<Record<number, string>>({})
const loadSubjects = async () => {
  if (!user.value) {
    return
  }
  try {
    const data = await fetchSubjects({ pageNum: 1, pageSize: 100 })
    const map: Record<number, string> = {}
    for (const item of data.list || []) {
      if (item.id !== undefined) {
        map[item.id] = item.title ?? ''
      }
    }
    subjectMap.value = map
  } catch {
    // 专栏名映射失败不阻塞文章列表
  }
}

// 登录态就绪后拉取（布局侧守卫登录后才渲染本页）
watch(
  isLoggedIn,
  (val) => {
    if (val) {
      refreshLocalDrafts()
      loadList()
      loadSubjects()
      loadCounts()
    }
  },
  { immediate: true }
)

const emptyText = computed(() => {
  if (loadError.value) {
    return loadError.value
  }
  if (searchKeyword.value) {
    return `没有找到标题包含「${searchKeyword.value}」的文章`
  }
  if (activeTab.value === '2') {
    return '还没有已发布的文章，去写一篇吧'
  }
  if (activeTab.value === '0') {
    return '草稿箱是空的，在编辑器里写的内容会自动保存到本机'
  }
  if (activeTab.value === 'auditing') {
    return '没有审核中的文章'
  }
  if (activeTab.value === '3') {
    return '还没有已下架的文章'
  }
  return '还没有文章，去写一篇吧'
})

// 编辑：本地草稿回编辑器按 draft id 载入；线上文章走 guest 详情（编辑入口由行卡控制）
const goEdit = (row: Article) => {
  const localId = (row as LocalRow).localDraftId
  if (localId) {
    return navigateTo({ path: '/editor/new', query: { draft: localId } })
  }
  return navigateTo({ path: '/editor/new', query: { id: String(row.id) } })
}

// 下架 / 重新发布：后端 PUT 为补丁式更新，只传状态字段（title/subjectId 为 DTO 必填）不影响内容
const togglePublish = async (row: Article) => {
  const target = row.publishStatus === '2' ? '3' : '2'
  try {
    await updateArticle({ id: row.id!, title: row.title ?? '', subjectId: row.subjectId, publishStatus: target })
    loadCounts()
    return loadList()
  } catch (error: any) {
    showToast(error?.message || '操作失败，请稍后重试', 'error')
  }
}

// 删除：本地草稿只清本机存储；线上文章软删除后刷新当前页
const removeRow = async (row: Article) => {
  const localId = (row as LocalRow).localDraftId
  if (localId) {
    const ok = await confirmAction({
      title: '删除本地草稿',
      message: `确定删除本地草稿「${row.title}」吗？删除后不可恢复。`,
      confirmText: '删除',
      danger: true
    })
    if (!ok) {
      return
    }
    writeDrafts(readDrafts().filter((d) => d.id !== localId))
    refreshLocalDrafts()
    showToast('已删除本地草稿', 'success')
    return
  }
  const ok = await confirmAction({
    title: '删除文章',
    message: `确定删除文章「${row.title}」吗？删除后不可恢复。`,
    confirmText: '删除',
    danger: true
  })
  if (!ok) {
    return
  }
  try {
    await deleteArticle(row.id!)
    loadCounts()
    return loadList()
  } catch (error: any) {
    showToast(error?.message || '删除失败，请稍后重试', 'error')
  }
}
</script>

<style lang="less" scoped>
// 标题搜索框：小圆边（space 页定稿审美），focus 变主题色
.search-box {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 240px;
  padding: 6px 10px;
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
  color: var(--color-text-3);
  transition: border-color 0.2s ease;

  &:focus-within {
    border-color: var(--color-primary);
  }

  svg {
    flex-shrink: 0;
  }

  input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: none;
    background-color: transparent;
    font-size: 13px;
    color: var(--color-text-1);

    &::placeholder {
      color: var(--color-text-3);
    }
  }
}

@media (max-width: 640px) {
  .search-box {
    width: 150px;
  }
}
</style>
