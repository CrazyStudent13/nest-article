<!-- 创作者中心-文章管理：状态 tab + 标题搜索 + 分页列表，操作含 编辑/提交审核/撤回/上下架/删除（删除仅限草稿，已发布/已下架只能下架）。
     状态与操作按文章审核状态机展示（行卡 ArticleRow 负责徽标与操作矩阵，本页负责动作与数据刷新）：
     会员的发布/修改走提交审核（列表行直接提交或进编辑器改完再提交），会员「发布」在文章未过审时改为进编辑器提交审核；
     行内动作带行级提交锁（提交审核/撤回/下架/重新上架/删除/立即发布/取消定时）：点击即同步上锁、重入被忽略，
     进行中该行操作禁用并显示「…中…」（带确认框的动作用户确认后才显示）。
     定时发布：内容已过审、等待到点的文章归「待发布」tab（publishStatus=1 且 auditStatus=2），行卡可改时间/立即发布/取消定时 -->
<template>
  <div class="creator-article">
    <div class="feed-panel">
      <div v-if="isMuted" class="creator-restriction-banner" role="status">{{ muteNotice }}</div>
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
            <span class="tab-label">{{ tab.label }}</span>
            <span v-if="countText(tab.key)" class="tab-count">{{ countText(tab.key) }}</span>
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
          :muted="isMuted"
          :subject-name="subjectMap[row.subjectId ?? 0]"
          :busy-action="rowBusy.get(rowKey(row)) ?? null"
          @preview="openRowPreview(row)"
          @edit="goEdit(row)"
          @submit="submitAuditRow(row)"
          @withdraw="withdrawAuditRow(row)"
          @toggle="togglePublish(row)"
          @remove="removeRow(row)"
          @reschedule="rescheduleRow(row)"
          @publish-now="publishNowRow(row)"
          @cancel-schedule="cancelScheduleRow(row)"
        />
      </div>
      <CommonEmptyState v-else>{{ loading ? '加载中…' : emptyText }}</CommonEmptyState>

      <CommonPagination v-if="rows.length" v-model:page="pageNum" :total="total" :page-size="PAGE_SIZE" />
    </div>

    <!-- 修改定时发布时间（定时发布中的行卡「修改时间」）：保存成功后刷新列表与各 tab 数量 -->
    <CreatorRescheduleModal v-model:open="rescheduleOpen" :article="rescheduleTarget" @done="onScheduleChanged" />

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
      :show-author-card="!previewAudit"
      :flag-text="previewFlagText"
    />
  </div>
</template>

<script setup lang="ts">
import type { Article, ArticleAuditLatest } from '@nest-article/shared'
import { AuditRecordStatusEnum } from '@nest-article/shared'
import { ArticlePreview } from '@nest-article/editor'
import '@nest-article/editor/style.css'
import '@nest-article/markdown/style.css'
import { formatDateTime } from '@nest-article/utils'
import { useSubmitLock, type SubmitLock } from '@nest-article/ui'
import { readDrafts, writeDrafts, type DraftItem } from '~/composables/content/useDraftBox'
import type { CreatorRowAction } from '~/components/Creator/ArticleRow.vue'

definePageMeta({
  layout: 'creator',
  middleware: 'auth',
  authNoToken: 'stay',
  authRestoreFail: 'stay'
})

// 行数据契约见 @nest-article/shared 的 Article（publishStatus/auditStatus/pendingAuditId/canRepublish 的注释也在包内）

const { user, isLoggedIn } = useUser()
const config = useRuntimeConfig()
// 禁言期间仍可撤回审核、下架、删除草稿；提交审核/重新上架在按钮与服务层双重拦截，并展示具体原因与到期时间
const { isMuted, muteNotice } = useRestriction()
const {
  fetchArticles,
  updateArticle,
  deleteArticle,
  submitArticleAudit,
  withdrawArticleAudit,
  fetchLatestAudit,
  publishArticleNow,
  cancelArticleSchedule
} = useArticleManage()
const { fetchSubjects } = useSubject()
// 内容管理角色：发文免审直发，「提交审核」动作改为进编辑器走原保存/发布逻辑
const isContentManager = useContentManager()

const PAGE_SIZE = 20

// 状态 tab：草稿箱/审核中按用户习惯放已发布左侧
// 「审核中」= auditStatus=1（首次发布待审与已发布文章的修改审核都计入）；被驳回的文章回落到草稿箱/已发布 tab 看「未通过」徽标
// 「待发布」= 定时发布中（publishStatus=1 且 auditStatus=2：内容已过审、等待到点）；送审中的文章虽也是待发布状态，但归「审核中」
const tabs = [
  { key: 'all', label: '全部' },
  { key: '0', label: '草稿箱' },
  { key: 'auditing', label: '审核中' },
  { key: 'scheduled', label: '待发布' },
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
    const [all, published, draft, offline, auditing, scheduled] = await Promise.all([
      countQuery({}),
      countQuery({ publishStatus: '2' }),
      countQuery({ publishStatus: '0' }),
      countQuery({ publishStatus: '3' }),
      countQuery({ auditStatus: '1' }),
      countQuery({ publishStatus: '1', auditStatus: '2' })
    ])
    counts.value = { all, '2': published, '0': draft, '3': offline, auditing, scheduled }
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

// 拉取当前页数据：审核中 tab 按 auditStatus=1 直查（首次发布待审与修改审核同一状态），
// 待发布 tab 按「待发布 + 已通过」直查（定时发布中，与送审中的文章区分），其余按 publishStatus 直查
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
          : activeTab.value === 'scheduled'
            ? buildQuery({ publishStatus: '1', auditStatus: '2' })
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
  if (activeTab.value === 'scheduled') {
    return '没有定时发布中的文章，提交审核时可选择「定时发布」'
  }
  if (activeTab.value === '3') {
    return '还没有已下架的文章'
  }
  return '还没有文章，去写一篇吧'
})

// ---------- 预览（共享 ArticlePreview：与管理端列表/审核预览同一套版式与字段） ----------
// 审核中（含已发布文章的修改稿审核中）：取审核记录里的提交快照——修改稿在通过前线上仍是旧内容，
// 列表行 / 详情页都还是旧版，只有 my/latest 的 title/desc/content/cover/subjectId 才是本次提交稿。
// 草稿/已下架等待发布状态取文章当前内容（my/list 已带全量正文）。审核方式预览隐藏作者卡并显示审核中说明，
// 普通预览展示作者卡与发布时间，两端对应模式的字段保持一致。
const previewOpen = ref(false)
const previewAudit = ref(false)
const previewArticle = ref({
  title: '',
  content: '',
  cover: '',
  subjectId: 0,
  publishTime: ''
})
const { stats: previewStats, load: loadPreviewStats } = usePreviewStats()
const previewAuthorName = computed(() => user.value?.nickName || user.value?.userName || '佚名')
const previewAuthorAvatar = computed(() => toCoverUrl(config.public.apiBase, user.value?.avatar || ''))
const previewAuthorHref = computed(() => (user.value?.userId ? `/user/space?id=${user.value.userId}` : ''))
const previewCoverUrl = computed(() => toCoverUrl(config.public.apiBase, previewArticle.value.cover || ''))
const previewFlagText = computed(() => (previewAudit.value ? '审核预览 · 提交审核的版本' : '预览 · 发布后的效果'))
const previewSubjectTitle = computed(() => {
  const id = Number(previewArticle.value.subjectId) || 0
  if (!id) return '未归类'
  return subjectMap.value[id] || `专栏 #${id}`
})

let previewSeq = 0
const openRowPreview = async (row: Article) => {
  if (isLocalRow(row) || !row.id) {
    return
  }
  const seq = ++previewSeq
  let snapshot: ArticleAuditLatest | null = null
  if (row.pendingAuditId) {
    try {
      const latest = await fetchLatestAudit(row.id)
      if (seq !== previewSeq) return
      if (!latest || latest.status !== AuditRecordStatusEnum.PENDING || latest.articleId !== row.id) {
        showToast('审核记录已更新，请刷新列表后重试', 'warning')
        void loadList()
        return
      }
      snapshot = latest
    } catch (error: any) {
      if (seq === previewSeq) showToast(error?.message || '预览加载失败，请稍后重试', 'error')
      return
    }
  }

  previewAudit.value = !!snapshot
  const source = snapshot || row
  previewArticle.value = {
    title: source.title || '',
    content: source.content || '',
    cover: source.cover || '',
    subjectId: source.subjectId ?? row.subjectId ?? 0,
    // 未发布文章没有发布时间；定时发布中的文章预览展示定时时间
    publishTime: snapshot ? '' : formatDateTime(row.scheduledPublishTime || row.publishTime, 'YYYY-MM-DD HH:mm')
  }
  previewOpen.value = true
  if (!snapshot) void loadPreviewStats(user.value?.userId)
}

// 编辑：本地草稿回编辑器按 draft id 载入；线上文章走 guest 详情（编辑入口由行卡控制）
const goEdit = (row: Article) => {
  const localId = (row as LocalRow).localDraftId
  if (localId) {
    return navigateTo({ path: '/editor/new', query: { draft: localId } })
  }
  return navigateTo({ path: '/editor/new', query: { id: String(row.id) } })
}

// ---------- 行内动作（提交审核/撤回/上下架/删除）：行级提交锁 ----------
// 每行一把 useSubmitLock（只建一个 ref、不依赖组件实例，点击时按需创建；Map 随页面实例存亡）：
// 点击的同一时刻同步上锁，进行中重复点击被锁忽略。带确认框的动作在确认框打开期间就已上锁，但此时不显示 loading；
// 用户确认后才登记为进行中——该行操作按钮禁用、该动作显示「…中…」，直到请求与其后的列表刷新全部结束
type RowKey = ReturnType<typeof rowKey>
const rowLocks = new Map<RowKey, SubmitLock>()
const rowLockOf = (key: RowKey) => {
  let lock = rowLocks.get(key)
  if (!lock) {
    lock = useSubmitLock()
    rowLocks.set(key, lock)
  }
  return lock
}
// 进行中的行动作（用户确认之后才登记；确认框打开期间与动作结束后为空）
const rowBusy = ref(new Map<RowKey, CreatorRowAction>())

// 行动作统一入口：prepare 为前置判断与确认框（返回 false 则直接结束，不进入进行中），
// perform 为真正的请求及其后的刷新（错误提示由 perform 自行处理）
const runRowAction = (row: Article, action: CreatorRowAction, prepare: () => Promise<boolean>, perform: () => Promise<void>) => {
  const key = rowKey(row)
  return rowLockOf(key).run(async () => {
    if (!(await prepare())) {
      return
    }
    rowBusy.value.set(key, action)
    try {
      await perform()
    } finally {
      rowBusy.value.delete(key)
    }
  })
}

// 提交审核（列表行直接提交当前内容）：草稿/已下架且内容未过审时用；已发布文章的修改稿只能进编辑器改完再提交，
// 管理角色仍走编辑器里的原保存/发布逻辑（免审直发，不产生审核提交）
const submitAuditRow = (row: Article) =>
  runRowAction(
    row,
    'submit',
    async () => {
      if (isMuted.value) {
        showToast(muteNotice.value, 'error')
        return false
      }
      // 已发布文章的修改稿 / 管理角色：进编辑器走各自链路，没有进行中的请求
      if (row.publishStatus === '2' || isContentManager.value) {
        await goEdit(row)
        return false
      }
      const rejected = row.auditStatus === '3'
      return confirmAction({
        title: rejected ? '重新提交审核' : '提交审核',
        message: rejected
          ? '重新提交后需审核通过才会公开，确定提交当前内容吗？也可以先编辑修改。'
          : '提交后需审核通过才会公开，确定提交这篇文章吗？',
        confirmText: '提交审核'
      })
    },
    async () => {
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
        await loadList()
      } catch (error: any) {
        showToast(error?.message || '提交审核失败，请稍后重试', 'error')
      }
    }
  )

// 撤回审核：待审核记录 id 由 /my/list 回填（pendingAuditId），没有则不响应（行卡不给撤回按钮，服务端文案兜底记录刚被处理的情况）
const withdrawAuditRow = (row: Article) => {
  const auditId = row.pendingAuditId
  if (!auditId) {
    return Promise.resolve()
  }
  return runRowAction(
    row,
    'withdraw',
    () =>
      confirmAction({
        title: '撤回审核',
        message:
          row.publishStatus === '2'
            ? '撤回后本次修改作废，可以重新编辑；线上仍展示原内容。确定撤回吗？'
            : '撤回后本次提交作废，文章回到可编辑状态。确定撤回吗？',
        confirmText: '撤回',
        danger: true
      }),
    async () => {
      try {
        await withdrawArticleAudit(auditId)
        showToast('已撤回审核', 'success')
        loadCounts()
        await loadList()
      } catch (error: any) {
        showToast(error?.message || '撤回失败，请稍后重试', 'error')
      }
    }
  )
}

// 下架 / 重新上架：后端 PUT 为补丁式更新，只传状态字段（title/subjectId 为 DTO 必填）不影响内容；
// 已下架但内容未过审的行卡不给「重新上架」按钮（服务端会 403），这里兜底改为进编辑器提交审核
const togglePublish = (row: Article) => {
  const target = row.publishStatus === '2' ? '3' : '2'
  return runRowAction(
    row,
    'toggle',
    async () => {
      if (row.publishStatus === '3' && !row.canRepublish) {
        // 内容未过审：进编辑器提交审核，没有进行中的请求
        await goEdit(row)
        return false
      }
      if (isMuted.value && target === '2') {
        showToast(muteNotice.value, 'error')
        return false
      }
      return true
    },
    async () => {
      try {
        await updateArticle({ id: row.id!, title: row.title ?? '', subjectId: row.subjectId, publishStatus: target })
        showToast(target === '2' ? '已重新上架' : '已下架', 'success')
        loadCounts()
        await loadList()
      } catch (error: any) {
        showToast(error?.message || '操作失败，请稍后重试', 'error')
      }
    }
  )
}

// ---------- 定时发布（内容已过审、等待到点）：改时间 / 立即发布 / 取消定时 ----------
const rescheduleOpen = ref(false)
const rescheduleTarget = ref<Article | null>(null)
// 写操作后刷新当前 tab 与各 tab 数量（文章可能就此离开「待发布」）
const onScheduleChanged = () => {
  loadCounts()
  return loadList()
}

// 修改时间：弹窗内选新时间（可选窗口与提交时相同），保存成功后刷新
const rescheduleRow = (row: Article) => {
  rescheduleTarget.value = row
  rescheduleOpen.value = true
}

// 立即发布：内容已过审无需再审；禁言期按钮置灰且这里兜底（服务端同样拦截）
const publishNowRow = (row: Article) =>
  runRowAction(
    row,
    'publishNow',
    async () => {
      if (isMuted.value) {
        showToast(muteNotice.value, 'error')
        return false
      }
      return confirmAction({
        title: '立即发布',
        message: `文章内容已通过审核，确定立即发布「${row.title}」吗？`,
        confirmText: '立即发布'
      })
    },
    async () => {
      try {
        await publishArticleNow({ id: row.id! })
        showToast('已发布', 'success')
        loadCounts()
        await loadList()
      } catch (error: any) {
        showToast(error?.message || '发布失败，请稍后重试', 'error')
      }
    }
  )

// 取消定时：文章回草稿箱、审核状态回到未提交，要发需重新提交审核（服务端与撤回审核同一回退口径）；
// 禁言期也可取消（止损型操作）
const cancelScheduleRow = (row: Article) =>
  runRowAction(
    row,
    'cancelSchedule',
    () =>
      confirmAction({
        title: '取消定时发布',
        message: `取消后「${row.title}」回到草稿箱，需要重新提交审核才能发布。确定取消吗？`,
        confirmText: '取消定时',
        danger: true
      }),
    async () => {
      try {
        await cancelArticleSchedule({ id: row.id! })
        showToast('已取消定时，文章回到草稿箱', 'success')
        loadCounts()
        await loadList()
      } catch (error: any) {
        showToast(error?.message || '取消失败，请稍后重试', 'error')
      }
    }
  )

// 删除：本地草稿只清本机存储；线上草稿（未发布过）软删除后刷新当前页（已发布/已下架无删除入口，服务端同口径拦截）
const removeRow = (row: Article) => {
  const localId = (row as LocalRow).localDraftId
  return runRowAction(
    row,
    'remove',
    () =>
      confirmAction(
        localId
          ? {
              title: '删除本地草稿',
              message: `确定删除本地草稿「${row.title}」吗？删除后不可恢复。`,
              confirmText: '删除',
              danger: true
            }
          : {
              title: '删除文章',
              message: `确定删除文章「${row.title}」吗？删除后不可恢复。`,
              confirmText: '删除',
              danger: true
            }
      ),
    async () => {
      if (localId) {
        writeDrafts(readDrafts().filter((d) => d.id !== localId))
        refreshLocalDrafts()
        showToast('已删除本地草稿', 'success')
        return
      }
      try {
        await deleteArticle(row.id!)
        loadCounts()
        await loadList()
      } catch (error: any) {
        showToast(error?.message || '删除失败，请稍后重试', 'error')
      }
    }
  )
}
</script>

<style lang="less" scoped>
.creator-restriction-banner {
  margin: 0 0 12px;
  padding: 12px 16px;
  border: 1px solid rgba(230, 132, 41, 0.28);
  border-radius: var(--radius-sm);
  background-color: rgba(230, 132, 41, 0.08);
  color: var(--color-text-2);
  font-size: 13px;
  line-height: 1.7;
}

// 文章管理状态 tab：六个 tab 比旧页面多一个，名称与括号数量必须保持同一行；空间不足时整组工具换行，窄屏只横向滚动 tab 组
.feed-panel {
  .tab-bar {
    flex-wrap: wrap;
    row-gap: 8px;
  }

  .tab-items {
    flex-shrink: 0;
    max-width: 100%;
    gap: 2px;
    overflow-x: auto;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }
  }

  .tab-item {
    flex-shrink: 0;
    padding-right: 10px;
    padding-left: 10px;
    white-space: nowrap;
  }

  // 标题 14px 为主，括号与数量降低一级字号并使用弱化色，形成清晰的视觉层级
  .tab-count {
    margin-left: 1px;
    font-size: 12px;
    font-weight: 400;
    line-height: 1;
    color: var(--color-text-3);
    font-variant-numeric: tabular-nums;
  }

  .tab-item.active .tab-count {
    color: var(--color-primary);
    opacity: 0.75;
  }

  .tab-tools {
    flex: 1 1 180px;
    min-width: 0;
    justify-content: flex-end;
  }

  .tab-tools :deep(.search-box) {
    max-width: 100%;
  }
}
</style>
