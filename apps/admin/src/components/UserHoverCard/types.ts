import type { ActiveUserRestriction } from '@nest-article/shared';

/**
 * 用户悬浮资料卡可消费的用户字段（均为可选，缺省字段自动隐藏或显示占位）。
 * 兼容用户管理列表行（UserEntity 安全输出）以及其它只带部分字段的用户对象。
 */
export interface UserHoverCardUser {
  userId?: number;
  userName?: string | null;
  nickName?: string | null;
  avatar?: string | null;
  signature?: string | null;
  email?: string | null;
  sex?: string | null;
  status?: string | null;
  stopReason?: string | null;
  remark?: string | null;
  createTime?: string | Date | null;
  loginDate?: string | Date | null;
  loginIp?: string | null;
  /** 当前生效处罚（用户列表行回填 activeRestriction） */
  activeRestriction?: ActiveUserRestriction | null;
  /** 预留：手机号字段暂不在资料卡展示 */
  phonenumber?: string | null;
}
