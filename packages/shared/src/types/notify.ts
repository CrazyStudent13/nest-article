/**
 * 互动通知相关的线格式类型
 *
 * 契约来源（修改任一侧时必须同步）：
 * - apps/server/src/module/post/notify/notify.service.ts（未读计数/已读水位打点）
 * - apps/server/src/module/post/comment/comment.service.ts findReceivedList（收到的评论流）
 * - 数据库表 post_notify_read：每用户每分类一行水位（联合主键），不逐条打已读标记
 */

/**
 * 未读计数（头部铃铛红标）
 * comment=收到的评论 like=收到的赞 collect=收到的收藏 follow=收到的关注
 * update=更新通知（我订阅的专栏 / 我关注的作者在订阅、关注之后发布的新文章，非作者本人）
 * system=系统通知（sys_notice 生效中的全员公告 + 发给我的定向通知，如举报反馈）
 * total=以上六类合计
 */
export interface NotifyUnreadCount {
  comment: number;
  like: number;
  collect: number;
  follow: number;
  update: number;
  system: number;
  total: number;
}

/**
 * 「更新通知」列表行（通知中心更新通知栏）：
 * 我订阅的专栏 / 我关注的作者在订阅、关注之后发布的新文章（不含自己写的），
 * 两类来源按文章去重合并，最新发布在前
 */
export interface UpdateNoticeItem {
  /** 文章 ID（列表 key） */
  articleId: number;
  articleTitle: string | null;
  articleDesc?: string | null;
  articleCover?: string | null;
  /** 文章作者昵称（冗余列） */
  author?: string | null;
  /** 文章作者用户 ID（关注来源行跳个人空间） */
  authorId: number;
  publishTime?: string | null;
  /** 所属专栏（未归类为 0） */
  subjectId: number;
  /** 所属专栏标题（专栏已删/未发布时为 null） */
  subjectTitle: string | null;
  /** 是否因「订阅了该文章所属专栏且在订阅后发布」命中 */
  viaSubject: boolean;
  /** 是否因「关注了该文章作者且在关注后发布」命中（两类都命中时优先展示专栏文案） */
  viaFollow: boolean;
}

/**
 * 「收到的评论」列表行（通知中心评论栏）：他人评论我发布的文章或回复我的评论
 * replyUserId 等于当前用户即「回复了我的评论」，否则为「评论了我的文章/回复了他人」
 */
export interface ReceivedCommentItem {
  /** 评论记录 id（列表 key） */
  id: number;
  /** 评论人用户 ID（互动发起者，跳个人空间） */
  userId: number;
  nickName: string;
  avatar?: string | null;
  /** 所属文章 */
  articleId: number;
  /** 文章标题（文章已删/下架时该行不出现在列表中，标题由文章表联查） */
  articleTitle: string | null;
  /** 文章简介（通知中心行展示用，文章表联查） */
  articleDesc?: string | null;
  articleCover?: string | null;
  /** 评论内容 */
  content: string;
  createTime?: string | null;
  /** 被回复的评论 id（根评论为 null） */
  parentId?: number | null;
  /** 被回复评论的作者用户 id（冗余，判定「回复了我的评论」用） */
  replyUserId?: number | null;
  /** 被回复人的昵称（服务端联查，展示用） */
  replyNickName?: string | null;
  /** 被回复评论的内容（父评论，服务端联查；回复行首行摘要 + tooltip 全文展示用） */
  parentContent?: string | null;
}
