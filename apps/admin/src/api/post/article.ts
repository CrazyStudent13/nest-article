import { requestEnvelope } from '@/composables/common/useRequest';

// 契约类型来自 @nest-article/shared（server DTO 的线格式镜像，与 client 同源）
import type { Article, ArticleQueryParams, PageResult } from '@nest-article/shared';

// 查询文章列表
export function listArticle(query: ArticleQueryParams) {
  return requestEnvelope<PageResult<Article>>({
    url: '/post/article/list',
    method: 'get',
    params: query
  });
}

// 查询文章详细
// options.showMsg：附带信息的静默查询（如审核抽屉取线上文章的专栏 / 来源），无权限时不弹提示
export function getArticle(id: number | string, options: { showMsg?: boolean } = {}) {
  return requestEnvelope<Article>({
    url: `/post/article/${id}`,
    method: 'get',
    showMsg: options.showMsg
  });
}

// 新增文章（title 为 server CreatePostArticleDto 必填）
// isDraft：管理端「存草稿」标记（CreatePostArticleDto 字段，需 post:article:publish 权限）。
// Create DTO 没有 publishStatus 字段——传了会被全局 ValidationPipe whitelist 静默剥离，
// 草稿意图丢失、文章被服务端免审直发（「存草稿却直接发布」bug 的根因），新建存草稿只传 isDraft
export type AddArticlePayload = Partial<Article> & { title: string; isDraft?: boolean };

export function addArticle(data: AddArticlePayload) {
  return requestEnvelope<Article>({
    url: '/post/article',
    method: 'post',
    data: data
  });
}

// 修改文章（id/title 为 server UpdatePostArticleDto 必填）
export function updateArticle(data: Partial<Article> & { id: number; title: string }) {
  return requestEnvelope<Article>({
    url: '/post/article',
    method: 'put',
    data: data
  });
}

// 删除文章（支持逗号分隔批量 id；useCrud 批量删除直接传 id 数组，模板字符串隐式 join）
export function delArticle(id: number | string | (number | string)[]) {
  return requestEnvelope({
    url: `/post/article/${id}`,
    method: 'delete'
  });
}
