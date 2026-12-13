<!-- 试跑面板（右侧抽屉）：用当前表单规则或已生效版本，一次选择多篇文章逐篇调用模型试跑。
     为什么用抽屉而不是塞在规则页右栏：试跑是「拿规则跑一批样本」的动作，结果需要空间逐条看，
     右栏放不下；抽屉里可以多选、看到进度和每篇的结论，方便快速发现规则过严 / 过松。
     结论不落库、只作参考；每篇一次模型调用，最多 5 篇，逐篇串行调用避免并发打满 AI 限流。 -->
<template>
  <el-drawer v-model="visible" append-to-body class="preview-drawer" :close-on-click-modal="false" title="试跑规则" size="900px">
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

      <!-- 选择文章（多选，最多 5 篇） -->
      <div class="preview-drawer__section">
        <div class="preview-drawer__label">
          选择文章
          <span class="preview-drawer__label-hint">最多 5 篇，逐篇调用模型，结论不落库</span>
        </div>
        <el-select
          v-model="selectedIds"
          :disabled="running"
          :loading="searching"
          :multiple-limit="MAX_ARTICLES"
          :remote-method="searchArticles"
          class="preview-drawer__select"
          filterable
          multiple
          placeholder="输入标题搜索文章，可多选"
          remote
        >
          <el-option v-for="item in articleOptions" :key="item.id" :label="item.title" :value="item.id">
            <div class="article-option">
              <span class="article-option__title">{{ item.title }}</span>
              <span class="article-option__author">{{ item.userInfo?.nickName || '' }}</span>
            </div>
          </el-option>
        </el-select>
        <div v-if="selectedIds.length" class="preview-drawer__selected">已选 {{ selectedIds.length }} 篇</div>
        <el-button class="preview-drawer__run" :disabled="!runtime?.enabled || !selectedIds.length || running" :loading="running" type="primary" @click="runPreview">
          {{ running ? `试跑中 ${doneCount}/${selectedIds.length}` : '开始试跑' }}
        </el-button>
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
const selectedIds = ref([]);
const articleOptions = ref([]);
const searching = ref(false);
const running = ref(false);
const results = ref([]);

const doneCount = computed(() => results.value.filter((item) => item.status === 'done' || item.status === 'failed').length);
// 结论卡里的分类 key 要显示成名称：按当前规则来源取对应分类
const categories = computed(() => (source.value === 'form' ? props.formCategories : props.current?.categories || []));

const searchArticles = async (keyword = '') => {
  searching.value = true;
  try {
    const res = await listArticle({ title: keyword.trim() || undefined, pageNum: 1, pageSize: 20 });
    articleOptions.value = res.data?.list || [];
  } catch {
    articleOptions.value = [];
  } finally {
    searching.value = false;
  }
};

// 打开抽屉时默认拉一页文章，并清掉上次结果与选择
watch(visible, (open) => {
  if (!open) return;
  selectedIds.value = [];
  results.value = [];
  void searchArticles();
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

  // 逐篇串行调用：每篇一次模型请求，避免并发打满 AI 限流
  const titles = new Map(articleOptions.value.map((item) => [item.id, item.title]));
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

.preview-drawer__select {
  width: 100%;
}

.preview-drawer__selected {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.preview-drawer__run {
  align-self: flex-start;
}

.preview-drawer__results {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 4px;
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

.article-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;

  &__title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__author {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}
</style>
