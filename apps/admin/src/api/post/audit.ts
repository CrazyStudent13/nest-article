import { requestEnvelope } from '@/composables/common/useRequest';

// 契约类型来自 @nest-article/shared（server PostAuditService 列表 / 详情 / 人工审核的线格式镜像，与 client 同源）
import type { ArticleAuditDetail, ArticleAuditQueryParams, ArticleAuditRecord, PageResult, ReviewArticleAuditPayload } from '@nest-article/shared';

// 审核队列（管理端）：不传 status 只看待审核，status='all' 为全部状态；
// 待审核保持服务端默认序（AI 风险等级降序、同级按提交时间升序），不接受前端排序参数；列表行不带正文
export function listArticleAudit(query: ArticleAuditQueryParams) {
  return requestEnvelope<PageResult<ArticleAuditRecord>>({
    url: '/post/article/audit/list',
    method: 'get',
    params: query
  });
}

// 审核详情：记录全文（含快照正文）+ 文章当前线上内容 + 同文章历史 + AI 接入状态
// options.showMsg：抽屉轮询 AI 结论时的静默重拉（失败不弹提示，保留上次内容）
export function getArticleAudit(id: number | string, options: { showMsg?: boolean } = {}) {
  return requestEnvelope<ArticleAuditDetail>({
    url: `/post/article/audit/${id}`,
    method: 'get',
    showMsg: options.showMsg
  });
}

// 人工审核：action 取值见 AuditReviewActionEnum（approve 通过并发布 / reject 驳回，remark 为驳回理由、驳回时必填）；
// 终态不可重复处理（服务端按 status='0' 条件更新做乐观锁）
export function reviewArticleAudit(data: ReviewArticleAuditPayload) {
  return requestEnvelope({
    url: '/post/article/audit/review',
    method: 'post',
    data: data
  });
}

// 重新 AI 分析：只对待审核且不在分析中的记录生效，重置后立即触发一次分析
export function reanalyzeArticleAudit(id: number | string) {
  return requestEnvelope({
    url: `/post/article/audit/${id}/reanalyze`,
    method: 'post'
  });
}
