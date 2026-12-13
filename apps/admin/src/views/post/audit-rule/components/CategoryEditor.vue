<!-- 风险分类（只读表格 + 编辑弹窗）：表格一行一个分类，保持紧凑；判定说明在单元格内省略、悬浮 tooltip 看全文；
     编辑 / 新增走小弹窗（四个字段都在弹窗里校验），避免把输入框塞进表格导致行高过大、说明列被截断。
     行内校验统一在弹窗提交时做；父级保存前还会调用本组件暴露的 validateAll() 兜底（历史数据 / 兜底场景）。
     级别用彩色 tag：高=danger / 中=warning / 低=primary。 -->
<template>
  <el-card class="rule-card category-card" shadow="never">
    <template #header>
      <div class="card-head">
        <div class="card-head__title-wrap">
          <span class="card-head__title">风险分类</span>
          <span class="card-head__hint">AI 结论只能命中这里的分类，标识会写进提示词；判定说明悬浮单元格查看</span>
        </div>
        <el-button v-if="!disabled" :icon="Plus" plain size="small" type="primary" @click="openCreate">新增分类</el-button>
      </div>
    </template>

    <el-empty v-if="!modelValue.length" :image-size="64" description="还没有风险分类，点击右上角「新增分类」添加" />

    <el-table v-else class="category-table" :data="modelValue" size="small">
      <el-table-column label="分类标识" width="150">
        <template #default="{ row }">
          <span class="category-table__mono">{{ row.key }}</span>
        </template>
      </el-table-column>
      <el-table-column label="名称" width="130" show-overflow-tooltip prop="name" />
      <el-table-column label="级别" width="88">
        <template #default="{ row }">
          <el-tag :type="levelTagType(row.level)" disable-transitions effect="light" size="small">{{ levelLabel(row.level) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="判定说明" min-width="200" show-overflow-tooltip>
        <template #default="{ row }">
          <span class="category-table__desc">{{ row.description }}</span>
        </template>
      </el-table-column>
      <el-table-column v-if="!disabled" align="right" label="操作" width="108">
        <template #default="{ $index }">
          <el-button link type="primary" @click="openEdit($index)">编辑</el-button>
          <el-tooltip :content="modelValue.length > 1 ? '删除该分类' : '至少保留一个分类'" placement="top">
            <el-button :disabled="modelValue.length <= 1" link type="danger" @click="removeCategory($index)">删除</el-button>
          </el-tooltip>
        </template>
      </el-table-column>
    </el-table>

    <div v-if="modelValue.length" class="category-table__footer">共 {{ modelValue.length }} 个分类</div>

    <!-- 分类编辑弹窗：标识 / 名称 / 级别 / 判定说明 -->
    <el-dialog v-model="dialogOpen" :title="editingIndex < 0 ? '新增风险分类' : '编辑风险分类'" append-to-body width="520px">
      <el-form ref="dialogFormRef" v-no-enter :model="dialogForm" :rules="dialogRules" label-width="84px" @submit.prevent>
        <el-form-item label="分类标识" prop="key">
          <el-input v-model.trim="dialogForm.key" :maxlength="32" class="category-table__mono-input" placeholder="小写字母开头，只能含小写字母、数字、下划线（最长 32 位）" />
        </el-form-item>
        <el-form-item label="名称" prop="name">
          <el-input v-model.trim="dialogForm.name" :maxlength="20" placeholder="如 垃圾广告" />
        </el-form-item>
        <el-form-item label="级别" prop="level">
          <el-select v-model="dialogForm.level" class="level-select" placeholder="请选择级别">
            <template #label="{ value }">
              <el-tag :type="levelTagType(value)" disable-transitions effect="light" size="small">{{ levelLabel(value) }}</el-tag>
            </template>
            <el-option v-for="opt in AUDIT_LEVEL_OPTIONS" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="判定说明" prop="description">
          <el-input
            v-model.trim="dialogForm.description"
            :autosize="{ minRows: 3, maxRows: 6 }"
            :maxlength="300"
            placeholder="什么情况算命中这一类（写清判定边界，越具体 AI 判得越准）"
            show-word-limit
            type="textarea"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogOpen = false">取消</el-button>
        <el-button type="primary" @click="submitDialog">确定</el-button>
      </template>
    </el-dialog>
  </el-card>
</template>

<script setup>
import { Plus } from '@element-plus/icons-vue';

import { AUDIT_LEVEL_OPTIONS, levelLabel } from '@/views/post/article/components/auditOptions';

import { levelTagType } from './ruleDisplay';

const props = defineProps({
  // 分类数组（v-model）：[{ key, name, level, description }]
  modelValue: { type: Array, required: true },
  // 无 post:auditRule:edit 时只读：隐藏新增 / 编辑 / 删除
  disabled: { type: Boolean, default: false }
});

const emit = defineEmits(['update:modelValue', 'rows-changed']);

const dialogOpen = ref(false);
const dialogFormRef = ref(null);
// -1 表示新增；否则为正在编辑的下标
const editingIndex = ref(-1);
const dialogForm = reactive({ key: '', name: '', level: 'medium', description: '' });

// 标识在规则内唯一（编辑时排除自己）
const validateKeyUnique = (rule, value, callback) => {
  const key = String(value ?? '').trim();
  const duplicated = props.modelValue.some((item, index) => index !== editingIndex.value && String(item.key ?? '').trim() === key);
  callback(duplicated ? new Error('分类标识与其它分类重复') : undefined);
};

// 字段限制与 server 的 SaveAuditRuleDto 保持一致
const dialogRules = {
  key: [
    { required: true, whitespace: true, message: '请输入分类标识', trigger: 'blur' },
    { pattern: /^[a-z][a-z0-9_]{0,31}$/, message: '小写字母开头，只能含小写字母、数字、下划线，最长 32 位', trigger: 'blur' },
    { validator: validateKeyUnique, trigger: 'blur' }
  ],
  name: [
    { required: true, whitespace: true, message: '请输入分类名称', trigger: 'blur' },
    { max: 20, message: '分类名称最多 20 个字', trigger: 'blur' }
  ],
  level: [{ required: true, message: '请选择级别', trigger: 'change' }],
  description: [
    { required: true, whitespace: true, message: '请输入判定说明', trigger: 'blur' },
    { max: 300, message: '判定说明最多 300 个字', trigger: 'blur' }
  ]
};

const fillDialog = (item) => {
  dialogForm.key = item?.key ?? '';
  dialogForm.name = item?.name ?? '';
  dialogForm.level = item?.level || 'medium';
  dialogForm.description = item?.description ?? '';
};

const openCreate = () => {
  editingIndex.value = -1;
  fillDialog(null);
  dialogOpen.value = true;
  nextTick(() => dialogFormRef.value?.clearValidate());
};

const openEdit = (index) => {
  editingIndex.value = index;
  fillDialog(props.modelValue[index]);
  dialogOpen.value = true;
  nextTick(() => dialogFormRef.value?.clearValidate());
};

const submitDialog = async () => {
  const valid = await dialogFormRef.value?.validate().catch(() => false);
  if (!valid) return;
  const item = { key: dialogForm.key.trim(), name: dialogForm.name.trim(), level: dialogForm.level, description: dialogForm.description.trim() };
  const next = [...props.modelValue];
  if (editingIndex.value < 0) {
    next.push(item);
  } else {
    next[editingIndex.value] = item;
  }
  emit('update:modelValue', next);
  emit('rows-changed');
  dialogOpen.value = false;
};

const removeCategory = (index) => {
  emit(
    'update:modelValue',
    props.modelValue.filter((_, itemIndex) => itemIndex !== index)
  );
  emit('rows-changed');
};

/**
 * 整组分类兜底校验（父级保存 / 试跑前调用）：返回空串表示通过，否则返回第一条错误文案。
 * 弹窗提交时已校验过，这里主要防止历史数据或异常路径带进非法分类。
 */
const validateAll = () => {
  if (!props.modelValue.length) return '至少保留一个风险分类';
  const seen = new Set();
  for (const [index, item] of props.modelValue.entries()) {
    const key = String(item.key ?? '').trim();
    const name = String(item.name ?? '').trim();
    const description = String(item.description ?? '').trim();
    if (!key) return `第 ${index + 1} 行的分类标识不能为空`;
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(key)) return `第 ${index + 1} 行的分类标识不合法`;
    if (seen.has(key)) return `分类标识重复：${key}`;
    seen.add(key);
    if (!name) return `第 ${index + 1} 行的名称不能为空`;
    if (!item.level) return `第 ${index + 1} 行的级别不能为空`;
    if (!description) return `第 ${index + 1} 行的判定说明不能为空`;
  }
  return '';
};

defineExpose({ validateAll });
</script>

<style lang="scss" scoped>
.rule-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  overflow: hidden;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 16px;

  &__title-wrap {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 10px;
    min-width: 0;
  }

  &__title {
    font-size: 15px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__hint {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}

.category-table {
  &__mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    color: var(--el-text-color-primary);
  }

  &__desc {
    color: var(--el-text-color-regular);
  }

  &__footer {
    margin-top: 10px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}

.category-table__mono-input :deep(.el-input__inner) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.level-select {
  width: 100%;
}
</style>
