import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PostCommentLikeService } from './comment-like.service';
import { PostCommentLikeController } from './comment-like.controller';
import { PostCommentLikeEntity } from './entities/comment-like.entity';
import { PostCommentEntity } from '../comment/entities/comment.entity';

/**
 * 评论点赞模块
 * forFeature 需同时注册 PostCommentEntity——forFeature 仓储不随 @Global 传递，
 * 点赞前置校验要联评论与文章判断可见性
 */
@Module({
  imports: [TypeOrmModule.forFeature([PostCommentLikeEntity, PostCommentEntity])],
  controllers: [PostCommentLikeController],
  providers: [PostCommentLikeService],
  exports: [PostCommentLikeService],
})
export class PostCommentLikeModule {}
