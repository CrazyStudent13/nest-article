import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PostAuditService } from './audit.service';
import { PostAuditController } from './audit.controller';
import { PostAuditRuleService } from './audit-rule.service';
import { PostAuditRuleController } from './audit-rule.controller';
import { AuditAiProvider } from './ai/openai-compatible.provider';
import { PostAuditAiAnalyzer } from './ai/audit-ai.analyzer';
import { PostAuditAiWorker } from './ai/audit-ai.worker';
import { AiAuditConfigService } from './ai/ai-config.service';
import { PostArticleScheduleService } from './publish-schedule.service';
import { PostArticleScheduleWorker } from './publish-schedule.worker';
import { PostArticleAuditEntity } from './entities/audit.entity';
import { PostArticleAuditRuleEntity } from './entities/audit-rule.entity';
import { PostAiAuditConfigEntity } from './entities/ai-config.entity';
import { PostArticleEntity } from '../article/entities/article.entity';
import { PostSubjectEntity } from '../subject/entities/subject.entity';
import { PostGameEntity } from '../game/entities/game.entity';
import { UserEntity } from 'src/module/system/user/entities/sys-user.entity';
import { RedisModule } from 'src/module/common/redis/redis.module';
import { UserRestrictionModule } from 'src/module/system/restriction/user-restriction.module';

/**
 * 文章审核模块
 * 审核记录驱动文章的发布与审核状态：作者提交 / 撤回，管理端队列 / 人工审核；
 * 文章、专栏、用户实体经 forFeature 注册（提交时写文章行与专栏归属校验、列表联作者与审核人昵称），
 * 只用仓储、不反向依赖文章模块（文章模块依赖本模块）；RedisModule 显式依赖（提交频控与并发锁）
 *
 * AI 辅助（ai/ 目录）：Provider 负责调 OpenAI 兼容接口，Analyzer 负责一次「提示词 → 模型 → 校验」，
 * Worker 在后台轮询给排队中的审核记录补风险结论（只在 AI 启用时启动）；审核规则由 PostAuditRuleService 维护，版本可追溯
 *
 * 定时发布：PostArticleScheduleService 承接到点发布与作者的改时间 / 立即发布 / 取消定时，
 * PostArticleScheduleWorker 轮询调用；文章控制器经 exports 注入该服务（路由挂在 /post/article/schedule）
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([PostArticleAuditEntity, PostArticleAuditRuleEntity, PostAiAuditConfigEntity, PostArticleEntity, PostSubjectEntity, PostGameEntity, UserEntity]),
    RedisModule,
    UserRestrictionModule,
  ],
  controllers: [PostAuditController, PostAuditRuleController],
  providers: [PostAuditService, PostAuditRuleService, AiAuditConfigService, AuditAiProvider, PostAuditAiAnalyzer, PostAuditAiWorker, PostArticleScheduleService, PostArticleScheduleWorker],
  exports: [PostAuditService, PostArticleScheduleService],
})
export class PostAuditModule {}
