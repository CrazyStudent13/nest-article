/**
 * 文章编辑器页面 - 使用 useArticle 组合函数的示例
 *
 * 这个文件展示了如何将原有的文章编辑器页面重构为使用 useArticle 组合函数
 */

import { PublishStatusEnum } from '@nest-article/shared';
import { debounce } from 'radash';

import { useArticle } from '@/composables/post/useArticle';
import { useGame } from '@/composables/post/useGame';
import { useSubject } from '@/composables/post/useSubject';

import type { AddArticlePayload } from '@/api/post/article';
import type { Article } from '@/types/api';

export function useArticleEditor() {
  const route = useRoute();
  const router = useRouter();
  const articleManager = useArticle();
  const subject = useSubject();
  const game = useGame();
  const { setTitle } = useDynamicTitle();

  // ==================== 响应式状态 ====================

  const title = ref('');
  const content = ref('');
  const articleId = ref<number | string | null>(null);
  const loading = ref(false);
  const isEdit = ref(false);
  const subjectList = ref<any[]>([]);
  const gameList = ref<any[]>([]);
  const sidebarCollapsed = ref(false);

  // 文章完整数据
  const articleData = reactive<Partial<Article>>({
    id: undefined,
    title: '',
    subjectId: undefined,
    gameId: undefined,
    desc: '',
    content: '',
    cover: '',
    author: '',
    source: '0', // 默认原创
    publishTime: undefined,
    likeNum: 0,
    readNum: 0,
    commentNum: 0,
    publishStatus: '0',
    auditStatus: '0',
    sort: 0
  });

  // ==================== 生命周期 ====================

  onMounted(() => {
    // 加载专栏列表
    subject.getList().then(() => {
      subjectList.value = subject.state.list;
    });

    // 加载游戏目录（选择器口径：仅正常状态，与服务端可关联校验一致）
    game.getList().then(() => {
      gameList.value = game.state.list;
    });

    // 初始化标题
    setTitle('文章新建 - 编辑器');
  });

  // ==================== 核心方法 ====================

  /**
   * 加载文章信息
   */
  const loadArticleInfo = async (id: number | string) => {
    loading.value = true;
    try {
      const detail = await articleManager.getDetail(id);

      // 填充所有字段
      Object.assign(articleData, detail);
      // 未关联游戏（gameId=0）归一为空，避免下拉框把 0 当选中值直接显示
      articleData.gameId = detail.gameId || undefined;

      // 同步到响应式变量
      title.value = detail.title || '';
      content.value = detail.content || '';

      // 更新浏览器标题
      if (detail.title) {
        setTitle(`${detail.title} - 编辑器`);
      }
    } catch (error) {
      console.error('加载文章失败:', error);
      ElMessage.error('加载文章失败');
    } finally {
      loading.value = false;
    }
  };

  /**
   * 标题输入处理
   */
  const handleTitleInput = (value: string) => {
    articleData.title = value;

    // 实时更新浏览器标题
    if (value && value.trim()) {
      setTitle(`${value} - 编辑器`);
    } else {
      setTitle(isEdit.value ? '文章编辑 - 编辑器' : '文章新建 - 编辑器');
    }
  };

  /**
   * 监听 content 变化，同步到 articleData
   */
  watch(content, (newVal) => {
    articleData.content = newVal;
  });

  /**
   * 监听路由参数变化
   */
  watch(
    () => route.query.id,
    (newId) => {
      const id = Number(newId);
      if (newId && !isNaN(id)) {
        if (articleId.value !== id) {
          articleId.value = id;
          isEdit.value = true;
          loadArticleInfo(id);
        }
      }
    },
    { immediate: true }
  );

  /**
   * 监听 title 变化
   */
  watch(title, (newVal) => {
    if (newVal && newVal.trim()) {
      setTitle(`${newVal} - 编辑器`);
    } else if (!newVal) {
      setTitle(isEdit.value ? '文章编辑 - 编辑器' : '文章新建 - 编辑器');
    }
  });

  /**
   * 切换侧面板展开/收起
   */
  const toggleSidebar = () => {
    sidebarCollapsed.value = !sidebarCollapsed.value;
  };

  /**
   * 验证表单
   */
  const validateForm = (): boolean => {
    if (!title.value || !title.value.trim()) {
      ElMessage.warning('请输入文章标题');
      return false;
    }
    if (!content.value || !content.value.trim()) {
      ElMessage.warning('请输入文章内容');
      return false;
    }
    return true;
  };

  /**
   * 准备保存数据
   */
  const prepareSaveData = (publishStatus: string): AddArticlePayload => {
    // title/content 以编辑器当前值为准：程序赋值（如拖入 .md 自动回填标题）不触发 el-input 的 @input，
    // articleData.title 会停留在旧值，直接提交会丢标题；title 同时是 server Create/Update DTO 必填项
    const saveData: AddArticlePayload = { ...articleData, title: title.value };
    saveData.publishStatus = publishStatus;
    saveData.content = content.value;

    // 确保数字类型字段正确转换
    if (saveData.id) saveData.id = Number(saveData.id);
    if (saveData.subjectId) saveData.subjectId = Number(saveData.subjectId);
    // 游戏关联清空时显式传 0：undefined 会被 JSON 序列化丢弃，服务端 update 跳过该列导致旧关联残留
    saveData.gameId = saveData.gameId ? Number(saveData.gameId) : 0;
    if (saveData.sort !== undefined) saveData.sort = Number(saveData.sort);
    if (saveData.likeNum !== undefined) saveData.likeNum = Number(saveData.likeNum);
    if (saveData.readNum !== undefined) saveData.readNum = Number(saveData.readNum);
    if (saveData.commentNum !== undefined) saveData.commentNum = Number(saveData.commentNum);

    return saveData;
  };

  /**
   * 执行保存操作（内部方法）
   * 返回是否保存成功：发布入口据此决定是否关闭编辑器回到列表（失败留在原地保留内容）
   */
  const executeSave = async (publishStatus: string, successMsg: string): Promise<boolean> => {
    if (!validateForm()) {
      return false;
    }

    loading.value = true;
    try {
      const saveData = prepareSaveData(publishStatus);

      // 新建文章的「存草稿」改传 isDraft 标记：server 的 CreatePostArticleDto 没有 publishStatus 字段，
      // 传 publishStatus='0' 会被全局 ValidationPipe whitelist 静默剥离，服务端按缺省免审直发落库
      // （表现为「草稿保存成功」但文章直接对外可见）；isDraft=true 才会落草稿态（服务端按
      // post:article:publish 权限门控）。已有文章走 update 端点，publishStatus 在 Update DTO 内按权限生效
      if (!articleData.id && publishStatus === PublishStatusEnum.DRAFT) {
        saveData.isDraft = true;
        delete saveData.publishStatus;
      }

      // 使用统一的 saveArticle 方法，自动判断新增或更新
      const result = await articleManager.saveArticle(saveData);

      // 如果是新建，更新 ID
      if (!articleData.id && result.id) {
        const newId = Number(result.id);
        articleId.value = newId;
        isEdit.value = true;
        articleData.id = newId;

        // 更新 URL
        router.replace({ query: { id: newId } });
      }

      ElMessage.success(successMsg);
      return true;
    } catch (error) {
      console.error('保存失败:', error);
      ElMessage.error('保存失败');
      return false;
    } finally {
      loading.value = false;
    }
  };

  /**
   * 保存草稿（带防抖）：仅新建或当前已是草稿/待发布的文章才落「草稿」；
   * 编辑已发布/已下架文章时保持原状态只更新内容，避免"随手存草稿"把线上文章打回草稿（游客列表随即消失）
   * 新建文章的草稿落库走 isDraft 标记（Create DTO 不收 publishStatus，见 executeSave 内说明）
   */
  const handleSaveDraft = debounce({ delay: 300 }, () => {
    const current = articleData.publishStatus || PublishStatusEnum.DRAFT;
    const fallbackToDraft = !articleData.id || current === PublishStatusEnum.DRAFT || current === PublishStatusEnum.PENDING;
    executeSave(fallbackToDraft ? PublishStatusEnum.DRAFT : current, '草稿保存成功');
  });

  /**
   * 发布文章（带防抖）：保存成功后关闭编辑器回到文章列表；
   * 列表页由后端菜单动态生成（目录 content + 子菜单 article => /content/article），不要硬编码
   *
   * 走 update 端点而非闲置的 /post/article/publish/{id}：
   * - 单请求原子完成内容+状态保存；publish 端点不带正文，得先存再发两跳，中间态语义含混
   * - publish 端点每次无条件把 publishTime 刷成当前时间，编辑已发布文章再"发布"会重置原始发布时间；
   *   update 仅在文章尚无发布时间时补落
   * - publish 端点不校验当前状态，任意状态（含举报下架）都会直接打成已发布，
   *   绕过 update 分支里"举报下架/大量举报待复核"的作者自恢复拦截；走 update 保持这些护栏
   */
  const handlePublish = debounce({ delay: 300 }, async () => {
    const saved = await executeSave(PublishStatusEnum.PUBLISHED, '文章发布成功');
    if (saved) {
      router.push('/content/article');
    }
  });

  // ==================== 返回 ====================

  return {
    // 状态
    title,
    content,
    articleId,
    loading,
    isEdit,
    subjectList,
    gameList,
    sidebarCollapsed,
    articleData,

    // 方法
    loadArticleInfo,
    handleTitleInput,
    toggleSidebar,
    validateForm,
    handleSaveDraft,
    handlePublish
  };
}
