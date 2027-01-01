<!-- 写文章页（独立全屏流程）：编辑区为 @nest-article/editor 共享 MarkdownEditor（工具栏/快捷键/预览/粘贴上传在包内，与 admin 编辑体验同源）；上传经回调走"先裁剪再上传"，插入时机由组件在回调前捕获的选区决定；草稿箱 localStorage 自动保存（800ms 防抖、按 userId 隔离：新建写草稿箱草稿，编辑线上文章按 articleId 写本地快照并在载入时提示恢复）；发布弹窗：封面 16:9 裁剪/选专栏/简介自动取正文前 100 字；带 ?id= 为编辑模式，未登录原地弹登录框。
     审核（文章审核上线后）：会员的发布/修改走提交审核（按钮与弹窗文案为「提交审核/提交修改」），管理角色保持原直发逻辑；
     编辑模式载入时调 audit/my/latest：待审核锁定内容编辑（顶部给撤回入口），未通过/已撤回的修改稿载回编辑器并展示未通过原因。
     定时发布：会员的首发文章在顶栏的「提交审核 / 提交修改」拆分按钮选择「定时发布」（8 小时后至 7 天内），弹窗内展开定时时间并确认；过审后未到点的文章载入编辑器时锁定内容（顶部给取消定时入口）。
     职责拆分：工具栏操作/字数统计/预览 → @nest-article/editor；草稿箱 → useDraftBox + EditorDraftPanel；发布弹窗 → usePublish + EditorPublishModal；发布前预览遮罩 → 共享 ArticlePreview（作者卡/目录内置，统计由本页按 userId 拉取）；本页保留主流程编排（初始化/编辑模式加载与快照恢复/审核状态/图片上传回调）。 -->
<template>
  <div class="editor-page">
    <!-- 顶栏：返回站点 + 标题 + 草稿箱 + 发布 -->
    <header class="editor-topbar">
      <NuxtLink to="/" class="editor-brand" title="返回首页">
        <span class="brand-logo">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
            <path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2z" />
          </svg>
        </span>
        <span class="brand-name">{{ SITE_NAME }}</span>
      </NuxtLink>

      <!-- 文章类型：字典 post_article_source（原创/转载/翻译/整理），与发布弹窗共用同一表单值 -->
      <CommonSelect
        v-model="publish.publishForm.source"
        class="type-select"
        size="sm"
        :options="sourceSelectOptions"
        :disabled="!sourceSelectOptions.length"
        aria-label="文章类型"
        title="文章类型"
      />

      <input
        v-model="title"
        class="title-input"
        type="text"
        placeholder="输入文章标题..."
        :readonly="contentLocked"
        @input="onTitleInput"
        @compositionstart="onTitleCompositionStart"
        @compositionend="onTitleCompositionEnd"
      />

      <span class="save-hint">{{ draft.saveHint }}</span>

      <EditorDraftPanel
        v-if="!editId"
        v-model:open="draft.open"
        :drafts="draft.myDrafts"
        :current-id="draft.currentDraftId"
        @load="onLoadDraft"
        @remove="onRemoveDraft"
      />

      <button
        class="preview-btn"
        type="button"
        :disabled="!title.trim() && !content.trim()"
        @click="openPreview"
      >
        预览
      </button>
      <!-- 可定时的会员首发文章：顶栏确认入口为拆分按钮，主按钮按当前方式打开弹窗，箭头菜单直接选立即 / 定时 -->
      <div v-if="publish.canSchedule" ref="publishSplitRef" class="publish-split" :class="{ open: publishModeMenuOpen }">
        <button
          class="publish-btn publish-main"
          type="button"
          :disabled="isMuted"
          :title="isMuted ? '禁言期间不能发布或提交审核' : ''"
          @click="openPublish()"
        >
          {{ publishTopLabel }}
        </button>
        <button
          class="publish-btn publish-toggle"
          type="button"
          :disabled="isMuted"
          :title="isMuted ? '禁言期间不能发布或提交审核' : ''"
          aria-haspopup="listbox"
          aria-label="选择发布方式"
          :aria-expanded="publishModeMenuOpen"
          @click="publishModeMenuOpen = !publishModeMenuOpen"
        >
          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
        <ul v-show="publishModeMenuOpen" class="publish-menu" role="listbox" aria-label="发布方式">
          <li>
            <button class="publish-option" :class="{ active: !publish.useSchedule }" type="button" role="option" :aria-selected="!publish.useSchedule" @click="openPublish('immediate')">
              立即发布
            </button>
          </li>
          <li>
            <button class="publish-option" :class="{ active: publish.useSchedule }" type="button" role="option" :aria-selected="publish.useSchedule" @click="openPublish('scheduled')">
              定时发布
            </button>
          </li>
        </ul>
      </div>
      <button v-else class="publish-btn" type="button" :disabled="isMuted" :title="isMuted ? '禁言期间不能发布或提交审核' : ''" @click="openPublish()">{{ publishTopLabel }}</button>
    </header>
    <div v-if="isMuted" class="restore-banner audit-banner is-muted" role="status">
      <span class="audit-text">{{ muteNotice }}</span>
    </div>
    <p v-if="topTip" class="top-tip">{{ topTip }}</p>

    <!-- 审核状态横幅（会员编辑已有文章）：定时发布中 / 审核中锁定内容编辑并给取消入口；上次未通过时展示原因 -->
    <div v-if="scheduleLocked" class="restore-banner audit-banner">
      <span class="audit-text">定时发布中，将于 {{ scheduleTimeText }} 自动发布，暂不可编辑</span>
      <button class="restore-btn primary" type="button" :disabled="cancellingSchedule" @click="cancelSchedule">
        {{ cancellingSchedule ? '取消中…' : '取消定时' }}
      </button>
    </div>
    <div v-else-if="auditLocked" class="restore-banner audit-banner">
      <span class="audit-text">审核中，暂不可编辑</span>
      <button class="restore-btn primary" type="button" :disabled="withdrawBusy" @click="withdrawAudit">
        {{ withdrawingAudit ? '撤回中…' : '撤回审核' }}
      </button>
    </div>
    <div v-else-if="isAuditRejected" class="restore-banner audit-banner is-reject">
      <span class="audit-text">{{ auditRejectBannerText }}</span>
      <button
        v-if="auditFeedbackAnnotations.length"
        class="restore-btn audit-feedback-btn"
        type="button"
        @click="openAuditFeedback"
      >
        查看批注（{{ auditFeedbackAnnotations.length }}）
      </button>
    </div>

    <!-- 编辑模式：检测到该文章的本地未保存快照时提示恢复/丢弃（新建模式无此语义；开始编辑后自动收起） -->
    <div v-if="restorePending && editDraftItem" class="restore-banner">
      <span class="restore-text">检测到本地未保存的修改（{{ formatDraftTime(editDraftItem.updateTime) }}）</span>
      <button class="restore-btn primary" type="button" @click="restoreEditDraft">恢复修改</button>
      <button class="restore-btn" type="button" @click="discardEditDraft">丢弃</button>
    </div>

    <!-- 编辑区（共享 MarkdownEditor：左写右预览 + 状态栏字数/行数；草稿提示经 status-extra 插槽并入同一条状态栏） -->
    <div class="editor-surface">
      <MarkdownEditor
        v-model="content"
        :readonly="contentLocked"
        :upload-image="handleUploadImage"
        placeholder="输入文章内容，支持 Markdown 语法，可直接粘贴/拖入 .md 文件或图片…"
        @markdown-import="handleMarkdownImport"
      >
        <template v-if="!editId" #status-extra>
          <span class="status-hint">文章将自动保存至草稿箱</span>
        </template>
      </MarkdownEditor>
    </div>

    <!-- 发布弹窗（显隐 v-model，状态/动作来自 usePublish store） -->
    <EditorPublishModal v-model="publish.open" :publish="publish" :edit-id="editId" />

    <!-- 发布前预览遮罩（共享 ArticlePreview：详情页版式 + 作者卡/目录 + ESC/锁滚动均在组件内） -->
    <ArticlePreview
      v-model:open="previewOpen"
      :title="previewTitle"
      :content="previewContent"
      :cover-url="previewCoverUrl"
      :subject-title="previewSubjectTitle"
      :author-name="previewAuthor.nickName"
      :author-avatar="previewAuthorAvatar"
      :author-href="previewAuthorHref"
      :author-stats="previewStats"
      :publish-time="previewPublishTime"
      :flag-text="previewFlagText"
      :show-author-card="!auditPreviewing"
    />

    <!-- 作者侧审核修改意见（只读）：只显示审核人确认「要求修改」的批注，渲染被驳回时那份提交快照 -->
    <ArticlePreview
      v-model:open="feedbackPreviewOpen"
      :annotations="feedbackPreviewAnnotations"
      annotation-title="审核修改意见"
      :author-name="previewAuthor.nickName"
      :content="feedbackPreview?.content || ''"
      :cover-url="feedbackCoverUrl"
      flag-text="审核修改意见 · 仅显示审核人确认的批注"
      :show-author-card="false"
      :subject-title="subjectTitleOf(feedbackPreview?.subjectId)"
      :title="feedbackPreview?.title || ''"
    />
  </div>
</template>

<script setup lang="ts">
import type { Article, ArticleAuditLatest } from '@nest-article/shared'
import { AuditRecordKindEnum, AuditRecordStatusEnum } from '@nest-article/shared'
import type { DraftItem } from '~/composables/content/useDraftBox'
import { isArticleScheduled } from '~/composables/content/useArticleSchedule'
import dayjs from 'dayjs'
import { ArticlePreview, MarkdownEditor } from '@nest-article/editor'
import type { ArticlePreviewAnnotation } from '@nest-article/editor'
import '@nest-article/editor/style.css'
import '@nest-article/markdown/style.css'
import { useSubmitLock } from '@nest-article/ui'

// 写文章是独立全屏流程：ssr 关闭（依赖 token），使用 editor 布局（无站头站脚）
// 登录守卫走 auth middleware：未登录原地弹登录框不跳页（authNoToken: 'stay'，掘金式），恢复失败回首页
definePageMeta({
  layout: 'editor',
  middleware: 'auth',
  authNoToken: 'stay'
})

const config = useRuntimeConfig()
const route = useRoute()
const { user } = useUser()
// 禁言期间保留编辑与草稿本地自动保存，但保存/发布/提交审核按钮置灰并展示原因与解除时间；服务端 604 最终兜底
const { isMuted, muteNotice } = useRestriction()
// 内容管理角色（admin/editor）：发文免审直发，按钮保持「发布/保存」；会员发布与修改走提交审核
const isContentManager = useContentManager()

// 编辑模式：带 ?id= 时载入已有文章。管理角色发布改为保存修改（后端 PUT /api/post/article）；
// 会员修改走审核提交（已发布文章的 PUT 改内容会被服务端 403 拒绝）
const editId = ref('')

// ---------- 编辑内容 ----------
const title = ref('')
const content = ref('')
const topTip = ref('')
// 编辑模式载入的文章发布状态（新建模式为 ''）：标记「修改已发布文章」的审核说明
const editStatus = ref('')
// 编辑模式载入的文章发布时间（预览元信息与详情页/管理端同口径；新建或未发布为空，由预览组件按打开时刻定格）
const articlePublishTime = ref('')
// 编辑模式载入的定时发布时间：非空即文章处于「待发布（定时）」（内容已过审、等待到点，服务端锁定内容编辑）
const articleScheduledTime = ref('')
const scheduleLocked = computed(() => !!editId.value && isArticleScheduled({ publishStatus: editStatus.value, scheduledPublishTime: articleScheduledTime.value }))
const scheduleTimeText = computed(() => (articleScheduledTime.value ? dayjs(articleScheduledTime.value).format('YYYY-MM-DD HH:mm') : ''))

// ---------- 审核状态（会员编辑已有文章）：最近一次提交决定锁定编辑 / 载入未通过的修改稿 ----------
const latestAudit = ref<ArticleAuditLatest | null>(null)
// 审核中锁定内容编辑：服务端对审核中的文章拒绝改内容，页面顶部给撤回入口
const auditLocked = computed(() => latestAudit.value?.status === AuditRecordStatusEnum.PENDING)
// 内容锁定态（审核中 / 定时发布中）：标题与编辑器只读、跳过本地草稿自动保存、不可提交——
// 两种状态下服务端都拒绝改内容，前端一并锁掉，防载入/切态时序缝隙里的等值/半程快照
const contentLocked = computed(() => auditLocked.value || scheduleLocked.value)
// 未通过原因：草稿/首次发布未通过与已发布文章的修改未通过都在顶部展示
const auditRejectReason = computed(() =>
  latestAudit.value?.status === AuditRecordStatusEnum.REJECTED ? (latestAudit.value.reviewRemark || '').trim() : ''
)
// 审核未通过（含只有批注没有总体理由的情况）
const isAuditRejected = computed(() => latestAudit.value?.status === AuditRecordStatusEnum.REJECTED)
// 作者只拿到审核人确认「要求修改」的批注；仅未通过时有值
const auditFeedbackAnnotations = computed(() =>
  latestAudit.value?.status === AuditRecordStatusEnum.REJECTED ? latestAudit.value.feedbackAnnotations || [] : []
)
const auditRejectBannerText = computed(() => {
  const reason = auditRejectReason.value
  const count = auditFeedbackAnnotations.value.length
  return `上次提交未通过${reason ? `：${reason}` : ''}${count ? `，审核人有 ${count} 条修改批注` : ''}（修改后可重新提交）`
})

// 标题上限 35 字：超限截断并轻提示；中文输入法组合期间先放行，合成结束统一校正
const TITLE_MAX = 35
let titleComposing = false
const clampTitle = () => {
  if (title.value.length <= TITLE_MAX) {
    return
  }
  title.value = title.value.slice(0, TITLE_MAX)
  showToast(`标题最多 ${TITLE_MAX} 个字`, 'warning')
}
const onTitleInput = () => {
  topTip.value = ''
  if (!titleComposing) {
    clampTitle()
  }
}
const onTitleCompositionStart = () => {
  titleComposing = true
}
const onTitleCompositionEnd = () => {
  titleComposing = false
  clampTitle()
}

let topTipTimer: ReturnType<typeof setTimeout> | null = null
const setTopTip = (message: string) => {
  topTip.value = message
  if (topTipTimer) {
    clearTimeout(topTipTimer)
  }
  topTipTimer = setTimeout(() => (topTip.value = ''), 3000)
}

// ---------- 图片上传回调（工具栏按钮 + 粘贴共用）：跨裁剪弹窗/上传/文件地址补全三域，留在页面编排 ----------
const { uploadImage } = useUpload()

// 先校验类型/大小，再弹裁剪框（自由比例，取消则静默放弃），成功返回 markdown 可用的绝对地址；
// 失败/取消以 reject 收场，共享组件据此保证不插入残缺内容
const handleUploadImage = (file: File): Promise<string> => {
  if (!/^image\//.test(file.type)) {
    setTopTip('请选择图片文件')
    return Promise.reject(new Error('invalid-image'))
  }
  if (file.size > 5 * 1024 * 1024) {
    showToast('图片不能超过 5MB', 'error')
    return Promise.reject(new Error('oversize-image'))
  }
  return cropImage(file, { title: '裁剪图片' })
    .then((cropped) => uploadImage(cropped, 'article/content'))
    .then((url) => {
      if (!url) {
        setTopTip('图片上传失败')
        return Promise.reject(new Error('upload-empty'))
      }
      // 用绝对地址返回，保证编辑器预览与文章详情页都能直接显示
      return toCoverUrl(config.public.apiBase, url)
    })
    .catch((error: any) => {
      if (error?.message !== 'cancel') {
        setTopTip(error?.message || '图片上传失败')
      }
      return Promise.reject(error)
    })
}

// 拖入 .md：正文已由共享编辑器按光标插入（front matter 已剥离），这里只用其 title 回填空标题
const handleMarkdownImport = ({ title: importedTitle, fileName }: { title: string; fileName: string }) => {
  if (importedTitle && !title.value.trim()) {
    title.value = importedTitle.slice(0, TITLE_MAX)
    showToast(`已导入 ${fileName}，并从文件解析标题`, 'success')
    return
  }
  showToast(`已导入 ${fileName}`, 'success')
}

// ---------- 草稿箱（localStorage 自动保存） ----------
// 内容锁定（审核中 / 定时发布中）：跳过本地草稿自动保存（标题与正文输入已只读，防载入/切态时序缝隙里的等值/半程快照）
const draft = useDraftBox({ title, content, editId, skipSave: () => contentLocked.value })

// 草稿箱载入另一份草稿：发布设置（专栏/简介/封面）跟着回到初始态，不沿用上一篇的
const onLoadDraft = (item: DraftItem) => {
  draft.loadDraft(item)
  publish.resetPublishForm()
}

// 删除草稿先确认（与创作者中心删除本地草稿同口径）：删除图标紧挨着行点击区，误触不该直接丢掉整份草稿
const onRemoveDraft = async (item: DraftItem) => {
  const ok = await confirmAction({
    title: '删除草稿',
    message: `确定删除草稿「${item.title || '无标题'}」吗？删除后不可恢复。`,
    confirmText: '删除',
    danger: true
  })
  if (!ok) {
    return
  }
  draft.removeDraft(item)
}

// 编辑模式恢复横幅：载入线上文章后若存在该文章的本地快照则提示恢复/丢弃；
// 用户一旦开始修改内容（偏离载入时的指纹）自动收起，不干扰正常编辑
const editDraftItem = computed(() => draft.currentEditDraft)
const restorePending = ref(false)
const restoreFingerprint = ref('')

const formatDraftTime = (time: number) => dayjs(time).format('MM-DD HH:mm')

const restoreEditDraft = () => {
  const item = draft.currentEditDraft
  if (!item) {
    return
  }
  title.value = item.title
  content.value = item.content
  draft.markSavedBaseline()
  restorePending.value = false
  setTopTip('已恢复本地未保存的修改')
}

const discardEditDraft = () => {
  const item = draft.currentEditDraft
  if (item) {
    draft.removeDraft(item)
  }
  draft.markSavedBaseline()
  restorePending.value = false
  setTopTip('已丢弃本地修改快照')
}

// 用户开始编辑后收起恢复横幅（载入赋值与指纹一致不触发；快照由自动保存持续更新，无需提示）
watch([title, content], () => {
  if (restorePending.value && `${title.value}\u0000${content.value}` !== restoreFingerprint.value) {
    restorePending.value = false
  }
})

// ---------- 离开守卫：有未保存改动时拦截关闭页签与站内路由跳转 ----------
let skipLeaveGuard = false

const onBeforeUnload = (event: BeforeUnloadEvent) => {
  if (skipLeaveGuard || !draft.hasUnsavedChanges) {
    return
  }
  // 同步补存一次，避免关闭/刷新时卸载取消防抖、丢掉最后一段输入
  draft.saveCurrentDraft()
  event.preventDefault()
  event.returnValue = ''
}

onBeforeRouteLeave(async () => {
  if (skipLeaveGuard || !draft.hasUnsavedChanges) {
    return true
  }
  const leave = await confirmAction({
    title: '离开编辑页',
    message: editId.value ? '当前修改尚未保存发布，确定要离开吗？' : '当前内容尚未保存，确定要离开吗？',
    confirmText: '离开',
    danger: true
  })
  // 确认离开后补存草稿：卸载时会取消防抖计时器，不补存会丢掉最后 ≤800ms 的输入
  if (leave) {
    draft.saveCurrentDraft()
  }
  return leave
})

// ---------- 发布弹窗（校验/专栏/封面/提交） ----------
const publish = usePublish({
  title,
  content,
  editId,
  editStatus,
  editPublishTime: articlePublishTime,
  // 内容锁定态（审核中 / 定时发布中）不可提交：弹窗内兜底拦截，页面顶栏另按两种状态给出各自提示
  auditLocked: contentLocked,
  setTopTip,
  clearCurrentDraft: draft.clearCurrentDraft,
  onPublished: () => {
    skipLeaveGuard = true
    draft.cancelPendingSave()
  }
})

// 顶栏主按钮：会员是「提交审核/提交修改」，切到定时后为「定时发布」；管理角色保持「发布/保存」
const publishTopLabel = computed(() => {
  if (!isContentManager.value) {
    if (publish.useSchedule) {
      return '定时发布'
    }
    return editId.value ? '提交修改' : '提交审核'
  }
  return editId.value ? '保存' : '发布'
})

type PublishChoice = 'immediate' | 'scheduled'
// 顶栏发布方式菜单（只有可定时的会员首发文章才渲染拆分箭头）：主按钮直接打开发布弹窗，菜单项选定方式后也直接打开
const publishModeMenuOpen = ref(false)
const publishSplitRef = ref<HTMLElement | null>(null)

const onPublishOutsideClick = (event: MouseEvent) => {
  if (publishModeMenuOpen.value && publishSplitRef.value && !publishSplitRef.value.contains(event.target as Node)) {
    publishModeMenuOpen.value = false
  }
}

// 内容锁定（定时发布中 / 审核中）：按钮仍可点，给出明确提示（取消定时 / 撤回入口在顶部横幅）
// mode 仅在箭头菜单选择时传入：立即发布直接保持默认；定时发布补上默认时间（明天 09:00），避免空值提交
const openPublish = (mode?: PublishChoice) => {
  publishModeMenuOpen.value = false
  if (isMuted.value) {
    setTopTip(muteNotice.value)
    return
  }
  if (scheduleLocked.value) {
    setTopTip('定时发布中，暂不可编辑，请先取消定时发布')
    return
  }
  if (auditLocked.value) {
    setTopTip('审核中，暂不可编辑，请先撤回审核')
    return
  }
  if (mode) {
    publish.publishForm.publishMode = mode
    if (mode === 'scheduled') {
      publish.initScheduleTime()
    }
  }
  publish.openPublish()
}

// ---------- 审核状态载入与撤回：会员编辑已有文章时决定能否编辑、是否载入未通过的修改稿 ----------
const { fetchLatestAudit, withdrawArticleAudit, cancelArticleSchedule } = useArticleManage()
// 撤回审核的提交锁：点击的同一时刻同步上锁（确认框打开期间重复点击被锁忽略，此时按钮不显示 loading），
// 用户确认后到撤回请求及其后的文章重载全部结束才解锁，期间按钮「撤回中…」并禁用
const { busy: withdrawBusy, run: runWithdraw } = useSubmitLock()
// 确认框打开期间：锁已上，但不把锁当成 loading 展示
const withdrawConfirming = ref(false)
const withdrawingAudit = computed(() => withdrawBusy.value && !withdrawConfirming.value)
// 取消定时的提交锁：与撤回审核同一口径（确认框打开期间不显示 loading，确认后到请求与文章重载结束才解锁）
const { busy: cancelScheduleBusy, run: runCancelSchedule } = useSubmitLock()
const cancelScheduleConfirming = ref(false)
const cancellingSchedule = computed(() => cancelScheduleBusy.value && !cancelScheduleConfirming.value)

// 我的最近一次审核记录：从未提交为 null；接口失败按无记录处理（提交时服务端仍会校验并给出明确错误）
const loadLatestAudit = async () => {
  if (!editId.value) {
    latestAudit.value = null
    return
  }
  try {
    latestAudit.value = await fetchLatestAudit(editId.value)
  } catch {
    latestAudit.value = null
  }
}

// 修改稿与线上内容是否有差异：无差异时服务端也拒绝提交（内容没有变化），不覆盖编辑器里的线上内容
const isRevisionDraftChanged = (latest: ArticleAuditLatest, model: Article) =>
  latest.title !== (model.title || '') ||
  latest.content !== (model.content || '') ||
  (latest.desc || '') !== (model.desc || '') ||
  (latest.cover || '') !== (model.cover || '')

// 未通过/已撤回的修改稿：把那份稿子载回编辑器（正文与线上不同才有意义），供作者在失败内容上继续改
const applyRevisionDraft = (latest: ArticleAuditLatest) => {
  title.value = latest.title || ''
  content.value = latest.content || ''
  publish.publishForm.cover = latest.cover || ''
  publish.publishForm.desc = latest.desc || ''
}

// 撤回入口：锁在点击的同一时刻上，撤回过程见 doWithdrawAudit
const withdrawAudit = () => runWithdraw(doWithdrawAudit)

// 撤回待审核的提交：首次发布回草稿（曾发布过回已下架），修改稿线上旧版不动；撤回后重新载入文章与审核状态
const doWithdrawAudit = async () => {
  const latest = latestAudit.value
  if (!latest) {
    return
  }
  withdrawConfirming.value = true
  const ok = await confirmAction({
    title: '撤回审核',
    message:
      editStatus.value === '2'
        ? '撤回后本次修改作废，可以重新编辑；线上仍展示原内容。确定撤回吗？'
        : '撤回后本次提交作废，文章回到可编辑状态。确定撤回吗？',
    confirmText: '撤回',
    danger: true
  })
  withdrawConfirming.value = false
  if (!ok) {
    return
  }
  try {
    await withdrawArticleAudit(latest.id)
    showToast('已撤回审核，可以继续编辑', 'success')
    await loadArticle(editId.value)
  } catch (error: any) {
    showToast(error?.message || '撤回失败，请稍后重试', 'error')
  }
}

// 取消定时入口：锁在点击的同一时刻上，取消过程见 doCancelSchedule
const cancelSchedule = () => runCancelSchedule(doCancelSchedule)

// 取消定时发布：文章回草稿（审核状态回到未提交），之后可继续编辑并重新提交审核；重新载入文章以解除锁定
const doCancelSchedule = async () => {
  if (!editId.value) {
    return
  }
  cancelScheduleConfirming.value = true
  const ok = await confirmAction({
    title: '取消定时发布',
    message: '取消后文章回到草稿箱，需要重新提交审核才能发布。确定取消吗？',
    confirmText: '取消定时',
    danger: true
  })
  cancelScheduleConfirming.value = false
  if (!ok) {
    return
  }
  try {
    await cancelArticleSchedule({ id: Number(editId.value) })
    showToast('已取消定时，可以继续编辑', 'success')
    await loadArticle(editId.value)
  } catch (error: any) {
    showToast(error?.message || '取消失败，请稍后重试', 'error')
  }
}

// 顶栏文章类型下拉：选项走字典（拉取失败按空字典兜底，已选值仍原样提交）；
// 登录后才拉取，避免未登录落地页的字典 401 再触发一次登录弹窗
const sourceOptions = useDict('post_article_source', { enabled: computed(() => !!user.value) })
const sourceSelectOptions = computed(() =>
  sourceOptions.value.map((item) => ({ value: item.dictValue, label: item.dictLabel }))
)

// ---------- 发布前预览（遮罩版式/ESC/锁滚动/定格时间在共享 ArticlePreview 内，本页只备展示数据） ----------
const previewOpen = ref(false)
// 审核中锁定编辑时，预览必须展示审核记录里的提交快照（与管理端审核预览同一份数据）；
// 修改已发布文章时线上文章行仍是旧版，不能拿它或当前表单值当预览内容
const previewSnapshot = computed(() => (auditLocked.value ? latestAudit.value : null))
const auditPreviewing = computed(() => !!previewSnapshot.value)
const previewTitle = computed(() => previewSnapshot.value?.title || title.value)
const previewContent = computed(() => previewSnapshot.value?.content ?? content.value)
const previewCoverUrl = computed(() =>
  toCoverUrl(config.public.apiBase, (previewSnapshot.value ? previewSnapshot.value.cover : publish.publishForm.cover) || '')
)
// 定时发布中的文章没有发布时间：预览展示定时时间
const previewPublishTime = computed(() =>
  previewSnapshot.value ? '' : scheduleLocked.value ? scheduleTimeText.value : articlePublishTime.value
)
const previewFlagText = computed(() => (previewSnapshot.value ? '审核预览 · 提交审核的版本' : '预览 · 发布后的效果'))
// 专栏名口径与管理端审核预览一致：审核中按提交快照的专栏归属，未归属/找不到时给明确占位
const subjectTitleOf = (subjectId?: number | string | null) => {
  const id = Number(subjectId) || 0
  if (!id) return '未归类'
  return publish.subjects.find((s) => Number(s.id) === id)?.title || `专栏 #${id}`
}
const previewSubjectTitle = computed(() =>
  subjectTitleOf(previewSnapshot.value ? previewSnapshot.value.subjectId : publish.publishForm.subjectId)
)
// 作者卡片入参（头像补全为绝对地址，空间链接走前台路由）
const previewAuthor = computed(() => ({
  userId: user.value?.userId,
  nickName: user.value?.nickName || user.value?.userName || '佚名',
  avatar: user.value?.avatar || ''
}))
const previewAuthorAvatar = computed(() => toCoverUrl(config.public.apiBase, previewAuthor.value.avatar))
const previewAuthorHref = computed(() => (previewAuthor.value.userId ? `/user/space?id=${previewAuthor.value.userId}` : ''))
const { stats: previewStats, load: loadPreviewStats } = usePreviewStats()

// ---------- 作者侧审核批注预览（审批后只读）：打开时定格为被驳回的那份提交快照 ----------
const feedbackPreviewOpen = ref(false)
const feedbackPreview = ref<ArticleAuditLatest | null>(null)
const feedbackCoverUrl = computed(() => toCoverUrl(config.public.apiBase, feedbackPreview.value?.cover || ''))
const feedbackPreviewAnnotations = computed<ArticlePreviewAnnotation[]>(() => {
  const latest = feedbackPreview.value
  if (!latest || latest.status !== AuditRecordStatusEnum.REJECTED) return []
  return (latest.feedbackAnnotations || []).map((item, index) => ({
    id: index,
    quote: item.excerpt,
    label: item.label,
    note: item.note,
    tone: 'danger' as const,
    statusText: '要求修改'
  }))
})

const openAuditFeedback = () => {
  const latest = latestAudit.value
  if (!latest || latest.status !== AuditRecordStatusEnum.REJECTED) return
  feedbackPreview.value = latest
  feedbackPreviewOpen.value = true
}

// 审核预览隐藏作者卡（与管理端审核预览一致），无需拉作者统计；普通预览的统计由 usePreviewStats 加载
const openPreview = () => {
  previewOpen.value = true
  if (!previewSnapshot.value) {
    void loadPreviewStats(previewAuthor.value.userId)
  }
}

// ---------- 初始化：登录守卫已由 auth middleware 先行（未登录会原地弹登录框、token 失效已回首页） ----------
// 是否已初始化过：会话过期（接口 401 清空登录态）后原地重登同样会让 user 从空变为有，那种情况不能重跑
// initEditor——编辑模式会重新拉线上文章，把正在编辑的内容覆盖回服务端版本
let editorInitialized = false

const initEditor = () => {
  editorInitialized = true
  if (route.query.id) {
    editId.value = String(route.query.id)
    loadArticle(editId.value)
  } else {
    // 新建模式：清掉编辑模式的审核状态，避免会话内切换（编辑→新建）残留横幅
    editStatus.value = ''
    articlePublishTime.value = ''
    articleScheduledTime.value = ''
    latestAudit.value = null
    draft.loadDrafts()
    // 管理页本地草稿「编辑」直达：按 draft id 载入对应草稿
    const draftId = String(route.query.draft || '')
    if (draftId) {
      const item = draft.myDrafts.find((d) => d.id === draftId)
      if (item) {
        draft.loadDraft(item)
      }
    } else if (route.query.drafts) {
      // 头部创作者中心「草稿箱」入口直达：带 ?drafts=1 时载入后自动展开面板
      draft.open = true
    }
  }
}

onMounted(() => {
  // 未登录时 middleware 已原地弹登录框，这里不初始化，等登录成功由下方 watch 续起
  if (user.value) {
    initEditor()
  }
  // 页面级快捷键：Ctrl/Cmd+S 手动存草稿（仅新建模式生效）；预览 ESC 关闭在遮罩组件内
  document.addEventListener('keydown', handlePageKeydown)
  document.addEventListener('click', onPublishOutsideClick)
  window.addEventListener('beforeunload', onBeforeUnload)
})

const handlePageKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && publishModeMenuOpen.value) {
    publishModeMenuOpen.value = false
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    draft.saveCurrentDraft()
  }
}

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handlePageKeydown)
  document.removeEventListener('click', onPublishOutsideClick)
  window.removeEventListener('beforeunload', onBeforeUnload)
})

// 弹窗登录成功 → user state 填充 → 触发初始化。
// 已初始化过（会话过期后原地重登）：只补存一次本地快照——无登录态期间自动保存被跳过，这段时间的输入还没落盘
watch(user, (val, old) => {
  if (!val || old) {
    return
  }
  if (editorInitialized) {
    draft.saveCurrentDraft()
    return
  }
  initEditor()
})

// 编辑模式预填：guest detail 对作者本人放行任意发布状态（草稿/待发布/已发布/已下架），
// 带 token 才能拿到非公开文章；（useArticleManage 只有列表/上下架/删除接口，无单篇详情，语义不吻合故保留 apiFetch<Article> 直调）
const loadArticle = async (id: string) => {
  try {
    const res = await apiFetch<Article>('/api/post/article/guest/detail', {
      query: { id }
    })
    const model = res.data
    if (!model) {
      throw new Error(res.msg || '文章不存在或已下架')
    }
    // 归属校验：非作者本人前端直接拦截，避免编辑完点保存才被后端 403 拒绝
    const ownerId = model.userId ?? model.userInfo?.userId
    if (ownerId && user.value?.userId !== ownerId) {
      title.value = ''
      content.value = ''
      editId.value = ''
      editStatus.value = ''
      articlePublishTime.value = ''
      articleScheduledTime.value = ''
      latestAudit.value = null
      skipLeaveGuard = true
      draft.cancelPendingSave()
      showToast('无权编辑此文章', 'error')
      return navigateTo({ path: '/article/detail', query: { id } })
    }
    title.value = model.title || ''
    content.value = model.content || ''
    editStatus.value = model.publishStatus || ''
    articlePublishTime.value = model.publishTime ? dayjs(model.publishTime).format('YYYY-MM-DD HH:mm') : ''
    // 定时发布时间非空即「待发布（定时）」：内容已过审、等待到点，顶部横幅锁定编辑并给取消入口
    articleScheduledTime.value = model.scheduledPublishTime || ''
    publish.publishForm.subjectId = model.subjectId ? String(model.subjectId) : ''
    publish.publishForm.gameId = model.gameId ? String(model.gameId) : ''
    publish.publishForm.cover = model.cover || ''
    publish.publishForm.desc = model.desc || ''
    publish.publishForm.source = model.source || '0'
    // 预览要展示专栏名：进编辑页就补拉自己的专栏（不打开发布弹窗也能拿到名称）
    if (!publish.subjects.length && !publish.subjectsLoading) {
      void publish.fetchSubjects()
    }
    // 审核状态：待审核时锁定内容编辑（顶部给撤回入口）；未通过/已撤回的修改稿与线上不同时载回编辑器
    await loadLatestAudit()
    const latest = latestAudit.value
    if (
      latest &&
      (latest.status === AuditRecordStatusEnum.REJECTED || latest.status === AuditRecordStatusEnum.WITHDRAWN) &&
      latest.kind === AuditRecordKindEnum.REVISION &&
      isRevisionDraftChanged(latest, model)
    ) {
      applyRevisionDraft(latest)
    }
    // 载入完成记录基线（防载入动作本身产生等值快照），有本地快照则亮出恢复横幅
    draft.markSavedBaseline()
    restoreFingerprint.value = `${title.value}\u0000${content.value}`
    restorePending.value = !!draft.currentEditDraft
  } catch (error: any) {
    skipLeaveGuard = true
    setTopTip(error?.message || '文章加载失败')
    return navigateTo('/')
  }
}
</script>

<style lang="less" scoped>
.editor-page {
  height: 100vh;
  display: flex;
  flex-direction: column;
  background-color: var(--color-bg);
}

// ---------- 顶栏 ----------
.editor-topbar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 16px;
  height: 60px;
  padding: 0 20px;
  background-color: var(--color-surface);
  border-bottom: 1px solid var(--color-border-light);

  .editor-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;

    .brand-logo {
      width: 28px;
      height: 28px;
      border-radius: var(--radius-sm);
      background-image: var(--gradient-brand);
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .brand-name {
      font-size: 16px;
      font-weight: 600;
      color: var(--color-text-1);
      white-space: nowrap;
    }
  }

  .title-input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: none;
    background-color: transparent;
    font-size: 22px;
    font-weight: 600;
    color: var(--color-text-1);

    &::placeholder {
      color: var(--color-text-3);
    }
  }

  // 标题左侧的文章类型下拉：比放标题右侧更显眼，窄屏保持可见
  .type-select {
    flex-shrink: 0;
    width: 88px;
  }

  .save-hint {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--color-text-3);
    white-space: nowrap;
  }

  .publish-btn {
    flex-shrink: 0;
    padding: 6px 20px;
    border: 0;
    border-radius: var(--radius-sm);
    background-color: var(--color-primary);
    font-size: 13px;
    color: #fff;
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

  // 发布方式拆分按钮（仅可定时的会员首发文章）：主按钮 + 箭头共用一个主色块，菜单朝下展开
  .publish-split {
    flex-shrink: 0;
    position: relative;
    display: inline-flex;

    .publish-main {
      border-top-right-radius: 0;
      border-bottom-right-radius: 0;
    }

    .publish-toggle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 6px 8px;
      border-left: 1px solid rgba(255, 255, 255, 0.35);
      border-top-left-radius: 0;
      border-bottom-left-radius: 0;

      svg {
        display: block;
        transition: transform 0.2s ease;
      }
    }

    &.open .publish-toggle svg {
      transform: rotate(180deg);
    }

    .publish-menu {
      position: absolute;
      top: calc(100% + 6px);
      right: 0;
      z-index: 100;
      min-width: 100%;
      width: max-content;
      margin: 0;
      padding: 4px;
      list-style: none;
      background-color: var(--color-surface);
      border: 1px solid var(--color-border-light);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-2);
    }

    .publish-option {
      display: block;
      width: 100%;
      padding: 6px 12px;
      border: 0;
      border-radius: var(--radius-sm);
      background-color: transparent;
      font-size: 13px;
      color: var(--color-text-2);
      text-align: left;
      white-space: nowrap;
      cursor: pointer;
      transition:
        background-color 0.15s ease,
        color 0.15s ease;

      &:hover {
        background-color: var(--color-bg);
        color: var(--color-text-1);
      }

      &.active {
        background-color: var(--color-primary-light);
        color: var(--color-primary);
        font-weight: 500;
      }
    }
  }

  .preview-btn {
    flex-shrink: 0;
    padding: 6px 16px;
    border: 1px solid var(--color-border-light);
    border-radius: var(--radius-sm);
    background-color: transparent;
    font-size: 13px;
    color: var(--color-text-2);
    cursor: pointer;
    transition:
      color 0.2s ease,
      border-color 0.2s ease;

    &:hover:not(:disabled) {
      color: var(--color-primary);
      border-color: var(--color-primary);
    }

    &:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  }
}

.top-tip {
  padding: 6px 20px;
  font-size: 12px;
  color: #d1242f;
  background-color: var(--color-surface);
}

// 编辑模式本地快照恢复横幅
.restore-banner {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 20px;
  background-color: var(--color-surface);
  border-bottom: 1px solid var(--color-border-light);
  font-size: 12px;
  color: var(--color-text-2);

  .restore-text {
    flex: 1;
    min-width: 0;
  }

  .restore-btn {
    flex-shrink: 0;
    padding: 3px 12px;
    border: 1px solid var(--color-border-light);
    border-radius: var(--radius-sm);
    background-color: transparent;
    font-size: 12px;
    color: var(--color-text-1);
    cursor: pointer;
    transition: opacity 0.2s ease;

    &:hover {
      opacity: 0.8;
    }

    &.primary {
      background-color: var(--color-primary);
      border-color: var(--color-primary);
      color: #fff;
    }
  }
}

// 审核状态横幅（会员编辑已有文章）：沿用恢复横幅的版式，只换配色——审核中警示色、未通过错误色
.audit-banner {
  background-color: rgba(230, 132, 41, 0.1);

  .audit-text {
    flex: 1;
    min-width: 0;
    font-size: 12px;
    line-height: 18px;
    color: #ad6800;
  }

  &.is-reject {
    background-color: rgba(209, 36, 47, 0.06);

    .audit-text {
      color: #d1242f;
    }

    .audit-feedback-btn {
      border-color: rgba(209, 36, 47, 0.35);
      background-color: #fff;
      color: #d1242f;
      font-weight: 600;

      &:hover {
        opacity: 1;
        background-color: rgba(209, 36, 47, 0.08);
      }
    }
  }
}

.audit-banner.is-muted {
  background-color: rgba(209, 36, 47, 0.08);
  border-bottom-color: rgba(209, 36, 47, 0.2);
}

// ---------- 编辑区容器（共享编辑器内部自带工具栏/预览/状态栏样式） ----------
.editor-surface {
  flex: 1;
  min-height: 0;
}

// 草稿提示并入共享编辑器状态栏（插槽内容在页面作用域，可被页面样式覆盖对齐）
.status-hint {
  margin-left: auto;
}

@media (max-width: 640px) {
  .editor-topbar .title-input {
    font-size: 17px;
  }

  .editor-topbar .save-hint {
    display: none;
  }
}
</style>
