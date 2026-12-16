import { requestEnvelope } from '@/composables/common/useRequest';

// 契约类型来自 @nest-article/shared（server DTO 的线格式镜像，与 client 同源）
import type { PageResult, Subject, SubjectQueryParams } from '@nest-article/shared';

// 查询专栏列表
export function listSubject(query: SubjectQueryParams) {
  return requestEnvelope<PageResult<Subject>>({
    url: '/post/subject/list',
    method: 'get',
    params: query
  });
}

// 查询专栏详细
export function getSubject(subjectId: number | string) {
  return requestEnvelope<Subject>({
    url: `/post/subject/${subjectId}`,
    method: 'get'
  });
}

// 新增专栏（title 为 server CreatePostSubjectDto 必填）
export function addSubject(data: Partial<Subject> & { title: string }) {
  return requestEnvelope<Subject>({
    url: '/post/subject',
    method: 'post',
    data: data
  });
}

// 修改专栏（id/title 为 server UpdatePostSubjectDto 必填）
export function updateSubject(data: Partial<Subject> & { id: number; title: string }) {
  return requestEnvelope<Subject>({
    url: '/post/subject',
    method: 'put',
    data: data
  });
}

// 删除专栏（软删除；支持逗号分隔批量 id，useCrud 批量删除直接传 id 数组）
export function delSubject(subjectId: number | string | (number | string)[]) {
  return requestEnvelope({
    url: `/post/subject/${subjectId}`,
    method: 'delete'
  });
}
