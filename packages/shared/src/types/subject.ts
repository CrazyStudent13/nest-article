/**
 * 专栏相关的线格式类型
 *
 * 契约来源（修改任一侧时必须同步）：
 * - apps/server/src/module/post/subject/entities/subject.entity.ts
 * - apps/server/src/module/post/subject/subject.service.ts（articleCount 统计挂载）
 * - apps/server/src/module/post/subject/dto/index.ts（ListPostSubjectDto）
 */
import type { PagingParams } from './api';

/**
 * 专栏线格式类型（PostSubjectEntity 的 JSON 序列化形状）
 *
 * guest 列表/详情端点会以实时统计覆盖 articleCount；为兼容表单模型等
 * 局部场景字段全部可选。状态字段用 string 承载，取值常量见
 * PublishStatusEnum / AuditStatusEnum。
 */
export interface Subject {
  id?: number;
  /** 专栏标题 */
  title?: string;
  desc?: string;
  /** 创建者用户 ID */
  userId?: number;
  /** 封面（相对上传路径，展示时需拼 apiBase） */
  cover?: string;
  /** 作者昵称冗余列 */
  author?: string;
  /** 专栏内文章数量（server 恒返回，guest 端点为实时统计值） */
  articleCount?: number;
  /** 订阅人数（订阅/退订接口与 guest 列表/详情返回） */
  subscriberCount?: number;
  /** 当前登录者是否已订阅（仅登录态返回；游客与专栏作者本人恒 false） */
  isSubscribed?: boolean;
  /** 发布状态，取值见 PublishStatusEnum */
  publishStatus?: string;
  /** 审核状态，取值见 AuditStatusEnum */
  auditStatus?: string;
  scheduledPublishTime?: string | null;
  auditUserId?: number;
  auditTime?: string | null;
  auditRemark?: string;
  sort?: number;
  /** 以下为 BaseEntity 通用列 */
  delFlag?: string;
  /** 数据状态（0 正常 1 停用） */
  status?: string;
  createBy?: string;
  createTime?: string | null;
  updateBy?: string;
  updateTime?: string | null;
  remark?: string;
}

/**
 * 专栏列表查询参数（对应 server ListPostSubjectDto）
 */
export interface SubjectQueryParams extends PagingParams {
  /** 标题模糊搜索 */
  title?: string;
  /** 按创建者用户 ID 过滤 */
  userId?: number;
  /** 取值见 PublishStatusEnum */
  publishStatus?: string;
  /** 取值见 AuditStatusEnum */
  auditStatus?: string;
}
