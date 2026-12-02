<!-- 专栏列表页：一次性拉取前 20 个专栏行卡并展示总数，点击行跳专栏详情；无专栏时空态 -->
<template>
  <div>
    <div class="page-head">
      <h1 class="page-title">专栏</h1>
      <span v-if="columns.length" class="page-count">共 {{ columns.length }} 个</span>
    </div>

    <div v-if="columns.length" class="feed-panel column-list">
      <column-card
        v-for="item in columns"
        :key="item.id || item.title"
        :column-info="item"
        @click="handleRowClick(item)"
        @change="onSubscribeChange"
      />
    </div>
    <div v-else class="feed-panel">
      <CommonEmptyState>暂无专栏，敬请期待</CommonEmptyState>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Subject } from '@nest-acticle/shared'

useSeoMeta({
  title: `专栏 - ${SITE_NAME}`,
  ogTitle: '专栏',
  description: `${SITE_NAME}的专栏频道，系列化的游戏内容合集。`
})

const config = useRuntimeConfig()

const { data } = await useFetch<{ data?: { list?: Subject[] } }>(
  `${config.public.apiBase}/api/post/subject/guest/list`,
  {
    query: {
      pageNum: 1,
      pageSize: 20
    },
    default: () => ({ data: { list: [] } })
  }
)

const columns = computed(() => data.value?.data?.list || [])

// SSR 无 token：挂载后恢复登录态再带 token 重拉，回填 isSubscribed（失败保持公开数据）
const { user, ensureUserRestored } = useUser()
const { fetchGuestSubjects } = useSubject()
onMounted(async () => {
  await ensureUserRestored()
  if (!user.value) {
    return
  }
  try {
    const res = await fetchGuestSubjects({ pageNum: 1, pageSize: 20 })
    data.value = { data: { list: res.list } }
  } catch {
    /* 静默：订阅状态缺失不影响浏览 */
  }
})

// 卡内订阅/退订后同步列表项，翻页/重进时以接口数据为准
const onSubscribeChange = (payload: { subjectId?: number; subscribed: boolean; subscriberCount: number }) => {
  const item = columns.value.find((column) => column.id === payload.subjectId)
  if (item) {
    item.isSubscribed = payload.subscribed
    item.subscriberCount = payload.subscriberCount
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
.page-head {
  display: flex;
  align-items: baseline;
  gap: 12px;
  margin-bottom: 16px;

  .page-title {
    font-size: 20px;
    font-weight: 600;
    color: var(--color-text-1);
  }

  .page-count {
    font-size: 13px;
    color: var(--color-text-3);
  }
}

// 行列表容器（ColumnCard 自带行分隔线）
.column-list {
  overflow: hidden;
}

@media (max-width: 640px) {
  .page-head {
    margin-bottom: 12px;
  }
}
</style>
