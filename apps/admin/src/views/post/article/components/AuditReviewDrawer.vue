<!-- 文章审核抽屉（分栏：左正文 / 右审核信息）。左侧自渲染快照正文（ArticlePreview 是全屏遮罩嵌不进抽屉，
     全屏版式经 preview 事件交给父级打开，图片放大也在全屏预览里——EP 的 Escape 处理不区分事件来源，
     抽屉里再盖非 EP 的图片放大层会让一次 ESC 关掉两层）；修改稿可切到「当前线上版本」对比。
     右侧：元信息（作者 / 类型 / 提交时间 / 文章状态 / 专栏与来源的变化）、AI 结论卡、同文章审核历史、
     处理区——待处理记录可填驳回理由并「通过并发布 / 驳回」（均有二次确认），已处理只读展示结论与审核人。
     打开即标记工作台待办已读；审核与重新分析成功后重拉当前记录，并通知父级刷新队列 -->
<template>
  <!-- previewOpen（父级的全屏预览开着）时关掉 ESC 关抽屉：EP 抽屉的 Escape 处理是全局监听，不区分事件来源，
       否则一次 ESC 会把全屏预览和抽屉一起关掉；点遮罩不关闭，避免驳回理由输到一半被误触丢掉（ESC / 关闭按钮仍可关） -->
  <el-drawer v-model="open" append-to-body class="drawer-full-width audit-review-drawer" :close-on-click-modal="false" :close-on-press-escape="!previewOpen" @closed="handleClosed">
    <template #header>
      <div class="review-header">
        <span class="review-header__title">文章审核</span>
        <template v-if="record">
          <dict-tag type="post_audit_record_status" :value="record.status" />
          <el-tag disable-transitions effect="plain" size="small">{{ kindLabel(record.kind) }}</el-tag>
          <span class="review-header__id">记录 #{{ record.id }}</span>
        </template>
      </div>
    </template>

    <!-- 抽屉 body 是纵向 flex 的剩余空间：这里撑满，左右两栏各自滚动 -->
    <div v-loading="loading" class="review-body">
      <el-empty v-if="!loading && !record" class="review-empty" description="审核记录不存在或已被删除" />

      <template v-else-if="record">
        <!-- 审核流程条：一眼看清这条记录走到哪一步、AI 有没有结论、通过后线上会变成什么样 -->
        <audit-flow :record="record" :ai-enabled="detail.aiEnabled" :live="detail.live" />

        <!-- 收起正文：整列正文隐藏，只在流程条下方留一条全宽工具栏，右栏吃满剩余宽度 -->
        <div v-if="bodyCollapsed" class="review-collapsed-bar">
          <span class="review-collapsed-bar__label">正文已收起</span>
          <div class="review-collapsed-bar__actions">
            <el-button :icon="Expand" link type="primary" @click="bodyCollapsed = false">展开正文</el-button>
            <el-button :icon="View" link type="primary" @click="handlePreview">全屏预览</el-button>
          </div>
        </div>

        <div class="review-columns" :class="{ 'is-body-collapsed': bodyCollapsed }">
        <!-- 左栏：正文（修改稿 / 当前线上版本）；收起时整列隐藏（v-show 保留已渲染内容与滚动位置） -->
        <section v-show="!bodyCollapsed" class="review-preview">
          <div class="preview-toolbar">
            <el-radio-group v-if="isRevision && detail.live" v-model="version" size="small">
              <el-radio-button value="snapshot">修改稿</el-radio-button>
              <el-radio-button value="live">当前线上版本</el-radio-button>
            </el-radio-group>
            <span v-else-if="isRevision" class="preview-toolbar__label">文章已删除，没有可对比的线上版本</span>
            <span v-else class="preview-toolbar__label">{{ kindLabel(record.kind) }}</span>
            <div class="preview-toolbar__actions">
              <el-button :icon="Fold" link type="primary" @click="bodyCollapsed = true">收起正文</el-button>
              <el-button :icon="View" link type="primary" @click="handlePreview">全屏预览</el-button>
            </div>
          </div>
          <!-- 正文用 v-show 而不是卸载：收起时保留已渲染的 Markdown/mermaid DOM 与滚动位置，展开不重排、不闪 -->
          <div v-show="!bodyCollapsed" class="preview-scroll">
            <article ref="bodyRef" class="preview-article">
              <h1 class="preview-title">{{ viewing.title }}</h1>
              <p v-if="viewing.desc" class="preview-desc">{{ viewing.desc }}</p>
              <img v-if="viewing.cover" alt="封面" class="preview-cover" :src="getImageUrl(viewing.cover)" />
              <!-- 正文来自用户输入：渲染器关闭了 raw HTML 透传（与文章预览同源），v-html 安全 -->
              <div class="markdown-body">
                <div v-html="previewHtml"></div>
              </div>
            </article>
          </div>
        </section>

        <!-- 右栏：审核信息 -->
        <aside class="review-side">
        <el-descriptions :column="bodyCollapsed ? 2 : 1" border class="review-meta" size="small">
            <el-descriptions-item label="作者">{{ record.authorName || '已注销用户' }}</el-descriptions-item>
            <el-descriptions-item label="类型">{{ kindLabel(record.kind) }}</el-descriptions-item>
            <el-descriptions-item label="提交时间">{{ formatTime(record.createTime) }}</el-descriptions-item>
            <el-descriptions-item label="文章状态">{{ articleStatusText }}</el-descriptions-item>
            <el-descriptions-item label="专栏">{{ subjectText }}</el-descriptions-item>
            <el-descriptions-item label="来源">{{ sourceText }}</el-descriptions-item>
          </el-descriptions>

          <audit-ai-card
            :ai-enabled="detail.aiEnabled"
            :ai-error="record.aiError"
            :ai-status="record.aiStatus"
            :categories="ruleCategories"
            :reanalyzable="isPending && detail.aiEnabled && record.aiStatus !== AuditAiStatusEnum.RUNNING"
            :reanalyzing="reanalyzing"
            :verdict="verdict"
            @reanalyze="handleReanalyze"
          />

          <div class="review-section">
            <div class="review-section__title">审核历史</div>
            <!-- 当前记录在最上，其下是同一篇文章的其它审核记录（最新在前） -->
            <el-timeline>
              <el-timeline-item v-for="item in timeline" :key="item.id" :timestamp="formatTime(item.createTime)" :type="timelineType(item.status)" placement="top">
                <div class="history-item">
                  <div class="history-item__head">
                    <dict-tag type="post_audit_record_status" :value="item.status" />
                    <span class="history-item__kind">{{ kindLabel(item.kind) }}</span>
                    <el-tag v-if="item.channel !== AuditChannelEnum.MANUAL" disable-transitions effect="plain" size="small" type="info">{{ channelLabel(item.channel) }}</el-tag>
                    <span v-if="item.id === record.id" class="history-item__current">当前记录</span>
                  </div>
                  <div class="history-item__title">{{ item.title }}</div>
                  <!-- 已办结的记录：谁处理的、何时办结；备注为驳回理由或自动通过的说明 -->
                  <div v-if="item.status !== AuditRecordStatusEnum.PENDING" class="history-item__meta">
                    {{ item.status === AuditRecordStatusEnum.WITHDRAWN ? '作者撤回' : `审核人 ${item.reviewerName || '—'}` }} · {{ formatTime(item.finishTime) }}
                  </div>
                  <div v-if="item.reviewRemark" class="history-item__remark">{{ item.reviewRemark }}</div>
                </div>
              </el-timeline-item>
            </el-timeline>
          </div>

          <div class="review-section">
            <div class="review-section__title">审核处理</div>

            <!-- 待处理：驳回理由（驳回必填，随系统通知发给作者；通过时选填，仅留作审核备注） -->
            <el-input
              v-if="isPending"
              ref="remarkRef"
              v-model="remark"
              :rows="4"
              maxlength="500"
              placeholder="驳回时必填：说明驳回原因，会通过系统通知发给作者；通过时选填，仅作审核备注"
              show-word-limit
              type="textarea"
            />

            <!-- 已处理：只读展示结论与审核人 -->
            <div v-else-if="record.status !== AuditRecordStatusEnum.WITHDRAWN" class="review-result">
              <div class="review-result__line">
                <dict-tag type="post_audit_record_status" :value="record.status" />
                <span>审核人：{{ record.reviewerName || '—' }}</span>
              </div>
              <div class="review-result__line">审核时间：{{ formatTime(record.reviewTime) }}</div>
              <div v-if="record.reviewRemark" class="review-result__remark">{{ record.reviewRemark }}</div>
            </div>
            <div v-else class="review-hint">作者已于 {{ formatTime(record.finishTime) }} 撤回本次提交，无需处理。</div>
          </div>
        </aside>
        </div>
      </template>
    </div>

    <template v-if="record" #footer>
      <div class="review-footer">
        <!-- 正文含图片：AI 只审文字，通过前必须由审核人确认已人工查看图片（服务端 review 接口同口径强校验）；
             确认项放到底部操作栏，避免埋在右栏滚动区里、用户只看到按钮变灰却不知道原因 -->
        <el-checkbox v-if="isPending && imageConfirmRequired" v-model="imagesReviewed" class="review-footer__image-confirm">
          我已人工查看正文中的 {{ imageCount }} 张图片，确认无违规
          <el-tooltip content="AI 不审核图片内容，请用右上角「全屏预览」逐张确认；驳回不受此限制" placement="top">
            <el-icon class="review-footer__warn"><WarningFilled /></el-icon>
          </el-tooltip>
        </el-checkbox>
        <div class="review-footer__actions">
          <template v-if="isPending">
            <el-button :loading="submitting" plain type="danger" @click="handleReject">驳 回</el-button>
            <el-tooltip :disabled="!imageConfirmRequired || imagesReviewed" content="正文含图片，请先勾选「已人工查看正文图片」" placement="top">
              <span>
                <el-button :disabled="imageConfirmRequired && !imagesReviewed" :loading="submitting" type="primary" @click="handleApprove">通过并发布</el-button>
              </span>
            </el-tooltip>
          </template>
          <el-button @click="open = false">关 闭</el-button>
        </div>
      </div>
    </template>
  </el-drawer>
</template>

<script setup>
import { Expand, Fold, View, WarningFilled } from '@element-plus/icons-vue';
import { createMarkdownRenderer, renderMermaidDiagrams } from '@nest-article/markdown';
import '@nest-article/markdown/style.css';
import {
  AuditAiStatusEnum,
  AuditChannelEnum,
  AuditRecordKindEnum,
  AuditRecordStatusEnum,
  AuditReviewActionEnum,
  AuditRiskLevelEnum,
  PublishStatusEnum,
} from '@nest-article/shared';

import { getArticle } from '@/api/post/article';
import { getArticleAudit, reanalyzeArticleAudit, reviewArticleAudit } from '@/api/post/audit';
import { getAuditRule } from '@/api/post/audit-rule';
import { listSubject } from '@/api/post/subject';
import { markTodoRead } from '@/api/post/workbench';
import { useDict } from '@/composables/useDict';
import { formatTime } from '@/utils/format';
import { getImageUrl } from '@/utils/image';
import { checkPermi } from '@/utils/permission';

import AuditAiCard from './AuditAiCard.vue';
import { channelLabel, riskLabel } from './auditOptions';
import { useAuditDict } from './useAuditDict';

// 流程图（G6 + 画布代码）走异步组件：抽屉打开后才下载独立 chunk，不进文章管理页首屏包。
// 占位高度必须与 auditFlowGraph.ts 的 AUDIT_FLOW_HEIGHT 一致，抽屉打开时不会因流程图加载而跳动；
// 这里不能 import auditFlowGraph.ts（它会静态带出 @antv/g6），否则拆包失效。
const AUDIT_FLOW_HEIGHT = 200;
const AuditFlowLoading = defineComponent({
  name: 'AuditFlowLoading',
  render: () =>
    h('div', {
      style: {
        height: `${AUDIT_FLOW_HEIGHT}px`,
        border: '1px solid var(--el-border-color-lighter)',
        borderRadius: '6px',
        backgroundColor: 'var(--el-fill-color-blank)'
      }
    })
});
const AuditFlow = defineAsyncComponent({
  loader: () => import('./AuditFlow.vue'),
  loadingComponent: AuditFlowLoading,
  delay: 0
});

// previewOpen：父级的全屏预览（ArticlePreview）正开着——此时 ESC 只关预览，不关抽屉（见模板上的 close-on-press-escape）
defineProps({
  previewOpen: { type: Boolean, default: false }
});

const emit = defineEmits(['success', 'preview']);

// 审核记录「类型」的文案：字典优先，字典缺失时回落到共享枚举文案（状态标签直接走 <dict-tag>）
const { kindLabel } = useAuditDict();

const { getDictLabel } = useDict('post_article_publish_status', 'post_article_source');

const open = ref(false);
const loading = ref(false);
const submitting = ref(false);
const reanalyzing = ref(false);
// 当前审核记录 id
const currentId = ref(null);
// 审核详情（record / live / history / aiEnabled）；加载失败为 null
const detail = ref(null);
const record = computed(() => detail.value?.record || null);
// 文章行当前的专栏 / 来源：与提交值对比看变化（无文章查看权限或文章已删时为 null）
const liveMeta = ref(null);
// 命中分类的名称取自分析时所用规则版本的分类：按 aiRuleId 取那一版规则（需要 post:auditRule:query），
// 没有权限或取不到时 AI 结论卡退回只显示分类 key
// 分析所用规则的风险分类：把 AI 命中的分类 key 显示成名称（取不到为空数组）
const ruleCategories = ref([]);
// 左栏显示的版本：snapshot 提交的内容 / live 当前线上版本
const version = ref('snapshot');
// 左栏正文是否收起（只在本抽屉生命周期内有效，每次打开重置为展开）
const bodyCollapsed = ref(false);
const remark = ref('');
const remarkRef = ref(null);
// 正文含图片时，通过前必须勾选「已人工查看图片」（AI 只审文字，服务端 review 接口也校验该声明）
const imagesReviewed = ref(false);

const isPending = computed(() => record.value?.status === AuditRecordStatusEnum.PENDING);
const imageCount = computed(() => Number(record.value?.imageCount) || 0);
// 只有待处理且正文含图片时才要求确认；驳回不受限制
const imageConfirmRequired = computed(() => isPending.value && imageCount.value > 0);
const isRevision = computed(() => record.value?.kind === AuditRecordKindEnum.REVISION);

// 打开时的 AI 分析状态：停留期间有变化（结论补上）则关闭时通知队列刷新
const aiStatusOnOpen = ref(undefined);
let needRefresh = false;

// 当前记录在最上，其后是同一篇文章的其它审核记录（服务端已按最新在前返回）
const timeline = computed(() => (record.value ? [record.value, ...(detail.value?.history || [])] : []));

// ---------- 左栏正文 ----------
const viewing = computed(() => {
  if (version.value === 'live' && detail.value?.live) return detail.value.live;
  const r = record.value || {};
  return { title: r.title, desc: r.desc, cover: r.cover, content: r.content || '' };
});

// 正文渲染与文章预览同源（@nest-article/markdown）
const renderer = createMarkdownRenderer();
const bodyRef = ref(null);
const previewHtml = ref('');

watch(
  () => viewing.value.content || '',
  (source) => {
    previewHtml.value = renderer.render(source);
  },
  { immediate: true }
);

// mermaid 图表懒加载渲染（只有正文含 ```mermaid 时才加载依赖）；切换版本后重新执行，失败不影响阅读
watch(previewHtml, async () => {
  await nextTick();
  if (!bodyRef.value) return;
  try {
    await renderMermaidDiagrams(bodyRef.value);
  } catch (error) {
    console.warn('[AuditReviewDrawer] mermaid 渲染失败:', error);
  }
});

// ---------- 右栏信息 ----------
// 文章当前的发布状态：服务端在文章已删时回 null
const articleStatusText = computed(() => {
  const status = record.value?.articlePublishStatus;
  if (status === null || status === undefined) return '文章已删除';
  return getDictLabel('post_article_publish_status', status) || '—';
});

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

const sourceText = computed(() => {
  const r = record.value;
  if (!r) return '';
  const submitted = getDictLabel('post_article_source', r.source) || '未设置';
  const liveSource = liveMeta.value?.source;
  return isRevision.value && liveSource && liveSource !== r.source ? `${submitted}（原：${getDictLabel('post_article_source', liveSource)}）` : submitted;
});

// 审核记录上的 AI 列 → AI 结论卡的 verdict 形状（与试跑接口的 AuditAiVerdict 同构）
const verdict = computed(() => {
  const r = record.value;
  if (!r || r.aiStatus !== AuditAiStatusEnum.DONE) return null;
  return {
    riskLevel: r.riskLevel,
    tags: r.riskTags || [],
    reason: r.aiReason || '',
    hits: r.aiHits || [],
    truncated: r.aiTruncated === '1',
    imageCount: r.imageCount || 0,
    model: r.aiModel || undefined,
    ruleId: r.aiRuleId ?? undefined
  };
});

const timelineType = (status) => ({ [AuditRecordStatusEnum.APPROVED]: 'success', [AuditRecordStatusEnum.REJECTED]: 'error', [AuditRecordStatusEnum.PENDING]: 'warning' }[status] || 'info');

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

    // 附带信息：线上文章当前的专栏 / 来源（对比提交值）、分析所用规则的分类（显示分类名称）、专栏名称。
    // 都是无权限 / 查不到就降级展示的次要信息，静默请求、不阻塞正文
    const canCompare = isRevision.value && checkPermi(['post:article:query']);
    // 按 id 取规则版本需要 post:auditRule:query，没有权限时命中分类只显示 key
    const canLoadRule = !!data.record.aiRuleId && checkPermi(['post:auditRule:query']);
    const [article, categories] = await Promise.all([
      canCompare ? getArticle(data.record.articleId, { showMsg: false }).then((r) => r.data || null, () => null) : Promise.resolve(null),
      canLoadRule ? getAuditRule(data.record.aiRuleId, { showMsg: false }).then((r) => r.data?.categories || [], () => []) : Promise.resolve([]),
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
  if (!val) stopPolling();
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
  bodyCollapsed.value = false;
  remark.value = '';
  imagesReviewed.value = false;
  aiStatusOnOpen.value = undefined;
  needRefresh = false;
  open.value = true;
  // 打开即视为已读：标记失败静默——与举报 / 反馈管理页同口径（POST /post/workbench/read，服务端幂等）
  markTodoRead({ source: 'audit', id }).catch(() => {});
  await loadDetail();
};

const handleClosed = () => {
  stopPolling();
  // 停留期间 AI 结论有更新（队列的风险列与排序会变）：通知队列刷新
  if (needRefresh) emit('success');
  needRefresh = false;
};

// ---------- 审核动作 ----------
const confirmDialog = (message, title, confirmButtonText) =>
  ElMessageBox.confirm(h('div', { style: 'white-space: pre-line;' }, message), title, {
    confirmButtonText,
    cancelButtonText: '取消',
    type: 'warning'
  }).then(
    () => true,
    () => false
  );

// 文章当前是否已下架：已下架的文章通过时保持下架（举报下架的内容不能借审核重新上线），确认框与结果提示据此说明
const isOffline = computed(() => record.value?.articlePublishStatus === PublishStatusEnum.OFFLINE);

const targetName = computed(() => (isRevision.value ? '这份修改稿' : '这篇首次提交的文章'));

const approveEffect = computed(() => {
  if (isOffline.value) return '文章当前已下架，通过后只更新内容，不会重新上架。';
  return isRevision.value ? '通过后线上内容将替换为这份修改稿。' : '通过后文章将对外发布。';
});

// AI 给出中 / 高风险时在确认框里再提醒一次（结论只是参考，但值得审核人看一眼理由）
const aiTip = computed(() => {
  const r = record.value;
  if (!verdict.value || ![AuditRiskLevelEnum.MEDIUM, AuditRiskLevelEnum.HIGH].includes(r.riskLevel)) return '';
  return `AI 提示${riskLabel(r.riskLevel)}：${r.aiReason || '未给出理由'}\n请确认已人工核对正文。`;
});

const handleApprove = async () => {
  if (imageConfirmRequired.value && !imagesReviewed.value) {
    ElMessage.warning('正文含图片，请先勾选「已人工查看正文图片」');
    return;
  }
  const ok = await confirmDialog([`确认通过${targetName.value}「${record.value.title}」？${approveEffect.value}`, aiTip.value].filter(Boolean).join('\n'), '通过确认', '确定通过');
  if (ok) await submitReview(AuditReviewActionEnum.APPROVE);
};

const handleReject = async () => {
  // 驳回理由必填（服务端同口径校验，前端先拦一层）；理由会随系统通知发给作者
  if (!remark.value.trim()) {
    ElMessage.warning('请填写驳回理由');
    remarkRef.value?.focus();
    return;
  }
  const ok = await confirmDialog(`确认驳回${targetName.value}「${record.value.title}」？驳回理由会通过系统通知发给作者。`, '驳回确认', '确定驳回');
  if (ok) await submitReview(AuditReviewActionEnum.REJECT);
};

const submitReview = async (action) => {
  const approve = action === AuditReviewActionEnum.APPROVE;
  submitting.value = true;
  try {
    await reviewArticleAudit({
      auditId: record.value.id,
      action,
      remark: remark.value.trim() || undefined,
      // 正文含图片时把「已人工查看图片」的声明带给服务端（服务端会强校验）
      imagesReviewed: approve && imageConfirmRequired.value ? imagesReviewed.value : undefined,
    });
    ElMessage.success(approve ? (isOffline.value ? '审核通过，文章保持已下架' : '审核通过并发布') : '已驳回');
    emit('success');
    // 重拉当前记录：转为只读的结论展示
    await loadDetail(true);
  } catch {
    // 业务失败（如已被并发处理）由请求层统一弹出；重拉详情同步成最新状态，避免对着过期状态重复操作
    await loadDetail(true);
  } finally {
    submitting.value = false;
  }
};

const handleReanalyze = async () => {
  reanalyzing.value = true;
  try {
    await reanalyzeArticleAudit(record.value.id);
    ElMessage.success('已重新排队分析，结论稍后自动刷新');
    await loadDetail(true);
  } catch {
    /* 失败（AI 未接入 / 分析进行中 / 审核已结束）由请求层统一弹出 */
  } finally {
    reanalyzing.value = false;
  }
};

// 全屏预览交给父级（ArticlePreview 是全屏遮罩，不能嵌在抽屉里）：预览左栏当前显示的版本
const handlePreview = () => {
  const r = record.value;
  // 线上版本的专栏取文章行当前值；取不到（无文章查看权限）时退回提交值
  const live = version.value === 'live' && detail.value?.live ? liveMeta.value : null;
  emit('preview', {
    id: r.articleId,
    userId: r.userId,
    author: r.authorName || '',
    title: viewing.value.title,
    content: viewing.value.content || '',
    cover: viewing.value.cover || '',
    publishTime: version.value === 'live' ? detail.value?.live?.publishTime || '' : '',
    subjectTitle: subjectTitle(live?.subjectId ?? r.subjectId)
  });
};

defineExpose({ openAudit });
</script>

<style lang="scss" scoped>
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

// 抽屉 body 是纵向 flex 的剩余空间（定高），这里撑满后左右两栏各自滚动
.review-body {
  position: relative;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

// 分栏容器：流程条占顶部一行，左右两栏在剩余空间里各自滚动
.review-columns {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 20px;
}

.review-empty {
  margin: auto;
}

// ---------- 左栏：正文 ----------
.review-preview {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background-color: var(--el-bg-color);
  overflow: hidden;
}

.preview-toolbar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);

  &__label {
    font-size: 13px;
    color: var(--el-text-color-secondary);
  }

  // 右侧按钮组：收起 / 展开 + 全屏预览
  &__actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
}

// 正文收起：左栏缩成一行紧凑占位并改为顶部对齐，右栏吃掉剩余宽度（收起状态不持久化，打开抽屉重置）
// 收起正文后左栏整列隐藏，右栏占满剩余宽度（元信息同时切成两列展示，避免单行过长）
.review-columns.is-body-collapsed .review-side {
  flex: 1 1 0;
  width: auto;
  min-width: 0;
}

// 收起态的整宽工具栏：贴合内容区顶部，像工具条而不是悬空卡片
.review-collapsed-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  height: 44px;
  padding: 0 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background-color: var(--el-fill-color-lighter);

  &__label {
    font-size: 13px;
    color: var(--el-text-color-secondary);
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 12px;
  }
}

.preview-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

// .markdown-body 的版式来自 @nest-article/markdown/style.css（与前台文章页、文章预览同源）
.preview-article {
  max-width: 860px;
  margin: 0 auto;
  padding: 24px 28px 48px;
}

.preview-title {
  margin: 0 0 8px;
  font-size: 24px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--el-text-color-primary);
  overflow-wrap: anywhere;
}

.preview-desc {
  margin: 0 0 16px;
  font-size: 14px;
  line-height: 22px;
  white-space: pre-wrap;
  color: var(--el-text-color-regular);
  overflow-wrap: anywhere;
}

.preview-cover {
  display: block;
  width: 100%;
  max-height: 360px;
  object-fit: cover;
  border-radius: 8px;
  margin-bottom: 20px;
}

// ---------- 右栏：审核信息 ----------
.review-side {
  flex-shrink: 0;
  width: 400px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  overflow-y: auto;
}

.review-section__title {
  margin-bottom: 10px;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.history-item {
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
  padding: 2px 0 6px;

  &__head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 10px;
  }

  &__kind {
    padding-left: 2px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  // 「当前记录」做成胶囊徽标：与状态标签同一行但不抢视线
  &__current {
    padding: 0 8px;
    border-radius: 10px;
    background-color: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
    font-size: 12px;
    line-height: 20px;
  }

  &__title {
    margin-top: 8px;
    color: var(--el-text-color-primary);
    overflow-wrap: anywhere;
  }

  &__meta {
    margin-top: 6px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  // 备注灰底块：驳回理由 / 自动通过的说明
  &__remark {
    margin-top: 8px;
    padding: 8px 10px;
    border-radius: 6px;
    background-color: var(--el-fill-color-light);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
}

// 审核历史时间线：条目之间留出呼吸感，时间戳弱化一档
.review-side :deep(.el-timeline) {
  padding-left: 2px;

  .el-timeline-item {
    padding-bottom: 18px;
  }

  .el-timeline-item:last-child {
    padding-bottom: 2px;
  }

  .el-timeline-item__timestamp {
    margin-bottom: 6px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}

.review-result {
  font-size: 13px;
  color: var(--el-text-color-regular);

  &__line {
    display: flex;
    align-items: center;
    gap: 8px;
    line-height: 24px;
  }

  &__remark {
    margin-top: 6px;
    padding: 6px 8px;
    border-radius: 4px;
    background-color: var(--el-fill-color-light);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
}

.review-hint {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.review-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;

  // 正文含图片时的「已人工查看」确认：常驻操作栏，橙色提示，勾选后才能通过
  &__image-confirm {
    font-size: 13px;
    color: var(--el-color-warning);
  }

  &__warn {
    margin-left: 4px;
    vertical-align: -2px;
    cursor: help;
  }

  &__actions {
    display: flex;
    gap: 12px;
    margin-left: auto;
  }
}
</style>
