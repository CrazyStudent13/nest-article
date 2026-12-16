/**
 * 举报相关的线格式类型
 *
 * 契约来源（修改任一侧时必须同步）：
 * - apps/server/src/module/post/report/report.service.ts（提交/状态查询返回载荷）
 * - apps/server/src/module/post/report/dto/index.ts（ListReportDto/HandleReportDto）
 * - 数据库表 post_report：同一目标同时至多一条待处理举报（uk_reporter_pending 唯一索引 + pending_flag 的 NULL 豁免），
 *   处理完成（成立/驳回）后可再次举报，历史多行共存；
 *   举报理由/目标类型取字典 post_report_reason / post_report_target 的 dictValue；
 *   处理反馈走 sys_notice 定向通知（type=3 举报反馈），前台「系统通知」栏承接
 */
import { ReportStatusEnum } from '../enums';
import type { PagingParams } from './api';

/**
 * 举报目标类型（字典 post_report_target 的 dictValue）
 * 流程能力按值写死在服务端（文章才能下架、用户才能停用），扩评论举报时字典与两侧代码同步加值
 */
export type ReportTargetType = 'post' | 'user'

/**
 * 举报管理列表查询参数（对应 server ListReportDto，管理端 /post/report/list）
 */
export interface ReportQueryParams extends PagingParams {
  /** 举报目标类型（post/user） */
  targetType?: string;
  /** 举报理由（dictValue 精确匹配） */
  reasonType?: string;
  /** 处理状态（0 待处理 1 成立 2 驳回），取值见 ReportStatusEnum */
  status?: string;
  /** 举报人昵称（模糊搜索，联 sys_user） */
  reporterName?: string;
}

/**
 * 举报管理列表行（admin 端，服务端联举报人/处理人昵称 + 目标摘要批查回填 + 工作台已读态）
 */
export interface ReportAdminItem {
  id: number;
  /** 举报目标类型，取值见 ReportTargetType */
  targetType: ReportTargetType | string;
  /** 举报目标 ID（文章 id 或用户 userId） */
  targetId: number;
  /** 举报时的目标快照（标题/昵称，防目标删改后失据） */
  targetSnapshot: string | null;
  /** 举报人用户 ID */
  reporterId: number;
  /** 举报人昵称（服务端联查，用户已删时为 null） */
  reporterName: string | null;
  /** 举报理由（字典 post_report_reason 的 dictValue） */
  reasonType: string;
  /** 补充说明（可空） */
  reasonContent: string | null;
  /** 处理状态（0 待处理 1 成立 2 驳回），取值见 ReportStatusEnum */
  status: ReportStatusEnum | string;
  /** 处置动作（unpublish 下架文章 / disableUser 停用用户 / commentBan 禁评用户 / muteUser 禁言用户，未处置为 null） */
  handleAction: string | null;
  /** 处理备注（未处理为 null） */
  handleRemark: string | null;
  /** 处理人昵称（服务端联查，未处理为 null） */
  handlerName: string | null;
  /** 处理时间（未处理为 null） */
  handleTime: string | null;
  /** 提交时间 */
  createTime: string;
  /** 目标摘要：post 行为文章标题、user 行为 null（服务端批查回填） */
  targetTitle: string | null;
  /** 目标摘要：user 行为被举报人昵称、post 行为 null（服务端批查回填） */
  targetName: string | null;
  /** 当前用户已读态（工作区/管理页共用逐条已读，行内打开处理弹窗即标记） */
  isRead: boolean;
}

/**
 * 处理举报载荷（admin 端 → PUT /post/report/handle/:id）
 * 成立时动作可选（须与目标类型匹配：unpublish 仅 post；disableUser / commentBan / muteUser 仅 user）；驳回不携带动作（服务端强制置空）
 */
export interface ReportHandlePayload {
  /** 处理结论：1 成立 / 2 驳回 */
  status: ReportStatusEnum.UPHELD | ReportStatusEnum.DISMISSED | string;
  /** 处置动作（unpublish 下架文章 / disableUser 停用用户 / commentBan 禁评用户 / muteUser 禁言用户） */
  handleAction?: 'unpublish' | 'disableUser' | 'commentBan' | 'muteUser' | string;
  /** 处理备注 */
  handleRemark?: string;
  /** 停用原因（仅 disableUser 动作生效） */
  stopReason?: string;
  /** 处罚时长（仅 commentBan / muteUser 动作生效，取值同 UserRestrictionDurationEnum） */
  restrictionDuration?: string;
  /** 自定义截止时间（仅 restrictionDuration=custom 且 user 目标处罚动作生效） */
  restrictionEndTime?: string;
  /** 对用户展示的处罚原因（仅 commentBan / muteUser 动作生效；未传用默认文案） */
  restrictionReason?: string;
}
