/**
 * 审核流程条的布局计算（原生 SVG + HTML/CSS 渲染，不依赖任何图形库）
 *
 * 拓扑（6 节点 6 边，两排固定布局）：
 *   上排：提交 → AI 参考 → 人工审核 → 发布上线
 *   下排：作者重新提交（在 AI 参考下方）  退回作者（在人工审核下方）
 *   闭环：人工审核 ⇢「通过」→ 发布上线；人工审核 ⇢「驳回」→ 退回作者 →「修改后」→ 作者重新提交 →「重新送审」→ 提交
 *
 * 职责边界：AuditFlow.vue 从审核记录算出各节点的语义状态（done / current / pending / warning / error / muted）
 * 与两行文案；本文件只负责固定坐标、边路径、箭头与标签位置。拓扑是固定的，坐标手算即可，不需要自动布局。
 * 渲染交给 AuditFlow.vue 的 SVG 折线 + HTML 节点 + CSS 动画，不再下载 G6 运行时（约 350KB gzip）。
 */

/** 画布高度（流程条整体高度）：两排节点各 62 高 + 上下各 21 留白 + 中间 34 的行间空隙 */
export const AUDIT_FLOW_HEIGHT = 200;

/** 节点高度（宽随容器自适应，高固定，两行文字有稳定空间） */
export const AUDIT_FLOW_NODE_HEIGHT = 62;
const NODE_MIN_WIDTH = 96;
/** 节点宽上限：满宽抽屉里节点偏窄会把文案挤成两行、同时把富余宽度全甩到列间距上，放宽到 200 更紧凑 */
const NODE_MAX_WIDTH = 200;
/** 上排相邻节点之间的最小 / 最大间距（上限收小，满宽抽屉里不再把节点拉散） */
const MIN_GAP_MAIN = 22;
const MAX_GAP_MAIN = 80;
/** 左右留白 */
const H_PADDING = 24;
/** 上下两排的节点中心纵坐标：画布中央 100，两排之间留 34 给回环线与分叉标签 */
const TOP_ROW_Y = 52;
const BOTTOM_ROW_Y = 148;
/** 箭头尺寸（与旧 G6 的 endArrowSize 9 对齐） */
const ARROW_LENGTH = 9;
const ARROW_HALF_WIDTH = 4.5;

/** 节点语义状态（由 AuditFlow.vue 计算，只描述业务语义，不含颜色） */
export type AuditFlowNodeState = 'done' | 'current' | 'pending' | 'warning' | 'error' | 'muted';

/** 一条节点的“业务内容” */
export interface AuditFlowNodeView {
  id: string;
  /** 步骤名（第一行） */
  title: string;
  /** 一句话说明（第二行，最多两行，超长省略） */
  hint: string;
  state: AuditFlowNodeState;
}

/** 边的语义色调：success 走过的路 / primary 正在走的干线 / warning 待作者重提 / danger 驳回 / muted 没走的分支 */
export type AuditFlowEdgeTone = 'success' | 'primary' | 'warning' | 'danger' | 'muted';

/** 一条边的“业务内容” */
export interface AuditFlowEdgeView {
  id: string;
  source: string;
  target: string;
  tone: AuditFlowEdgeTone;
  /** 是否做流动虚线动画（正在推进的干线 / 实际走的那条分支 / 驳回回环） */
  animated: boolean;
  /** line：横线 / 竖线；loopback：退回闭环用的绝对坐标正交折线 */
  shape?: 'line' | 'loopback';
  /** 边上小标签（分叉处标「通过 / 驳回」，回环标「修改后 / 重新送审」，让语义不靠猜） */
  label?: string;
}

/** 整张流程图的数据（节点 + 边） */
export interface AuditFlowView {
  nodes: AuditFlowNodeView[];
  edges: AuditFlowEdgeView[];
}

/** 节点状态 → 左侧状态符号（配色在 AuditFlow.vue 的 CSS 里按状态类名维护） */
export const AUDIT_FLOW_NODE_MARKS: Record<AuditFlowNodeState, string> = {
  done: '✓',
  current: '●',
  pending: '○',
  warning: '↻',
  error: '✕',
  muted: '·',
};

const clamp = (min: number, max: number, value: number) => Math.min(max, Math.max(min, value));
const round2 = (value: number) => Math.round(value * 100) / 100;

/** 布局结果：每个节点的固定坐标（不交给自动布局，切换记录 / 缩放窗口时拓扑稳定） */
interface AuditFlowLayout {
  nodeWidth: number;
  positions: Record<string, { x: number; y: number }>;
}

/**
 * 按容器宽度算固定坐标
 *
 * 上排 4 个节点（提交 / AI 参考 / 人工审核 / 发布上线）等距横排；
 * 下排 2 个节点与上排共用列：作者重新提交在 AI 参考正下方、退回作者在人工审核正下方，
 * 于是「人工审核 ↓ 退回作者 ← 作者重新提交 ↑ 提交」自然围成一个 U 形闭环。
 *
 * 宽度分配：节点宽度在 [96, 200] 间伸缩，剩余宽度平均分给 3 个列间距并封顶 80，
 * 超宽抽屉里整条流程整体居中（左右留白一致），而不是把节点 / 列间距拉散。
 */
const computeLayout = (width: number): AuditFlowLayout => {
  const canvasWidth = Math.max(1, Math.round(width));
  const available = canvasWidth - H_PADDING * 2 - MIN_GAP_MAIN * 3;
  const nodeWidth = clamp(NODE_MIN_WIDTH, NODE_MAX_WIDTH, available / 4);
  const extra = Math.max(0, canvasWidth - H_PADDING * 2 - nodeWidth * 4);
  const gap = Math.min(MAX_GAP_MAIN, extra / 3);
  const contentWidth = nodeWidth * 4 + gap * 3;
  // 内容比容器窄时整体居中；容器极窄（<560）时退回左对齐，宁可右侧裁掉也不让节点重叠
  const offset = Math.max(H_PADDING, (canvasWidth - contentWidth) / 2);

  const submitX = offset + nodeWidth / 2;
  const aiX = submitX + nodeWidth + gap;
  const reviewX = aiX + nodeWidth + gap;
  const approveX = reviewX + nodeWidth + gap;

  return {
    nodeWidth,
    positions: {
      submit: { x: submitX, y: TOP_ROW_Y },
      ai: { x: aiX, y: TOP_ROW_Y },
      review: { x: reviewX, y: TOP_ROW_Y },
      approve: { x: approveX, y: TOP_ROW_Y },
      resubmit: { x: aiX, y: BOTTOM_ROW_Y },
      reject: { x: reviewX, y: BOTTOM_ROW_Y },
    },
  };
};

interface Point {
  x: number;
  y: number;
}

/** 已定位的节点：坐标为节点左上角，交给绝对定位的 HTML 节点 */
export interface AuditFlowSceneNode extends AuditFlowNodeView {
  left: number;
  top: number;
  width: number;
  height: number;
  /** 左侧状态符号（✓ / ● / ○ / ↻ / ✕ / ·） */
  mark: string;
}

/** 已定位的边：path 为 SVG 折线 d；arrow 为箭头三角形 points；标签用中心坐标定位 */
export interface AuditFlowSceneEdge extends Omit<AuditFlowEdgeView, 'shape'> {
  d: string;
  arrow: string;
  labelX: number;
  labelY: number;
  /** 是否需要虚线：动画边与未走的分支是 6/6 虚线，其余为实线 */
  dashed: boolean;
}

export interface AuditFlowScene {
  width: number;
  nodes: AuditFlowSceneNode[];
  edges: AuditFlowSceneEdge[];
}

/** 直连边在节点边框上的起止点：只处理同排横线 / 同列竖线（本流程图固定拓扑） */
const directPoints = (source: Point, target: Point, nodeWidth: number): [Point, Point] => {
  if (source.y === target.y) {
    const dir = target.x >= source.x ? 1 : -1;
    return [
      { x: source.x + (dir * nodeWidth) / 2, y: source.y },
      { x: target.x - (dir * nodeWidth) / 2, y: target.y },
    ];
  }
  const dir = target.y >= source.y ? 1 : -1;
  return [
    { x: source.x, y: source.y + (dir * AUDIT_FLOW_NODE_HEIGHT) / 2 },
    { x: target.x, y: target.y - (dir * AUDIT_FLOW_NODE_HEIGHT) / 2 },
  ];
};

/**
 * 回环边的绝对折点：起点在「作者重新提交」左边缘中点，先水平向左走到「提交」节点中线正下方，
 * 再竖直向上进入「提交」下边缘。只拐一处 90°；横向段落在下排左侧空白区，不挤占两排之间的缝隙。
 */
const loopbackPoints = (source: Point, target: Point, nodeWidth: number): [Point, Point, Point] => {
  const start: Point = { x: source.x - nodeWidth / 2, y: source.y };
  const end: Point = { x: target.x, y: target.y + AUDIT_FLOW_NODE_HEIGHT / 2 };
  return [start, { x: end.x, y: start.y }, end];
};

/** 沿最后一段的方向在终点画一个实心三角箭头（不用 SVG marker，避免多实例的 id 冲突） */
const arrowPoints = (points: Point[]): string => {
  const tip = points[points.length - 1];
  const prev = points[points.length - 2];
  const dx = tip.x - prev.x;
  const dy = tip.y - prev.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const baseX = tip.x - ux * ARROW_LENGTH;
  const baseY = tip.y - uy * ARROW_LENGTH;
  // 垂直于方向的单位向量，分别向两侧展开半个箭头宽度
  const px = -uy * ARROW_HALF_WIDTH;
  const py = ux * ARROW_HALF_WIDTH;
  return [
    `${round2(tip.x)},${round2(tip.y)}`,
    `${round2(baseX + px)},${round2(baseY + py)}`,
    `${round2(baseX - px)},${round2(baseY - py)}`,
  ].join(' ');
};

/**
 * 把语义视图 + 容器宽度编译成纯数据场景：节点矩形、边折线、箭头与标签位置。
 * 返回 null 表示宽度还不可用（抽屉隐藏 / 过渡动画中宽度为 0），此时不渲染，等 ResizeObserver 再触发。
 */
export const buildAuditFlowScene = (view: AuditFlowView, width: number): AuditFlowScene | null => {
  if (width < 1) return null;
  const layout = computeLayout(width);
  const nodeWidth = layout.nodeWidth;
  const fallbackPosition = { x: H_PADDING, y: TOP_ROW_Y };

  const nodes = view.nodes.map<AuditFlowSceneNode>((node) => {
    const position = layout.positions[node.id] ?? fallbackPosition;
    return {
      ...node,
      left: round2(position.x - nodeWidth / 2),
      top: round2(position.y - AUDIT_FLOW_NODE_HEIGHT / 2),
      width: round2(nodeWidth),
      height: AUDIT_FLOW_NODE_HEIGHT,
      mark: AUDIT_FLOW_NODE_MARKS[node.state],
    };
  });

  const edges: AuditFlowSceneEdge[] = [];
  for (const edge of view.edges) {
    const source = layout.positions[edge.source];
    const target = layout.positions[edge.target];
    if (!source || !target) continue;
    const points = edge.shape === 'loopback' ? loopbackPoints(source, target, nodeWidth) : directPoints(source, target, nodeWidth);
    const d = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${round2(point.x)} ${round2(point.y)}`).join(' ');
    // 回环标签放在横向段中部（下排左侧空白区）；直连边标签放在两个边框端点连线的中点
    const labelPoint =
      edge.shape === 'loopback'
        ? { x: (points[0].x + points[1].x) / 2, y: points[0].y }
        : { x: (points[0].x + points[points.length - 1].x) / 2, y: (points[0].y + points[points.length - 1].y) / 2 };
    edges.push({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      tone: edge.tone,
      animated: edge.animated,
      label: edge.label,
      d,
      arrow: arrowPoints(points),
      labelX: round2(labelPoint.x),
      labelY: round2(labelPoint.y),
      dashed: edge.animated || edge.tone === 'muted',
    });
  }

  return { width: Math.round(width), nodes, edges };
};
