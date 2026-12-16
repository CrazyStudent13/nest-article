<!-- 点赞管理（交互管理/点赞管理）：文章赞与评论赞并成一条时间线。
     每行 = 类型 + 所属文章 + 被点赞的评论（评论赞，回复行把「@被回复人」并进内容前）+ 评论人 + 点赞人 + 时间。
     搜索条件可任意组合：类型 / 关键字（一个入口同时搜文章标题与被点赞评论的内容）/ 点赞人 / 时间范围。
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
        <!-- 一个关键字入口同时搜文章标题与被点赞评论的内容，省掉「先切到评论才能搜内容」这一步 -->
        <el-form-item label="关键字">
          <el-input v-model="like.queryParams.keyword" clearable placeholder="文章标题 / 评论内容" style="width: 220px" @keyup.enter="like.handleQuery" />
        </el-form-item>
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
        <el-table-column label="类型" width="90">
          <template #default="{ row }">
            <!-- 三种口径（文章 / 回复 / 评论）由 typeTagOf 一处判定，模板只负责渲染 -->
            <el-tag :type="typeTagOf(row).type" size="small">{{ typeTagOf(row).label }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="文章标题" min-width="200" prop="articleTitle" show-overflow-tooltip>
          <template #default="{ row }">
            <span v-if="row.articleTitle">{{ row.articleTitle }}</span>
            <el-tag v-else size="small" type="info">文章已删除</el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="showCommentColumns" label="被点赞的评论" min-width="240" prop="commentContent" show-overflow-tooltip>
          <template #default="{ row }">
            <!-- 回复行把「@被回复人」并到内容前面，和前台评论区是同一种读法（@某人：内容） -->
            <template v-if="row.commentContent">
              <span v-if="row.parentId" class="reply-to">@{{ row.replyNickName || '未知用户' }}：</span>{{ row.commentContent }}
            </template>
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
import { addDateRange } from '@/composables/common/useCommon';
import { useCrud } from '@/composables/common/useCrud';

const dateRange = ref([]);

// 类型口径集中一处：筛选项与行上「类型」标签同源（文章 / 回复 / 评论），模板只查表
const typeOptions = [
  { label: '全部', value: 'all' },
  { label: '文章', value: 'article' },
  { label: '评论', value: 'comment' }
];
const LIKE_TAGS = {
  article: { label: '文章', type: 'success' },
  reply: { label: '回复', type: 'warning' },
  comment: { label: '评论', type: 'primary' }
};
// 行 → 类型：文章赞看 likeType，评论赞里 parentId 非空就是对已有评论的回复
const typeTagOf = (row) => LIKE_TAGS[row.likeType === 'article' ? 'article' : row.parentId ? 'reply' : 'comment'];

// 待删除的行：useCrud 的删除只把主键交给 api.del，而两张明细表的主键各自自增会重号、删除要走不同接口，
// 所以由页面记下「本次要删的行」。两个来源：表格勾选（selectedRows）与行内单删（singleRow），
// 统一经 rowsToDelete 读取——不再用模块级可变变量在两个回调之间传递
const selectedRows = ref([]);
let singleRow = null;
const rowsToDelete = () => (singleRow ? [singleRow] : selectedRows.value);

// 按类型分组删除：文章赞回减文章点赞数，评论赞只清点赞记录，两组各发一次请求
const removeByType = async () => {
  const idsOf = (type) => rowsToDelete().filter((row) => row.likeType === type).map((row) => row.id);
  const articleIds = idsOf('article');
  const commentIds = idsOf('comment');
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
  query: { type: 'all', keyword: '', nickName: '' },
  texts: {
    // 单行删除与批量删除都按本次待删的行数提示
    deleteConfirm: () => `确认删除选中的 ${rowsToDelete().length} 条点赞记录吗？文章赞删除后对应文章的点赞数同步回减，评论赞删除后对应评论的点赞数同步回落`
  }
});

// 评论内容、评论人两列只有评论赞有：只看文章赞时收起
const showCommentColumns = computed(() => like.queryParams.type !== 'article');

const handleSelectionChange = (rows) => {
  selectedRows.value = rows;
  // 勾选一变就作废上一次单行删除的目标（删除成功后列表重载也会走到这里）
  singleRow = null;
  like.handleSelectionChange(rows);
};

const handleDelete = (row) => {
  // 工具栏按钮显式无参调用；万一被直接绑成 @click="handleDelete"，传进来的是点击事件（真值但没有 id），
  // 既不能当成待删的行，也不能顶掉已勾选的行——只有带 id 的行才按单行删除处理
  singleRow = row?.id ? row : null;
  like.handleDelete(singleRow ?? undefined);
};

// 切换类型：关键字对两类都生效（文章赞比标题、评论赞比标题或内容），说明文字与列显隐交给模板，直接按第 1 页重查
const handleTypeChange = () => {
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
.reply-to {
  color: var(--el-color-primary);
}
.no-target {
  color: var(--el-text-color-placeholder);
}
</style>
