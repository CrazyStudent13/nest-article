<!-- 游戏资料同步抽屉：冲突提醒按游戏分组折叠展示（默认全部折叠）并逐项采用/忽略，同步记录提供自动补齐审计与失败排查；
     定时同步任务由初始化脚本默认启用（task.syncSteamGame），每 10 分钟轮转同步一条最久未同步的游戏。 -->
<template>
  <el-drawer
    v-model="open"
    append-to-body
    class="drawer-full-width game-sync-drawer"
    :close-on-click-modal="false"
    direction="rtl"
    @closed="handleClosed"
  >
    <template #header>
      <div class="sync-header">
        <span class="sync-header__title">游戏资料同步</span>
        <span class="sync-header__hint">数据源：Steam · 手动每次同步一条，自动每 10 分钟轮转一条</span>
      </div>
    </template>

    <div v-loading="loading" class="sync-body">
      <el-tabs v-model="activeTab" class="sync-tabs">
        <el-tab-pane name="conflicts">
          <template #label>
            <span class="sync-tab-label">
              <span>冲突提醒</span>
              <el-tag disable-transitions round size="small" :type="summary.pendingConflicts ? 'warning' : 'info'">
                {{ summary.pendingConflicts }}
              </el-tag>
            </span>
          </template>

          <div class="sync-tab-toolbar">
            <span class="sync-tab-toolbar__summary">
              <template v-if="summary.pendingConflicts">
                <strong>{{ summary.pendingGames }}</strong> 个游戏共 <strong>{{ summary.pendingConflicts }}</strong> 项待处理冲突，展开后逐项采用或忽略
              </template>
              <template v-else-if="conflictGroups.length">待处理冲突已全部处理完，已处理条目保留在下方可展开回看</template>
              <template v-else>同步后发现的已有字段差异会按游戏集中展示在这里</template>
            </span>
            <div v-if="conflictGroups.length" class="sync-tab-toolbar__actions">
              <el-button link type="primary" @click="expandAllGroups">全部展开</el-button>
              <span class="sync-tab-toolbar__divider">|</span>
              <el-button link type="primary" @click="collapseAllGroups">全部收起</el-button>
            </div>
          </div>

          <el-collapse v-if="conflictGroups.length" v-model="expandedGroups" class="sync-collapse">
            <el-collapse-item v-for="group in conflictGroups" :key="group.gameId" :name="group.gameId">
              <template #title>
                <div class="sync-group-title">
                  <img v-if="group.gameIcon" class="sync-group-title__icon" :src="getImageUrl(group.gameIcon)" :alt="group.gameName" />
                  <span v-else class="sync-group-title__icon sync-group-title__icon--empty">{{ (group.gameName || '游').slice(0, 1) }}</span>
                  <span class="sync-group-title__name">{{ group.gameName }}</span>
                  <el-tag
                    v-if="pendingCount(group) > 0"
                    disable-transitions
                    effect="light"
                    round
                    size="small"
                    type="warning"
                  >
                    {{ pendingCount(group) }} 项待处理
                  </el-tag>
                  <el-tag v-else disable-transitions effect="plain" round size="small" type="info">已处理</el-tag>
                  <div class="sync-group-title__meta">
                    <span>共 {{ group.conflicts.length }} 项冲突</span>
                    <span class="sync-group-title__time">同步于 {{ formatTime(group.syncedAt) }}</span>
                  </div>
                </div>
              </template>

              <div class="sync-group-body">
                <div class="sync-group-actions">
                  <span class="sync-group-actions__tip">
                    <template v-if="pendingCount(group) > 0">采用会用 Steam 抓取值覆盖游戏当前字段并刷新校对时间；忽略仅关闭提醒</template>
                    <template v-else>该游戏本次同步产生的冲突已全部处理，保留可回看</template>
                  </span>
                  <el-button
                    v-if="pendingCount(group) > 0"
                    :disabled="!!resolvingKey && resolvingKey !== groupKey(group.recordId)"
                    :loading="resolvingKey === groupKey(group.recordId)"
                    size="small"
                    type="primary"
                    @click="handleAdoptGroup(group)"
                  >
                    全部采用（{{ pendingCount(group) }} 项）
                  </el-button>
                </div>

                <el-table :data="group.conflicts" border class="sync-conflict-table" size="default">
                  <el-table-column label="字段" prop="label" width="170">
                    <template #default="{ row }">
                      <span class="sync-field-label">{{ row.label }}</span>
                    </template>
                  </el-table-column>
                  <el-table-column label="现有值" min-width="260">
                    <template #default="{ row }">
                      <div
                        class="sync-value"
                        :class="{
                          'is-expanded': isValueExpanded(group.recordId, row.field),
                          'is-clickable': isLongValue(row.currentValue)
                        }"
                        @click="toggleValue(group.recordId, row.field, row.currentValue)"
                      >
                        <span class="sync-value__text">{{ row.currentValue || '—' }}</span>
                        <span v-if="isLongValue(row.currentValue)" class="sync-value__toggle">
                          {{ isValueExpanded(group.recordId, row.field) ? '收起' : '展开全部' }}
                        </span>
                      </div>
                    </template>
                  </el-table-column>
                  <el-table-column label="抓取值（Steam）" min-width="260">
                    <template #default="{ row }">
                      <div
                        class="sync-value"
                        :class="{
                          'is-expanded': isValueExpanded(group.recordId, row.field),
                          'is-clickable': isLongValue(row.suggestedValue)
                        }"
                        @click="toggleValue(group.recordId, row.field, row.suggestedValue)"
                      >
                        <span class="sync-value__text">{{ row.suggestedValue || '—' }}</span>
                        <span v-if="isLongValue(row.suggestedValue)" class="sync-value__toggle">
                          {{ isValueExpanded(group.recordId, row.field) ? '收起' : '展开全部' }}
                        </span>
                      </div>
                    </template>
                  </el-table-column>
                  <el-table-column align="center" fixed="right" label="操作" width="140">
                    <template #default="{ row }">
                      <div v-if="row.status === 'pending'" class="sync-row-actions">
                        <el-button
                          :disabled="!!resolvingKey && resolvingKey !== itemKey(group.recordId, row.field, 'adopt')"
                          :loading="resolvingKey === itemKey(group.recordId, row.field, 'adopt')"
                          link
                          type="primary"
                          @click="handleResolveItem(group, row, 'adopt')"
                        >
                          采用
                        </el-button>
                        <el-button
                          :disabled="!!resolvingKey && resolvingKey !== itemKey(group.recordId, row.field, 'ignore')"
                          :loading="resolvingKey === itemKey(group.recordId, row.field, 'ignore')"
                          link
                          type="danger"
                          @click="handleResolveItem(group, row, 'ignore')"
                        >
                          忽略
                        </el-button>
                      </div>
                      <el-tag v-else-if="row.status === 'adopted'" disable-transitions effect="light" round size="small" type="success">
                        已采用
                      </el-tag>
                      <el-tag v-else disable-transitions effect="plain" round size="small" type="info">已忽略</el-tag>
                    </template>
                  </el-table-column>
                </el-table>
              </div>
            </el-collapse-item>
          </el-collapse>
          <div v-else class="sync-empty-card">
            <el-empty :image-size="96" description="暂无冲突记录" />
          </div>
        </el-tab-pane>

        <el-tab-pane name="records">
          <template #label>
            <span class="sync-tab-label">
              <span>同步记录</span>
              <el-tag disable-transitions round size="small" type="info">{{ records.length }}</el-tag>
            </span>
          </template>

          <div class="sync-schedule-card">
            <el-icon class="sync-schedule-card__icon"><InfoFilled /></el-icon>
            <div class="sync-schedule-card__body">
              <div class="sync-schedule-card__title">自动同步策略</div>
              <p class="sync-schedule-card__text">
                默认定时任务「Steam 游戏资料同步」每 10 分钟只同步一条最久未同步的游戏，避免频繁请求 Steam；可在「系统监控 → 定时任务」查看、暂停或手动执行。
              </p>
              <div class="sync-schedule-card__meta">
                <span class="sync-schedule-card__meta-item">
                  调用目标 <code>task.syncSteamGame</code>
                </span>
                <span class="sync-schedule-card__meta-item">
                  执行频率 <code>0 0/10 * * * ?</code>
                </span>
              </div>
            </div>
          </div>

          <div v-if="records.length" class="sync-table-card">
            <el-table :data="records" row-key="id" class="sync-record-table" size="default">
              <el-table-column type="expand" width="48">
                <template #default="{ row }">
                  <div class="sync-record-detail">
                    <div class="sync-record-detail__panel" :class="{ 'is-failed': row.status === 'failed' }">
                      <div v-if="row.status === 'failed'" class="sync-record-detail__section">
                        <span class="sync-record-detail__label">失败原因</span>
                        <span class="sync-record-detail__error">{{ row.errorMessage || '未知错误' }}</span>
                      </div>
                      <div class="sync-record-detail__section">
                        <span class="sync-record-detail__label">自动补齐（{{ row.autoFilledCount }}）</span>
                        <div v-if="row.autoFilled?.length" class="sync-auto-list">
                          <div v-for="item in row.autoFilled" :key="item.field" class="sync-auto-item">
                            <span class="sync-auto-item__label">{{ item.label }}</span>
                            <span class="sync-auto-item__value">{{ item.value || '—' }}</span>
                          </div>
                        </div>
                        <span v-else class="sync-record-detail__empty">无自动补齐字段</span>
                      </div>
                      <div class="sync-record-detail__section">
                        <span class="sync-record-detail__label">冲突情况</span>
                        <span v-if="row.conflictCount" class="sync-record-detail__value">
                          共 {{ row.conflictCount }} 项冲突，其中 {{ row.pendingConflictCount }} 项待处理
                        </span>
                        <span v-else class="sync-record-detail__empty">无冲突</span>
                      </div>
                    </div>
                  </div>
                </template>
              </el-table-column>
              <el-table-column label="游戏" min-width="220">
                <template #default="{ row }">
                  <div class="sync-record-game">
                    <img v-if="row.gameIcon" class="sync-record-game__icon" :src="getImageUrl(row.gameIcon)" :alt="row.gameName" />
                    <span v-else class="sync-record-game__icon sync-record-game__icon--empty">{{ (row.gameName || '游').slice(0, 1) }}</span>
                    <span class="sync-record-game__name">{{ row.gameName }}</span>
                  </div>
                </template>
              </el-table-column>
              <el-table-column align="center" label="来源" prop="source" width="100">
                <template #default="{ row }">{{ sourceLabel(row.source) }}</template>
              </el-table-column>
              <el-table-column align="center" label="触发方式" prop="triggerType" width="110">
                <template #default="{ row }">
                  <el-tag disable-transitions effect="plain" round size="small">
                    {{ row.triggerType === 'schedule' ? '定时' : '手动' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column align="center" label="状态" prop="status" width="100">
                <template #default="{ row }">
                  <el-tag disable-transitions effect="light" round size="small" :type="row.status === 'success' ? 'success' : 'danger'">
                    {{ row.status === 'success' ? '成功' : '失败' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column align="center" label="自动补齐" prop="autoFilledCount" width="100" />
              <el-table-column align="center" label="冲突" prop="conflictCount" width="160">
                <template #default="{ row }">
                  <span v-if="!row.conflictCount" class="sync-muted-text">0</span>
                  <span v-else>
                    {{ row.conflictCount }} 项
                    <span class="sync-muted-text">（待处理 {{ row.pendingConflictCount }}）</span>
                  </span>
                </template>
              </el-table-column>
              <el-table-column align="center" label="操作人" prop="operator" show-overflow-tooltip width="120" />
              <el-table-column align="center" label="同步时间" prop="syncedAt" width="180">
                <template #default="{ row }">{{ formatTime(row.syncedAt) }}</template>
              </el-table-column>
            </el-table>
          </div>
          <div v-else class="sync-empty-card">
            <el-empty :image-size="96" description="暂无同步记录" />
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>

    <template #footer>
      <div class="sync-footer">
        <el-button type="primary" :icon="Refresh" :loading="loading" @click="loadOverview">刷 新</el-button>
        <el-button @click="open = false">关 闭</el-button>
      </div>
    </template>
  </el-drawer>
</template>

<script setup>
import { InfoFilled, Refresh } from '@element-plus/icons-vue';

import { getGameSyncOverview, resolveGameSyncConflict } from '@/api/post/game';
import { getImageUrl } from '@/utils/image';

const props = defineProps({
  modelValue: { type: Boolean, default: false }
});
const emit = defineEmits(['update:modelValue', 'changed']);

const open = computed({
  get: () => props.modelValue,
  set: (val) => emit('update:modelValue', val)
});

const loading = ref(false);
const activeTab = ref('conflicts');
const resolvingKey = ref('');
const expandedGroups = ref([]);
const expandedValues = ref({});
const summary = reactive({
  pendingGames: 0,
  pendingConflicts: 0,
  totalRecords: 0,
  failedRecords: 0
});
const conflictGroups = ref([]);
const records = ref([]);

const loadOverview = async () => {
  loading.value = true;
  try {
    const res = await getGameSyncOverview();
    const data = res.data || {};
    Object.assign(summary, {
      pendingGames: data.summary?.pendingGames || 0,
      pendingConflicts: data.summary?.pendingConflicts || 0,
      totalRecords: data.summary?.totalRecords || 0,
      failedRecords: data.summary?.failedRecords || 0
    });
    conflictGroups.value = data.conflictGroups || [];
    records.value = data.records || [];
    const groupIds = new Set(conflictGroups.value.map((group) => group.gameId));
    expandedGroups.value = expandedGroups.value.filter((gameId) => groupIds.has(gameId));
  } catch {
    /* 错误由请求层统一提示 */
  } finally {
    loading.value = false;
  }
};

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return;
    activeTab.value = 'conflicts';
    expandedGroups.value = [];
    expandedValues.value = {};
    resolvingKey.value = '';
    loadOverview();
  }
);

const handleClosed = () => {
  expandedGroups.value = [];
  expandedValues.value = {};
  resolvingKey.value = '';
};

const formatTime = (value) => {
  if (!value) return '-';
  const time = dayjs(value);
  return time.isValid() ? time.format('YYYY-MM-DD HH:mm:ss') : '-';
};

const sourceLabel = (source) => (source === 'steam' ? 'Steam' : source || '-');

const pendingCount = (group) => group.conflicts.filter((item) => item.status === 'pending').length;

const expandAllGroups = () => {
  expandedGroups.value = conflictGroups.value.map((group) => group.gameId);
};
const collapseAllGroups = () => {
  expandedGroups.value = [];
};

const isLongValue = (value) => {
  const text = String(value ?? '');
  return text.length > 120 || text.includes('\n');
};
const valueKey = (recordId, field) => `${recordId}:${field}`;
const isValueExpanded = (recordId, field) => !!expandedValues.value[valueKey(recordId, field)];
const toggleValue = (recordId, field, value) => {
  if (!isLongValue(value)) return;
  const key = valueKey(recordId, field);
  expandedValues.value = {
    ...expandedValues.value,
    [key]: !expandedValues.value[key]
  };
};

const groupKey = (recordId) => `group-${recordId}`;
const itemKey = (recordId, field, action) => `item-${recordId}-${field}-${action}`;

const handleResolveItem = async (group, row, action) => {
  if (resolvingKey.value) return;
  resolvingKey.value = itemKey(group.recordId, row.field, action);
  try {
    await resolveGameSyncConflict({ recordId: group.recordId, field: row.field, action });
    ElMessage.success(action === 'adopt' ? `已采用「${row.label}」的 Steam 抓取值` : `已忽略「${row.label}」冲突`);
    emit('changed', { adopted: action === 'adopt', gameId: group.gameId });
    await loadOverview();
  } catch {
    /* 错误由请求层统一提示 */
  } finally {
    resolvingKey.value = '';
  }
};

const handleAdoptGroup = async (group) => {
  const pending = group.conflicts.filter((item) => item.status === 'pending');
  if (!pending.length || resolvingKey.value) return;
  try {
    await ElMessageBox.confirm(
      `将用 Steam 抓取值覆盖「${group.gameName}」的 ${pending.length} 项现有字段，并刷新校对时间。`,
      '全部采用冲突',
      { confirmButtonText: '全部采用', cancelButtonText: '取消', type: 'warning' }
    );
  } catch {
    return;
  }
  resolvingKey.value = groupKey(group.recordId);
  try {
    await resolveGameSyncConflict({ recordId: group.recordId, action: 'adopt' });
    ElMessage.success(`已采用「${group.gameName}」的 ${pending.length} 项 Steam 抓取值`);
    emit('changed', { adopted: true, gameId: group.gameId });
    await loadOverview();
  } catch {
    /* 错误由请求层统一提示 */
  } finally {
    resolvingKey.value = '';
  }
};
</script>

<style lang="scss" scoped>
:global(.game-sync-drawer .el-drawer__header) {
  margin-bottom: 0;
  padding: 12px 24px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background-color: var(--el-bg-color);
  color: var(--el-text-color-primary);
}

:global(.game-sync-drawer .el-drawer__body) {
  display: flex;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
  background-color: var(--el-bg-color);
}

:global(.game-sync-drawer .el-drawer__footer) {
  padding: 8px 24px;
  border-top: 1px solid var(--el-border-color-lighter);
  background-color: var(--el-bg-color);
}

.sync-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  min-width: 0;

  &__title {
    color: var(--el-text-color-primary);
    font-size: 16px;
    font-weight: 600;
    line-height: 24px;
  }

  &__hint {
    overflow: hidden;
    margin-left: 6px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.sync-body {
  flex: 1;
  min-height: 0;
  padding: 12px 24px 16px;
  overflow-y: auto;
  background-color: var(--el-bg-color);
}

.sync-tabs {
  :deep(.el-tabs__header) {
    margin-bottom: 12px;
  }

  :deep(.el-tabs__nav-wrap::after) {
    height: 1px;
    background-color: var(--el-border-color-lighter);
  }

  :deep(.el-tabs__item) {
    height: 36px;
    font-size: 14px;
  }

  :deep(.el-tabs__content) {
    overflow: visible;
  }
}

.sync-tab-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.sync-tab-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 14px;

  &__summary {
    color: var(--el-text-color-secondary);
    font-size: 13px;
    line-height: 1.6;

    strong {
      color: var(--el-text-color-primary);
      font-weight: 600;
    }
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 8px;

    .el-button + .el-button {
      margin-left: 0;
    }
  }

  &__divider {
    color: var(--el-border-color);
    font-size: 12px;
  }
}

.sync-collapse {
  display: flex;
  flex-direction: column;
  gap: 12px;
  border: 0;
  background-color: transparent;

  :deep(.el-collapse-item) {
    overflow: hidden;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 10px;
    background-color: var(--el-bg-color);
    transition: border-color 0.2s ease;

    &.is-active {
      border-color: var(--el-border-color);
    }
  }

  :deep(.el-collapse-item__header) {
    width: 100%;
    height: auto;
    min-height: 64px;
    margin: 0;
    padding: 12px 20px;
    border-bottom: 0;
    border-radius: 0;
    background-color: var(--el-bg-color);
    line-height: 1.5;
    transition: background-color 0.2s ease;

    &:hover {
      background-color: var(--el-fill-color-lighter);
    }

    &.is-active {
      border-bottom: 1px solid var(--el-border-color-lighter);
      background-color: var(--el-bg-color);
    }
  }

  :deep(.el-collapse-item__title) {
    min-width: 0;
  }

  :deep(.el-collapse-item__arrow) {
    flex-shrink: 0;
    margin: 0 0 0 16px;
    color: var(--el-text-color-secondary);
    font-size: 14px;
  }

  :deep(.el-collapse-item__wrap) {
    border-bottom: 0;
    background-color: var(--el-bg-color);
  }

  :deep(.el-collapse-item__content) {
    padding: 14px 20px 18px;
    background-color: var(--el-bg-color);
  }
}

.sync-group-title {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  min-width: 0;

  &__icon {
    flex-shrink: 0;
    width: 32px;
    height: 32px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
    object-fit: cover;
    background-color: var(--el-fill-color-lighter);

    &--empty {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--el-text-color-secondary);
      font-size: 13px;
      font-weight: 600;
    }
  }

  &__name {
    overflow: hidden;
    max-width: 480px;
    color: var(--el-text-color-primary);
    font-size: 14px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__meta {
    display: flex;
    align-items: center;
    gap: 8px 20px;
    margin-left: auto;
    color: var(--el-text-color-secondary);
    font-size: 12px;
  }
}

.sync-group-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sync-group-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;

  &__tip {
    color: var(--el-text-color-secondary);
    font-size: 12px;
    line-height: 1.6;
  }
}

.sync-field-label {
  color: var(--el-text-color-primary);
  font-weight: 500;
}

.sync-row-actions {
  display: inline-flex;
  align-items: center;
  gap: 12px;

  .el-button + .el-button {
    margin-left: 0;
  }
}

.sync-conflict-table,
.sync-record-table {
  --el-table-border-color: var(--el-border-color-lighter);
  --el-table-header-bg-color: var(--el-fill-color-lighter);
  --el-table-row-hover-bg-color: var(--el-fill-color-lighter);

  :deep(.el-table__header th) {
    color: var(--el-text-color-regular);
    font-weight: 600;
  }
}

.sync-value {
  display: -webkit-box;
  overflow: hidden;
  color: var(--el-text-color-primary);
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;

  &.is-clickable {
    cursor: pointer;

    &:hover {
      color: var(--el-color-primary);
    }
  }

  &.is-expanded {
    display: block;
    overflow: visible;
    -webkit-line-clamp: unset;
  }

  &__toggle {
    display: block;
    margin-top: 2px;
    color: var(--el-color-primary);
    font-size: 12px;
  }
}

.sync-empty-card {
  padding: 24px 0;
  border: 1px dashed var(--el-border-color);
  border-radius: 10px;
  background-color: var(--el-bg-color);

  :deep(.el-empty) {
    padding: 16px 0;
  }
}

.sync-schedule-card {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 14px;
  padding: 14px 18px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background-color: var(--el-bg-color);

  &__icon {
    flex-shrink: 0;
    margin-top: 2px;
    color: var(--el-color-primary);
    font-size: 18px;
  }

  &__body {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  &__title {
    color: var(--el-text-color-primary);
    font-size: 14px;
    font-weight: 600;
  }

  &__text {
    margin: 0;
    color: var(--el-text-color-regular);
    font-size: 13px;
    line-height: 1.7;
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 24px;
    margin-top: 4px;
  }

  &__meta-item {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--el-text-color-secondary);
    font-size: 12px;

    code {
      padding: 2px 8px;
      border: 1px solid var(--el-border-color-lighter);
      border-radius: 4px;
      background-color: var(--el-fill-color-lighter);
      color: var(--el-text-color-regular);
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
    }
  }
}

.sync-table-card {
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background-color: var(--el-bg-color);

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

.sync-record-game {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;

  &__icon {
    flex-shrink: 0;
    width: 30px;
    height: 30px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
    object-fit: cover;
    background-color: var(--el-fill-color-lighter);

    &--empty {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--el-text-color-secondary);
      font-size: 12px;
      font-weight: 600;
    }
  }

  &__name {
    overflow: hidden;
    color: var(--el-text-color-primary);
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.sync-muted-text {
  color: var(--el-text-color-secondary);
}

.sync-record-detail {
  padding: 12px 16px 12px 28px;
  background-color: var(--el-fill-color-lighter);

  &__panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 18px;
    border-left: 3px solid var(--el-color-primary-light-5);
    border-radius: 0 6px 6px 0;
    background-color: var(--el-bg-color);

    &.is-failed {
      border-left-color: var(--el-color-danger-light-5);
    }
  }

  &__section {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    font-size: 13px;
    line-height: 1.6;
  }

  &__label {
    flex-shrink: 0;
    width: 130px;
    color: var(--el-text-color-secondary);
  }

  &__value {
    flex: 1;
    min-width: 0;
    color: var(--el-text-color-primary);
  }

  &__error {
    flex: 1;
    min-width: 0;
    color: var(--el-color-danger);
    word-break: break-word;
  }

  &__empty {
    color: var(--el-text-color-secondary);
  }
}

.sync-auto-list {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.sync-auto-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-width: 0;

  &__label {
    flex-shrink: 0;
    width: 120px;
    color: var(--el-text-color-regular);
  }

  &__value {
    flex: 1;
    min-width: 0;
    color: var(--el-text-color-primary);
    white-space: pre-wrap;
    word-break: break-word;
  }
}

.sync-footer {
  display: flex;
  justify-content: flex-end;
}

@media (max-width: 1100px) {
  .sync-group-title__meta {
    margin-left: 0;
  }
}

@media (max-width: 900px) {
  .sync-body {
    padding: 12px 12px 16px;
  }

  .sync-header__hint {
    display: none;
  }

  .sync-group-title__time {
    display: none;
  }
}
</style>
