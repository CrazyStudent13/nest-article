<!-- 创作者中心-专栏管理：标题搜索 + 新建/编辑专栏（弹窗）+ 行卡列表 -->
<template>
  <div class="creator-column">
    <div class="feed-panel">
      <div v-if="isMuted" class="creator-restriction-banner" role="status">{{ muteNotice }}</div>
      <div class="feed-header">
        <span class="feed-title">专栏</span>
        <div class="header-tools">
          <CommonSearchBox v-model="keyword" size="lg" placeholder="请输入标题关键字" />
          <button class="new-btn" type="button" :disabled="isMuted" :title="isMuted ? '禁言期间不能新建专栏' : ''" @click="openCreate">新建专栏</button>
        </div>
      </div>

      <div v-if="rows.length" class="row-list">
        <CreatorColumnRow
          v-for="row in rows"
          :key="row.id"
          :column-info="row"
          :edit-disabled="isMuted"
          @view="goView(row)"
          @manage="openManage(row)"
          @edit="openEdit(row)"
          @remove="removeRow(row)"
        />
      </div>
      <CommonEmptyState v-else-if="!loading">{{ emptyText }}</CommonEmptyState>

      <div v-if="rows.length && !finished" class="feed-loadmore">
        <button class="loadmore-btn" type="button" :disabled="loading" @click="loadMore">
          {{ loading ? '加载中…' : '加载更多' }}
        </button>
      </div>
      <div v-else-if="rows.length && finished" class="feed-end">已经到底了</div>
    </div>

    <!-- 新建/编辑专栏弹窗：保存成功后刷新列表 -->
    <CreatorColumnEditModal v-if="editOpen" :column="editingColumn" @close="editOpen = false" @saved="onSaved" />

    <!-- 管理专栏文章弹窗：勾选加入/取消移出，保存后刷新列表更新文章数 -->
    <CreatorColumnArticleModal v-if="manageColumn" :column="manageColumn" @close="manageColumn = null" @saved="onArticlesSaved" />
  </div>
</template>

<script setup lang="ts">
import type { Subject } from '@nest-article/shared'

definePageMeta({
  layout: 'creator',
  middleware: 'auth',
  authNoToken: 'stay',
  authRestoreFail: 'stay'
})

// 行数据契约见 @nest-article/shared 的 Subject（articleCount 为该专栏下文章数）

const { user, isLoggedIn } = useUser()
// 禁言期间：新建/编辑专栏按钮置灰并展示原因与到期时间；删除专栏、管理文章归属仍允许
const { isMuted, muteNotice } = useRestriction()
const { fetchSubjects, deleteSubject } = useSubject()

const PAGE_SIZE = 20

const keyword = ref('')
const searchKeyword = ref('')
const rows = ref<Subject[]>([])
const total = ref(0)
const pageNum = ref(1)
const loading = ref(false)
const loadError = ref('')
const finished = computed(() => rows.value.length >= total.value)

// 拉取当前用户的专栏列表（/my/list 服务端强制只查自己）；成功后再更新 pageNum，避免追加失败重试跳页
const loadList = async (reset = true, targetPage = reset ? 1 : pageNum.value + 1) => {
  if (!user.value) {
    return
  }
  loading.value = true
  if (reset) {
    loadError.value = ''
  }
  try {
    const data = await fetchSubjects({
      pageNum: targetPage,
      pageSize: PAGE_SIZE,
      orderByColumn: 'createTime',
      isAsc: 'descending',
      ...(searchKeyword.value ? { title: searchKeyword.value } : {})
    })
    const list = data.list || []
    rows.value = reset ? list : rows.value.concat(list)
    total.value = data.total ?? rows.value.length
    pageNum.value = targetPage
  } catch (error: any) {
    loadError.value = error?.message || '加载失败，请稍后重试'
    if (!reset) {
      showToast(loadError.value, 'error')
    }
  } finally {
    loading.value = false
  }
}

// 标题搜索：输入防抖 400ms 后真正生效
let searchTimer: ReturnType<typeof setTimeout> | null = null
watch(keyword, (value) => {
  if (searchTimer) {
    clearTimeout(searchTimer)
  }
  searchTimer = setTimeout(() => {
    searchKeyword.value = value.trim()
  }, 400)
})

watch(searchKeyword, () => {
  return loadList(true, 1)
})

const loadMore = () => {
  if (loading.value || finished.value) {
    return
  }
  return loadList(false, pageNum.value + 1)
}

// 登录态就绪后拉取（布局侧守卫登录后才渲染本页）
watch(
  isLoggedIn,
  (val) => {
    if (val) {
      loadList(true)
    }
  },
  { immediate: true }
)

const emptyText = computed(() => {
  if (loadError.value) {
    return loadError.value
  }
  if (searchKeyword.value) {
    return `没有找到标题包含「${searchKeyword.value}」的专栏`
  }
  return '还没有专栏，创建一个把相关文章整理起来吧'
})

// ---------- 新建 / 编辑弹窗 ----------
const editOpen = ref(false)
const editingColumn = ref<Subject | null>(null)

const openCreate = () => {
  if (isMuted.value) {
    showToast(muteNotice.value, 'error')
    return
  }
  editingColumn.value = null
  editOpen.value = true
}

const openEdit = (row: Subject) => {
  if (isMuted.value) {
    showToast(muteNotice.value, 'error')
    return
  }
  editingColumn.value = row
  editOpen.value = true
}

const onSaved = () => {
  editOpen.value = false
  pageNum.value = 1
  return loadList(true)
}

// ---------- 管理专栏文章 ----------
const manageColumn = ref<Subject | null>(null)

const openManage = (row: Subject) => {
  manageColumn.value = row
}

const onArticlesSaved = () => {
  pageNum.value = 1
  loadList(true)
}

// 查看公开专栏详情
const goView = (row: Subject) => {
  return navigateTo({ path: '/column/detail', query: { id: String(row.id) } })
}

// 删除：软删除，确认弹窗后从列表移除（前端只对自己的专栏展示该按钮）
const removeRow = async (row: Subject) => {
  const ok = await confirmAction({
    title: '删除专栏',
    message: `确定删除专栏「${row.title}」吗？删除后不可恢复。`,
    confirmText: '删除',
    danger: true
  })
  if (!ok) {
    return
  }
  try {
    await deleteSubject(row.id!)
    rows.value = rows.value.filter((item) => item.id !== row.id)
    total.value = Math.max(0, total.value - 1)
    // 当前页删空时：若处于后续页则回退一页重拉，若还有未加载数据则重拉第 1 页，避免停留空页误显「还没有专栏」
    if (!rows.value.length && pageNum.value > 1) {
      await loadList(true, pageNum.value - 1)
    } else if (!rows.value.length && total.value > 0) {
      await loadList(true, 1)
    }
  } catch (error: any) {
    showToast(error?.message || '删除失败，请稍后重试', 'error')
  }
}
</script>

<style lang="less" scoped>
.header-tools {
  display: flex;
  align-items: center;
  gap: 12px;

  // 与同行按钮统一 30px 定高：搜索框原本靠 input 内容撑高（≈28.7px），与按钮各撑各的会差 2~3px
  :deep(.search-box) {
    height: 30px;
  }
}

// 30px 定高 + flex 居中：button 不继承全局 line-height，Chromium 还会给按钮内容上下各加
// 2px 内在空间，靠 padding 撑高（6px 16px ≈ 31.3px）总是略高于搜索框，不再用 padding 定高
.new-btn {
  display: inline-flex;
  align-items: center;
  height: 30px;
  padding: 0 16px;
  border: 0;
  border-radius: var(--radius-sm);
  background-color: var(--color-primary);
  font-size: 13px;
  color: #fff;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.2s ease;

  &:hover:not(:disabled) {
    background-color: var(--color-primary-hover);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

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
</style>
