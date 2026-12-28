import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PostArticleService } from './article.service';
import { PostArticleController } from './article.controller';
import { PostArticleEntity } from './entities/article.entity';

import { UserEntity } from 'src/module/system/user/entities/sys-user.entity';
import { PostReportEntity } from '../report/entities/report.entity';
import { PostFollowEntity } from '../follow/entities/follow.entity';
import { PostSubjectEntity } from '../subject/entities/subject.entity';
import { PostGameEntity } from '../game/entities/game.entity';
import { RedisModule } from 'src/module/common/redis/redis.module';
import { PostAuditModule } from '../audit/audit.module';
import { UserRestrictionModule } from 'src/module/system/restriction/user-restriction.module';

/**
 * 文章模块
 * UserEntity 经 forFeature 声明式注册（作者信息回填查询），不 import UserModule
 * PostReportEntity 经 forFeature 注册（作者自行恢复发布时校验是否存在成立的举报下架记录）
 * PostFollowEntity 经 forFeature 注册（关注 feed 的 inner join 目标）
 * PostSubjectEntity 经 forFeature 注册（create/update 校验 subjectId 存在性与归属）
 * PostGameEntity 经 forFeature 注册（create/update 校验 gameId 存在性与可用状态）
 * RedisModule 显式依赖：RedisService 用于阅读上报防刷去重
 * PostAuditModule：发布与审核状态由审核记录驱动（自动通过记录、发布把关、内容锁定、列表回填）
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([PostArticleEntity, UserEntity, PostReportEntity, PostFollowEntity, PostSubjectEntity, PostGameEntity]),
    RedisModule,
    PostAuditModule,
    UserRestrictionModule,
  ],
  controllers: [PostArticleController],
  providers: [PostArticleService],
  exports: [PostArticleService],
})
export class PostArticleModule {}
