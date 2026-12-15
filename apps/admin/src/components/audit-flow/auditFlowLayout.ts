/**
 * 通用审核流程条的布局计算（原生 SVG + HTML/CSS 渲染，不依赖任何图形库）
 *
 * 职责边界：本文件只做「固定拓扑的坐标、边路径、箭头与标签位置」计算，不感知具体审核业务；
 * 业务方（文章审核 / 头像审核 / 文件审核）各自把自己的记录映射成 AuditFlowView（节点文案 + 语义状态 + 边），
 * 并声明一份 AuditFlowLayoutSpec（上排节点顺序、下排节点挂载锚点、画布高度），交给 AuditFlow 组件统一渲染。
 *
 * 当前默认尺寸按“两排固定布局”设计：上排等距横排，下排节点与上排指定节点同列；
 * 回环边用绝对坐标正交折线从下排绕回上排。坐标手算即可，不需要自动布局。
 */
import type { AuditFlowLayoutSpec, AuditFlowNodeState, AuditFlowScene, AuditFlowSceneEdge, AuditFlowSceneNode, AuditFlowView } from './types';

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
/** 上排节点中心纵坐标（下排节点中心 = 画布高度 - 该值，两排对称） */
const TOP_ROW_Y = 52;
/** 无下排时的画布高度：上排节点高 62 + 上下留白各 26 左右 */
const SINGLE_ROW_HEIGHT = 114;
/** 箭头尺寸（与旧 G6 的 endArrowSize 9 对齐） */
const ARROW_LENGTH = 9;
const ARROW_HALF_WIDTH = 4.5;

/** 节点状态 → 左侧状态符号（配色在 AuditFlow.vue 的 CSS 里按状态类名维护） */
export const AUDIT_FLOW_NODE_MARKS: Record<AuditFlowNodeState, string> = {
  done: '✓',
  current: '●',
  pending: '○',
  warning: '↻',
  error: '✕',
  muted: '·'
};

/** 按布局配置取画布高度：业务可显式指定；未指定时有下排用 200，无下排用 114 */
export const getAuditFlowHeight = (layout: AuditFlowLayoutSpec): number => layout.height ?? (layout.bottom?.length ? 200 : SINGLE_ROW_HEIGHT);

const clamp = (min: number, max: number, value: number) => Math.min(max, Math.max(min, value));
const round2 = (value: number) => Math.round(value * 100) / 100;

/** 布局结果：每个节点的固定坐标（不交给自动布局，切换记录 / 缩放窗口时拓扑稳定） */
interface AuditFlowLayout {
  nodeWidth: number;
  height: number;
  positions: Record<string, { x: number; y: number }>;
}

/**
 * 按容器宽度与业务布局配置算固定坐标
 *
 * - 上排 top 个节点等距横排：节点宽度在 [96, 200] 间伸缩，剩余宽度平均分给列间距并封顶 80，
 *   超宽时整条流程整体居中（左右留白一致），而不是把节点 / 列间距拉散；
 * - 下排节点与 layout.bottom[].under 指定的上排节点同列；
 * - 极窄（不足最小节点宽度）时退回左对齐，宁可右侧裁掉也不让节点重叠。
 */
const computeLayout = (width: number, layoutSpec: AuditFlowLayoutSpec): AuditFlowLayout => {
  const canvasWidth = Math.max(1, Math.round(width));
  const height = getAuditFlowHeight(layoutSpec);
  const topCount = Math.max(1, layoutSpec.top.length);
  const available = canvasWidth - H_PADDING * 2 - MIN_GAP_MAIN * (topCount - 1);
  const nodeWidth = clamp(NODE_MIN_WIDTH, NODE_MAX_WIDTH, available / topCount);
  const extra = Math.max(0, canvasWidth - H_PADDING * 2 - nodeWidth * topCount);
  const gap = topCount > 1 ? Math.min(MAX_GAP_MAIN, extra / (topCount - 1)) : 0;
  const contentWidth = nodeWidth * topCount + gap * (topCount - 1);
  const offset = Math.max(H_PADDING, (canvasWidth - contentWidth) / 2);

  const positions: Record<string, { x: number; y: number }> = {};
  layoutSpec.top.forEach((id, index) => {
    positions[id] = { x: offset + nodeWidth / 2 + index * (nodeWidth + gap), y: TOP_ROW_Y };
  });
  // 两排节点中心关于画布高度对称：200 高时下排中心 148，正好在 TOP_ROW_Y 的镜像位置
  const bottomRowY = height - TOP_ROW_Y;
  for (const bottom of layoutSpec.bottom || []) {
    const anchor = positions[bottom.under];
    if (anchor) {
      positions[bottom.id] = { x: anchor.x, y: bottomRowY };
    }
  }
  return { nodeWidth, height, positions };
};

interface Point {
  x: number;
  y: number;
}

/** 直连边在节点边框上的起止点：只处理同排横线 / 同列竖线（固定拓扑流程） */
const directPoints = (source: Point, target: Point, nodeWidth: number): [Point, Point] => {
  if (source.y === target.y) {
    const dir = target.x >= source.x ? 1 : -1;
    return [
      { x: source.x + (dir * nodeWidth) / 2, y: source.y },
      { x: target.x - (dir * nodeWidth) / 2, y: target.y }
    ];
  }
  const dir = target.y >= source.y ? 1 : -1;
  return [
    { x: source.x, y: source.y + (dir * AUDIT_FLOW_NODE_HEIGHT) / 2 },
    { x: target.x, y: target.y - (dir * AUDIT_FLOW_NODE_HEIGHT) / 2 }
  ];
};

/**
 * 回环边的绝对折点：起点在源节点左边缘中点，先水平向左走到目标节点中线正下方，再竖直向上进入目标节点下边缘。
 * 只拐一处 90°；横向段落在下排左侧空白区，不挤占两排之间的缝隙。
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
  return [`${round2(tip.x)},${round2(tip.y)}`, `${round2(baseX + px)},${round2(baseY + py)}`, `${round2(baseX - px)},${round2(baseY - py)}`].join(' ');
};

/**
 * 把语义视图 + 容器宽度 + 布局配置编译成纯数据场景：节点矩形、边折线、箭头与标签位置。
 * 返回 null 表示宽度还不可用（容器隐藏 / 过渡动画中宽度为 0），此时不渲染，等 ResizeObserver 再触发。
 */
export const buildAuditFlowScene = (view: AuditFlowView, width: number, layoutSpec: AuditFlowLayoutSpec): AuditFlowScene | null => {
  if (width < 1) return null;
  const layout = computeLayout(width, layoutSpec);
  const nodeWidth = layout.nodeWidth;
  const fallbackPosition = { x: H_PADDING + nodeWidth / 2, y: TOP_ROW_Y };

  const nodes = view.nodes.map<AuditFlowSceneNode>((node) => {
    const position = layout.positions[node.id] ?? fallbackPosition;
    return {
      ...node,
      left: round2(position.x - nodeWidth / 2),
      top: round2(position.y - AUDIT_FLOW_NODE_HEIGHT / 2),
      width: round2(nodeWidth),
      height: AUDIT_FLOW_NODE_HEIGHT,
      mark: AUDIT_FLOW_NODE_MARKS[node.state]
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
    const labelPoint = edge.shape === 'loopback' ? { x: (points[0].x + points[1].x) / 2, y: points[0].y } : { x: (points[0].x + points[points.length - 1].x) / 2, y: (points[0].y + points[points.length - 1].y) / 2 };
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
      dashed: edge.animated || edge.tone === 'muted'
    });
  }

  return { width: Math.round(width), height: layout.height, nodes, edges };
};
