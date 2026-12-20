import { requestEnvelope } from '@/composables/common/useRequest';

// 契约类型来自 @nest-article/shared（server DTO 的线格式镜像，与 client 同源）
import type { FeedbackAdminItem, FeedbackHandlePayload, FeedbackQueryParams, PageResult } from '@nest-article/shared';

// 用户反馈管理（交互管理/反馈管理）：列表/处理/批量删除；
// 提交入口在 client（POST /post/feedback 登录即可，无管理端新增）
export function listFeedback(query: FeedbackQueryParams) {
  return requestEnvelope<PageResult<FeedbackAdminItem>>({
    url: '/post/feedback/list',
    method: 'get',
    params: query
  });
}

// 处理反馈：status 1 已回复（replyContent 必填）/ 2 已关闭（replyContent 可选简短说明）；
// 终态不可重复处理（服务端 status='0' 条件更新乐观锁），处理结果走 sys_notice 定向通知（type=4 反馈回复）
export function handleFeedback(id: number | string, data: FeedbackHandlePayload) {
  return requestEnvelope({
    url: `/post/feedback/handle/${id}`,
    method: 'put',
    data: data
  });
}

// 批量删除反馈记录（物理删除，同举报记录口径；支持逗号分隔批量 id）
export function delFeedback(ids: number | string | (number | string)[]) {
  return requestEnvelope({
    url: `/post/feedback/batch/${ids}`,
    method: 'delete'
  });
}
