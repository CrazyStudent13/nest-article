/**
 * 用户禁评 / 禁言相关的线格式契约
 *
 * 契约来源（修改任一侧时必须同步）：
 * - apps/server/src/module/system/restriction（实体字段、管理接口载荷、/getInfo 与 604 data）
 * - apps/admin/src/api/system/restriction.ts、apps/client/composables/auth/useUser.ts
 * - 数据库表 sys_user_restriction
 */
import type {
  UserRestrictionDurationEnum,
  UserRestrictionStatusEnum,
  UserRestrictionTypeEnum,
} from '../enums';

/** 用户可见的当前生效处罚（/getInfo 顶层 restriction 与 604 data.restriction 同一形状） */
export interface ActiveUserRestriction {
  id: number;
  /** comment = 禁评；mute = 禁言 */
  type: UserRestrictionTypeEnum | string;
  /** 对用户展示的处罚原因 */
  reason: string;
  /** 生效时间（ISO 字符串） */
  startTime: string;
  /** 到期时间（ISO 字符串）；null = 永久 */
  endTime: string | null;
}

/** 管理端处罚记录列表行（GET /system/restriction/list） */
export interface UserRestrictionAdminItem extends ActiveUserRestriction {
  userId: number;
  userNickName: string | null;
  userName: string | null;
  /** 被处罚用户的资料摘要（列表页悬浮 UserHoverCard 用；用户已删除时为空） */
  userInfo?: UserRestrictionTargetInfo | null;
  /** 操作管理员 userId / 昵称（服务端联查） */
  grantedBy: number;
  grantedByName: string | null;
  /** manual = 手动处罚；report = 举报处理联动 */
  source: 'manual' | 'report' | string;
  /** source=report 时对应 post_report.id */
  sourceId: number | null;
  /** 由服务端时间推导的状态：active / expired / revoked */
  status: UserRestrictionStatusEnum | string;
  revokedAt: string | null;
  revokedBy: number | null;
  revokedByName: string | null;
  revokeReason: string | null;
  createTime: string;
}

/** 处罚记录列表随行返回的被处罚用户资料（字段与 admin UserHoverCardUser 对齐） */
export interface UserRestrictionTargetInfo {
  userId: number;
  userName: string | null;
  nickName: string | null;
  avatar: string | null;
  signature: string | null;
  email: string | null;
  sex: string | null;
  status: string | null;
  stopReason: string | null;
  remark: string | null;
  createTime: string | null;
  loginDate: string | null;
  loginIp: string | null;
  /** 该用户当前实际生效的处罚（可能与当前历史行无关） */
  activeRestriction: ActiveUserRestriction | null;
}

/** 新增处罚载荷（POST /system/restriction） */
export interface UserRestrictionGrantPayload {
  userId: number;
  type: UserRestrictionTypeEnum | string;
  reason: string;
  /** 预设时长或 custom（custom 时必须同时传 endTime） */
  duration: UserRestrictionDurationEnum | string;
  /** 自定义截止时间（ISO 8601）；仅 duration=custom 时生效 */
  endTime?: string;
}

/** 用户管理列表行补充的当前生效处罚摘要（GET /system/user/list） */
export interface UserRestrictionSummary {
  id: number;
  type: UserRestrictionTypeEnum | string;
  reason: string;
  startTime: string;
  endTime: string | null;
}
