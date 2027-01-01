import { Module } from '@nestjs/common';
import { PostArticleModule } from './article/article.module';
import { PostAuditModule } from './audit/audit.module';
import { PostSubjectModule } from './subject/subject.module';
import { PostGameModule } from './game/game.module';
import { PostGameSourceModule } from './game-source/game-source.module';
import { PostLikeModule } from './like/like.module';
import { PostCommentModule } from './comment/comment.module';
import { PostCommentLikeModule } from './comment-like/comment-like.module';
import { PostNotifyModule } from './notify/notify.module';
import { PostCollectionModule } from './collection/collection.module';
import { PostFollowModule } from './follow/follow.module';
import { PostReportModule } from './report/report.module';
import { PostFeedbackModule } from './feedback/feedback.module';
import { PostWorkbenchModule } from './workbench/workbench.module';

/**
 * Post 模块（文章、文章审核、专栏、游戏、点赞、评论、评论点赞、互动通知、收藏集、关注、举报、用户反馈和工作台）
 */
@Module({
  imports: [
    PostArticleModule,
    PostAuditModule,
    PostSubjectModule,
    PostGameModule,
    PostGameSourceModule,
    PostLikeModule,
    PostCommentModule,
    PostCommentLikeModule,
    PostNotifyModule,
    PostCollectionModule,
    PostFollowModule,
    PostReportModule,
    PostFeedbackModule,
    PostWorkbenchModule,
  ],
  exports: [
    PostArticleModule,
    PostAuditModule,
    PostSubjectModule,
    PostGameModule,
    PostGameSourceModule,
    PostLikeModule,
    PostCommentModule,
    PostCommentLikeModule,
    PostNotifyModule,
    PostCollectionModule,
    PostFollowModule,
    PostReportModule,
    PostFeedbackModule,
    PostWorkbenchModule,
  ],
})
export class PostModule {}

