<!-- 文章详情页：Markdown 正文+左侧悬浮工具栏+右侧作者卡/目录/相关推荐（窄屏隐藏）；评论区收在 ArticleCommentSection 组件；编辑仅作者本人可见，删除仅作者本人的草稿可见（已发布/已下架只能下架），删除二次确认后回首页；useSeoMeta+Article 结构化数据；文章不存在或已下架显示空态（服务端渲染按 404 响应并 noindex）；作者本人的草稿 / 待发布（审核中、定时发布中）/ 已下架文章在登录态就绪后带 token 重查，可见「已下架」「定时发布中」「审核中，仅自己可见」横幅 -->
<template>
  <div class="detail">
    <!-- 悬浮工具栏与两个弹窗只在文章存在时渲染：空态页面上留着一条点了没反应的操作栏，收藏/举报还会带着空 id 发请求 -->
    <template v-if="hasArticle">
      <!-- 左侧悬浮工具栏：fixed 挂视口，不占布局宽度 -->
      <ArticleActionBar
        :liked="liked"
        :like-num="likeCount"
        :comment-num="commentCount"
        :collected="collected"
        :collect-num="collectCount"
        :can-report="canReport"
        :reported="reported"
        @like="onLike"
        @comment="scrollToComments"
        @collect="onCollect"
        @report="onReport"
      />
      <!-- 收藏弹窗：勾选收藏集（含行内新建），确认后回抛高亮与计数变化；部分失败时同步已落地变更 -->
      <CollectModal
        v-if="collectOpen"
        :article-id="article.id || ''"
        @close="collectOpen = false"
        @sync="onCollectSync"
        @done="onCollectDone"
      />
      <!-- 举报弹窗：文章/用户共用组件（post 口径），理由选项走字典；提交成功回写已举报置灰态 -->
      <ReportDialog
        v-if="reportOpen"
        target-type="post"
        :target-id="article.id || ''"
        :target-label="article.title"
        @close="reportOpen = false"
        @done="onReportDone"
      />
    </template>
    <CommonReadingLayout :flush="!(article.title || article.content)">
      <template v-if="article.title || article.content">
        <!-- 已下架提示：仅作者本人与后台角色能到达这里（服务端对其他访客仍返回不存在） -->
        <div v-if="article.publishStatus === '3'" class="offline-banner">该文章已下架，仅作者与后台角色可见</div>
        <!-- 定时发布中：内容已过审、等待到点，同样只有作者本人能打开 -->
        <div v-else-if="isScheduled" class="auditing-banner">定时发布中，将于 {{ scheduledTimeText }} 自动发布，仅自己可见</div>
        <!-- 审核中提示：首次发布提交审核后文章为待发布，只有作者本人能打开（服务端对其他访客返回不存在） -->
        <div v-else-if="article.publishStatus === '1'" class="auditing-banner">审核中，仅自己可见</div>
        <h1 class="title">{{ article.title || '无标题' }}</h1>

        <!-- 元信息行：作者 时间 阅读 专栏，编辑入口靠右（仅作者本人可见），掘金式单行 -->
        <div class="meta-line">
          <!-- 文章类型标：原创/转载/翻译/整理，与列表卡片同源文案、同款公共标签 -->
          <CommonTag v-if="sourceLabel" size="md" :tone="getArticleSourceTone(article.source)">{{ sourceLabel }}</CommonTag>
          <!-- 作者名即空间入口：悬浮出作者卡，点击卡片新窗口进空间；无 userId 时退回纯文本 -->
          <ArticleAuthorHoverCard
            v-if="article.userInfo?.userId"
            class="meta-author"
            :user-id="article.userInfo.userId"
            :nick-name="authorName"
            :avatar="article.userInfo.avatar || ''"
          />
          <span v-else class="meta-author">{{ authorName }}</span>
          <span v-if="publishLabel" class="meta-item">{{ publishLabel }}</span>
          <span v-if="readLabel" class="meta-item">
            <AppIcon name="eye" :size="14" />
            {{ readLabel }} 阅读
          </span>
          <NuxtLink
            v-if="subject.title && article.subjectId"
            class="meta-subject"
            target="_blank"
            :to="{ path: '/column/detail', query: { id: String(article.subjectId) } }"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
            </svg>
            {{ subject.title }}
          </NuxtLink>
          <NuxtLink
            v-if="game.name && article.gameId"
            class="meta-game"
            target="_blank"
            :to="{ path: '/game/detail', query: { id: String(article.gameId) } }"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="6" y1="12" x2="10" y2="12" />
              <line x1="8" y1="10" x2="8" y2="14" />
              <line x1="15" y1="13" x2="15.01" y2="13" />
              <line x1="18" y1="11" x2="18.01" y2="11" />
              <rect x="2" y="6" width="20" height="12" rx="2" />
            </svg>
            {{ game.name }}
          </NuxtLink>
          <span v-if="canEdit" class="meta-actions">
            <button class="edit-btn" type="button" @click="goEdit">编辑</button>
            <button v-if="canDelete" class="del-btn" type="button" :disabled="deleting" @click="removeArticle">
              {{ deleting ? '删除中…' : '删除' }}
            </button>
          </span>
        </div>

        <img v-if="coverUrl" class="cover" :src="coverUrl" :alt="article.title" />

        <div class="panel-body">
          <MdViewer :value="article.content" />
        </div>

        <!-- 评论区：抽成组件（掘金式两级结构），计数增删由组件回抛，页面同步文章冗余计数；工具栏评论按钮滚动到此处 -->
        <ArticleCommentSection
          ref="commentSectionRef"
          :article-id="article.id || ''"
          :comment-num="commentCount"
          :author-user-id="article.userInfo?.userId"
          @update:comment-num="onCommentNumChange"
        />
      </template>
      <!-- 空态之前的过渡：匿名取数查无此文，正在带登录态重查（作者本人的非公开文章） -->
      <CommonEmptyState v-else-if="ownerResolving">加载中…</CommonEmptyState>
      <CommonEmptyState v-else>文章不存在或已下架</CommonEmptyState>

      <!-- 右侧信息栏：作者卡 + 目录 + 相关推荐（吸顶跟随，窄屏隐藏） -->
      <template v-if="hasToc || article.userInfo?.userId || article.subjectId" #aside>
        <ArticleAuthorCard v-if="article.userInfo?.userId" :author="article.userInfo" />
        <ArticleToc v-if="hasToc" :content="article.content" />
        <ArticleRelatedCard :subject-id="article.subjectId" :exclude-id="article.id" />
      </template>
    </CommonReadingLayout>
  </div>
</template>

<script setup lang="ts">
import { ArticleToc } from '@nest-article/editor'
import { extractMarkdownHeadings } from '@nest-article/markdown'
import { formatDateTime } from '@nest-article/utils'
import type { Article, Game, Subject } from '@nest-article/shared'
import { getArticleSourceLabel, getArticleSourceTone } from '~/utils/articleSource'
import { reportedReadKeys } from '~/utils/readReport'
import { isArticleScheduled } from '~/composables/content/useArticleSchedule'
import '@nest-article/editor/style.css'

// 阅读页不渲染窄屏站点信息页脚（与文章/通知详情同口径）：正文卡按「视口-站头」撑满，default 布局按此 meta 排除
definePageMeta({
  hideSiteFooter: true
})

const config = useRuntimeConfig()
const route = useRoute()
const articleId = computed(() => (route.query.id as string) || '')

const { data, status: detailStatus } = await useFetch<{ data?: Article | null }>(
  `${config.public.apiBase}/api/post/article/guest/detail`,
  {
    query: {
      id: articleId
    },
    default: () => ({ data: null })
  }
)

// 带登录态重查的结果（按文章 id 存，只对当前地址有效）与「重查中」标记。
// 首次取数（SSR 与客户端）不带 token，而服务端对非已发布文章只认作者本人与有编辑权限的后台角色，
// 匿名请求一律按「不存在」处理——作者本人的草稿 / 已下架文章因此也显示成「文章不存在或已下架」，
// 「已下架」横幅到不了（编辑器保存后跳详情、本人空间里点带「已下架」标的文章都会落空）。
// 登录态就绪后带 token 再查一次，查到就用它渲染；逻辑见下方 resolveOwnerDetail
const ownerDetail = ref<{ id: string; data: Article } | null>(null)
const ownerResolving = ref(false)
const ownerModel = computed(() => (ownerDetail.value?.id === articleId.value ? ownerDetail.value.data : null))

const article = computed(() => {
  const model = ownerModel.value || data.value?.data || {}

  return {
    ...model,
    title: model.title || '',
    content: model.content || '',
    publishTime: formatDateTime(model.publishTime, 'YYYY-MM-DD HH:mm'),
    createTime: formatDateTime(model.createTime, 'YYYY-MM-DD HH:mm'),
    // ISO 时间留给结构化数据与 og 元信息用
    isoTime: (model.publishTime || model.createTime) || undefined
  }
})

// 有无文章（查无此文 / 无权查看时 data 为空）：决定是否渲染内容与悬浮工具栏、是否按 404 响应
const hasArticle = computed(() => !!article.value.id)

// 定时发布中（publishStatus=1 且定时时间非空）：与「审核中」同为待发布状态，凭定时时间区分
// （服务端约定定时时间非空当且仅当处于「待发布（定时）」，游客详情不回 auditStatus）
const isScheduled = computed(() => isArticleScheduled(article.value))
const scheduledTimeText = computed(() => formatDateTime(article.value.scheduledPublishTime, 'YYYY-MM-DD HH:mm'))

// 服务端查无此文时响应 404 并声明 noindex，不再以 200 把死链当成正常页面（带登录态重查期间先不下结论）
useNotFoundStatus(() => !hasArticle.value && !ownerResolving.value)

// 专栏信息：文章带有效 subjectId 时取标题做入口徽标；无归属专栏时不发请求（防 id= 触发后端 500）
const subjectId = computed(() => {
  const id = Number(article.value.subjectId)
  return Number.isInteger(id) && id > 0 ? id : 0
})
const { data: subjectRes, refresh: refreshSubject } = await useFetch<{ data?: Subject | null }>(
  `${config.public.apiBase}/api/post/subject/guest/detail`,
  {
    query: computed(() => ({ id: String(subjectId.value) })),
    immediate: subjectId.value > 0,
    watch: false,
    default: () => ({ data: null })
  }
)
// SPA 切文章时按新 subjectId 同步专栏信息：无专栏直接清空不发请求
watch(subjectId, (id) => {
  if (id > 0) {
    refreshSubject()
  } else {
    subjectRes.value = { data: null }
  }
})
const subject = computed(() => subjectRes.value?.data || {})

// 关联游戏：文章带有效 gameId 时取名称做入口徽标；未关联时不发请求（防 id= 触发后端 500）。
// 游戏被停用/删除后 guest 详情查不到，徽标自动隐藏（文章行的 gameId 保留原值，与专栏删除同口径）
const gameId = computed(() => {
  const id = Number(article.value.gameId)
  return Number.isInteger(id) && id > 0 ? id : 0
})
const { data: gameRes, refresh: refreshGame } = await useFetch<{ data?: Game | null }>(
  `${config.public.apiBase}/api/post/game/guest/detail`,
  {
    query: computed(() => ({ id: String(gameId.value) })),
    immediate: gameId.value > 0,
    watch: false,
    default: () => ({ data: null })
  }
)
// SPA 切文章时按新 gameId 同步游戏信息：未关联直接清空不发请求
watch(gameId, (id) => {
  if (id > 0) {
    refreshGame()
  } else {
    gameRes.value = { data: null }
  }
})
const game = computed(() => gameRes.value?.data || {})

const authorName = computed(() => article.value.userInfo?.nickName || article.value.author || '佚名')
// 文章类型标（guest 详情已下发 source，位置见元信息行）
const sourceLabel = computed(() => getArticleSourceLabel(article.value.source))
const coverUrl = computed(() => toCoverUrl(config.public.apiBase, article.value.cover))
// 分享抓取与结构化数据要求绝对地址：apiBase 为空（同源部署）时封面是 /profile/... 相对路径，
// 页面里能正常显示，但 og:image 按协议必须是绝对地址，相对路径多数抓取方会直接丢弃
const siteOrigin = useSiteOrigin()
const absoluteCoverUrl = computed(() => toAbsoluteUrl(siteOrigin.value, coverUrl.value))
// publishTime 常为 null，回退 createTime
const publishLabel = computed(() => article.value.publishTime || article.value.createTime)
// article 是 computed 拼装的普通对象，直接改它的字段不会触发视图更新；
// 计数以本地覆盖值优先，接口回写只改覆盖值
const readNumLocal = ref<number | null>(null)
const likeNumLocal = ref<number | null>(null)
const commentNumLocal = ref<number | null>(null)
const readCount = computed(() =>
  readNumLocal.value ?? (typeof article.value.readNum === 'number' ? article.value.readNum : 0)
)
const readLabel = computed(() => String(readCount.value))
const likeCount = computed(() =>
  likeNumLocal.value ?? (typeof article.value.likeNum === 'number' ? article.value.likeNum : 0)
)
const commentCount = computed(() =>
  commentNumLocal.value ?? (typeof article.value.commentNum === 'number' ? article.value.commentNum : 0)
)
const collectNumLocal = ref<number | null>(null)
const collectCount = computed(() =>
  collectNumLocal.value ?? (typeof article.value.collectNum === 'number' ? article.value.collectNum : 0)
)

// ---------- 阅读数：进入详情页即上报，服务端原子自增；去重按登录用户 UID、游客 IP（24 小时） ----------
// 不在客户端做持久化去重：localStorage 键会跨部署/重建库残留，文章 id 被复用时把上报永久拦住
// （服务端与浏览器控台都看不到任何请求，计数永远停在 0）；去重闸门只放服务端
// 内存去重（utils/readReport 的模块级 Set）只省同会话重复请求：键含登录身份，SPA 内切换账号后同篇文章仍能按新身份上报
const recordRead = async () => {
  const id = article.value.id
  if (!id) {
    return
  }
  const uid = useUser().user.value?.userId
  const readKey = `${id}:${uid ?? 'guest'}`
  if (reportedReadKeys.has(readKey)) {
    return
  }
  try {
    const res = await apiFetch<{ readNum: number }>(`/api/post/article/guest/read/${id}`, { method: 'POST' })
    // 请求期间切到别的文章时不回写，避免把上一篇的计数记到当前文章
    if (article.value.id === id && typeof res.data?.readNum === 'number') {
      readNumLocal.value = res.data.readNum
    }
    reportedReadKeys.add(readKey)
  } catch {
    // 上报失败不阻塞阅读，下次进入再试
  }
}
onMounted(recordRead)

// ---------- 点赞：登录态下查询/切换，未登录点击引导登录 ----------
const { isLoggedIn } = useUser()
const { openLogin } = useAuthModal()

// ---------- 作者本人视角：登录态就绪后带 token 重查详情（原因见上方 ownerDetail 说明） ----------
let ownerSeq = 0

const resolveOwnerDetail = async () => {
  const id = articleId.value
  // 未登录、无 id、当前这篇已有数据，或匿名取数还在进行中：不查
  if (!isLoggedIn.value || !id || ownerModel.value || data.value?.data?.id || detailStatus.value === 'pending') {
    return
  }
  const seq = ++ownerSeq
  ownerResolving.value = true
  try {
    const res = await apiFetch<Article>('/api/post/article/guest/detail', { query: { id } })
    // 请求期间切到别的文章：这一篇的结果不落地
    if (seq === ownerSeq && id === articleId.value) {
      ownerDetail.value = res.data ? { id, data: res.data } : null
    }
  } catch {
    /* 查不到（非本人文章 / 不存在）：页面保持空态 */
  } finally {
    if (seq === ownerSeq) {
      ownerResolving.value = false
    }
  }
}

// 触发时机：登录态就绪、地址上的文章 id 变化、匿名取数出结果（查无此文，或切到下一篇）。
// 取数状态也作为触发源：登录态可能在匿名取数进行中就绪，那次调用会被「进行中」挡掉，
// 状态落定后必须再评估一次，否则作者视角的重查不会再发出
watch([isLoggedIn, articleId, detailStatus, () => data.value?.data?.id], resolveOwnerDetail, { immediate: true })
const { fetchLikeStatus, likeArticle, unlikeArticle } = useLike()
const liked = ref(false)
const likeBusy = ref(false)
// 文章切换时旧请求可能后到，序号保证只认最新一次查询
let likeSeq = 0

const syncLikeStatus = () => {
  const id = article.value.id
  const seq = ++likeSeq
  if (!isLoggedIn.value || !id) {
    liked.value = false
    return
  }
  fetchLikeStatus(id)
    .then((value) => {
      if (seq === likeSeq) {
        liked.value = value
      }
    })
    .catch(() => {})
}

// 点赞状态依赖 token，详情页 SSR 只出公共数据，状态在客户端补查；
// 相关推荐等同路由跳转会复用页面组件，文章 id 变了必须重查，否则沿上一篇的点赞态
onMounted(syncLikeStatus)
watch(isLoggedIn, syncLikeStatus)
watch(() => article.value.id, () => {
  readNumLocal.value = null
  likeNumLocal.value = null
  commentNumLocal.value = null
  collectNumLocal.value = null
  syncLikeStatus()
  syncCollectStatus()
  syncReportStatus()
  recordRead()
})

const onLike = async () => {
  if (likeBusy.value) {
    return
  }
  if (!isLoggedIn.value) {
    openLogin()
    return
  }
  const id = article.value.id
  if (!id) {
    return
  }
  // 作废在途的状态查询：点击发生在状态回包前时，旧结果不能覆盖这次点击
  ++likeSeq
  // 乐观更新：点击即翻转高亮并增减计数，请求返回后再以服务端结果校准，失败回滚
  const wasLiked = liked.value
  const prevCount = likeCount.value
  liked.value = !wasLiked
  likeNumLocal.value = Math.max(0, prevCount + (wasLiked ? -1 : 1))

  likeBusy.value = true
  try {
    const result = wasLiked ? await unlikeArticle(id) : await likeArticle(id)
    // 请求期间已切到别的文章时不回写，避免把上一篇的结果记到当前文章
    if (result && article.value.id === id) {
      liked.value = result.liked
      if (typeof result.likeNum === 'number') {
        likeNumLocal.value = result.likeNum
      }
    }
  } catch (error: any) {
    if (article.value.id === id) {
      liked.value = wasLiked
      likeNumLocal.value = prevCount
    }
    showToast(error?.message || '点赞失败，请稍后再试', 'error')
  } finally {
    likeBusy.value = false
  }
}

// ---------- 收藏：登录态下查询收藏集勾选态，未登录点击引导登录；弹窗确认后回抛状态 ----------
const { fetchCollectStatus } = useCollect()
const collected = ref(false)
const collectOpen = ref(false)
// 文章切换时旧请求可能后到，序号保证只认最新一次查询
let collectSeq = 0

const syncCollectStatus = () => {
  const id = article.value.id
  const seq = ++collectSeq
  if (!isLoggedIn.value || !id) {
    collected.value = false
    return
  }
  fetchCollectStatus(id)
    .then((list) => {
      if (seq === collectSeq) {
        collected.value = list.some((item) => item.collected)
      }
    })
    .catch(() => {})
}

const onCollect = () => {
  if (!isLoggedIn.value) {
    openLogin()
    return
  }
  collectOpen.value = true
}

const onCollectSync = (value: boolean, delta: number) => {
  collected.value = value
  if (delta) {
    collectNumLocal.value = Math.max(0, collectCount.value + delta)
  }
}

const onCollectDone = (value: boolean, delta: number) => {
  collectOpen.value = false
  onCollectSync(value, delta)
}

// 收藏状态同样依赖 token 与文章 id，时机与点赞态补查一致
onMounted(syncCollectStatus)
watch(isLoggedIn, syncCollectStatus)

// ---------- 评论区：逻辑收进 ArticleCommentSection，页面只持有计数与滚动定位 ----------
const commentSectionRef = ref<{ $el?: HTMLElement | null } | null>(null)
const onCommentNumChange = (value: number) => {
  commentNumLocal.value = value
}

// 工具栏评论按钮：滚动定位到评论区（按绝对位置滚窗口，兼容容器/平滑差异）
const scrollToComments = () => {
  const el = commentSectionRef.value?.$el
  if (!el) {
    return
  }
  window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY, behavior: 'smooth' })
}

// 列表「评论」图标带 ?comment=1 进入：直接跳到评论区（到达即定位，不用平滑动画）
const jumpToComments = () => {
  const el = commentSectionRef.value?.$el
  if (!el) {
    return
  }
  window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY })
}
// 正文图片可能晚到撑高页面，延时再校正一次落点
const scrollToCommentsIfRequested = () => {
  if (route.query.comment !== '1') {
    return
  }
  nextTick(() => {
    ;[60, 400].forEach((delay) => window.setTimeout(jumpToComments, delay))
  })
}
onMounted(scrollToCommentsIfRequested)
watch(() => route.query.comment, scrollToCommentsIfRequested)

// 编辑/删除入口：仅当前登录用户是文章作者时可见；删除仅限草稿（未发布过），已发布/已下架只能下架（服务端 remove 同口径拦截）
const { user, ensureUserRestored } = useUser()
const canEdit = computed(
  () => !!user.value?.userId && !!article.value.userInfo?.userId && user.value.userId === article.value.userInfo.userId
)
const canDelete = computed(() => canEdit.value && article.value.publishStatus === '0')
const goEdit = () => navigateTo({ path: '/editor/new', query: { id: String(article.value.id || '') } })

// ---------- 举报：登录态下查询已举报态（登录/切文章后补查，时机同点赞态）；作者本人不显示入口（服务端亦拒绝自查举报），未登录点击引导登录；提交成功回写置灰态 ----------
const { fetchReportStatus } = useReport()
const reported = ref(false)
const reportOpen = ref(false)

const canReport = computed(() => !canEdit.value)

const syncReportStatus = () => {
  const id = article.value.id
  if (!isLoggedIn.value || !id) {
    reported.value = false
    return
  }
  fetchReportStatus('post', id)
    .then((value) => {
      // 文章切换时旧请求可能后到，只回写当前文章的结果
      if (value && article.value.id === id) {
        reported.value = value.reported
      }
    })
    .catch(() => {})
}

onMounted(syncReportStatus)
watch(isLoggedIn, syncReportStatus)

const onReport = () => {
  if (!isLoggedIn.value) {
    openLogin()
    return
  }
  if (!reported.value) {
    reportOpen.value = true
  }
}

const onReportDone = () => {
  reportOpen.value = false
  reported.value = true
  showToast('举报已提交，感谢你帮助维护社区环境', 'success')
}

// 删除草稿后回首页（需 post:article:remove 权限，失败透传后端 msg）
const deleting = ref(false)
const removeArticle = async () => {
  const ok = await confirmAction({
    title: '删除文章',
    message: `确定删除「${article.value.title || '无标题'}」吗？删除后不可恢复。`,
    confirmText: '删除',
    danger: true
  })
  if (!ok) {
    return
  }
  deleting.value = true
  try {
    await apiFetch(`/api/post/article/${article.value.id}`, { method: 'DELETE' })
    return navigateTo('/')
  } catch (error: any) {
    showToast(error?.message || '删除失败，请稍后重试', 'error')
  } finally {
    deleting.value = false
  }
}

// 登录态恢复（编辑按钮依赖 user.userId 比对；逻辑在 useUser.ensureUserRestored，与 auth middleware 共用）
onMounted(() => {
  ensureUserRestored()
})

// 右侧目录开关：文章带标题大纲才展示
const hasToc = computed(() => extractMarkdownHeadings(article.value.content).length > 0)

useSeoMeta({
  title: () => (article.value.title ? `${article.value.title} - ${SITE_NAME}` : `文章详情 - ${SITE_NAME}`),
  ogTitle: () => article.value.title || '文章详情',
  ogType: 'article',
  articlePublishedTime: () => (article.value.isoTime as string | undefined) || undefined,
  description: () => article.value.desc || article.value.title || `${SITE_NAME}的文章详情页。`,
  ogImage: () => absoluteCoverUrl.value || undefined
})

// 结构化数据：搜索引擎富摘要
useHead(() => {
  if (!article.value.id) {
    return {}
  }
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.value.title,
    description: article.value.desc || article.value.title,
    image: absoluteCoverUrl.value || undefined,
    datePublished: article.value.isoTime,
    dateModified: article.value.createTime || undefined,
    author: {
      '@type': 'Person',
      name: authorName.value
    }
  }
  return {
    script: [{ type: 'application/ld+json', innerHTML: JSON.stringify(data) }]
  }
})
</script>

<style lang="less" scoped>
// 已下架横幅：红色浅底，仅作者/后台角色可见（服务端拦访客）
.offline-banner {
  margin-bottom: 12px;
  padding: 10px 14px;
  border-radius: var(--radius-sm);
  background-color: rgba(240, 65, 66, 0.08);
  font-size: 13px;
  line-height: 20px;
  color: #d1242f;
}

// 审核中横幅：橙色浅底，仅作者本人可见（服务端拦访客）
.auditing-banner {
  margin-bottom: 12px;
  padding: 10px 14px;
  border-radius: var(--radius-sm);
  background-color: rgba(230, 132, 41, 0.1);
  font-size: 13px;
  line-height: 20px;
  color: #ad6800;
}

.title {
  font-size: 28px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--color-text-1);
  margin-bottom: 16px;
}

// 掘金式元信息行：纯文本+小图标，头像与统计归右侧作者卡
.meta-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 16px;
  padding-bottom: 18px;
  margin-bottom: 24px;
  border-bottom: 1px solid var(--color-border-light);
  font-size: 13px;
  color: var(--color-text-2);

  .meta-author {
    font-weight: 600;
    color: var(--color-text-1);
  }

  .meta-item {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--color-text-3);
  }

  .meta-subject {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 200px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-text-3);
    transition: color 0.2s ease;

    &:hover {
      color: var(--color-primary);
    }
  }

  .meta-game {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 200px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-text-3);
    transition: color 0.2s ease;

    &:hover {
      color: var(--color-primary);
    }
  }

  .meta-actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 12px;

    .edit-btn,
    .del-btn {
      padding: 2px 4px;
      border: 0;
      background-color: transparent;
      font-size: 13px;
      cursor: pointer;
      transition: opacity 0.2s ease;

      &:hover:not(:disabled) {
        opacity: 0.75;
      }

      &:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
    }

    .edit-btn {
      color: var(--color-primary);
    }

    .del-btn {
      color: #d1242f;
    }
  }
}

.cover {
  width: 100%;
  max-height: 440px;
  object-fit: cover;
  border-radius: var(--radius-md);
  margin-bottom: 24px;
}

@media (max-width: 1200px) {
  // 为底部固定互动栏预留安全边距，避免遮挡评论输入框或页底内容
  .detail {
    padding-bottom: calc(64px + env(safe-area-inset-bottom, 0px));
  }
}

@media (max-width: 640px) {
  .title {
    font-size: 22px;
  }

  .meta-line .meta-subject,
  .meta-line .meta-game {
    display: none;
  }
}
</style>
