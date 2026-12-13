<!-- 审核规则（内容管理 / 审核规则）：站长维护 AI 辅助审核的审核标准与风险分类——保存一次生成一个新版本并立即生效，
     历史版本可查看、可恢复生效；试跑用当前表单或已生效版本分析一篇文章，不落库。

     页面结构改为「顶部概览条 + 两栏工作台」：
     - 概览条：当前生效版本徽标、风险分类数、更新时间 / 人、AI 接入状态与未保存提示；
     - 左栏（约 2/3）：三个 tab——审核标准（长文本）/ 风险分类（行卡片）/ 版本历史（时间线）。
       三类动作节奏不同，堆在一列会过长；tab 只切左侧，右栏的保存台与状态始终可见；
       保存校验失败会自动切到出错的那个 tab，分类 tab 标题上还有错误红点；
     - 右栏（sticky，约 1/3）：主操作保存卡、当前生效版本、AI 接入、试跑——收藏操作与状态，不再埋在长表单底部。
     页面自身是滚动容器，这样右栏的 position: sticky 才能生效（外层 .app-main 是 overflow: hidden，body 滚动时 sticky 不粘）。

     权限：post:auditRule:list 进页面；edit 才可保存 / 恢复生效 / 试跑；查看历史版本详情另需 query。
     风险分类行内校验走 el-form-item 的嵌套属性路径（categories.N.key），保存与试跑前整体校验。 -->
<template>
  <div v-loading="loading" class="app-container audit-rule">
    <rule-overview :current="current" :dirty="dirty" :runtime="runtime" />

    <div class="audit-workbench">
      <!-- 左栏：三个 tab 分别是「审核标准 / 风险分类 / 版本历史」——三类动作节奏不同，堆一列会过长，
           而右栏的保存台、dirty 提示、AI 状态、试跑在任何 tab 下都要可见，所以只拆左侧、右栏常驻 -->
      <div class="audit-workbench__main">
        <el-form ref="formRef" v-no-enter class="audit-rule__form" :model="form" :rules="rules" label-position="top" @submit.prevent>
          <el-tabs v-model="activeTab" class="rule-tabs">
            <el-tab-pane name="standards">
              <template #label>
                <span class="rule-tab">审核标准</span>
              </template>
              <el-card class="rule-card standards-card" shadow="never">
                <template #header>
                  <div class="card-head">
                    <div class="card-head__title-wrap">
                      <span class="card-head__title">审核标准</span>
                      <span class="card-head__hint">这是 AI 判断违规的依据，越具体越准</span>
                    </div>
                  </div>
                </template>
                <el-form-item class="standards-item" prop="standards">
                  <el-input
                    v-model="form.standards"
                    :autosize="{ minRows: 12, maxRows: 22 }"
                    :disabled="!canEdit"
                    :maxlength="5000"
                    class="standards-input"
                    placeholder="用站长自己的话写明什么内容可以发布、什么不可以，AI 按它评估风险（只评估、不决定是否通过）"
                    type="textarea"
                  />
                </el-form-item>
                <div class="standards-count" :class="{ 'standards-count--warning': standardsCount > 4500 }">{{ standardsCount }} / 5000</div>
              </el-card>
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
          </el-tabs>
        </el-form>
      </div>

      <!-- 右栏：sticky 操作台 -->
      <aside class="audit-workbench__side">
        <!-- 保存本次修改（主操作卡） -->
        <el-card v-if="canEdit" class="rule-card save-card" shadow="never">
          <template #header>
            <div class="card-head"><span class="card-head__title">保存本次修改</span></div>
          </template>
          <div class="field-line">
            <span>版本说明</span>
            <span>{{ noteCount }} / 500</span>
          </div>
          <el-input v-model="form.note" :autosize="{ minRows: 2, maxRows: 5 }" :maxlength="500" placeholder="说明这次改了什么（可选）" resize="none" type="textarea" />
          <div v-if="dirty" class="dirty-tip"><span class="dirty-tip__dot" />有未保存的修改</div>
          <el-button class="save-card__primary" :disabled="!dirty || loading" :loading="saving" type="primary" @click="handleSave">保存并生效</el-button>
          <el-button class="save-card__secondary" :disabled="loading || saving" @click="handleReset">放弃修改</el-button>
          <div class="save-card__hint">保存会生成新版本 v{{ nextVersion }} 并立即生效，之后的 AI 分析按新规则执行。</div>
        </el-card>

        <!-- 当前生效版本 -->
        <el-card class="rule-card current-card" shadow="never">
          <template #header>
            <div class="card-head"><span class="card-head__title">当前生效版本</span></div>
          </template>
          <template v-if="current">
            <div class="current-version">
              <span class="current-version__number">v{{ current.version }}</span>
              <el-tag disable-transitions effect="light" size="small" type="success">生效中</el-tag>
            </div>
            <div class="meta-line">{{ current.categories?.length ?? 0 }} 个风险分类</div>
            <div class="meta-line">创建人 {{ current.createBy || '—' }} · {{ formatMinute(current.createTime) }}</div>
            <el-button class="current-card__view" plain size="small" @click="handleView(current)">查看完整规则</el-button>
          </template>
          <div v-else class="empty-hint">还没有生效的规则版本</div>
        </el-card>

        <!-- AI 接入（只读，连接参数在服务端环境变量里配置） -->
        <el-card class="rule-card ai-panel" shadow="never">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">AI 接入</span>
              <el-tag v-if="runtime" :type="runtime.enabled ? 'success' : 'info'" disable-transitions effect="light" size="small">{{ runtime.enabled ? '已启用' : '未启用' }}</el-tag>
            </div>
          </template>
          <template v-if="runtime">
            <div class="ai-panel__row">
              <span class="ai-panel__label">模型</span>
              <span class="ai-panel__value">{{ runtime.model || '—' }}</span>
            </div>
            <div class="ai-panel__row">
              <span class="ai-panel__label">接口</span>
              <el-tooltip :content="runtime.baseUrl || '未配置'" :disabled="!runtime.baseUrl" placement="top">
                <span class="ai-panel__value ai-panel__value--ellipsis">{{ runtime.baseUrl || '—' }}</span>
              </el-tooltip>
            </div>
            <div class="ai-panel__hint">AI 只给建议，最终由人工审核。</div>
            <div v-if="!runtime.enabled" class="ai-panel__hint">服务端未配置 <code>AI_AUDIT_API_KEY</code> 等参数，审核记录不会经过 AI 分析。</div>
          </template>
          <div v-else class="empty-hint">AI 接入状态加载中…</div>
        </el-card>

        <!-- 试跑：用当前表单规则或已生效版本分析一篇文章，结论不落库 -->
        <el-card v-if="canEdit" class="rule-card preview-card" shadow="never">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">试跑</span>
              <span class="card-head__hint">先用一篇文章验证规则</span>
            </div>
          </template>
          <template v-if="canListArticle">
            <el-select v-model="articleId" :loading="articleSearching" :remote-method="searchArticles" class="preview-card__article" filterable placeholder="输入标题搜索文章" remote>
              <el-option v-for="item in articleOptions" :key="item.id" :label="item.title" :value="item.id">
                <div class="article-option">
                  <span class="article-option__title">{{ item.title }}</span>
                  <span class="article-option__author">{{ item.userInfo?.nickName || '' }}</span>
                </div>
              </el-option>
            </el-select>
            <el-radio-group v-model="previewSource" class="preview-card__source" size="small">
              <el-radio-button value="form">用当前表单规则</el-radio-button>
              <el-radio-button :disabled="!current" value="active">用已生效版本</el-radio-button>
            </el-radio-group>
            <el-button class="preview-card__run" :disabled="!runtime?.enabled || !articleId" :loading="previewing" type="primary" @click="handlePreview">开始试跑</el-button>
            <div v-if="!runtime?.enabled" class="preview-card__hint">AI 辅助审核未启用，配置服务端 <code>AI_AUDIT_API_KEY</code> 后可试跑。</div>
            <div v-if="previewStatus" v-loading="previewing" class="preview-card__result">
              <audit-ai-card :ai-enabled="runtime?.enabled" :ai-error="previewError" :ai-status="previewStatus" :categories="previewCategories" :verdict="previewVerdict" />
            </div>
            <div class="preview-card__foot">结果不落库，仅供参考。</div>
          </template>
          <div v-else class="preview-card__hint">试跑需要文章列表权限（post:article:list）才能选择文章。</div>
        </el-card>
      </aside>
    </div>

    <!-- 版本详情（只读） -->
    <version-detail-dialog v-model="viewOpen" :activating="activating" :can-edit="canEdit" :loading="viewLoading" :rule="viewRule" @activate="handleActivate" />
  </div>
</template>

<script setup name="Audit-rule">
import { AuditAiStatusEnum } from '@nest-article/shared';

import { listArticle } from '@/api/post/article';
import { activateAuditRule, getAuditRule, getCurrentAuditRule, listAuditRule, previewAuditRule, saveAuditRule } from '@/api/post/audit-rule';
import { checkPermi } from '@/utils/permission';
import AuditAiCard from '@/views/post/article/components/AuditAiCard.vue';

import CategoryEditor from './components/CategoryEditor.vue';
import { formatMinute } from './components/ruleDisplay';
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
const noteCount = computed(() => form.note.length);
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

// ---------- 试跑 ----------
// 规则来源：form = 当前表单里（可能未保存）的规则；active = 当前已生效版本（由 server 取）
const previewSource = ref('form');
const articleId = ref(undefined);
const articleOptions = ref([]);
const articleSearching = ref(false);
const previewing = ref(false);
// 试跑进度映射到审核记录的 AI 分析状态：分析中 / 已完成 / 分析失败（复用 AuditAiCard 展示）
const previewStatus = ref(undefined);
const previewVerdict = ref(null);
const previewError = ref('');

// 结论卡里的分类 key 要显示成名称：按当前来源取对应的分类列表
const previewCategories = computed(() => (previewSource.value === 'form' ? form.categories : current.value?.categories || []));

const resetPreview = () => {
  previewStatus.value = undefined;
  previewVerdict.value = null;
  previewError.value = '';
};

// 切换规则来源后旧结论不再对应，直接清掉
watch(previewSource, () => resetPreview());

const searchArticles = async (keyword = '') => {
  articleSearching.value = true;
  try {
    const res = await listArticle({ title: keyword.trim() || undefined, pageNum: 1, pageSize: 20 });
    articleOptions.value = res.data?.list || [];
  } catch {
    articleOptions.value = [];
  } finally {
    articleSearching.value = false;
  }
};

const handlePreview = async () => {
  if (!articleId.value) {
    ElMessage.warning('请先选择要试跑的文章');
    return;
  }
  if (!runtime.value?.enabled) {
    ElMessage.warning('AI 辅助审核未启用，请先在服务端配置 AI_AUDIT_API_KEY');
    return;
  }
  // 「用已生效版本」时不需要校验表单（未保存的草稿可能还不完整）
  let payload = {};
  if (previewSource.value === 'form') {
    if (!(await validateForm())) return;
    payload = buildRulePayload();
  } else if (!current.value) {
    ElMessage.warning('还没有生效的审核规则版本');
    return;
  }
  previewing.value = true;
  previewStatus.value = AuditAiStatusEnum.RUNNING;
  previewVerdict.value = null;
  previewError.value = '';
  try {
    const res = await previewAuditRule({ articleId: articleId.value, ...payload });
    previewVerdict.value = res.data || null;
    previewStatus.value = AuditAiStatusEnum.DONE;
  } catch (error) {
    // 业务失败 / 超时的提示由请求层弹出，这里把原因留给结论卡
    previewStatus.value = AuditAiStatusEnum.FAILED;
    previewError.value = error?.message || '试跑失败';
  } finally {
    previewing.value = false;
  }
};

// 初始化加载
if (canListArticle) void searchArticles();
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
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(330px, 36%);
  align-items: start;
  gap: 16px;
  margin-top: 16px;

  &__main {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }

  // 右栏：内容超屏时自身滚动，滚动时吸在页面顶部
  &__side {
    position: sticky;
    top: 16px;
    display: flex;
    flex-direction: column;
    align-self: start;
    gap: 16px;
    // 吸顶位置实际在顶部固定栏下方约 36px（页面 padding 20 + top 16），再留 16px 底部空隙
    max-height: calc(100vh - var(--app-header-height, 84px) - 52px);
    padding-right: 2px;
    overflow-y: auto;

    // 卡片不参与压缩：右栏超屏时应整体内部滚动，而不是把卡片内容挤扁（卡片 overflow:hidden 会把最小高度撑不住）
    > .rule-card {
      flex-shrink: 0;
    }
  }
}

// 窗口 < 1200px 时两栏变单栏，右栏落到左栏下面（不再吸顶）
@media (max-width: 1200px) {
  .audit-workbench {
    grid-template-columns: minmax(0, 1fr);

    &__side {
      position: static;
      max-height: none;
      overflow: visible;
    }
  }
}

.audit-rule__form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

// 左栏 tab：标题作为小节导航；tab 里的卡片去掉外框，避免「tab + 卡片」双层容器看起来发闷
.rule-tabs {
  :deep(.el-tabs__header) {
    margin-bottom: 16px;
  }

  :deep(.el-tabs__item) {
    height: 42px;
    font-size: 14px;
  }

  // 内容区做成白色面板：页面背景是浅灰，白底卡片/表格才能和背景拉开层次
  :deep(.el-tabs__content) {
    overflow: visible;
    padding: 20px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
    background-color: var(--el-bg-color);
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

// ---- 保存卡（主操作） ----
.save-card {
  border-color: var(--el-color-primary-light-7);

  :deep(.el-card__header) {
    background-color: var(--el-color-primary-light-9);
    border-bottom-color: var(--el-color-primary-light-8);
  }

  .card-head__title {
    color: var(--el-color-primary);
  }

  &__primary {
    width: 100%;
    margin-top: 12px;
  }

  &__secondary {
    width: 100%;
    margin-top: 8px;
  }

  // 两个按钮纵向堆叠，去掉 Element Plus 相邻按钮的默认左边距
  :deep(.el-button + .el-button) {
    margin-left: 0;
  }

  &__hint {
    margin-top: 12px;
    font-size: 12px;
    line-height: 18px;
    color: var(--el-text-color-secondary);
  }
}

.field-line {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.dirty-tip {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
  padding: 6px 10px;
  border-radius: 6px;
  background-color: var(--el-color-warning-light-9);
  font-size: 12px;
  color: var(--el-color-warning);

  &__dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background-color: var(--el-color-warning);
  }
}

// ---- 当前生效版本 ----
.current-version {
  display: flex;
  align-items: center;
  gap: 8px;

  &__number {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 22px;
    font-weight: 600;
    line-height: 1;
    color: var(--el-text-color-primary);
  }
}

.meta-line {
  margin-top: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.current-card__view {
  width: 100%;
  margin-top: 14px;
}

// ---- AI 接入 ----
.ai-panel {
  &__row {
    display: flex;
    gap: 8px;
    margin-top: 10px;
    font-size: 13px;
  }

  &__label {
    flex: 0 0 36px;
    color: var(--el-text-color-secondary);
  }

  &__value {
    flex: 1;
    min-width: 0;
    color: var(--el-text-color-primary);
    overflow-wrap: anywhere;

    &--ellipsis {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  &__hint {
    margin-top: 10px;
    font-size: 12px;
    line-height: 18px;
    color: var(--el-text-color-secondary);

    code {
      padding: 1px 4px;
      border-radius: 3px;
      background-color: var(--el-fill-color);
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
  }
}

// ---- 试跑 ----
.preview-card {
  &__article {
    width: 100%;
  }

  &__source {
    display: flex;
    margin-top: 10px;
  }

  &__run {
    width: 100%;
    margin-top: 10px;
  }

  &__hint {
    margin-top: 8px;
    font-size: 12px;
    line-height: 18px;
    color: var(--el-text-color-secondary);

    code {
      padding: 1px 4px;
      border-radius: 3px;
      background-color: var(--el-fill-color);
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
  }

  &__result {
    margin-top: 12px;
  }

  &__foot {
    margin-top: 8px;
    font-size: 12px;
    color: var(--el-text-color-placeholder);
  }
}

.article-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;

  &__title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__author {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}

.empty-hint {
  padding: 6px 0;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
</style>
