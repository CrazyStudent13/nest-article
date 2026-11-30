import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PostFeedbackService } from './feedback.service';
import { PostFeedbackController } from './feedback.controller';
import { PostFeedbackEntity } from './entities/feedback.entity';
import { PostWorkbenchReadEntity } from '../workbench/entities/workbench-read.entity';
import { UserEntity } from 'src/module/system/user/entities/sys-user.entity';
import { DictModule } from 'src/module/system/dict/dict.module';
import { RedisModule } from 'src/module/common/redis/redis.module';

/**
 * 用户反馈模块
 * forFeature 需同时注册用户实体——管理端列表 attachUserInfo 提交人昵称头像批查依赖，
 * forFeature 仓储不随 @Global 传递（同举报模块的注册口径）；
 * 工作台已读实体：管理列表 isRead 回填（逐条已读链路与工作台共用 30 号表，标记动作复用 POST /post/workbench/read）
 * 显式依赖：DictModule（反馈类型合法性走字典缓存校验）、RedisModule（24h 原子频控计数）
 */
@Module({
  imports: [TypeOrmModule.forFeature([PostFeedbackEntity, UserEntity, PostWorkbenchReadEntity]), DictModule, RedisModule],
  controllers: [PostFeedbackController],
  providers: [PostFeedbackService],
  exports: [PostFeedbackService],
})
export class PostFeedbackModule {}
