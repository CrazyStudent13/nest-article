<!-- 试跑面板（右侧抽屉，最宽 1400px、窄屏按 96vw 收窄）：用某个规则版本对一批文章逐篇调用模型试跑。
     单栏纵向流：顶部是规则来源与试跑操作，中间是整宽的文章选择区（筛选 + 分页 + 多选，上限 5 篇、跨页保留），
     点「开始试跑」后结论以折叠列表出现在列表下方并自动滚过去：每篇一行（标题 + 风险标签），默认全部收起，
     点开才看模型 / 命中分类 / 理由与原文命中；逐篇串行调用、边跑边出。运行中可点「停止」或直接关抽屉：
     没跑完的文章标为已停止，关闭抽屉后旧循环作废，重开不会接着跑上一轮。
     规则来源用下拉框：当前表单规则（未保存也能试跑）/ 已生效版本 / 历史版本；
     结论不落库、只作参考；每篇一次模型调用，逐篇串行避免打满 AI 限流。抽屉不设底部按钮栏，关闭用右上角 × 或 ESC。 -->
<template>
  <el-drawer v-model="visible" append-to-body class="preview-drawer" :close-on-click-modal="false" title="试跑规则" size="min(1400px, 96vw)">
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
          <el-button v-if="running" @click="stopPreview">停止</el-button>
          <el-button :disabled="!runtime?.enabled || !selectedIds.length || running" :loading="running" type="primary" @click="runPreview">
            {{ running ? `试跑中 ${doneCount}/${selectedIds.length}` : `开始试跑${selectedIds.length ? `（${selectedIds.length} 篇）` : ''}` }}
          </el-button>
        </div>
      </div>

      <el-alert v-if="!runtime?.enabled" :closable="false" show-icon title="AI 辅助审核未启用" type="info">
        <template #default>AI 辅助审核未启用，请到「AI 接入」tab 里配置后可试跑；人工审核不受影响。</template>
      </el-alert>

      <!-- 文章选择区：筛选 + 整宽表格 + 分页 -->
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
          <template #default="{ row }">{{ formatDateTime(row.createTime) || '—' }}</template>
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

      <!-- 试跑结果：接在列表下方，折叠列表；默认全部收起，点开看某篇的 AI 详情；开始试跑后自动滚到这里 -->
      <section v-if="results.length" ref="resultsRef" class="pd__results">
        <div class="pd__results-head">
          <span class="pd__label">试跑结果</span>
          <span class="pd__results-count">{{ results.length }} 篇</span>
          <!-- 免责提示跟标题行合并，底部不再单放一行 -->
          <span class="pd__results-hint">结论不落库、只作参考，是否通过始终由人工审核决定</span>
          <span v-if="lastSourceLabel" class="pd__results-source">规则：{{ lastSourceLabel }}</span>
        </div>
        <el-collapse v-model="openKeys" class="pd__result-collapse">
          <el-collapse-item v-for="item in results" :key="item.articleId" :name="item.articleId">
            <template #title>
              <div class="pd__result-head">
                <span class="pd__result-title">{{ item.title }}</span>
                <el-tag v-if="item.status === 'done'" :type="riskTagType(item.verdict?.riskLevel)" disable-transitions effect="light" size="small">
                  {{ riskLabel(item.verdict?.riskLevel) || '未给出结论' }}
                </el-tag>
                <el-tag v-else-if="item.status === 'failed'" disable-transitions effect="light" size="small" type="danger">试跑失败</el-tag>
                <el-tag v-else-if="item.status === 'stopped'" disable-transitions effect="light" size="small" type="info">已停止</el-tag>
                <el-tag v-else disable-transitions effect="light" size="small" type="info">试跑中</el-tag>
              </div>
            </template>
            <!-- 展开内容平铺：模型 / 分类 / 理由 / 命中片段，标题行已有风险标签 -->
            <div v-if="item.status === 'running'" class="pd__result-running">正在分析…</div>
            <div v-else-if="item.status === 'stopped'" class="pd__result-running">试跑已停止，这篇没有得出结论</div>
            <template v-else-if="item.status === 'done'">
              <div class="pd__result-meta">
                <span v-if="item.verdict?.model">模型 {{ item.verdict.model }}</span>
                <span v-if="item.verdict?.tags?.length" class="pd__result-tags">
                  <span>命中分类</span>
                  <el-tag v-for="tag in item.verdict.tags" :key="tag" disable-transitions effect="plain" size="small" type="warning">{{ tagName(tag) }}</el-tag>
                </span>
              </div>
              <p class="pd__result-reason">{{ item.verdict?.reason || '—' }}</p>
              <ul v-if="item.verdict?.hits?.length" class="pd__result-hits">
                <li v-for="(hit, index) in item.verdict.hits" :key="index" class="pd__result-hit">
                  <span class="pd__result-hit-tag">{{ tagName(hit.tag) }}</span>
                  <span class="pd__result-excerpt">{{ hit.excerpt }}</span>
                  <span v-if="hit.note" class="pd__result-note">{{ hit.note }}</span>
                </li>
              </ul>
              <el-alert v-if="item.verdict?.truncated" :closable="false" class="pd__result-alert" show-icon title="正文超过送审长度上限，结尾部分没有送审，请人工查看尾部内容" type="warning" />
              <div v-if="item.verdict?.imageCount > 0" class="pd__result-image-hint">正文含 {{ item.verdict.imageCount }} 张图片：图片不在 AI 审核范围内，请人工查看。</div>
            </template>
            <div v-else-if="item.status === 'failed'" class="pd__result-error">{{ item.error || '试跑失败' }}</div>
          </el-collapse-item>
        </el-collapse>
      </section>
    </div>
  </el-drawer>
</template>

<script setup>
import { useSubmitLock } from '@nest-article/ui';
import { formatDateTime } from '@nest-article/utils';
import { ElMessage } from 'element-plus';

import { listArticle } from '@/api/post/article';
import { getAuditRule, previewAuditRule } from '@/api/post/audit-rule';
import { useDict } from '@/composables/common/useDict';
import { riskLabel, riskTagType } from '@/composables/post/auditOptions';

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
// 试跑提交锁：busy 即「开始试跑」按钮的 loading，点击的同一时刻同步上锁（启用判断、取规则 payload、整批串行调用都在锁内），
// 整批跑完、被停止或抽屉关闭作废后才解锁；进行中的重复点击由锁忽略
const { busy: running, run: runPreviewTask } = useSubmitLock();
// 试跑代次：每点一次「开始试跑」递增；抽屉关闭 / 重开、点「停止」时也递增，旧循环在每次 await 之后对不上代次就退出、不再写结果
let runGeneration = 0;
// 当前在途的试跑请求：停止 / 关闭抽屉时中止，旧循环不必等模型返回（单次最长 90s）才释放锁
let previewAbort = null;
const results = ref([]);
const lastSourceLabel = ref('');
// 结论区在列表下方：开始试跑后滚过去，别让用户自己找
const resultsRef = ref(null);
// 折叠项默认全部收起：先扫标题行的风险标签，想细看再点开
const openKeys = ref([]);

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
  openKeys.value = [];
  lastSourceLabel.value = '';
};

// 结论卡里的分类 key 要显示成名称：按当前规则来源取对应分类
const categories = computed(() => {
  if (ruleSource.value === 'form') return props.formCategories;
  if (ruleSource.value === 'active') return props.current?.categories || [];
  return versionRule.value?.categories || [];
});

// 结论里的分类 key 显示成名称：取不到时退回显示 key
const tagName = (key) => categories.value.find((item) => item.key === key)?.name || key;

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

// 文章列表请求序号：连点搜索 / 翻页时后发先至，只认最后一次请求的结果（关抽屉重开后，旧页的响应也不会盖掉第一页）
let articleSeq = 0;

const loadArticles = async () => {
  const seq = ++articleSeq;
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
    if (seq !== articleSeq) return;
    rows.value = res.data?.list || [];
    total.value = Number(res.data?.total) || 0;
  } catch {
    if (seq !== articleSeq) return;
    rows.value = [];
    total.value = 0;
  } finally {
    if (seq === articleSeq) searching.value = false;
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

// 作废当前这一轮试跑：代次递增让旧循环在下一次 await 之后退出，并中止在途的模型请求（抽屉关闭 / 重开、点「停止」、组件卸载时调用）
const invalidateRun = () => {
  runGeneration += 1;
  previewAbort?.abort();
  previewAbort = null;
};

// 打开抽屉时重置状态并拉第一页；关闭时作废进行中的试跑：中止在途请求、旧循环退出，按钮 loading 随锁释放复位，
// 重开不会接着跑上一轮（此前关闭只清空结果，running 要等旧循环自然结束才复位，期间「开始试跑」一直禁用）
watch(visible, (open) => {
  // 打开时也作废一次：兜住带着进行中的试跑重开的情况
  invalidateRun();
  if (!open) return;
  ruleSource.value = 'form';
  versionRule.value = null;
  results.value = [];
  openKeys.value = [];
  lastSourceLabel.value = '';
  selectedIds.value = [];
  rows.value = [];
  pageNum.value = 1;
  filters.value = { title: '', author: '', publishStatus: '', auditStatus: '' };
  void loadArticles();
});

// 离开页面时同样作废：不在已卸载的组件上继续写结果、发事件
onBeforeUnmount(invalidateRun);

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

// 开始试跑：入口同步上锁（runPreviewTask 在点击的同一时刻上锁，启用判断、取规则 payload、整批串行调用都在锁内），
// 进行中的重复点击由锁忽略；此前锁落在 await resolvePayload() 之后，取规则期间连点会起两轮循环
const runPreview = () =>
  runPreviewTask(async () => {
    if (!props.runtime?.enabled) {
      ElMessage.warning('AI 辅助审核未启用，请先到「AI 接入」tab 里配置');
      return;
    }
    if (!selectedIds.value.length) {
      ElMessage.warning('请先选择要试跑的文章');
      return;
    }
    const generation = ++runGeneration;
    const resolved = await resolvePayload();
    // 取规则期间抽屉被关闭 / 重开或点了停止：这一轮作废
    if (!resolved || generation !== runGeneration) return;
    lastSourceLabel.value = resolved.label;

    // 逐篇串行调用：每篇一次模型请求，最多 5 篇，避免并发打满 AI 限流
    const titles = new Map(rows.value.map((row) => [row.id, row.title]));
    results.value = selectedIds.value.map((articleId) => ({ articleId, title: titles.get(articleId) || `文章 #${articleId}`, status: 'running', verdict: null, error: '' }));
    openKeys.value = [];
    // 结论区刚挂到列表下方，等渲染完再滚过去
    await nextTick();
    if (generation !== runGeneration) return;
    resultsRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });

    const batch = results.value;
    const controller = new AbortController();
    previewAbort = controller;
    for (const item of batch) {
      try {
        const res = await previewAuditRule({ articleId: item.articleId, ...resolved.payload }, { signal: controller.signal });
        if (generation !== runGeneration) return;
        item.verdict = res.data || null;
        item.status = 'done';
      } catch (error) {
        // 被「停止」或关闭抽屉作废（请求已中止）：不再写结果，直接退出
        if (generation !== runGeneration) return;
        item.status = 'failed';
        item.error = error?.message || '试跑失败';
      }
    }
    previewAbort = null;
    const summary = {
      total: batch.length,
      highRisk: batch.filter((item) => item.status === 'done' && item.verdict?.riskLevel === '3').length,
      failed: batch.filter((item) => item.status === 'failed').length
    };
    emit('finished', summary);
  });

// 停止试跑：作废当前这一轮（中止在途请求），还没轮到与正在分析的文章标成「已停止」，已出结论的保留；被停止的一轮不产出试跑摘要
const stopPreview = () => {
  if (!running.value) return;
  invalidateRun();
  results.value.forEach((item) => {
    if (item.status === 'running') {
      item.status = 'stopped';
    }
  });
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

// 结论区接在列表下方：上边一条分隔线划分「选文章 / 看结论」两段
.pd__results {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 14px;
  border-top: 1px solid var(--el-border-color-lighter);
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

// 折叠列表：沿用 Element Plus 自带的平面分隔线，不再额外套卡片
.pd__result-collapse {
  :deep(.el-collapse-item__header) {
    padding: 0 12px;
    gap: 10px;
  }

  :deep(.el-collapse-item__content) {
    padding: 0 12px 14px;
  }
}

// 折叠标题行：标题占满剩余宽度（过长省略），风险标签贴右，箭头由组件自带
.pd__result-head {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
  min-width: 0;
}

.pd__result-title {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pd__result-running {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

// 结论细节平铺：模型 / 命中分类一行，理由一段，命中片段浅底小条
.pd__result-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.pd__result-tags {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.pd__result-reason {
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--el-text-color-regular);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.pd__result-hits {
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pd__result-hit {
  padding: 6px 8px;
  border-radius: 4px;
  background-color: var(--el-fill-color-light);
  font-size: 12px;
  line-height: 20px;
  overflow-wrap: anywhere;
}

.pd__result-hit-tag {
  margin-right: 6px;
  color: var(--el-color-warning);
}

.pd__result-excerpt {
  color: var(--el-text-color-primary);
}

.pd__result-note {
  display: block;
  color: var(--el-text-color-secondary);
}

.pd__result-alert {
  margin-top: 8px;
}

.pd__result-image-hint {
  margin-top: 6px;
  font-size: 12px;
  line-height: 20px;
  color: var(--el-text-color-secondary);
}

.pd__result-error {
  margin-top: 8px;
  font-size: 12px;
  color: var(--el-color-danger);
}

// 免责声明并进标题行，不再在底部单放一行
.pd__results-hint {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
</style>
