import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PostGameEntity } from '../game/entities/game.entity';
import { GameSourceSyncEntity } from './entities/game-source-sync.entity';
import { GameSourceController } from './game-source.controller';
import { GameSourceService } from './game-source.service';
import { SteamGameSourceProvider } from './steam.provider';

/**
 * 游戏资料同步模块（第一版仅 Steam）：
 * 独立于游戏 CRUD 模块，后续接入 DLsite 等来源只需新增 provider 并扩展同步字段映射
 */
@Module({
  imports: [TypeOrmModule.forFeature([PostGameEntity, GameSourceSyncEntity])],
  controllers: [GameSourceController],
  providers: [SteamGameSourceProvider, GameSourceService],
  exports: [GameSourceService],
})
export class PostGameSourceModule {}
