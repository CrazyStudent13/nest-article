// 发布弹窗逻辑：专栏拉取（走 useSubject /my/list，只拉自己的专栏；发布前必有登录态——
// 使用方 editor/new.vue 挂 auth middleware，且服务端文章创建会校验专栏归属）/封面 16:9 裁剪上传（复用 useImageCrop+useUpload）/
// 发布校验与提示/提交。会员（非内容管理角色）的发布与修改一律走审核提交 POST /api/post/article/audit/submit：
// 提交后不公开，弹窗与按钮文案改为「提交审核/提交修改」并注明通过后才会公开；管理角色（roles 含 admin/editor）
// 保留原逻辑：POST/PUT /api/post/article 直接生效。管理角色的文章端点仍用 apiFetch<{ id: number }> 直调——
// useArticleManage 的 updateArticle 签名（PUT+publishStatus 必填）与本页 POST/PUT 共用体不吻合，URL 与 body 逐字保留。
// 状态经 reactive 返回（PublishStore）：PublishModal 组件以单一 store prop + v-model 显隐对接，
// 页面只做 openPublish 触发与编辑模式预填；生命周期仍随页面挂载（刻意不用 useState，避免跨导航残留发布态）。
import dayjs from 'dayjs'
import type { Ref } from 'vue'
import { stripMarkdownFrontMatter } from '@nest-article/markdown'
import type { Game, Subject, SubmitArticleAuditPayload } from '@nest-article/shared'
import { useSubmitLock } from '@nest-article/ui'
import { defaultScheduleInput, scheduleInputToIso, validateScheduleInput } from './useArticleSchedule'

const AUTO_DESC_MAX = 100

/** 发布方式：审核通过后立即发布 / 定时发布（仅会员的首发文章可选） */
type PublishMode = 'immediate' | 'scheduled'

// 按字素簇截断（Intl.Segmenter 可用时）：emoji 组合序列、合成字符等多码点单元不再被劈断；
// 环境不支持时回落按 Unicode 码点截断（与原口径一致）
const truncateByGrapheme = (text: string, max: number): string => {
  if (!text) {
    return ''
  }
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    let result = ''
    let count = 0
    for (const segment of segmenter.segment(text)) {
      if (count >= max) {
        break
      }
      result += segment.segment
      count += 1
    }
    return result
  }
  return Array.from(text).slice(0, max).join('')
}

/**
 * 由正文生成默认简介（纯文本前 100 字）：
 * - 先剥 YAML front matter 与围栏代码块，再剥 HTML 注释（如 Hexo 的 `<!-- more -->` 摘要标记）；
 *   畸形的未闭合注释字面（如 `<!-- more` 缺右闭合）闭合式规则剥不掉，会残留在简介里，单独再剥一层
 *   （只清 `<!` 开头的单行字面，正文里成对的书名号/小于号不受影响）；
 * - 图片、链接、标题/强调/表格等 Markdown 记号按纯文本口径弱化；
 * - 截断按字素簇走（truncateByGrapheme），emoji 等多码点序列不劈断。
 */
export const extractAutoDesc = (content: string): string => {
  const plain = stripMarkdownFrontMatter(content || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    // 畸形注释残片：`<!-- more`（缺 `-->`）、`<! more` 等以 `<!` 开头的未闭合标记，连同同行剩余内容剥成空格
    .replace(/<!-?[^>\n]*>?/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*`~\-|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return truncateByGrapheme(plain, AUTO_DESC_MAX)
}

interface PublishOptions {
  title: Ref<string>
  content: Ref<string>
  editId: Ref<string>
  // 编辑模式载入的文章发布状态（新建模式为 ''）：区分「修改已发布文章」与首次提交的审核说明
  editStatus: Ref<string>
  // 编辑模式载入的文章发布时间（新建或从未发布为空）：只有从未发布过的文章才允许定时发布
  editPublishTime: Ref<string>
  // 审核中锁定内容编辑（页面顶部有撤回入口）：提交前再兜底拦一次，防弹窗残留状态绕过
  auditLocked: Ref<boolean>
  // 打开弹窗前的标题/内容校验走页面顶部红条（3s 自动消失）
  setTopTip: (message: string) => void
  // 发布成功后清除当前本地草稿（来自 useDraftBox）
  clearCurrentDraft: () => void
  // 发布成功后通知页面放行路由离开守卫
  onPublished?: () => void
}

export const usePublish = (options: PublishOptions) => {
  const { title, content, editId, editStatus, editPublishTime, auditLocked, setTopTip, clearCurrentDraft, onPublished } = options
  const config = useRuntimeConfig()
  const { uploadImage } = useUpload()
  const { submitArticleAudit } = useArticleManage()

  // 会员/管理角色分流：管理角色免审直发，会员提交审核（判定同服务端 isContentManager）
  const isContentManager = useContentManager()
  const isMember = computed(() => !isContentManager.value)
  // 修改已发布文章：线上仍是旧内容，审核说明要讲清「通过前对外仍展示原内容」
  const isRevision = computed(() => !!editId.value && editStatus.value === '2')

  const open = ref(false)
  // 提交锁：点击确认的同一时刻同步上锁（专栏校验等都在锁内），请求及其后的跳转结束才解锁；
  // 进行中重复点击被锁忽略。publishing 即确认按钮的禁用与「…中…」状态
  const { busy: publishing, run: runPublish } = useSubmitLock()
  const publishTip = ref('')
  const subjects = ref<Subject[]>([])
  const subjectsLoading = ref(false)
  const subjectsError = ref(false)
  // 游戏目录（guest 公开接口，全站正常状态游戏）：关联可选，加载失败不阻塞发布
  const games = ref<Game[]>([])
  const gamesLoading = ref(false)
  const gamesError = ref(false)
  const publishForm = reactive({
    subjectId: '',
    gameId: '',
    cover: '',
    desc: '',
    source: '0',
    publishMode: 'immediate' as PublishMode,
    // 站内日期时间选择器的值（YYYY-MM-DDTHH:mm，本机时区）；提交时转成带时区的 ISO 串
    scheduledPublishTime: ''
  })
  const coverUploading = ref(false)

  // 可选定时的条件：会员走审核的首发文章（新文章，或从未发布过的草稿/被驳回稿）。修改稿与已下架文章不支持定时
  // （已下架文章有发布时间）；管理角色免审直发，第一期不接定时（管理端直发定时的打通见第二期）
  const canSchedule = computed(() => isMember.value && !isRevision.value && !(!!editId.value && !!editPublishTime.value))
  // 本次提交是否定时发布
  const useSchedule = computed(() => canSchedule.value && publishForm.publishMode === 'scheduled')

  const coverPreview = computed(() => toCoverUrl(config.public.apiBase, publishForm.cover))

  // 弹窗标题 / 确认按钮文案：会员是提交审核语义，管理角色沿用发布与保存
  const publishTitle = computed(() => {
    if (!isMember.value) {
      return editId.value ? '编辑文章' : '发布文章'
    }
    return editId.value ? '提交修改' : '提交审核'
  })
  const confirmLabel = computed(() => {
    if (!isMember.value) {
      return editId.value ? '保存修改' : '确认发布'
    }
    if (useSchedule.value) {
      return '定时发布'
    }
    return editId.value ? '提交修改' : '提交审核'
  })
  const confirmBusyLabel = computed(() => {
    if (isMember.value) {
      return '提交中…'
    }
    return editId.value ? '保存中…' : '发布中…'
  })
  // 会员弹窗内的审核说明：修改已发布文章要注明通过前对外仍是原内容；定时发布要讲清「早于定时时间过审 → 到点发，晚于 → 立即发」
  const auditNotice = computed(() => {
    if (!isMember.value) {
      return ''
    }
    if (useSchedule.value) {
      return '提交后需审核通过；审核在定时时间之前通过则到点自动发布，晚于定时时间才通过则立即发布'
    }
    return isRevision.value ? '提交后需审核通过才会生效，通过前对外仍展示原内容' : '提交后需审核通过才会公开'
  })

  // 简介：取正文纯文本前 100 字作为默认摘要（注释/代码块等不进摘要，见 extractAutoDesc）
  const autoDesc = () => extractAutoDesc(content.value)

  const fetchSubjects = async () => {
    subjectsLoading.value = true
    subjectsError.value = false
    try {
      // /my/list 只回自己的专栏（含未发布）：guest 全站列表会把他人专栏混进下拉，选了会被服务端归属校验拒掉
      const { fetchSubjects: fetchMySubjects } = useSubject()
      const data = await fetchMySubjects({ pageNum: 1, pageSize: 50 })
      subjects.value = data.list || []
    } catch {
      // 拉取失败记录错误态，弹窗内提供重试入口，也允许继续发布（暂不归入专栏）
      subjects.value = []
      subjectsError.value = true
      showToast('专栏列表加载失败，可重试或暂不归入专栏', 'warning')
    } finally {
      subjectsLoading.value = false
    }
  }

  // 游戏目录：guest 全站列表（仅正常状态），任何作者都可关联，无归属校验（与专栏的 /my/list 口径不同）
  const fetchGames = async () => {
    gamesLoading.value = true
    gamesError.value = false
    try {
      const { fetchGuestGames } = useGame()
      const data = await fetchGuestGames({ pageNum: 1, pageSize: 200 })
      games.value = data.list || []
    } catch {
      // 拉取失败记录错误态，弹窗内提供重试入口；关联可选，不阻塞发布
      games.value = []
      gamesError.value = true
      showToast('游戏列表加载失败，可重试或暂不关联', 'warning')
    } finally {
      gamesLoading.value = false
    }
  }

  // 新建模式的发布设置只在首次打开发布弹窗时初始化；之后重开（取消、点遮罩回去改正文再发布）
  // 保留已选的专栏与手写的简介，简介仍是自动摘要时跟随正文更新。换草稿由页面调用 resetPublishForm
  let newFormInitialized = false
  let lastAutoDesc = ''

  const openPublish = () => {
    if (!title.value.trim()) {
      setTopTip('请先输入文章标题')
      return
    }
    if (!content.value.trim()) {
      setTopTip('请先输入文章内容')
      return
    }
    publishTip.value = ''
    // 编辑模式保留已预填的专栏/封面/简介
    if (!editId.value) {
      const nextAutoDesc = autoDesc()
      if (!newFormInitialized) {
        newFormInitialized = true
        publishForm.subjectId = ''
        publishForm.gameId = ''
        publishForm.desc = nextAutoDesc
      } else if (publishForm.desc === lastAutoDesc) {
        publishForm.desc = nextAutoDesc
      }
      lastAutoDesc = nextAutoDesc
    }
    open.value = true
    fetchSubjects()
    fetchGames()
  }

  // 新建模式换草稿：发布设置回到初始态，不沿用上一篇的专栏/简介/封面
  const resetPublishForm = () => {
    newFormInitialized = false
    lastAutoDesc = ''
    publishForm.subjectId = ''
    publishForm.gameId = ''
    publishForm.desc = ''
    publishForm.cover = ''
    publishForm.publishMode = 'immediate'
    publishForm.scheduledPublishTime = ''
    publishTip.value = ''
  }

  // 切到「定时发布」时给出默认时间（明天 09:00，恒在可选窗口内），避免空值直接提交
  const initScheduleTime = () => {
    if (!publishForm.scheduledPublishTime) {
      publishForm.scheduledPublishTime = defaultScheduleInput()
    }
  }

  // 悬浮移除封面（原为弹窗模板内联赋值 publishForm.cover = ''）
  const removeCover = () => {
    publishForm.cover = ''
  }

  // 封面文件处理（点击选择与拖拽上传共用）：校验类型/大小 → 16:9 裁剪 → 上传
  const handleCoverFile = async (file: File) => {
    if (coverUploading.value) {
      return
    }
    if (!/^image\//.test(file.type)) {
      publishTip.value = '请选择图片文件'
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('图片不能超过 5MB', 'error')
      return
    }
    // 封面按 16:9 裁剪后再上传，取消则静默结束
    let cropped: File
    try {
      cropped = await cropImage(file, { title: '裁剪封面', aspectRatio: 16 / 9 })
    } catch {
      return
    }
    coverUploading.value = true
    try {
      const url = await uploadImage(cropped, 'article/cover')
      publishForm.cover = url
      publishTip.value = ''
    } catch (error: any) {
      publishTip.value = error?.message || '封面上传失败'
    } finally {
      coverUploading.value = false
    }
  }

  const handleCoverChange = async (event: Event) => {
    const inputEl = event.target as HTMLInputElement
    const file = inputEl.files?.[0]
    inputEl.value = ''
    if (!file) {
      return
    }
    await handleCoverFile(file)
  }

  // 提交入口：锁在点击的同一时刻上（确认按钮「…中…」+ 禁用），直到校验、请求及其后的跳转全部结束才解锁；
  // 校验不通过时上锁与解锁落在同一个任务内，按钮不闪。提交过程见 doPublish
  const confirmPublish = () => runPublish(doPublish)

  const doPublish = async () => {
    // 专栏列表仍在加载时禁止提交，防止绕过必填专栏校验以未归类落库
    if (subjectsLoading.value) {
      return
    }
    // 有可选专栏时必须选择；列表为空时跳过后端会存为 0（未归类）
    if (subjects.value.length && !publishForm.subjectId) {
      publishTip.value = '请选择专栏'
      return
    }
    // 会员审核中的文章锁定内容：页面已拦截打开弹窗，这里兜底防弹窗残留状态绕过（服务端同样会 403）
    if (isMember.value && auditLocked.value) {
      publishTip.value = '审核中，暂不可编辑，请先撤回审核'
      return
    }
    // 定时发布：时间须在可选窗口内（8 小时后至 7 天内，与服务端同一常量）；转成带时区的 ISO 串，服务端按绝对时刻校验
    let scheduledAt = ''
    if (useSchedule.value) {
      const scheduleError = validateScheduleInput(publishForm.scheduledPublishTime)
      if (scheduleError) {
        publishTip.value = scheduleError
        return
      }
      scheduledAt = scheduleInputToIso(publishForm.scheduledPublishTime)
    }
    publishTip.value = ''
    // publishStatus 不再发送：服务端 DTO 已剥离该字段（BUG-6），发布状态由服务端 create() 写死、
    // 更新分支同样忽略该字段，发送等于死字段（上下架走 creator 文章管理，不在此处）
    const body: SubmitArticleAuditPayload & { id?: number; publishTime?: string } = {
      title: title.value.trim(),
      desc: publishForm.desc.trim() || undefined,
      content: content.value,
      cover: publishForm.cover || undefined,
      // 文章类型由用户自选（字典 post_article_source：原创/转载/翻译/整理），不再写死原创
      source: publishForm.source || '0'
    }
    if (publishForm.subjectId) {
      body.subjectId = Number(publishForm.subjectId)
    }
    // 游戏关联可选：选了传 id，未选/清空显式传 0（服务端对缺失字段跳过该列，不传 0 编辑时旧关联会残留）
    body.gameId = publishForm.gameId ? Number(publishForm.gameId) : 0
    try {
      // 会员：发布与修改一律走审核提交——已发布文章先调 PUT 改内容会被服务端 403 拒绝；
      // 新文章不带 articleId（服务端新建待发布文章），已有文章带 articleId（草稿/已下架更新后送审、已发布只存修改稿）。
      // 服务端的业务错误（限频、内容无变化、已有审核中提交等）经 error.message 原样展示在弹窗里
      if (isMember.value) {
        if (editId.value) {
          body.articleId = Number(editId.value)
        }
        // 定时发布：随提交冻结进审核记录，审核通过时尚未到点则文章转「待发布（定时）」
        if (scheduledAt) {
          body.scheduledPublishTime = scheduledAt
        }
        await submitArticleAudit(body)
        clearCurrentDraft()
        onPublished?.()
        open.value = false
        showToast(scheduledAt ? '已提交审核，通过后将在设定时间发布' : '已提交审核，通过后才会公开', 'success')
        return navigateTo('/creator/article')
      }
      // 管理角色：免审直发，保留原创建/更新逻辑；PUT 幂等携带 id，publishTime 不传则保留原发布时间
      if (editId.value) {
        body.id = Number(editId.value)
      } else {
        body.publishTime = dayjs().format('YYYY-MM-DD HH:mm:ss')
      }
      const res = await apiFetch<{ id: number }>('/api/post/article', {
        method: editId.value ? 'PUT' : 'POST',
        body
      })
      const newId = editId.value ? editId.value : res.data?.id
      // 发布成功后清掉对应本地草稿并放行离开守卫
      clearCurrentDraft()
      onPublished?.()
      open.value = false
      showToast(editId.value ? '保存成功' : '发布成功', 'success')
      return navigateTo({ path: '/article/detail', query: { id: String(newId) } })
    } catch (error: any) {
      publishTip.value = error?.message || (isMember.value ? '提交失败，请稍后重试' : '保存失败，请稍后重试')
    }
  }

  return reactive({
    open,
    publishing,
    publishTip,
    subjects,
    subjectsLoading,
    subjectsError,
    games,
    gamesLoading,
    gamesError,
    publishForm,
    coverUploading,
    coverPreview,
    isMember,
    isRevision,
    canSchedule,
    useSchedule,
    publishTitle,
    confirmLabel,
    confirmBusyLabel,
    auditNotice,
    initScheduleTime,
    fetchSubjects,
    fetchGames,
    openPublish,
    resetPublishForm,
    removeCover,
    handleCoverFile,
    handleCoverChange,
    confirmPublish
  })
}

export type PublishStore = ReturnType<typeof usePublish>
