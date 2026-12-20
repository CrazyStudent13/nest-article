<!-- 审核队列（文章管理页「审核队列」tab）：作者提交走人工的审核记录，列表不返回正文（正文在审核抽屉里看）。
     筛选：状态 / 类型 / AI 风险 / 命中分类 / AI 分析状态 / 标题 / 作者；状态默认取 AuditRecordStatusEnum.PENDING，
     此时保持服务端默认序（AI 风险高的在前、同级先来先审），选「全部状态」传 'all'。
     「命中分类」的选项取自当前生效的规则，需要规则查看权限，没有权限时不显示该筛选项。
     状态 / 类型 / AI 分析三组筛选文案与列表标签走数据字典（见 useAuditDict.ts，字典优先、枚举文案兜底）。 -->
<template>
  <div class="audit-queue">
    <FilterBar :loading="queue.loading" :more-active="moreActiveCount" @reset="queue.resetQuery" @search="handleKeywordSearch">
      <el-form-item label="状态">
        <el-select v-model="queue.queryParams.status">
          <el-option v-for="opt in statusOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          <el-option :value="AUDIT_STATUS_ALL" label="全部状态" />
        </el-select>
      </el-form-item>
      <el-form-item label="类型">
        <el-select v-model="queue.queryParams.kind" clearable placeholder="全部">
          <el-option v-for="opt in kindOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
      </el-form-item>
      <el-form-item label="AI 风险">
        <el-select v-model="queue.queryParams.riskLevel" clearable placeholder="全部">
          <el-option v-for="opt in AUDIT_RISK_OPTIONS" :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
      </el-form-item>
      <template #more>
        <el-form-item v-if="categoryOptions.length" label="命中分类">
          <el-select v-model="queue.queryParams.riskTag" clearable filterable placeholder="全部">
            <el-option v-for="item in categoryOptions" :key="item.key" :label="item.name || item.key" :value="item.key" />
          </el-select>
        </el-form-item>
        <el-form-item label="AI 分析">
          <el-select v-model="queue.queryParams.aiStatus" clearable placeholder="全部">
            <el-option v-for="opt in aiStatusOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="标题">
          <el-input v-model="queue.queryParams.title" clearable placeholder="请输入文章标题" @keyup.enter="handleKeywordSearch" />
        </el-form-item>
        <el-form-item label="作者">
          <el-input v-model="queue.queryParams.authorName" clearable placeholder="请输入作者昵称" @keyup.enter="handleKeywordSearch" />
        </el-form-item>
      </template>
    </FilterBar>

    <el-table v-loading="queue.loading" :data="queue.list">
      <!-- 标题：点击打开审核抽屉 -->
      <el-table-column label="标题" min-width="280" show-overflow-tooltip>
        <template #default="{ row }">
          <el-link :underline="false" class="audit-title" type="primary" @click="openAudit(row)">{{ row.title }}</el-link>
        </template>
      </el-table-column>
      <el-table-column label="作者" prop="authorName" show-overflow-tooltip width="120">
        <template #default="{ row }">{{ row.authorName || '已注销用户' }}</template>
      </el-table-column>
      <el-table-column label="类型" width="130">
        <template #default="{ row }">
          <dict-tag type="post_audit_record_kind" :value="row.kind" />
        </template>
      </el-table-column>
      <!-- AI 风险：出了结论显示风险等级 + 命中分类（悬浮看理由）；未出结论显示 AI 分析状态 -->
      <el-table-column min-width="220">
        <template #header>AI 风险</template>
        <template #default="{ row }">
          <el-tooltip v-if="row.riskLevel" :disabled="!row.aiReason" :content="row.aiReason" placement="top">
            <span class="audit-risk">
              <el-tag :type="riskTagType(row.riskLevel)" disable-transitions effect="light" size="small">{{ riskLabel(row.riskLevel) }}</el-tag>
              <el-tag v-for="tag in row.riskTags || []" :key="tag" class="audit-risk__tag" disable-transitions effect="plain" size="small" type="info">{{ categoryName(tag) }}</el-tag>
            </span>
          </el-tooltip>
          <dict-tag v-else type="post_audit_ai_status" :value="row.aiStatus" />
        </template>
      </el-table-column>
      <el-table-column label="提交时间" width="170">
        <template #default="{ row }">{{ formatDateTime(row.createTime) || '—' }}</template>
      </el-table-column>
      <!-- 定时提交的审核记录：审核人通过前必须能直接看到预定的自动发布时间 -->
      <el-table-column label="定时发布" width="205">
        <template #default="{ row }">
          <ScheduledPublishBadge v-if="row.scheduledPublishTime" :value="row.scheduledPublishTime" label="定时发布" />
          <span v-else class="audit-scheduled-empty">—</span>
        </template>
      </el-table-column>
      <!-- 状态：已办结的记录悬浮看审核人 / 时间 / 理由 -->
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tooltip v-if="row.status !== AuditRecordStatusEnum.PENDING" placement="top">
            <template #content>
              {{ row.status === AuditRecordStatusEnum.WITHDRAWN ? '作者撤回' : `审核人：${row.reviewerName || '—'}` }}
              <br />
              时间：{{ formatDateTime(row.reviewTime || row.finishTime) || '—' }}
              <br />
              <template v-if="row.reviewRemark">理由：{{ row.reviewRemark }}</template>
            </template>
            <dict-tag type="post_audit_record_status" :value="row.status" />
          </el-tooltip>
          <dict-tag v-else type="post_audit_record_status" :value="row.status" />
        </template>
      </el-table-column>
      <el-table-column class-name="small-padding" fixed="right" label="操作" width="90">
        <template #default="{ row }">
          <el-button :icon="row.status === AuditRecordStatusEnum.PENDING ? Edit : View" link type="primary" @click="openAudit(row)">
            {{ row.status === AuditRecordStatusEnum.PENDING ? '审核' : '查看' }}
          </el-button>
        </template>
      </el-table-column>
    </el-table>

    <pagination v-show="queue.total > 0" v-model:limit="queue.queryParams.pageSize" v-model:page="queue.queryParams.pageNum" :total="queue.total" @pagination="queue.getList" />

    <!-- 审核抽屉：标题与操作列共用；审核成功刷新队列；带批注的全屏预览由抽屉自己持有（共享 ArticlePreview） -->
    <audit-review-drawer ref="drawerRef" @success="queue.getList" />
  </div>
</template>

<script setup>
import { Edit, View } from '@element-plus/icons-vue';
import { AuditRecordStatusEnum } from '@nest-article/shared';
import { formatDateTime } from '@nest-article/utils';

import { listArticleAudit } from '@/api/post/audit';
import { getCurrentAuditRule } from '@/api/post/audit-rule';
import { useCrud } from '@/composables/common/useCrud';
import { AUDIT_RISK_OPTIONS, AUDIT_STATUS_ALL, riskLabel, riskTagType } from '@/composables/post/auditOptions';
import { useAuditDict } from '@/composables/post/useAuditDict';
import { checkPermi } from '@/utils/permission';

import AuditReviewDrawer from './AuditReviewDrawer.vue';
import ScheduledPublishBadge from './ScheduledPublishBadge.vue';

// 状态 / 类型 / AI 分析三组筛选的文案：字典优先，字典缺失时回落到共享枚举文案
const { statusOptions, kindOptions, aiStatusOptions } = useAuditDict();

// 审核队列列表：status 默认取 AuditRecordStatusEnum.PENDING；不传排序参数，待处理记录按服务端默认序（风险高的在前）
const queue = useCrud({
  api: { list: listArticleAudit },
  idKey: 'id',
  name: '审核记录',
  query: { status: AuditRecordStatusEnum.PENDING, kind: '', riskLevel: '', riskTag: '', aiStatus: '', title: '', authorName: '' }
});

// 标题 / 作者输入框回车搜索前去掉首尾空格（筛选项在 change 时直接查，这两个走回车与搜索按钮）
const handleKeywordSearch = () => {
  queue.queryParams.title = queue.queryParams.title?.trim();
  queue.queryParams.authorName = queue.queryParams.authorName?.trim();
  queue.handleQuery();
};

// ---------- 命中分类筛选项：取当前生效规则的风险分类（需要规则查看权限，取不到就不显示该筛选项） ----------
const categoryOptions = ref([]);

// 折叠区生效条件数：命中分类（有选项时才显示）/ AI 分析 / 标题 / 作者
const moreActiveCount = computed(() => {
  let count = 0;
  if (categoryOptions.value.length && queue.queryParams.riskTag) count++;
  if (queue.queryParams.aiStatus) count++;
  if (queue.queryParams.title?.trim()) count++;
  if (queue.queryParams.authorName?.trim()) count++;
  return count;
});

const loadCategoryOptions = async () => {
  if (!checkPermi(['post:auditRule:list'])) return;
  try {
    const res = await getCurrentAuditRule({ showMsg: false });
    categoryOptions.value = res.data?.rule?.categories || [];
  } catch {
    categoryOptions.value = [];
  }
};

// 列表里的命中分类只存 key：优先显示当前规则的分类名称，规则换过版本的历史记录退回显示 key
const categoryName = (key) => categoryOptions.value.find((item) => item.key === key)?.name || key;

// ---------- 审核抽屉 ----------
const drawerRef = ref(null);
const openAudit = (target) => drawerRef.value?.openAudit(target);

onMounted(() => {
  void loadCategoryOptions();
});

// 初始化加载
queue.getList();

defineExpose({ openAudit });
</script>

<style lang="scss" scoped>
// 标题链接左对齐并占满单元格（show-overflow-tooltip 取单元格文本）
.audit-title {
  justify-content: flex-start;
  width: 100%;
}

.audit-risk {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  vertical-align: middle;

  &__tag {
    margin: 0;
  }
}

.audit-scheduled-empty {
  color: var(--el-text-color-placeholder);
}
</style>
