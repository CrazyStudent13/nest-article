<!-- 用户处罚（系统管理/用户处罚）：禁评 / 禁言的查询与解除入口。
     筛选使用公共 FilterBar：主筛选为用户关键词（昵称或登录账号）/ 处罚类型 / 记录状态，来源与处罚时间收进「更多筛选」；
     列表状态由服务端按时间实时推导（生效中/已到期/已解除或被替代）；
     新增处罚统一在用户管理列表行内发起（GrantRestrictionDialog，仅可选纯注册会员并通知用户），本页只处理提前解除。 -->
<template>
  <div class="app-container">
    <div class="main-card">
      <FilterBar :loading="loading" :more-active="moreActiveCount" @reset="resetQuery" @search="handleQuery">
        <el-form-item label="用户">
          <el-input v-model.trim="query.keyword" clearable placeholder="昵称 / 登录账号" @keyup.enter="handleQuery" />
        </el-form-item>
        <el-form-item label="处罚类型">
          <el-select v-model="query.type" clearable placeholder="全部">
            <el-option v-for="item in typeOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="记录状态">
          <el-select v-model="query.status" clearable placeholder="全部">
            <el-option v-for="item in statusOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <template #more>
          <el-form-item label="来源">
            <el-select v-model="query.source" clearable placeholder="全部">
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
              type="daterange"
              value-format="YYYY-MM-DD HH:mm:ss"
            />
          </el-form-item>
        </template>
      </FilterBar>

      <el-table v-loading="loading" :data="list">
        <el-table-column label="被处罚用户" min-width="170">
          <template #default="{ row }">
            <UserHoverCard v-if="row.userInfo" :user="row.userInfo" />
            <span v-else class="restriction-user__fallback">{{ row.userName || row.userNickName || `用户 #${row.userId}` }}</span>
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
            <!-- 解除请求进行中：本行按钮 loading、其余行禁用（确认框开着时不变，用户点「确认解除」才上锁） -->
            <el-button
              v-if="row.status === 'active'"
              v-hasPermi="['system:restriction:revoke']"
              :disabled="revokingRestriction"
              :icon="Unlock"
              :loading="revokingRestriction && revokingRestrictionId === row.id"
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
  </div>
</template>

<script setup lang="ts" name="UserRestriction">
import { Unlock } from '@element-plus/icons-vue';
import {
  USER_RESTRICTION_STATUS_LABELS,
  UserRestrictionStatusEnum,
  UserRestrictionTypeEnum
} from '@nest-article/shared';
import { formatDateTime } from '@nest-article/utils';

import { listRestrictions } from '@/api/system/restriction';
import UserHoverCard from '@/components/UserHoverCard/index.vue';
import { addDateRange } from '@/composables/common/useCommon';
import { confirmRevokeRestriction, restrictionTypeLabel, revokingRestriction, revokingRestrictionId } from '@/composables/system/useRestrictionAdmin';

import type { UserRestrictionAdminItem } from '@nest-article/shared';

const loading = ref(false);
const list = ref<UserRestrictionAdminItem[]>([]);
const total = ref(0);
const dateRange = ref<string[]>([]);

const query = reactive({
  pageNum: 1,
  pageSize: 10,
  keyword: '',
  type: '',
  status: '',
  source: ''
});

const moreActiveCount = computed(() => {
  let count = 0;
  if (query.source) count += 1;
  if (Array.isArray(dateRange.value) && dateRange.value.length === 2) count += 1;
  return count;
});

const typeOptions = (Object.values(UserRestrictionTypeEnum) as string[]).map((value) => ({
  value,
  label: restrictionTypeLabel(value)
}));
const statusOptions = (Object.values(UserRestrictionStatusEnum) as string[]).map((value) => ({
  value,
  label: USER_RESTRICTION_STATUS_LABELS[value as UserRestrictionStatusEnum] || value
}));

const typeLabel = restrictionTypeLabel;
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
  query.keyword = '';
  query.type = '';
  query.status = '';
  query.source = '';
  dateRange.value = [];
  getList();
};

const handleRevoke = async (row: any) => {
  const result = await confirmRevokeRestriction(row, row.userNickName || `用户 #${row.userId}`);
  if (result !== null) getList();
};

getList();
</script>

<style lang="scss" scoped>
.restriction-user__fallback,
.restriction-sub {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.is-permanent {
  color: var(--el-color-danger);
}
</style>
