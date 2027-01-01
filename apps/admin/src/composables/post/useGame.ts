import { listGame } from '@/api/post/game';

/**
 * 游戏选择器 Composable：供文章编辑器侧栏、文章列表筛选、快速编辑抽屉拉取可关联的游戏目录。
 * 只取正常状态（status='0'）的游戏，与服务端 assertValidGame 的可关联口径一致（停用游戏不可关联）；
 * 游戏库是管理端维护的全局目录，v1 规模小，一次拉 200 条不做滚动分页。
 */
export function useGame() {
  const query = reactive({
    pageNum: 1,
    pageSize: 200,
    name: '',
    status: '0'
  });

  const state = reactive({
    loading: false,
    list: []
  });

  /**
   * 获取游戏列表（选择器口径：正常状态的全量目录）
   */
  const getList = async () => {
    if (state.loading) return;

    state.loading = true;
    try {
      const res = await listGame(query);
      state.list = res.data.list || [];
    } catch (error) {
      console.error('获取游戏列表失败:', error);
    } finally {
      state.loading = false;
    }
  };

  /**
   * 按名称搜索（同时匹配别名，服务端 applyNameFilter）
   */
  const handleSearch = () => {
    query.pageNum = 1;
    getList();
  };

  /**
   * 重置查询条件
   */
  const resetQuery = () => {
    query.pageNum = 1;
    query.name = '';
    getList();
  };

  return {
    query,
    state,
    getList,
    handleSearch,
    resetQuery
  };
}