import { requestEnvelope } from '@/composables/common/useRequest';

// 契约类型来自 @nest-article/shared（server DTO 的线格式镜像，与 client 同源）
import type {
  CollectionAdminItem,
  CollectionArticleItem,
  CollectionArticleQueryParams,
  CollectionQueryParams,
  PageResult
} from '@nest-article/shared';

// 查询收藏集列表（管理端，创建者信息为拼平 nickName）
export function listCollection(query: CollectionQueryParams) {
  return requestEnvelope<PageResult<CollectionAdminItem>>({
    url: '/post/collection/list',
    method: 'get',
    params: query
  });
}

// 收藏集内文章列表（guest 接口，管理员会话可查看私密集）
export function listCollectionArticles(query: CollectionArticleQueryParams) {
  return requestEnvelope<PageResult<CollectionArticleItem>>({
    url: '/post/collection/guest/articles',
    method: 'get',
    params: query
  });
}

// 批量删除收藏集（软删集行 + 物理清收藏/订阅关系 + 回减文章 collect_num；支持逗号分隔批量 id）
export function delCollection(ids: number | string | (number | string)[]) {
  return requestEnvelope({
    url: `/post/collection/batch/${ids}`,
    method: 'delete'
  });
}
