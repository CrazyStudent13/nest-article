<!-- 调度日志抽屉：在当前页直接查看任务执行日志；传入 job 时顶部展示任务描述/频率并在抽屉内只看该任务，否则查看全部日志 -->
<template>
  <el-drawer
    v-model="open"
    append-to-body
    class="job-log-drawer"
    :close-on-click-modal="false"
    size="min(1080px, 92vw)"
  >
    <template #header>
      <div class="job-log-header">
        <div class="job-log-header__main">
          <span class="job-log-header__title">{{ isScoped ? job.jobName : '调度日志' }}</span>
          <el-tag v-if="isScoped && groupLabel" disable-transitions effect="plain" round size="small">
            {{ groupLabel }}
          </el-tag>
          <el-tag
            v-if="isScoped && statusLabel"
            :type="job.status === '0' ? 'success' : 'danger'"
            disable-transitions
            effect="light"
            round
            size="small"
          >
            {{ statusLabel }}
          </el-tag>
        </div>
      </div>
    </template>

    <div class="job-log-body">
      <section v-if="isScoped" class="job-task-card">
        <div class="job-task-card__head">
          <span class="job-task-card__title">任务描述</span>
          <span v-if="job.jobId" class="job-task-card__id">任务编号 #{{ job.jobId }}</span>
        </div>
        <p class="job-task-card__desc" :class="{ 'is-empty': !job.remark }">{{ job.remark || '暂无任务描述' }}</p>
        <div class="job-task-card__meta">
          <div class="job-task-card__meta-item">
            <span class="job-task-card__meta-label">执行频率</span>
            <span class="job-task-card__meta-value">{{ describeCron(job.cronExpression) }}</span>
            <code v-if="job.cronExpression" class="job-task-card__code">{{ job.cronExpression }}</code>
          </div>
          <div v-if="job.invokeTarget" class="job-task-card__meta-item job-task-card__meta-item--method">
            <span class="job-task-card__meta-label">调用方法</span>
            <code class="job-task-card__code">{{ job.invokeTarget }}</code>
          </div>
        </div>
      </section>

      <div class="job-log-content">
        <div class="job-log-filters">
          <div class="job-log-filters__fields">
            <template v-if="!isScoped">
              <el-input
                v-model="jobLog.queryParams.jobName"
                clearable
                placeholder="任务名称"
                style="width: 170px"
                @keyup.enter="jobLog.handleQuery"
              />
              <el-select v-model="jobLog.queryParams.jobGroup" clearable placeholder="任务分组" style="width: 130px">
                <el-option v-for="dict in sys_job_group" :key="dict.value" :label="dict.label" :value="dict.value" />
              </el-select>
            </template>
            <el-select v-model="jobLog.queryParams.status" clearable placeholder="执行状态" style="width: 120px">
              <el-option v-for="dict in sys_common_status" :key="dict.value" :label="dict.label" :value="dict.value" />
            </el-select>
            <el-date-picker
              v-model="dateRange"
              end-placeholder="结束日期"
              range-separator="至"
              single-panel
              start-placeholder="开始日期"
              style="width: 260px; flex: 0 0 260px"
              type="daterange"
              value-format="YYYY-MM-DD"
            />
          </div>
          <div class="job-log-filters__actions">
            <el-button :icon="Search" type="primary" @click="jobLog.handleQuery">查询</el-button>
            <el-button :icon="RefreshLeft" @click="resetQuery">重置</el-button>
          </div>
        </div>

        <div class="job-log-toolbar">
          <span class="job-log-toolbar__summary">
            共 <strong>{{ jobLog.total }}</strong> 条执行记录
            <span v-if="jobLog.total" class="job-log-toolbar__hint">· 展开行可查看调用方法与异常信息</span>
          </span>
          <div class="job-log-toolbar__actions">
            <el-button :icon="Refresh" :loading="jobLog.loading" @click="jobLog.getList">刷新</el-button>
            <el-button v-hasPermi="['monitor:job:remove']" :icon="Delete" plain type="danger" @click="handleClean">清空日志</el-button>
            <el-button v-hasPermi="['monitor:job:export']" :icon="Download" plain @click="handleExport">导出</el-button>
          </div>
        </div>

        <div class="job-log-table-card">
          <el-table v-loading="jobLog.loading" :data="jobLog.list" height="100%" row-key="jobLogId">
            <el-table-column type="expand" width="44">
              <template #default="scope">
                <div class="job-log-detail">
                  <div class="job-log-detail__grid">
                    <div class="job-log-detail__item">
                      <span class="job-log-detail__label">任务分组</span>
                      <div class="job-log-detail__value">
                        <dict-tag type="sys_job_group" :value="scope.row.jobGroup" />
                      </div>
                    </div>
                    <div class="job-log-detail__item">
                      <span class="job-log-detail__label">调用方法</span>
                      <code class="job-log-detail__code">{{ scope.row.invokeTarget || '—' }}</code>
                    </div>
                    <div class="job-log-detail__item job-log-detail__item--full">
                      <span class="job-log-detail__label">日志信息</span>
                      <span class="job-log-detail__value">{{ scope.row.jobMessage || '—' }}</span>
                    </div>
                    <div v-if="scope.row.status === '1'" class="job-log-detail__item job-log-detail__item--full">
                      <span class="job-log-detail__label">异常信息</span>
                      <pre class="job-log-detail__error">{{ scope.row.exceptionInfo || '无异常详情' }}</pre>
                    </div>
                  </div>
                </div>
              </template>
            </el-table-column>
            <el-table-column align="center" label="日志编号" prop="jobLogId" width="88" />
            <el-table-column
              v-if="!isScoped"
              align="center"
              label="任务名称"
              prop="jobName"
              :show-overflow-tooltip="true"
              min-width="150"
            />
            <el-table-column align="center" label="日志信息" prop="jobMessage" :show-overflow-tooltip="true" min-width="220" />
            <el-table-column align="center" label="执行状态" prop="status" width="96">
              <template #default="scope">
                <dict-tag type="sys_common_status" :value="scope.row.status" />
              </template>
            </el-table-column>
            <el-table-column align="center" label="执行时间" prop="createTime" width="172">
              <template #default="scope">
                <span>{{ formatTime(scope.row.createTime) }}</span>
              </template>
            </el-table-column>
            <template #empty>
              <el-empty :image-size="88" description="暂无调度日志" />
            </template>
          </el-table>
        </div>

        <div v-show="jobLog.total > 0" class="job-log-pagination">
          <pagination
            v-model:limit="jobLog.queryParams.pageSize"
            v-model:page="jobLog.queryParams.pageNum"
            :total="jobLog.total"
            @pagination="jobLog.getList"
          />
        </div>
      </div>
    </div>
  </el-drawer>
</template>

<script setup>
import { Delete, Download, Refresh, RefreshLeft, Search } from '@element-plus/icons-vue';

import { cleanJobLog, listJobLog } from '@/api/monitor/jobLog';
import { addDateRange } from '@/composables/common/useCommon';
import { useCrud } from '@/composables/common/useCrud';
import { useDict } from '@/composables/common/useDict';
import { download } from '@/composables/common/useRequest';

import { describeCron, jobStatusLabel } from '../cron';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  /** 传入任务行时只看该任务日志并在顶部展示任务描述；为空时查看全部日志 */
  job: { type: Object, default: null }
});
const emit = defineEmits(['update:modelValue']);

const open = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
});

const { sys_common_status, sys_job_group } = useDict('sys_common_status', 'sys_job_group');

const isScoped = computed(() => !!props.job?.jobName);
const statusLabel = computed(() => (isScoped.value ? jobStatusLabel(props.job?.status) : ''));
const groupLabel = computed(() => {
  const group = props.job?.jobGroup;
  if (!group) return '';
  return (sys_job_group.value || []).find((item) => item.value === group)?.label || group;
});
const dateRange = ref([]);

const jobLog = useCrud({
  api: {
    list: (params) => listJobLog(addDateRange(params, dateRange.value))
  },
  idKey: 'jobLogId',
  name: '调度日志',
  query: { jobName: undefined, jobGroup: undefined, status: undefined }
});

const formatTime = (value) => (value ? dayjs(value).format('YYYY-MM-DD HH:mm:ss') : '—');

/** 重置筛选：按当前打开方式恢复任务范围，并清空状态/时间条件 */
const resetQuery = () => {
  jobLog.queryParams.jobName = isScoped.value ? props.job.jobName : undefined;
  jobLog.queryParams.jobGroup = isScoped.value ? props.job.jobGroup : undefined;
  jobLog.queryParams.status = undefined;
  dateRange.value = [];
  jobLog.handleQuery();
};

/** 抽屉打开或切换任务时重置条件并加载 */
const reloadByScope = () => {
  jobLog.queryParams.jobName = isScoped.value ? props.job.jobName : undefined;
  jobLog.queryParams.jobGroup = isScoped.value ? props.job.jobGroup : undefined;
  jobLog.queryParams.status = undefined;
  dateRange.value = [];
  jobLog.handleQuery();
};

watch(
  () => [props.modelValue, props.job?.jobId],
  ([visible]) => {
    if (visible) reloadByScope();
  },
  { immediate: true }
);

const handleExport = () => {
  const params = addDateRange(
    {
      ...jobLog.queryParams,
      jobName: isScoped.value ? props.job.jobName : jobLog.queryParams.jobName,
      jobGroup: isScoped.value ? props.job.jobGroup : jobLog.queryParams.jobGroup
    },
    dateRange.value
  );
  download('monitor/jobLog/export', params, `job_log_${Date.now()}.xlsx`);
};

const handleClean = () => {
  ElMessageBox.confirm('是否确认清空所有调度日志数据项？该操作会清空全部任务的日志。', '系统提示', {
    confirmButtonText: '确定',
    cancelButtonText: '取消',
    type: 'warning'
  })
    .then(() => cleanJobLog())
    .then(() => {
      jobLog.queryParams.pageNum = 1;
      jobLog.getList();
      ElMessage.success('清空成功');
    })
    .catch(() => {});
};
</script>

<style lang="scss" scoped>
:global(.job-log-drawer .el-drawer__header) {
  margin-bottom: 0;
  padding: 16px 24px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background-color: var(--el-bg-color);
  color: var(--el-text-color-primary);
}

:global(.job-log-drawer .el-drawer__body) {
  display: flex;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
  background-color: var(--el-bg-color);
}

.job-log-header {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;

  &__main {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    min-width: 0;
  }

  &__title {
    max-width: 100%;
    overflow: hidden;
    color: var(--el-text-color-primary);
    font-size: 16px;
    font-weight: 600;
    line-height: 1.4;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.job-log-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
  padding: 16px 24px 20px;
  overflow: hidden;
  background-color: var(--el-bg-color);
}

.job-task-card {
  flex-shrink: 0;
  padding: 14px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background-color: var(--el-fill-color-lighter);

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 6px;
  }

  &__title {
    color: var(--el-text-color-regular);
    font-size: 12px;
    font-weight: 600;
  }

  &__id {
    flex-shrink: 0;
    color: var(--el-text-color-secondary);
    font-size: 12px;
  }

  &__desc {
    margin: 0;
    color: var(--el-text-color-primary);
    font-size: 14px;
    line-height: 1.65;
    white-space: pre-wrap;
    word-break: break-word;

    &.is-empty {
      color: var(--el-text-color-placeholder);
    }
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 24px;
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px dashed var(--el-border-color);
  }

  &__meta-item {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-size: 12px;
  }

  &__meta-label {
    flex-shrink: 0;
    color: var(--el-text-color-secondary);
  }

  &__meta-value {
    color: var(--el-text-color-regular);
    font-weight: 500;
  }

  &__code {
    padding: 1px 6px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 4px;
    background-color: var(--el-bg-color);
    color: var(--el-text-color-regular);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    line-height: 1.6;
    word-break: break-all;
  }
}

.job-log-content {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.job-log-filters {
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 12px;
  padding: 12px 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background-color: var(--el-fill-color-lighter);

  &__fields {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  &__actions {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 8px;
    margin-left: auto;

    .el-button + .el-button {
      margin-left: 0;
    }
  }
}

.job-log-toolbar {
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;

  &__summary {
    color: var(--el-text-color-secondary);
    font-size: 13px;

    strong {
      color: var(--el-text-color-primary);
      font-weight: 600;
    }
  }

  &__hint {
    color: var(--el-text-color-placeholder);
    font-size: 12px;
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 8px;

    .el-button + .el-button {
      margin-left: 0;
    }
  }
}

.job-log-table-card {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background-color: var(--el-bg-color);

  :deep(.el-table) {
    --el-table-border-color: var(--el-border-color-lighter);
  }

  :deep(.el-table__inner-wrapper::before) {
    display: none;
  }

  :deep(.el-table__expanded-cell) {
    padding: 0 !important;
    background-color: var(--el-fill-color-lighter);
  }

  :deep(.el-table__expanded-cell .cell) {
    padding: 0;
  }
}

.job-log-pagination {
  display: flex;
  flex-shrink: 0;
  justify-content: flex-end;
}

.job-log-detail {
  padding: 14px 16px 14px 24px;
  background-color: var(--el-fill-color-lighter);

  &__grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 20px;
    padding: 12px 14px;
    border-left: 3px solid var(--el-color-primary-light-5);
    border-radius: 0 6px 6px 0;
    background-color: var(--el-bg-color);
  }

  &__item {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    min-width: 0;
    color: var(--el-text-color-primary);
    font-size: 13px;
    line-height: 1.6;

    &--full {
      grid-column: 1 / -1;
    }
  }

  &__label {
    flex-shrink: 0;
    width: 60px;
    color: var(--el-text-color-secondary);
  }

  &__value {
    flex: 1;
    min-width: 0;
    color: var(--el-text-color-primary);
    white-space: pre-wrap;
    word-break: break-word;
  }

  &__code {
    flex: 1;
    min-width: 0;
    padding: 1px 5px;
    border-radius: 4px;
    background-color: var(--el-fill-color);
    color: var(--el-text-color-regular);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    line-height: 1.6;
    word-break: break-all;
  }

  &__error {
    flex: 1;
    min-width: 0;
    margin: 0;
    color: var(--el-color-danger);
    font-family: inherit;
    font-size: 13px;
    white-space: pre-wrap;
    word-break: break-word;
  }
}

@media (max-width: 900px) {
  .job-log-body {
    padding: 12px;
  }

  .job-log-filters__actions {
    margin-left: 0;
  }

  .job-log-detail {
    padding: 12px;

    &__grid {
      grid-template-columns: 1fr;
    }

    &__item--full {
      grid-column: auto;
    }
  }
}
</style>
