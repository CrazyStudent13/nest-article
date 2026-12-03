// 专栏信息流「加载更多」：专栏列表页（最新/订阅双 tab）共用
// 第 1 页由页面提供（最新 tab SSR 直出，订阅 tab 客户端首屏拉取），这里负责后续页的追加；
// filters（订阅栏的 userId）变化时清空追加区
import type { PageResult, Subject } from '@nest-acticle/shared'

type FeedInitial = { data?: { list?: Subject[]; total?: number } | null }

export const useSubjectFeed = (
  initial: Ref<FeedInitial | null | undefined>,
  filters: ComputedRef<Record<string, any>>,
  pageSize = 10,
  endpoint = '/api/post/subject/guest/list'
) => {
  const appended = ref<Subject[]>([])
  const lastPage = ref(1)
  const lastPageShort = ref(false)
  // 累计追加区取到的原始条数（含被去重丢弃的），保证到底判定不因去重偏小
  const appendedRaw = ref(0)
  const loading = ref(false)
  const loadError = ref('')
  const removed = ref(0)

  // 最新一发请求序号；reset 时递增作废在飞的 loadMore，避免旧响应落回新列表
  let latestSeq = 0

  const subjects = computed(() => {
    const first = initial.value?.data?.list || []
    return appended.value.length ? [...first, ...appended.value] : first
  })

  // 订阅栏内退订会从列表移除一行，总数同步扣减
  const total = computed(() => Math.max((initial.value?.data?.total || 0) - removed.value, 0))

  const finished = computed(() => {
    if (lastPageShort.value) {
      return true
    }
    if (total.value) {
      const firstLen = initial.value?.data?.list?.length || 0
      return firstLen + appendedRaw.value >= total.value
    }
    return false
  })

  // 与首屏、已追加行按 id 去重
  const dropDuplicates = (list: Subject[]) => {
    const seen = new Set<unknown>()
    const mark = (item: Subject) => {
      if (item.id != null) {
        seen.add(item.id)
      }
    }
    ;(initial.value?.data?.list || []).forEach(mark)
    appended.value.forEach(mark)
    return list.filter((item) => {
      if (item.id == null) {
        return true
      }
      if (seen.has(item.id)) {
        return false
      }
      seen.add(item.id)
      return true
    })
  }

  const loadMore = async () => {
    if (loading.value || finished.value) {
      return
    }
    const seq = ++latestSeq
    loading.value = true
    loadError.value = ''
    try {
      // 统一走 apiFetch：自动携带 token（最新栏需要回填 isSubscribed），并把非 2xx 信封转成可提示的 ApiError
      const res = await apiFetch<PageResult<Subject>>(endpoint, {
        query: { ...filters.value, pageNum: lastPage.value + 1, pageSize }
      })
      if (seq !== latestSeq) {
        return
      }
      const list = res.data?.list || []
      appended.value.push(...dropDuplicates(list))
      appendedRaw.value += list.length
      lastPage.value += 1
      if (list.length < pageSize) {
        lastPageShort.value = true
      }
    } catch (error: any) {
      if (seq !== latestSeq) {
        return
      }
      loadError.value = error?.message || '加载失败'
    } finally {
      if (seq === latestSeq) {
        loading.value = false
      }
    }
  }

  const loadedMore = computed(() => appended.value.length > 0)

  const reset = () => {
    latestSeq++
    appended.value = []
    appendedRaw.value = 0
    lastPage.value = 1
    lastPageShort.value = false
    loading.value = false
    loadError.value = ''
    removed.value = 0
  }

  // 从当前列表移除一条（订阅栏退订）：首屏与追加区同时清理
  const remove = (id: number | undefined) => {
    if (id == null) {
      return
    }
    if (initial.value?.data?.list) {
      initial.value.data.list = initial.value.data.list.filter((item) => item.id !== id)
    }
    const beforeLen = appended.value.length
    appended.value = appended.value.filter((item) => item.id !== id)
    if (appended.value.length < beforeLen) {
      appendedRaw.value = Math.max(0, appendedRaw.value - (beforeLen - appended.value.length))
    }
    removed.value += 1
  }

  watch(filters, () => {
    reset()
  })

  return { subjects, total, loading, loadError, finished, loadedMore, loadMore, reset, remove }
}
