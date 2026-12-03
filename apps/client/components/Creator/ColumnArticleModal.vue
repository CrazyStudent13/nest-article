<!-- 专栏文章管理弹窗：勾选我的已发布文章加入专栏（取消勾选移出本专栏）。
     文章只能归属一个专栏：勾选已在其他专栏的文章会将其移入本专栏；只处理本专栏的进出，其他专栏归属不受影响。
     保存时 diff 初值与当前勾选态，分别调用批量设置接口（加入 subjectId=本专栏 / 移出 subjectId=0） -->
<template>
  <Teleport to="body">
    <div class="ca-overlay" @click.self="emit('close')">
      <div class="ca-modal">
        <div class="modal-head">
          <h2>管理专栏文章{{ column.title ? ` · 《${column.title}》` : '' }}</h2>
          <button class="modal-close" type="button" @click="emit('close')">×</button>
        </div>

        <div class="search-box">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
            <path d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z" />
          </svg>
          <input v-model="keyword" type="search" placeholder="搜索我的文章标题" />
        </div>
        <p class="modal-hint">仅展示已发布文章；一篇文章只能归属一个专栏，勾选其他专栏的文章会移入本专栏</p>

        <div class="article-list">
          <template v-if="rows.length">
            <button
              v-for="item in rows"
              :key="item.id"
              class="article-item"
              :class="{ checked: checkedIds.has(item.id!) }"
              type="button"
              :disabled="busy"
              @click="toggleItem(item.id!)"
            >
              <span class="check-box" aria-hidden="true">
                <svg v-if="checkedIds.has(item.id!)" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </span>
              <span class="item-body">
                <span class="item-title">{{ item.title || '无标题' }}</span>
                <span class="item-meta">
                  <span>{{ formatDate(item.publishTime || item.createTime) }}</span>
                  <span v-if="item.subjectId === columnId" class="badge current">已在本专栏</span>
                  <span v-else-if="item.subjectId" class="badge other">已归入其他专栏</span>
                </span>
              </span>
            </button>
          </template>
          <p v-else-if="loading" class="list-empty">加载中…</p>
          <p v-else class="list-empty">{{ loadError || (searchKeyword ? '没有匹配的文章' : '暂无已发布文章，发布后即可加入专栏') }}</p>
        </div>

        <div v-if="rows.length && !finished" class="list-more">
          <button class="more-btn" type="button" :disabled="loading" @click="loadMore">
            {{ loading ? '加载中…' : '加载更多' }}
          </button>
        </div>

        <p v-if="tip" class="form-tip tip-error">{{ tip }}</p>

        <div class="modal-actions">
          <span v-if="changeSummary" class="change-summary">{{ changeSummary }}</span>
          <button class="btn ghost" type="button" :disabled="busy" @click="emit('close')">取消</button>
          <button class="btn primary" type="button" :disabled="busy || loading" @click="confirmSubmit">
            {{ busy ? '保存中…' : '保存' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { formatDate } from '@nest-acticle/utils'
import type { Article, Subject } from '@nest-acticle/shared'

const props = defineProps<{
  /** 目标专栏（id 必填，title 用于标题展示） */
  column: Subject
}>()

const emit = defineEmits<{
  (e: 'close'): void
  /** 保存成功后回调，调用方据此刷新列表/文章流 */
  (e: 'saved'): void
}>()

const { user } = useUser()
const { fetchArticles, updateArticleSubjectBatch } = useArticleManage()

const PAGE_SIZE = 20

const columnId = computed(() => props.column.id!)

const keyword = ref('')
const searchKeyword = ref('')
const rows = ref<Article[]>([])
const total = ref(0)
const pageNum = ref(1)
const loading = ref(false)
const loadError = ref('')
const finished = computed(() => rows.value.length >= total.value)

const busy = ref(false)
const tip = ref('')

// 勾选态与初值：跨搜索/跨分页保留本打开周期内全部勾选意图；
// seenIds 记录已采纳过服务端初值的文章 id，再次拉到时不覆盖用户的勾选/取消勾选操作
const checkedIds = ref<Set<number>>(new Set())
const initialIds = ref<Set<number>>(new Set())
const seenIds = new Set<number>()
// 请求序号守卫：搜索与分页加载并发时丢弃过期响应，避免写坏列表与 loading 态
let loadSeq = 0

const pendingAdd = computed(() => [...checkedIds.value].filter((id) => !initialIds.value.has(id)))
const pendingRemove = computed(() => [...initialIds.value].filter((id) => !checkedIds.value.has(id)))
const changeSummary = computed(() => {
  const parts: string[] = []
  if (pendingAdd.value.length) {
    parts.push(`加入 ${pendingAdd.value.length} 篇`)
  }
  if (pendingRemove.value.length) {
    parts.push(`移出 ${pendingRemove.value.length} 篇`)
  }
  return parts.length ? `待保存：${parts.join('，')}` : ''
})

// 成功后再更新 pageNum，避免追加失败重试跳页
const loadList = async (reset = true, targetPage = reset ? 1 : pageNum.value + 1) => {
  const seq = ++loadSeq
  loading.value = true
  if (reset) {
    loadError.value = ''
  }
  try {
    const data = await fetchArticles({
      userId: user.value?.userId ?? 0,
      pageNum: targetPage,
      pageSize: PAGE_SIZE,
      orderByColumn: 'createTime',
      isAsc: 'descending',
      publishStatus: '2',
      ...(searchKeyword.value ? { title: searchKeyword.value } : {})
    })
    if (seq !== loadSeq) {
      return
    }
    const list = data.list || []
    rows.value = reset ? list : rows.value.concat(list)
    // 仅对首次加载到的文章写入服务端初值，搜索/翻页重遇已见过的项保留用户当前勾选态
    let changed = false
    for (const item of list) {
      if (item.id === undefined || seenIds.has(item.id)) {
        continue
      }
      seenIds.add(item.id)
      if (item.subjectId === columnId.value) {
        initialIds.value.add(item.id)
        checkedIds.value.add(item.id)
        changed = true
      }
    }
    if (changed) {
      // 触发响应式更新（Set 原地修改不触发依赖）
      checkedIds.value = new Set(checkedIds.value)
      initialIds.value = new Set(initialIds.value)
    }
    total.value = data.total ?? rows.value.length
    pageNum.value = targetPage
  } catch (error: any) {
    if (seq !== loadSeq) {
      return
    }
    loadError.value = error?.message || '加载失败，请稍后重试'
    // 追加失败时列表非空、错误行不展示，用 toast 提示，重试仍拉同一页
    if (!reset) {
      showToast(loadError.value, 'error')
    }
  } finally {
    if (seq === loadSeq) {
      loading.value = false
    }
  }
}

const resetAndLoad = () => {
  return loadList(true, 1)
}

// 标题搜索：400ms 防抖后仅刷新列表视图，保留已积累的跨搜索勾选态
let searchTimer: ReturnType<typeof setTimeout> | null = null
watch(keyword, (value) => {
  if (searchTimer) {
    clearTimeout(searchTimer)
  }
  searchTimer = setTimeout(() => {
    searchKeyword.value = value.trim()
  }, 400)
})
watch(searchKeyword, resetAndLoad)

const loadMore = () => {
  if (loading.value || finished.value) {
    return
  }
  return loadList(false, pageNum.value + 1)
}

const toggleItem = (id: number) => {
  const next = new Set(checkedIds.value)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  checkedIds.value = next
}

onMounted(resetAndLoad)
onBeforeUnmount(() => {
  if (searchTimer) {
    clearTimeout(searchTimer)
    searchTimer = null
  }
})

const confirmSubmit = async () => {
  const toAdd = pendingAdd.value
  const toRemove = pendingRemove.value
  if (!toAdd.length && !toRemove.length) {
    emit('close')
    return
  }

  busy.value = true
  tip.value = ''
  try {
    if (toAdd.length) {
      await updateArticleSubjectBatch({ subjectId: columnId.value, articleIds: toAdd })
      // 已成功加入的项立即并入初值：后续移出批次失败重试时，摘要与提交都不再重复包含它们
      initialIds.value = new Set([...initialIds.value, ...toAdd])
    }
    if (toRemove.length) {
      await updateArticleSubjectBatch({ subjectId: 0, articleIds: toRemove })
    }
    showToast('专栏文章已更新', 'success')
    emit('saved')
    emit('close')
  } catch (error: any) {
    tip.value = error?.message || '保存失败，请稍后重试'
  } finally {
    busy.value = false
  }
}
</script>

<style lang="less" scoped>
.ca-overlay {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: rgba(0, 0, 0, 0.45);
}

.ca-modal {
  width: 480px;
  max-width: calc(100vw - 32px);
  padding: 20px 24px;
  background-color: var(--color-surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);

  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 14px;

    h2 {
      font-size: 17px;
      font-weight: 600;
      color: var(--color-text-1);
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    .modal-close {
      padding: 0 4px;
      border: 0;
      background-color: transparent;
      font-size: 20px;
      line-height: 24px;
      color: var(--color-text-3);
      cursor: pointer;

      &:hover {
        color: var(--color-text-1);
      }
    }
  }

  .search-box {
    display: flex;
    align-items: center;
    gap: 6px;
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

  .modal-hint {
    margin: 8px 0 10px;
    font-size: 12px;
    line-height: 18px;
    color: var(--color-text-3);
  }

  .article-list {
    max-height: 320px;
    min-height: 140px;
    overflow-y: auto;
    border: 1px solid var(--color-border-light);
    border-radius: var(--radius-sm);
    background-color: var(--color-bg);

    .article-item {
      width: 100%;
      padding: 10px 14px;
      display: flex;
      align-items: flex-start;
      gap: 10px;
      border: 0;
      border-bottom: 1px solid var(--color-border-light);
      background-color: transparent;
      text-align: left;
      cursor: pointer;
      transition: background-color 0.15s ease;

      &:last-child {
        border-bottom: 0;
      }

      &:hover:not(:disabled) {
        background-color: var(--color-primary-light);
      }

      &:disabled {
        cursor: wait;
        opacity: 0.7;
      }

      .check-box {
        flex-shrink: 0;
        width: 16px;
        height: 16px;
        margin-top: 2px;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-sm);
        background-color: var(--color-surface);
        color: #fff;
        transition:
          background-color 0.15s ease,
          border-color 0.15s ease;
      }

      &.checked .check-box {
        border-color: var(--color-primary);
        background-color: var(--color-primary);
      }

      .item-body {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .item-title {
        font-size: 13px;
        line-height: 20px;
        color: var(--color-text-1);
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }

      .item-meta {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 12px;
        color: var(--color-text-3);

        .badge {
          padding: 0 6px;
          border-radius: var(--radius-full);
          font-size: 10px;
          line-height: 16px;

          &.current {
            color: var(--color-primary);
            background-color: var(--color-primary-light);
          }

          &.other {
            color: #b26a00;
            background-color: rgba(255, 166, 0, 0.12);
          }
        }
      }
    }

    .list-empty {
      min-height: 140px;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0 20px;
      font-size: 13px;
      color: var(--color-text-3);
      text-align: center;
    }
  }

  .list-more {
    padding-top: 10px;
    text-align: center;

    .more-btn {
      min-width: 100px;
      padding: 5px 16px;
      border: 1px solid var(--color-border);
      border-radius: var(--radius-sm);
      background-color: transparent;
      font-size: 12px;
      color: var(--color-text-2);
      cursor: pointer;

      &:hover:not(:disabled) {
        border-color: var(--color-primary);
        color: var(--color-primary);
      }

      &:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
    }
  }

  .form-tip {
    margin: 8px 0 0;
    font-size: 12px;

    &.tip-error {
      color: #d1242f;
    }
  }

  .modal-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 18px;

    .change-summary {
      margin-right: auto;
      font-size: 12px;
      color: var(--color-text-3);
    }

    .btn {
      padding: 7px 18px;
      border-radius: var(--radius-sm);
      font-size: 13px;
      cursor: pointer;
      transition: all 0.2s ease;

      &.ghost {
        border: 1px solid var(--color-border);
        background-color: transparent;
        color: var(--color-text-2);

        &:hover:not(:disabled) {
          border-color: var(--color-text-3);
          color: var(--color-text-1);
        }
      }

      &.primary {
        border: 0;
        background-color: var(--color-primary);
        color: #fff;

        &:hover:not(:disabled) {
          background-color: var(--color-primary-hover);
        }

        &:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
      }
    }
  }
}
</style>
