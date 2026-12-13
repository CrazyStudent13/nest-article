<!-- AI 接入（只读面板，审核规则页的第四个 tab）：
     展示当前接入的厂商 / 接口协议 / 模型 / 接口地址与结论边界；连接参数全在服务端环境变量里，管理端不落密钥。
     为将来支持多家厂商预留：字段由服务端 AuditAiRuntime 提供（provider / apiFormat），换厂商只改服务端配置，
     管理端不需要跟着改；多厂商并存与管理端切换接入留待后续版本。 -->
<template>
  <el-card class="rule-card ai-access-card" shadow="never">
    <template #header>
      <div class="card-head">
        <div class="card-head__title-wrap">
          <span class="card-head__title">AI 接入</span>
          <span class="card-head__hint">连接参数在服务端环境变量里，管理端只读展示，密钥不回显</span>
        </div>
        <el-tag v-if="runtime" :type="runtime.enabled ? 'success' : 'info'" disable-transitions effect="light" size="small">{{ runtime.enabled ? '已启用' : '未启用' }}</el-tag>
      </div>
    </template>

    <template v-if="runtime">
      <el-descriptions :column="2" border size="small">
        <el-descriptions-item label="接入厂商">{{ runtime.provider || '—' }}</el-descriptions-item>
        <el-descriptions-item label="接口协议">{{ apiFormatText }}</el-descriptions-item>
        <el-descriptions-item label="模型">{{ runtime.model || '—' }}</el-descriptions-item>
        <el-descriptions-item label="接口地址">
          <span class="ai-access-card__url">{{ runtime.baseUrl || '—' }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="结论边界" :span="2">AI 只给风险参考，不改变审核记录与文章状态；通过 / 驳回始终由人工决定，AI 失败不影响人工审核。</el-descriptions-item>
      </el-descriptions>

      <el-alert v-if="!runtime.enabled" :closable="false" class="ai-access-card__alert" show-icon title="AI 未启用" type="info">
        <template #default>服务端没有配置 <code>AI_AUDIT_API_KEY</code>，审核照常走人工，审核记录会标「未启用」，不影响任何流程。</template>
      </el-alert>

      <div class="ai-access-note">
        <div class="ai-access-note__title">换用其它厂商 / 本地模型</div>
        <p>当前只支持 OpenAI 兼容的 chat/completions 接口（DeepSeek 与本地部署的模型都适用）。切换时只需要改服务端这三个变量，管理端不用改代码：</p>
        <div class="ai-access-note__vars">
          <code>AI_AUDIT_BASE_URL</code>
          <code>AI_AUDIT_MODEL</code>
          <code>AI_AUDIT_API_KEY</code>
        </div>
        <p class="ai-access-note__future">多厂商并存、在管理端切换接入与管理端填密钥，后续版本再支持（届时这里会变成可编辑的接入管理，本页仍只做只读展示）。</p>
      </div>
    </template>
    <div v-else class="ai-access-card__empty">AI 接入状态加载中…</div>
  </el-card>
</template>

<script setup>
const props = defineProps({
  // AI 接入状态：{ enabled, provider, model, baseUrl, apiFormat }，来自 GET /post/article/audit-rule/current 的 ai 字段
  runtime: { type: Object, default: null }
});

// 接口协议的中文展示：目前只会是 openai-compatible，保留兜底给后续厂商
const apiFormatText = computed(() => {
  const format = props.runtime?.apiFormat || '';
  return format === 'openai-compatible' ? 'OpenAI 兼容（chat/completions）' : format || '—';
});
</script>

<style lang="scss" scoped>
.rule-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  overflow: hidden;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 16px;

  &__title-wrap {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 10px;
    min-width: 0;
  }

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

.ai-access-card {
  &__url {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    overflow-wrap: anywhere;
  }

  &__alert {
    margin-top: 14px;
  }

  &__empty {
    padding: 6px 0;
    font-size: 12px;
    color: var(--el-text-color-placeholder);
  }
}

.ai-access-note {
  margin-top: 16px;
  padding: 12px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background-color: var(--el-fill-color-lighter);
  font-size: 13px;
  color: var(--el-text-color-regular);
  line-height: 22px;

  &__title {
    margin-bottom: 6px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  p {
    margin: 0 0 8px;
  }

  &__vars {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 8px;

    code {
      padding: 1px 6px;
      border-radius: 4px;
      background-color: var(--el-fill-color-dark);
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
    }
  }

  &__future {
    margin-bottom: 0;
    color: var(--el-text-color-secondary);
    font-size: 12px;
  }
}
</style>
