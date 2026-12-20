<!-- AI 接入（审核规则页第四个 tab）：AI 辅助审核的唯一配置入口。
     多行配置表：每行一套 接口地址 / 模型 / 密钥 / 高级设置，同一时间只有一行「使用中」，审核与试跑都用它；
     启停只在列表行操作（启用一份自动停用其它份），新建 / 编辑弹窗不管启停，第一份配置建完即启用；
     表格里密钥只显示掩码（如 sk-12345*****abcd），编辑弹窗里密钥留空表示不改、可勾选清除；
     新建 / 编辑弹窗的配置名称、接口地址、模型必填，长度与格式约束和服务端 DTO 对齐；
     高级设置收在带边框的展开条里（默认收起、整行可点）；测试连接用当前填写值或已保存密钥发一次最小请求。 -->
<template>
  <div v-loading="loading" class="ai-access">
    <div class="ai-access__toolbar">
      <span class="ai-access__hint">同一时间只有一份配置在使用中，审核与试跑都用它；密钥加密存储，只显示掩码</span>
      <el-button v-if="canEdit" type="primary" @click="openCreate">新建配置</el-button>
    </div>

    <el-table :data="items" class="ai-access__table" row-key="id">
      <el-table-column label="配置名称" min-width="120" prop="name" show-overflow-tooltip />
      <el-table-column label="接口地址 / 模型" min-width="320">
        <template #default="{ row }">
          <div class="ai-access__cell-line">
            <span class="ai-access__mono-line">{{ row.baseUrl }}</span>
            <span class="ai-access__model">{{ row.model }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="API Key" min-width="180">
        <template #default="{ row }">
          <span v-if="row.apiKeyConfigured" class="ai-access__mono-line">{{ row.apiKeyMasked }}</span>
          <span v-else class="ai-access__sub">未配置</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="88">
        <template #default="{ row }">
          <el-tag v-if="row.enabled" disable-transitions type="success">使用中</el-tag>
          <span v-else class="ai-access__sub">未启用</span>
        </template>
      </el-table-column>
      <el-table-column label="最后修改" min-width="220">
        <template #default="{ row }">
          <div class="ai-access__cell-line">
            <span>{{ row.updateBy || '—' }}</span>
            <span class="ai-access__sub">{{ formatDateTime(row.updateTime) || '—' }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column v-if="canEdit" label="操作" width="170">
        <template #default="{ row }">
          <el-button v-if="!row.enabled" :disabled="toggling" :loading="toggling && togglingRowId === row.id" link type="primary" @click="toggleEnabled(row, true)">启用</el-button>
          <el-button v-else :disabled="toggling" :loading="toggling && togglingRowId === row.id" link type="warning" @click="toggleEnabled(row, false)">停用</el-button>
          <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
          <el-button link type="danger" @click="confirmRemove(row)">删除</el-button>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty description="还没有 AI 配置，点右上角「新建配置」加一份" :image-size="60" />
      </template>
    </el-table>

    <el-dialog v-model="dialogVisible" :close-on-click-modal="false" :title="editingId ? '编辑配置' : '新建配置'" width="640px">
      <el-form ref="formRef" class="ai-access__form" :model="form" :rules="rules" label-position="top" @submit.prevent>
        <el-form-item label="配置名称" prop="name">
          <el-input v-model="form.name" maxlength="30" placeholder="如 DeepSeek 正式" />
        </el-form-item>

        <div class="ai-access__grid">
          <el-form-item label="接口地址（OpenAI 兼容）" prop="baseUrl">
            <el-input v-model="form.baseUrl" maxlength="255" placeholder="https://api.deepseek.com" />
          </el-form-item>
          <el-form-item label="模型" prop="model">
            <el-input v-model="form.model" maxlength="64" placeholder="deepseek-flash" />
          </el-form-item>
        </div>

        <el-form-item label="API Key">
          <div class="ai-access__key-row">
            <el-input v-model="form.apiKey" :disabled="form.clearApiKey" :placeholder="apiKeyPlaceholder" show-password type="password" />
            <el-checkbox v-if="storedKeyConfigured" v-model="form.clearApiKey">清除已保存的密钥</el-checkbox>
          </div>
          <!-- 已保存的密钥用前后可见的掩码展示加密效果，与表格、DeepSeek 控制台一致 -->
          <div v-if="editing && editing.apiKeyConfigured && !form.clearApiKey" class="ai-access__key-mask">
            当前密钥 <span class="ai-access__key-mask-value">{{ editing.apiKeyMasked }}</span>（加密存储，只显示前后几位）
          </div>
        </el-form-item>

        <!-- 高级设置：带边框的整行展开条，一眼看出可点；默认收起不占篇幅 -->
        <div class="ai-access__advanced">
          <button class="ai-access__advanced-bar" type="button" @click="advancedOpen = !advancedOpen">
            <el-icon class="ai-access__advanced-caret" :class="{ 'is-open': advancedOpen }"><ArrowRight /></el-icon>
            <span class="ai-access__advanced-title">高级设置</span>
            <span class="ai-access__advanced-hint">单次超时 / 送审正文上限 / 轮询间隔 / 附加请求体</span>
            <span class="ai-access__advanced-toggle">{{ advancedOpen ? '收起' : '展开' }}</span>
          </button>
          <div v-show="advancedOpen" class="ai-access__advanced-body">
            <div class="ai-access__grid">
              <el-form-item label="单次请求超时（毫秒）">
                <el-input-number v-model="form.timeoutMs" :max="300000" :min="1000" :step="1000" controls-position="right" style="width: 100%" />
              </el-form-item>
              <el-form-item label="送审正文上限（字符）">
                <el-input-number v-model="form.maxInputChars" :max="100000" :min="1000" :step="1000" controls-position="right" style="width: 100%" />
              </el-form-item>
              <el-form-item label="后台轮询间隔（毫秒）">
                <el-input-number v-model="form.pollMs" :max="3600000" :min="5000" :step="5000" controls-position="right" style="width: 100%" />
              </el-form-item>
            </div>
            <el-form-item label="附加请求体（JSON 对象，可留空）">
              <el-input v-model="form.extraBody" :rows="2" placeholder='例如 {"thinking":{"type":"disabled"}}；留空不附加' resize="none" type="textarea" />
            </el-form-item>
          </div>
        </div>
      </el-form>

      <el-alert v-if="testResult" :closable="true" :title="testResult.ok ? '连接成功' : '连接失败'" :type="testResult.ok ? 'success' : 'error'" class="ai-access__result" show-icon @close="testResult = null">
        <template #default>{{ testResult.message }}<span v-if="testResult.ok">（耗时 {{ testResult.latencyMs }}ms）</span></template>
      </el-alert>

      <template #footer>
        <div class="ai-access__footer">
          <el-button :disabled="saving" :loading="testing" @click="handleTest">测试连接</el-button>
          <span class="ai-access__footer-gap" />
          <el-button :disabled="saving" @click="dialogVisible = false">取消</el-button>
          <el-button :loading="saving" type="primary" @click="handleSave">保存</el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ArrowRight } from '@element-plus/icons-vue';
import { useSubmitLock } from '@nest-article/ui';
import { formatDateTime } from '@nest-article/utils';
import { ElMessage, ElMessageBox } from 'element-plus';

import {
  createAiAuditConfig,
  listAiAuditConfigs,
  removeAiAuditConfig,
  setAiAuditConfigEnabled,
  testAiAuditConfig,
  updateAiAuditConfig
} from '@/api/post/audit-rule';

defineProps({
  canEdit: { type: Boolean, default: false }
});

const emit = defineEmits(['saved']);

const loading = ref(true);
const items = ref([]);
// 行内启停的提交锁：busy 即启停请求进行中（点击即上锁，启停与其后的列表刷新结束才解锁）；
// togglingRowId 是正在启停的那一行，按钮只在自己这一行显示 loading，请求期间其余行的启停按钮禁用
const { busy: toggling, run: runToggle } = useSubmitLock();
const togglingRowId = ref(null);

const dialogVisible = ref(false);
const formRef = ref(null);
// 保存 / 测试连接各用一个提交锁：busy 直接绑到弹窗底部对应按钮的 loading（点击即上锁，任务结束解锁；进行中的重复点击由锁忽略）
const { busy: saving, run: runSave } = useSubmitLock();
const { busy: testing, run: runTest } = useSubmitLock();
const testResult = ref(null);
const advancedOpen = ref(false);
const editingId = ref(null);
const editing = computed(() => items.value.find((item) => item.id === editingId.value) || null);
const form = reactive({
  name: '',
  baseUrl: '',
  model: '',
  apiKey: '',
  clearApiKey: false,
  timeoutMs: 60000,
  maxInputChars: 20000,
  pollMs: 15000,
  extraBody: ''
});

// 与 server SaveAiAuditConfigDto + AiAuditConfigService.prepareInput 对齐：名称必填、最长 30；接口地址必填、最长 255、
// 须是 http(s) 地址；模型必填、最长 64。此前三个字段都不校验，空值要发到服务端才被拒
const validateBaseUrl = (rule, value, callback) => {
  // 与服务端 normalizeBaseUrl 同口径：先去首尾空格与末尾斜杠，再要求 http(s):// 开头且后面还有内容
  const input = String(value || '').trim();
  const baseUrl = input.replace(/\/+$/, '');
  if (baseUrl && !/^https?:\/\/[^\s]+$/i.test(baseUrl)) {
    callback(new Error('接口地址必须是 http(s) 开头的合法地址'));
    return;
  }
  callback();
};
const rules = {
  name: [
    { required: true, whitespace: true, message: '请填写配置名称', trigger: 'blur' },
    { max: 30, message: '配置名称最多 30 个字', trigger: 'blur' }
  ],
  baseUrl: [
    { required: true, whitespace: true, message: '请填写接口地址', trigger: 'blur' },
    { max: 255, message: '接口地址最多 255 个字符', trigger: 'blur' },
    { validator: validateBaseUrl, trigger: 'blur' }
  ],
  model: [
    { required: true, whitespace: true, message: '请填写模型', trigger: 'blur' },
    { max: 64, message: '模型名最多 64 个字符', trigger: 'blur' }
  ]
};

const apiKeyPlaceholder = computed(() => (editing.value?.apiKeyConfigured ? '留空表示不修改' : '粘贴 API Key（如 sk-...）'));
const storedKeyConfigured = computed(() => !!editing.value?.apiKeyConfigured && !form.clearApiKey);

const load = async () => {
  loading.value = true;
  try {
    const res = await listAiAuditConfigs();
    items.value = res.data || [];
  } catch {
    items.value = [];
  } finally {
    loading.value = false;
  }
};

const openCreate = () => {
  editingId.value = null;
  Object.assign(form, {
    name: '',
    baseUrl: '',
    model: '',
    apiKey: '',
    clearApiKey: false,
    timeoutMs: 60000,
    maxInputChars: 20000,
    pollMs: 15000,
    extraBody: ''
  });
  testResult.value = null;
  advancedOpen.value = false;
  dialogVisible.value = true;
  // 弹窗内容常驻：清掉上次打开留下的校验红字
  nextTick(() => formRef.value?.clearValidate());
};

const openEdit = (row) => {
  editingId.value = row.id;
  Object.assign(form, {
    name: row.name,
    baseUrl: row.baseUrl,
    model: row.model,
    apiKey: '',
    clearApiKey: false,
    timeoutMs: row.timeoutMs,
    maxInputChars: row.maxInputChars,
    pollMs: row.pollMs,
    extraBody: row.extraBody
  });
  testResult.value = null;
  advancedOpen.value = false;
  dialogVisible.value = true;
  nextTick(() => formRef.value?.clearValidate());
};

// 保存：入口同步上锁（runSave 在点击的同一时刻上锁，进行中的重复点击由锁忽略），保存请求与其后的列表刷新结束才解锁
const handleSave = () =>
  runSave(async () => {
    // 校验不通过时 validate 会 reject，这里转成 false 结束本次提交：锁随任务结束释放
    const valid = await formRef.value?.validate?.().catch(() => false);
    if (!valid) return;
    try {
      const payload = {
        name: form.name.trim(),
        baseUrl: form.baseUrl.trim(),
        model: form.model.trim(),
        apiKey: form.apiKey.trim() || undefined,
        clearApiKey: form.clearApiKey || undefined,
        timeoutMs: form.timeoutMs,
        maxInputChars: form.maxInputChars,
        pollMs: form.pollMs,
        extraBody: form.extraBody.trim() || undefined
      };
      const autoEnable = !editingId.value && items.value.length === 0;
      if (editingId.value) {
        // 不带 enabled：启停以列表行操作为准，编辑不改变启停状态
        await updateAiAuditConfig(editingId.value, payload);
      } else {
        // 第一份配置建完即启用；已有配置时新建为备用，启停在列表里操作
        await createAiAuditConfig({ ...payload, enabled: autoEnable });
      }
      ElMessage.success(editingId.value ? '配置已保存' : autoEnable ? '配置已创建并启用' : '配置已创建');
      dialogVisible.value = false;
      await load();
      emit('saved');
    } catch {
      // 业务失败（如启用但没填密钥）由请求层统一提示
    }
  });

// 测试连接：入口同步上锁，请求结束（成功或失败都写入 testResult）才解锁
const handleTest = () =>
  runTest(async () => {
    try {
      const res = await testAiAuditConfig({
        id: editingId.value || undefined,
        baseUrl: form.baseUrl.trim() || undefined,
        model: form.model.trim() || undefined,
        apiKey: form.apiKey.trim() || undefined,
        extraBody: form.extraBody.trim()
      });
      testResult.value = res.data || { ok: false, latencyMs: 0, message: '测试未返回结果' };
    } catch {
      testResult.value = { ok: false, latencyMs: 0, message: '测试请求失败' };
    }
  });

// 行内启用 / 停用：入口同步上锁；进行中再点任何一行都由锁忽略，不会改写正在 loading 的那一行
const toggleEnabled = (row, enabled) =>
  runToggle(async () => {
    togglingRowId.value = row.id;
    try {
      await setAiAuditConfigEnabled(row.id, enabled);
      ElMessage.success(enabled ? '已启用该配置，其它配置已自动停用' : '已停用该配置');
      await load();
      emit('saved');
    } catch {
      /* 失败由请求层提示 */
    } finally {
      togglingRowId.value = null;
    }
  });

const confirmRemove = async (row) => {
  const activeHint = row.enabled ? '；它正在使用中，删除后 AI 辅助审核会变为未启用' : '';
  try {
    await ElMessageBox.confirm(`删除配置「${row.name}」后不可恢复${activeHint}。确认删除？`, '删除配置', {
      confirmButtonText: '删除',
      cancelButtonText: '取消',
      type: 'warning'
    });
  } catch {
    return;
  }
  try {
    await removeAiAuditConfig(row.id);
    ElMessage.success('已删除');
    await load();
    emit('saved');
  } catch {
    /* 失败由请求层提示 */
  }
};

onMounted(load);
</script>

<style lang="scss" scoped>
.ai-access {
  &__toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px 16px;
    margin-bottom: 12px;
  }

  &__hint {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  // 表格里接口地址与掩码用等宽字体，和 DeepSeek 控制台的 key 列表观感一致
  &__mono-line {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    line-height: 20px;
    color: var(--el-text-color-primary);
    word-break: break-all;
  }

  &__sub {
    font-size: 12px;
    line-height: 20px;
    color: var(--el-text-color-secondary);
  }

  // 表格单元内横排一行：接口地址 / 模型、修改人 / 时间为两段横排，不换行
  &__cell-line {
    display: flex;
    align-items: center;
    gap: 10px;
    white-space: nowrap;
  }

  &__model {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  &__grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 0 16px;
  }

  &__key-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    width: 100%;

    .el-input {
      flex: 1 1 320px;
      max-width: 460px;
    }
  }

  // 已保存密钥的掩码行：等宽字体、前后可见，一眼看出加密效果
  &__key-mask {
    margin-top: 6px;
    font-size: 12px;
    line-height: 20px;
    color: var(--el-text-color-secondary);
  }

  &__key-mask-value {
    margin: 0 2px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    color: var(--el-text-color-primary);
  }

  // 高级设置：带边框的整行展开条，悬停变色，开合与内容概要都写在条上
  &__advanced {
    margin-top: 2px;
  }

  &__advanced-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 40px;
    padding: 0 12px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
    background-color: var(--el-fill-color-lighter);
    font-size: 13px;
    text-align: left;
    cursor: pointer;
    transition: border-color 0.2s, background-color 0.2s;

    &:hover {
      border-color: var(--el-color-primary-light-7);
      background-color: var(--el-fill-color-light);
    }
  }

  &__advanced-caret {
    color: var(--el-text-color-secondary);
    transition: transform 0.2s;

    &.is-open {
      transform: rotate(90deg);
    }
  }

  &__advanced-title {
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__advanced-hint {
    font-size: 12px;
    color: var(--el-text-color-placeholder);
  }

  &__advanced-toggle {
    margin-left: auto;
    font-size: 12px;
    color: var(--el-color-primary);
  }

  &__advanced-body {
    padding: 16px 2px 0;

    .el-form-item:last-child {
      margin-bottom: 0;
    }
  }

  &__result {
    margin-top: 4px;
  }

  &__footer {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  &__footer-gap {
    flex: 1;
  }
}
</style>
