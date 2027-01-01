<template>
  <div class="article-editor-container">
    <!-- 顶部标题栏 -->
    <div class="editor-header">
      <!-- 文章类型：字典 post_article_source（原创/转载/翻译/整理），与前台写作一致放在标题左侧 -->
      <el-select v-model="articleData.source" class="type-select" placeholder="文章类型">
        <el-option v-for="dict in post_article_source" :key="dict.value" :label="dict.label" :value="dict.value" />
      </el-select>
      <el-input v-model="title" class="title-input" placeholder="输入文章标题..." @input="handleTitleInput" />
      <div class="header-actions">
        <span class="auto-save-tip">{{ isEdit ? '编辑模式' : '新建文章' }}</span>
        <el-button :disabled="!title.trim() && !content.trim()" @click="openPreview">预览</el-button>
        <el-button @click="handleSaveDraft" :loading="loading">存草稿</el-button>
        <el-button type="primary" @click="handlePublish" :loading="loading">发布</el-button>
      </div>
    </div>

    <!-- 主内容区 -->
    <div class="editor-main">
      <!-- 左侧编辑器（共享 MarkdownEditor：与前台写作同一编辑体验，预览渲染与前台文章页同源） -->
      <div class="editor-content" v-loading="loading">
        <MarkdownEditor v-model="content" height="100%" :upload-image="handleUploadImage" @markdown-import="handleMarkdownImport" />
      </div>

      <!-- 右侧属性面板 -->
      <div class="editor-sidebar" :class="{ collapsed: sidebarCollapsed }">
        <div class="sidebar-header">
          <span>文章属性</span>
          <el-button class="collapse-btn" :icon="sidebarCollapsed ? Expand : Fold" circle size="small" @click="toggleSidebar" />
        </div>
        <div class="sidebar-body">
          <el-form label-width="80px" size="small" class="sidebar-form">
            <el-form-item label="所属专栏">
              <el-select v-model="articleData.subjectId" clearable placeholder="请选择专栏" style="width: 100%">
                <el-option v-for="item in subjectList" :key="item.id" :label="item.title" :value="item.id" />
              </el-select>
            </el-form-item>

            <el-form-item label="关联游戏">
              <el-select v-model="articleData.gameId" clearable filterable placeholder="可不关联" style="width: 100%">
                <el-option v-for="item in gameList" :key="item.id" :label="item.name" :value="item.id" />
              </el-select>
            </el-form-item>

            <el-form-item label="文章简介">
              <el-input v-model="articleData.desc" type="textarea" :rows="4" placeholder="请输入文章简介" maxlength="500" show-word-limit />
            </el-form-item>

            <el-form-item label="封面图片">
              <ImageUploadCover v-model="articleData.cover" path="article" :max-size="5" width="100%" aspect-ratio="16 / 9" />
            </el-form-item>

            <!-- 定时发布只走会员审核链路（随审核记录冻结）；管理端直发定时为二期，服务端剥离该字段，不放死控件 -->

            <el-form-item label="排序">
              <el-input-number v-model="articleData.sort" :min="0" controls-position="right" style="width: 100%" />
            </el-form-item>

            <!-- 发布状态只读展示：状态流转由「存草稿/发布」按钮驱动，prepareSaveData 按入口覆盖状态值；
                 原 radio 值/标签错位（'1' 实为待发布）且选中值被保存逻辑覆盖，是会误导操作的死控件 -->
            <el-form-item label="发布状态">
              <dict-tag type="post_article_publish_status" :value="articleData.publishStatus" />
            </el-form-item>

            <!-- 审核状态只读展示：正式审核链路走 /audit 端点（带审核人/时间/备注，列表页 ArticleForm 抽屉维护）；
                 原 radio '0/1/2' 与 AuditStatusEnum（1 审核中 2 通过 3 拒绝）错位，且 auditStatus 会随保存提交，
                 误点「已拒绝」（实为 '2'=审核通过）会直接改掉审核状态 -->
            <el-form-item label="审核状态">
              <dict-tag type="post_article_audit_status" :value="articleData.auditStatus" />
            </el-form-item>
          </el-form>
        </div>
      </div>

      <!-- 收起状态的浮动按钮 -->
      <div v-if="sidebarCollapsed" class="sidebar-toggle-float" @click="toggleSidebar">
        <el-icon :size="20"><Expand /></el-icon>
      </div>
    </div>

    <!-- 发布前预览：与前台写作共用 ArticlePreview（版式/作者卡/目录/渲染/ESC/锁滚动一致） -->
    <ArticlePreview
      v-model:open="previewOpen"
      :title="title"
      :content="content"
      :cover-url="previewCoverUrl"
      :author-name="previewAuthorName"
      :author-avatar="previewAuthorAvatar"
      :author-stats="previewStats"
      :publish-time="previewPublishTime"
      :subject-title="previewSubjectTitle"
    />
  </div>
</template>

<script setup name="ArticleEditor">
import { Expand, Fold } from '@element-plus/icons-vue';
import { ArticlePreview, MarkdownEditor } from '@nest-article/editor';
import '@nest-article/editor/style.css';
// 预览区 markdown-body 样式与前台文章页同源（组件包不重复打包渲染样式，由宿主引入）
import '@nest-article/markdown/style.css';
import { UPLOAD_TIMEOUT_MS } from '@nest-article/shared';
import { formatDateTime } from '@nest-article/utils';

import ImageUploadCover from '@/components/ImageUploadCover/index.vue';
import { uploadCommonImage } from '@/composables/common/useImageUpload';
import request from '@/composables/common/useRequest';
import { useArticleEditor } from '@/composables/post/useArticleEditor';
import useUserStore from '@/store/modules/user';
import { getImageUrl } from '@/utils/image';

// 使用组合函数
const { title, content, loading, isEdit, subjectList, gameList, sidebarCollapsed, articleData, handleTitleInput, toggleSidebar, handleSaveDraft, handlePublish } = useArticleEditor();

// 顶栏文章类型下拉：字典走 useDict（useArticleEditor 不提供该字典，之前模板取到 undefined 导致「无数据」）
const { post_article_source } = useDict('post_article_source');

// ---------- 发布前预览（版式/渲染/ESC/锁滚动在共享 ArticlePreview 内，本页只备展示数据） ----------
const userStore = useUserStore();
const previewOpen = ref(false);
const previewSubjectTitle = computed(() => {
  const subjectId = Number(articleData.subjectId) || 0;
  if (!subjectId) return '未归类';
  return subjectList.value.find((item) => item.id === subjectId)?.title || `专栏 #${subjectId}`;
});
const previewAuthorName = computed(() => articleData.userInfo?.nickName || articleData.author || userStore.name || '佚名');
const previewAuthorAvatar = computed(() => getImageUrl(articleData.userInfo?.avatar || ''));
const previewCoverUrl = computed(() => getImageUrl(articleData.cover || ''));
const previewPublishTime = computed(() => formatDateTime(articleData.publishTime, 'YYYY-MM-DD HH:mm'));
const previewStats = ref(null);

// 与前台作者卡同口径：guest 文章列表按 userId 过滤，total 即文章数，readNum/likeNum 求和
// isToken: false 保持匿名公开口径——带 token 会触发服务端「本人视角」把已下架文章计入统计，
// 预览就不再等于读者所见（前台 editor/new.vue 用 apiFetch 的 anonymous 选项处理同一问题）
const loadPreviewStats = async (userId) => {
  try {
    const res = await request({
      url: '/post/article/guest/list',
      method: 'get',
      params: { userId, pageNum: 1, pageSize: 100 },
      isToken: false
    });
    const list = res?.data?.list || [];
    previewStats.value = {
      total: res?.data?.total || 0,
      reads: list.reduce((sum, item) => sum + (item.readNum || 0), 0),
      likes: list.reduce((sum, item) => sum + (item.likeNum || 0), 0)
    };
  } catch {
    previewStats.value = null;
  }
};

const openPreview = () => {
  previewOpen.value = true;
  previewStats.value = null;
  if (articleData.userId) {
    void loadPreviewStats(Number(articleData.userId));
  }
};

// 拖入 .md：正文已由共享编辑器按光标插入（front matter 已剥离），这里只用其 title 回填空标题
const handleMarkdownImport = ({ title: importedTitle, fileName }) => {
  if (importedTitle && !title.value.trim()) {
    title.value = importedTitle.slice(0, 100);
    ElMessage.success(`已导入 ${fileName}，并从文件解析标题`);
    return;
  }
  ElMessage.success(`已导入 ${fileName}`);
};

// 与共享编辑器对接的图片上传回调：走统一上传端点回填 URL（对齐 ImageUploadCover / 原 MdEditor 封装的链路）
// 大小上限与服务端对齐（apps/server app.file.maxSize / UPLOAD_MAX_SIZE_MB，均为 10MB）
const MAX_IMG_SIZE_MB = 10;

const handleUploadImage = async (file) => {
  if (!file.type.startsWith('image/')) {
    ElMessage.error('仅支持上传图片文件');
    throw new Error('invalid-image');
  }
  if (file.size > MAX_IMG_SIZE_MB * 1024 * 1024) {
    ElMessage.error(`图片大小不能超过 ${MAX_IMG_SIZE_MB}MB`);
    throw new Error('oversize-image');
  }
  // 统一上传：压缩编码（WebP q0.9 + 1600px 上限，失败回落原图不阻塞）+ common/upload；
  // 失败信封由 useRequest 拦截器统一 message 提示，这里把失败抛回组件，保证不往正文插入残缺内容
  // 超时走共享常量（与 useImageUpload 默认值同源，避免字面量两处维护）
  const url = await uploadCommonImage(file, { timeout: UPLOAD_TIMEOUT_MS });
  if (!url) {
    ElMessage.error('上传失败：未获取到图片地址');
    throw new Error('upload-empty');
  }
  return url;
};

// Ctrl/Cmd+S 快捷键存草稿（对齐桌面编辑器习惯，走"存草稿"按钮同一条防抖保存链路）
const handleSaveShortcut = (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    handleSaveDraft();
  }
};

onMounted(() => {
  document.addEventListener('keydown', handleSaveShortcut);
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleSaveShortcut);
});
</script>

<style lang="scss" scoped>
.article-editor-container {
  width: 100%;
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;

  .editor-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 20px;
    background-color: #ffffff;
    border-bottom: 1px solid #e8e8e8;
    gap: 16px;
    flex-shrink: 0;

    .title-input {
      flex: 1;

      :deep(.el-input__wrapper) {
        box-shadow: none !important;
        border: none !important;
        padding: 0 !important;
      }

      :deep(.el-input__inner) {
        font-size: 20px;
        font-weight: 500;
        color: #303133;

        &::placeholder {
          color: #c0c4cc;
        }
      }
    }

    // 标题左侧的文章类型下拉（字典驱动，窄屏也保留）
    .type-select {
      flex-shrink: 0;
      width: 112px;
    }

    .header-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;

      .auto-save-tip {
        font-size: 13px;
        color: #909399;
        white-space: nowrap;
      }
    }
  }

  .editor-main {
    flex: 1;
    display: flex;
    overflow: hidden;
    position: relative;

    .editor-content {
      flex: 1;
      overflow: hidden;
      border-right: 1px solid #e8e8e8;
      transition: all 0.3s ease;
    }

    .editor-sidebar {
      width: 360px;
      background-color: #ffffff;
      overflow-y: auto;
      flex-shrink: 0;
      transition: all 0.3s ease;
      position: relative;

      &.collapsed {
        width: 0;
        overflow: hidden;
        border: none;

        .sidebar-header {
          opacity: 0;
        }

        .sidebar-body {
          opacity: 0;
        }
      }

      .sidebar-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 16px 20px;
        font-size: 15px;
        font-weight: 600;
        color: #303133;
        border-bottom: 1px solid #e8e8e8;

        .collapse-btn {
          &:hover {
            color: #409eff;
          }
        }
      }

      .sidebar-body {
        transition: opacity 0.3s ease;
      }

      .sidebar-form {
        padding: 20px;

        :deep(.el-form-item) {
          margin-bottom: 20px;
        }
      }
    }

    .sidebar-toggle-float {
      position: absolute;
      right: 10px;
      top: 50%;
      transform: translateY(-50%);
      width: 36px;
      height: 60px;
      background-color: #ffffff;
      border: 1px solid #e8e8e8;
      border-radius: 8px 0 0 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      color: #409eff;
      transition: all 0.3s ease;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
      z-index: 10;

      &:hover {
        background-color: #409eff;
        color: #ffffff;
        box-shadow: 0 2px 12px rgba(64, 158, 255, 0.3);
      }
    }
  }
}
</style>
