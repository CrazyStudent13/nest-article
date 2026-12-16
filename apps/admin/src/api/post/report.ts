import { requestEnvelope } from '@/composables/common/useRequest';

// 契约类型来自 @nest-article/shared（server DTO 的线格式镜像，与 client 同源）
import type { PageResult, ReportAdminItem, ReportHandlePayload, ReportQueryParams } from '@nest-article/shared';

// 查询举报列表（管理端，服务端联举报人/处理人昵称 + 目标摘要批查回填 + 工作台已读态）
export function listReport(query: ReportQueryParams) {
  return requestEnvelope<PageResult<ReportAdminItem>>({
    url: '/post/report/list',
    method: 'get',
    params: query
  });
}

// 处理举报：结论流转 + 可选处置动作同事务落库（unpublish 下架文章 / disableUser 停用用户，须与目标类型匹配）
export function handleReport(id: number | string, data: ReportHandlePayload) {
  return requestEnvelope({
    url: `/post/report/handle/${id}`,
    method: 'put',
    data: data
  });
}

// 批量删除举报记录（物理删除，同反馈记录口径；支持逗号分隔批量 id）
export function delReport(ids: number | string | (number | string)[]) {
  return requestEnvelope({
    url: `/post/report/batch/${ids}`,
    method: 'delete'
  });
}
