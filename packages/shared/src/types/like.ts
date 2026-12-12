/**
 * 点赞相关的线格式类型
 *
 * 契约来源（修改任一侧时必须同步）：
 * - apps/server/src/module/post/like/like.service.ts（like/unlike 返回载荷）
 * - apps/server/src/module/post/like/dto/index.ts（ListLikeDto）
 * - 数据库表 post_like：一人一文一条记录（uk_article_user），取消即物理删除
 */
import type { PagingParams } from './api';
import type { Article } from './article';

/**
 * 点赞动作返回载荷（点赞/取消共用，返回动作后的最新状态与计数）
 */
export interface LikeActionResult {
  /** 动作完成后当前用户是否处于已点赞状态 */
  liked: boolean;
  /** 动作完成后文章的点赞总数 */
  likeNum: number;
}

/**
 * 「我的点赞」列表行：已发布文章的公开线格式 + 点赞时间
 * （个人空间点赞栏展示用，排序默认按 likeTime 倒序）
 */
export interface LikedArticleItem extends Article {
  /** 当前用户这条点赞记录的时间 */
  likeTime?: string | null;
}

/**
 * 「收到的赞」通知行（通知中心赞和收藏栏）：他人点赞了我发布的文章
 * 文章已删除或下架时不出现在列表中，标题由文章表联查
 */
export interface ReceivedLikeItem {
  /** 点赞记录 id（列表 key） */
  id: number;
  /** 点赞人 userID（跳个人空间） */
  userId: number;
  nickName: string;
  avatar?: string | null;
  /** 被点赞的文章 */
  articleId: number;
  articleTitle: string | null;
  /** 文章简介（通知中心行展示用，文章表联查） */
  articleDesc?: string | null;
  articleCover?: string | null;
  /** 点赞时间 */
  createTime: string;
}

/**
 * 点赞管理列表查询参数（对应 server ListLikeDto，管理端 /post/like/list）
 */
export interface LikeQueryParams extends PagingParams {
  /** 文章标题（模糊搜索，联 post_article） */
  title?: string;
  /** 点赞人昵称（模糊搜索，联 sys_user） */
  nickName?: string;
}

/**
 * 点赞管理列表行（admin 端，服务端联文章标题/封面与点赞人昵称拼平）
 */
export interface LikeAdminItem {
  id: number;
  articleId: number;
  /** 点赞人用户 ID */
  userId: number;
  createTime: string;
  /** 文章标题（文章已删时为 null） */
  articleTitle: string | null;
  /** 文章封面（文章已删时为 null） */
  articleCover: string | null;
  /** 点赞人昵称（用户已删时为 null） */
  nickName: string | null;
}

/**
 * 评论点赞相关的线格式类型
 *
 * 契约来源（修改任一侧时必须同步）：
 * - apps/server/src/module/post/comment-like/comment-like.service.ts（动作/状态/收到的赞/管理列表返回载荷）
 * - apps/server/src/module/post/comment-like/dto/index.ts（ListCommentLikeDto / ListMyCommentLikeDto / CommentLikeStatusDto）
 * - 数据库表 post_comment_like：一人对一条评论只有一条点赞记录（uk_comment_user），取消即物理删除；
 *   点赞数不落冗余列，读时 COUNT（与粉丝数同口径）
 */

/**
 * 评论点赞动作返回载荷（点赞/取消共用，返回动作后的最新状态与该评论的点赞总数）
 */
export interface CommentLikeActionResult {
  /** 动作完成后当前用户是否处于已点赞状态 */
  liked: boolean;
  /** 动作完成后该评论的点赞总数（读时 COUNT） */
  likeCount: number;
}

/**
 * 批量点赞状态返回：当前用户在一批评论中已赞过的评论 id
 */
export interface CommentLikeStatusResult {
  likedIds: number[];
}

/**
 * 「收到的评论赞」通知行（通知中心赞和收藏栏）：他人点赞了我发表的评论
 * 所属文章已删除或下架时不出现在列表中，文章标题由文章表联查
 */
export interface ReceivedCommentLikeItem {
  /** 点赞记录 id（列表 key） */
  id: number;
  /** 点赞人 userID（跳个人空间） */
  userId: number;
  nickName: string;
  avatar?: string | null;
  /** 被点赞的评论 id（跳文章评论区定位用） */
  commentId: number;
  /** 被点赞的评论内容 */
  commentContent: string;
  /** 所属文章 */
  articleId: number;
  articleTitle: string | null;
  /** 文章封面（通知中心行缩略图） */
  articleCover?: string | null;
  /** 点赞时间 */
  createTime: string;
}

/**
 * 评论点赞管理列表查询参数（对应 server ListCommentLikeDto，管理端 /post/commentLike/list）
 */
export interface CommentLikeQueryParams extends PagingParams {
  /** 所属文章标题（模糊搜索，联 post_article） */
  title?: string;
  /** 被点赞评论的内容（模糊搜索，联 post_comment） */
  content?: string;
  /** 点赞人昵称（模糊搜索，联 sys_user） */
  nickName?: string;
}

/**
 * 评论点赞管理列表行（admin 端，服务端联评论内容/评论人与文章标题、点赞人昵称拼平）
 */
export interface CommentLikeAdminItem {
  id: number;
  /** 被点赞的评论 id */
  commentId: number;
  /** 被点赞评论的内容（评论已删时为 null；正常情况下删评论会级联清掉点赞记录） */
  commentContent: string | null;
  /** 评论人用户 ID */
  commentUserId: number | null;
  /** 评论人昵称（用户已删时为 null） */
  commentNickName: string | null;
  /** 被回复的评论 id（根评论为 null） */
  parentId: number | null;
  /** 被回复人的昵称（服务端联查，根评论/被回复人已删时为 null） */
  replyNickName: string | null;
  /** 所属文章 id */
  articleId: number | null;
  /** 所属文章标题（文章已删时为 null） */
  articleTitle: string | null;
  /** 点赞人用户 ID */
  userId: number;
  /** 点赞人昵称（用户已删时为 null） */
  nickName: string | null;
  createTime: string;
}
