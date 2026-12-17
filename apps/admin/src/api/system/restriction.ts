import { requestEnvelope } from '@/composables/common/useRequest';

import type {
  PageResult,
  UserRestrictionAdminItem,
  UserRestrictionGrantPayload
} from '@nest-article/shared';

export interface UserRestrictionQuery {
  pageNum?: number;
  pageSize?: number;
  userId?: number;
  /** 被处罚用户关键词（昵称或登录账号，模糊） */
  keyword?: string;
  type?: string;
  status?: string;
  source?: string;
  params?: { beginTime?: string; endTime?: string };
}

/** 处罚记录分页（GET /system/restriction/list） */
export function listRestrictions(query: UserRestrictionQuery) {
  return requestEnvelope<PageResult<UserRestrictionAdminItem>>({
    url: '/system/restriction/list',
    method: 'get',
    params: query
  });
}

/** 新增禁评 / 禁言（POST /system/restriction） */
export function grantRestriction(data: UserRestrictionGrantPayload) {
  return requestEnvelope<{ id: number }>({
    url: '/system/restriction',
    method: 'post',
    data
  });
}

/** 提前解除生效中的处罚（PUT /system/restriction/:id/revoke） */
export function revokeRestriction(id: number, reason?: string) {
  return requestEnvelope<void>({
    url: `/system/restriction/${id}/revoke`,
    method: 'put',
    data: reason ? { reason } : {}
  });
}
