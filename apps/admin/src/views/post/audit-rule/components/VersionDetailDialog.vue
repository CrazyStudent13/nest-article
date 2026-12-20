<!-- 规则版本详情（只读弹窗）：版本状态、创建人 / 时间、版本说明、完整审核标准与风险分类。
     从版本时间线的「查看」和右栏「当前生效版本 → 查看完整规则」打开，两处共用一个弹窗。
     非生效版本且有 edit 权限时，底部可以直接「恢复此版本生效」（二次确认由父级兜住）。
     管理端多在 1920×1080 以上使用，弹窗宽度按 1200px 设计（小屏用 92vw 自适应），内容按三列元信息 + 全宽标准 / 分类表排布。 -->
<template>
  <el-dialog v-model="visible" :title="title" append-to-body width="min(1200px, 92vw)" v-loading="loading">
    <div v-if="rule" class="rule-version-body">
      <el-descriptions :column="3" border size="small">
        <el-descriptions-item label="版本">v{{ rule.version }}</el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag v-if="rule.isActive === '1'" disable-transitions effect="light" size="small" type="success">生效中</el-tag>
          <el-tag v-else disable-transitions effect="light" size="small" type="info">历史版本</el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="风险分类">{{ rule.categories?.length ?? 0 }} 个</el-descriptions-item>
        <el-descriptions-item label="创建人">{{ rule.createBy || '—' }}</el-descriptions-item>
        <el-descriptions-item label="创建时间">{{ formatDateTime(rule.createTime) || '—' }}</el-descriptions-item>
        <el-descriptions-item label="版本说明">{{ rule.note || '—' }}</el-descriptions-item>
      </el-descriptions>

      <div class="dialog-subtitle">审核标准</div>
      <div class="rule-block rule-standards">{{ rule.standards }}</div>

      <div class="dialog-subtitle">风险分类（{{ rule.categories?.length ?? 0 }}）</div>
      <el-table :data="rule.categories || []" border size="small">
        <el-table-column label="分类标识" width="180">
          <template #default="{ row }"><span class="rule-key">{{ row.key }}</span></template>
        </el-table-column>
        <el-table-column label="名称" prop="name" width="170" />
        <el-table-column label="级别" width="100">
          <template #default="{ row }">
            <el-tag :type="levelTagType(row.level)" disable-transitions effect="light" size="small">{{ levelLabel(row.level) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="判定说明" min-width="360" prop="description" />
      </el-table>
    </div>

    <template #footer>
      <el-button @click="visible = false">关 闭</el-button>
      <el-button v-if="rule && rule.isActive !== '1' && canEdit" :disabled="!!activating" :loading="activating === rule.id" type="primary" @click="emit('activate', rule)">恢复此版本生效</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { formatDateTime } from '@nest-article/utils';

import { levelLabel } from '@/composables/post/auditOptions';

import { levelTagType } from './ruleDisplay';

const props = defineProps({
  // 弹窗是否打开（v-model）
  modelValue: { type: Boolean, default: false },
  // 详情请求进行中
  loading: { type: Boolean, default: false },
  // 要展示的规则版本（打开时为 null，请求回来后再填）
  rule: { type: Object, default: null },
  // 有 post:auditRule:edit 才显示「恢复此版本生效」
  canEdit: { type: Boolean, default: false },
  // 正在恢复生效的版本 id（恢复请求进行中：该版本按钮 loading；正在恢复别的版本时禁用）
  activating: { type: Number, default: null }
});

const emit = defineEmits(['update:modelValue', 'activate']);

const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
});

const title = computed(() => (props.rule ? `规则版本 v${props.rule.version}` : '规则版本'));
</script>

<style lang="scss" scoped>
// 内容高时弹窗内部滚动，标题与底部按钮保持可见
.rule-version-body {
  max-height: 68vh;
  overflow-y: auto;
  padding-right: 4px;
}

.dialog-subtitle {
  margin: 16px 0 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

// 审核标准：整块浅灰底 + 边框，长文本按内容自然展开（不再单独限高，避免和弹窗体形成嵌套滚动条）；
// 内容超出时只由 .rule-version-body 这一个外层容器滚动
.rule-block {
  padding: 12px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background-color: var(--el-fill-color-lighter);
}

.rule-standards {
  white-space: pre-wrap;
  line-height: 24px;
  color: var(--el-text-color-regular);
}

.rule-key {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
</style>
