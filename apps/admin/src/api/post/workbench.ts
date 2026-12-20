import { requestEnvelope } from '@/composables/common/useRequest';

import type { PageResult, PagingParams } from '@nest-article/shared';

/**
 * 工作台待办行（server UNION 归一化行：source/id/摘要/提交人/提交时间 + 已读态）
 * 仅管理端消费，契约类型在本文件内联维护；source 当前枚举 report/feedback/audit（audit 为文章审核记录，
 * 待办行点击跳文章管理页审核队列并直达该记录的审核抽屉）
 */
export interface WorkbenchTodoItem {
  /** 待办源（report 举报 / feedback 反馈 / audit 文章审核） */
  source: 'report' | 'feedback' | 'audit' | string;
  /** 源记录 id */
  id: number;
  /** 摘要（举报取目标快照/理由内容，反馈取 content，审核取提交的文章标题） */
  summary: string;
  /** 提交人用户 id */
  submitterId: number;
  /** 提交人昵称（服务端批查回填，查无时为 null） */
  submitterName: string | null;
  /** 提交时间 */
  submitTime: string;
  /** 办结时间（待办行为 null） */
  finishTime: string | null;
  /** 当前用户已读态（红点+摘要加粗） */
  isRead: boolean;
}

// 工作台待办汇总：一个接口按权限逐项过滤返回（无权限源不出现，前端只渲染拿到的卡片），
// 避免前端并发查各模块列表接口对无权限模块 403 噪音；计数为各业务表待处理状态实时查询，
// 不建通用 todo 表；key 与首页待办卡片映射约定（report/feedback/audit，新增来源时首页 todoMeta 增量加项）
export function getWorkbenchSummary() {
  return requestEnvelope<{ items: Array<{ key: string; count: number }> }>({
    url: '/post/workbench/summary',
    method: 'get'
  });
}

// 工作台统一待办队列（待办/已办双 tab）：有权管理的源 UNION 归一化按提交时间倒序分页；
// 行只读不承载处理（处理交互长在各自管理页），行点击由首页跳对应管理页（status=0 深链）；
// 分页信封额外捎回 tabs 双源徽标计数（有权源全局计数，与列表查询解耦，切筛选徽标不动）
export function listWorkbenchTodos(params: PagingParams & { tab?: string; source?: string }) {
  return requestEnvelope<PageResult<WorkbenchTodoItem> & { tabs: { pending: number; done: number } }>({
    url: '/post/workbench/todos',
    method: 'get',
    params: params
  });
}

// 标记待办已读（行点击时调用；幂等——唯一索引 INSERT IGNORE 兜底，重复标记静默）
export function markTodoRead(data: { source: string; id: number }) {
  return requestEnvelope({
    url: '/post/workbench/read',
    method: 'post',
    data: data
  });
}
