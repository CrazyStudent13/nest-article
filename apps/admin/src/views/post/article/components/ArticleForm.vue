<template>
  <el-drawer v-model="open" :title="title" size="50%">
    <template #header>
      <div style="display: flex; align-items: center; gap: 12px">
        <span>{{ title }}</span>
        <el-button v-if="formData.id || formData.articleId" type="primary" :icon="Edit" @click="handleOpenEditor">在编辑器中打开</el-button>
        <el-button v-if="formData.id || formData.articleId" :icon="View" @click="handlePreview">预览</el-button>
      </div>
    </template>
    <!-- 收敛为元数据快速编辑：正文统一在编辑器页 editor.vue 维护（唯一内容编辑链路） -->
    <el-form ref="formRef" v-no-enter label-width="120px" :model="formData" :rules="formRules">
      <el-row :gutter="20">
        <el-col :span="12">
          <el-form-item label="文章标题" prop="title">
            <el-input v-model="formData.title" clearable maxlength="100" placeholder="请输入文章标题" show-word-limit @blur="handleTitleBlur" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="所属专栏" prop="subjectId">
            <el-select v-model="formData.subjectId" clearable placeholder="请选择专栏" style="width: 100%">
              <el-option v-for="item in subjectList" :key="item.id" :label="item.title" :value="item.id" />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <el-form-item label="关联游戏" prop="gameId">
        <el-select v-model="formData.gameId" clearable filterable placeholder="可不关联" style="width: 100%">
          <el-option v-for="item in gameList" :key="item.id" :label="item.name" :value="item.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="文章简介" prop="desc">
        <el-input v-model="formData.desc" maxlength="500" placeholder="请输入文章简介" :autosize="{ minRows: 5, maxRows: 8 }" :show-word-limit="true" type="textarea" @blur="handleDescBlur" />
      </el-form-item>
      <el-form-item label="封面图片" prop="cover">
        <ImageUploadCover v-model="formData.cover" path="article" :max-size="5" :before-upload-check="validateBeforeUpload" width="400px" aspect-ratio="16 / 9" />
      </el-form-item>
      <el-form-item label="作者">
        <span class="author-display">{{ authorDisplay }}</span>
      </el-form-item>
      <el-row :gutter="20">
        <el-col :span="12">
          <el-form-item label="文章类型" prop="source">
            <el-select v-model="formData.source" clearable placeholder="请选择文章类型" style="width: 100%">
              <el-option v-for="dict in post_article_source" :key="dict.value" :label="dict.label" :value="dict.value" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="排序" prop="sort">
            <el-input-number v-model="formData.sort" :min="0" controls-position="right" placeholder="请输入排序" style="width: 100%" />
          </el-form-item>
        </el-col>
      </el-row>
      <!-- 状态（2026-12 文章审核上线后收敛）：发布状态只开放「已发布 / 已下架」——具备发布权限的角色（管理员/编辑）
           可在抽屉内直接上下架，草稿 / 待发布的文章要公开须经审核队列通过（或在这里选「已发布」直接发布），
           服务端 update 按权限串把关（无权限传了也会被剥离），改「已发布」时服务端补落发布时间；
           审核结论只随审核记录流转，这里只读展示最新结论，不再提交 auditStatus -->
      <el-row :gutter="20">
        <el-col v-hasPermi="['post:article:publish']" :span="12">
          <el-form-item label="发布状态" prop="publishStatus">
            <el-select v-model="formData.publishStatus" clearable placeholder="请选择发布状态" style="width: 100%">
              <el-option v-for="dict in publishStatusOptions" :key="dict.value" :label="dict.label" :value="dict.value" />
            </el-select>
            <!-- 文章当前是草稿 / 待发布：不在下拉可选项内，下拉留空并说明，不动下拉则不提交该字段 -->
            <span v-if="currentPublishStatus && !PUBLISH_STATUS_EDITABLE.includes(currentPublishStatus)" class="status-hint">当前为「{{ getDictLabel('post_article_publish_status', currentPublishStatus) }}」，选择状态后保存才会变更</span>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="审核状态">
            <dict-tag type="post_article_audit_status" :value="formData.auditStatus" />
          </el-form-item>
        </el-col>
      </el-row>
    </el-form>
    <template #footer>
      <div class="dialog-footer">
        <el-button @click="handleCancel">取 消</el-button>
        <el-button type="primary" @click="handleSubmit">确 定</el-button>
      </div>
    </template>
  </el-drawer>
</template>

<script setup name="ArticleForm">
import { Edit, View } from '@element-plus/icons-vue';
import { PublishStatusEnum } from '@nest-article/shared';
import { useRouter } from 'vue-router';

import { addArticle, updateArticle } from '@/api/post/article';
import ImageUploadCover from '@/components/ImageUploadCover/index.vue';
import { useDict } from '@/composables/common/useDict';

const router = useRouter();

const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false
  },
  title: {
    type: String,
    default: ''
  },
  initialData: {
    type: Object,
    default: () => ({})
  },
  subjectList: {
    type: Array,
    default: () => []
  },
  gameList: {
    type: Array,
    default: () => []
  }
});

const emit = defineEmits(['update:modelValue', 'success', 'preview']);

const { post_article_source, post_article_publish_status, getDictLabel } = useDict('post_article_source', 'post_article_publish_status');

// 发布状态下拉只开放「已发布 / 已下架」：草稿 / 待发布不在可选项内（发布须经审核队列通过，或由有发布权限的角色直接选「已发布」）
const PUBLISH_STATUS_EDITABLE = [PublishStatusEnum.PUBLISHED, PublishStatusEnum.OFFLINE];
const publishStatusOptions = computed(() => post_article_publish_status.value.filter((dict) => PUBLISH_STATUS_EDITABLE.includes(dict.value)));
// 文章当前的发布状态（详情回填的原值）：草稿 / 待发布时下拉留空，只在旁边说明
const currentPublishStatus = ref(undefined);

const formRef = ref(null);
const open = ref(false);
const formData = reactive({
  id: undefined,
  articleId: undefined,
  title: undefined,
  subjectId: undefined,
  gameId: undefined,
  desc: undefined,
  cover: undefined,
  author: undefined,
  source: undefined,
  publishStatus: undefined,
  auditStatus: undefined,
  scheduledPublishTime: undefined,
  sort: 0,
  userInfo: undefined
});

// 服务端不可写字段（create 服务端写死、update 按权限校验）：计数由点赞/评论事务维护，
// publishTime 由服务端按发布状态落值——详情回填时剔除，payload 不携带；
// publishStatus 仅开放「已发布 / 已下架」（见 PUBLISH_STATUS_EDITABLE），无权限传了服务端也会剥离；
// auditStatus 仍在 formData 里但只用于只读展示，提交时剔除（见 handleSubmit）
const READONLY_FIELDS = ['publishTime', 'likeNum', 'readNum', 'commentNum'];
// 正文不经抽屉回传：抽屉只做元数据快速编辑，正文统一在编辑器页 editor.vue 维护。
// payload 不带 content 时服务端 repo.update 跳过 undefined 字段、原正文不受影响；
// 同时避免列表详情快照把编辑器里的最新正文覆盖回旧值
const DRAWER_SKIP_FIELDS = [...READONLY_FIELDS, 'content'];
const mergeFormData = (data) => {
  const filtered = { ...data };
  DRAWER_SKIP_FIELDS.forEach((key) => delete filtered[key]);
  // 未关联游戏（gameId=0）归一为空，避免下拉框把 0 当选中值直接显示
  filtered.gameId = filtered.gameId || undefined;
  // 文章当前是草稿 / 待发布：下拉里没有对应选项，回填成空（不动下拉则不提交该字段）
  currentPublishStatus.value = filtered.publishStatus;
  if (!PUBLISH_STATUS_EDITABLE.includes(filtered.publishStatus)) filtered.publishStatus = undefined;
  Object.assign(formData, filtered);
};

const formRules = {
  title: [{ required: true, message: '文章标题不能为空', trigger: 'blur' }],
  subjectId: [{ required: true, message: '所属专栏不能为空', trigger: 'change' }],
  desc: [{ required: true, message: '文章简介不能为空', trigger: 'blur' }]
};

// 监听 modelValue 变化
watch(
  () => props.modelValue,
  (val) => {
    open.value = val;
    if (val && props.initialData && Object.keys(props.initialData).length > 0) {
      // 如果有初始数据，则填充表单
      // 确保 id 和 articleId 字段都正确设置（兼容两种字段名）
      const data = { ...props.initialData };
      // 如果后端返回的是 id，则同步到 articleId
      if (!data.articleId && data.id) {
        data.articleId = data.id;
      }
      // 如果后端返回的是 articleId，则同步到 id
      if (!data.id && data.articleId) {
        data.id = data.articleId;
      }
      mergeFormData(data);
    } else if (val) {
      // 否则重置表单
      resetForm();
    }
  }
);

// 监听 open 变化
watch(open, (val) => {
  emit('update:modelValue', val);
});

// 重置表单
const resetForm = () => {
  currentPublishStatus.value = undefined;
  Object.assign(formData, {
    id: undefined,
    articleId: undefined,
    title: undefined,
    subjectId: undefined,
    gameId: undefined,
    desc: undefined,
    cover: undefined,
    author: undefined,
    source: undefined,
    publishStatus: undefined,
    auditStatus: undefined,
    scheduledPublishTime: undefined,
    sort: 0
  });
  if (formRef.value) {
    formRef.value.resetFields();
  }
};

// 取消操作
const handleCancel = () => {
  open.value = false;
  resetForm();
};

// 提交表单
const handleSubmit = () => {
  if (formRef.value) {
    formRef.value.validate((valid) => {
      if (valid) {
        const submitData = { ...formData };
        // 审核结论只随审核记录流转：auditStatus 只用于只读展示，不进请求（server 更新 DTO 已移除该字段）
        delete submitData.auditStatus;
        // 游戏关联清空时显式传 0：undefined 会被 JSON 序列化丢弃，服务端 update 跳过该列导致旧关联残留
        submitData.gameId = submitData.gameId ? Number(submitData.gameId) : 0;
        // 确保 id 和 articleId 字段同步
        if (submitData.articleId && !submitData.id) {
          submitData.id = submitData.articleId;
        }
        if (submitData.id && !submitData.articleId) {
          submitData.articleId = submitData.id;
        }
        // 判断是新增还是修改：只要有 id 或 articleId 就认为是修改
        const articleId = submitData.id || submitData.articleId;
        if (articleId != undefined) {
          updateArticle(submitData).then((res) => {
            ElMessage.success('修改成功');
            open.value = false;
            resetForm();
            emit('success');
          });
        } else {
          addArticle(submitData).then((res) => {
            ElMessage.success('新增成功');
            open.value = false;
            resetForm();
            emit('success');
          });
        }
      }
    });
  }
};

// 输入框失去焦点处理
const handleTitleBlur = () => {
  formData.title = formData.title.trim();
};

const handleDescBlur = () => {
  formData.desc = formData.desc.trim();
};

// 作者显示名称：userName-nickName
const authorDisplay = computed(() => {
  const info = formData.userInfo;
  if (info && info.userName && info.nickName) {
    return `${info.userName}-${info.nickName}`;
  }
  return '未知';
});

// 上传前验证：必须填写标题和简介
const validateBeforeUpload = () => {
  if (!formData.title || !formData.title.trim()) {
    ElMessage.warning('请先填写文章标题');
    return false;
  }
  if (!formData.desc || !formData.desc.trim()) {
    ElMessage.warning('请先填写文章简介');
    return false;
  }
  return true;
};

// 暴露方法给父组件
defineExpose({
  resetForm,
  setFormData: (data) => {
    mergeFormData(data);
  }
});

// 预览：当前表单值 + 打开抽屉时加载的正文（正文不在抽屉内维护，避免旧快照覆盖编辑器改动）
const handlePreview = () => {
  emit('preview', {
    ...formData,
    content: props.initialData?.content || '',
    publishTime: props.initialData?.publishTime || ''
  });
};

// 打开编辑器页面
const handleOpenEditor = () => {
  const articleId = formData.id || formData.articleId;

  if (!articleId) {
    ElMessage.warning('请先保存文章后再使用编辑器');
    return;
  }

  // 在新窗口打开编辑器页面
  const routeUrl = router.resolve({
    path: '/post/article-editor',
    query: { id: articleId }
  });
  window.open(routeUrl.href, '_blank');
};
</script>

<style lang="scss" scoped>
.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
}

.author-display {
  line-height: 32px;
  font-size: 14px;
  color: var(--el-text-color-regular);
}

// 发布状态下拉下方的说明（文章当前是草稿 / 待发布）
.status-hint {
  display: block;
  width: 100%;
  line-height: 20px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
