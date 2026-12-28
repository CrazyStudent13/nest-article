import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PostGameService } from './game.service';
import { PostGameController } from './game.controller';
import { PostGameEntity } from './entities/game.entity';
import { PostArticleEntity } from '../article/entities/article.entity';

/**
 * 游戏模块（管理端维护的全局游戏目录）
 * PostArticleEntity 经 forFeature 注册（列表/详情实时统计关联文章数量）
 */
@Module({
  imports: [TypeOrmModule.forFeature([PostGameEntity, PostArticleEntity])],
  controllers: [PostGameController],
  providers: [PostGameService],
  exports: [PostGameService],
})
export class PostGameModule {}