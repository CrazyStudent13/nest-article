import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserEntity } from './entities/sys-user.entity';
import { SpacePrivacyService } from './space-privacy.service';

/**
 * 个人空间隐私模块：只依赖 UserEntity 仓储，供用户模块与各 post 公开端点（关注/点赞/收藏/专栏订阅）复用，
 * 避免 post 模块反向导入 UserModule 形成循环依赖
 */
@Module({
  imports: [TypeOrmModule.forFeature([UserEntity])],
  providers: [SpacePrivacyService],
  exports: [SpacePrivacyService],
})
export class SpacePrivacyModule {}
