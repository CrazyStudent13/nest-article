<!-- 创作者中心-文章管理：状态 tab + 标题搜索 + 分页列表，操作含 编辑/提交审核/撤回/上下架/删除。
     状态与操作按文章审核状态机展示（行卡 ArticleRow 负责徽标与操作矩阵，本页负责动作与数据刷新）：
     会员的发布/修改走提交审核（列表行直接提交或进编辑器改完再提交），会员「发布」在文章未过审时改为进编辑器提交审核 -->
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
          <CommonSearchBox v-model="keyword" size="lg" placeholder="请输入标题关键字" />
        </div>
      </div>

      <div v-if="displayRows.length" class="row-list">
        <CreatorArticleRow
          v-for="row in displayRows"
          :key="rowKey(row)"
          :article="row"
          :local="isLocalRow(row)"
          :subject-name="subjectMap[row.subjectId ?? 0]"
          @preview="openRowPreview(row)"
          @edit="goEdit(row)"
          @submit="submitAuditRow(row)"
          @withdraw="withdrawAuditRow(row)"
          @toggle="togglePublish(row)"
          @remove="removeRow(row)"
        />
      </div>
      <CommonEmptyState v-else>{{ loading ? '加载中…' : emptyText }}</CommonEmptyState>

      <CommonPagination v-if="rows.length" v-model:page="pageNum" :total="total" :page-size="PAGE_SIZE" />
    </div>

    <!-- 文章预览：与管理端文章预览/审核预览共用 ArticlePreview；审核中的行取审核记录快照（提交稿），其余取文章当前内容 -->
    <ArticlePreview
      v-model:open="previewOpen"
      :title="previewArticle.title"
      :content="previewArticle.content"
      :cover-url="previewCoverUrl"
      :author-name="previewAuthorName"
      :author-avatar="previewAuthorAvatar"
      :author-href="previewAuthorHref"
      :author-stats="previewStats"
      :publish-time="previewArticle.publishTime"
      :subject-title="previewSubjectTitle"
      :show-author-card="previewShowAuthorCard"
      :flag-text="previewFlagText"
    />
  </div>
</template>

<script setup lang="ts">
import type { Article } from '@nest-article/shared'
import { AuditRecordStatusEnum } from '@nest-article/shared'
import { ArticlePreview } from '@nest-article/editor'
import type { PreviewAuthorStats } from '@nest-article/editor'
import '@nest-article/editor/style.css'
import '@nest-article/markdown/style.css'
import { formatDateTime } from '@nest-article/utils'
import { readDrafts, writeDrafts, type DraftItem } from '~/composables/content/useDraftBox'

definePageMeta({
  layout: 'creator',
  middleware: 'auth',
  authNoToken: 'stay',
  authRestoreFail: 'stay'
})

// 行数据契约见 @nest-article/shared 的 Article（publishStatus/auditStatus/pendingAuditId/canRepublish 的注释也在包内）

const { user, isLoggedIn } = useUser()
const config = useRuntimeConfig()
const { fetchArticles, updateArticle, deleteArticle, submitArticleAudit, withdrawArticleAudit, fetchLatestAudit } = useArticleManage()
const { fetchSubjects } = useSubject()
// 内容管理角色：发文免审直发，「提交审核」动作改为进编辑器走原保存/发布逻辑
const isContentManager = useContentManager()

const PAGE_SIZE = 20

// 状态 tab：待发布当前发文链路不会产生，不放假 tab；草稿箱/审核中按用户习惯放已发布左侧
// 「审核中」= auditStatus=1（首次发布待审与已发布文章的修改审核都计入）；被驳回的文章回落到草稿箱/已发布 tab 看「未通过」徽标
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

// 各 tab 的文章数量：进页与写操作后刷新（只取 total，pageSize=1 最小开销）；审核中 = auditStatus=1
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
    const [all, published, draft, offline, auditing] = await Promise.all([
      countQuery({}),
      countQuery({ publishStatus: '2' }),
      countQuery({ publishStatus: '0' }),
      countQuery({ publishStatus: '3' }),
      countQuery({ auditStatus: '1' })
    ])
    counts.value = { all, '2': published, '0': draft, '3': offline, auditing }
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

// 拉取当前页数据：审核中 tab 按 auditStatus=1 直查（首次发布待审与修改审核同一状态），其余按 publishStatus 直查
const loadList = async () => {
  if (!user.value) {
    return
  }
  loading.value = true
  loadError.value = ''
  try {
    const data = await fetchArticles(
      activeTab.value === 'all'
        ? buildQuery({})
        : activeTab.value === 'auditing'
          ? buildQuery({ auditStatus: '1' })
          : buildQuery({ publishStatus: activeTab.value })
    )
    rows.value = data.list || []
    total.value = data.total ?? rows.value.length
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

// ---------- 预览（共享 ArticlePreview：与管理端列表/审核预览同一套版式与字段） ----------
// 审核中（含已发布文章的修改稿审核中）：取审核记录里的提交快照——修改稿在通过前线上仍是旧内容，
// 列表行 / 详情页都还是旧版，只有 my/latest 的 title/desc/content/cover/subjectId 才是本次提交稿。
// 其余状态取文章当前内容（my/list 已带全量正文）。审核方式预览隐藏作者卡并显示审核中说明，
// 普通预览展示作者卡与发布时间，两端对应模式的字段保持一致。
const previewOpen = ref(false)
const previewMode = ref<'article' | 'audit'>('article')
const previewArticle = ref({
  title: '',
  content: '',
  cover: '',
  subjectId: 0,
  publishTime: ''
})
const previewStats = ref<PreviewAuthorStats | null>(null)
const previewAuthorName = computed(() => user.value?.nickName || user.value?.userName || '佚名')
const previewAuthorAvatar = computed(() => toCoverUrl(config.public.apiBase, user.value?.avatar || ''))
const previewAuthorHref = computed(() => (user.value?.userId ? `/user/space?id=${user.value.userId}` : ''))
const previewCoverUrl = computed(() => toCoverUrl(config.public.apiBase, previewArticle.value.cover || ''))
const previewFlagText = computed(() => (previewMode.value === 'audit' ? '审核预览 · 提交审核的版本' : '预览 · 发布后的效果'))
const previewShowAuthorCard = computed(() => previewMode.value !== 'audit')
const subjectTitleOf = (subjectId?: number | null) => {
  const id = Number(subjectId) || 0
  if (!id) return '未归类'
  return subjectMap.value[id] || `专栏 #${id}`
}
const previewSubjectTitle = computed(() => subjectTitleOf(previewArticle.value.subjectId))

let previewSeq = 0
// 与详情页作者卡/写作预览同口径：guest 列表匿名公开口径聚合（带 token 会触发本人视角把已下架文章计入统计）
const loadPreviewStats = async (seq: number) => {
  const userId = user.value?.userId
  if (!userId) {
    return
  }
  try {
    const res = await apiFetch<{ list?: Array<{ readNum?: number; likeNum?: number }>; total?: number }>('/api/post/article/guest/list', {
      query: { userId, pageNum: 1, pageSize: 100 },
      anonymous: true
    })
    if (seq !== previewSeq) return
    const list = res.data?.list || []
    previewStats.value = {
      total: res.data?.total || 0,
      reads: list.reduce((sum, item) => sum + (item.readNum || 0), 0),
      likes: list.reduce((sum, item) => sum + (item.likeNum || 0), 0)
    }
  } catch {
    if (seq === previewSeq) previewStats.value = null
  }
}

const openRowPreview = async (row: Article) => {
  if (isLocalRow(row) || !row.id) {
    return
  }
  const seq = ++previewSeq
  previewStats.value = null

  if (row.pendingAuditId) {
    try {
      const latest = await fetchLatestAudit(row.id)
      if (seq !== previewSeq) return
      if (!latest || latest.status !== AuditRecordStatusEnum.PENDING || latest.articleId !== row.id) {
        showToast('审核记录已更新，请刷新列表后重试', 'warning')
        void loadList()
        return
      }
      previewMode.value = 'audit'
      previewArticle.value = {
        title: latest.title || '',
        content: latest.content || '',
        cover: latest.cover || '',
        subjectId: latest.subjectId ?? row.subjectId ?? 0,
        publishTime: ''
      }
    } catch (error: any) {
      if (seq === previewSeq) {
        showToast(error?.message || '预览加载失败，请稍后重试', 'error')
      }
      return
    }
  } else {
    previewMode.value = 'article'
    previewArticle.value = {
      title: row.title || '',
      content: row.content || '',
      cover: row.cover || '',
      subjectId: row.subjectId ?? 0,
      publishTime: formatDateTime(row.publishTime, 'YYYY-MM-DD HH:mm')
    }
  }

  if (seq !== previewSeq) return
  previewOpen.value = true
  if (previewMode.value === 'article') {
    void loadPreviewStats(seq)
  }
}

// 编辑：本地草稿回编辑器按 draft id 载入；线上文章走 guest 详情（编辑入口由行卡控制）
const goEdit = (row: Article) => {
  const localId = (row as LocalRow).localDraftId
  if (localId) {
    return navigateTo({ path: '/editor/new', query: { draft: localId } })
  }
  return navigateTo({ path: '/editor/new', query: { id: String(row.id) } })
}

// 提交审核（列表行直接提交当前内容）：草稿/已下架且内容未过审时用；已发布文章的修改稿只能进编辑器改完再提交，
// 管理角色仍走编辑器里的原保存/发布逻辑（免审直发，不产生审核提交）
const submitAuditRow = async (row: Article) => {
  if (row.publishStatus === '2' || isContentManager.value) {
    return goEdit(row)
  }
  const rejected = row.auditStatus === '3'
  const ok = await confirmAction({
    title: rejected ? '重新提交审核' : '提交审核',
    message: rejected
      ? '重新提交后需审核通过才会公开，确定提交当前内容吗？也可以先编辑修改。'
      : '提交后需审核通过才会公开，确定提交这篇文章吗？',
    confirmText: '提交审核'
  })
  if (!ok) {
    return
  }
  try {
    // 列表行已带全量内容字段（content 由 /my/list 返回），直接送审；失败（限频/内容无变化等）展示服务端文案
    await submitArticleAudit({
      articleId: row.id!,
      title: row.title || '',
      content: row.content || '',
      desc: row.desc || undefined,
      cover: row.cover || undefined,
      subjectId: row.subjectId,
      source: row.source
    })
    showToast('已提交审核，通过后才会公开', 'success')
    loadCounts()
    return loadList()
  } catch (error: any) {
    showToast(error?.message || '提交审核失败，请稍后重试', 'error')
  }
}

// 撤回审核：待审核记录 id 由 /my/list 回填（pendingAuditId），不行则提示服务端文案（记录可能刚被处理）
const withdrawAuditRow = async (row: Article) => {
  const auditId = row.pendingAuditId
  if (!auditId) {
    return
  }
  const ok = await confirmAction({
    title: '撤回审核',
    message:
      row.publishStatus === '2'
        ? '撤回后本次修改作废，可以重新编辑；线上仍展示原内容。确定撤回吗？'
        : '撤回后本次提交作废，文章回到可编辑状态。确定撤回吗？',
    confirmText: '撤回',
    danger: true
  })
  if (!ok) {
    return
  }
  try {
    await withdrawArticleAudit(auditId)
    showToast('已撤回审核', 'success')
    loadCounts()
    return loadList()
  } catch (error: any) {
    showToast(error?.message || '撤回失败，请稍后重试', 'error')
  }
}

// 下架 / 重新上架：后端 PUT 为补丁式更新，只传状态字段（title/subjectId 为 DTO 必填）不影响内容；
// 已下架但内容未过审的行卡不给「重新上架」按钮（服务端会 403），这里兜底改为进编辑器提交审核
const togglePublish = async (row: Article) => {
  if (row.publishStatus === '3' && !row.canRepublish) {
    return goEdit(row)
  }
  const target = row.publishStatus === '2' ? '3' : '2'
  try {
    await updateArticle({ id: row.id!, title: row.title ?? '', subjectId: row.subjectId, publishStatus: target })
    showToast(target === '2' ? '已重新上架' : '已下架', 'success')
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
