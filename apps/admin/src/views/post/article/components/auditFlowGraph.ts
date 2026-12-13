/**
 * 审核流程条的 G6 图配置：把「语义状态」画成固定拓扑的流程图
 *
 * 拓扑（6 节点 6 边，两排布局）：
 *   上排：提交 → AI 参考 → 人工审核 → 发布上线
 *   下排：作者重新提交（在 AI 参考下方）  退回作者（在人工审核下方）
 *   闭环：人工审核 ⇢「通过」→ 发布上线；人工审核 ⇢「驳回」→ 退回作者 →「修改后」→ 作者重新提交 →「重新送审」→ 提交
 * 驳回后的回环用一条正交折线（两处 90° 直角）从「作者重新提交」上边缘垂直出发、到两排之间的空隙中线后
 * 水平向左、再垂直向上进入「提交」下边缘，不压节点也不穿其它边；两排之间的空隙同时留给分叉边的标签。
 *
 * 职责边界：AuditFlow.vue 只负责从审核记录算出各节点的语义状态（done / current / pending / warning / error / muted）
 * 与两行文案；本文件只负责布局、配色、节点/边形状与动画参数。两边拆开的好处：
 * - 固定坐标手算，不依赖自动布局（这是固定拓扑，自动布局只会带来不确定性）；
 * - 临时验证页可以直接 import 本文件，用和线上完全相同的配置渲染 6 节点 6 边做视觉自证。
 *
 * 动画：只有「已走通/正在走」的边做流动虚线；当前节点的强调是静态样式（主蓝描边 + 固定柔和外发光），
 * 不再逐帧改节点阴影，避免节点一闪一闪、也少一次每帧的节点数据更新。
 *
 * 配色说明：canvas 里读不到 Element Plus 的 CSS 变量，这里写死与主题一致的色值
 * （主蓝 #409eff / 成功 #67c23a / 危险 #f56c6c / 警告 #e6a23c / 灰 #909399、#c8c9cc / 描边 #e4e7ed）。
 */
import { ExtensionCategory, getExtension, Label, Polyline, Rect, register } from '@antv/g6';

import type { BaseNodeStyleProps, EdgeData, Graph, GraphData, GraphOptions, NodeData, PathArray, Point, PolylineStyleProps } from '@antv/g6';

/** 画布高度（流程条整体高度）：两排节点各 62 高 + 上下各 21 留白 + 中间 34 的行间空隙 */
export const AUDIT_FLOW_HEIGHT = 200;

/** 节点宽 / 高（宽随容器自适应，高固定，两行文字有稳定空间） */
const NODE_HEIGHT = 62;
const NODE_MIN_WIDTH = 96;
/**
 * 节点宽上限：满宽抽屉里节点偏窄会把文案挤成两行、同时把富余宽度全甩到列间距上，看起来「散」；
 * 放宽到 200 让说明文字尽量一行放下，富余宽度也更多沉到左右留白里，整条流程更紧凑。
 */
const NODE_MAX_WIDTH = 200;
/** 上排相邻节点之间的最小 / 最大间距（上限收小，满宽抽屉里不再把节点拉散） */
const MIN_GAP_MAIN = 22;
const MAX_GAP_MAIN = 80;
/** 左右留白 */
const H_PADDING = 24;
/** 上下两排的节点中心纵坐标：画布中央 100，两排之间留 34 给回环线与分叉标签 */
const TOP_ROW_Y = 52;
const BOTTOM_ROW_Y = 148;
/** 两排节点之间空隙的中线：回环折线的横向段走这条线，两处 90° 拐点都落在它上面 */
/** 自定义节点 / 回环边注册名 */
const NODE_TYPE = 'audit-flow-node';
const LOOPBACK_EDGE_TYPE = 'audit-flow-loopback';

/** 虚线流动一个图案周期的时间（节点高亮是静态的，不参与动画） */
const DASH_CYCLE_MS = 900;
/** 虚线图案长度（与 lineDash [6, 6] 对应），偏移量按它取模避免数值无限增大 */
const DASH_PATTERN_LENGTH = 12;

/** Element Plus 主题色常量（canvas 无法读 CSS 变量，写死并集中在这里） */
const COLORS = {
  primary: '#409eff',
  primarySoft: '#ecf5ff',
  success: '#67c23a',
  successSoft: '#f0f9eb',
  warning: '#e6a23c',
  warningSoft: '#fdf6ec',
  danger: '#f56c6c',
  dangerSoft: '#fef0f0',
  neutralBorder: '#dcdfe6',
  neutralFill: '#ffffff',
  mutedFill: '#f7f8fa',
  mutedBorder: '#e4e7ed',
  mutedText: '#a8abb2',
  mutedLine: '#c8c9cc',
  textPrimary: '#303133',
  textRegular: '#606266',
  textSecondary: '#909399',
} as const;

/** 中文字体族：系统 UI 字体优先，Windows / macOS 都回落到各自的苹方 / 雅黑 */
const FONT_FAMILY = 'system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif';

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

/** 节点状态 → 配色 / 图标 / 虚线 */
const NODE_STYLES: Record<
  AuditFlowNodeState,
  {
    fill: string;
    stroke: string;
    lineDash?: number[];
    titleFill: string;
    hintFill: string;
    markFill: string;
    mark: string;
  }
> = {
  done: {
    fill: COLORS.successSoft,
    stroke: COLORS.success,
    titleFill: COLORS.success,
    hintFill: COLORS.textSecondary,
    markFill: COLORS.success,
    mark: '✓',
  },
  current: {
    fill: COLORS.primarySoft,
    stroke: COLORS.primary,
    titleFill: COLORS.primary,
    hintFill: COLORS.textRegular,
    markFill: COLORS.primary,
    mark: '●',
  },
  pending: {
    fill: COLORS.neutralFill,
    stroke: COLORS.neutralBorder,
    lineDash: [4, 4],
    titleFill: COLORS.textRegular,
    hintFill: COLORS.textSecondary,
    markFill: COLORS.neutralBorder,
    mark: '○',
  },
  // 驳回后「作者重新提交」：警告色，和「退回作者」的危险色一起表示「现在等作者改完重提」
  warning: {
    fill: COLORS.warningSoft,
    stroke: COLORS.warning,
    titleFill: COLORS.warning,
    hintFill: COLORS.textSecondary,
    markFill: COLORS.warning,
    mark: '↻',
  },
  error: {
    fill: COLORS.dangerSoft,
    stroke: COLORS.danger,
    titleFill: COLORS.danger,
    hintFill: COLORS.textSecondary,
    markFill: COLORS.danger,
    mark: '✕',
  },
  muted: {
    fill: COLORS.mutedFill,
    stroke: COLORS.mutedBorder,
    lineDash: [4, 4],
    titleFill: COLORS.mutedText,
    hintFill: COLORS.mutedText,
    markFill: COLORS.mutedText,
    mark: '·',
  },
};

/** 边色调 → 线条 / 箭头 / 标签配色 */
const EDGE_STYLES: Record<AuditFlowEdgeTone, { color: string; labelFill: string }> = {
  success: { color: COLORS.success, labelFill: COLORS.successSoft },
  primary: { color: COLORS.primary, labelFill: COLORS.primarySoft },
  warning: { color: COLORS.warning, labelFill: COLORS.warningSoft },
  danger: { color: COLORS.danger, labelFill: COLORS.dangerSoft },
  muted: { color: COLORS.mutedLine, labelFill: COLORS.mutedFill },
};

const clamp = (min: number, max: number, value: number) => Math.min(max, Math.max(min, value));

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

/** 自定义节点的样式字段：基础矩形 + 两行文字 + 左侧状态符号 */
interface AuditFlowNodeStyle extends Partial<BaseNodeStyleProps> {
  markText?: string;
  markFill?: string;
  titleText?: string;
  titleFill?: string;
  hintText?: string;
  hintFill?: string;
}

/**
 * 审核流程图节点：圆角矩形 + 左侧状态符号 + 两行文字（步骤名 / 说明）
 *
 * 不用内置节点 + 单行 label 的原因：G6 一个节点只有一条 label，无法给标题和说明不同的字号 / 颜色；
 * 这里继承 Rect 自己补两个 Label 子图形，样式全部来自节点数据，刷新时由 upsert 增量更新。
 * 当前步骤的高亮 = 数据里的主蓝描边 + 固定 shadowBlur / shadowColor（见 buildAuditFlowGraphData），
 * 本类不再画会呼吸的外圈，节点不随动画帧变化。
 */
class AuditFlowNode extends Rect {
  protected getKeyStyle(attributes: any) {
    const style = attributes as AuditFlowNodeStyle;
    const [width, height] = this.getSize(attributes);
    return {
      x: -width / 2,
      y: -height / 2,
      width,
      height,
      radius: 10,
      fill: style.fill,
      stroke: style.stroke,
      lineWidth: style.lineWidth ?? 2,
      lineDash: style.lineDash,
      shadowColor: style.shadowColor,
      shadowBlur: style.shadowBlur,
      shadowOffsetX: style.shadowOffsetX ?? 0,
      shadowOffsetY: style.shadowOffsetY ?? 0,
      opacity: style.opacity ?? 1,
    };
  }

  protected drawKeyShape(attributes: any, container: any) {
    const keyShape = super.drawKeyShape(attributes, container);
    const style = attributes as AuditFlowNodeStyle;
    const [width] = this.getSize(attributes);
    const textLeft = -width / 2 + 24;
    const textWidth = Math.max(40, width - 36);

    // 左侧状态符号（✓ / ● / ✕ / ↻ / ○ / ·）：颜色跟状态走，文字仍是两行标题 + 说明
    this.upsert(
      'mark',
      Label,
      {
        x: -width / 2 + 14,
        y: -13,
        text: style.markText ?? '',
        fill: style.markFill ?? COLORS.textSecondary,
        fontFamily: FONT_FAMILY,
        fontSize: 11,
        fontWeight: 600,
        textAlign: 'center',
        textBaseline: 'middle',
        wordWrap: false,
        maxLines: 1,
      },
      container
    );

    this.upsert(
      'title',
      Label,
      {
        x: textLeft,
        y: -13,
        text: style.titleText ?? '',
        fill: style.titleFill ?? COLORS.textPrimary,
        fontFamily: FONT_FAMILY,
        fontSize: 13,
        fontWeight: 600,
        textAlign: 'left',
        textBaseline: 'middle',
        wordWrap: false,
        maxLines: 1,
      },
      container
    );

    // 说明文字：允许两行（如「修改稿退回作者，线上仍是旧版」），仍放不下就省略号
    this.upsert(
      'hint',
      Label,
      {
        x: textLeft,
        y: 9,
        text: style.hintText ?? '',
        fill: style.hintFill ?? COLORS.textSecondary,
        fontFamily: FONT_FAMILY,
        fontSize: 11,
        lineHeight: 13,
        textAlign: 'left',
        textBaseline: 'middle',
        wordWrap: true,
        wordWrapWidth: textWidth,
        maxLines: 2,
        textOverflow: 'ellipsis',
      },
      container
    );

    return keyShape;
  }
}

/** 自定义回环边的样式字段：绝对坐标的折点（起点 → 90° 拐点 → 终点，由布局算出，避开节点） */
interface AuditFlowLoopbackStyle extends Partial<PolylineStyleProps> {
  loopbackPoints?: [Point, Point, Point];
}

/**
 * 退回闭环边（作者重新提交 → 提交）：正交折线，一处 90° 直角
 *
 * 内置 cubic / line 连接的是「节点中心连线」在节点边框上的交点，竖直走向的回环会从节点侧边出发、
 * 箭头也会斜插进节点，画不出「从下排节点上边缘垂直出去、再从上排节点下边缘垂直进来」的效果；
 * 这里用 Polyline + 布局算好的绝对坐标画横平竖直的两段：
 *   起点（作者重新提交左边缘中点）← 拐点（提交节点中线 x、与起点同高）↑ 终点（提交下边缘中点），
 * 即「先水平向左、再竖直向上」，只拐一次弯；横向段走的是下排左侧的空白区，
 * 不占用两排节点之间的缝隙，所以整张图看起来不挤。继承 Polyline 而不是 Line 是为了拿它的标签定位（按路径长度取中点），
 * 标签落在横向段中部。
 */
class AuditFlowLoopbackEdge extends Polyline {
  protected getKeyPath(attributes: any): PathArray {
    const { loopbackPoints: points } = attributes as AuditFlowLoopbackStyle;
    // 坐标由布局算好（loopbackPoints），缺失时退回内置折线实现，不让画布崩掉
    if (!points) return super.getKeyPath(attributes);
    const [start, corner, end] = points;
    return [
      ['M', start[0], start[1]],
      ['L', corner[0], corner[1]],
      ['L', end[0], end[1]],
    ];
  }
}

// 只在第一次注册：Vite HMR 会重新执行模块，重复 register 会打覆盖警告
if (!getExtension(ExtensionCategory.NODE, NODE_TYPE)) {
  register(ExtensionCategory.NODE, NODE_TYPE, AuditFlowNode);
}
if (!getExtension(ExtensionCategory.EDGE, LOOPBACK_EDGE_TYPE)) {
  register(ExtensionCategory.EDGE, LOOPBACK_EDGE_TYPE, AuditFlowLoopbackEdge);
}

/**
 * 回环边的绝对折点：起点在「作者重新提交」左边缘中点，先水平向左走到「提交」节点中线正下方，
 * 再竖直向上进入「提交」下边缘。两段分别是「水平向左 / 竖直向上」，只拐一处 90°，
 * 横向段落在下排左侧空白区，不挤占两排节点之间的缝隙。
 */
const loopbackPoints = (layout: AuditFlowLayout, source: string, target: string): Pick<AuditFlowLoopbackStyle, 'loopbackPoints'> | null => {
  const sourcePosition = layout.positions[source];
  const targetPosition = layout.positions[target];
  if (!sourcePosition || !targetPosition) return null;
  const start: Point = [sourcePosition.x - layout.nodeWidth / 2, sourcePosition.y];
  const end: Point = [targetPosition.x, targetPosition.y + NODE_HEIGHT / 2];
  const corner: Point = [end[0], start[1]];
  return { loopbackPoints: [start, corner, end] };
};

/** 把语义视图 + 容器宽度编译成 G6 图数据（节点坐标固定手算，边带方向箭头与分支标签） */
export const buildAuditFlowGraphData = (view: AuditFlowView, width: number): GraphData => {
  const layout = computeLayout(width);
  const fallbackPosition = { x: H_PADDING, y: TOP_ROW_Y };

  const nodes = view.nodes.map((node) => {
    const position = layout.positions[node.id] ?? fallbackPosition;
    const visual = NODE_STYLES[node.state];
    const isCurrent = node.state === 'current';

    return {
      id: node.id,
      type: NODE_TYPE,
      // 自定义节点的样式字段（markText / titleText 等）不在 G6 的通用样式类型里，
      // 这里按 AuditFlowNode 自己的样式类型断言，避免用 any 掩盖真实字段
      style: {
        x: position.x,
        y: position.y,
        size: [layout.nodeWidth, NODE_HEIGHT],
        fill: visual.fill,
        stroke: visual.stroke,
        lineWidth: 2,
        lineDash: visual.lineDash,
        // 当前步骤：主蓝描边 + 一层固定柔和的外发光（静态样式，不随时间变化）
        shadowColor: isCurrent ? 'rgba(64, 158, 255, 0.24)' : 'transparent',
        shadowBlur: isCurrent ? 12 : 0,
        shadowOffsetY: 2,
        markText: visual.mark,
        markFill: visual.markFill,
        titleText: node.title,
        titleFill: visual.titleFill,
        hintText: node.hint,
        hintFill: visual.hintFill,
      } as AuditFlowNodeStyle,
      // 自定义节点类型的 style 字段超出 G6 通用 NodeStyle 的已知字段，按 G6 数据类型断言
    } as NodeData;
  });

  const edges = view.edges.map((edge) => {
    const tone = EDGE_STYLES[edge.tone];
    const loopback = edge.shape === 'loopback' ? loopbackPoints(layout, edge.source, edge.target) : null;
    const dashed = edge.animated || edge.tone === 'muted';
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: loopback ? LOOPBACK_EDGE_TYPE : 'line',
      style: {
        stroke: tone.color,
        lineWidth: 2,
        lineDash: dashed ? [6, 6] : undefined,
        lineDashOffset: 0,
        endArrow: true,
        endArrowType: 'triangle',
        endArrowFill: tone.color,
        endArrowSize: 9,
        endArrowLineWidth: 1,
        ...(loopback ?? {}),
        ...(edge.label
          ? {
              labelText: edge.label,
              labelPlacement: 'center',
              labelAutoRotate: false,
              labelFontFamily: FONT_FAMILY,
              labelFontSize: 11,
              labelFontWeight: 600,
              labelFill: tone.color,
              labelBackground: true,
              labelBackgroundFill: tone.labelFill,
              labelBackgroundRadius: 9,
              labelBackgroundOpacity: 1,
              labelBackgroundLineWidth: 0,
              labelPadding: [2, 6],
            }
          : {}),
      } as EdgeData['style'],
    } as EdgeData;
  });

  return { nodes, edges };
};

/**
 * Graph 静态配置：固定尺寸由调用方给，不启用任何交互；
 * enter 动画只做淡入，update 阶段不做补间——流动虚线由 applyAuditFlowMotion 逐帧驱动，
 * 若 update 也配补间，逐帧改 lineDashOffset 会被每帧重新插值，动画会变黏。
 */
export const createAuditFlowGraphOptions = (): GraphOptions => ({
  behaviors: [],
  node: {
    type: NODE_TYPE,
    animation: {
      enter: [{ fields: ['opacity'], duration: 320, easing: 'ease-out' }],
    },
  },
  edge: {
    animation: {
      enter: [{ fields: ['opacity'], duration: 320, easing: 'ease-out' }],
    },
  },
});

/** 需要逐帧驱动的元素：只有激活的边（流动虚线）；节点高亮是静态样式，不参与动画 */
export interface AuditFlowMotion {
  edgeIds: string[];
}

/** 从语义视图提取逐帧动画目标：只收集要做流动虚线的边 */
export const auditFlowMotionOf = (view: AuditFlowView): AuditFlowMotion => ({
  edgeIds: view.edges.filter((edge) => edge.animated).map((edge) => edge.id),
});

/**
 * 按已流逝时间推进边动画（只改数据，不负责重绘，调用方随后 graph.draw()）
 *
 * 激活的边：lineDashOffset 取负值递增，虚线沿箭头方向流动（canvas 负偏移即朝终点移动）。
 * 用 elapsed 计算而不是累加，重复调用 / 掉帧时视觉速度保持一致。
 */
export const applyAuditFlowMotion = (graph: Graph, motion: AuditFlowMotion, elapsedMs: number) => {
  if (!motion.edgeIds.length) return;
  const progress = (elapsedMs % DASH_CYCLE_MS) / DASH_CYCLE_MS;
  const dashOffset = -progress * DASH_PATTERN_LENGTH;
  graph.updateEdgeData(motion.edgeIds.map((id) => ({ id, style: { lineDashOffset: dashOffset } })));
};
