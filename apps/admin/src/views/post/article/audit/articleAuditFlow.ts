/**
 * 文章审核流程语义适配（文章审核专属，不放进通用 audit-flow 渲染/布局引擎）：
 * 把一条文章审核记录映射成通用 AuditFlowView：节点状态 + 两行文案 + 每条边的色调/动画。
 * 以后头像审核、存档文件审核各自写自己的适配器，复用 @/components/audit-flow 的渲染和布局。
 */
import { AuditAiStatusEnum, AuditRecordKindEnum, AuditRecordStatusEnum, PublishStatusEnum } from '@nest-article/shared';
import dayjs from 'dayjs';

import { riskLabel } from '@/composables/post/auditOptions';

import type { AuditFlowEdgeView, AuditFlowLayoutSpec, AuditFlowNodeView, AuditFlowView } from '@/components/audit-flow/types';

export interface ArticleAuditFlowLabels {
  aiStatusLabel: (status?: string | null) => string;
  kindLabel: (kind?: string | null) => string;
  statusLabel: (status?: string | null) => string;
}

export interface ArticleAuditFlowOptions {
  /** AI 是否已接入（detail.aiEnabled）：未接入时 AI 节点置灰 */
  aiEnabled?: boolean;
  /** 文章当前线上行（detail.live）：用于判断通过后是否真的上线 */
  live?: Record<string, any> | null;
  /** 状态 / 类型 / AI 分析状态文案（由调用方在 setup 里从 useAuditDict 取好传入） */
  labels: ArticleAuditFlowLabels;
}

/**
 * 文章审核固定拓扑：
 * 上排 提交 → AI 参考 → 人工审核 → 发布上线；
 * 下排 作者重新提交（AI 参考正下方） / 退回作者（人工审核正下方），
 * 驳回时由「退回作者 → 修改后 → 作者重新提交 → 重新送审 → 提交」形成闭环。
 */
export const ARTICLE_AUDIT_FLOW_LAYOUT: AuditFlowLayoutSpec = {
  top: ['submit', 'ai', 'review', 'approve'],
  bottom: [
    { id: 'resubmit', under: 'ai' },
    { id: 'reject', under: 'review' }
  ]
};

/** 时间文案：当天只显示 时分，跨天补上 月-日（节点说明只有一行，省空间） */
const formatMoment = (value?: string | null) => {
  if (!value) return '';
  const moment = dayjs(value);
  return moment.isSame(dayjs(), 'day') ? moment.format('HH:mm') : moment.format('MM-DD HH:mm');
};

/** 根据文章审核记录计算流程图语义（纯函数，便于单测 / 以后复用到其它展示位） */
export const buildArticleAuditFlowView = (record: Record<string, any> | null, options: ArticleAuditFlowOptions): AuditFlowView | null => {
  if (!record) return null;
  const { aiEnabled = false, live = null, labels } = options;
  const { aiStatusLabel, kindLabel, statusLabel } = labels;

  const isPending = record.status === AuditRecordStatusEnum.PENDING;
  const isApproved = record.status === AuditRecordStatusEnum.APPROVED;
  const isRejected = record.status === AuditRecordStatusEnum.REJECTED;
  const isRevision = record.kind === AuditRecordKindEnum.REVISION;
  // 通过时以线上文章的发布状态为准：已下架的文章通过后不会自动重新上线（举报下架的内容不能借审核再次公开）
  const publishStatus = live?.publishStatus ?? record.articlePublishStatus ?? null;
  // 文章因举报下架（服务端在审核记录上回填 takenDownByReport；旧服务端 / 字段缺失按 false）：作者重提后通过也只更新内容、保持下架
  const takenDownByReport = record.takenDownByReport === true;
  // 定时发布：仅首发文章可带。尚未到点通过 → 进入待发布等待定时；已过点才通过 → 立即发布。
  const scheduledAt = record.scheduledPublishTime ? dayjs(record.scheduledPublishTime) : null;
  const hasScheduled = !!scheduledAt?.isValid() && !isRevision;
  const scheduledFuture = hasScheduled && scheduledAt!.valueOf() > Date.now();

  const submittedAt = formatMoment(record.createTime);
  const submitHint = [kindLabel(record.kind), submittedAt].filter(Boolean).join(' · ') || '已提交';

  // ---------- 节点 ----------
  const nodes: AuditFlowNodeView[] = [
    // 提交节点：类型与时间（修改稿时类型文案是「修改已发布文章」，一眼能分清首发布/修改稿）
    { id: 'submit', title: '提交', hint: submitHint, state: 'done' }
  ];

  // AI 节点只是参考：未启用、分析失败都只影响本节点配色，不阻塞人工审核
  let aiNode: AuditFlowNodeView;
  if (!aiEnabled || record.aiStatus === AuditAiStatusEnum.DISABLED) {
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

  // ---------- 两条分支：通过 → 发布上线（首发定时文章为定时发布） / 驳回 → 退回作者 ----------
  const scheduledPath = hasScheduled && (isPending || isApproved) && !takenDownByReport && publishStatus !== PublishStatusEnum.OFFLINE;
  let approveHint: string;
  if (isApproved) {
    if (publishStatus === PublishStatusEnum.OFFLINE) approveHint = '结论生效，文章保持下架';
    else if (isRevision) approveHint = '修改稿已替换线上内容';
    else if (scheduledPath && publishStatus === PublishStatusEnum.PENDING) approveHint = `已通过，待 ${formatMoment(live?.scheduledPublishTime || record.scheduledPublishTime)} 定时发布`;
    else approveHint = '文章已发布，对外可见';
  } else if (isPending) {
    if (takenDownByReport || publishStatus === PublishStatusEnum.OFFLINE) approveHint = '通过后仅更新内容，文章保持下架';
    else if (hasScheduled && scheduledFuture) approveHint = `通过后 ${formatMoment(record.scheduledPublishTime)} 定时发布`;
    else if (hasScheduled) approveHint = '原定定时已过，通过即发布';
    else approveHint = '通过后自动发布';
  } else {
    approveHint = '本次未走这条分支';
  }
  nodes.push({ id: 'approve', title: scheduledPath ? '定时发布' : '发布上线', hint: approveHint, state: isApproved ? 'done' : isPending ? 'pending' : 'muted' });

  const rejectHint = isRejected ? (isRevision ? '修改稿退回作者，线上仍是旧版' : '退回作者修改，未公开发布') : isPending ? '驳回后通知作者修改' : '本次未走这条分支';
  nodes.push({ id: 'reject', title: '退回作者', hint: rejectHint, state: isRejected ? 'error' : isPending ? 'pending' : 'muted' });

  // ---------- 退回闭环：退回作者 →（修改后）作者重新提交 →（重新送审）提交 ----------
  // 真实流程里作者改完会重新提交，回到「提交」；只有驳回态亮起这一圈（警告 / 危险色），
  // 待审核 / 已通过 / 已撤回则和没走的分支一样灰显，但说明文字仍可读
  nodes.push({
    id: 'resubmit',
    title: '作者重新提交',
    hint: isRejected ? '等待作者修改后重新送审' : '本次未走这条分支',
    state: isRejected ? 'warning' : 'muted'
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
    { id: 'resubmit-submit', source: 'resubmit', target: 'submit', shape: 'loopback', label: '重新送审', tone: isRejected ? 'warning' : 'muted', animated: isRejected }
  ];

  return { nodes, edges };
};
