<template>
  <div class="app-container">
    <div class="main-card">
      <FilterBar :loading="job.loading" @reset="job.resetQuery" @search="job.handleQuery">
        <el-form-item label="任务名称">
          <el-input v-model="job.queryParams.jobName" clearable placeholder="请输入任务名称" @keyup.enter="job.handleQuery" />
        </el-form-item>
        <el-form-item label="任务组名">
          <el-select v-model="job.queryParams.jobGroup" clearable placeholder="请选择任务组名">
            <el-option v-for="dict in sys_job_group" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="任务状态">
          <el-select v-model="job.queryParams.status" clearable placeholder="请选择任务状态">
            <el-option
              v-for="dict in sys_job_status"
              :key="dict.value"
              :label="statusDictLabel(dict)"
              :value="dict.value"
            />
          </el-select>
        </el-form-item>
      </FilterBar>

      <el-row class="mb8" :gutter="10">
        <el-col :span="1.5">
          <el-button v-hasPermi="['monitor:job:add']" :icon="Plus" plain type="primary" @click="job.handleAdd">新增</el-button>
        </el-col>
        <el-col :span="1.5">
          <el-button v-hasPermi="['monitor:job:remove']" :disabled="job.multiple" :icon="Delete" plain type="danger" @click="job.handleDelete">删除</el-button>
        </el-col>
        <el-col :span="1.5">
          <el-button v-hasPermi="['monitor:job:export']" :icon="Download" plain type="warning" @click="job.handleExport">导出</el-button>
        </el-col>
        <el-col :span="1.5">
          <el-button v-hasPermi="['monitor:job:query']" :icon="Operation" plain type="info" @click="handleJobLog()">调度日志</el-button>
        </el-col>
      </el-row>

      <el-table v-loading="job.loading" :data="job.list" @selection-change="job.handleSelectionChange">
        <el-table-column align="center" type="selection" width="55" />
        <el-table-column align="center" label="任务编号" prop="jobId" width="100" />
        <el-table-column align="center" label="任务名称" prop="jobName">
          <template #default="scope">
            <el-tooltip
              :content="scope.row.remark || '暂无任务描述'"
              placement="top-start"
              popper-class="job-name-tooltip"
              :show-after="200"
            >
              <span class="job-name-cell">{{ scope.row.jobName }}</span>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column align="center" label="任务组名" prop="jobGroup">
          <template #default="scope">
            <dict-tag type="sys_job_group" :value="scope.row.jobGroup" />
          </template>
        </el-table-column>
        <el-table-column align="center" label="调用目标字符串" prop="invokeTarget" :show-overflow-tooltip="true" min-width="160" />
        <el-table-column align="center" label="执行频率" min-width="150">
          <template #default="scope">
            <span class="job-schedule-cell">{{ describeCron(scope.row.cronExpression) }}</span>
          </template>
        </el-table-column>
        <el-table-column align="center" width="108">
          <template #header>
            <el-tooltip content="已启用表示已加入定时调度，到点会自动执行；实际执行情况看「最近执行」或调度日志" placement="top">
              <span class="job-status-header">
                调度状态
                <el-icon><QuestionFilled /></el-icon>
              </span>
            </el-tooltip>
          </template>
          <template #default="scope">
            <el-tag :type="scope.row.status === '0' ? 'success' : 'danger'" :style="{ cursor: canChangeStatus ? 'pointer' : 'default' }" @click="handleStatusClick(scope.row)">
              {{ jobStatusLabel(scope.row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column align="center" label="最近执行" min-width="190">
          <template #default="scope">
            <div v-if="scope.row.lastExecuteTime" class="job-last-run">
              <span class="job-last-run__time">{{ formatDateTime(scope.row.lastExecuteTime) }}</span>
              <el-tag
                :type="scope.row.lastExecuteStatus === '1' ? 'danger' : 'success'"
                disable-transitions
                effect="plain"
                size="small"
              >
                {{ scope.row.lastExecuteStatus === '1' ? '失败' : '成功' }}
              </el-tag>
            </div>
            <span v-else class="job-last-run__empty">暂无执行记录</span>
          </template>
        </el-table-column>
        <el-table-column align="center" class-name="small-padding" label="操作" width="200">
          <template #default="scope">
            <el-tooltip content="修改" placement="top">
              <el-button v-hasPermi="['monitor:job:edit']" :icon="Edit" link type="primary" @click="job.handleUpdate(scope.row)" />
            </el-tooltip>
            <el-tooltip content="删除" placement="top">
              <el-button v-hasPermi="['monitor:job:remove']" :icon="Delete" link type="primary" @click="job.handleDelete(scope.row)" />
            </el-tooltip>
            <el-tooltip content="立即执行一次（仅本次手动触发，不改动定时周期）" placement="top">
              <el-button v-hasPermi="['monitor:job:changeStatus']" :icon="CaretRight" link type="primary" @click="handleRun(scope.row)" />
            </el-tooltip>
            <el-tooltip content="任务详细" placement="top">
              <el-button v-hasPermi="['monitor:job:query']" :icon="View" link type="primary" @click="handleView(scope.row)" />
            </el-tooltip>
            <el-tooltip content="查看调度日志" placement="top">
              <el-button v-hasPermi="['monitor:job:query']" :icon="Operation" link type="primary" @click="handleJobLog(scope.row)" />
            </el-tooltip>
          </template>
        </el-table-column>
      </el-table>

      <pagination v-show="job.total > 0" v-model:limit="job.queryParams.pageSize" v-model:page="job.queryParams.pageNum" :total="job.total" @pagination="job.getList" />

      <!-- 添加或修改定时任务对话框 -->
      <AppDialog v-model="job.open" class="job-dialog job-form-dialog" :title="job.title" width="820px">
        <el-form ref="jobRef" v-no-enter label-width="120px" :model="job.form" :rules="rules">
          <el-row>
            <el-col :span="12">
              <el-form-item label="任务名称" prop="jobName">
                <el-input v-model="job.form.jobName" placeholder="请输入任务名称" />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="任务分组" prop="jobGroup">
                <el-select v-model="job.form.jobGroup" placeholder="请选择">
                  <el-option v-for="dict in sys_job_group" :key="dict.value" :label="dict.label" :value="dict.value" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="24">
              <el-form-item prop="invokeTarget">
                <template #label>
                  <span>
                    调用方法
                    <el-tooltip placement="top">
                      <template #content>
                        <div>
                          Bean调用示例：ryTask.ryParams('ry')
                          <br />
                          Class类调用示例：com.ruoyi.quartz.task.RyTask.ryParams('ry')
                          <br />
                          参数说明：支持字符串，布尔类型，长整型，浮点型，整型
                        </div>
                      </template>
                      <el-icon><question-filled /></el-icon>
                    </el-tooltip>
                  </span>
                </template>
                <el-input v-model="job.form.invokeTarget" placeholder="请输入调用目标字符串" />
              </el-form-item>
            </el-col>
            <el-col :span="24">
              <el-form-item prop="cronExpression">
                <template #label>
                  <span>
                    执行周期
                    <el-tooltip placement="top">
                      <template #content>
                        <div>
                          Cron 表达式决定任务自动循环执行的频率
                          <br />
                          从左到右依次为：秒、分、时、日、月、周
                          <br />
                          例：0 0/10 * * * ? 表示每 10 分钟执行一次
                        </div>
                      </template>
                      <el-icon><question-filled /></el-icon>
                    </el-tooltip>
                  </span>
                </template>
                <div class="job-cron-field">
                  <el-input v-model="job.form.cronExpression" placeholder="请输入 cron 表达式，如 0 0/10 * * * ?">
                    <template #append>
                      <el-button type="primary" @click="handleShowCron">
                        生成表达式
                        <i class="el-icon-time el-icon--right"></i>
                      </el-button>
                    </template>
                  </el-input>
                  <span class="job-cron-field__hint">当前频率：{{ describeCron(job.form.cronExpression) }}</span>
                </div>
              </el-form-item>
            </el-col>
            <el-col v-if="job.form.jobId !== undefined" :span="24">
              <el-form-item label="状态">
                <el-radio-group v-model="job.form.status">
                  <el-radio v-for="dict in sys_job_status" :key="dict.value" :label="dict.value">{{ statusDictLabel(dict) }}</el-radio>
                </el-radio-group>
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item prop="misfirePolicy">
                <template #label>
                  <span>
                    错过策略
                    <el-tooltip placement="top">
                      <template #content>
                        <div>
                          任务因服务暂停或重启等原因错过计划执行时间时的处理方式
                          <br />
                          不影响 Cron 的正常循环执行频率
                        </div>
                      </template>
                      <el-icon><question-filled /></el-icon>
                    </el-tooltip>
                  </span>
                </template>
                <el-radio-group v-model="job.form.misfirePolicy">
                  <el-radio-button label="1">立即执行</el-radio-button>
                  <el-radio-button label="2">执行一次</el-radio-button>
                  <el-radio-button label="3">放弃执行</el-radio-button>
                </el-radio-group>
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="是否并发" prop="concurrent">
                <el-radio-group v-model="job.form.concurrent">
                  <el-radio-button label="0">允许</el-radio-button>
                  <el-radio-button label="1">禁止</el-radio-button>
                </el-radio-group>
              </el-form-item>
            </el-col>
            <el-col :span="24">
              <el-form-item label="任务描述" prop="remark">
                <el-input
                  v-model="job.form.remark"
                  :autosize="{ minRows: 3, maxRows: 6 }"
                  maxlength="500"
                  placeholder="说明任务用途与执行频率，方便识别和维护此任务"
                  resize="none"
                  show-word-limit
                  type="textarea"
                />
              </el-form-item>
            </el-col>
          </el-row>
        </el-form>
        <template #footer>
          <div class="dialog-footer">
            <el-button @click="job.cancel">取 消</el-button>
            <el-button type="primary" @click="job.submitForm">确 定</el-button>
          </div>
        </template>
      </AppDialog>

      <AppDialog v-model="openCron" class="job-dialog job-cron-dialog" destroy-on-close title="Cron表达式生成器" width="900px">
        <crontab ref="crontabRef" :expression="expression" @fill="crontabFill" @hide="openCron = false" />
      </AppDialog>

      <!-- 任务详细 -->
      <AppDialog v-model="openView" class="job-dialog job-detail-dialog" title="任务详细" width="760px">
        <div class="job-detail">
          <div class="job-detail__hero">
            <div class="job-detail__hero-main">
              <span class="job-detail__name">{{ job.form.jobName || '—' }}</span>
              <dict-tag type="sys_job_group" :value="job.form.jobGroup" />
              <el-tag
                :type="job.form.status === '0' ? 'success' : 'danger'"
                disable-transitions
                effect="light"
                round
                size="small"
              >
                {{ jobStatusLabel(job.form.status) }}
              </el-tag>
            </div>
            <span class="job-detail__id">任务编号 #{{ job.form.jobId ?? '—' }}</span>
          </div>

          <div class="job-detail__card">
            <span class="job-detail__label">任务描述</span>
            <p class="job-detail__desc" :class="{ 'is-empty': !job.form.remark }">
              {{ job.form.remark || '暂无任务描述' }}
            </p>
          </div>

          <div class="job-detail__grid">
            <div class="job-detail__cell">
              <span class="job-detail__label">执行频率</span>
              <div class="job-detail__value-line">
                <span class="job-detail__value">{{ describeCron(job.form.cronExpression) }}</span>
                <code class="job-detail-code">{{ job.form.cronExpression || '—' }}</code>
              </div>
            </div>
            <div class="job-detail__cell">
              <span class="job-detail__label">创建时间</span>
              <span class="job-detail__value">
                {{ job.form.createTime ? dayjs(job.form.createTime).format('YYYY-MM-DD HH:mm:ss') : '—' }}
              </span>
            </div>
            <div class="job-detail__cell job-detail__cell--full">
              <span class="job-detail__label">调用目标方法</span>
              <code class="job-detail-code job-detail-code--block">{{ job.form.invokeTarget || '—' }}</code>
            </div>
            <div class="job-detail__cell">
              <span class="job-detail__label">是否并发</span>
              <span class="job-detail__value">
                {{ job.form.concurrent === '0' ? '允许' : job.form.concurrent === '1' ? '禁止' : '—' }}
              </span>
            </div>
            <div class="job-detail__cell">
              <span class="job-detail__label">错过策略</span>
              <span class="job-detail__value">{{ misfirePolicyLabel(job.form.misfirePolicy) }}</span>
            </div>
          </div>
        </div>
        <template #footer>
          <div class="dialog-footer">
            <el-button @click="openView = false">关 闭</el-button>
          </div>
        </template>
      </AppDialog>

      <JobLogDrawer v-model="logDrawerVisible" :job="logDrawerJob" />
    </div>
  </div>
</template>

<script setup name="Job">
import { CaretRight, Delete, Download, Edit, Operation, Plus, QuestionFilled, View } from '@element-plus/icons-vue';

import { listJob, getJob, delJob, addJob, updateJob, runJob, changeJobStatus } from '@/api/monitor/job';
import Crontab from '@/components/Crontab';
import { useCrud } from '@/composables/common/useCrud';
import { useAuth } from '@/composables/auth/useAuth';
import { useDict } from '@/composables/common/useDict';
import JobLogDrawer from './components/JobLogDrawer.vue';
import { describeCron, jobStatusLabel, misfirePolicyLabel } from './cron';

const { sys_job_group, sys_job_status } = useDict('sys_job_group', 'sys_job_status');

const statusDictLabel = (dict) => (['0', '1'].includes(String(dict.value)) ? jobStatusLabel(dict.value) : dict.label);
const formatDateTime = (value) => (value ? dayjs(value).format('YYYY-MM-DD HH:mm:ss') : '—');

// 状态标签点击即切换启停：无 monitor:job:changeStatus 的只读角色（如编辑）不可点，避免弹出确认框后 403
const { hasPermi } = useAuth();
const canChangeStatus = hasPermi('monitor:job:changeStatus');

// 表单 ref 与页面弹窗状态
const jobRef = ref();
const openView = ref(false);
const openCron = ref(false);
const logDrawerVisible = ref(false);
const logDrawerJob = ref(null);
const expression = ref('');
const crontabRef = ref();

// 表单校验规则
const rules = {
  jobName: [{ required: true, message: '任务名称不能为空', trigger: 'blur' }],
  invokeTarget: [{ required: true, message: '调用目标字符串不能为空', trigger: 'blur' }],
  cronExpression: [{ required: true, message: '执行周期（Cron 表达式）不能为空', trigger: 'change' }]
};

// 定时任务管理
const job = useCrud({
  api: { list: listJob, get: getJob, add: addJob, update: updateJob, del: delJob },
  idKey: 'jobId',
  name: '任务',
  query: { jobName: undefined, jobGroup: undefined, status: undefined },
  form: { jobId: undefined, jobName: undefined, jobGroup: undefined, remark: undefined, invokeTarget: undefined, cronExpression: undefined, misfirePolicy: 1, concurrent: 1, status: '0' },
  exportUrl: 'monitor/job/export',
  formRef: jobRef
});

// 点击状态标签切换状态（无权限时不可点）
const handleStatusClick = (row) => {
  if (!canChangeStatus) return;
  const currentStatus = row.status;
  const newStatus = currentStatus === '0' ? '1' : '0';
  const text = newStatus === '0' ? '启用' : '停用';
  ElMessageBox.confirm(`确认要"${text}" "${row.jobName}"任务吗?`, '系统提示', {
    confirmButtonText: '确定',
    cancelButtonText: '取消',
    type: 'warning'
  })
    .then(() => {
      return changeJobStatus(row.jobId, newStatus);
    })
    .then(() => {
      ElMessage.success(`${text}成功`);
      row.status = newStatus;
    })
    .catch(() => {
      console.error('状态修改失败');
    });
};

/* 立即执行一次 */
const handleRun = (row) => {
  ElMessageBox.confirm(`确认要立即手动执行一次"${row.jobName}"任务吗？仅本次触发，不改动 Cron 定时周期。`, '系统提示', {
    confirmButtonText: '确定',
    cancelButtonText: '取消',
    type: 'warning'
  })
    .then(() => {
      return runJob(row.jobId, row.jobGroup);
    })
    .then(() => {
      ElMessage.success('执行成功');
    })
    .catch(() => {});
};

/** 任务详细信息 */
const handleView = (row) => {
  getJob(row.jobId).then((response) => {
    job.form = response.data;
    openView.value = true;
  });
};

/** cron表达式按钮操作 */
const handleShowCron = () => {
  expression.value = job.form.cronExpression;
  openCron.value = true;
};

/** 确定后回传值 */
const crontabFill = (value) => {
  job.form.cronExpression = value;
};

/** 打开调度日志抽屉：传入行时展示任务描述并只看该任务，不传时查看全部日志 */
const handleJobLog = (row) => {
  logDrawerJob.value = row && row.jobId ? { ...row } : null;
  logDrawerVisible.value = true;
};

// 初始化加载
job.getList();
</script>

<style lang="scss" scoped>
.job-name-cell {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: middle;
  white-space: nowrap;
}

:global(.job-name-tooltip) {
  max-width: 360px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}

.job-schedule-cell {
  color: var(--el-text-color-primary);
  font-size: 13px;
}

.job-status-header {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: help;

  .el-icon {
    color: var(--el-text-color-secondary);
  }
}

.job-last-run {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;

  &__time {
    color: var(--el-text-color-primary);
    font-size: 12px;
    white-space: nowrap;
  }

  &__empty {
    color: var(--el-text-color-placeholder);
    font-size: 12px;
  }
}

.job-cron-field {
  width: 100%;

  &__hint {
    display: block;
    margin-top: 4px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    line-height: 1.4;
  }
}

:global(.job-dialog .el-dialog__header) {
  margin-right: 0;
  padding: 16px 24px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

:global(.job-dialog .el-dialog__title) {
  color: var(--el-text-color-primary);
  font-size: 16px;
  font-weight: 600;
  line-height: 24px;
}

:global(.job-dialog .el-dialog__body) {
  padding: 20px 24px;
  background-color: var(--el-bg-color);
}

:global(.job-dialog .el-dialog__footer) {
  padding: 14px 24px;
  border-top: 1px solid var(--el-border-color-lighter);
  background-color: var(--el-bg-color);
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;

  .el-button + .el-button {
    margin-left: 0;
  }
}

.job-form-dialog :deep(.el-col:last-child .el-form-item) {
  margin-bottom: 0;
}

.job-detail {
  display: flex;
  flex-direction: column;
  gap: 14px;

  &__hero {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  &__hero-main {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  &__name {
    color: var(--el-text-color-primary);
    font-size: 16px;
    font-weight: 600;
    line-height: 1.4;
    word-break: break-word;
  }

  &__id {
    flex-shrink: 0;
    color: var(--el-text-color-secondary);
    font-size: 12px;
  }

  &__card {
    padding: 12px 14px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
    background-color: var(--el-fill-color-lighter);
  }

  &__label {
    display: block;
    margin-bottom: 6px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    line-height: 1.4;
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

  &__grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  &__cell {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 12px 14px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
    background-color: var(--el-fill-color-lighter);

    &--full {
      grid-column: 1 / -1;
    }
  }

  &__value-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  &__value {
    color: var(--el-text-color-primary);
    font-size: 13px;
    line-height: 1.5;
    word-break: break-word;
  }
}

.job-detail-code {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 4px;
  background-color: var(--el-fill-color-darker);
  color: var(--el-text-color-regular);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.6;
  word-break: break-all;

  &--block {
    display: block;
    padding: 6px 8px;
    border: 1px solid var(--el-border-color-lighter);
    background-color: var(--el-bg-color);
    white-space: pre-wrap;
    word-break: break-all;
  }
}

@media (max-width: 640px) {
  .job-detail__grid {
    grid-template-columns: 1fr;
  }

  .job-detail__cell--full {
    grid-column: auto;
  }
}
</style>
