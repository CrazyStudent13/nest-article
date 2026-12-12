<!-- 评论点赞（交互管理/评论点赞）：评论点赞记录列表，每行回答「谁赞了哪条评论」——
     被点赞的评论（内容摘要）+ 评论人 + 所属文章 + 点赞人 + 时间，
     支持按文章标题/评论内容/点赞人昵称模糊搜索与时间范围过滤；删除只清点赞记录（点赞数读时 COUNT，前台计数自然回落） -->
<template>
  <div class="app-container">
    <div class="main-card">
      <el-form v-show="commentLike.showSearch" :inline="true" :model="commentLike.queryParams" @submit.prevent>
        <el-form-item label="文章标题"><el-input v-model="commentLike.queryParams.title" clearable placeholder="请输入文章标题" @keyup.enter="commentLike.handleQuery" /></el-form-item>
        <el-form-item label="评论内容"><el-input v-model="commentLike.queryParams.content" clearable placeholder="请输入被点赞评论的关键字" @keyup.enter="commentLike.handleQuery" /></el-form-item>
        <el-form-item label="点赞人"><el-input v-model="commentLike.queryParams.nickName" clearable placeholder="请输入点赞人昵称" @keyup.enter="commentLike.handleQuery" /></el-form-item>
        <el-form-item label="点赞时间">
          <el-date-picker v-model="dateRange" :default-time="[new Date(2000, 1, 1, 0, 0, 0), new Date(2000, 1, 1, 23, 59, 59)]" end-placeholder="结束日期" range-separator="-" start-placeholder="开始日期" style="width: 240px" type="daterange" value-format="YYYY-MM-DD HH:mm:ss" @change="commentLike.handleQuery" />
        </el-form-item>
        <el-form-item>
          <el-button :icon="Search" type="primary" @click="commentLike.handleQuery">搜索</el-button>
          <el-button :icon="Refresh" @click="resetQuery">重置</el-button>
        </el-form-item>
      </el-form>
      <el-row class="mb8">
        <el-button v-hasPermi="['post:commentLike:remove']" :disabled="commentLike.multiple" :icon="Delete" plain type="danger" @click="commentLike.handleDelete">删除</el-button>
        <right-toolbar v-model:show-search="commentLike.showSearch" @query-table="commentLike.getList" />
      </el-row>
      <el-table v-loading="commentLike.loading" :data="commentLike.list" @selection-change="commentLike.handleSelectionChange">
        <el-table-column type="selection" width="55" />
        <el-table-column label="文章标题" min-width="180" prop="articleTitle" show-overflow-tooltip>
          <template #default="{ row }">
            <span v-if="row.articleTitle">{{ row.articleTitle }}</span>
            <el-tag v-else size="small" type="info">文章已删除</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="被点赞的评论" min-width="220" prop="commentContent" show-overflow-tooltip>
          <template #default="{ row }">
            <!-- 正常情况下删评论会级联清掉点赞记录；评论缺失属兜底展示 -->
            <span v-if="row.commentContent">{{ row.commentContent }}</span>
            <el-tag v-else size="small" type="info">评论已删除</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="评论人" prop="commentNickName" show-overflow-tooltip width="130">
          <template #default="{ row }">{{ row.commentNickName || '未知用户' }}</template>
        </el-table-column>
        <el-table-column label="类型" width="140" show-overflow-tooltip>
          <!-- parentId 为空即对文章的根评论，否则是对已有评论的回复（附回复对象） -->
          <template #default="{ row }">
            <template v-if="row.parentId">
              <el-tag size="small" type="warning">回复</el-tag>
              <span class="reply-tag">@{{ row.replyNickName || '未知用户' }}</span>
            </template>
            <el-tag v-else size="small" type="primary">评论</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="点赞人" prop="nickName" show-overflow-tooltip width="130" />
        <el-table-column label="点赞时间" prop="createTime" width="180">
          <template #default="{ row }">{{ row.createTime ? dayjs(row.createTime).format('YYYY-MM-DD HH:mm:ss') : '' }}</template>
        </el-table-column>
        <el-table-column label="操作" width="100">
          <template #default="{ row }"><el-button v-hasPermi="['post:commentLike:remove']" :icon="Delete" link type="danger" @click="commentLike.handleDelete(row)">删除</el-button></template>
        </el-table-column>
      </el-table>
      <pagination v-show="commentLike.total > 0" v-model:limit="commentLike.queryParams.pageSize" v-model:page="commentLike.queryParams.pageNum" :total="commentLike.total" @pagination="commentLike.getList" />
    </div>
  </div>
</template>
<script setup name="CommentLikeManagement">
import { Delete, Refresh, Search } from '@element-plus/icons-vue';

import { delCommentLike, listCommentLike } from '@/api/post/commentLike';
import { addDateRange } from '@/composables/useCommon';
import { useCrud } from '@/composables/useCrud';

const dateRange = ref([]);

// 评论点赞列表（无新增/编辑）
const commentLike = useCrud({
  api: {
    // 列表查询注入日期范围参数
    list: (params) => listCommentLike(addDateRange(params, dateRange.value)),
    del: delCommentLike
  },
  idKey: 'id',
  name: '评论点赞记录',
  query: { title: '', content: '', nickName: '' },
  texts: {
    // 只清点赞记录，不影响评论本身；单行删除 deleteIds 为主键值、批量为主键数组
    deleteConfirm: (ids) => `确认删除选中的 ${Array.isArray(ids) ? ids.length : 1} 条评论点赞记录吗？删除后对应评论的点赞数会同步回落`
  }
});

// 重置按钮操作：额外清空日期范围
const resetQuery = () => {
  dateRange.value = [];
  commentLike.resetQuery();
};

// 初始化加载
commentLike.getList();
</script>
<style scoped>
.reply-tag {
  margin-left: 6px;
  color: var(--el-color-primary);
}
</style>
