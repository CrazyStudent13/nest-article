import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PostGameEntity } from '../game/entities/game.entity';
import { GameSourceSyncEntity } from './entities/game-source-sync.entity';
import { GameSourceController } from './game-source.controller';
import { GameSourceService } from './game-source.service';
import { DlsiteGameSourceProvider } from './dlsite.provider';
import { SteamGameSourceProvider } from './steam.provider';

/**
 * 游戏资料同步模块：支持 Steam 与 DLsite 来源，
 * 定时任务按游戏维度轮转（有 Steam AppID 走 Steam，否则有 DLsite 编号走 DLsite）
 */
@Module({
  imports: [TypeOrmModule.forFeature([PostGameEntity, GameSourceSyncEntity])],
  controllers: [GameSourceController],
  providers: [SteamGameSourceProvider, DlsiteGameSourceProvider, GameSourceService],
  exports: [GameSourceService],
})
export class PostGameSourceModule {}
