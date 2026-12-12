<!-- 点赞管理（交互管理/点赞管理）：文章赞与评论赞并成一条时间线。
     每行 = 类型 + 所属文章 + 被点赞的评论（评论赞）+ 评论人 + 点赞人 + 时间，
     支持按类型（全部/文章/评论）、文章标题、评论内容（仅评论赞）、点赞人昵称模糊搜索与时间范围过滤。
     两类点赞落在两张明细表、主键各自自增会重号，所以删除按行上的 likeType 分组、各走各的接口：
     删文章赞会同步回减文章点赞数，删评论赞只清点赞记录（前台计数读时 COUNT，自然回落） -->
<template>
  <div class="app-container">
    <div class="main-card">
      <el-form v-show="like.showSearch" :inline="true" :model="like.queryParams" @submit.prevent>
        <el-form-item label="点赞类型">
          <el-select v-model="like.queryParams.type" style="width: 120px" @change="handleTypeChange">
            <el-option v-for="item in typeOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="文章标题"><el-input v-model="like.queryParams.title" clearable placeholder="请输入文章标题" @keyup.enter="like.handleQuery" /></el-form-item>
        <el-form-item v-if="showCommentColumns" label="评论内容"><el-input v-model="like.queryParams.content" clearable placeholder="请输入被点赞评论的关键字" @keyup.enter="like.handleQuery" /></el-form-item>
        <el-form-item label="点赞人"><el-input v-model="like.queryParams.nickName" clearable placeholder="请输入点赞人昵称" @keyup.enter="like.handleQuery" /></el-form-item>
        <el-form-item label="点赞时间">
          <el-date-picker v-model="dateRange" :default-time="[new Date(2000, 1, 1, 0, 0, 0), new Date(2000, 1, 1, 23, 59, 59)]" end-placeholder="结束日期" range-separator="-" start-placeholder="开始日期" style="width: 240px" type="daterange" value-format="YYYY-MM-DD HH:mm:ss" @change="like.handleQuery" />
        </el-form-item>
        <el-form-item>
          <el-button :icon="Search" type="primary" @click="like.handleQuery">搜索</el-button>
          <el-button :icon="Refresh" @click="resetQuery">重置</el-button>
        </el-form-item>
      </el-form>
      <el-row class="mb8">
        <!-- 显式无参调用：直接绑 handleDelete 会把点击事件当成行传进去（handleDelete 里也按 id 兜了一层） -->
        <el-button v-hasPermi="['post:like:remove']" :disabled="like.multiple" :icon="Delete" plain type="danger" @click="handleDelete()">删除</el-button>
        <right-toolbar v-model:show-search="like.showSearch" @query-table="like.getList" />
      </el-row>
      <el-table v-loading="like.loading" :data="like.list" @selection-change="handleSelectionChange">
        <el-table-column type="selection" width="55" />
        <el-table-column label="类型" width="130" show-overflow-tooltip>
          <template #default="{ row }">
            <el-tag v-if="row.likeType === 'article'" size="small" type="success">文章</el-tag>
            <!-- parentId 非空即对已有评论的回复，附回复对象 -->
            <template v-else-if="row.parentId">
              <el-tag size="small" type="warning">回复</el-tag>
              <span class="reply-tag">@{{ row.replyNickName || '未知用户' }}</span>
            </template>
            <el-tag v-else size="small" type="primary">评论</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="文章标题" min-width="200" prop="articleTitle" show-overflow-tooltip>
          <template #default="{ row }">
            <span v-if="row.articleTitle">{{ row.articleTitle }}</span>
            <el-tag v-else size="small" type="info">文章已删除</el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="showCommentColumns" label="被点赞的评论" min-width="220" prop="commentContent" show-overflow-tooltip>
          <template #default="{ row }">
            <span v-if="row.commentContent">{{ row.commentContent }}</span>
            <!-- 文章赞没有被点赞的评论；评论缺失属兜底展示（正常情况下删评论会级联清掉点赞记录） -->
            <span v-else-if="row.likeType === 'article'" class="no-target">—</span>
            <el-tag v-else size="small" type="info">评论已删除</el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="showCommentColumns" label="评论人" prop="commentNickName" show-overflow-tooltip width="130">
          <template #default="{ row }">
            <span v-if="row.likeType === 'article'" class="no-target">—</span>
            <span v-else>{{ row.commentNickName || '未知用户' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="点赞人" prop="nickName" show-overflow-tooltip width="130" />
        <el-table-column label="点赞时间" prop="createTime" width="180">
          <template #default="{ row }">{{ row.createTime ? dayjs(row.createTime).format('YYYY-MM-DD HH:mm:ss') : '' }}</template>
        </el-table-column>
        <el-table-column label="操作" width="100">
          <template #default="{ row }"><el-button v-hasPermi="['post:like:remove']" :icon="Delete" link type="danger" @click="handleDelete(row)">删除</el-button></template>
        </el-table-column>
      </el-table>
      <pagination v-show="like.total > 0" v-model:limit="like.queryParams.pageSize" v-model:page="like.queryParams.pageNum" :total="like.total" @pagination="like.getList" />
    </div>
  </div>
</template>
<script setup name="LikeManagement">
import { Delete, Refresh, Search } from '@element-plus/icons-vue';

import { delCommentLike, delLike, listLike } from '@/api/post/like';
import { addDateRange } from '@/composables/useCommon';
import { useCrud } from '@/composables/useCrud';

const dateRange = ref([]);

// 点赞类型筛选项：两类点赞并成一条时间线，缺省全部
const typeOptions = [
  { label: '全部', value: 'all' },
  { label: '文章', value: 'article' },
  { label: '评论', value: 'comment' }
];

// 待删除的行：useCrud 的删除只把主键交给 api.del，而两张明细表的主键会重号，
// 所以由页面把本次要删的行先记下来，删除时按 likeType 分组
let pendingRows = [];
const selectedRows = ref([]);

// 按类型分组删除：文章赞回减文章点赞数，评论赞只清点赞记录，两组各发一次请求
const removeByType = async () => {
  const articleIds = pendingRows.filter((row) => row.likeType === 'article').map((row) => row.id);
  const commentIds = pendingRows.filter((row) => row.likeType === 'comment').map((row) => row.id);
  await Promise.all([articleIds.length ? delLike(articleIds) : null, commentIds.length ? delCommentLike(commentIds) : null]);
};

const like = useCrud({
  api: {
    // 列表查询注入日期范围参数
    list: (params) => listLike(addDateRange(params, dateRange.value)),
    del: removeByType
  },
  idKey: 'id',
  name: '点赞记录',
  query: { type: 'all', title: '', content: '', nickName: '' },
  texts: {
    // 单行删除与批量删除都按页面记下的行数提示
    deleteConfirm: () => `确认删除选中的 ${pendingRows.length} 条点赞记录吗？文章赞删除后对应文章的点赞数同步回减，评论赞删除后对应评论的点赞数同步回落`
  }
});

// 评论内容、评论人两列只有评论赞有：只看文章赞时收起
const showCommentColumns = computed(() => like.queryParams.type !== 'article');

const handleSelectionChange = (selection) => {
  selectedRows.value = selection;
  like.handleSelectionChange(selection);
};

const handleDelete = (row) => {
  // 按行上的 id 判断是单行删除还是批量：工具栏按钮若被直接绑成 @click="handleDelete"，
  // 传进来的是点击事件（真值但没有 id），不能当成行，否则批量删除会去删一条不存在的记录
  pendingRows = row?.id ? [row] : selectedRows.value;
  like.handleDelete(row?.id ? row : undefined);
};

// 切换类型：评论内容只对评论赞有意义，切到「文章」时清掉再查
const handleTypeChange = () => {
  if (!showCommentColumns.value) {
    like.queryParams.content = '';
  }
  like.handleQuery();
};

// 重置按钮操作：额外清空日期范围
const resetQuery = () => {
  dateRange.value = [];
  like.resetQuery();
};

// 初始化加载
like.getList();
</script>
<style scoped>
.reply-tag {
  margin-left: 6px;
  color: var(--el-color-primary);
}
.no-target {
  color: var(--el-text-color-placeholder);
}
</style>
