<!-- AI 接入（审核规则页第四个 tab）：AI 辅助审核的唯一配置入口，全部参数存在数据库里，
     不再读取服务端 .env；密钥加密落库、接口只回显掩码，保存即热生效，不需要重启。
     布局分三层：顶部状态摘要（一眼看到是否启用 / 模型 / 接口 / 密钥掩码）→ 基础设置 → 折叠的高级设置；
     底部动作按操作频率排序：测试连接 → 保存配置 → 清除配置（次要、危险样式）。 -->
<template>
  <el-card v-loading="loading" class="rule-card ai-access-card" shadow="never">
    <template #header>
      <div class="card-head">
        <div class="card-head__title-wrap">
          <span class="card-head__title">AI 接入</span>
          <span class="card-head__hint">审核时给人工审核员附一份风险参考；未启用时审核照常走人工</span>
        </div>
        <div class="card-head__tags">
          <el-tag v-if="view" disable-transitions effect="light" size="small" :type="statusTag.type">{{ statusTag.text }}</el-tag>
          <el-tag v-if="view" disable-transitions effect="plain" size="small" type="info">{{ configTag }}</el-tag>
        </div>
      </div>
    </template>

    <template v-if="view">
      <!-- 状态摘要：先看现状，再看配置表单 -->
      <div class="ai-status">
        <div class="ai-status__item">
          <span class="ai-status__label">状态</span>
          <span class="ai-status__value" :class="{ 'is-on': view.enabled }">{{ view.enabled ? '运行中' : '未运行' }}</span>
        </div>
        <div class="ai-status__item">
          <span class="ai-status__label">模型</span>
          <span class="ai-status__value">{{ view.model || '—' }}</span>
        </div>
        <div class="ai-status__item ai-status__item--wide">
          <span class="ai-status__label">接口地址</span>
          <span class="ai-status__value ai-status__value--mono">{{ view.baseUrl || '—' }}</span>
        </div>
        <div class="ai-status__item">
          <span class="ai-status__label">API Key</span>
          <span class="ai-status__value ai-status__value--mono">{{ view.apiKeyConfigured ? view.apiKeyMasked : '未配置' }}</span>
        </div>
        <div class="ai-status__item ai-status__item--meta">
          <span class="ai-status__label">最后修改</span>
          <span class="ai-status__value">{{ view.updateTime ? `${view.updateBy || '—'} · ${formatTime(view.updateTime)}` : '—' }}</span>
        </div>
      </div>

      <el-form class="ai-form" label-position="top">
        <div class="ai-form__section-title">基础设置</div>
        <div class="ai-form__row">
          <el-form-item label="启用 AI 辅助审核">
            <el-switch v-model="form.enabled" :disabled="!canEdit" active-text="启用" inactive-text="停用" />
            <span class="ai-form__field-hint">只影响审核参考结论，不会自动通过或驳回；保存后立即生效</span>
          </el-form-item>
        </div>
        <div class="ai-form__grid">
          <el-form-item label="接口地址（OpenAI 兼容）">
            <el-input v-model="form.baseUrl" :disabled="!canEdit" placeholder="https://api.deepseek.com" />
          </el-form-item>
          <el-form-item label="模型">
            <el-input v-model="form.model" :disabled="!canEdit" placeholder="deepseek-flash" />
          </el-form-item>
        </div>
        <el-form-item label="API Key">
          <div class="ai-form__key-row">
            <el-input v-model="form.apiKey" :disabled="!canEdit || form.clearApiKey" :placeholder="apiKeyPlaceholder" show-password type="password" />
            <el-checkbox v-if="view.apiKeyConfigured" v-model="form.clearApiKey" :disabled="!canEdit" class="ai-form__clear-key">清除已保存的密钥</el-checkbox>
          </div>
        </el-form-item>

        <el-collapse v-model="advancedOpen" class="ai-form__advanced">
          <el-collapse-item name="advanced" title="高级设置（一般保持默认即可）">
            <div class="ai-form__grid">
              <el-form-item label="单次请求超时（毫秒）">
                <el-input-number v-model="form.timeoutMs" :disabled="!canEdit" :max="300000" :min="1000" :step="1000" controls-position="right" style="width: 100%" />
              </el-form-item>
              <el-form-item label="送审正文上限（字符）">
                <el-input-number v-model="form.maxInputChars" :disabled="!canEdit" :max="100000" :min="1000" :step="1000" controls-position="right" style="width: 100%" />
              </el-form-item>
              <el-form-item label="后台轮询间隔（毫秒）">
                <el-input-number v-model="form.pollMs" :disabled="!canEdit" :max="3600000" :min="5000" :step="5000" controls-position="right" style="width: 100%" />
              </el-form-item>
            </div>
            <el-form-item label="附加请求体（JSON 对象，可留空）">
              <el-input v-model="form.extraBody" :disabled="!canEdit" :rows="2" placeholder='例如 {"thinking":{"type":"disabled"}}；留空不附加' resize="none" type="textarea" />
            </el-form-item>
          </el-collapse-item>
        </el-collapse>

        <div v-if="canEdit" class="ai-form__actions">
          <el-button :loading="testing" @click="handleTest">测试连接</el-button>
          <el-button :loading="saving" type="primary" @click="handleSave">保存配置</el-button>
          <el-button v-if="view.dbConfigured" :disabled="saving" link type="danger" @click="handleReset">清除配置</el-button>
          <span class="ai-form__actions-hint">密钥加密存储、只回显掩码；清除后 AI 变为未配置</span>
        </div>

        <el-alert v-if="testResult" :closable="true" :title="testResult.ok ? '连接成功' : '连接失败'" :type="testResult.ok ? 'success' : 'error'" class="ai-form__result" show-icon @close="testResult = null">
          <template #default>{{ testResult.message }}<span v-if="testResult.ok">（耗时 {{ testResult.latencyMs }}ms）</span></template>
        </el-alert>

        <div class="ai-form__meta">
          <span>{{ sourceHint }}</span>
        </div>
      </el-form>
    </template>
  </el-card>
</template>

<script setup>
import { ElMessage, ElMessageBox } from 'element-plus';

import { getAiAuditConfig, resetAiAuditConfig, saveAiAuditConfig, testAiAuditConfig } from '@/api/post/audit-rule';
import { formatTime } from '@/utils/format';

defineProps({
  canEdit: { type: Boolean, default: false }
});

const emit = defineEmits(['saved']);

const loading = ref(true);
const saving = ref(false);
const testing = ref(false);
const view = ref(null);
const testResult = ref(null);
const advancedOpen = ref([]);
const form = reactive({
  enabled: false,
  baseUrl: '',
  model: '',
  apiKey: '',
  clearApiKey: false,
  timeoutMs: 60000,
  maxInputChars: 20000,
  pollMs: 15000,
  extraBody: ''
});

const statusTag = computed(() => {
  if (!view.value) return { text: '', type: 'info' };
  if (view.value.enabled) return { text: '已启用', type: 'success' };
  return view.value.dbConfigured ? { text: '已停用', type: 'warning' } : { text: '未配置', type: 'info' };
});
const configTag = computed(() => (view.value?.dbConfigured ? '管理端配置' : '尚未保存配置'));
const sourceHint = computed(() => (view.value?.dbConfigured ? '配置保存在数据库，密钥加密存储；保存后立即生效。' : '还没有保存配置：填写接口地址、模型与 API Key 并保存后才会启用 AI 辅助审核。'));
const apiKeyPlaceholder = computed(() => (view.value?.apiKeyConfigured ? `已保存 ${view.value.apiKeyMasked}，留空表示不修改` : '粘贴 API Key（如 sk-...）'));

const syncForm = () => {
  const data = view.value;
  if (!data) return;
  form.enabled = data.enabled;
  form.baseUrl = data.baseUrl;
  form.model = data.model;
  form.apiKey = '';
  form.clearApiKey = false;
  form.timeoutMs = data.timeoutMs;
  form.maxInputChars = data.maxInputChars;
  form.pollMs = data.pollMs;
  form.extraBody = data.extraBody;
};

const load = async () => {
  loading.value = true;
  try {
    const res = await getAiAuditConfig();
    view.value = res.data || null;
    syncForm();
  } catch {
    view.value = null;
  } finally {
    loading.value = false;
  }
};

const applyView = (next) => {
  view.value = next || null;
  syncForm();
  testResult.value = null;
};

const handleSave = async () => {
  saving.value = true;
  try {
    const res = await saveAiAuditConfig({
      enabled: form.enabled,
      baseUrl: form.baseUrl.trim(),
      model: form.model.trim(),
      apiKey: form.apiKey.trim() || undefined,
      clearApiKey: form.clearApiKey || undefined,
      timeoutMs: form.timeoutMs,
      maxInputChars: form.maxInputChars,
      pollMs: form.pollMs,
      extraBody: form.extraBody.trim() || undefined
    });
    applyView(res.data);
    ElMessage.success('AI 接入配置已保存并生效');
    emit('saved');
  } catch {
    // 业务失败（如启用但没填密钥）由请求层统一提示
  } finally {
    saving.value = false;
  }
};

const handleTest = async () => {
  testing.value = true;
  try {
    const res = await testAiAuditConfig({
      baseUrl: form.baseUrl.trim() || undefined,
      model: form.model.trim() || undefined,
      apiKey: form.apiKey.trim() || undefined,
      extraBody: form.extraBody.trim() || undefined
    });
    testResult.value = res.data || { ok: false, latencyMs: 0, message: '测试未返回结果' };
  } catch {
    testResult.value = { ok: false, latencyMs: 0, message: '测试请求失败' };
  } finally {
    testing.value = false;
  }
};

const handleReset = async () => {
  try {
    await ElMessageBox.confirm('清除管理端保存的 AI 接入配置后，AI 辅助审核会变为未配置（不再读取环境变量兜底）。确认清除？', '清除配置', {
      confirmButtonText: '清除',
      cancelButtonText: '取消',
      type: 'warning'
    });
  } catch {
    return;
  }
  try {
    const res = await resetAiAuditConfig();
    applyView(res.data);
    ElMessage.success('已清除 AI 接入配置');
    emit('saved');
  } catch {
    /* 失败由请求层提示 */
  }
};

onMounted(load);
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

  &__tags {
    display: inline-flex;
    gap: 8px;
  }
}

// 状态摘要条：与下方表单分开，先给结论再给操作
.ai-status {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 32px;
  padding: 12px 16px;
  margin-bottom: 20px;
  border-radius: 8px;
  background-color: var(--el-fill-color-lighter);

  &__item {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;

    &--wide {
      flex: 1 1 260px;
    }

    &--meta {
      margin-left: auto;
    }
  }

  &__label {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  &__value {
    font-size: 13px;
    color: var(--el-text-color-primary);
    overflow-wrap: anywhere;

    &--mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
    }

    &.is-on {
      color: var(--el-color-success);
      font-weight: 600;
    }
  }
}

.ai-form {
  &__section-title {
    margin-bottom: 12px;
    padding-left: 8px;
    border-left: 3px solid var(--el-color-primary);
    font-size: 13px;
    font-weight: 600;
    color: var(--el-text-color-primary);
    line-height: 1;
  }

  &__row {
    margin-bottom: 4px;
  }

  &__grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 0 16px;
  }

  &__field-hint {
    margin-left: 10px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  &__key-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    width: 100%;

    :deep(.el-input) {
      flex: 1 1 320px;
      max-width: 460px;
    }
  }

  &__clear-key {
    margin-right: 0;
  }

  &__advanced {
    margin: 4px 0 8px;
    border-top: 1px dashed var(--el-border-color-lighter);
    border-bottom: none;

    :deep(.el-collapse-item__header) {
      font-size: 13px;
      color: var(--el-text-color-regular);
      border-bottom: none;
    }
  }

  &__actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 8px;
  }

  &__actions-hint {
    font-size: 12px;
    color: var(--el-text-color-placeholder);
  }

  &__result {
    margin-top: 12px;
  }

  &__meta {
    margin-top: 12px;
    font-size: 12px;
    color: var(--el-text-color-placeholder);
  }
}
</style>
