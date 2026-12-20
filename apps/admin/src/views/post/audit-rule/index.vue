<!-- 审核规则（内容管理 / 审核规则）：站长维护 AI 辅助审核的审核标准与风险分类——保存一次生成一个新版本并立即生效，
     历史版本可查看、可恢复生效；试跑用当前表单或已生效版本分析一篇文章，不落库。

     页面结构：顶部概览条 + 一块白面板（tabs：审核标准 / 风险分类 / 版本历史 / AI 接入）。
     - 概览条：当前生效版本徽标、风险分类数、更新时间 / 人、AI 接入状态、未保存提示与「查看完整规则」入口；
     - 面板头部右侧常驻操作区（试跑 / 放弃修改 / 保存并生效）：任何 tab 下都能保存，不用切回审核标准；
       版本说明在保存确认弹窗里填，正文下方只留上次试跑摘要；
     - 审核标准（默认 tab）：标准正文；
     - 风险分类 / 版本历史 / AI 接入：各自一个 tab；保存校验失败会自动切到出错的那个 tab，
       分类 tab 标题带数量与错误红点，AI 接入 tab 标题带启用状态点。
     面板内容统一左右 20px 留白；面板撑满剩余视口高度、底边对齐页面底部（切换 tab 页面高度不变，
     短内容 tab 不再把页面缩回去），tab 内容过长时在面板内部滚动；仅在极矮屏（面板压到 min-height 以下）时整页滚动。

     权限：post:auditRule:list 进页面；edit 才可保存 / 恢复生效 / 试跑；查看历史版本详情另需 query。
     风险分类的合法性由 CategoryEditor 暴露的 validateAll() 兜底，保存与试跑前整体校验。 -->
<template>
  <div v-loading="loading" class="app-container audit-rule">
    <rule-overview :current="current" :dirty="dirty" :runtime="runtime" @view="handleView" />

    <div class="audit-workbench">
      <el-form ref="formRef" v-no-enter class="audit-rule__form" :model="form" :rules="rules" label-position="top" @submit.prevent>
        <div class="rule-panel">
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

              <!-- 保存 / 试跑等动作在面板头部常驻；正文下方只留上次试跑摘要 -->
              <div v-if="canListArticle" class="standards-meta">
                <span v-if="!runtime?.enabled" class="standards-meta__weak">AI 未启用，可在「AI 接入」tab 里配置后可试跑</span>
                <span v-else-if="lastPreviewSummary">
                  上次试跑：{{ lastPreviewSummary.total }} 篇<span v-if="lastPreviewSummary.highRisk"> · 高风险 {{ lastPreviewSummary.highRisk }} 篇</span>
                  <span v-if="lastPreviewSummary.failed"> · 失败 {{ lastPreviewSummary.failed }} 篇</span>
                </span>
                <span class="standards-meta__weak">试跑结论不落库，仅供参考</span>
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
              <!-- AI 接入：管理端直接配置接口/模型/密钥（加密落库），保存后热生效 -->
              <ai-access-panel :can-edit="canEdit" @saved="refreshRuntime" />
            </el-tab-pane>
          </el-tabs>

          <!-- 面板头部右侧常驻操作区：规则相关 tab 下可试跑 / 放弃修改 / 保存并生效；AI 接入 tab 有自己的保存按钮 -->
          <div v-if="canEdit && activeTab !== 'ai'" class="rule-panel__actions">
            <el-button v-if="canListArticle" :disabled="!runtime?.enabled || loading" @click="previewOpen = true">试跑</el-button>
            <el-button :disabled="!dirty || loading || saving" @click="handleReset">放弃修改</el-button>
            <el-button :disabled="!dirty || loading" :loading="saving" type="primary" @click="handleSave">保存并生效</el-button>
          </div>
        </div>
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

    <!-- 保存确认：生成新版本并立即生效，版本说明在这里填（可选） -->
    <el-dialog v-model="saveOpen" append-to-body :close-on-click-modal="false" title="保存规则" width="520px">
      <p class="save-dialog__hint">保存会生成新版本 v{{ nextVersion }} 并立即生效，之后的 AI 分析按新规则执行。</p>
      <el-form label-position="top" @submit.prevent>
        <el-form-item label="版本说明（可选）">
          <el-input v-model="saveNote" :disabled="saving" :maxlength="500" :rows="3" placeholder="这次改了什么，方便以后在版本历史里回看" show-word-limit type="textarea" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="saving" @click="saveOpen = false">取消</el-button>
        <el-button :loading="saving" type="primary" @click="confirmSave">保存并生效</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup name="Audit-rule">
import { useSubmitLock } from '@nest-article/ui';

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
// 面板 tab：审核标准 / 风险分类 / 版本历史 / AI 接入（el-tab-pane 默认 v-show 不卸载，编辑状态与校验提示都保留）
const activeTab = ref('standards');
// 分类 tab 上的错误红点：保存校验失败且错误落在分类字段时点亮，提示用户切过去看
const categoryHasError = ref(false);
// 风险分类子组件：它用「只读表格 + 编辑弹窗」，分类合法性由它自己暴露的 validateAll() 兜底
const categoryEditorRef = ref(null);
const form = reactive({ standards: '', categories: [] });
// 当前生效规则（从未配置过时为 null）与 AI 接入状态
const current = ref(null);
const runtime = ref(null);
const versions = ref([]);
const loading = ref(true);
// 保存提交锁：busy 即保存确认弹窗「保存并生效」与面板头部「保存并生效」的 loading（点击弹窗按钮的同一时刻上锁，保存与其后的重新加载结束才解锁）
const { busy: saving, run: runSave } = useSubmitLock();
// 保存确认弹窗：版本说明是给新版本写的，只在这个弹窗里填
const saveOpen = ref(false);
const saveNote = ref('');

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

// dirty = 编辑区与「当前生效版本」的序列化比较；版本说明在保存弹窗里填，不参与 dirty
const formSignature = computed(() =>
  JSON.stringify({
    standards: form.standards.trim(),
    categories: normalizeCategories(form.categories)
  })
);
const currentSignature = computed(() =>
  JSON.stringify({
    standards: String(current.value?.standards || '').trim(),
    categories: normalizeCategories(current.value?.categories)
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
  categoryHasError.value = false;
  clearValidate();
};

const buildRulePayload = () => ({
  standards: form.standards.trim(),
  categories: normalizeCategories(form.categories)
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

// AI 接入配置保存 / 清除后只刷新接入状态（不走 loadAll，避免把当前表单里未保存的规则改动冲掉）
const refreshRuntime = async () => {
  try {
    const cur = await getCurrentAuditRule({ showMsg: false });
    runtime.value = cur.data?.ai || null;
  } catch {
    /* 静默：状态刷新失败不影响页面 */
  }
};

const handleSave = async () => {
  if (!canEdit || !dirty.value) return;
  if (!(await validateForm())) return;
  saveNote.value = '';
  saveOpen.value = true;
};

// 弹窗里点「保存并生效」：入口同步上锁（runSave 在点击的同一时刻上锁，进行中的重复点击由锁忽略）；失败保留弹窗与已填说明，方便直接重试
const confirmSave = () =>
  runSave(async () => {
    try {
      const res = await saveAuditRule({ ...buildRulePayload(), note: saveNote.value.trim() || undefined });
      ElMessage.success(`已保存为版本 v${res.data?.version ?? ''} 并生效`);
      saveOpen.value = false;
      resetPreview();
      await loadAll();
    } catch {
      /* 失败由请求层统一弹出，保留表单现场 */
    }
  });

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
// 恢复版本生效的提交锁：用户在确认框里点「恢复生效」后才上锁（确认框开着时不上锁、不显示 loading），恢复请求与其后的重新加载结束才解锁；
// activating 是正在恢复的版本 id，时间线与版本详情弹窗里的「恢复生效」按钮只在自己那一行显示 loading、请求期间其余行禁用
const { run: runActivate } = useSubmitLock();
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

// 恢复某版本生效：二次确认通过后才提交；锁在用户点「恢复生效」确认之后才上（确认框开着时按钮不显示 loading）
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
  await runActivate(async () => {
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
  });
};

// ---------- 试跑面板 ----------
// 试跑逻辑（选文章、多篇逐篇调用、结论展示）都在 PreviewDrawer 里；这里只提供入口状态、
// 表单校验 + payload 构造，以及最近一次试跑的摘要。
const previewOpen = ref(false);
const lastPreviewSummary = ref(null);

// 保存 / 重置 / 恢复版本后规则已变，上一次试跑的摘要不再对应，清掉
const resetPreview = () => {
  lastPreviewSummary.value = null;
};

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
// 页面撑满视口：概览条在上、白面板吃掉剩余高度并贴住页面底边，切换 tab 高度不跳动；
// 外层 .app-main 是 overflow: hidden，这里自己兜底滚动（极矮屏面板压到 min-height 以下时整页滚）
.audit-rule {
  height: calc(100vh - var(--app-header-height, 84px));
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

// 本页卡片统一外观：shadow=never + 1px 边框 + 8px 圆角（子组件各自也声明一份，保证 scoped 命中）
.rule-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  overflow: hidden;
}

.audit-workbench {
  // 单栏：概览条 + 一块白面板；保存 / 试跑在面板头部常驻，不再有右栏
  margin-top: 16px;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.audit-rule__form {
  display: flex;
  flex-direction: column;
  gap: 16px;
  flex: 1;
  min-height: 0;
}

// 白面板：tabs（标题栏 + 内容）装进同一张面板，和浅灰页面背景拉开层次；
// tab 里的卡片再去掉外框，避免「面板 + 卡片」双层容器
.rule-panel {
  position: relative;
  // 撑满剩余高度并贴住页面底边：切换 tab 时面板高度不变；极矮屏压到 min-height 为止
  flex: 1;
  min-height: 480px;
  display: flex;
  flex-direction: column;
  // 内容统一留白：左右 20px，和概览条等页面元素对齐
  padding: 8px 20px 20px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background-color: var(--el-bg-color);
}

// 面板头部右侧常驻操作区：与 tab 标题同一行，任何 tab 下都能保存 / 试跑
.rule-panel__actions {
  position: absolute;
  top: 13px;
  right: 20px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding-left: 12px;
  background-color: var(--el-bg-color);
}

.rule-tabs {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;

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
    overflow: hidden;
    flex: 1;
    min-height: 0;
  }

  // 每个 tab 各自在面板内滚动：切换 tab 页面高度不变，长内容不再把页面撑长
  :deep(.el-tab-pane) {
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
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

// 审核标准下方的一行弱提示：上次试跑摘要 / AI 未启用原因
.standards-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-top: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);

  &__weak {
    color: var(--el-text-color-placeholder);
  }
}

// ---- 保存确认弹窗 ----
.save-dialog__hint {
  margin: 0 0 14px;
  font-size: 13px;
  line-height: 20px;
  color: var(--el-text-color-secondary);
}

</style>
