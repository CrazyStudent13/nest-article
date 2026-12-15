<!-- 通用审核流程条渲染组件（admin 内复用）：只负责把业务适配层传入的 AuditFlowView 按 AuditFlowLayoutSpec 画出来。
     原生 SVG 折线 + HTML 节点 + CSS 动画；节点状态/文案/边色调由各业务自行决定，本组件不感知文章、头像或文件等业务。
     容器宽度由 ResizeObserver 测得后，交给纯函数 buildAuditFlowScene 计算节点坐标与边路径；无第三方图形库、无 JS 逐帧动画。 -->
<template>
  <div v-if="view" ref="rootRef" class="audit-flow" :style="{ height: `${height}px` }" role="group" :aria-label="ariaLabel">
    <div v-if="scene" class="audit-flow__scene" :style="{ width: `${scene.width}px`, height: `${height}px` }">
      <svg class="audit-flow__edges" :width="scene.width" :height="height" :viewBox="`0 0 ${scene.width} ${height}`" aria-hidden="true">
        <g v-for="edge in scene.edges" :key="edge.id" class="audit-flow__edge" :class="`is-${edge.tone}`">
          <path :d="edge.d" class="audit-flow__edge-line" :class="{ 'is-dashed': edge.dashed, 'is-animated': edge.animated }" />
          <polygon :points="edge.arrow" class="audit-flow__edge-arrow" />
        </g>
      </svg>
      <div v-for="node in scene.nodes" :key="node.id" class="audit-flow__node" :class="`is-${node.state}`" :style="{ left: `${node.left}px`, top: `${node.top}px`, width: `${node.width}px`, height: `${node.height}px` }">
        <span class="audit-flow__mark" aria-hidden="true">{{ node.mark }}</span>
        <span class="audit-flow__text">
          <span class="audit-flow__title">{{ node.title }}</span>
          <span class="audit-flow__hint">{{ node.hint }}</span>
        </span>
      </div>
      <template v-for="edge in scene.edges" :key="`label-${edge.id}`">
        <span v-if="edge.label" class="audit-flow__label" :class="`is-${edge.tone}`" :style="{ left: `${edge.labelX}px`, top: `${edge.labelY}px` }">{{ edge.label }}</span>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { buildAuditFlowScene, getAuditFlowHeight } from './auditFlowLayout';

import type { AuditFlowLayoutSpec, AuditFlowView } from './types';

const props = withDefaults(
  defineProps<{
    /** 业务适配层算好的节点 + 边语义视图；null 时不渲染 */
    view: AuditFlowView | null;
    /** 业务声明的固定拓扑布局配置（上排顺序、下排挂载锚点、画布高度） */
    layout: AuditFlowLayoutSpec;
    /** 无障碍名称 */
    ariaLabel?: string;
  }>(),
  { ariaLabel: '审核流程图' }
);

const height = computed(() => getAuditFlowHeight(props.layout));

// ---------- 原生渲染：只需要测容器宽度 + 用纯函数算坐标 ----------
const rootRef = ref<HTMLDivElement>();
/** 容器内容宽度：ResizeObserver 驱动，宽度变化时重新计算坐标（极窄时按规则右侧裁切） */
const containerWidth = ref(0);

/** 场景纯数据：节点坐标、边折线、箭头与标签位置；语义视图 / 布局 / 宽度变化时自动重算 */
const scene = computed(() => {
  if (!props.view || containerWidth.value < 1) return null;
  return buildAuditFlowScene(props.view, containerWidth.value, props.layout);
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
  font-family:
    system-ui,
    -apple-system,
    'Segoe UI',
    'Microsoft YaHei',
    'PingFang SC',
    sans-serif;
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
