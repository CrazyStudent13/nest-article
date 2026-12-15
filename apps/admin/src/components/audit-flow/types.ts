/**
 * 审核流程条的通用视图类型（不感知具体审核业务）：
 * 各业务适配层把记录映射成 AuditFlowView（节点 + 边 + 语义色调），再由 audit-flow 组件统一渲染。
 */

/** 节点语义状态（由业务适配层计算，只描述业务语义，不含颜色） */
export type AuditFlowNodeState = 'done' | 'current' | 'pending' | 'warning' | 'error' | 'muted';

/** 一个节点的业务内容（步骤名 + 一句说明 + 语义状态） */
export interface AuditFlowNodeView {
  id: string;
  /** 步骤名（第一行） */
  title: string;
  /** 一句话说明（第二行，最多两行，超长省略） */
  hint: string;
  state: AuditFlowNodeState;
}

/** 边的语义色调：success 走过的路 / primary 正在走的干线 / warning 待重提 / danger 驳回 / muted 没走的分支 */
export type AuditFlowEdgeTone = 'success' | 'primary' | 'warning' | 'danger' | 'muted';

/** 一条边的业务内容 */
export interface AuditFlowEdgeView {
  id: string;
  source: string;
  target: string;
  tone: AuditFlowEdgeTone;
  /** 是否做流动虚线动画（正在推进的干线 / 实际走的那条分支 / 驳回回环） */
  animated: boolean;
  /** line：横线 / 竖线；loopback：回退闭环用的绝对坐标正交折线 */
  shape?: 'line' | 'loopback';
  /** 边上小标签（分叉处的通过 / 驳回，回环上的修改后 / 重新送审，让语义不靠猜） */
  label?: string;
}

/** 整张流程图的数据（节点 + 边） */
export interface AuditFlowView {
  nodes: AuditFlowNodeView[];
  edges: AuditFlowEdgeView[];
}

/** 下排节点：挂在上排某个节点的正下方（同列） */
export interface AuditFlowBottomNode {
  id: string;
  /** 正下方对应的上排节点 id */
  under: string;
}

/**
 * 固定拓扑的布局配置（各审核业务声明自己的节点顺序）：
 * - top：上排节点 id，从左到右等距横排；
 * - bottom：下排节点及其正上方的上排锚点节点；不传则只画一排；
 * - height：画布高度；不传时有下排 200、无下排 114。
 */
export interface AuditFlowLayoutSpec {
  top: string[];
  bottom?: AuditFlowBottomNode[];
  height?: number;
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

/** 场景纯数据：节点坐标、边折线、箭头与标签位置（由布局引擎按宽度计算） */
export interface AuditFlowScene {
  width: number;
  height: number;
  nodes: AuditFlowSceneNode[];
  edges: AuditFlowSceneEdge[];
}
