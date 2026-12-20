<!-- 版本历史（时间线）：按版本号降序，生效中的版本在最上方用绿色实心圆点区分。
     每条展示 vN + 状态 tag + 版本说明 + 元信息（分类数 / 创建人 / 创建时间），行尾是「查看」与「恢复生效」。
     「查看」当前生效版本不需要 post:auditRule:query；看历史版本需要（与改造前口径一致）。
     恢复生效要二次确认，由父级处理（含未保存修改会丢失的提示）。 -->
<template>
  <el-card class="rule-card version-card" shadow="never">
    <template #header>
      <div class="card-head">
        <span class="card-head__title">版本历史</span>
        <span class="card-head__hint">保存生成新版本，恢复版本会把它设为唯一生效版本</span>
      </div>
    </template>

    <el-empty v-if="!versions.length" description="暂无版本记录" :image-size="54" />
    <ul v-else class="version-list">
      <li v-for="row in versions" :key="row.id" class="version-item" :class="{ 'version-item--active': row.isActive === '1' }">
        <span class="version-item__rail"><span class="version-item__dot" /></span>
        <div class="version-item__body">
          <div class="version-item__head">
            <span class="version-item__version">v{{ row.version }}</span>
            <el-tag :type="row.isActive === '1' ? 'success' : 'info'" disable-transitions effect="light" size="small">{{ row.isActive === '1' ? '生效中' : '历史版本' }}</el-tag>
            <span class="version-item__note" :class="{ 'is-empty': !row.note }" :title="row.note || '—'">{{ row.note || '—' }}</span>
            <span class="version-item__actions">
              <el-button v-if="canQueryRule || row.id === current?.id" link type="primary" @click="emit('view', row)">查看</el-button>
              <el-button v-if="row.isActive !== '1' && canEdit" :disabled="!!activating" :loading="activating === row.id" link type="primary" @click="emit('activate', row)">恢复生效</el-button>
            </span>
          </div>
          <div class="version-item__meta">{{ row.categories?.length ?? 0 }} 个分类 · {{ row.createBy || '—' }} · {{ formatDateTime(row.createTime) || '—' }}</div>
        </div>
      </li>
    </ul>
  </el-card>
</template>

<script setup>
import { formatDateTime } from '@nest-article/utils';

defineProps({
  // 版本历史（按版本号降序，服务端已排序）
  versions: { type: Array, default: () => [] },
  // 当前生效版本（用于判断「查看」是否受 query 权限限制）
  current: { type: Object, default: null },
  // 有 post:auditRule:query 才能查看历史版本
  canQueryRule: { type: Boolean, default: false },
  // 有 post:auditRule:edit 才能恢复生效
  canEdit: { type: Boolean, default: false },
  // 正在恢复生效的版本 id（恢复请求进行中：该行按钮 loading，其余行禁用）
  activating: { type: Number, default: null }
});

const emit = defineEmits(['view', 'activate']);
</script>

<style lang="scss" scoped>
.rule-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  overflow: hidden;
}

.card-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 10px;

  &__title {
    font-size: 15px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__hint {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}

.version-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.version-item {
  display: flex;
  gap: 12px;
  padding-bottom: 18px;

  &:last-child {
    padding-bottom: 0;
  }

  &__rail {
    position: relative;
    display: flex;
    flex: 0 0 12px;
    justify-content: center;

    // 竖线：从圆点下方连到下一条
    &::after {
      content: '';
      position: absolute;
      top: 18px;
      bottom: -6px;
      left: 50%;
      width: 1px;
      background-color: var(--el-border-color-lighter);
      transform: translateX(-50%);
    }
  }

  &:last-child &__rail::after {
    display: none;
  }

  &__dot {
    position: relative;
    z-index: 1;
    width: 10px;
    height: 10px;
    margin-top: 5px;
    border-radius: 50%;
    background-color: var(--el-text-color-placeholder);
  }

  &--active &__dot {
    background-color: var(--el-color-success);
    box-shadow: 0 0 0 3px var(--el-color-success-light-8);
  }

  &__body {
    flex: 1;
    min-width: 0;
    padding-top: 1px;
  }

  &__head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  &__version {
    font-size: 14px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__note {
    flex: 1;
    min-width: 120px;
    overflow: hidden;
    font-size: 13px;
    color: var(--el-text-color-regular);
    text-overflow: ellipsis;
    white-space: nowrap;

    &.is-empty {
      color: var(--el-text-color-placeholder);
    }
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-left: auto;

    :deep(.el-button + .el-button) {
      margin-left: 0;
    }
  }

  &__meta {
    margin-top: 4px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}
</style>
