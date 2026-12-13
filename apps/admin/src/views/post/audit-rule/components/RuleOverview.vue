<!-- 审核规则页顶部概览条（全宽）：左边是页面标题、当前生效版本徽标与未保存状态；
     右边一行元信息（分类数 / 更新时间 / 更新人）+ AI 接入状态 +「查看完整规则」入口。
     当前生效版本的完整信息集中在这一条里展示，右栏不再重复放一张「当前生效版本」卡。
     AI 连接参数在服务端环境变量里，这里只读展示模型与接口地址，不出现密钥；未启用时提示去配置 AI_AUDIT_API_KEY。 -->
<template>
  <el-card class="rule-card overview-card" shadow="never">
    <div class="overview">
      <div class="overview__main">
        <h2 class="overview__title">审核规则</h2>
        <template v-if="current">
          <span class="overview__version">v{{ current.version }}</span>
          <el-tag disable-transitions effect="light" size="small" type="success">生效中</el-tag>
        </template>
        <el-tag v-else disable-transitions effect="light" size="small" type="info">尚未配置</el-tag>
        <span v-if="dirty" class="overview__dirty">
          <span class="overview__dirty-dot" />
          有未保存的修改
        </span>
      </div>

      <div class="overview__meta">
        <template v-if="current">
          <span>{{ categoryCount }} 个风险分类</span>
          <span class="overview__sep">·</span>
          <span>更新于 {{ updateTime }}</span>
          <span class="overview__sep">·</span>
          <span>更新人 {{ current.createBy || '—' }}</span>
        </template>
        <span v-else class="overview__hint">还没有生效的规则版本，填写左侧内容并保存后启用</span>

        <div v-if="runtime" class="overview__ai">
          <span class="overview__ai-label">AI 辅助审核</span>
          <el-tooltip placement="bottom-end">
            <template #content>
              <div class="overview__ai-tip">
                <template v-if="runtime.enabled">
                  <div>模型：{{ runtime.model || '—' }}</div>
                  <div>接口：{{ runtime.baseUrl || '—' }}</div>
                </template>
                <div v-else>服务端未配置 AI 接入参数（AI_AUDIT_API_KEY 等），审核记录不会经过 AI 分析</div>
              </div>
            </template>
            <el-tag :type="runtime.enabled ? 'success' : 'info'" disable-transitions effect="light" size="small">{{ runtime.enabled ? '已启用' : '未启用' }}</el-tag>
          </el-tooltip>
        </div>

        <el-button v-if="current" class="overview__view" link type="primary" @click="emit('view', current)">查看完整规则</el-button>
      </div>
    </div>
  </el-card>
</template>

<script setup>
import { formatMinute } from './ruleDisplay';

const props = defineProps({
  // 当前生效版本（未配置过规则时为 null）
  current: { type: Object, default: null },
  // AI 接入状态（enabled / model / baseUrl），随 current 接口返回
  runtime: { type: Object, default: null },
  // 编辑区是否有未保存的修改
  dirty: { type: Boolean, default: false }
});

const emit = defineEmits(['view']);

const categoryCount = computed(() => props.current?.categories?.length ?? 0);
// 概览条时间只到分钟：版本时间线里才展示到秒
const updateTime = computed(() => formatMinute(props.current?.createTime));
</script>

<style lang="scss" scoped>
.rule-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  overflow: hidden;
}

.overview {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 24px;

  &__main {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
  }

  &__title {
    font-size: 18px;
    font-weight: 600;
    line-height: 24px;
    color: var(--el-text-color-primary);
  }

  // 生效版本徽标：等宽字体，和「生效中」tag 区分开
  &__version {
    padding: 1px 8px;
    border: 1px solid var(--el-color-primary-light-8);
    border-radius: 4px;
    background-color: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13px;
    font-weight: 600;
    line-height: 20px;
  }

  &__dirty {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--el-color-warning);
  }

  &__dirty-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background-color: var(--el-color-warning);
  }

  &__meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin-left: auto;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  &__sep {
    color: var(--el-text-color-placeholder);
  }

  &__hint {
    color: var(--el-text-color-placeholder);
  }

  &__ai {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-left: 8px;
  }

  &__ai-label {
    color: var(--el-text-color-secondary);
  }

  &__view {
    margin-left: 8px;
  }
}
</style>
