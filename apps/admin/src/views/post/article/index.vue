<template>
  <div class="app-container article">
    <el-card class="article-subject fill-card" shadow="never">
      <div class="article-subject-header">
        <el-input v-model="subject.query.title" class="search-input" placeholder="请输入专栏名称筛选" clearable @keyup.enter="subject.handleSearch" @blur="subject.handleSearchBlur" />
      </div>

      <div class="article-subject-body">
        <el-scrollbar height="100%" @scroll="subject.handleScroll">
          <div class="subject-list">
            <div v-for="item in subject.state.list" :key="item.id" class="subject-item" :class="{ 'is-active': subject.state.selectNode.id === item.id }" @click="handleSubjectRowClick(item)">
              <div class="subject-item-content">
                <div class="subject-item-name">{{ item.title || '未命名专栏' }}</div>
                <div class="subject-item-info">
                  <span class="subject-item-count">{{ item.articleCount || 0 }} 篇</span>
                  <dict-tag v-if="item.publishStatus" type="post_subject_publish_status" :value="item.publishStatus" />
                </div>
              </div>
            </div>
            <!-- 加载中 -->
            <div v-show="subject.state.loading" class="subject-loading">
              <el-icon class="is-loading"><loading /></el-icon>
              <span>加载中...</span>
            </div>
            <!-- 暂无数据 -->
            <div v-show="!subject.state.loading && subject.state.list.length === 0" class="subject-loading">
              <span>暂无专栏数据</span>
            </div>
            <!-- 没有更多数据（有数据时才显示） -->
            <div v-show="!subject.state.loading && !subject.state.hasMore && subject.state.list.length > 0" class="subject-loading">
              <span>没有更多了</span>
            </div>
            <!-- 可以加载更多 -->
            <div v-show="!subject.state.loading && subject.state.hasMore && subject.state.list.length > 0" class="subject-loading" style="opacity: 0.5">
              <span>滚动加载更多</span>
            </div>
          </div>
        </el-scrollbar>
      </div>
    </el-card>

    <el-card class="article-table fill-card" shadow="never">
      <!-- 「文章列表 / 审核队列」切换：审核队列只对持 post:article:audit 的角色可见（队列与人工审核接口同权限串）；
           地址栏 ?tab=audit 可直达审核队列（工作台待办行跳入），tab 变化同步回地址栏 -->
      <el-tabs v-model="activeTab">
        <el-tab-pane label="文章列表" name="list" />
        <el-tab-pane v-if="canAudit" label="审核队列" name="audit" />
      </el-tabs>

      <!-- 文章列表：v-show 切换，列表 DOM 与筛选状态都保留 -->
      <div v-show="activeTab === 'list'" class="article-pane">
        <!-- 专栏信息描述（仅在选择专栏时显示） -->
        <el-descriptions v-if="subject.state.selectNode.id && subject.state.selectNode.id !== 0" border :column="4">
        <el-descriptions-item label="专栏名称">{{ subject.state.selectNode.title }}</el-descriptions-item>
        <el-descriptions-item label="发布状态">
          <dict-tag type="post_subject_publish_status" :value="subject.state.selectNode.publishStatus" />
        </el-descriptions-item>
        <el-descriptions-item label="审核状态">
          <dict-tag type="post_subject_audit_status" :value="subject.state.selectNode.auditStatus" />
        </el-descriptions-item>
        </el-descriptions>

        <el-divider v-if="subject.state.selectNode.id && subject.state.selectNode.id !== 0" content-position="left">文章列表</el-divider>

        <!-- 搜索表单 -->
        <FilterBar :loading="article.loading" :more-active="moreActiveCount" @reset="resetArticleQuery" @search="article.handleQuery">
          <el-form-item label="标题">
            <el-input v-model="article.queryParams.title" clearable placeholder="请输入文章标题" @keyup.enter="article.handleQuery" @blur="handleQueryBlur" />
          </el-form-item>
          <el-form-item label="作者">
            <el-input v-model="article.queryParams.author" clearable placeholder="请输入作者" @keyup.enter="article.handleQuery" @blur="handleQueryBlur" />
          </el-form-item>
          <el-form-item label="发布">
            <el-select v-model="article.queryParams.publishStatus" clearable placeholder="请选择发布状态">
              <el-option v-for="dict in post_article_publish_status" :key="dict.value" :label="dict.label" :value="dict.value" />
            </el-select>
          </el-form-item>
          <template #more>
            <el-form-item label="审核">
              <el-select v-model="article.queryParams.auditStatus" clearable placeholder="请选择审核状态">
                <el-option v-for="dict in post_article_audit_status" :key="dict.value" :label="dict.label" :value="dict.value" />
              </el-select>
            </el-form-item>
            <el-form-item label="游戏">
              <el-select v-model="article.queryParams.gameId" clearable filterable placeholder="请选择关联游戏">
                <el-option v-for="item in game.state.list" :key="item.id" :label="item.name" :value="item.id" />
              </el-select>
            </el-form-item>
            <el-form-item label="发布时间">
              <el-date-picker
                v-model="publishTimeRange"
                :default-time="defaultPublishTime"
                end-placeholder="结束日期"
                range-separator="-"
                start-placeholder="开始日期"
                type="daterange"
                value-format="YYYY-MM-DD HH:mm:ss"
              />
            </el-form-item>
          </template>
        </FilterBar>

        <!-- 操作按钮 -->
        <el-row class="mb8" :gutter="10">
        <el-col :span="1.5">
          <el-button v-hasPermi="['post:article:add']" :icon="Plus" plain type="primary" @click="handleNewEditor">新增</el-button>
        </el-col>
        <el-col :span="1.5">
          <el-button v-hasPermi="['post:article:remove']" :disabled="article.multiple" :icon="Delete" plain type="danger" @click="article.handleDelete">删除</el-button>
        </el-col>
        </el-row>

        <!-- 数据表格 -->
        <el-table v-loading="article.loading" :data="article.list" @selection-change="article.handleSelectionChange">
        <el-table-column align="center" type="selection" width="55" />
        <el-table-column align="left" label="文章标题" min-width="350">
          <template #default="scope">
            <el-tooltip :content="'双击打开编辑器'" placement="top" effect="light">
              <div style="display: flex; align-items: center; gap: 8px">
                <dict-tag v-if="scope.row.source" type="post_article_source" :value="scope.row.source" />
                <el-link type="primary" :underline="false" @dblclick="handleOpenEditor(scope.row)" style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: block; text-align: left; width: 100%">
                  {{ scope.row.title }}
                </el-link>
              </div>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column align="left" label="作者" width="120">
          <template #default="scope">
            <span>{{ scope.row.userInfo?.nickName || '未知' }}</span>
          </template>
        </el-table-column>
        <el-table-column align="left" label="发布状态" prop="publishStatus" width="100">
          <template #default="scope">
            <dict-tag type="post_article_publish_status" :value="scope.row.publishStatus" />
          </template>
        </el-table-column>
        <el-table-column align="left" label="审核状态" prop="auditStatus" width="100">
          <template #default="scope">
            <dict-tag type="post_article_audit_status" :value="scope.row.auditStatus" />
          </template>
        </el-table-column>
        <el-table-column align="left" label="点赞" prop="likeNum" width="80" />
        <el-table-column align="left" label="阅读" prop="readNum" width="80" />
        <el-table-column align="left" label="评论" prop="commentNum" width="80" />
        <!-- 发布时间列统一承载两种时间：定时待发布用橙色「定时」标签 + 排期时间区分，其余显示实际发布时间或 — -->
        <el-table-column align="left" label="发布时间" prop="publishTime" width="210">
          <template #default="scope">
            <ScheduledPublishBadge v-if="scope.row.scheduledPublishTime" :value="scope.row.scheduledPublishTime" />
            <span v-else-if="scope.row.publishTime">{{ scope.row.publishTime }}</span>
            <span v-else class="scheduled-time-empty">—</span>
          </template>
        </el-table-column>
        <el-table-column align="left" label="创建时间" prop="createTime" width="170" />
        <el-table-column align="center" class-name="small-padding" fixed="right" label="操作" width="220">
          <template #default="scope">
            <el-button v-hasPermi="['post:article:edit']" :icon="Edit" link type="primary" @click="article.handleUpdate(scope.row)">修改</el-button>
            <el-button v-hasPermi="['post:article:edit']" :icon="View" link type="primary" @click="handlePreview(scope.row)">预览</el-button>
            <el-button v-hasPermi="['post:article:remove']" :icon="Delete" link type="danger" @click="article.handleDelete(scope.row)">删除</el-button>
          </template>
        </el-table-column>
        </el-table>

        <!-- 分页 -->
        <pagination v-show="article.total > 0" v-model:limit="article.queryParams.pageSize" v-model:page="article.queryParams.pageNum" :total="article.total" @pagination="article.getList" />
      </div>

      <!-- 审核队列：首次切到才挂载（不为用不到的 tab 发请求），之后 v-show 保留筛选与分页状态；
           审核抽屉自带带批注的全屏预览（共享 ArticlePreview），不再复用本页的普通文章预览 -->
      <audit-queue v-if="auditMounted" v-show="activeTab === 'audit'" ref="auditQueueRef" class="article-pane" />
    </el-card>

    <article-form v-model="article.open" :title="article.title" :initial-data="article.form" :subject-list="subject.state.list" :game-list="game.state.list" @success="handleArticleSuccess" @preview="openPreview" />

    <!-- 文章预览：与前台写作/文章详情共用 ArticlePreview（版式/作者卡/目录/渲染/ESC/锁滚动一致） -->
    <ArticlePreview
      v-model:open="previewOpen"
      :title="previewArticle.title"
      :content="previewArticle.content"
      :cover-url="previewCoverUrl"
      :author-name="previewAuthorName"
      :author-avatar="previewAuthorAvatar"
      :author-stats="previewStats"
      :publish-time="previewPublishTime"
      :subject-title="previewSubjectTitle"
    />
  </div>
</template>

<script setup name="Article">
import { Delete, Edit, Loading, Plus, View } from '@element-plus/icons-vue';
import { ArticlePreview } from '@nest-article/editor';
import { formatDateTime } from '@nest-article/utils';
import '@nest-article/editor/style.css';
import '@nest-article/markdown/style.css';

import { listArticle, delArticle, getArticle } from '@/api/post/article';
import { addDateRange } from '@/composables/common/useCommon';
import { useCrud } from '@/composables/common/useCrud';
import request from '@/composables/common/useRequest';
import { useGame } from '@/composables/post/useGame';
import { useSubject } from '@/composables/post/useSubject';
import { getImageUrl } from '@/utils/image';
import { checkPermi } from '@/utils/permission';

import ArticleForm from './components/ArticleForm';
import AuditQueue from './components/AuditQueue.vue';
import ScheduledPublishBadge from './components/ScheduledPublishBadge.vue';

const router = useRouter();

const { post_article_publish_status, post_article_audit_status } = useDict('post_article_publish_status', 'post_article_audit_status', 'post_article_source', 'post_subject_publish_status', 'post_subject_audit_status');

// 使用专栏管理 composable
const subject = useSubject();
// 游戏目录（列表筛选 + 快速编辑抽屉的选择器数据源，仅正常状态）
const game = useGame();

// 发布时间搜索：按自然日闭区间（开始 00:00:00 ~ 结束 23:59:59）；展示列里的实际发布时间与定时排期时间任一命中即可
const publishTimeRange = ref([]);
const defaultPublishTime = [new Date(2000, 1, 1, 0, 0, 0), new Date(2000, 1, 1, 23, 59, 59)];

// 文章管理（编辑对话框复用 ArticleForm 子组件，绑定 open/title/form）
const article = useCrud({
  api: {
    list: async (params) => {
      const res = await listArticle(addDateRange(params, publishTimeRange.value));
      res.data.list = res.data.list || [];
      res.data.total = res.data.total || 0;
      // 格式化时间字段
      res.data.list.forEach((item) => {
        if (item.updateTime) item.updateTime = dayjs(item.updateTime).format('YYYY-MM-DD HH:mm:ss');
        if (item.createTime) item.createTime = dayjs(item.createTime).format('YYYY-MM-DD HH:mm:ss');
        if (item.publishTime) item.publishTime = dayjs(item.publishTime).format('YYYY-MM-DD HH:mm:ss');
        if (item.scheduledPublishTime) item.scheduledPublishTime = dayjs(item.scheduledPublishTime).format('YYYY-MM-DD HH:mm:ss');
      });
      return res;
    },
    get: getArticle,
    del: delArticle
  },
  idKey: 'id',
  name: '文章',
  query: { title: undefined, subjectId: undefined, gameId: undefined, author: undefined, publishStatus: undefined, auditStatus: undefined, isAsc: 'descending', orderByColumn: 'createTime' },
  texts: {
    // 单行删除带文章标题，批量删除带选中篇数
    deleteConfirm: (ids, row) => `是否确认删除文章${row?.title ? `"${row.title}"` : `选中的 ${Array.isArray(ids) ? ids.length : 1} 篇文章`}？`
  }
});

// 重置按钮：清空发布时间范围后再走通用查询重置
const resetArticleQuery = () => {
  publishTimeRange.value = [];
  article.resetQuery();
};

// 折叠区生效条件数：审核状态、关联游戏、发布时间范围；收起后仍通过按钮徽标提示有隐藏条件生效
const moreActiveCount = computed(() => (article.queryParams.auditStatus ? 1 : 0) + (article.queryParams.gameId ? 1 : 0) + (Array.isArray(publishTimeRange.value) && publishTimeRange.value.length === 2 ? 1 : 0));

// ---------- 「文章列表 / 审核队列」tab ----------
// 审核队列只对持 post:article:audit 的角色可见（队列与人工审核接口同权限串）
const canAudit = checkPermi(['post:article:audit']);
const activeTab = ref('list');
// 审核队列首次切到才挂载（不为用不到的 tab 发请求），之后靠 v-show 保留筛选与分页状态
const auditMounted = ref(false);
const auditQueueRef = ref(null);

watch(activeTab, (tab) => {
  if (tab === 'audit') auditMounted.value = true;
});

// ---------- 地址栏：直达与同步 ----------
const route = useRoute();
// 本页的路由地址：tab 同步回地址栏时用它确认当前 route 仍是本页（被 keep-alive 缓存期间 route 指向别的页面）
const pagePath = route.path;

// tab 同步回地址栏（?tab=audit）：刷新或从页签回到本页时停在当前 tab
watch(activeTab, (tab) => {
  if (route.path !== pagePath) return;
  const nextTab = tab === 'audit' ? 'audit' : undefined;
  if ((route.query.tab || undefined) === nextTab) return;
  router.replace({ path: route.path, query: { ...route.query, tab: nextTab } }).catch(() => {});
});

// 工作台待办行跳入：?tab=audit 切到审核队列，?auditId=N 打开该记录的审核抽屉。
// 本页被 keep-alive 缓存：首次进入 mounted 之后还会紧跟一次 activated，用「本次进入已处理过的地址」跳过这次重复；
// 离开页面时清掉，之后每次带参重新进入（含再点同一条待办）都会照常处理
let handledRoute = '';

const applyRouteQuery = async () => {
  const { tab, auditId } = route.query;
  handledRoute = route.fullPath;
  // 没有审核权限时忽略直达参数，停在文章列表
  if (!canAudit || (tab !== 'audit' && auditId === undefined)) return;
  activeTab.value = 'audit';
  if (auditId === undefined) return;
  // 审核队列可能刚挂载，等一轮渲染拿到组件实例
  await nextTick();
  // 这一轮里已经切去了别的页面或别的记录：不再打开抽屉（仅 tab 参数被同步进地址栏不影响判断）
  if (route.path !== pagePath || route.query.auditId !== auditId) return;
  auditQueueRef.value?.openAudit(auditId);
  // auditId 是一次性定位参数，消费后从地址栏移除：页签（TagsView）记的是本页最新地址，
  // 不移除的话之后回到本页会反复弹出抽屉；同一条待办再点一次会重新带上它，仍可直达
  await router.replace({ path: route.path, query: { tab: 'audit' } }).catch(() => {});
};

onMounted(applyRouteQuery);

onActivated(() => {
  if (route.fullPath !== handledRoute) applyRouteQuery();
});

onDeactivated(() => {
  handledRoute = '';
});

subject.getList();
game.getList();
article.getList();

// ---------- 文章预览（列表行 / 修改抽屉共用）：版式/渲染/ESC/锁滚动在共享 ArticlePreview 内 ----------
const previewOpen = ref(false);
const previewArticle = ref({});
const previewStats = ref(null);
const previewCoverUrl = computed(() => getImageUrl(previewArticle.value.cover || ''));
const previewAuthorName = computed(() => previewArticle.value.userInfo?.nickName || previewArticle.value.author || '佚名');
const previewAuthorAvatar = computed(() => getImageUrl(previewArticle.value.userInfo?.avatar || ''));
// 接口返回的发布时间是 ISO 串：统一按本地时区格式化（与 client 预览/详情页同口径）
const previewPublishTime = computed(() => formatDateTime(previewArticle.value.publishTime, 'YYYY-MM-DD HH:mm'));
// 审核抽屉的全屏预览由抽屉按记录上的专栏解析好名称传进来：那个专栏不一定在左侧已加载的分页里
const previewSubjectTitlePreset = ref('');
const previewSubjectTitle = computed(() => {
  if (previewSubjectTitlePreset.value) return previewSubjectTitlePreset.value;
  const subjectId = Number(previewArticle.value.subjectId) || 0;
  if (!subjectId) return '未归类';
  return subject.state.list.find((item) => String(item.id) === String(subjectId))?.title || `专栏 #${subjectId}`;
});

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

const openPreview = (articleData, subjectTitle = '') => {
  previewArticle.value = articleData || {};
  previewSubjectTitlePreset.value = subjectTitle;
  previewOpen.value = true;
  previewStats.value = null;
  if (articleData?.userId) {
    void loadPreviewStats(Number(articleData.userId));
  }
};

// 列表行预览取详情（列表行不含正文）；审核抽屉的带批注预览由抽屉自己持有，不走这里
const handlePreview = async (row) => {
  const articleId = row.id || row.articleId;
  if (!articleId) {
    ElMessage.warning('文章ID不存在');
    return;
  }
  try {
    const res = await getArticle(articleId);
    openPreview(res.data || {});
  } catch {
    ElMessage.error('文章内容加载失败');
  }
};

// 搜索框失焦处理（去除空格）
const handleQueryBlur = () => {
  article.queryParams.title = article.queryParams.title?.trim();
  article.queryParams.author = article.queryParams.author?.trim();
};

// 处理专栏行点击
const handleSubjectRowClick = (row) => {
  subject.handleRowClick(row, (subjectId) => {
    article.queryParams.subjectId = subjectId;
    article.getList();
  });
};

// 打开编辑器（新窗口）
const handleOpenEditor = (row) => {
  const articleId = row.id || row.articleId;
  if (!articleId) {
    ElMessage.warning('文章ID不存在');
    return;
  }
  // 在新窗口打开编辑器页面
  const routeUrl = router.resolve({
    path: '/post/article-editor',
    query: { id: articleId }
  });
  window.open(routeUrl.href, '_blank');
};

// 新建文章（新窗口打开编辑器）
const handleNewEditor = () => {
  const routeUrl = router.resolve({
    path: '/post/article-editor'
  });
  window.open(routeUrl.href, '_blank');
};

// 处理文章操作成功后的回调
const handleArticleSuccess = () => {
  // 刷新文章列表
  article.getList();
  // 刷新左侧专栏列表，保持选中状态
  const currentSelectNode = { ...subject.state.selectNode };
  subject.getList().then(() => {
    // 恢复之前选中的专栏
    if (currentSelectNode.id && currentSelectNode.id !== 0) {
      const found = subject.state.list.find((item) => item.id === currentSelectNode.id);
      if (found) {
        subject.state.selectNode = found;
      }
    }
  });
};
</script>

<style lang="scss" scoped>
.article {
  width: 100%;
  height: 100%;
  display: flex;

  &-subject {
    background-color: #ffffff;
    width: 300px;
    // 高度与内部滚动由全局 .fill-card 统一处理
    margin-right: 20px;

    &-header {
      flex-shrink: 0;
      margin-bottom: 10px;

      .search-input {
        width: 100%;
      }
    }

    &-body {
      // 占满卡片剩余空间，独立滚动
      flex: 1;
      min-height: 0;
      padding-right: 0;
      overflow-y: auto;
    }
  }

  .subject-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .subject-item {
    padding: 12px 16px;
    border-radius: 8px;
    cursor: pointer;
    transition: all 0.3s;
    border: 1px solid #e4e7ed;
    background-color: #ffffff;
    width: 100%;
    box-sizing: border-box;

    &:hover {
      background-color: #f5f7fa;
      border-color: #c6e2ff;
    }

    &.is-active {
      background-color: #ecf5ff;
      border-color: #409eff;
    }

    &-content {
      margin-bottom: 8px;
    }

    &-name {
      font-size: 14px;
      font-weight: 500;
      color: #303133;
      margin-bottom: 6px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    &-info {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      color: #909399;
    }

    &-count {
      background-color: #f0f2f5;
      padding: 2px 8px;
      border-radius: 4px;
    }
  }

  &-table {
    position: relative;
    width: calc(100% - 300px);

    // tab 内容区：占满卡片剩余高度（分页靠它沉底），v-show 切换不销毁 DOM
    .article-pane {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
    }
  }
}

.subject.subject-item:hover .subject-item-actions {
  opacity: 1;
}

.subject-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  color: #909399;
  font-size: 14px;
  gap: 8px;

  .is-loading {
    font-size: 18px;
  }
}

.scheduled-time-empty {
  color: var(--el-text-color-placeholder);
}

// 加载图标动画
:deep(.is-loading) {
  animation: rotating 2s linear infinite;
}

@keyframes rotating {
  0% {
    transform: rotate(0deg);
  }
  100% {
    transform: rotate(360deg);
  }
}

// 自定义 tooltip 宽度，使其更窄更易于阅读
:deep(.el-tooltip__popper) {
  max-width: 300px !important;
}

:deep(.el-popper.is-light) {
  max-width: 300px !important;
}
</style>
