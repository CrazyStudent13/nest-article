<!-- 用户处罚（系统管理/用户处罚）：禁评 / 禁言的独立管理入口。
     列表支持用户/类型/状态/来源/处罚时间筛选，状态由服务端按时间实时推导（生效中/已到期/已解除或被替代）；
     新增处罚走 GrantRestrictionDialog（只可选纯注册会员、原因必填并通知用户），生效中的记录可填写说明提前解除。 -->
<template>
  <div class="app-container">
    <div class="main-card">
      <el-form v-show="showSearch" :inline="true" :model="query" @submit.prevent>
        <el-form-item label="用户昵称">
          <el-input v-model="query.nickName" clearable placeholder="请输入用户昵称" style="width: 180px" @keyup.enter="handleQuery" />
        </el-form-item>
        <el-form-item label="用户账号">
          <el-input v-model="query.userName" clearable placeholder="请输入用户账号" style="width: 180px" @keyup.enter="handleQuery" />
        </el-form-item>
        <el-form-item label="处罚类型">
          <el-select v-model="query.type" clearable placeholder="全部" style="width: 120px">
            <el-option v-for="item in typeOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="记录状态">
          <el-select v-model="query.status" clearable placeholder="全部" style="width: 140px">
            <el-option v-for="item in statusOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="来源">
          <el-select v-model="query.source" clearable placeholder="全部" style="width: 120px">
            <el-option label="手动处罚" value="manual" />
            <el-option label="举报处理联动" value="report" />
          </el-select>
        </el-form-item>
        <el-form-item label="处罚时间">
          <el-date-picker
            v-model="dateRange"
            :default-time="[new Date(2000, 1, 1, 0, 0, 0), new Date(2000, 1, 1, 23, 59, 59)]"
            end-placeholder="结束日期"
            range-separator="-"
            start-placeholder="开始日期"
            style="width: 240px"
            type="daterange"
            value-format="YYYY-MM-DD HH:mm:ss"
          />
        </el-form-item>
        <el-form-item>
          <el-button :icon="Search" type="primary" @click="handleQuery">搜索</el-button>
          <el-button :icon="Refresh" @click="resetQuery">重置</el-button>
        </el-form-item>
      </el-form>

      <el-row class="mb8">
        <el-button v-hasPermi="['system:restriction:add']" :icon="Plus" plain type="primary" @click="openGrant">新增处罚</el-button>
        <right-toolbar v-model:show-search="showSearch" @query-table="getList" />
      </el-row>

      <el-table v-loading="loading" :data="list" size="small">
        <el-table-column label="被处罚用户" min-width="200">
          <template #default="{ row }">
            <UserHoverCard v-if="row.userInfo" :user="row.userInfo">
              <template #reference="{ user }">
                <span class="restriction-user__trigger">
                  <span class="restriction-user__name">{{ user.nickName || `用户 #${row.userId}` }}</span>
                  <span class="restriction-user__account">@{{ user.userName || row.userId }}</span>
                </span>
              </template>
            </UserHoverCard>
            <span v-else class="restriction-user__trigger is-static">
              <span class="restriction-user__name">{{ row.userNickName || `用户 #${row.userId}` }}</span>
              <span class="restriction-user__account">@{{ row.userName || row.userId }}</span>
            </span>
          </template>
        </el-table-column>
        <el-table-column align="center" label="处罚类型" width="96">
          <template #default="{ row }">
            <el-tag :type="row.type === UserRestrictionTypeEnum.MUTE ? 'danger' : 'warning'" disable-transitions effect="light" size="small">
              {{ typeLabel(row.type) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="处罚原因（对用户展示）" min-width="240" prop="reason" show-overflow-tooltip />
        <el-table-column align="center" label="生效时间" width="168">
          <template #default="{ row }">{{ formatDateTime(row.startTime) || '—' }}</template>
        </el-table-column>
        <el-table-column align="center" label="到期时间" width="168">
          <template #default="{ row }">
            <span v-if="!row.endTime" class="is-permanent">永久（需解除）</span>
            <span v-else>{{ formatDateTime(row.endTime) || '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column align="center" label="状态" width="100">
          <template #default="{ row }">
            <el-tooltip :disabled="!(row.status === 'revoked' && row.revokedAt)" :content="`${formatDateTime(row.revokedAt)} · ${row.revokeReason || '已解除'}`" placement="top">
              <el-tag :type="statusTagType(row.status)" disable-transitions effect="light" size="small">{{ statusLabel(row.status) }}</el-tag>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column align="center" label="操作人" width="120">
          <template #default="{ row }">{{ row.grantedByName || `#${row.grantedBy}` }}</template>
        </el-table-column>
        <el-table-column align="center" label="来源" width="128">
          <template #default="{ row }">
            <el-tag v-if="row.source === 'report'" effect="plain" size="small" type="primary">举报 #{{ row.sourceId ?? '—' }}</el-tag>
            <span v-else>手动处罚</span>
          </template>
        </el-table-column>
        <el-table-column align="center" fixed="right" label="操作" width="92">
          <template #default="{ row }">
            <el-button
              v-if="row.status === 'active'"
              v-hasPermi="['system:restriction:revoke']"
              :icon="Unlock"
              link
              type="warning"
              @click="handleRevoke(row)"
            >
              解除
            </el-button>
            <span v-else class="restriction-sub">—</span>
          </template>
        </el-table-column>
      </el-table>
      <pagination v-show="total > 0" v-model:limit="query.pageSize" v-model:page="query.pageNum" :total="total" @pagination="getList" />
    </div>

    <GrantRestrictionDialog v-model="grantOpen" @success="getList" />
  </div>
</template>

<script setup lang="ts" name="UserRestriction">
import { Plus, Refresh, Search, Unlock } from '@element-plus/icons-vue';
import {
  USER_RESTRICTION_STATUS_LABELS,
  USER_RESTRICTION_TYPE_LABELS,
  UserRestrictionStatusEnum,
  UserRestrictionTypeEnum
} from '@nest-article/shared';
import { formatDateTime } from '@nest-article/utils';

import { listRestrictions, revokeRestriction } from '@/api/system/restriction';
import UserHoverCard from '@/components/UserHoverCard/index.vue';
import { addDateRange } from '@/composables/useCommon';

import GrantRestrictionDialog from './components/GrantRestrictionDialog.vue';

import type { UserRestrictionAdminItem } from '@nest-article/shared';

const showSearch = ref(true);
const loading = ref(false);
const grantOpen = ref(false);
const list = ref<UserRestrictionAdminItem[]>([]);
const total = ref(0);
const dateRange = ref<string[]>([]);

const query = reactive({
  pageNum: 1,
  pageSize: 10,
  nickName: '',
  userName: '',
  type: '',
  status: '',
  source: ''
});

const typeOptions = (Object.values(UserRestrictionTypeEnum) as string[]).map((value) => ({
  value,
  label: USER_RESTRICTION_TYPE_LABELS[value as UserRestrictionTypeEnum] || value
}));
const statusOptions = (Object.values(UserRestrictionStatusEnum) as string[]).map((value) => ({
  value,
  label: USER_RESTRICTION_STATUS_LABELS[value as UserRestrictionStatusEnum] || value
}));

const typeLabel = (type: string) => USER_RESTRICTION_TYPE_LABELS[type as UserRestrictionTypeEnum] || type;
const statusLabel = (status: string) => USER_RESTRICTION_STATUS_LABELS[status as UserRestrictionStatusEnum] || status;
const statusTagType = (status: string) => {
  if (status === UserRestrictionStatusEnum.ACTIVE) return 'danger';
  if (status === UserRestrictionStatusEnum.EXPIRED) return 'info';
  return 'success';
};

const getList = async () => {
  loading.value = true;
  try {
    const res = await listRestrictions(addDateRange({ ...query }, dateRange.value));
    list.value = res.data?.list ?? [];
    total.value = res.data?.total ?? 0;
  } catch {
    /* 请求层统一提示错误，保留当前列表 */
  } finally {
    loading.value = false;
  }
};

const handleQuery = () => {
  query.pageNum = 1;
  getList();
};

const resetQuery = () => {
  query.pageNum = 1;
  query.pageSize = 10;
  query.nickName = '';
  query.userName = '';
  query.type = '';
  query.status = '';
  query.source = '';
  dateRange.value = [];
  getList();
};

const openGrant = () => {
  grantOpen.value = true;
};

const handleRevoke = async (row: any) => {
  const label = typeLabel(row.type);
  let reason = '';
  try {
    const result = await ElMessageBox.prompt(
      `确认解除「${row.userNickName || `用户 #${row.userId}`}」的${label}处罚吗？解除后相关权限立即恢复，并向用户发送解除通知。`,
      `解除${label}处罚`,
      {
        confirmButtonText: '确认解除',
        cancelButtonText: '取消',
        type: 'warning',
        inputPlaceholder: '解除原因（可选，会写入历史与用户通知）',
        inputValue: '',
        inputValidator: (value) => !value || value.length <= 255 || '解除原因不能超过 255 字'
      }
    );
    reason = (result.value || '').trim();
  } catch {
    return;
  }
  try {
    await revokeRestriction(row.id, reason || undefined);
    ElMessage.success('处罚已解除，解除通知已发送');
    getList();
  } catch {
    /* 已到期 / 已被替代等状态变化由请求层弹出服务端提示，刷新列表还原真实状态 */
    getList();
  }
};

getList();
</script>

<style lang="scss" scoped>
.restriction-user__trigger {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  line-height: 1.4;
  cursor: help;
  border-bottom: 1px dashed var(--el-border-color);

  &.is-static {
    cursor: default;
    border-bottom-color: transparent;
  }
}

.restriction-user__name {
  min-width: 0;
  overflow: hidden;
  color: var(--el-text-color-primary);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.restriction-user__account {
  min-width: 0;
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.restriction-sub {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.is-permanent {
  color: var(--el-color-danger);
}
</style>
