<!-- 审核流程条（审核抽屉顶部）：用原生 SVG 折线 + HTML 节点 + CSS 动画把「提交 → AI 参考 → 人工审核 →（通过 / 驳回）」画成
     固定拓扑的流程图，让审核人一眼看出这条记录走到哪一步、AI 有没有给结论、通过后线上会变成什么样。
     人工审核之后两条分支都画出来：实际走的那条按结果高亮（流动虚线），另一条灰显，避免一条直线看不出走向；
     驳回分支再往后接「退回作者 →（修改后）作者重新提交 →（重新送审）提交」的闭环，驳回态整圈亮起。
     当前步骤是静态高亮（主蓝描边 + 固定柔光），只有边做流动虚线动画，节点不闪。
     语义（节点状态 / 文案）由本文件从 record 计算并走字典文案（useAuditDict），
     坐标与边路径在同目录 auditFlowLayout.ts；渲染无第三方图形库依赖（不再下载 G6），
      边动画交给 CSS，无 JS 逐帧循环。 -->
<template>
  <div v-if="record" ref="rootRef" class="audit-flow" :style="{ height: `${AUDIT_FLOW_HEIGHT}px` }" role="group" aria-label="审核流程图">
    <div v-if="scene" class="audit-flow__scene" :style="{ width: `${scene.width}px`, height: `${AUDIT_FLOW_HEIGHT}px` }">
      <svg class="audit-flow__edges" :width="scene.width" :height="AUDIT_FLOW_HEIGHT" :viewBox="`0 0 ${scene.width} ${AUDIT_FLOW_HEIGHT}`" aria-hidden="true">
        <g v-for="edge in scene.edges" :key="edge.id" class="audit-flow__edge" :class="`is-${edge.tone}`">
          <path :d="edge.d" class="audit-flow__edge-line" :class="{ 'is-dashed': edge.dashed, 'is-animated': edge.animated }" />
          <polygon :points="edge.arrow" class="audit-flow__edge-arrow" />
        </g>
      </svg>
      <div
        v-for="node in scene.nodes"
        :key="node.id"
        class="audit-flow__node"
        :class="`is-${node.state}`"
        :style="{ left: `${node.left}px`, top: `${node.top}px`, width: `${node.width}px`, height: `${node.height}px` }"
      >
        <span class="audit-flow__mark" aria-hidden="true">{{ node.mark }}</span>
        <span class="audit-flow__text">
          <span class="audit-flow__title">{{ node.title }}</span>
          <span class="audit-flow__hint">{{ node.hint }}</span>
        </span>
      </div>
      <template v-for="edge in scene.edges" :key="`label-${edge.id}`">
        <span
          v-if="edge.label"
          class="audit-flow__label"
          :class="`is-${edge.tone}`"
          :style="{ left: `${edge.labelX}px`, top: `${edge.labelY}px` }"
        >{{ edge.label }}</span>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { AuditAiStatusEnum, AuditRecordKindEnum, AuditRecordStatusEnum, PublishStatusEnum } from '@nest-article/shared';
import dayjs from 'dayjs';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { AUDIT_FLOW_HEIGHT, buildAuditFlowScene } from './auditFlowLayout';
import { riskLabel } from './auditOptions';
import { useAuditDict } from './useAuditDict';

import type { AuditFlowEdgeView, AuditFlowNodeView, AuditFlowView } from './auditFlowLayout';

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
    // 回环边（作者重新提交 → 提交）用正交折线从下排绕回上排，折点见 auditFlowLayout.ts 的 loopbackPoints
    { id: 'reject-resubmit', source: 'reject', target: 'resubmit', label: '修改后', tone: isRejected ? 'danger' : 'muted', animated: isRejected },
    { id: 'resubmit-submit', source: 'resubmit', target: 'submit', shape: 'loopback', label: '重新送审', tone: isRejected ? 'warning' : 'muted', animated: isRejected },
  ];

  return { nodes, edges };
});

// ---------- 原生渲染：只需要测容器宽度 + 用纯函数算坐标 ----------
const rootRef = ref<HTMLDivElement>();
/** 容器内容宽度：ResizeObserver 驱动，宽度变化时重新计算坐标（极窄时按原规则右侧裁切） */
const containerWidth = ref(0);

/** 场景纯数据：节点坐标、边折线、箭头与标签位置；数据或宽度变化时自动重算 */
const scene = computed(() => {
  const current = view.value;
  if (!current || containerWidth.value < 1) return null;
  return buildAuditFlowScene(current, containerWidth.value);
});

let resizeObserver: ResizeObserver | null = null;

const measureWidth = () => {
  const width = Math.round(rootRef.value?.clientWidth ?? 0);
  if (width !== containerWidth.value) containerWidth.value = width;
};

onMounted(() => {
  measureWidth();
  if (typeof ResizeObserver !== 'undefined' && rootRef.value) {
    resizeObserver = new ResizeObserver(measureWidth);
    resizeObserver.observe(rootRef.value);
  }
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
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

.audit-flow__scene {
  position: relative;
  margin: 0 auto;
  pointer-events: none;
  font-family: system-ui, -apple-system, 'Segoe UI', 'Microsoft YaHei', 'PingFang SC', sans-serif;
}

// ---------- 边：SVG 折线 + 三角箭头 ----------
.audit-flow__edges {
  position: absolute;
  inset: 0;
  overflow: visible;
}

.audit-flow__edge {
  --flow-tone: #c8c9cc;
  --flow-soft: #f7f8fa;
  animation: audit-flow-enter 320ms ease-out both;
}

.audit-flow__edge-line {
  fill: none;
  stroke: var(--flow-tone);
  stroke-width: 2;
  stroke-linecap: butt;
  stroke-linejoin: miter;
}

.audit-flow__edge-arrow {
  fill: var(--flow-tone);
}

.audit-flow__edge-line.is-dashed {
  stroke-dasharray: 6 6;
}

// 流动虚线完全交给浏览器 CSS 动画（不再用 JS 逐帧 draw），900ms 走完一个 12px 图案周期
.audit-flow__edge-line.is-animated {
  animation: audit-flow-dash 900ms linear infinite;
}

// 语义色调：success 走过的路 / primary 正在走的干线 / warning 待作者重提 / danger 驳回 / muted 没走的分支
.audit-flow__edge.is-success,
.audit-flow__label.is-success {
  --flow-tone: #67c23a;
  --flow-soft: #f0f9eb;
}

.audit-flow__edge.is-primary,
.audit-flow__label.is-primary {
  --flow-tone: #409eff;
  --flow-soft: #ecf5ff;
}

.audit-flow__edge.is-warning,
.audit-flow__label.is-warning {
  --flow-tone: #e6a23c;
  --flow-soft: #fdf6ec;
}

.audit-flow__edge.is-danger,
.audit-flow__label.is-danger {
  --flow-tone: #f56c6c;
  --flow-soft: #fef0f0;
}

.audit-flow__edge.is-muted,
.audit-flow__label.is-muted {
  --flow-tone: #c8c9cc;
  --flow-soft: #f7f8fa;
}

// 边上的小标签（通过 / 驳回 / 修改后 / 重新送审）：带同色浅底的圆角胶囊，盖住身后的线
.audit-flow__label {
  --flow-tone: #c8c9cc;
  --flow-soft: #f7f8fa;
  position: absolute;
  z-index: 2;
  transform: translate(-50%, -50%);
  padding: 2px 6px;
  border-radius: 9px;
  background-color: var(--flow-soft);
  color: var(--flow-tone);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  animation: audit-flow-enter 320ms ease-out both;
}

// ---------- 节点：圆角矩形 + 左侧状态符号 + 两行文字（步骤名 / 说明） ----------
.audit-flow__node {
  position: absolute;
  display: flex;
  align-items: flex-start;
  box-sizing: border-box;
  padding: 6px 10px 0 6px;
  border: 2px solid var(--flow-stroke);
  border-radius: 10px;
  background-color: var(--flow-fill);
  animation: audit-flow-enter 320ms ease-out both;
}

.audit-flow__node.is-pending,
.audit-flow__node.is-muted {
  border-style: dashed;
}

.audit-flow__mark {
  flex: none;
  width: 12px;
  margin-right: 4px;
  color: var(--flow-mark);
  font-size: 11px;
  font-weight: 600;
  line-height: 18px;
  text-align: center;
}

.audit-flow__text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.audit-flow__title {
  overflow: hidden;
  color: var(--flow-title);
  font-size: 13px;
  font-weight: 600;
  line-height: 18px;
  white-space: nowrap;
  text-overflow: ellipsis;
}

// 说明文字：允许两行（如「修改稿退回作者，线上仍是旧版」），仍放不下就省略号
.audit-flow__hint {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  margin-top: 1px;
  overflow: hidden;
  color: var(--flow-hint);
  font-size: 11px;
  line-height: 13px;
  overflow-wrap: anywhere;
}

.audit-flow__node.is-done {
  --flow-fill: #f0f9eb;
  --flow-stroke: #67c23a;
  --flow-title: #67c23a;
  --flow-hint: #909399;
  --flow-mark: #67c23a;
}

.audit-flow__node.is-current {
  --flow-fill: #ecf5ff;
  --flow-stroke: #409eff;
  --flow-title: #409eff;
  --flow-hint: #606266;
  --flow-mark: #409eff;
  // 当前步骤：主蓝描边 + 固定柔和外发光（静态样式，不随时间变化）
  box-shadow: 0 2px 12px rgba(64, 158, 255, 0.24);
}

.audit-flow__node.is-pending {
  --flow-fill: #ffffff;
  --flow-stroke: #dcdfe6;
  --flow-title: #606266;
  --flow-hint: #909399;
  --flow-mark: #dcdfe6;
}

.audit-flow__node.is-warning {
  --flow-fill: #fdf6ec;
  --flow-stroke: #e6a23c;
  --flow-title: #e6a23c;
  --flow-hint: #909399;
  --flow-mark: #e6a23c;
}

.audit-flow__node.is-error {
  --flow-fill: #fef0f0;
  --flow-stroke: #f56c6c;
  --flow-title: #f56c6c;
  --flow-hint: #909399;
  --flow-mark: #f56c6c;
}

.audit-flow__node.is-muted {
  --flow-fill: #f7f8fa;
  --flow-stroke: #e4e7ed;
  --flow-title: #a8abb2;
  --flow-hint: #a8abb2;
  --flow-mark: #a8abb2;
}

@keyframes audit-flow-dash {
  to {
    stroke-dashoffset: -12;
  }
}

@keyframes audit-flow-enter {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

// 尊重系统「减少动态效果」：停掉虚线流动与淡入
@media (prefers-reduced-motion: reduce) {
  .audit-flow__edge,
  .audit-flow__label,
  .audit-flow__node,
  .audit-flow__edge-line.is-animated {
    animation: none;
  }
}
</style>
