<!-- 试跑面板（右侧抽屉，宽 1200px）：用当前表单规则或已生效版本，对一批文章逐篇调用模型试跑。
     文章不再用搜索下拉，而是把「文章管理」的列表搬进来（标题搜索 + 分页 + 多选，上限 5 篇），
     选中的文章跨页保留；结果在下方逐条展示。结论不落库、只作参考；每篇一次模型调用，逐篇串行避免打满 AI 限流。 -->
<template>
  <el-drawer v-model="visible" append-to-body class="preview-drawer" :close-on-click-modal="false" title="试跑规则" size="1200px">
    <div class="preview-drawer__body">
      <!-- 规则来源 -->
      <div class="preview-drawer__section">
        <div class="preview-drawer__label">规则来源</div>
        <el-radio-group v-model="source" size="small">
          <el-radio-button value="form">用当前表单规则</el-radio-button>
          <el-radio-button :disabled="!current" value="active">用已生效版本</el-radio-button>
        </el-radio-group>
        <div class="preview-drawer__hint">
          {{ source === 'form' ? '用左侧表单里当前的规则（未保存也能试跑），结论里的 ruleId 为空' : `用当前生效版本 v${current?.version ?? '—'} 分析，结论里的 ruleId 指向该版本` }}
        </div>
        <el-alert v-if="!runtime?.enabled" :closable="false" class="preview-drawer__alert" show-icon title="AI 辅助审核未启用" type="info">
          <template #default>服务端未配置 <code>AI_AUDIT_API_KEY</code>，无法试跑；人工审核不受影响。</template>
        </el-alert>
      </div>

      <!-- 选择文章：把文章列表搬进来，标题搜索 + 分页 + 多选（跨页保留，上限 5 篇） -->
      <div class="preview-drawer__section">
        <div class="preview-drawer__label">
          选择文章
          <span class="preview-drawer__label-hint">最多 {{ MAX_ARTICLES }} 篇，逐篇调用模型，结论不落库；选择跨页保留</span>
        </div>
        <div class="preview-drawer__toolbar">
          <el-input v-model="keyword" clearable placeholder="输入文章标题搜索" style="width: 280px" @keyup.enter="handleSearch" />
          <el-button type="primary" @click="handleSearch">搜索</el-button>
          <span class="preview-drawer__selected">
            已选 {{ selectedIds.length }} / {{ MAX_ARTICLES }} 篇
            <el-button v-if="selectedIds.length" link type="primary" @click="clearSelection">清空选择</el-button>
          </span>
          <el-button class="preview-drawer__run" :disabled="!runtime?.enabled || !selectedIds.length || running" :loading="running" type="primary" @click="runPreview">
            {{ running ? `试跑中 ${doneCount}/${selectedIds.length}` : `开始试跑${selectedIds.length ? `（${selectedIds.length} 篇）` : ''}` }}
          </el-button>
        </div>

        <el-table
          ref="tableRef"
          v-loading="searching"
          :data="rows"
          class="preview-drawer__table"
          row-key="id"
          size="small"
          @selection-change="handleSelectionChange"
        >
          <el-table-column :selectable="canSelectRow" reserve-selection type="selection" width="46" />
          <el-table-column label="文章标题" min-width="240" show-overflow-tooltip>
            <template #default="{ row }">
              <span class="preview-drawer__title">{{ row.title }}</span>
            </template>
          </el-table-column>
          <el-table-column label="作者" width="130">
            <template #default="{ row }">{{ row.userInfo?.nickName || row.userInfo?.userName || '—' }}</template>
          </el-table-column>
          <el-table-column label="发布状态" width="100">
            <template #default="{ row }"><dict-tag type="post_article_publish_status" :value="row.publishStatus" /></template>
          </el-table-column>
          <el-table-column label="审核状态" width="100">
            <template #default="{ row }"><dict-tag type="post_article_audit_status" :value="row.auditStatus" /></template>
          </el-table-column>
          <el-table-column label="创建时间" width="170">
            <template #default="{ row }">{{ formatTime(row.createTime) }}</template>
          </el-table-column>
        </el-table>

        <el-pagination
          v-model:current-page="pageNum"
          class="preview-drawer__pager"
          :page-size="pageSize"
          :total="total"
          background
          layout="total, prev, pager, next"
          small
          @current-change="loadArticles"
        />
      </div>

      <!-- 结果 -->
      <div v-if="results.length" class="preview-drawer__results">
        <div class="preview-drawer__label">试跑结果（{{ results.length }} 篇）</div>
        <div v-for="item in results" :key="item.articleId" v-loading="item.status === 'running'" class="preview-drawer__result">
          <div class="preview-drawer__result-head">
            <span class="preview-drawer__result-title">{{ item.title }}</span>
            <el-tag v-if="item.status === 'done'" :type="riskTagType(item.verdict?.riskLevel)" disable-transitions effect="light" size="small">
              {{ riskLabel(item.verdict?.riskLevel) || '未给出结论' }}
            </el-tag>
            <el-tag v-else-if="item.status === 'failed'" disable-transitions effect="light" size="small" type="danger">试跑失败</el-tag>
            <el-tag v-else disable-transitions effect="light" size="small" type="info">试跑中</el-tag>
          </div>
          <div v-if="item.status === 'done'" class="preview-drawer__result-body">
            <audit-ai-card :ai-enabled="runtime?.enabled" :ai-status="AuditAiStatusEnum.DONE" :categories="categories" :verdict="item.verdict" />
          </div>
          <div v-else-if="item.status === 'failed'" class="preview-drawer__result-error">{{ item.error || '试跑失败' }}</div>
        </div>
      </div>
    </div>

    <template #footer>
      <div class="preview-drawer__footer">
        <span class="preview-drawer__foot-hint">结果不落库，仅供参考；真实审核不受试跑影响。</span>
        <el-button @click="visible = false">关 闭</el-button>
      </div>
    </template>
  </el-drawer>
</template>

<script setup>
import { AuditAiStatusEnum } from '@nest-article/shared';
import { ElMessage } from 'element-plus';

import { listArticle } from '@/api/post/article';
import { previewAuditRule } from '@/api/post/audit-rule';
import { formatTime } from '@/utils/format';
import AuditAiCard from '@/views/post/article/components/AuditAiCard.vue';
import { riskLabel, riskTagType } from '@/views/post/article/components/auditOptions';

const MAX_ARTICLES = 5;

const props = defineProps({
  // 抽屉是否打开（v-model）
  modelValue: { type: Boolean, default: false },
  // AI 接入状态（未启用时禁用试跑）
  runtime: { type: Object, default: null },
  // 当前生效版本（用于「用已生效版本」与展示版本号）
  current: { type: Object, default: null },
  // 当前表单里的分类（结论卡里把 tag key 显示成分类名）
  formCategories: { type: Array, default: () => [] },
  // 父级提供的「校验表单并产出规则 payload」函数；返回 null 表示校验未通过（父级已提示）
  buildPayload: { type: Function, default: null }
});

const emit = defineEmits(['update:modelValue', 'finished']);

const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
});

// 规则来源：form = 当前表单（可能未保存）；active = 当前生效版本（由 server 取）
const source = ref('form');
const running = ref(false);
const results = ref([]);

// 文章列表：标题搜索 + 分页（把文章管理的列表搬进试跑面板）
const tableRef = ref(null);
const keyword = ref('');
const rows = ref([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = 10;
const searching = ref(false);
const selectedIds = ref([]);

const doneCount = computed(() => results.value.filter((item) => item.status === 'done' || item.status === 'failed').length);
// 结论卡里的分类 key 要显示成名称：按当前规则来源取对应分类
const categories = computed(() => (source.value === 'form' ? props.formCategories : props.current?.categories || []));

const loadArticles = async () => {
  searching.value = true;
  try {
    const res = await listArticle({ title: keyword.value.trim() || undefined, pageNum: pageNum.value, pageSize });
    rows.value = res.data?.list || [];
    total.value = Number(res.data?.total) || 0;
  } catch {
    rows.value = [];
    total.value = 0;
  } finally {
    searching.value = false;
  }
};

const handleSearch = () => {
  pageNum.value = 1;
  void loadArticles();
};

// 已选满 5 篇后其余行不可勾选（已选的仍可取消）
const canSelectRow = (row) => selectedIds.value.length < MAX_ARTICLES || selectedIds.value.includes(row.id);

// el-table 开启 reserve-selection 后，selection-change 会给到跨页选中的全部行
const handleSelectionChange = (selection) => {
  selectedIds.value = selection.map((row) => row.id);
};

const clearSelection = () => {
  tableRef.value?.clearSelection();
  selectedIds.value = [];
};

// 打开抽屉时重置状态并拉第一页
watch(visible, (open) => {
  if (!open) return;
  keyword.value = '';
  pageNum.value = 1;
  results.value = [];
  selectedIds.value = [];
  rows.value = [];
  void loadArticles();
});

const runPreview = async () => {
  if (!props.runtime?.enabled) {
    ElMessage.warning('AI 辅助审核未启用，请先在服务端配置 AI_AUDIT_API_KEY');
    return;
  }
  if (!selectedIds.value.length) {
    ElMessage.warning('请先选择要试跑的文章');
    return;
  }
  // 「用当前表单规则」需要先校验表单；「用已生效版本」直接用 server 上的版本，不需要表单完整
  let payload = {};
  if (source.value === 'form') {
    payload = (await props.buildPayload?.()) || null;
    if (!payload) return;
  } else if (!props.current) {
    ElMessage.warning('还没有生效的审核规则版本');
    return;
  }

  // 逐篇串行调用：每篇一次模型请求，最多 5 篇，避免并发打满 AI 限流
  const titles = new Map(rows.value.map((row) => [row.id, row.title]));
  results.value = selectedIds.value.map((articleId) => ({ articleId, title: titles.get(articleId) || `文章 #${articleId}`, status: 'running', verdict: null, error: '' }));
  running.value = true;
  try {
    for (const item of results.value) {
      try {
        const res = await previewAuditRule({ articleId: item.articleId, ...payload });
        item.verdict = res.data || null;
        item.status = 'done';
      } catch (error) {
        item.status = 'failed';
        item.error = error?.message || '试跑失败';
      }
    }
  } finally {
    running.value = false;
  }
  const summary = {
    total: results.value.length,
    highRisk: results.value.filter((item) => item.status === 'done' && item.verdict?.riskLevel === '3').length,
    failed: results.value.filter((item) => item.status === 'failed').length
  };
  emit('finished', summary);
};
</script>

<style lang="scss" scoped>
.preview-drawer__body {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.preview-drawer__section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.preview-drawer__label {
  display: flex;
  align-items: baseline;
  gap: 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.preview-drawer__label-hint {
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

.preview-drawer__hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.preview-drawer__alert {
  margin-top: 4px;
}

.preview-drawer__toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.preview-drawer__selected {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.preview-drawer__run {
  margin-left: auto;
}

.preview-drawer__table {
  width: 100%;
}

.preview-drawer__title {
  color: var(--el-text-color-primary);
}

.preview-drawer__pager {
  justify-content: flex-end;
}

.preview-drawer__results {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.preview-drawer__result {
  padding: 12px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background-color: var(--el-bg-color);
}

.preview-drawer__result-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.preview-drawer__result-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-drawer__result-body {
  margin-top: 10px;
}

.preview-drawer__result-error {
  margin-top: 8px;
  font-size: 12px;
  color: var(--el-color-danger);
}

.preview-drawer__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.preview-drawer__foot-hint {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
</style>
