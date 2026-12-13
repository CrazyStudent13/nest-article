<!-- AI 接入（审核规则页第四个 tab）：管理端直接配置厂商接口、模型与 API Key，不需要改服务端 .env 或在 GitHub 配 secret。
     安全约定：密钥加密后落库、接口只回显掩码、永不返回明文；数据库配置优先，清除后回退服务端环境变量。
     保存即热生效（后台轮询任务下个周期读取新配置），「测试连接」用当前填写值发一次最小请求再做判断。 -->
<template>
  <el-card v-loading="loading" class="rule-card ai-access-card" shadow="never">
    <template #header>
      <div class="card-head">
        <div class="card-head__title-wrap">
          <span class="card-head__title">AI 接入</span>
          <span class="card-head__hint">密钥加密保存、只回显掩码；保存后立即生效，不需要重启服务</span>
        </div>
        <div class="card-head__tags">
          <el-tag v-if="view" disable-transitions effect="light" size="small" :type="view.enabled ? 'success' : 'info'">{{ view.enabled ? '已启用' : '未启用' }}</el-tag>
          <el-tag v-if="view" disable-transitions effect="plain" size="small" type="info">{{ sourceText }}</el-tag>
        </div>
      </div>
    </template>

    <template v-if="view">
      <el-form class="ai-form" label-position="top">
        <div class="ai-form__row">
          <el-form-item label="启用 AI 辅助审核">
            <el-switch v-model="form.enabled" :disabled="!canEdit" active-text="启用" inactive-text="停用" />
            <span class="ai-form__field-hint">只影响审核参考结论，不影响人工审核流程；未启用时后台任务跳过分析。</span>
          </el-form-item>
        </div>

        <div class="ai-form__grid">
          <el-form-item label="接口地址（OpenAI 兼容）">
            <el-input v-model="form.baseUrl" :disabled="!canEdit" placeholder="https://api.deepseek.com" />
          </el-form-item>
          <el-form-item label="模型">
            <el-input v-model="form.model" :disabled="!canEdit" placeholder="deepseek-flash" />
          </el-form-item>
          <el-form-item label="API Key">
            <el-input v-model="form.apiKey" :disabled="!canEdit || form.clearApiKey" :placeholder="apiKeyPlaceholder" show-password type="password" />
            <el-checkbox v-if="view.apiKeyConfigured" v-model="form.clearApiKey" :disabled="!canEdit" class="ai-form__clear-key">清除已保存的密钥</el-checkbox>
          </el-form-item>
        </div>

        <div class="ai-form__advanced">
          <div class="ai-form__advanced-title">高级（一般保持默认即可）</div>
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
            <el-input v-model="form.extraBody" :disabled="!canEdit" :rows="2" placeholder='例如 {"thinking":{"type":"disabled"}}；留空用默认值' resize="none" type="textarea" />
          </el-form-item>
        </div>

        <div v-if="canEdit" class="ai-form__actions">
          <el-button :loading="testing" @click="handleTest">测试连接</el-button>
          <el-button :loading="saving" type="primary" @click="handleSave">保存配置</el-button>
          <el-button v-if="view.dbConfigured" :disabled="saving" link type="danger" @click="handleReset">清除数据库配置（回退环境变量）</el-button>
        </div>

        <el-alert v-if="testResult" :closable="true" :title="testResult.ok ? '连接成功' : '连接失败'" :type="testResult.ok ? 'success' : 'error'" class="ai-form__result" show-icon @close="testResult = null">
          <template #default>{{ testResult.message }}<span v-if="testResult.ok">（耗时 {{ testResult.latencyMs }}ms）</span></template>
        </el-alert>

        <div class="ai-form__meta">
          <span>{{ sourceHint }}</span>
          <span v-if="view.updateTime">最后修改：{{ view.updateBy || '—' }} · {{ view.updateTime }}</span>
        </div>
      </el-form>
    </template>
  </el-card>
</template>

<script setup>
import { ElMessage, ElMessageBox } from 'element-plus';

import { getAiAuditConfig, resetAiAuditConfig, saveAiAuditConfig, testAiAuditConfig } from '@/api/post/audit-rule';

defineProps({
  canEdit: { type: Boolean, default: false }
});

const emit = defineEmits(['saved']);

const loading = ref(true);
const saving = ref(false);
const testing = ref(false);
const view = ref(null);
const testResult = ref(null);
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

const sourceText = computed(() => {
  if (!view.value) return '';
  if (view.value.source === 'db') return view.value.enabled ? '来源：管理端配置' : '来源：管理端配置（已停用）';
  if (view.value.source === 'env') return '来源：服务端环境变量';
  return '来源：未配置';
});
const sourceHint = computed(() => {
  if (!view.value) return '';
  if (view.value.source === 'db') return '当前使用管理端保存的配置；清除后回退服务端环境变量。';
  return '当前来自服务端环境变量兜底；在这里保存后会优先使用管理端配置。';
});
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
    await ElMessageBox.confirm('清除管理端保存的 AI 接入配置后，将回退到服务端环境变量（如果部署侧配了的话）。确认清除？', '清除数据库配置', {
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
    ElMessage.success('已清除数据库配置');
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

.ai-form {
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

  &__clear-key {
    margin-top: 4px;
  }

  &__advanced {
    margin-top: 4px;
    padding-top: 12px;
    border-top: 1px dashed var(--el-border-color-lighter);
  }

  &__advanced-title {
    margin-bottom: 10px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  &__actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
  }

  &__result {
    margin-top: 12px;
  }

  &__meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 16px;
    margin-top: 12px;
    font-size: 12px;
    color: var(--el-text-color-placeholder);
  }
}
</style>
