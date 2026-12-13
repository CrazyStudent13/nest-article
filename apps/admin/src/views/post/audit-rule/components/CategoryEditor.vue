<!-- 风险分类编辑（行卡片列表）：一行是一个分类，分两行排——第一行 序号 / 标识 / 名称 / 级别 / 删除，
     第二行 判定说明整行铺满（说明通常较长，挤在同一行会被截断），每行是独立卡片，hover 时边框变主题色。
     行内校验仍走 el-form-item 的嵌套属性路径（categories.N.key），由父级 el-form 统一 validate；
     删除 / 新增后父级会 clearValidate，避免下标错位把错误提示留在别的行上。
     级别下拉用 el-select 的 #label 插槽把选中值渲染成彩色 tag（高=danger / 中=warning / 低=primary）。 -->
<template>
  <el-card class="rule-card category-card" shadow="never">
    <template #header>
      <div class="card-head">
        <div class="card-head__title-wrap">
          <span class="card-head__title">风险分类</span>
          <span class="card-head__hint">AI 结论只能命中这里的分类，标识会写进提示词</span>
        </div>
        <el-button v-if="!disabled" :icon="Plus" plain size="small" type="primary" @click="addCategory">新增分类</el-button>
      </div>
    </template>

    <div class="category-list">
      <div v-if="!modelValue.length" class="category-empty">还没有风险分类，点击右上角「新增分类」添加</div>
      <template v-else>
        <div class="category-list__head">
          <span />
          <span>分类标识</span>
          <span>名称</span>
          <span>级别</span>
          <span />
        </div>

        <div v-for="(row, index) in modelValue" :key="index" class="category-row">
          <div class="category-row__main">
            <!-- 序号圆点：拖拽排序暂未做，先用静态序号帮助定位 -->
            <span class="category-row__index">{{ index + 1 }}</span>

            <el-form-item :prop="`categories.${index}.key`" :rules="categoryRules.key" class="category-row__item category-row__item--key">
              <el-input :ref="(el) => setKeyInputRef(el, index)" v-model.trim="row.key" :disabled="disabled" :maxlength="32" class="category-row__mono" placeholder="小写字母/数字/下划线" />
            </el-form-item>

            <el-form-item :prop="`categories.${index}.name`" :rules="categoryRules.name" class="category-row__item category-row__item--name">
              <el-input v-model.trim="row.name" :disabled="disabled" :maxlength="20" placeholder="如 垃圾广告" />
            </el-form-item>

            <el-form-item :prop="`categories.${index}.level`" :rules="categoryRules.level" class="category-row__item category-row__item--level">
              <el-select v-model="row.level" :disabled="disabled" class="level-select" placeholder="级别">
                <template #label="{ value }">
                  <el-tag :type="levelTagType(value)" disable-transitions effect="light" size="small">{{ levelLabel(value) }}</el-tag>
                </template>
                <el-option v-for="opt in AUDIT_LEVEL_OPTIONS" :key="opt.value" :label="opt.label" :value="opt.value" />
              </el-select>
            </el-form-item>

            <el-tooltip v-if="!disabled" :content="modelValue.length > 1 ? '删除该分类' : '至少保留一个分类'" placement="top">
              <span class="category-row__delete-wrap">
                <el-button :disabled="modelValue.length <= 1" :icon="Delete" class="category-row__delete" link type="danger" @click="removeCategory(index)" />
              </span>
            </el-tooltip>
          </div>

          <!-- 判定说明单独一行铺满，长文案不再被截断 -->
          <el-form-item :prop="`categories.${index}.description`" :rules="categoryRules.description" class="category-row__item category-row__desc">
            <el-input v-model.trim="row.description" :disabled="disabled" :maxlength="300" placeholder="判定说明：什么情况算命中这一类（写清边界，越具体 AI 判得越准）" />
          </el-form-item>
        </div>
      </template>
    </div>
  </el-card>
</template>

<script setup>
import { Delete, Plus } from '@element-plus/icons-vue';

import { AUDIT_LEVEL_OPTIONS, levelLabel } from '@/views/post/article/components/auditOptions';

import { levelTagType } from './ruleDisplay';

const props = defineProps({
  // 分类数组（v-model）：[{ key, name, level, description }]
  modelValue: { type: Array, required: true },
  // 无 post:auditRule:edit 时只读：输入框 disabled，隐藏新增 / 删除
  disabled: { type: Boolean, default: false }
});

const emit = defineEmits(['update:modelValue', 'rows-changed']);

// 分类标识在规则内唯一：行内先提示，保存时 server 也会兜底校验
const validateKeyUnique = (rule, value, callback) => {
  const key = String(value ?? '').trim();
  const duplicated = key && props.modelValue.filter((item) => String(item.key ?? '').trim() === key).length > 1;
  callback(duplicated ? new Error('分类标识与其它分类重复') : undefined);
};

// 字段限制与 server 的 SaveAuditRuleDto 保持一致
const categoryRules = {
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

// 新增分类后把焦点落到新行的标识输入框
const keyInputs = ref([]);
const setKeyInputRef = (el, index) => {
  if (el) keyInputs.value[index] = el;
};

const createEmptyCategory = () => ({ key: '', name: '', level: 'medium', description: '' });

const addCategory = () => {
  const nextIndex = props.modelValue.length;
  emit('update:modelValue', [...props.modelValue, createEmptyCategory()]);
  // 下标变了：清掉可能错位的校验提示（父级负责）
  emit('rows-changed');
  nextTick(() => keyInputs.value[nextIndex]?.focus());
};

const removeCategory = (index) => {
  emit('update:modelValue', props.modelValue.filter((_, itemIndex) => itemIndex !== index));
  emit('rows-changed');
};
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

.category-list {
  &__head {
    display: grid;
    grid-template-columns: 22px minmax(150px, 1fr) minmax(150px, 1.05fr) 110px 32px;
    gap: 10px;
    align-items: start;
  }

  &__head {
    padding: 0 10px 8px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}

.category-row {
  padding: 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background-color: var(--el-bg-color);
  transition: border-color 0.2s, box-shadow 0.2s;

  & + .category-row {
    margin-top: 10px;
  }

  &:hover {
    border-color: var(--el-color-primary-light-5);
    box-shadow: 0 2px 8px rgb(0 0 0 / 6%);
  }

  &__index {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    margin-top: 5px;
    border-radius: 50%;
    background-color: var(--el-fill-color);
    color: var(--el-text-color-secondary);
    font-size: 12px;
  }

  // 第一行：序号 / 标识 / 名称 / 级别 / 删除（列宽与表头一致）
  &__main {
    display: grid;
    grid-template-columns: 22px minmax(150px, 1fr) minmax(150px, 1.05fr) 110px 32px;
    gap: 10px;
    align-items: start;
  }

  // 第二行：判定说明铺满，左侧留出与「分类标识」对齐的缩进
  &__desc {
    margin: 8px 0 0;
    padding-left: 32px;
  }

  &__item {
    margin-bottom: 0;

    // 行内校验错误改为占位文档流（默认绝对定位会盖住下一行）
    :deep(.el-form-item__error) {
      position: static;
      padding-top: 2px;
      line-height: 16px;
    }
  }

  &__mono :deep(.el-input__inner) {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }

  &__delete-wrap {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    height: 32px;
  }

  &__delete {
    padding: 0 4px;
  }
}

.level-select {
  width: 100%;
}

.category-empty {
  padding: 20px 0;
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
  text-align: center;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

// 左侧栏变窄时让第一行的输入列按比例收缩，判定说明独占第二行不受影响
@media (max-width: 1400px) {
  .category-list {
    &__head {
      grid-template-columns: 22px minmax(88px, 0.85fr) minmax(100px, 1fr) 88px 28px;
    }
  }

  .category-row__main {
    grid-template-columns: 22px minmax(88px, 0.85fr) minmax(100px, 1fr) 88px 28px;
  }
}
</style>
