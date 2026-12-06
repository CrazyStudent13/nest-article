<!-- 专栏横向行卡（专栏列表/个人空间共用）：封面左+标题/简介/文章数右，跳详情由外层点击绑定；
     订阅按钮为真实订阅/退订（作者本人不显示；未登录点击弹登录框），当前登录者就是作者时作者名后带「本人」标（公共 CommonTag，专栏详情页头部同一规则），状态变化向外 emit change 供父级刷新列表 -->
<template>
  <article class="column-card">
    <div class="cover">
      <img v-if="coverUrl" :src="coverUrl" :alt="title" loading="lazy" />
      <div v-else class="cover-placeholder">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true">
          <path d="M4 6h16v2H4V6zm0 5h16v2H4v-2zm0 5h10v2H4v-2z" />
        </svg>
      </div>
    </div>

    <div class="body">
      <h3 class="title">{{ title }}</h3>
      <p v-if="desc" class="desc">{{ desc }}</p>
      <div class="meta">
        <!-- 「本人」标：当前登录者就是作者，跟在作者名后（在他人空间「TA 订阅的」里一眼认出自己的专栏）；作者名缺失时单独成项 -->
        <span v-if="authorName">作者：{{ authorName }}<CommonTag v-if="isOwner" class="mine-tag">本人</CommonTag></span>
        <span v-else-if="isOwner"><CommonTag class="mine-tag">本人</CommonTag></span>
        <span v-if="createTime">{{ createTime }}</span>
        <span v-if="articleNum">文章数 {{ articleNum }}</span>
        <span>{{ count }} 人订阅</span>
      </div>
    </div>

    <button
      v-if="!isOwner"
      class="subscribe-btn"
      :class="{ subscribed }"
      type="button"
      :disabled="busy"
      @click.stop="handleSubscribe"
    >
      <svg v-if="!subscribed" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
        <line x1="12" y1="5" x2="12" y2="19" />
        <line x1="5" y1="12" x2="19" y2="12" />
      </svg>
      {{ busy ? '处理中…' : subscribed ? '已订阅' : '订阅' }}
    </button>
  </article>
</template>

<script setup lang="ts">
import { formatDate } from '@nest-article/utils'
import type { Subject } from '@nest-article/shared'

const props = withDefaults(
  defineProps<{
    columnInfo?: Subject
  }>(),
  {
    columnInfo: () => ({})
  }
)

const emit = defineEmits<{
  (e: 'change', payload: { subjectId?: number; subscribed: boolean; subscriberCount: number }): void
}>()

const config = useRuntimeConfig()
const { user, isLoggedIn } = useUser()
const { subscribeSubject, unsubscribeSubject } = useSubject()

const title = computed(() => props.columnInfo?.title || '未命名专栏')
const desc = computed(() => props.columnInfo?.desc || '')
const authorName = computed(() => props.columnInfo?.author || '')
const articleNum = computed(() => props.columnInfo?.articleCount || '')
const coverUrl = computed(() => toCoverUrl(config.public.apiBase, props.columnInfo?.cover))
const createTime = computed(() => formatDate(props.columnInfo?.createTime))

// 作者本人不显示订阅按钮（服务端也拒绝自订阅）
const isOwner = computed(
  () => !!props.columnInfo?.userId && isLoggedIn.value && user.value?.userId === props.columnInfo.userId
)

// 订阅态以父级数据为准，动作成功后本地即时更新（父级重拉/切列表时 watch 同步回来）
const subscribed = ref(!!props.columnInfo?.isSubscribed)
const count = ref(props.columnInfo?.subscriberCount ?? 0)
watch(
  () => [props.columnInfo?.isSubscribed, props.columnInfo?.subscriberCount] as const,
  ([value, num]) => {
    if (typeof value === 'boolean') {
      subscribed.value = value
    }
    if (typeof num === 'number') {
      count.value = num
    }
  }
)

const busy = ref(false)
const handleSubscribe = async () => {
  if (busy.value) {
    return
  }
  if (!isLoggedIn.value) {
    useAuthModal().openLogin()
    return
  }
  busy.value = true
  try {
    const result = subscribed.value
      ? await unsubscribeSubject(props.columnInfo.id!)
      : await subscribeSubject(props.columnInfo.id!)
    subscribed.value = !!result?.subscribed
    if (result?.subscriberCount !== undefined) {
      count.value = result.subscriberCount
    }
    showToast(subscribed.value ? '订阅成功' : '已退订', 'success')
    emit('change', {
      subjectId: props.columnInfo.id,
      subscribed: subscribed.value,
      subscriberCount: count.value
    })
  } catch (error: any) {
    showToast(error?.message || '操作失败，请稍后重试', 'error')
  } finally {
    busy.value = false
  }
}
</script>

<style lang="less" scoped>
// 掘金式横向行：封面左 + 信息右 + 订阅按钮，行间分隔线
.column-card {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 20px;
  cursor: pointer;
  transition: background-color 0.2s ease;

  &:not(:last-child) {
    border-bottom: 1px solid var(--color-border-light);
  }

  &:hover {
    background-color: var(--color-bg);

    .title {
      color: var(--color-primary);
    }
  }

  .cover {
    flex-shrink: 0;
    width: 160px;
    height: 100px;
    border-radius: var(--radius-sm);
    overflow: hidden;
    background-color: var(--color-bg);

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    .cover-placeholder {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-text-3);
      background-color: var(--color-primary-light);
    }
  }

  .body {
    flex: 1;
    min-width: 0;

    .title {
      font-size: 17px;
      font-weight: 600;
      line-height: 24px;
      color: var(--color-text-1);
      transition: color 0.2s ease;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    .desc {
      margin-top: 6px;
      font-size: 14px;
      line-height: 22px;
      color: var(--color-text-2);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .meta {
      margin-top: 10px;
      display: flex;
      flex-wrap: wrap;
      gap: 4px 12px;
      font-size: 13px;
      color: var(--color-text-3);

      // 「本人」标（当前登录者就是作者）：同款复用文章来源标的公共 CommonTag，这里只定与作者名的间距；基线取默认值
      // （标签文字与作者名同一条基线，中文名/邮箱名下的视觉中心偏差都在 1px 内，刻意上提会让邮箱名显得标签偏高）
      .mine-tag {
        margin-left: 6px;
      }
    }
  }

  .subscribe-btn {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 7px 16px;
    border: 0;
    border-radius: var(--radius-sm);
    background-color: var(--color-primary);
    font-size: 13px;
    color: #fff;
    cursor: pointer;
    transition: opacity 0.2s ease;

    &:hover:not(:disabled) {
      opacity: 0.85;
    }

    &.subscribed {
      background-color: var(--color-primary-light);
      color: var(--color-primary);
    }

    &:disabled {
      cursor: default;
    }
  }
}

@media (max-width: 640px) {
  .column-card {
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 10px 12px;
    padding: 14px 16px;

    .cover {
      width: 96px;
      height: 64px;
    }

    .body {
      min-width: calc(100% - 108px);
    }

    .subscribe-btn {
      margin-left: auto;
      padding: 5px 12px;
      font-size: 12px;
    }
  }
}
</style>
