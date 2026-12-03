<!-- 创作者中心-专栏管理：标题搜索 + 新建/编辑专栏（弹窗）+ 行卡列表 -->
<template>
  <div class="creator-column">
    <div class="feed-panel">
      <div class="feed-header">
        <span class="feed-title">专栏</span>
        <div class="header-tools">
          <div class="search-box">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
              <path d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z" />
            </svg>
            <input v-model="keyword" type="search" placeholder="请输入标题关键字" />
          </div>
          <button class="new-btn" type="button" @click="openCreate">新建专栏</button>
        </div>
      </div>

      <div v-if="rows.length" class="row-list">
        <CreatorColumnRow
          v-for="row in rows"
          :key="row.id"
          :column-info="row"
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
import type { Subject } from '@nest-acticle/shared'

definePageMeta({
  layout: 'creator',
  middleware: 'auth',
  authNoToken: 'stay',
  authRestoreFail: 'stay'
})

// 行数据契约见 @nest-acticle/shared 的 Subject（articleCount 为该专栏下文章数）

const { user, isLoggedIn } = useUser()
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
  editingColumn.value = null
  editOpen.value = true
}

const openEdit = (row: Subject) => {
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
}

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

.new-btn {
  padding: 6px 16px;
  border: 0;
  border-radius: var(--radius-sm);
  background-color: var(--color-primary);
  font-size: 13px;
  color: #fff;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.2s ease;

  &:hover {
    background-color: var(--color-primary-hover);
  }
}

@media (max-width: 640px) {
  .search-box {
    width: 150px;
  }
}
</style>
