<!-- 创作者中心文章管理行卡：纯文字行（状态徽标+标题 | meta | 操作按钮），区别于 C 端信息流卡片。
     状态与操作按文章审核状态机展示（交接文档模块 5 的状态表）：
     待提交审核（预览/编辑/提交审核/删除）、未通过审核（预览/编辑/重新提交）、审核中（预览提交稿/撤回）、
     修改审核中（预览提交稿/撤回，线上仍是旧内容）、
     已发布（标题新窗口打开文章详情，不再给预览按钮）、修改未通过（编辑/重新提交）、已下架（可重新上架）、
     待发布·定时（预览/修改时间/立即发布/取消定时：内容已过审并锁定，到点自动发布）；
     审核中锁定内容且不能删除；删除仅限草稿（含本地草稿），已发布/已下架只能下架。
     操作的进行中态由页面经 busyAction 传入（页面持有行级提交锁）：进行中本行操作按钮禁用、该动作显示「…中…」 -->
<template>
  <article class="article-row" :class="{ 'is-scheduled': isScheduled }">
    <div class="main">
      <div class="title-line">
        <span class="status-badge" :class="badge.cls">{{ badge.label }}</span>
        <NuxtLink
          v-if="canOpenPublishedDetail"
          class="title title-link"
          :to="{ path: '/article/detail', query: { id: String(article.id) } }"
          target="_blank"
          rel="noopener noreferrer"
          :title="rowTitle"
        >
          {{ article.title }}
        </NuxtLink>
        <h3 v-else class="title" :title="rowTitle">{{ article.title }}</h3>
      </div>
      <!-- 未通过原因 / 审核中提示：触屏设备无法 hover title，轻量小字保证桌面/移动端均可见 -->
      <p v-if="hint" class="audit-hint" :class="{ 'is-reject': !!rejectReason }">{{ hint }}</p>
      <div class="meta">
        <span v-if="subjectName">专栏：{{ subjectName }}</span>
        <span>{{ timeLabel }} {{ timeText }}</span>
        <template v-if="!local">
          <span>阅读 {{ article.readNum ?? 0 }}</span>
          <span>点赞 {{ article.likeNum ?? 0 }}</span>
          <span>评论 {{ article.commentNum ?? 0 }}</span>
        </template>
      </div>
    </div>

    <div class="side">
      <div class="actions">
        <button
          v-for="action in actionItems"
          :key="action.key"
          class="act-btn"
          :class="{ primary: action.primary, danger: action.danger }"
          type="button"
          :disabled="action.disabled"
          :title="action.title"
          @click="emitRowAction(action.key)"
        >
          {{ actionText(action) }}
        </button>
      </div>
      <!-- 定时提示单独放右栏底部：上方留给操作，下方与左侧 meta 同一行右对齐；窄屏时落到整行底部 -->
      <p v-if="scheduledHint" class="scheduled-hint">{{ scheduledHint }}</p>
    </div>
  </article>
</template>

<script setup lang="ts">
import { formatDateTime } from '@nest-article/utils'
import type { Article } from '@nest-article/shared'
import { isArticleScheduled } from '~/composables/content/useArticleSchedule'

// 状态徽标文案（展示层职责，取值契约见 shared 的 PublishStatusEnum/AuditStatusEnum：
// publishStatus：0 草稿 / 1 待发布 / 2 已发布 / 3 已下架；
// auditStatus：0 未提交 / 1 审核中 / 2 审核通过 / 3 审核拒绝）
const STATUS_MAP: Record<string, string> = {
  '0': '草稿',
  '1': '待发布',
  '2': '已发布',
  '3': '已下架'
}

/** 行动作名：页面侧的行级提交锁据此标记进行中的动作（修改时间只开弹窗，不占提交锁） */
export type CreatorRowAction = 'submit' | 'withdraw' | 'toggle' | 'remove' | 'publishNow' | 'cancelSchedule'

const props = defineProps<{
  article: Article
  subjectName?: string
  /** 本地草稿（浏览器 localStorage 自动保存，未落库）：可编辑/删除，无发布状态流转与互动数据 */
  local?: boolean
  /** 禁言重档生效中：禁止提交审核/重新上架/立即发布；下架、撤回、取消定时、删除等止损操作仍可点 */
  muted?: boolean
  /** 本行进行中的动作（用户确认后起、动作结束止）：本行操作按钮整体禁用，该动作显示「…中…」；
   *  空表示空闲，或确认框还开着（此时不上 loading） */
  busyAction?: CreatorRowAction | null
}>()

const emit = defineEmits<{
  (e: 'preview'): void
  (e: 'edit'): void
  (e: 'submit'): void
  (e: 'withdraw'): void
  (e: 'toggle'): void
  (e: 'remove'): void
  (e: 'reschedule'): void
  (e: 'publishNow'): void
  (e: 'cancelSchedule'): void
}>()

// 本行有动作进行中：操作按钮整体禁用，同一行不并发写
const rowBusy = computed(() => !!props.busyAction)

const status = computed(() => props.article.publishStatus || '0')
// 待审核记录 id：列表接口 /my/list 回填，非空即该文章有审核中的提交（首次发布或修改）
const isPending = computed(() => !props.local && !!props.article.pendingAuditId)
// 定时发布中（待发布·定时）：内容已过审、等待到点；服务端此时锁定内容，到点由后台任务发布
const isScheduled = computed(() => !props.local && isArticleScheduled(props.article))
// 已发布（且没有审核中的修改稿）：文章已经公开可见，标题直接新窗口打开正式详情页，不再需要预览遮罩
const canOpenPublishedDetail = computed(() => !props.local && status.value === '2' && !isPending.value)

// 徽标：审核状态优先展示（审核中/修改审核中/未通过），其余按发布状态；本地草稿单独标注
const badge = computed(() => {
  if (props.local) {
    return { label: '本地草稿', cls: 'status-0' }
  }
  // 定时发布中：已过审、等待到点，与「审核中」同为进行中色调，靠文案区分
  if (isScheduled.value) {
    return { label: '待发布', cls: 'status-1' }
  }
  if (isPending.value) {
    // 已发布文章的修改稿审核中：线上仍是旧内容
    return status.value === '2' ? { label: '修改审核中', cls: 'audit-auditing' } : { label: '审核中', cls: 'audit-auditing' }
  }
  if (props.article.auditStatus === '3') {
    // 已发布文章挂了未通过的修改稿：文章本身仍在线
    return status.value === '2' ? { label: '修改未通过', cls: 'audit-rejected' } : { label: '未通过审核', cls: 'audit-rejected' }
  }
  if (status.value === '0') {
    // 草稿且从未提交过审核：等作者补改后提交
    return props.article.auditStatus === '0' ? { label: '待提交审核', cls: 'status-0' } : { label: STATUS_MAP[status.value], cls: `status-${status.value}` }
  }
  const label = STATUS_MAP[status.value] || '草稿'
  return { label, cls: `status-${status.value}` }
})

// 未通过原因：标题下方内联展示（移动端可见）与悬停 tooltip 共用；审核拒绝时才有
const rejectReason = computed(() =>
  !props.local && props.article.auditStatus === '3' && !isPending.value ? (props.article.auditRemark || '').trim() : ''
)

// 定时发布提示：单独渲染在右栏底部；到点未发多半是禁言期被暂缓（禁言结束后的下一轮自动补发）
const scheduledHint = computed(() => {
  if (props.local || !isScheduled.value) {
    return ''
  }
  const scheduledTime = new Date(props.article.scheduledPublishTime || '').getTime()
  if (Number.isFinite(scheduledTime) && scheduledTime <= Date.now()) {
    return props.muted ? '定时时间已到，禁言期间暂缓发布，解除后自动发布' : '定时时间已到，即将自动发布'
  }
  return `将于 ${formatDateTime(props.article.scheduledPublishTime, 'YYYY-MM-DD HH:mm')} 自动发布`
})

// 标题下方补充说明：未通过展示原因；修改审核中提示线上仍是旧内容；未过审的已下架文章提示需重新提交
const hint = computed(() => {
  if (props.local) {
    return ''
  }
  if (rejectReason.value) {
    return `未通过原因：${rejectReason.value}`
  }
  if (isPending.value && status.value === '2') {
    return '线上仍是原内容，审核通过后更新'
  }
  if (status.value === '3' && !props.article.canRepublish && props.article.auditStatus !== '1') {
    return '内容尚未通过审核，需编辑后重新提交'
  }
  return ''
})

// 悬停标题可见完整标题；审核未通过时同时展示原因
const rowTitle = computed(() => {
  if (rejectReason.value) {
    return `${props.article.title}（${rejectReason.value}）`
  }
  return props.article.title
})

// 操作矩阵（交接文档模块 5 的状态表）：
// - 审核中：可预览本次提交稿 + 撤回（服务端同时锁定内容修改与删除）
// - 草稿/已下架未过审：预览 + 编辑 + 提交审核/重新提交（草稿未提交过为「提交审核」，被驳回为「重新提交」）；仅草稿给删除，已下架不可删除
// - 已发布：不显示预览（标题新窗口打开正式文章）+ 编辑（内容修改走修改稿审核）+ 下架；
//   修改稿未通过时额外给「重新提交」（进编辑器改完再提交）；不可删除
// - 已下架且内容已过审：预览 + 可直接重新上架；不可删除（已发布/已下架只能下架，服务端同口径拦截）
// - 定时发布中：预览 + 修改时间 / 立即发布 / 取消定时；内容已过审并锁定，不给编辑/提交/删除（服务端同口径拦截），
//   立即发布在禁言期置灰，取消定时与改时间不受限
// - 本地草稿未落库：无正文快照可预览，维持编辑/删除
const actions = computed(() => {
  // 默认：非本地草稿、非已发布（草稿/审核中/未过审/已下架）都先给预览，下面按状态补其余动作
  const base = {
    preview: true,
    edit: false,
    submit: false,
    submitLabel: '',
    withdraw: false,
    toggle: false,
    toggleLabel: '',
    remove: false,
    reschedule: false,
    publishNow: false,
    cancelSchedule: false
  }
  if (props.local) {
    return { ...base, preview: false, edit: true, remove: true }
  }
  if (isPending.value) {
    return { ...base, withdraw: true }
  }
  if (isScheduled.value) {
    return { ...base, reschedule: true, publishNow: true, cancelSchedule: true }
  }
  if (status.value === '0') {
    // 草稿：从未提交过为首次提交，被驳回为重新提交（保留原文逻辑，编辑入口始终给；未发布过可删除）
    const rejected = props.article.auditStatus === '3'
    return { ...base, edit: true, submit: true, submitLabel: rejected ? '重新提交' : '提交审核', remove: true }
  }
  if (status.value === '2') {
    // 已发布：可编辑（修改稿审核）/下架；修改稿未通过时给「重新提交」直达编辑器补改
    const rejected = props.article.auditStatus === '3'
    return { ...base, preview: false, edit: true, submit: rejected, submitLabel: '重新提交', toggle: true, toggleLabel: '下架' }
  }
  // 已下架：内容已有通过结论可直接重新上架；否则需编辑后重新提交审核（服务端对未过审内容上架会 403）
  if (props.article.canRepublish) {
    return { ...base, toggle: true, toggleLabel: '重新上架' }
  }
  const rejected = props.article.auditStatus === '3'
  return { ...base, edit: true, submit: true, submitLabel: rejected ? '重新提交' : '提交审核' }
})

type RowActionEvent = 'preview' | 'edit' | CreatorRowAction | 'reschedule'
type RowActionItem = { key: RowActionEvent; label: string; primary?: boolean; danger?: boolean; disabled?: boolean; title?: string }

// 把上面的状态动作矩阵投影成按钮：顺序、主次色、禁用与禁言提示集中在这里，模板只渲染一个列表
const actionItems = computed<RowActionItem[]>(() => {
  const a = actions.value
  const items: RowActionItem[] = []
  const add = (show: boolean | string, key: RowActionEvent, label: string, options: Omit<RowActionItem, 'key' | 'label'> = {}) => {
    if (show) items.push({ key, label, ...options, disabled: rowBusy.value || !!options.disabled })
  }
  add(a.preview, 'preview', '预览')
  add(a.edit, 'edit', '编辑', { primary: true })
  add(a.submit, 'submit', a.submitLabel, { primary: true, disabled: props.muted, title: props.muted ? '禁言期间不能提交审核或重新上架' : undefined })
  add(a.withdraw, 'withdraw', '撤回')
  add(a.reschedule, 'reschedule', '修改时间')
  add(a.publishNow, 'publishNow', '立即发布', { primary: true, disabled: props.muted, title: props.muted ? '禁言期间不能发布文章' : undefined })
  add(a.cancelSchedule, 'cancelSchedule', '取消定时')
  const republishBlocked = props.muted && a.toggleLabel === '重新上架'
  add(a.toggle, 'toggle', a.toggleLabel, { disabled: republishBlocked, title: republishBlocked ? '禁言期间不能重新上架文章' : undefined })
  add(a.remove, 'remove', '删除', { danger: true })
  return items
})

// 进行中的动作显示「…中…」（如「提交审核中…」），其余维持原文案
const actionText = (action: RowActionItem) => (props.busyAction === action.key ? `${action.label}中…` : action.label)
// defineEmits 的重载签名不能直接接联合事件名；按钮 key 已由 RowActionItem 约束为上面声明的九个事件之一
const emitRowAction = (event: RowActionEvent) => (emit as unknown as (event: RowActionEvent) => void)(event)

const timeLabel = computed(() => (props.local ? '保存于' : status.value === '2' ? '发布于' : '创建于'))

const timeText = computed(() => {
  // 已发布优先展示发布时间（可能为空，退回创建时间），其余状态展示创建时间
  const value = status.value === '2' && !props.local ? props.article.publishTime || props.article.createTime : props.article.createTime
  return formatDateTime(value, 'YYYY-MM-DD HH:mm')
})
</script>

<style lang="less" scoped>
.article-row {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 16px 20px;

  &:not(:last-child) {
    border-bottom: 1px solid var(--color-border-light);
  }

  &:hover {
    background-color: var(--color-bg);
  }

  .main {
    flex: 1;
    min-width: 0;
  }

  .title-line {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  // 状态徽标：小号圆角胶囊
  .status-badge {
    flex-shrink: 0;
    padding: 1px 8px;
    border-radius: var(--radius-sm);
    font-size: 12px;
    line-height: 18px;

    &.status-2 {
      color: #3fb060;
      background-color: rgba(63, 176, 96, 0.12);
    }

    &.status-1,
    &.audit-auditing {
      color: #e6832d;
      background-color: rgba(230, 131, 45, 0.12);
    }

    &.audit-rejected {
      color: #d1242f;
      background-color: rgba(209, 36, 47, 0.1);
    }

    &.status-0,
    &.status-3 {
      color: var(--color-text-3);
      background-color: var(--color-bg);
    }
  }

  .title {
    margin: 0;
    font-size: 15px;
    font-weight: 500;
    line-height: 22px;
    color: var(--color-text-1);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  // 已发布文章标题是通往正式详情页的链接：保持原文字观感，悬浮提示可点击
  .title-link {
    text-decoration: none;
    cursor: pointer;
    transition: color 0.2s ease;

    &:hover {
      color: var(--color-primary);
    }
  }

  // 审核补充说明：未通过为错误色，其余（修改审核中/未过审提示）为提示色
  .audit-hint {
    margin: 4px 0 0;
    font-size: 12px;
    line-height: 18px;
    color: var(--color-text-3);
    overflow-wrap: anywhere;

    &.is-reject {
      color: #d1242f;
    }
  }

  .meta {
    margin-top: 6px;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    font-size: 13px;
    color: var(--color-text-3);
  }

  // 右侧：操作在上，定时发布提示在右下；非定时行只有操作，仍沿用外层垂直居中
  .side {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 6px;
    max-width: 100%;
  }

  &.is-scheduled {
    align-items: stretch;

    .side {
      justify-content: space-between;
    }
  }

  .scheduled-hint {
    max-width: 100%;
    margin: 0;
    font-size: 12px;
    line-height: 18px;
    color: #e6832d;
    text-align: right;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }

  .actions {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .act-btn {
    padding: 0;
    border: 0;
    background-color: transparent;
    font-size: 13px;
    color: var(--color-text-2);
    cursor: pointer;
    transition: color 0.2s ease;

  &:hover {
    color: var(--color-primary);
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

    &.primary {
      color: var(--color-primary);
    }

    &.danger:hover {
      color: #d1242f;
    }
  }
}

@media (max-width: 640px) {
  .article-row {
    .actions {
      flex-direction: column;
      gap: 8px;
      align-items: flex-end;
    }

    // 定时行：右侧提示较长，窄屏改为独占整行底部，避免挤压左侧标题与 meta
    &.is-scheduled {
      flex-wrap: wrap;
      row-gap: 10px;

      .side {
        flex: 0 0 100%;
        width: 100%;
      }

      .actions {
        flex-direction: row;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 8px 14px;
      }
    }
  }
}
</style>
