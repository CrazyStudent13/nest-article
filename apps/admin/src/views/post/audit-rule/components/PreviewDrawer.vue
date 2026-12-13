<!-- 试跑面板（右侧抽屉，宽 1400px）：用某个规则版本对一批文章逐篇调用模型试跑。
     布局按操作习惯拆成左右两栏：左侧是文章列表（标题 / 作者 / 发布状态 / 审核状态筛选 + 分页 + 多选，上限 5 篇、跨页保留），
     右侧是试跑结果（逐条展示风险等级与完整 AI 结论），选完文章点一次「开始试跑」即可。
     规则来源用下拉框：当前表单规则（未保存也能试跑）/ 已生效版本 / 历史版本；
     结论不落库、只作参考；每篇一次模型调用，逐篇串行避免打满 AI 限流。 -->
<template>
  <el-drawer v-model="visible" append-to-body class="preview-drawer" :close-on-click-modal="false" title="试跑规则" size="1400px">
    <div class="pd">
      <!-- 顶部：规则来源 + 已选 / 开始试跑 -->
      <div class="pd__toolbar">
        <div class="pd__source">
          <span class="pd__label">规则来源</span>
          <el-select v-model="ruleSource" :disabled="running" style="width: 300px" @change="handleSourceChange">
            <el-option v-for="opt in sourceOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
          <span class="pd__source-hint">{{ sourceHint }}</span>
        </div>
        <div class="pd__actions">
          <span class="pd__selected">已选 {{ selectedIds.length }} / {{ MAX_ARTICLES }} 篇</span>
          <el-button v-if="selectedIds.length && !running" link type="primary" @click="clearSelection">清空选择</el-button>
          <el-button :disabled="!runtime?.enabled || !selectedIds.length || running" :loading="running" type="primary" @click="runPreview">
            {{ running ? `试跑中 ${doneCount}/${selectedIds.length}` : `开始试跑${selectedIds.length ? `（${selectedIds.length} 篇）` : ''}` }}
          </el-button>
        </div>
      </div>

      <el-alert v-if="!runtime?.enabled" :closable="false" show-icon title="AI 辅助审核未启用" type="info">
        <template #default>服务端未配置 <code>AI_AUDIT_API_KEY</code>，无法试跑；人工审核不受影响。</template>
      </el-alert>

      <!-- 主体：左选文章 / 右看结果 -->
      <div class="pd__main">
        <section class="pd__articles">
          <div class="pd__filters">
            <el-input v-model="filters.title" clearable placeholder="文章标题" style="width: 190px" @keyup.enter="handleSearch" />
            <el-input v-model="filters.author" clearable placeholder="作者" style="width: 120px" @keyup.enter="handleSearch" />
            <el-select v-model="filters.publishStatus" clearable placeholder="发布状态" style="width: 130px">
              <el-option v-for="dict in post_article_publish_status" :key="dict.value" :label="dict.label" :value="dict.value" />
            </el-select>
            <el-select v-model="filters.auditStatus" clearable placeholder="审核状态" style="width: 130px">
              <el-option v-for="dict in post_article_audit_status" :key="dict.value" :label="dict.label" :value="dict.value" />
            </el-select>
            <el-button type="primary" @click="handleSearch">搜索</el-button>
            <el-button @click="handleReset">重置</el-button>
          </div>

          <el-table
            ref="tableRef"
            v-loading="searching"
            :data="rows"
            class="pd__table"
            row-key="id"
            size="small"
            @selection-change="handleSelectionChange"
          >
            <el-table-column :selectable="canSelectRow" reserve-selection type="selection" width="46" />
            <el-table-column label="文章标题" min-width="220" show-overflow-tooltip>
              <template #default="{ row }">
                <span class="pd__title">{{ row.title }}</span>
              </template>
            </el-table-column>
            <el-table-column label="作者" width="120">
              <template #default="{ row }">{{ row.userInfo?.nickName || row.userInfo?.userName || row.author || '—' }}</template>
            </el-table-column>
            <el-table-column label="发布状态" width="96">
              <template #default="{ row }"><dict-tag type="post_article_publish_status" :value="row.publishStatus" /></template>
            </el-table-column>
            <el-table-column label="审核状态" width="96">
              <template #default="{ row }"><dict-tag type="post_article_audit_status" :value="row.auditStatus" /></template>
            </el-table-column>
            <el-table-column label="创建时间" width="160">
              <template #default="{ row }">{{ formatTime(row.createTime) }}</template>
            </el-table-column>
          </el-table>

          <el-pagination
            v-model:current-page="pageNum"
            class="pd__pager"
            :page-size="pageSize"
            :total="total"
            background
            layout="total, prev, pager, next"
            small
            @current-change="loadArticles"
          />
        </section>

        <section class="pd__results">
          <div class="pd__results-head">
            <span class="pd__label">试跑结果</span>
            <span v-if="results.length" class="pd__results-count">{{ results.length }} 篇</span>
            <span v-if="lastSourceLabel" class="pd__results-source">规则：{{ lastSourceLabel }}</span>
          </div>
          <div v-if="!results.length" class="pd__empty">勾选左侧文章后点「开始试跑」，结论会显示在这里。结果不落库，仅供参考。</div>
          <div v-else class="pd__result-list">
            <div v-for="item in results" :key="item.articleId" v-loading="item.status === 'running'" class="pd__result">
              <div class="pd__result-head">
                <span class="pd__result-title">{{ item.title }}</span>
                <el-tag v-if="item.status === 'done'" :type="riskTagType(item.verdict?.riskLevel)" disable-transitions effect="light" size="small">
                  {{ riskLabel(item.verdict?.riskLevel) || '未给出结论' }}
                </el-tag>
                <el-tag v-else-if="item.status === 'failed'" disable-transitions effect="light" size="small" type="danger">试跑失败</el-tag>
                <el-tag v-else disable-transitions effect="light" size="small" type="info">试跑中</el-tag>
              </div>
              <div v-if="item.status === 'done'" class="pd__result-body">
                <audit-ai-card :ai-enabled="runtime?.enabled" :ai-status="AuditAiStatusEnum.DONE" :categories="categories" :verdict="item.verdict" />
              </div>
              <div v-else-if="item.status === 'failed'" class="pd__result-error">{{ item.error || '试跑失败' }}</div>
            </div>
          </div>
        </section>
      </div>
    </div>

    <template #footer>
      <el-button @click="visible = false">关 闭</el-button>
    </template>
  </el-drawer>
</template>

<script setup>
import { AuditAiStatusEnum } from '@nest-article/shared';
import { ElMessage } from 'element-plus';

import { listArticle } from '@/api/post/article';
import { getAuditRule, previewAuditRule } from '@/api/post/audit-rule';
import { useDict } from '@/composables/useDict';
import { formatTime } from '@/utils/format';
import AuditAiCard from '@/views/post/article/components/AuditAiCard.vue';
import { riskLabel, riskTagType } from '@/views/post/article/components/auditOptions';

const MAX_ARTICLES = 5;

const props = defineProps({
  // 抽屉是否打开（v-model）
  modelValue: { type: Boolean, default: false },
  // AI 接入状态（未启用时禁用试跑）
  runtime: { type: Object, default: null },
  // 当前生效版本（下拉里「已生效版本」选项与结论分类映射用）
  current: { type: Object, default: null },
  // 全部规则版本（下拉里可选历史版本）
  versions: { type: Array, default: () => [] },
  // 当前表单里的分类（用「当前表单规则」试跑时把 tag key 显示成分类名）
  formCategories: { type: Array, default: () => [] },
  // 父级提供的「校验表单并产出规则 payload」函数；返回 null 表示校验未通过（父级已提示）
  buildPayload: { type: Function, default: null }
});

const { post_article_publish_status, post_article_audit_status } = useDict('post_article_publish_status', 'post_article_audit_status');

const emit = defineEmits(['update:modelValue', 'finished']);

const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
});

// 规则来源：form = 当前表单（可能未保存）；active = 当前生效版本（服务端取）；v:<id> = 历史版本（取该版本内容）
const ruleSource = ref('form');
const versionRule = ref(null);
const running = ref(false);
const results = ref([]);
const lastSourceLabel = ref('');

const sourceOptions = computed(() => {
  const options = [{ value: 'form', label: '当前表单规则（未保存也可试跑）' }];
  if (props.current) options.push({ value: 'active', label: `已生效版本 v${props.current.version}` });
  for (const version of props.versions || []) {
    if (version.isActive !== '1') options.push({ value: `v:${version.id}`, label: `历史版本 v${version.version}` });
  }
  return options;
});

const sourceHint = computed(() => {
  if (ruleSource.value === 'form') return '用左侧表单里当前的规则分析，结论里的 ruleId 为空';
  if (ruleSource.value === 'active') return `由服务端用当前生效版本 v${props.current?.version ?? '—'} 分析，结论里的 ruleId 指向该版本`;
  const version = versionRule.value;
  return `用历史版本 v${version?.version ?? '—'} 的内容分析（快照内容，结论里的 ruleId 为空）`;
});

const handleSourceChange = () => {
  versionRule.value = null;
  results.value = [];
  lastSourceLabel.value = '';
};

// 结论卡里的分类 key 要显示成名称：按当前规则来源取对应分类
const categories = computed(() => {
  if (ruleSource.value === 'form') return props.formCategories;
  if (ruleSource.value === 'active') return props.current?.categories || [];
  return versionRule.value?.categories || [];
});

// 文章列表：标题 / 作者 / 发布状态 / 审核状态筛选 + 分页
const tableRef = ref(null);
const rows = ref([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = 10;
const searching = ref(false);
const selectedIds = ref([]);
const filters = ref({ title: '', author: '', publishStatus: '', auditStatus: '' });

const doneCount = computed(() => results.value.filter((item) => item.status === 'done' || item.status === 'failed').length);

const loadArticles = async () => {
  searching.value = true;
  try {
    const res = await listArticle({
      title: filters.value.title.trim() || undefined,
      author: filters.value.author.trim() || undefined,
      publishStatus: filters.value.publishStatus || undefined,
      auditStatus: filters.value.auditStatus || undefined,
      pageNum: pageNum.value,
      pageSize
    });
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

const handleReset = () => {
  filters.value = { title: '', author: '', publishStatus: '', auditStatus: '' };
  handleSearch();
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
  ruleSource.value = 'form';
  versionRule.value = null;
  results.value = [];
  lastSourceLabel.value = '';
  selectedIds.value = [];
  rows.value = [];
  pageNum.value = 1;
  filters.value = { title: '', author: '', publishStatus: '', auditStatus: '' };
  void loadArticles();
});

// 按规则来源产出 preview 接口的 payload；历史版本先取该版本内容快照
const resolvePayload = async () => {
  if (ruleSource.value === 'form') {
    const payload = (await props.buildPayload?.()) || null;
    return payload ? { payload, label: '当前表单规则' } : null;
  }
  if (ruleSource.value === 'active') {
    if (!props.current) {
      ElMessage.warning('还没有生效的审核规则版本');
      return null;
    }
    return { payload: {}, label: `已生效版本 v${props.current.version}` };
  }
  const id = Number(ruleSource.value.slice(2));
  try {
    const res = await getAuditRule(id);
    const rule = res.data;
    versionRule.value = rule;
    return { payload: { standards: rule.standards, categories: rule.categories }, label: `历史版本 v${rule.version}` };
  } catch {
    return null;
  }
};

const runPreview = async () => {
  if (!props.runtime?.enabled) {
    ElMessage.warning('AI 辅助审核未启用，请先在服务端配置 AI_AUDIT_API_KEY');
    return;
  }
  if (!selectedIds.value.length) {
    ElMessage.warning('请先选择要试跑的文章');
    return;
  }
  const resolved = await resolvePayload();
  if (!resolved) return;
  lastSourceLabel.value = resolved.label;

  // 逐篇串行调用：每篇一次模型请求，最多 5 篇，避免并发打满 AI 限流
  const titles = new Map(rows.value.map((row) => [row.id, row.title]));
  results.value = selectedIds.value.map((articleId) => ({ articleId, title: titles.get(articleId) || `文章 #${articleId}`, status: 'running', verdict: null, error: '' }));
  running.value = true;
  try {
    for (const item of results.value) {
      try {
        const res = await previewAuditRule({ articleId: item.articleId, ...resolved.payload });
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
.pd {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.pd__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 20px;
}

.pd__source {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.pd__label {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.pd__source-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.pd__actions {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.pd__selected {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.pd__main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 470px;
  gap: 16px;
  align-items: start;
}

.pd__articles {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.pd__filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.pd__table {
  width: 100%;
}

.pd__title {
  color: var(--el-text-color-primary);
}

.pd__pager {
  justify-content: flex-end;
}

.pd__results {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding-left: 16px;
  border-left: 1px solid var(--el-border-color-lighter);
}

.pd__results-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
}

.pd__results-count {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.pd__results-source {
  margin-left: auto;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.pd__empty {
  padding: 24px 16px;
  border: 1px dashed var(--el-border-color-lighter);
  border-radius: 8px;
  font-size: 12px;
  line-height: 20px;
  color: var(--el-text-color-placeholder);
}

.pd__result-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.pd__result {
  padding: 12px 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background-color: var(--el-bg-color);
}

.pd__result-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.pd__result-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pd__result-body {
  margin-top: 10px;
}

.pd__result-error {
  margin-top: 8px;
  font-size: 12px;
  color: var(--el-color-danger);
}
</style>
