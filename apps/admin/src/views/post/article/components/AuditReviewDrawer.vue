<!-- 文章审核抽屉（AI 意见居中为主区域，右侧上方为审核处理、下方为只读审核记录时间线）。
     待审核记录默认不再展示整篇正文：打开先看 AI 风险等级、总体理由与逐条命中；想核对原文时点「查看详情/查看全文」，
     打开带批注的全屏预览（共享 ArticlePreview 的批注层）：原文标红 + 左侧批注卡 + 引线联动，可修改批注文字并逐条选择
     「要求修改 / 忽略」，并提供「全部忽略」快捷操作。逐条全部处理完才能提交审核结论；有「要求修改」时只能驳回，
     驳回理由在有「要求修改」批注时可不填；没有批注/全部忽略时驳回仍需理由。已办结记录同一入口只读回查最终批注。
     修改稿可切「当前线上版本」预览（无批注）；全屏预览由抽屉自己持有（ArticlePreview Teleport 到 body，ESC 只关预览）。
     文章因举报下架（record.takenDownByReport）时通过只更新内容、保持下架：标题栏标「因举报下架」，通过按钮为「通过（保持下架）」。
     打开即标记工作台待办已读；审核与重新分析成功后重拉当前记录并通知父级刷新队列。 -->
<template>
  <el-drawer v-model="open" append-to-body class="drawer-full-width audit-review-drawer" :close-on-click-modal="false" :close-on-press-escape="!auditPreviewOpen" @closed="handleClosed">
    <template #header>
      <div class="review-header">
        <span class="review-header__title">文章审核</span>
        <template v-if="record">
          <dict-tag type="post_audit_record_status" :value="record.status" />
          <el-tag disable-transitions effect="plain" size="small">{{ kindLabel(record.kind) }}</el-tag>
          <!-- 定时发布：待审核时直接展示预定的自动发布时间与通过后的实际效果 -->
          <ScheduledPublishBadge v-if="scheduledPublishText" :label="scheduledBadgeLabel" :value="record.scheduledPublishTime" />
          <!-- 文章因举报下架：作者重提后通过也只更新内容、保持下架（record.takenDownByReport 为 true 才显示） -->
          <el-tag v-if="takenDownByReport" disable-transitions effect="plain" size="small" type="warning">因举报下架</el-tag>
          <span class="review-header__id">记录 #{{ record.id }}</span>
        </template>
      </div>
    </template>

    <div v-loading="loading" class="review-body">
      <el-empty v-if="!loading && !record" class="review-empty" description="审核记录不存在或已被删除" />

      <template v-else-if="record">
        <!-- 审核流程条：一眼看清这条记录走到哪一步、AI 有没有结论、通过后线上会变成什么样 -->
        <article-audit-flow :record="record" :ai-enabled="detail.aiEnabled" :live="detail.live" />

        <div class="review-columns">
          <!-- 中间主区域：AI 审核意见 -->
          <section class="review-main">
            <div v-if="isRevision && detail.live" class="review-version-bar">
              <span class="review-version-bar__label">查看版本</span>
              <el-radio-group v-model="version" size="small" @change="handleVersionChange">
                <el-radio-button value="snapshot">修改稿（AI 批注）</el-radio-button>
                <el-radio-button value="live">当前线上版本</el-radio-button>
              </el-radio-group>
              <span class="review-version-bar__hint">批注只针对提交审核时的修改稿</span>
            </div>

            <audit-opinion-panel
              :actionable="isPending"
              :ai-enabled="detail.aiEnabled"
              :ai-error="record.aiError"
              :ai-status="record.aiStatus"
              :approve-text="approveButtonText"
              :categories="ruleCategories"
              :decisions="decisions"
              :reanalyzable="isPending && detail.aiEnabled && record.aiStatus !== AuditAiStatusEnum.RUNNING"
              :reanalyzing="reanalyzing"
              :verdict="verdict"
              @ignore-all="handleIgnoreAll"
              @reanalyze="handleReanalyze"
              @view-detail="openAnnotatedPreview" />
          </section>

          <!-- 右栏：上方审核处理（总体备注输入），下方只读审核记录时间线（当前记录在最上） -->
          <aside class="review-side">
            <div v-if="isPending" class="review-decision">
              <div class="review-decision__head">
                <span class="review-decision__title">审核处理</span>
                <span class="review-decision__hint">总体备注 / 驳回理由</span>
              </div>
              <el-input ref="remarkRef" v-model="remark" :placeholder="remarkPlaceholder" :rows="3" maxlength="500" show-word-limit type="textarea" />
              <div v-if="hits.length" class="review-remark-tip">批注文字可在「查看详情」里逐条修改；作者最终只看到标为「要求修改」的批注与这里的总体备注。</div>
            </div>

            <div class="review-history">
              <div class="review-side__head">
                <span class="review-side__title">审核记录</span>
                <span class="review-side__count">共 {{ timeline.length }} 条</span>
              </div>
              <!-- 当前记录在最上，其下是同一篇文章的其它审核记录（最新在前）；记录卡片只读展示 -->
              <el-timeline class="review-timeline">
                <el-timeline-item v-for="item in visibleTimeline" :key="item.id" :type="timelineType(item.status)" hide-timestamp placement="top">
                  <AuditRecordCard :author-name="record.authorName || '已注销用户'" :current="item.id === record.id" :item="item" :source-text="recordSourceText(item)" :subject-text="recordSubjectText(item)" />
                </el-timeline-item>
              </el-timeline>
              <div v-if="hiddenHistoryCount" class="review-history__more">
                <el-button link size="small" type="primary" @click="historyExpanded = !historyExpanded">{{ historyExpanded ? '收起较早记录' : `展开其余 ${hiddenHistoryCount} 条记录` }}</el-button>
              </div>
            </div>
          </aside>
        </div>
      </template>
    </div>

    <template v-if="record" #footer>
      <div class="review-footer">
        <!-- 正文含图片：AI 只审文字，通过前必须由审核人确认已人工查看图片（服务端 review 接口同口径强校验）；
             确认项放到底部操作栏，避免埋在右栏滚动区里、用户只看到按钮变灰却不知道原因 -->
        <div v-if="isPending" class="review-footer__info">
          <el-checkbox v-if="imageConfirmRequired" v-model="imagesReviewed" class="review-footer__image-confirm">
            我已人工查看正文中的 {{ imageCount }} 张图片，确认无违规
            <el-tooltip content="AI 不审核图片内容，请点「查看详情/查看全文」逐张确认；驳回不受此限制" placement="top">
              <el-icon class="review-footer__warn"><WarningFilled /></el-icon>
            </el-tooltip>
          </el-checkbox>
          <span v-if="footerHint" class="review-footer__hint">
            <el-icon><WarningFilled /></el-icon>
            {{ footerHint }}
          </span>
        </div>
        <div class="review-footer__actions">
          <el-button text @click="open = false">关 闭</el-button>
          <template v-if="isPending">
            <el-tooltip :disabled="allHandled" content="请先在「查看详情」里处理完所有 AI 批注，再提交审核结论" placement="top">
              <span>
                <el-button :disabled="!allHandled" :loading="submitting" plain type="danger" @click="handleReject">驳 回</el-button>
              </span>
            </el-tooltip>
            <el-tooltip :disabled="!approveBlockReason" :content="approveBlockReason" placement="top">
              <span>
                <el-button :disabled="!!approveBlockReason" :loading="submitting" type="primary" @click="handleApprove">{{ approveButtonText }}</el-button>
              </span>
            </el-tooltip>
          </template>
        </div>
      </div>
    </template>
  </el-drawer>

  <!-- 带批注的全屏预览（公共 ArticlePreview 的可选批注层）：由抽屉持有，弹层 Teleport 到 body -->
  <ArticlePreview
    v-model:open="auditPreviewOpen"
    v-model:active-annotation-id="previewActiveAnnotationId"
    :annotations="previewAnnotations"
    :annotation-title="isPending ? 'AI 审核意见' : '审核批注'"
    :author-name="record?.authorName || '佚名'"
    :content="previewing.content"
    :cover-url="previewCoverUrl"
    :desc="previewing.desc"
    :flag-text="previewFlagText"
    :publish-time="previewing.publishTime"
    :show-author-card="false"
    :subject-title="previewing.subjectTitle"
    :title="previewing.title">
    <!-- 审核中：预览左侧批注栏顶部也放「全部忽略」，进入预览逐条处理时不用退回抽屉找快捷入口 -->
    <template v-if="isPending" #annotations-header="{ count }">
      <div class="preview-annotations-head">
        <span class="preview-annotations-head__title">AI 审核意见</span>
        <span class="preview-annotations-head__count">{{ count }} 条</span>
        <el-button :disabled="!count || allIgnored" class="preview-annotations-head__ignore-all" size="small" @click="handleIgnoreAll">全部忽略</el-button>
      </div>
    </template>

    <!-- 审核中：左侧批注卡可编辑文字、逐条选择「要求修改 / 忽略」；已办结记录用内置只读卡片 -->
    <template v-if="isPending" #annotation-card="{ annotation, order, active }">
      <div class="draft-card" :class="[`is-${draftDecision(annotation.id)}`, { 'is-active': active }]">
        <div class="draft-card__head">
          <span class="draft-card__no">{{ order }}</span>
          <span class="draft-card__label">{{ annotation.label }}</span>
          <span class="draft-card__status">{{ annotation.statusText }}</span>
        </div>
        <p class="draft-card__quote">“{{ annotation.quote }}”</p>
        <el-input v-model="drafts[annotation.id].note" :rows="2" class="draft-card__note" maxlength="200" placeholder="填写反馈给作者的批注文字" resize="none" show-word-limit type="textarea" />
        <div class="draft-card__actions">
          <el-button :plain="draftDecision(annotation.id) !== 'accept'" size="small" type="danger" @click.stop="toggleDecision(annotation.id, 'accept')">要求修改</el-button>
          <el-button :plain="draftDecision(annotation.id) !== 'ignore'" size="small" type="info" @click.stop="toggleDecision(annotation.id, 'ignore')">忽 略</el-button>
          <span class="draft-card__hint">再次点击已选项可恢复待确认</span>
        </div>
      </div>
    </template>
  </ArticlePreview>

  <!-- 审核结论二次确认（通过 / 驳回共用，结构化排版） -->
  <AuditConfirmDialog
    v-model="confirmOpen"
    :action="confirmAction"
    :accepted-count="acceptedCount"
    :ai-reason="record?.aiReason || ''"
    :effect-text="approveEffect"
    :offline="isOffline || takenDownByReport"
    :remark="remark.trim()"
    :risk-level="record?.riskLevel"
    :submitting="submitting"
    :target-name="targetName"
    :title="record?.title || ''"
    @confirm="submitReview(confirmAction)" />
</template>

<script setup>
import { WarningFilled } from '@element-plus/icons-vue';
import { ArticlePreview } from '@nest-article/editor';
import { AuditAiStatusEnum, AuditRecordKindEnum, AuditRecordStatusEnum, AuditReviewActionEnum, AuditReviewAnnotationDecisionEnum, PublishStatusEnum } from '@nest-article/shared';
import { useSubmitLock } from '@nest-article/ui';
import { formatDateTime } from '@nest-article/utils';

import { getArticle } from '@/api/post/article';
import { getArticleAudit, reanalyzeArticleAudit, reviewArticleAudit } from '@/api/post/audit';
import { getAuditRule } from '@/api/post/audit-rule';
import { listSubject } from '@/api/post/subject';
import { markTodoRead } from '@/api/post/workbench';
import { useDict } from '@/composables/common/useDict';
import { useAuditDict } from '@/composables/post/useAuditDict';
import { getImageUrl } from '@/utils/image';
import { checkPermi } from '@/utils/permission';

import ArticleAuditFlow from '../audit/ArticleAuditFlow.vue';

import AuditConfirmDialog from './AuditConfirmDialog.vue';
import AuditOpinionPanel from './AuditOpinionPanel.vue';
import AuditRecordCard from './AuditRecordCard.vue';
import ScheduledPublishBadge from './ScheduledPublishBadge.vue';

// 审核记录「类型」的文案：字典优先，字典缺失时回落到共享枚举文案（状态标签直接走 <dict-tag>）
const { kindLabel } = useAuditDict();

const { getDictLabel } = useDict('post_article_source');

const emit = defineEmits(['success']);

const open = ref(false);
const loading = ref(false);
// 审核结论提交锁：busy 即底部「驳回 / 通过」与确认弹窗「确定」的 loading。
// 锁在用户于确认弹窗里点「确定」的同一时刻同步上（弹窗开着、还没确认时不上锁也不显示 loading），请求与其后的详情重拉结束才解锁
const { busy: submitting, run: runSubmitReview } = useSubmitLock();
// 重新分析提交锁：busy 即「重新分析」按钮的 loading（点击的同一时刻上锁，重新排队与重拉详情结束后解锁；进行中的重复点击由锁忽略）
const { busy: reanalyzing, run: runReanalyze } = useSubmitLock();
// 当前审核记录 id
const currentId = ref(null);
// 审核详情（record / live / history / aiEnabled）；加载失败为 null
const detail = ref(null);
const record = computed(() => detail.value?.record || null);
// 文章行当前的专栏 / 来源：与提交值对比看变化（无文章查看权限或文章已删时为 null）
const liveMeta = ref(null);

// 分析所用规则的风险分类：把 AI 命中的分类 key 显示成名称（取不到为空数组）
const ruleCategories = ref([]);

// 预览版本：snapshot 提交的内容 / live 当前线上版本（仅修改稿且线上存在时可切）
const version = ref('snapshot');
const remark = ref('');
const remarkRef = ref(null);
// 正文含图片时，通过前必须勾选「已人工查看图片」（AI 只审文字，服务端 review 接口也校验该声明）
const imagesReviewed = ref(false);

// 带批注的全屏预览（由本抽屉持有）
const auditPreviewOpen = ref(false);
const previewActiveAnnotationId = ref(null);
// 审核结论二次确认弹窗
const confirmOpen = ref(false);
const confirmAction = ref(AuditReviewActionEnum.APPROVE);

/**
 * 审核人对每条 AI 命中的草稿处理：下标与 verdict.hits 一一对应
 * { decision: '' 待确认 / 'accept' 要求修改 / 'ignore' 忽略, note: 最终批注文字 }
 */
const drafts = ref([]);

// 打开时的 AI 分析状态：停留期间有变化（结论补上）则关闭时通知队列刷新
const aiStatusOnOpen = ref(undefined);
let needRefresh = false;

const isPending = computed(() => record.value?.status === AuditRecordStatusEnum.PENDING);
const imageCount = computed(() => Number(record.value?.imageCount) || 0);
// 只有待处理且正文含图片时才要求确认；驳回不受限制
const imageConfirmRequired = computed(() => isPending.value && imageCount.value > 0);
const isRevision = computed(() => record.value?.kind === AuditRecordKindEnum.REVISION);

// 当前记录在最上，其后是同一篇文章的其它审核记录（服务端已按最新在前返回）；时间线默认只展示前 2 条
const historyExpanded = ref(false);
const timeline = computed(() => (record.value ? [record.value, ...(detail.value?.history || [])] : []));
const visibleTimeline = computed(() => (historyExpanded.value ? timeline.value : timeline.value.slice(0, 2)));
const hiddenHistoryCount = computed(() => Math.max(0, timeline.value.length - 2));

// ---------- AI 结论与逐条批注 ----------
// 审核记录上的 AI 列 → 结论形状（与试跑接口的 AuditAiVerdict 同构）；只有分析完成才有结论
const verdict = computed(() => {
  const r = record.value;
  if (!r || r.aiStatus !== AuditAiStatusEnum.DONE) return null;
  return {
    riskLevel: r.riskLevel,
    tags: r.riskTags || [],
    reason: r.aiReason || '',
    hits: Array.isArray(r.aiHits) ? r.aiHits : [],
    truncated: r.aiTruncated === '1',
    imageCount: r.imageCount || 0,
    model: r.aiModel || undefined,
    ruleId: r.aiRuleId ?? undefined
  };
});
const hits = computed(() => verdict.value?.hits || []);
const decisions = computed(() => drafts.value.map((draft) => draft.decision || ''));
const acceptedCount = computed(() => drafts.value.filter((draft) => draft.decision === AuditReviewAnnotationDecisionEnum.ACCEPT).length);
const pendingCount = computed(() => drafts.value.filter((draft) => !draft.decision).length);
const allHandled = computed(() => drafts.value.every((draft) => !!draft.decision));
const allIgnored = computed(() => drafts.value.length > 0 && drafts.value.every((draft) => draft.decision === AuditReviewAnnotationDecisionEnum.IGNORE));

/** 记录上本次有效的 AI 命中（只有 AI 完成才有效；重新分析中的旧命中不展示、不参与校验） */
const effectiveHits = (r) => (r && r.aiStatus === AuditAiStatusEnum.DONE && Array.isArray(r.aiHits) ? r.aiHits : []);

/** 一条命中对应的草稿；saved 为已办结记录落库的处理结果（待审核时没有） */
const toDraft = (hit, saved) => ({
  decision: saved?.decision || '',
  note: saved?.note ?? hit.note ?? '',
  label: saved?.label || '',
  tag: hit.tag,
  excerpt: hit.excerpt,
  hitNote: hit.note || ''
});
const isSameHit = (draft, hit) => draft.tag === hit.tag && draft.excerpt === hit.excerpt && draft.hitNote === (hit.note || '');

/** 按记录同步草稿：待审核时保留审核人已改的决策/文字（AI 命中未变），已办结时回落为落库的最终处理结果 */
const syncDrafts = (r) => {
  const nextHits = effectiveHits(r);
  if (!r || r.status !== AuditRecordStatusEnum.PENDING) {
    const savedList = Array.isArray(r?.reviewAnnotations) ? r.reviewAnnotations : [];
    drafts.value = nextHits.map((hit, index) =>
      toDraft(
        hit,
        savedList.find((item) => item.hitIndex === index)
      )
    );
    return;
  }
  const current = drafts.value;
  if (current.length !== nextHits.length || !nextHits.every((hit, index) => isSameHit(current[index], hit))) {
    drafts.value = nextHits.map((hit) => toDraft(hit));
  }
};

const draftDecision = (index) => drafts.value[index]?.decision || '';

const toggleDecision = (index, decision) => {
  const draft = drafts.value[index];
  if (!draft || !isPending.value) return;
  // 再次点击已选项恢复待确认（不改文字，方便反悔）
  draft.decision = draft.decision === decision ? '' : decision;
};

const handleIgnoreAll = () => {
  if (!isPending.value || !hits.value.length) return;
  drafts.value.forEach((draft) => {
    draft.decision = AuditReviewAnnotationDecisionEnum.IGNORE;
  });
  ElMessage.success(`已全部标记为忽略，可${approveButtonText.value}`);
};

const tagName = (key) => ruleCategories.value.find((item) => item.key === key)?.name || key;

// 标记用的分类名：优先审核落库时的快照名，其次分析规则版本分类名，最后退回 key
const annotationLabel = (index) => drafts.value[index]?.label || tagName(hits.value[index]?.tag || '');

// 全屏预览的批注：待审核/已办结都按当前草稿展示（已忽略的用灰色弱化）；线上旧版预览不显示 AI 批注
const previewAnnotations = computed(() => {
  if (version.value !== 'snapshot') return [];
  return hits.value.map((hit, index) => {
    const draft = drafts.value[index] || { decision: '', note: hit.note || '' };
    const tone = draft.decision === 'ignore' ? 'muted' : 'danger';
    const statusText = draft.decision === 'accept' ? '要求修改' : draft.decision === 'ignore' ? '已忽略' : isPending.value ? '待确认' : 'AI 建议';
    return {
      id: index,
      quote: hit.excerpt,
      label: annotationLabel(index),
      note: draft.note ?? '',
      tone,
      statusText
    };
  });
});

const previewFlagText = computed(() => {
  if (version.value === 'live') return '当前线上版本 · 只读预览';
  return isPending.value ? '审核预览 · 点击左侧批注定位原文，逐条选择要求修改或忽略' : '审核记录回查 · 仅查看，不可修改';
});

// 预览用的标题 / 简介 / 正文 / 封面：简介一并传给 ArticlePreview——AI 命中可能落在简介里，不传时预览里没有简介节点、这类批注永远「未定位」
const previewing = computed(() => {
  const r = record.value || {};
  const live = version.value === 'live' ? detail.value?.live : null;
  const source = live || r;
  return {
    title: source.title || '',
    desc: source.desc || '',
    cover: source.cover || '',
    content: source.content || '',
    publishTime: live?.publishTime ? formatDateTime(live.publishTime, 'YYYY-MM-DD HH:mm') : '',
    subjectTitle: subjectTitle(live ? (liveMeta.value?.subjectId ?? r.subjectId) : r.subjectId)
  };
});
const previewCoverUrl = computed(() => getImageUrl(previewing.value.cover || ''));

const handleVersionChange = (value) => {
  if (value === 'live') previewActiveAnnotationId.value = null;
};

/** 点命中「查看详情」/「查看全文」：打开带批注的全屏预览；命中条目强制看修改稿（批注只针对快照） */
const openAnnotatedPreview = (hitIndex) => {
  if (typeof hitIndex === 'number') {
    version.value = 'snapshot';
    previewActiveAnnotationId.value = hitIndex;
  } else {
    previewActiveAnnotationId.value = null;
  }
  auditPreviewOpen.value = true;
};

// ---------- 右栏信息 ----------
// 专栏 id → 名称：整表取一次缓存在组件内；无权限或查询失败时退回只显示专栏 id
const subjectTitles = ref(null);

const loadSubjectTitles = async () => {
  if (subjectTitles.value || !checkPermi(['post:subject:list'])) return;
  try {
    const res = await listSubject({ pageNum: 1, pageSize: 1000 });
    subjectTitles.value = Object.fromEntries((res.data?.list || []).map((item) => [item.id, item.title]));
  } catch {
    subjectTitles.value = {};
  }
};

const subjectTitle = (subjectId) => (subjectId ? subjectTitles.value?.[subjectId] || `专栏 #${subjectId}` : '未归类');

// 专栏与来源：显示提交值；修改稿与线上不一致时标注原值（通过后会按提交值覆盖文章行）
const subjectText = computed(() => {
  const r = record.value;
  if (!r) return '';
  const submitted = subjectTitle(r.subjectId);
  const liveSubjectId = liveMeta.value?.subjectId ?? 0;
  return isRevision.value && liveSubjectId !== (r.subjectId ?? 0) ? `${submitted}（原：${subjectTitle(liveSubjectId)}）` : submitted;
});

const sourceLabelOf = (source) => getDictLabel('post_article_source', source) || '未设置';

// tooltip 里的来源说明：修改稿来源与线上不一致时附上「原：…」；标题旁的字典标签仍只显示当前来源类型
const sourceTooltipText = computed(() => {
  const r = record.value;
  if (!r) return '';
  const submitted = sourceLabelOf(r.source);
  if (!isRevision.value) return submitted;
  const liveSource = liveMeta.value?.source;
  if (!liveSource || liveSource === r.source) return submitted;
  const original = sourceLabelOf(liveSource);
  return `${submitted}（原：${original}）`;
});

// 统一记录卡片的 tooltip 元信息：当前修改稿用带「原：…」差异的值；历史记录用该条提交时的快照值
const recordSubjectText = (item) => (item.id === record.value?.id ? subjectText.value : subjectTitle(item.subjectId));
const recordSourceText = (item) => (item.id === record.value?.id ? sourceTooltipText.value : sourceLabelOf(item.source));

const timelineType = (status) => ({ [AuditRecordStatusEnum.APPROVED]: 'success', [AuditRecordStatusEnum.REJECTED]: 'error', [AuditRecordStatusEnum.PENDING]: 'warning' })[status] || 'info';

// ---------- 加载 ----------
// 加载审核详情；silent 为静默重拉（轮询 AI 结论、审核后刷新），不显示加载态、失败不弹提示
const loadDetail = async (silent = false) => {
  const id = currentId.value;
  // 期间切换了记录或已关闭：丢弃这次响应
  const isStale = () => !open.value || currentId.value !== id;
  if (!silent) loading.value = true;
  try {
    const res = await getArticleAudit(id, { showMsg: !silent });
    if (isStale()) return;
    const data = res.data;
    if (aiStatusOnOpen.value === undefined) aiStatusOnOpen.value = data.record.aiStatus;
    if (data.record.aiStatus !== aiStatusOnOpen.value) needRefresh = true;
    detail.value = data;
    syncDrafts(data.record);

    // 附带信息：线上文章当前的专栏 / 来源（对比提交值）、分析所用规则的分类（显示分类名称）、专栏名称。
    // 都是无权限 / 查不到就降级展示的次要信息，静默请求、不阻塞正文
    const canCompare = isRevision.value && checkPermi(['post:article:query']);
    // 按 id 取规则版本需要 post:auditRule:query，没有权限时命中分类只显示 key
    const canLoadRule = !!data.record.aiRuleId && checkPermi(['post:auditRule:query']);
    const [article, categories] = await Promise.all([
      canCompare
        ? getArticle(data.record.articleId, { showMsg: false }).then(
            (r) => r.data || null,
            () => null
          )
        : Promise.resolve(null),
      canLoadRule
        ? getAuditRule(data.record.aiRuleId, { showMsg: false }).then(
            (r) => r.data?.categories || [],
            () => []
          )
        : Promise.resolve([]),
      loadSubjectTitles()
    ]);
    if (isStale()) return;
    liveMeta.value = article;
    ruleCategories.value = categories;
  } catch {
    // 首次加载失败（如记录不存在）由请求层弹出提示，这里落到空态；轮询失败保持上次内容
    if (!silent && !isStale()) detail.value = null;
  } finally {
    if (!silent && !isStale()) loading.value = false;
    schedulePoll();
  }
};

// AI 结论是异步补上的：记录仍待处理（isPending）且 AI 状态为 PENDING / RUNNING 时定时重拉详情，出结论、失败或办结即停。
// 抽屉关闭或页面切走（本页被 keep-alive 缓存）时暂停，回来再续
const AI_POLL_INTERVAL_MS = 8000;
let pollTimer = null;
// 抽屉所在页面是否处于激活态（keep-alive 切走后定时器不续期）
let pageActive = true;

const stopPolling = () => {
  clearTimeout(pollTimer);
  pollTimer = null;
};

const schedulePoll = () => {
  stopPolling();
  const r = record.value;
  const aiRunning = r?.aiStatus === AuditAiStatusEnum.PENDING || r?.aiStatus === AuditAiStatusEnum.RUNNING;
  if (!open.value || !pageActive || !isPending.value || !aiRunning) return;
  pollTimer = setTimeout(() => {
    void loadDetail(true);
  }, AI_POLL_INTERVAL_MS);
};

watch(open, (val) => {
  if (!val) {
    stopPolling();
    auditPreviewOpen.value = false;
    confirmOpen.value = false;
  }
});

onActivated(() => {
  pageActive = true;
  schedulePoll();
});

onDeactivated(() => {
  pageActive = false;
  stopPolling();
});

onBeforeUnmount(stopPolling);

// 打开审核抽屉：传队列行或审核记录 id（地址栏直达 / 工作台待办行只带 id）
const openAudit = async (target) => {
  const id = Number(typeof target === 'object' ? target?.id : target);
  if (!id) return;
  stopPolling();
  currentId.value = id;
  detail.value = null;
  liveMeta.value = null;
  ruleCategories.value = [];
  version.value = 'snapshot';
  drafts.value = [];
  auditPreviewOpen.value = false;
  previewActiveAnnotationId.value = null;
  confirmOpen.value = false;
  remark.value = '';
  imagesReviewed.value = false;
  historyExpanded.value = false;
  aiStatusOnOpen.value = undefined;
  needRefresh = false;
  open.value = true;
  // 打开即视为已读：标记失败静默——与举报 / 反馈管理页同口径（POST /post/workbench/read，服务端幂等）
  markTodoRead({ source: 'audit', id }).catch(() => {});
  await loadDetail();
};

const handleClosed = () => {
  stopPolling();
  auditPreviewOpen.value = false;
  confirmOpen.value = false;
  // 停留期间 AI 结论有更新（队列的风险列与排序会变）：通知队列刷新
  if (needRefresh) emit('success');
  needRefresh = false;
};

// ---------- 审核动作 ----------
// 文章当前是否已下架：已下架的文章通过时保持下架（举报下架的内容不能借审核重新上线），确认框与结果提示据此说明
const isOffline = computed(() => record.value?.articlePublishStatus === PublishStatusEnum.OFFLINE);
// 文章是否因举报下架：服务端在审核记录上回填布尔字段 takenDownByReport（文章被举报下架、作者重提后为 true），为 true 时通过只更新内容、保持下架。
// 防御式读取——共享类型里还没有这个字段、旧服务端也不返回：只有严格等于 true 才算，缺失 / 其它值一律按 false，现有行为不变
const takenDownByReport = computed(() => record.value?.takenDownByReport === true);
// 定时发布：审核记录冻结的定时时间（仅首发文章可带）决定通过后的去向——尚未到点转「待发布（定时）」，已过点则立即发布。
const scheduledPublishAt = computed(() => {
  const time = record.value?.scheduledPublishTime ? new Date(record.value.scheduledPublishTime).getTime() : Number.NaN;
  return Number.isFinite(time) ? time : null;
});
const scheduledPublishText = computed(() => (scheduledPublishAt.value === null ? '' : formatDateTime(scheduledPublishAt.value, 'YYYY-MM-DD HH:mm')));
const scheduledBadgeLabel = computed(() => (record.value?.status === AuditRecordStatusEnum.REJECTED || record.value?.status === AuditRecordStatusEnum.WITHDRAWN ? '原定定时' : '定时发布'));
// 本次通过相对定时时间的位置：只算一次当前时刻，避免临界毫秒下「尚未到点」与「已过点」同时为假。
// 仅首发文章、未保持下架且带定时时间才参与；upcoming → 通过后进入待发布定时，missed → 通过即发布
const scheduledApprovePhase = computed<'none' | 'upcoming' | 'missed'>(() => {
  if (!isPending.value || isRevision.value || takenDownByReport.value || isOffline.value || scheduledPublishAt.value === null) return 'none';
  return scheduledPublishAt.value > Date.now() ? 'upcoming' : 'missed';
});
const scheduledAfterApprove = computed(() => scheduledApprovePhase.value === 'upcoming');
const scheduledMissed = computed(() => scheduledApprovePhase.value === 'missed');
// 通过按钮文案：因举报下架时不再写「通过并发布」（抽屉底部按钮、AI 意见面板的提示与「全部忽略」的结果提示共用）
const approveButtonText = computed(() => (takenDownByReport.value ? '通过（保持下架）' : scheduledAfterApprove.value ? '通过（定时发布）' : '通过并发布'));
const targetName = computed(() => (isRevision.value ? '这份修改稿' : '这篇首次提交的文章'));

// 通过按钮的禁用原因：逐条批注全处理 + 没有「要求修改」+ 含图时已勾选人工看过
const pendingTip = computed(() => `还有 ${pendingCount.value} 条 AI 批注待确认，请先在「查看详情」里逐条处理`);
const approveBlockReason = computed(() => {
  if (!allHandled.value) return pendingTip.value;
  if (acceptedCount.value > 0) return `有 ${acceptedCount.value} 条批注标记为「要求修改」，请驳回并退回作者修改`;
  if (imageConfirmRequired.value && !imagesReviewed.value) return '正文含图片，请先勾选「已人工查看正文图片」';
  return '';
});

// 底部操作栏常驻的阻塞原因：不依赖 hover tooltip，直接告诉审核人还差什么
const footerHint = computed(() => (isPending.value ? approveBlockReason.value : ''));

const remarkPlaceholder = computed(() => (acceptedCount.value > 0 ? `已确认 ${acceptedCount.value} 条「要求修改」批注，会随驳回反馈给作者，驳回理由选填（可补充总体说明）；通过时选填，仅作审核备注` : '驳回时必填：说明驳回原因，会通过系统通知发给作者；通过时选填，仅作审核备注'));

const approveEffect = computed(() => {
  if (takenDownByReport.value) return '通过后仅更新内容，文章保持下架。';
  if (isOffline.value) return '文章当前已下架，通过后只更新内容，不会重新上架。';
  if (scheduledAfterApprove.value) return `通过后文章进入「待发布」，将于 ${scheduledPublishText.value} 自动公开；定时时间前不会对外展示。`;
  if (scheduledMissed.value) return `原定定时发布时间 ${scheduledPublishText.value} 已过，通过后将立即发布。`;
  return isRevision.value ? '通过后线上内容将替换为这份修改稿。' : '通过后文章将对外发布。';
});

const handleApprove = () => {
  if (approveBlockReason.value) {
    ElMessage.warning(approveBlockReason.value);
    return;
  }
  confirmAction.value = AuditReviewActionEnum.APPROVE;
  confirmOpen.value = true;
};

const handleReject = () => {
  if (!allHandled.value) {
    ElMessage.warning(pendingTip.value);
    return;
  }
  // 没有「要求修改」批注时，驳回理由必填；有批注时可直接以批注作为退回理由（理由选填）
  if (acceptedCount.value === 0 && !remark.value.trim()) {
    ElMessage.warning('请填写驳回理由');
    remarkRef.value?.focus();
    return;
  }
  confirmAction.value = AuditReviewActionEnum.REJECT;
  confirmOpen.value = true;
};

// 弹窗点「确定通过 / 确定驳回」后提交：入口同步上锁（runSubmitReview 在点击的同一时刻上锁，进行中的重复点击由锁忽略），
// 弹窗保持打开、确定按钮 loading；请求结果、失败重拉沿用原逻辑，请求结束后（成功 / 失败）在这里收起弹窗
const submitReview = (action) =>
  runSubmitReview(async () => {
    const approve = action === AuditReviewActionEnum.APPROVE;
    // 按点击确定时的状态判断：成功后提示与通过效果保持一致（定时时间恰在请求期间到点时以服务端实际结果为准）
    const willSchedule = approve && scheduledAfterApprove.value;
    try {
      const payload = {
        auditId: record.value.id,
        action,
        remark: remark.value.trim() || undefined,
        // 正文含图片时把「已人工查看图片」的声明带给服务端（服务端会强校验）
        imagesReviewed: approve && imageConfirmRequired.value ? imagesReviewed.value : undefined
      };
      if (drafts.value.length) {
        payload.annotations = drafts.value.map((draft, hitIndex) => ({
          hitIndex,
          decision: draft.decision,
          note: (draft.note || '').trim() || undefined
        }));
      }
      await reviewArticleAudit(payload);
      ElMessage.success(approve ? (takenDownByReport.value || isOffline.value ? '审核通过，文章保持已下架' : willSchedule ? '审核通过，文章将按定时时间发布' : '审核通过并发布') : '已驳回');
      emit('success');
      // 重拉当前记录：转为只读的结论展示
      await loadDetail(true);
    } catch {
      // 业务失败（如已被并发处理）由请求层统一弹出；重拉详情同步成最新状态，避免对着过期状态重复操作
      await loadDetail(true);
    } finally {
      // 成功与失败都收起确认弹窗：失败时记录可能已被并发办结，弹窗里的内容不再可信，按重拉后的详情展示
      confirmOpen.value = false;
    }
  });

// 重新分析：入口同步上锁（锁在 runReanalyze 被调用的同一时刻上，不落在请求之后），进行中的重复点击由锁直接忽略
const handleReanalyze = () =>
  runReanalyze(async () => {
    try {
      await reanalyzeArticleAudit(record.value.id);
      ElMessage.success('已重新排队分析，结论稍后自动刷新');
      await loadDetail(true);
    } catch {
      /* 失败（AI 未接入 / 分析进行中 / 审核已结束）由请求层统一弹出 */
    }
  });

defineExpose({ openAudit });
</script>

<style lang="scss" scoped>
:global(.audit-review-drawer .el-drawer__header) {
  margin-bottom: 0;
  padding: 14px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-primary);
}

:global(.audit-review-drawer .el-drawer__body) {
  padding: 12px 16px;
  overflow: hidden;
  background-color: var(--el-fill-color-light);
}

:global(.audit-review-drawer .el-drawer__footer) {
  padding: 12px 16px;
  border-top: 1px solid var(--el-border-color-lighter);
  background-color: var(--el-bg-color);
}

.review-header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;

  &__title {
    font-weight: 600;
  }

  &__id {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}

// 抽屉 body 是纵向 flex 的剩余空间：这里横向撑满后两栏各自滚动
.review-body {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

// 分栏容器：流程条占顶部一行，中间 AI 意见主区域 + 右侧审核记录，各自滚动
.review-columns {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 12px;
}

.review-empty {
  margin: auto;
}

.review-main {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  // 给滚动条留出独立槽位：吸顶的 AI 审核意见栏在滚动条左侧收口，不贴着/不盖住滚动条
  scrollbar-gutter: stable;
  padding-right: 6px;
  display: flex;
  flex-direction: column;
}

.review-version-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 10px;
  margin-bottom: 10px;
  padding: 8px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background-color: var(--el-bg-color);
  font-size: 13px;

  &__label {
    font-weight: 600;
    color: var(--el-text-color-regular);
  }

  &__hint {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}

// ---------- 右栏：上方审核处理 + 下方只读审核记录（白卡，与左侧 AI 审核意见卡同一描边/圆角） ----------
.review-side {
  flex-shrink: 0;
  width: 360px;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background-color: var(--el-bg-color);
}

.review-decision {
  flex-shrink: 0;
  padding: 14px 16px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);

  &__head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin-bottom: 10px;
  }

  &__title {
    font-size: 14px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__hint {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}

.review-history {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 16px 18px;
  scrollbar-gutter: stable;

  &__more {
    display: flex;
    justify-content: center;
    margin-top: 2px;
  }
}

.review-side__head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 10px;
}

.review-side__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.review-side__count {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.review-remark-tip {
  margin-top: 8px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--el-text-color-secondary);
}

// 审核记录时间线：条目之间适度留白，时间戳弱化一档
.review-side :deep(.review-timeline) {
  margin-top: 0;
  padding-left: 2px;

  .el-timeline-item {
    padding-bottom: 14px;
  }

  .el-timeline-item:last-child {
    padding-bottom: 2px;
  }
}

.review-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 16px;
  width: 100%;

  &__info {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  // 正文含图片时的「已人工查看」确认：常驻操作栏，橙色提示，勾选后才能通过
  &__image-confirm {
    height: auto;
    font-size: 13px;
    color: var(--el-color-warning);
  }

  &__warn {
    margin-left: 4px;
    vertical-align: -2px;
    cursor: help;
  }

  &__hint {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--el-color-warning-dark-2);

    .el-icon {
      flex-shrink: 0;
      font-size: 13px;
    }
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-left: auto;
    flex-shrink: 0;
  }
}

// ---------- 全屏预览左侧的审核批注编辑卡（slot 内容，作用域样式随本组件） ----------
.preview-annotations-head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;

  &__title {
    flex-shrink: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--color-text-1, #1f2329);
  }

  &__count {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--color-text-3, #86909c);
  }

  &__ignore-all {
    flex-shrink: 0;
    margin-left: auto;
  }
}

.draft-card {
  --draft-tone: var(--el-color-danger);
  --draft-soft: var(--el-color-danger-light-9);

  &__head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 8px;
  }

  &__no {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 20px;
    height: 20px;
    padding: 0 5px;
    box-sizing: border-box;
    border-radius: 10px;
    background-color: var(--draft-soft);
    color: var(--draft-tone);
    font-size: 12px;
    font-weight: 600;
    line-height: 20px;
  }

  &__label {
    font-size: 13px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__status {
    margin-left: auto;
    font-size: 12px;
    color: var(--draft-tone);
  }

  &__quote {
    margin: 7px 0 8px;
    padding-left: 8px;
    border-left: 2px solid var(--el-border-color);
    font-size: 12px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  &__note {
    margin-bottom: 8px;
  }

  &__actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  &__hint {
    flex-basis: 100%;
    font-size: 11px;
    line-height: 1.5;
    color: var(--el-text-color-placeholder);
  }

  &.is-ignore {
    --draft-tone: var(--el-text-color-secondary);
    --draft-soft: var(--el-fill-color);
  }

  &.is-pending {
    --draft-tone: var(--el-color-danger);
    --draft-soft: var(--el-color-danger-light-9);
  }
}
</style>
