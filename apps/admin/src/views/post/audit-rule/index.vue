<!-- 审核规则（内容管理 / 审核规则）：站长在这里维护 AI 辅助审核的审核标准与风险分类——保存一次生成一个新版本并立即生效，
     历史版本可查看、可恢复生效；顶部只读显示 AI 接入状态（连接参数在服务端环境变量里配置，这里不含密钥）；
     试跑：选一篇文章，用当前表单里（尚未保存的）规则跑一次 AI 分析并展示结论，不落库。
     AI 结论只是给审核人的参考，规则本身不决定文章是否通过。
     风险分类表格的行内校验走 el-form-item 的嵌套属性路径（categories.N.key），保存与试跑前整体校验 -->
<template>
  <div class="app-container audit-rule">
    <!-- 规则编辑：当前生效版本载入表单，改完保存为新版本 -->
    <el-card shadow="never">
      <template #header>
        <div class="card-header">
          <span>审核规则<el-tag v-if="current" class="version-tag" disable-transitions effect="light" size="small">v{{ current.version }} 生效中</el-tag></span>
          <!-- AI 接入状态只读：未启用时审核记录不经过 AI，不影响人工审核 -->
          <div v-if="runtime" class="ai-runtime">
            <span>AI 辅助审核</span>
            <el-tag :type="runtime.enabled ? 'success' : 'info'" disable-transitions effect="light" size="small">{{ runtime.enabled ? '已启用' : '未启用' }}</el-tag>
            <template v-if="runtime.enabled">
              <span>模型 {{ runtime.model }}</span>
              <span v-if="runtime.baseUrl" class="ai-runtime__url">{{ runtime.baseUrl }}</span>
            </template>
            <el-tooltip v-else content="服务端未配置 AI 接入参数（AI_AUDIT_API_KEY 等），审核记录不会经过 AI 分析" placement="top">
              <el-icon class="ai-runtime__tip"><QuestionFilled /></el-icon>
            </el-tooltip>
          </div>
        </div>
      </template>

      <el-form ref="formRef" v-loading="loading" v-no-enter label-width="90px" :model="form" :rules="rules">
        <el-form-item label="审核标准" prop="standards">
          <el-input
            v-model="form.standards"
            :autosize="{ minRows: 8, maxRows: 18 }"
            :disabled="!canEdit"
            :maxlength="5000"
            placeholder="用站长自己的话写明什么内容可以发布、什么不可以，AI 按它评估风险（只评估、不决定是否通过）"
            show-word-limit
            type="textarea"
          />
        </el-form-item>

        <el-form-item label="风险分类" prop="categories">
          <div class="category-table">
            <!-- 行内校验：每个单元格是一个 el-form-item，属性路径指向 form.categories[N].xxx -->
            <el-table :data="form.categories" size="small">
              <el-table-column label="分类标识" min-width="150">
                <template #default="{ row, $index }">
                  <el-form-item :prop="`categories.${$index}.key`" :rules="categoryRules.key" class="cell-item">
                    <el-input v-model.trim="row.key" :disabled="!canEdit" :maxlength="32" placeholder="如 spam" />
                  </el-form-item>
                </template>
              </el-table-column>
              <el-table-column label="名称" min-width="140">
                <template #default="{ row, $index }">
                  <el-form-item :prop="`categories.${$index}.name`" :rules="categoryRules.name" class="cell-item">
                    <el-input v-model.trim="row.name" :disabled="!canEdit" :maxlength="20" placeholder="如 垃圾广告" />
                  </el-form-item>
                </template>
              </el-table-column>
              <el-table-column label="级别" width="120">
                <template #default="{ row, $index }">
                  <el-form-item :prop="`categories.${$index}.level`" :rules="categoryRules.level" class="cell-item">
                    <el-select v-model="row.level" :disabled="!canEdit" style="width: 100%">
                      <el-option v-for="opt in AUDIT_LEVEL_OPTIONS" :key="opt.value" :label="opt.label" :value="opt.value" />
                    </el-select>
                  </el-form-item>
                </template>
              </el-table-column>
              <el-table-column label="判定说明" min-width="260">
                <template #default="{ row, $index }">
                  <el-form-item :prop="`categories.${$index}.description`" :rules="categoryRules.description" class="cell-item">
                    <el-input v-model.trim="row.description" :disabled="!canEdit" :maxlength="300" placeholder="什么情况算命中这一类" />
                  </el-form-item>
                </template>
              </el-table-column>
              <el-table-column v-if="canEdit" label="操作" width="80">
                <template #default="{ $index }">
                  <el-button :icon="Delete" link type="danger" @click="removeCategory($index)">删除</el-button>
                </template>
              </el-table-column>
            </el-table>
            <el-button v-if="canEdit" :icon="Plus" link type="primary" @click="addCategory">新增分类</el-button>
          </div>
        </el-form-item>

        <el-form-item label="版本说明" prop="note">
          <el-input v-model="form.note" :disabled="!canEdit" :maxlength="500" placeholder="说明这次改了什么（可选）" show-word-limit />
        </el-form-item>

        <el-form-item v-if="canEdit">
          <el-button :loading="saving" type="primary" @click="handleSave">保存并生效</el-button>
          <el-button :disabled="loading || saving" @click="resetForm">放弃修改</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 试跑：用表单里（未保存）的规则分析一篇文章；选文章需要文章列表权限，没有权限时只作说明 -->
    <el-card v-if="canEdit" shadow="never">
      <template #header><span>试跑</span></template>
      <div v-if="canListArticle" class="preview-bar">
        <el-select
          v-model="articleId"
          :loading="articleSearching"
          :remote-method="searchArticles"
          filterable
          placeholder="输入标题搜索文章"
          remote
          style="width: 420px"
        >
          <el-option v-for="item in articleOptions" :key="item.id" :label="item.title" :value="item.id">
            <span class="article-option__title">{{ item.title }}</span>
            <span class="article-option__author">{{ item.userInfo?.nickName || '' }}</span>
          </el-option>
        </el-select>
        <el-button :disabled="!runtime?.enabled" :loading="previewing" type="primary" @click="handlePreview">开始试跑</el-button>
        <span class="preview-bar__hint">用上方表单里当前的规则（未保存也能试跑）分析所选文章，结果不落库；AI 返回前请稍候。</span>
      </div>
      <span v-else class="preview-bar__hint">试跑需要文章列表权限（post:article:list）才能选择文章。</span>
      <audit-ai-card v-if="previewStatus" :ai-enabled="runtime?.enabled" :ai-error="previewError" :ai-status="previewStatus" :categories="form.categories" :verdict="previewVerdict" class="preview-result" />
    </el-card>

    <!-- 版本历史 -->
    <el-card shadow="never">
      <template #header><span>版本历史</span></template>
      <el-table v-loading="loading" :data="versions">
        <el-table-column label="版本" width="130">
          <template #default="{ row }">
            <span>v{{ row.version }}</span>
            <el-tag v-if="row.isActive === '1'" disable-transitions effect="light" size="small" type="success">生效中</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="版本说明" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">{{ row.note || '—' }}</template>
        </el-table-column>
        <el-table-column label="风险分类" width="100">
          <template #default="{ row }">{{ row.categories?.length ?? 0 }} 个</template>
        </el-table-column>
        <el-table-column label="创建者" prop="createBy" show-overflow-tooltip width="130" />
        <el-table-column label="创建时间" width="170">
          <template #default="{ row }">{{ formatTime(row.createTime) }}</template>
        </el-table-column>
        <el-table-column class-name="small-padding" label="操作" width="160">
          <template #default="{ row }">
            <!-- 查看当前生效版本不需要请求；看历史版本需要 post:auditRule:query -->
            <el-button v-if="canQueryRule || row.id === current?.id" :icon="View" link type="primary" @click="handleView(row)">查看</el-button>
            <el-button v-if="row.isActive !== '1'" v-hasPermi="['post:auditRule:edit']" :icon="RefreshLeft" link type="primary" @click="handleActivate(row)">恢复生效</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <!-- 版本详情（只读） -->
    <el-dialog v-loading="viewLoading" :title="viewTitle" append-to-body width="760px" v-model="viewOpen">
      <template v-if="viewRule">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="状态">{{ viewRule.isActive === '1' ? '生效中' : '历史版本' }}</el-descriptions-item>
          <el-descriptions-item label="创建时间">{{ formatTime(viewRule.createTime) }}</el-descriptions-item>
          <el-descriptions-item :span="2" label="版本说明">{{ viewRule.note || '—' }}</el-descriptions-item>
          <el-descriptions-item :span="2" label="审核标准">
            <div class="rule-standards">{{ viewRule.standards }}</div>
          </el-descriptions-item>
        </el-descriptions>
        <div class="sub-title">风险分类</div>
        <el-table :data="viewRule.categories" border size="small">
          <el-table-column label="分类标识" prop="key" width="150" />
          <el-table-column label="名称" prop="name" width="150" />
          <el-table-column label="级别" width="80">
            <template #default="{ row }">{{ levelLabel(row.level) }}</template>
          </el-table-column>
          <el-table-column label="判定说明" min-width="260" prop="description" />
        </el-table>
      </template>
      <template #footer>
        <el-button @click="viewOpen = false">关 闭</el-button>
        <el-button v-if="viewRule && viewRule.isActive !== '1'" v-hasPermi="['post:auditRule:edit']" :loading="activating === viewRule?.id" type="primary" @click="handleActivate(viewRule)">
          恢复此版本生效
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup name="Audit-rule">
import { Delete, Plus, QuestionFilled, RefreshLeft, View } from '@element-plus/icons-vue';
import { AuditAiStatusEnum } from '@nest-article/shared';

import { listArticle } from '@/api/post/article';
import { activateAuditRule, getCurrentAuditRule, getAuditRule, listAuditRule, previewAuditRule, saveAuditRule } from '@/api/post/audit-rule';
import { formatTime } from '@/utils/format';
import { checkPermi } from '@/utils/permission';
import AuditAiCard from '@/views/post/article/components/AuditAiCard.vue';
import { AUDIT_LEVEL_OPTIONS, levelLabel } from '@/views/post/article/components/auditOptions';

// 保存 / 恢复 / 试跑需 post:auditRule:edit；按 id 查看某个历史版本需 post:auditRule:query；试跑要选文章，另需文章列表权限
const canEdit = checkPermi(['post:auditRule:edit']);
const canQueryRule = checkPermi(['post:auditRule:query']);
const canListArticle = checkPermi(['post:article:list']);

// ---------- 规则表单（载入当前生效版本，保存即生成新版本） ----------
const formRef = ref(null);
const form = reactive({ standards: '', categories: [], note: '' });
// 当前生效规则（从未配置过时为 null）与 AI 接入状态
const current = ref(null);
const runtime = ref(null);
const loading = ref(false);
const saving = ref(false);

// 分类标识在规则内唯一：改了某行后，另一处同名的行要等保存时整体校验才会一起提示
const validateKeyUnique = (rule, value, callback) => {
  const key = String(value ?? '').trim();
  const duplicated = key && form.categories.filter((item) => String(item.key ?? '').trim() === key).length > 1;
  callback(duplicated ? new Error('分类标识与其它分类重复') : undefined);
};

const validateCategories = (rule, value, callback) => {
  callback(value?.length ? undefined : new Error('至少保留一个风险分类'));
};

// 字段限制与 server 的 SaveAuditRuleDto 保持一致
const rules = {
  standards: [
    { required: true, whitespace: true, message: '请输入审核标准', trigger: 'blur' },
    { max: 5000, message: '审核标准最多 5000 字', trigger: 'blur' }
  ],
  categories: [{ validator: validateCategories, trigger: 'change' }],
  note: [{ max: 500, message: '版本说明最多 500 字', trigger: 'blur' }]
};

const categoryRules = {
  key: [
    { required: true, whitespace: true, message: '请输入分类标识', trigger: 'blur' },
    { pattern: /^[a-z][a-z0-9_]{0,31}$/, message: '小写字母开头，只能含小写字母、数字、下划线，最长 32 位', trigger: 'blur' },
    { validator: validateKeyUnique, trigger: 'blur' }
  ],
  name: [
    { required: true, whitespace: true, message: '请输入分类名称', trigger: 'blur' },
    { max: 20, message: '分类名称最多 20 个字', trigger: 'blur' }
  ],
  level: [{ required: true, message: '请选择级别', trigger: 'change' }],
  description: [
    { required: true, whitespace: true, message: '请输入判定说明', trigger: 'blur' },
    { max: 300, message: '判定说明最多 300 个字', trigger: 'blur' }
  ]
};

const fillForm = (rule) => {
  form.standards = rule?.standards || '';
  form.categories = (rule?.categories || []).map((item) => ({ key: item.key || '', name: item.name || '', level: item.level || 'medium', description: item.description || '' }));
  form.note = '';
  // 载入后清掉上一轮留下的校验提示（等表格单元格里的 el-form-item 重新挂载）
  nextTick(() => formRef.value?.clearValidate());
};

const addCategory = () => {
  form.categories.push({ key: '', name: '', level: 'medium', description: '' });
  // 行的下标变了：清掉错位的校验提示
  nextTick(() => formRef.value?.clearValidate());
};

const removeCategory = (index) => {
  form.categories.splice(index, 1);
  nextTick(() => formRef.value?.clearValidate());
};

// 提交 / 试跑的规则载荷：去首尾空格；版本说明留空时不传
const buildPayload = () => ({
  standards: form.standards.trim(),
  categories: form.categories.map((item) => ({ key: item.key.trim(), name: item.name.trim(), level: item.level, description: item.description.trim() })),
  note: form.note.trim() || undefined
});

const validateForm = async () => {
  const valid = await formRef.value.validate().catch(() => false);
  if (!valid) ElMessage.warning('请先修正规则表单里标出的问题');
  return valid;
};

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

const resetForm = () => {
  fillForm(current.value);
};

const handleSave = async () => {
  if (!(await validateForm())) return;
  try {
    await ElMessageBox.confirm('保存会生成一个新版本并立即生效，之后的 AI 审核按新规则执行。确认保存？', '保存规则', {
      confirmButtonText: '保存并生效',
      cancelButtonText: '取消',
      type: 'warning'
    });
  } catch {
    return;
  }
  saving.value = true;
  try {
    const res = await saveAuditRule(buildPayload());
    ElMessage.success(`已保存为版本 v${res.data?.version ?? ''} 并生效`);
    await loadAll();
  } catch {
    /* 失败由请求层统一弹出，保留表单现场 */
  } finally {
    saving.value = false;
  }
};

// ---------- 版本历史 ----------
const versions = ref([]);
const viewOpen = ref(false);
const viewLoading = ref(false);
const viewRule = ref(null);
const viewTitle = computed(() => (viewRule.value ? `规则版本 v${viewRule.value.version}` : '规则版本'));
// 正在查看的版本 id：连点两个版本时丢弃先发后到的响应
const viewingId = ref(null);
const activating = ref(null);

const handleView = async (row) => {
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
    await ElMessageBox.confirm(`确认恢复版本 v${row.version} 生效？之后的 AI 审核按该版本执行，编辑区会载入它，未保存的修改将丢弃。`, '恢复版本', {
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
    await loadAll();
  } catch {
    /* 失败由请求层统一弹出 */
  } finally {
    activating.value = null;
  }
};

// ---------- 试跑 ----------
const articleId = ref(undefined);
const articleOptions = ref([]);
const articleSearching = ref(false);
const previewing = ref(false);
// 试跑进度映射到审核记录的 AI 分析状态：分析中 / 已完成 / 分析失败（复用 AuditAiCard 展示）
const previewStatus = ref(undefined);
const previewVerdict = ref(null);
const previewError = ref('');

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
  if (!(await validateForm())) return;
  previewing.value = true;
  previewStatus.value = AuditAiStatusEnum.RUNNING;
  previewVerdict.value = null;
  previewError.value = '';
  try {
    const res = await previewAuditRule({ articleId: articleId.value, ...buildPayload() });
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
.audit-rule {
  // 三张卡片纵向堆叠，超出视口时随页面滚动
  > .el-card {
    margin-bottom: 16px;
  }
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.version-tag {
  margin-left: 8px;
}

.ai-runtime {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 13px;
  color: var(--el-text-color-secondary);

  &__url {
    color: var(--el-text-color-placeholder);
  }

  &__tip {
    color: var(--el-text-color-secondary);
    cursor: help;
  }
}

// 风险分类表格：占满表单项内容区
.category-table {
  width: 100%;
}

// 单元格内的校验项：不留表单项的底部间距，错误文案改为占位文档流（默认绝对定位会盖住下一行）
.cell-item {
  margin-bottom: 0;

  :deep(.el-form-item__error) {
    position: static;
    padding: 2px 0 3px;
  }
}

.preview-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;

  &__hint {
    font-size: 13px;
    color: var(--el-text-color-secondary);
  }
}

.preview-result {
  max-width: 760px;
}

// 下拉选项：标题靠左、作者靠右
.article-option__title {
  float: left;
}

.article-option__author {
  float: right;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.rule-standards {
  white-space: pre-wrap;
  line-height: 22px;
}

.sub-title {
  margin: 16px 0 8px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
</style>
