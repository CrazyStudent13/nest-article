import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OperlogModule } from 'src/module/monitor/operlog/operlog.module';
import { UserEntity } from 'src/module/system/user/entities/sys-user.entity';
import { UserRestrictionEntity } from './entities/user-restriction.entity';
import { UserRestrictionController } from './user-restriction.controller';
import { UserRestrictionService } from './user-restriction.service';

/**
 * 用户发言处罚模块（禁评 / 禁言）
 * 只依赖实体仓储与操作日志，不反向依赖 UserModule / PostModule，避免模块成环；
 * 评论、文章、专栏、审核与举报模块显式 import 本模块并调用校验 / 联动方法。
 */
@Module({
  imports: [TypeOrmModule.forFeature([UserRestrictionEntity, UserEntity]), OperlogModule],
  controllers: [UserRestrictionController],
  providers: [UserRestrictionService],
  exports: [UserRestrictionService],
})
export class UserRestrictionModule {}
