<!-- 审核流程条（审核抽屉顶部）：用 AntV G6 把「提交 → AI 参考 → 人工审核 →（通过 / 驳回）」画成
     固定拓扑的流程图，让审核人一眼看出这条记录走到哪一步、AI 有没有给结论、通过后线上会变成什么样。
     人工审核之后两条分支都画出来：实际走的那条按结果高亮（流动虚线），另一条灰显，避免一条直线看不出走向；
     驳回分支再往后接「退回作者 →（修改后）作者重新提交 →（重新送审）提交」的闭环，驳回态整圈亮起。
     当前步骤是静态高亮（主蓝描边 + 固定柔光），只有边做流动虚线动画，节点不闪。
     语义（节点状态 / 文案）由本文件从 record 计算并走字典文案（useAuditDict），
     渲染（固定坐标、配色、节点/边形状、动画）在同目录 auditFlowGraph.ts。
     画布纯展示不绑定交互；抽屉隐藏时暂停动画循环，卸载时销毁图并清掉观察器。 -->
<template>
  <div v-if="record" ref="rootRef" class="audit-flow" :style="{ height: `${AUDIT_FLOW_HEIGHT}px` }">
    <div ref="canvasRef" class="audit-flow__canvas" />
  </div>
</template>

<script setup lang="ts">
import { Graph } from '@antv/g6';
import { AuditAiStatusEnum, AuditRecordKindEnum, AuditRecordStatusEnum, PublishStatusEnum } from '@nest-article/shared';
import dayjs from 'dayjs';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { AUDIT_FLOW_HEIGHT, applyAuditFlowMotion, auditFlowMotionOf, buildAuditFlowGraphData, createAuditFlowGraphOptions } from './auditFlowGraph';
import { riskLabel } from './auditOptions';
import { useAuditDict } from './useAuditDict';

import type { AuditFlowEdgeView, AuditFlowNodeView, AuditFlowView } from './auditFlowGraph';

const props = defineProps<{
  /** 审核记录（detail.record，含 status / kind / aiStatus / 风险等级与各时间） */
  record: Record<string, any> | null;
  /** AI 是否已接入（detail.aiEnabled）：未接入时 AI 节点置灰 */
  aiEnabled?: boolean;
  /** 文章当前线上行（detail.live）：用于判断通过后是否真的上线 */
  live?: Record<string, any> | null;
}>();

// 状态 / 类型 / AI 分析状态的中文文案统一走字典（管理员改字典后流程条与队列、抽屉保持同一套说法）
const { aiStatusLabel, kindLabel, statusLabel } = useAuditDict();

/** 时间文案：当天只显示 时分，跨天补上 月-日（节点说明只有一行，省空间） */
const formatMoment = (value?: string | null) => {
  if (!value) return '';
  const moment = dayjs(value);
  return moment.isSame(dayjs(), 'day') ? moment.format('HH:mm') : moment.format('MM-DD HH:mm');
};

/** 根据审核记录计算流程图语义：节点状态 + 两行文案 + 每条边的色调/动画 */
const view = computed<AuditFlowView | null>(() => {
  const record = props.record;
  if (!record) return null;

  const isPending = record.status === AuditRecordStatusEnum.PENDING;
  const isApproved = record.status === AuditRecordStatusEnum.APPROVED;
  const isRejected = record.status === AuditRecordStatusEnum.REJECTED;
  const isRevision = record.kind === AuditRecordKindEnum.REVISION;
  // 通过时以线上文章的发布状态为准：已下架的文章通过后不会自动重新上线（举报下架的内容不能借审核再次公开）
  const publishStatus = props.live?.publishStatus ?? record.articlePublishStatus ?? null;

  const submittedAt = formatMoment(record.createTime);
  const submitHint = [kindLabel(record.kind), submittedAt].filter(Boolean).join(' · ') || '已提交';

  // ---------- 节点 ----------
  const nodes: AuditFlowNodeView[] = [
    // 提交节点：类型与时间（修改稿时类型文案是「修改已发布文章」，一眼能分清首发布/修改稿）
    { id: 'submit', title: '提交', hint: submitHint, state: 'done' },
  ];

  // AI 节点只是参考：未启用、分析失败都只影响本节点配色，不阻塞人工审核
  let aiNode: AuditFlowNodeView;
  if (!props.aiEnabled || record.aiStatus === AuditAiStatusEnum.DISABLED) {
    aiNode = { id: 'ai', title: 'AI 参考', hint: `${aiStatusLabel(AuditAiStatusEnum.DISABLED)}，不影响人工审核`, state: 'muted' };
  } else if (record.aiStatus === AuditAiStatusEnum.RUNNING) {
    aiNode = { id: 'ai', title: 'AI 参考', hint: aiStatusLabel(AuditAiStatusEnum.RUNNING), state: 'current' };
  } else if (record.aiStatus === AuditAiStatusEnum.DONE) {
    const risk = riskLabel(record.riskLevel) || '未标风险';
    aiNode = { id: 'ai', title: 'AI 参考', hint: `${risk}${record.aiTruncated === '1' ? ' · 正文已截断' : ''}`, state: 'done' };
  } else if (record.aiStatus === AuditAiStatusEnum.FAILED) {
    aiNode = { id: 'ai', title: 'AI 参考', hint: `${aiStatusLabel(AuditAiStatusEnum.FAILED)}，不影响人工审核`, state: 'error' };
  } else {
    aiNode = { id: 'ai', title: 'AI 参考', hint: aiStatusLabel(AuditAiStatusEnum.PENDING), state: 'pending' };
  }
  nodes.push(aiNode);

  // 人工审核：待审核时是当前步骤（静态主蓝高亮）；撤回则在人工审核前就结束了
  let reviewNode: AuditFlowNodeView;
  if (isPending) {
    reviewNode = { id: 'review', title: '人工审核', hint: '等待人工结论', state: 'current' };
  } else if (isApproved) {
    reviewNode = { id: 'review', title: '人工审核', hint: `${record.reviewerName || '—'} · ${statusLabel(AuditRecordStatusEnum.APPROVED)}`, state: 'done' };
  } else if (isRejected) {
    reviewNode = { id: 'review', title: '人工审核', hint: `${record.reviewerName || '—'} · ${statusLabel(AuditRecordStatusEnum.REJECTED)}`, state: 'error' };
  } else {
    reviewNode = { id: 'review', title: '人工审核', hint: `作者${statusLabel(AuditRecordStatusEnum.WITHDRAWN)}，未处理`, state: 'muted' };
  }
  nodes.push(reviewNode);

  // ---------- 两条分支：通过 → 发布上线 / 驳回 → 退回作者 ----------
  const approveHint = isApproved
    ? publishStatus === PublishStatusEnum.OFFLINE
      ? '结论生效，文章保持下架'
      : isRevision
        ? '修改稿已替换线上内容'
        : '文章已发布，对外可见'
    : isPending
      ? '通过后自动发布'
      : '本次未走这条分支';
  nodes.push({ id: 'approve', title: '发布上线', hint: approveHint, state: isApproved ? 'done' : isPending ? 'pending' : 'muted', });

  const rejectHint = isRejected ? (isRevision ? '修改稿退回作者，线上仍是旧版' : '退回作者修改，未公开发布') : isPending ? '驳回后通知作者修改' : '本次未走这条分支';
  nodes.push({ id: 'reject', title: '退回作者', hint: rejectHint, state: isRejected ? 'error' : isPending ? 'pending' : 'muted' });

  // ---------- 退回闭环：退回作者 →（修改后）作者重新提交 →（重新送审）提交 ----------
  // 真实流程里作者改完会重新提交，回到「提交」；只有驳回态亮起这一圈（警告 / 危险色），
  // 待审核 / 已通过 / 已撤回则和没走的分支一样灰显，但说明文字仍可读
  nodes.push({
    id: 'resubmit',
    title: '作者重新提交',
    hint: isRejected ? '等待作者修改后重新送审' : '本次未走这条分支',
    state: isRejected ? 'warning' : 'muted',
  });

  // ---------- 边 ----------
  const nodeState = (id: string) => nodes.find((node) => node.id === id)?.state;
  /** 主干边：目标步骤正在处理→主题色流动虚线；已办结→绿色实线；排队/未启用→灰色虚线 */
  const trunkEdge = (id: string, source: string, target: string): AuditFlowEdgeView => {
    const targetState = nodeState(target);
    const sourceState = nodeState(source);
    if (targetState === 'current') return { id, source, target, tone: 'primary', animated: true };
    if (targetState === 'done' || targetState === 'error') return { id, source, target, tone: 'success', animated: false };
    if (sourceState === 'done' && targetState === 'pending') return { id, source, target, tone: 'muted', animated: false };
    return { id, source, target, tone: 'muted', animated: false };
  };

  const edges: AuditFlowEdgeView[] = [
    trunkEdge('submit-ai', 'submit', 'ai'),
    trunkEdge('ai-review', 'ai', 'review'),
    // 分叉：实际走的那条高亮并做流动虚线，没走的那条灰色虚线（两条都画才看得出分叉）
    { id: 'review-approve', source: 'review', target: 'approve', label: '通过', tone: isApproved ? 'success' : 'muted', animated: isApproved },
    { id: 'review-reject', source: 'review', target: 'reject', label: '驳回', tone: isRejected ? 'danger' : 'muted', animated: isRejected },
    // 闭环：退回作者 → 作者重新提交 → 提交。驳回态这一圈用危险 / 警告色 + 流动虚线；
    // 回环边（作者重新提交 → 提交）用正交折线从下排绕回上排，见 auditFlowGraph.ts 的 AuditFlowLoopbackEdge
    { id: 'reject-resubmit', source: 'reject', target: 'resubmit', label: '修改后', tone: isRejected ? 'danger' : 'muted', animated: isRejected },
    { id: 'resubmit-submit', source: 'resubmit', target: 'submit', shape: 'loopback', label: '重新送审', tone: isRejected ? 'warning' : 'muted', animated: isRejected },
  ];

  return { nodes, edges };
});

// ---------- G6 生命周期 ----------
const rootRef = ref<HTMLDivElement>();
const canvasRef = ref<HTMLDivElement>();

let graph: Graph | null = null;
/** 当前画布宽度（resize 用，避免同一个宽度反复 resize） */
let graphWidth = 0;
/** 动画循环句柄与起始时间（虚线流动按已流逝时间计算，掉帧时速度不变） */
let rafId = 0;
let animationStart = 0;
let lastFrameAt = 0;
/** graph.draw 是异步的：同一时刻只保留一个绘制任务，避免逐帧绘制堆叠 */
let drawing = false;
/** 抽屉隐藏（不在视口内）时暂停动画，避免后台空转 */
let visible = true;
/** 串行化数据刷新：G6 的 render/draw 都是异步的，切换记录时多次触发要排队而不是并发 */
let syncing = false;
let syncQueued = false;

let resizeObserver: ResizeObserver | null = null;
let intersectionObserver: IntersectionObserver | null = null;

/** 容器当前可用宽度（隐藏时为 0，交给可见性/尺寸观察器稍后重试） */
const canvasWidth = () => {
  const width = rootRef.value?.clientWidth ?? 0;
  return width >= 1 ? Math.round(width) : 0;
};

/** 逐帧目标：只有激活的边（流动虚线）；当前节点高亮是静态样式，不参与动画 */
const motion = computed(() => (view.value ? auditFlowMotionOf(view.value) : { edgeIds: [] }));

const hasMotion = () => motion.value.edgeIds.length > 0;

/** 只重绘一次：绘制期间新的样式改动留在 model 里，等本次 draw 结束后的下一帧带走 */
const redraw = () => {
  if (!graph || graph.destroyed || drawing) return;
  drawing = true;
  void graph
    .draw()
    .catch(() => undefined)
    .finally(() => {
      drawing = false;
    });
};

const stopAnimation = () => {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
  lastFrameAt = 0;
};

const animationFrame = (timestamp: number) => {
  rafId = requestAnimationFrame(animationFrame);
  if (!graph || graph.destroyed) return;
  // 数据刷新期间不动画：等 setData + draw 落定后再继续，避免和刷新抢同一批元素
  if (syncing) return;
  // ~30fps 足够表现虚线流动，省 CPU；时间差封顶防止切回标签页时跳变
  if (lastFrameAt && timestamp - lastFrameAt < 33) return;
  const elapsed = timestamp - animationStart;
  lastFrameAt = timestamp;
  applyAuditFlowMotion(graph, motion.value, elapsed);
  redraw();
};

/** 有动画目标且画布可见时才转 rAF，否则完全停掉（静态图不空转） */
const refreshAnimation = () => {
  if (!graph || graph.destroyed || !visible || !hasMotion()) {
    stopAnimation();
    return;
  }
  if (!rafId) {
    animationStart = performance.now();
    lastFrameAt = 0;
    rafId = requestAnimationFrame(animationFrame);
  }
};

const destroyGraph = () => {
  stopAnimation();
  if (graph) {
    graph.destroy();
    graph = null;
  }
  graphWidth = 0;
  drawing = false;
};

/** 一次完整的数据同步：首次建图 / 宽度变化时 resize / 其余情况 setData 后重绘（不销毁重建） */
const applyGraph = async () => {
  const current = view.value;
  if (!current) {
    destroyGraph();
    return;
  }
  await nextTick();
  if (graph?.destroyed) graph = null;
  const currentView = view.value;
  const element = canvasRef.value;
  const width = canvasWidth();
  if (!currentView || !element || !width) return;
  const data = buildAuditFlowGraphData(currentView, width);

  if (!graph) {
    graph = new Graph({
      container: element,
      width,
      height: AUDIT_FLOW_HEIGHT,
      data,
      ...createAuditFlowGraphOptions(),
    });
    graphWidth = width;
    try {
      await graph.render();
    } catch {
      // 容器在渲染前被卸载（抽屉快速关闭）时忽略，下一次可见时会重新建图
    }
    refreshAnimation();
    return;
  }

  if (width !== graphWidth) {
    graphWidth = width;
    graph.resize(width, AUDIT_FLOW_HEIGHT);
  }
  graph.setData(data);
  await graph.draw().catch(() => undefined);
  refreshAnimation();
};

const syncGraph = () => {
  if (syncing) {
    syncQueued = true;
    return;
  }
  syncing = true;
  void (async () => {
    try {
      do {
        syncQueued = false;
        await applyGraph();
      } while (syncQueued);
    } finally {
      syncing = false;
    }
  })();
};

/** 抽屉 / 窗口宽度变化：只改画布尺寸并按新宽度重算坐标，不重建图 */
const handleResize = () => {
  if (!graph || graph.destroyed) return;
  const width = canvasWidth();
  if (!width || width === graphWidth) return;
  syncGraph();
};

/** 抽屉被移出视口（关闭动画 / display:none）时暂停动画；回来时恢复 */
const handleVisibility = (entries: IntersectionObserverEntry[]) => {
  visible = Boolean(entries[0]?.isIntersecting);
  if (visible) refreshAnimation();
  else stopAnimation();
};

onMounted(async () => {
  if (typeof ResizeObserver !== 'undefined' && rootRef.value) {
    resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(rootRef.value);
  }
  if (typeof IntersectionObserver !== 'undefined' && rootRef.value) {
    intersectionObserver = new IntersectionObserver(handleVisibility);
    intersectionObserver.observe(rootRef.value);
  }
  await nextTick();
  syncGraph();
});

// 记录 / AI 开关 / 线上行任何变化都重算语义；字典文案补上时也会触发（view 里读了字典 ref）
watch(view, syncGraph);

onBeforeUnmount(() => {
  syncQueued = false;
  resizeObserver?.disconnect();
  intersectionObserver?.disconnect();
  resizeObserver = null;
  intersectionObserver = null;
  destroyGraph();
});
</script>

<style lang="scss" scoped>
// 流程条外框与抽屉其它卡片保持同一套描边 / 圆角
.audit-flow {
  width: 100%;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background-color: var(--el-fill-color-blank);
  overflow: hidden;
}

// G6 画布撑满外框；只做展示、不参与鼠标交互（避免挡住抽屉滚动 / 选中）
.audit-flow__canvas {
  width: 100%;
  height: 100%;
  pointer-events: none;
}
</style>
