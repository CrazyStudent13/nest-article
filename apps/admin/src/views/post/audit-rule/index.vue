<!-- 审核规则（内容管理 / 审核规则）：站长维护 AI 辅助审核的审核标准与风险分类——保存一次生成一个新版本并立即生效，
     历史版本可查看、可恢复生效；试跑用当前表单或已生效版本分析一篇文章，不落库。

     页面结构：顶部概览条 + 一块白面板（tabs：审核标准 / 风险分类 / 版本历史 / AI 接入）。
     - 概览条：当前生效版本徽标、风险分类数、更新时间 / 人、AI 接入状态、未保存提示与「查看完整规则」入口；
     - 审核标准（默认 tab）：标准正文 + 版本的收尾动作（版本说明 / 保存并生效 / 放弃修改 / 试跑入口与上次摘要），
       不再单独占右栏卡片、也不重复「审核标准」「保存本次修改」「试跑」这些标题；
     - 风险分类 / 版本历史 / AI 接入：各自一个 tab；保存校验失败会自动切到出错的那个 tab，
       分类 tab 标题带数量与错误红点，AI 接入 tab 标题带启用状态点。
     tabs 面板去掉左右内边距、内容完全撑满；整页统一滚动（外层 .app-main 是 overflow: hidden，页面自身就是滚动容器）。

     权限：post:auditRule:list 进页面；edit 才可保存 / 恢复生效 / 试跑；查看历史版本详情另需 query。
     风险分类行内校验走 el-form-item 的嵌套属性路径（categories.N.key），保存与试跑前整体校验。 -->
<template>
  <div v-loading="loading" class="app-container audit-rule">
    <rule-overview :current="current" :dirty="dirty" :runtime="runtime" @view="handleView" />

    <div class="audit-workbench">
      <el-form ref="formRef" v-no-enter class="audit-rule__form" :model="form" :rules="rules" label-position="top" @submit.prevent>
        <el-tabs v-model="activeTab" class="rule-tabs">
          <el-tab-pane name="standards">
            <template #label>
              <span class="rule-tab">审核标准</span>
            </template>

            <el-form-item class="standards-item" prop="standards">
              <el-input
                v-model="form.standards"
                :autosize="{ minRows: 14, maxRows: 26 }"
                :disabled="!canEdit"
                :maxlength="5000"
                class="standards-input"
                placeholder="用站长自己的话写明什么内容可以发布、什么不可以，AI 按它评估风险（只评估、不决定是否通过）"
                type="textarea"
              />
            </el-form-item>
            <div class="standards-count" :class="{ 'standards-count--warning': standardsCount > 4500 }">{{ standardsCount }} / 5000</div>

            <!-- 保存 / 试跑都是「审核标准」的收尾动作，直接放 tab 内；不再单独占右栏卡片、也不重复标题 -->
            <div v-if="canEdit" class="standards-actions">
              <div class="standards-actions__row">
                <el-input v-model="form.note" :disabled="loading" :maxlength="500" class="standards-actions__note" placeholder="版本说明（可选）：这次改了什么" />
                <span v-if="dirty" class="dirty-tip"><span class="dirty-tip__dot" />有未保存的修改</span>
                <div class="standards-actions__buttons">
                  <el-button :disabled="!dirty || loading" :loading="saving" type="primary" @click="handleSave">保存并生效</el-button>
                  <el-button :disabled="loading || saving" @click="handleReset">放弃修改</el-button>
                </div>
              </div>
              <div class="standards-actions__meta">
                <span>保存会生成新版本 v{{ nextVersion }} 并立即生效，之后的 AI 分析按新规则执行。</span>
                <template v-if="canListArticle">
                  <el-button :disabled="!runtime?.enabled" link type="primary" @click="previewOpen = true">打开试跑面板</el-button>
                  <span v-if="!runtime?.enabled" class="standards-actions__weak">AI 未启用，配置服务端 AI_AUDIT_API_KEY 后可试跑</span>
                  <span v-else-if="lastPreviewSummary" class="standards-actions__weak">
                    上次试跑：{{ lastPreviewSummary.total }} 篇<span v-if="lastPreviewSummary.highRisk"> · 高风险 {{ lastPreviewSummary.highRisk }} 篇</span>
                    <span v-if="lastPreviewSummary.failed"> · 失败 {{ lastPreviewSummary.failed }} 篇</span>
                  </span>
                  <span class="standards-actions__weak">结论不落库，仅供参考</span>
                </template>
              </div>
            </div>
          </el-tab-pane>

            <el-tab-pane name="categories">
              <template #label>
                <span class="rule-tab">
                  风险分类
                  <i class="rule-tab__badge">{{ form.categories.length }}</i>
                  <i v-if="categoryHasError" class="rule-tab__dot" />
                </span>
              </template>
              <!-- 风险分类（行卡片列表） -->
              <category-editor ref="categoryEditorRef" v-model="form.categories" :disabled="!canEdit" @rows-changed="handleRowsChanged" />
            </el-tab-pane>

            <el-tab-pane name="history">
              <template #label>
                <span class="rule-tab">
                  版本历史
                  <i class="rule-tab__badge">{{ versions.length }}</i>
                </span>
              </template>
              <!-- 版本历史（时间线） -->
              <version-timeline :activating="activating" :can-edit="canEdit" :can-query-rule="canQueryRule" :current="current" :versions="versions" @activate="handleActivate" @view="handleView" />
            </el-tab-pane>

            <el-tab-pane name="ai">
              <template #label>
                <span class="rule-tab">
                  AI 接入
                  <i class="rule-tab__ai-dot" :class="{ 'is-on': runtime?.enabled }" />
                </span>
              </template>
              <!-- AI 接入（只读；参数在服务端环境变量，换厂商只改服务端配置） -->
              <ai-access-panel :runtime="runtime" />
            </el-tab-pane>
        </el-tabs>
      </el-form>

      <!-- 试跑面板：多选文章逐篇试跑，结论不落库 -->
      <preview-drawer
        v-model="previewOpen"
        :build-payload="buildPreviewPayload"
        :current="current"
        :form-categories="form.categories"
        :runtime="runtime"
        :versions="versions"
        @finished="handlePreviewFinished"
      />
    </div>

    <!-- 版本详情（只读） -->
    <version-detail-dialog v-model="viewOpen" :activating="activating" :can-edit="canEdit" :loading="viewLoading" :rule="viewRule" @activate="handleActivate" />
  </div>
</template>

<script setup name="Audit-rule">
import { activateAuditRule, getAuditRule, getCurrentAuditRule, listAuditRule, saveAuditRule } from '@/api/post/audit-rule';
import { checkPermi } from '@/utils/permission';

import AiAccessPanel from './components/AiAccessPanel.vue';
import CategoryEditor from './components/CategoryEditor.vue';
import PreviewDrawer from './components/PreviewDrawer.vue';
import RuleOverview from './components/RuleOverview.vue';
import VersionDetailDialog from './components/VersionDetailDialog.vue';
import VersionTimeline from './components/VersionTimeline.vue';

// 保存 / 恢复 / 试跑需 post:auditRule:edit；按 id 查看某个历史版本需 post:auditRule:query；试跑要选文章，另需文章列表权限
const canEdit = checkPermi(['post:auditRule:edit']);
const canQueryRule = checkPermi(['post:auditRule:query']);
const canListArticle = checkPermi(['post:article:list']);

// ---------- 规则表单（载入当前生效版本，保存即生成新版本） ----------
const formRef = ref(null);
// 左栏 tab：审核标准 / 风险分类 / 版本历史（el-tab-pane 默认 v-show 不卸载，编辑状态与校验提示都保留）
const activeTab = ref('standards');
// 分类 tab 上的错误红点：保存校验失败且错误落在分类字段时点亮，提示用户切过去看
const categoryHasError = ref(false);
// 风险分类子组件：它用「只读表格 + 编辑弹窗」，分类合法性由它自己暴露的 validateAll() 兜底
const categoryEditorRef = ref(null);
const form = reactive({ standards: '', categories: [], note: '' });
// 当前生效规则（从未配置过时为 null）与 AI 接入状态
const current = ref(null);
const runtime = ref(null);
const versions = ref([]);
const loading = ref(true);
const saving = ref(false);

// 字段限制与 server 的 SaveAuditRuleDto 保持一致（分类字段的规则在 CategoryEditor 里按行挂）
const rules = {
  standards: [
    { required: true, whitespace: true, message: '请输入审核标准', trigger: 'blur' },
    { max: 5000, message: '审核标准最多 5000 字', trigger: 'blur' }
  ]
};

// 分类去首尾空格后的规范形状：dirty 比较与保存 / 试跑载荷共用
const normalizeCategories = (categories) =>
  (categories || []).map((item) => ({
    key: String(item.key || '').trim(),
    name: String(item.name || '').trim(),
    level: item.level || 'medium',
    description: String(item.description || '').trim()
  }));

// dirty = 编辑区与「当前生效版本」的序列化比较。版本说明没有对应的旧值（它是给新版本写的），
// 因此基线里 note 固定为空串：填了说明也算未保存修改。
const formSignature = computed(() =>
  JSON.stringify({
    standards: form.standards.trim(),
    categories: normalizeCategories(form.categories),
    note: form.note.trim()
  })
);
const currentSignature = computed(() =>
  JSON.stringify({
    standards: String(current.value?.standards || '').trim(),
    categories: normalizeCategories(current.value?.categories),
    note: ''
  })
);
const dirty = computed(() => formSignature.value !== currentSignature.value);

const standardsCount = computed(() => form.standards.length);
// 保存后生成的版本号：历史最大版本 + 1（server 也是按最大值递增；生效版本可能不是最新一版，
// 例如从 v3 恢复到 v1 后再保存会生成 v4，提示里的 v(N+1) 必须与真实结果一致）
const nextVersion = computed(() => {
  const maxVersion = versions.value.reduce((max, item) => Math.max(max, Number(item.version) || 0), current.value?.version || 0);
  return maxVersion + 1;
});

// 新增 / 删除分类后行的下标变了：清掉错位的校验提示
const clearValidate = () => nextTick(() => formRef.value?.clearValidate());

// 分类增删后：清掉校验提示与 tab 红点
const handleRowsChanged = () => {
  categoryHasError.value = false;
  clearValidate();
};

const fillForm = (rule) => {
  form.standards = rule?.standards || '';
  form.categories = (rule?.categories || []).map((item) => ({ key: item.key || '', name: item.name || '', level: item.level || 'medium', description: item.description || '' }));
  form.note = '';
  categoryHasError.value = false;
  clearValidate();
};

const buildRulePayload = () => ({
  standards: form.standards.trim(),
  categories: normalizeCategories(form.categories)
});

const buildSavePayload = () => ({
  ...buildRulePayload(),
  note: form.note.trim() || undefined
});

const validateForm = async () => {
  // 风险分类已改成只读表格 + 编辑弹窗，行内不再挂 el-form-item，合法性由子组件的 validateAll 兜底
  const categoryError = categoryEditorRef.value?.validateAll?.() || '';
  if (categoryError) {
    activeTab.value = 'categories';
    categoryHasError.value = true;
    ElMessage.warning(categoryError);
    return false;
  }
  // validate() 失败时会带回错误字段：自动切到出错的那个 tab，避免用户在别的 tab 里找不到红字
  let invalidFields = null;
  const valid = await formRef.value.validate().catch((fields) => {
    invalidFields = fields;
    return false;
  });
  if (!valid) {
    const failedKeys = Object.keys(invalidFields || {});
    const categoryFailed = failedKeys.some((key) => key.startsWith('categories.'));
    categoryHasError.value = categoryFailed;
    if (failedKeys.some((key) => key === 'standards')) activeTab.value = 'standards';
    else if (categoryFailed) activeTab.value = 'categories';
    ElMessage.warning('请先修正规则表单里标出的问题');
  } else {
    categoryHasError.value = false;
  }
  return valid;
};

// ---------- 加载与保存 ----------
const loadAll = async () => {
  loading.value = true;
  try {
    const [cur, list] = await Promise.all([getCurrentAuditRule(), listAuditRule()]);
    current.value = cur.data?.rule || null;
    runtime.value = cur.data?.ai || null;
    versions.value = list.data || [];
    // 保存 / 恢复生效后表单回到当前生效版本
    fillForm(current.value);
  } catch {
    /* 失败由请求层统一弹出 */
  } finally {
    loading.value = false;
  }
};

const handleSave = async () => {
  if (!canEdit || !dirty.value) return;
  if (!(await validateForm())) return;
  try {
    await ElMessageBox.confirm(`保存会生成新版本 v${nextVersion.value} 并立即生效，之后的 AI 分析按新规则执行。确认保存？`, '保存规则', {
      confirmButtonText: '保存并生效',
      cancelButtonText: '取消',
      type: 'warning'
    });
  } catch {
    return;
  }
  saving.value = true;
  try {
    const res = await saveAuditRule(buildSavePayload());
    ElMessage.success(`已保存为版本 v${res.data?.version ?? ''} 并生效`);
    resetPreview();
    await loadAll();
  } catch {
    /* 失败由请求层统一弹出，保留表单现场 */
  } finally {
    saving.value = false;
  }
};

const handleReset = async () => {
  if (!dirty.value) {
    ElMessage.info('当前没有未保存的修改');
    return;
  }
  try {
    await ElMessageBox.confirm(`确认放弃未保存的修改，把编辑区重置为当前生效版本${current.value ? ` v${current.value.version}` : ''}？`, '放弃修改', {
      confirmButtonText: '放弃修改',
      cancelButtonText: '继续编辑',
      type: 'warning'
    });
  } catch {
    return;
  }
  fillForm(current.value);
  resetPreview();
  ElMessage.success('已重置为当前生效版本');
};

// ---------- 版本历史 ----------
const viewOpen = ref(false);
const viewLoading = ref(false);
const viewRule = ref(null);
// 正在查看的版本 id：连点两个版本时丢弃先发后到的响应
const viewingId = ref(null);
const activating = ref(null);

const handleView = async (row) => {
  if (!row) return;
  viewingId.value = row.id;
  viewRule.value = null;
  viewOpen.value = true;
  // 当前生效版本已经在内存里，不需要请求；其余版本按 id 取（需要 post:auditRule:query）
  if (current.value?.id === row.id) {
    viewRule.value = current.value;
    return;
  }
  if (!canQueryRule) {
    viewOpen.value = false;
    return;
  }
  viewLoading.value = true;
  try {
    const res = await getAuditRule(row.id);
    if (viewingId.value !== row.id) return;
    viewRule.value = res.data || null;
  } catch {
    /* 失败由请求层统一弹出 */
  } finally {
    if (viewingId.value === row.id) viewLoading.value = false;
  }
};

const handleActivate = async (row) => {
  if (!row) return;
  try {
    await ElMessageBox.confirm(`将把 v${row.version} 设为唯一生效版本，之后的 AI 分析按该版本执行；编辑区里未保存的修改会丢失。确认恢复？`, '恢复版本生效', {
      confirmButtonText: '恢复生效',
      cancelButtonText: '取消',
      type: 'warning'
    });
  } catch {
    return;
  }
  activating.value = row.id;
  try {
    await activateAuditRule(row.id);
    ElMessage.success(`版本 v${row.version} 已恢复生效`);
    viewOpen.value = false;
    resetPreview();
    await loadAll();
  } catch {
    /* 失败由请求层统一弹出 */
  } finally {
    activating.value = null;
  }
};

// ---------- 试跑面板 ----------
// 试跑逻辑（选文章、多篇逐篇调用、结论展示）都在 PreviewDrawer 里；这里只提供入口状态、
// 表单校验 + payload 构造，以及最近一次试跑的摘要。
const previewOpen = ref(false);
const lastPreviewSummary = ref(null);

// 「用当前表单规则」时由父级先校验表单（未保存的草稿可能还不完整），返回 null 表示校验未通过
const buildPreviewPayload = async () => {
  if (!(await validateForm())) return null;
  return buildRulePayload();
};

const handlePreviewFinished = (summary) => {
  lastPreviewSummary.value = summary;
};

// 初始化加载
void loadAll();
</script>

<style lang="scss" scoped>
// 页面自带滚动容器：右栏要 sticky 吸顶，而外层 .app-main 是 overflow: hidden（body 滚动时 sticky 不生效）
.audit-rule {
  height: calc(100vh - var(--app-header-height, 84px));
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
}

// 本页卡片统一外观：shadow=never + 1px 边框 + 8px 圆角（子组件各自也声明一份，保证 scoped 命中）
.rule-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  overflow: hidden;
}

.audit-workbench {
  // 单栏：保存 / 试跑都收进「审核标准」tab，页面只剩概览条 + 一块白面板，不再有右栏
  margin-top: 16px;
}

.audit-rule__form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

// 左栏 tab：整个 tabs（标题栏 + 内容）装进同一张白底面板，和浅灰页面背景拉开层次；
// tab 里的卡片再去掉外框，避免「面板 + 卡片」双层容器
.rule-tabs {
  display: flex;
  flex-direction: column;
  // 左右内边距去掉，tab 内容完全撑满面板；上下留一点呼吸
  padding: 8px 0 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background-color: var(--el-bg-color);

  :deep(.el-tabs__header) {
    margin-bottom: 12px;
  }

  :deep(.el-tabs__item) {
    height: 42px;
    font-size: 14px;
  }

  // 第一个 tab 与内容左对齐：去掉它默认的左内边距
  :deep(.el-tabs__item:first-child) {
    padding-left: 0;
  }

  :deep(.el-tabs__content) {
    overflow: visible;
    flex: 1;
    min-height: 0;
  }

  :deep(.el-tab-pane > .rule-card) {
    border: none;
    border-radius: 0;
    background-color: transparent;

    > .el-card__header {
      padding: 0 0 12px;
      border-bottom: 1px solid var(--el-border-color-lighter);
    }

    > .el-card__body {
      padding: 16px 0 0;
    }
  }
}

.rule-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;

  &__badge {
    padding: 0 6px;
    border-radius: 8px;
    background-color: var(--el-fill-color);
    color: var(--el-text-color-secondary);
    font-size: 12px;
    font-style: normal;
    line-height: 18px;
  }

  &__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: var(--el-color-danger);
  }

  // AI 接入 tab 的状态点：已启用绿、未启用灰
  &__ai-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: var(--el-color-info-light-5);

    &.is-on {
      background-color: var(--el-color-success);
    }
  }
}

// ---- 审核标准 ----
.standards-item {
  margin-bottom: 0;
}

.standards-input :deep(.el-textarea__inner) {
  padding: 10px 12px;
  font-size: 13px;
  line-height: 1.8;
}

.standards-count {
  margin-top: 6px;
  text-align: right;
  font-size: 12px;
  color: var(--el-text-color-placeholder);

  &--warning {
    color: var(--el-color-warning);
  }
}

.dirty-tip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--el-color-warning);

  &__dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background-color: var(--el-color-warning);
  }
}

// ---- 审核标准的收尾动作：版本说明 + 保存 + 试跑入口（原右栏两张卡的内容） ----
.standards-actions {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--el-border-color-lighter);

  &__row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
  }

  &__note {
    flex: 1 1 260px;
    min-width: 0;
    max-width: 420px;
  }

  &__buttons {
    display: inline-flex;
    gap: 10px;
    margin-left: auto;
  }

  &__meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 12px;
    margin-top: 10px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  &__weak {
    color: var(--el-text-color-placeholder);
  }
}

</style>
