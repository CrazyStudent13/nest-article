import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { Task } from 'src/common/decorators/task.decorator';
import type {
  GameSyncAutoFilledItem,
  GameSyncConflictEntry,
  GameSyncConflictGroup,
  GameSyncConflictItem,
  GameSyncOverview,
  GameSyncRecordItem,
  GameSyncResult,
  GameSyncSummary,
  GameSyncTriggerType,
} from '@nest-article/shared';
import { PostGameEntity } from '../game/entities/game.entity';
import { ResolveGameSyncConflictDto } from './dto/index';
import { GameSourceSyncEntity } from './entities/game-source-sync.entity';
import {
  buildGameSyncDiff,
  GAME_SYNC_CONFLICT_FIELDS,
  pickNextGameForSchedule,
  type GameSyncConflictField,
  type GameSyncFetched,
} from './game-sync.util';
import { SteamGameSourceProvider } from './steam.provider';

export const GAME_SYNC_BUSY_MESSAGE = '已有同步任务正在执行，请稍后再试';

const SYNC_RECORD_LIMIT = 50;
const ERROR_MESSAGE_MAX_LENGTH = 500;

const trimMessage = (value: string): string => Array.from(value).slice(0, ERROR_MESSAGE_MAX_LENGTH).join('');

const readJsonArray = <T>(value: unknown): T[] => {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
};

@Injectable()
export class GameSourceService {
  private readonly logger = new Logger(GameSourceService.name);
  /** 进程内防重入锁：单次只允许一个同步流程访问 Steam，手动与定时共用 */
  private syncing = false;

  constructor(
    @InjectRepository(PostGameEntity)
    private readonly postGameRepository: Repository<PostGameEntity>,
    @InjectRepository(GameSourceSyncEntity)
    private readonly syncRepository: Repository<GameSourceSyncEntity>,
    private readonly steamProvider: SteamGameSourceProvider,
  ) {}

  /**
   * 同步单个游戏资料：
   * - 空值字段自动写入并记录 autoFilled；已有值不一致保留现值并记录待处理冲突；一致忽略
   * - 每次成功同步（即使没有任何字段变化）都刷新游戏 updateTime（列表「校对时间」）
   * - 抓取失败落一条 failed 记录后抛出异常
   */
  async syncGame(
    gameId: number,
    triggerType: GameSyncTriggerType = 'manual',
    operator = '',
  ): Promise<GameSyncResult> {
    if (this.syncing) {
      throw new BusinessException(500, GAME_SYNC_BUSY_MESSAGE);
    }
    this.syncing = true;
    try {
      return await this.performSync(Number(gameId), triggerType, operator);
    } finally {
      this.syncing = false;
    }
  }

  private async performSync(
    gameId: number,
    triggerType: GameSyncTriggerType,
    operator: string,
  ): Promise<GameSyncResult> {
    const game = await this.postGameRepository.findOne({ where: { id: gameId, delFlag: '0' } });
    if (!game) {
      throw new BusinessException(500, '游戏不存在');
    }
    if (game.steamAppId == null || game.steamAppId <= 0) {
      throw new BusinessException(500, '该游戏未设置 Steam AppID，无法同步');
    }
    const operatorName = operator || 'system';
    const now = new Date();

    let fetched: GameSyncFetched;
    try {
      fetched = await this.steamProvider.fetchGame(game.steamAppId);
    } catch (error) {
      const message = error instanceof BusinessException ? error.msg : (error as Error)?.message || 'Steam 资料获取失败';
      await this.createRecord({
        game,
        status: 'failed',
        errorMessage: message,
        triggerType,
        operator: operatorName,
        syncedAt: now,
      });
      throw error instanceof BusinessException ? error : new BusinessException(500, message);
    }

    const { updates, autoFilled, conflicts } = buildGameSyncDiff(game, fetched);
    await this.postGameRepository.update(
      { id: game.id },
      {
        ...(updates as Partial<PostGameEntity>),
        updateBy: operatorName,
        updateTime: now,
      },
    );
    const record = await this.createRecord({
      game,
      status: 'success',
      triggerType,
      operator: operatorName,
      autoFilled,
      conflicts,
      syncedAt: now,
    });
    return {
      recordId: record.id,
      gameId: game.id,
      gameName: game.name,
      autoFilled,
      conflicts,
    };
  }

  /** 同步摘要（工具条角标） */
  async getSummary(): Promise<GameSyncSummary> {
    const [latestRecords, totalRecords, failedRecords] = await Promise.all([
      this.getLatestRecords(),
      this.syncRepository.count(),
      this.syncRepository.count({ where: { status: 'failed' } }),
    ]);
    return this.buildSummary(latestRecords, totalRecords, failedRecords);
  }

  /** 同步抽屉总览：待处理冲突分组（按游戏取最新记录）+ 最近同步记录（自动补齐审计/失败排查） */
  async getOverview(): Promise<GameSyncOverview> {
    const [latestRecords, recentRecords, totalRecords, failedRecords] = await Promise.all([
      this.getLatestRecords(),
      this.syncRepository.find({ order: { id: 'DESC' }, take: SYNC_RECORD_LIMIT }),
      this.syncRepository.count(),
      this.syncRepository.count({ where: { status: 'failed' } }),
    ]);
    const summary = this.buildSummary(latestRecords, totalRecords, failedRecords);

    const conflictRecords = latestRecords.filter(
      (record) => record.status === 'success' && this.getConflicts(record).length > 0,
    );
    const gameIds = new Set<number>();
    for (const record of [...conflictRecords, ...recentRecords]) {
      if (record.gameId != null) gameIds.add(record.gameId);
    }
    const games = gameIds.size
      ? await this.postGameRepository.find({
          where: { id: In([...gameIds]) },
          select: ['id', 'name', 'icon'],
        })
      : [];
    const gameMap = new Map(games.map((game) => [game.id, game]));

    const conflictGroups: GameSyncConflictGroup[] = conflictRecords.map((record) => {
      const game = gameMap.get(record.gameId);
      return {
        gameId: record.gameId,
        gameName: game?.name || record.gameName || `游戏 #${record.gameId}`,
        gameIcon: game?.icon || record.gameIcon || null,
        recordId: record.id,
        syncedAt: this.toIsoTime(record.syncedAt),
        conflicts: this.getConflicts(record).map<GameSyncConflictEntry>((item) => ({
          ...item,
          recordId: record.id,
        })),
      };
    });

    const records: GameSyncRecordItem[] = recentRecords.map((record) => {
      const game = gameMap.get(record.gameId);
      const conflicts = this.getConflicts(record);
      const autoFilled = readJsonArray<GameSyncAutoFilledItem>(record.autoFilled);
      return {
        id: record.id,
        gameId: record.gameId,
        gameName: game?.name || record.gameName || `游戏 #${record.gameId}`,
        gameIcon: game?.icon || record.gameIcon || null,
        source: record.source,
        triggerType: record.triggerType,
        operator: record.operator || '',
        status: record.status,
        errorMessage: record.errorMessage || null,
        autoFilled,
        autoFilledCount: autoFilled.length,
        conflictCount: conflicts.length,
        pendingConflictCount: conflicts.filter((item) => item.status === 'pending').length,
        syncedAt: this.toIsoTime(record.syncedAt),
      };
    });

    return { summary, conflictGroups, records };
  }

  /** 处理冲突：adopt 把抓取值写入游戏并刷新校对时间；ignore 仅标记忽略；均标记冲突状态 */
  async resolveConflict(dto: ResolveGameSyncConflictDto, operator = '') {
    const record = await this.syncRepository.findOne({ where: { id: dto.recordId } });
    if (!record) {
      throw new BusinessException(500, '同步记录不存在');
    }
    const conflicts = this.getConflicts(record);
    const pending = conflicts.filter((item) => item.status === 'pending');
    if (pending.length === 0) {
      throw new BusinessException(500, '该同步记录没有待处理的冲突');
    }
    const targets = dto.field ? pending.filter((item) => item.field === dto.field) : pending;
    if (targets.length === 0) {
      throw new BusinessException(500, '冲突项不存在或已处理');
    }

    const nextStatus: GameSyncConflictItem['status'] = dto.action === 'adopt' ? 'adopted' : 'ignored';
    const targetFields = new Set(targets.map((item) => item.field));

    if (dto.action === 'adopt') {
      const game = await this.postGameRepository.findOne({ where: { id: record.gameId, delFlag: '0' } });
      if (!game) {
        throw new BusinessException(500, '游戏不存在或已删除，无法采用抓取值');
      }
      const updates: Record<string, string> = {};
      for (const field of targetFields) {
        if (!GAME_SYNC_CONFLICT_FIELDS.includes(field as GameSyncConflictField)) continue;
        const conflict = targets.find((item) => item.field === field);
        if (conflict) updates[field] = conflict.suggestedValue;
      }
      if (Object.keys(updates).length === 0) {
        throw new BusinessException(500, '冲突字段不支持写入');
      }
      await this.postGameRepository.update(
        { id: game.id },
        {
          ...(updates as Partial<PostGameEntity>),
          updateBy: operator,
          updateTime: new Date(),
        },
      );
    }

    const nextConflicts = conflicts.map((item) =>
      item.status === 'pending' && targetFields.has(item.field) ? { ...item, status: nextStatus } : item,
    );
    await this.syncRepository.update({ id: record.id }, { conflicts: nextConflicts });
    return { resolved: targets.length, action: dto.action };
  }

  /**
   * 定时同步任务入口（默认不在 sys_job 种子启用，可在管理端定时任务页按需创建）：
   * 每次只同步一条最久未同步的正常状态 Steam 游戏，建议 Cron 每 10 分钟执行一次慢速轮转
   */
  @Task({
    name: 'task.syncSteamGame',
    description: 'Steam 游戏资料同步（每次只处理一条最久未同步的游戏）',
  })
  async syncOneBySchedule(): Promise<void> {
    if (this.syncing) {
      this.logger.warn('已有游戏资料同步任务正在执行，本次定时同步跳过');
      return;
    }
    const games = await this.postGameRepository
      .createQueryBuilder('game')
      .select(['game.id', 'game.name', 'game.steamAppId'])
      .where('game.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('game.status = :status', { status: '0' })
      .andWhere('game.steamAppId IS NOT NULL')
      .orderBy('game.id', 'ASC')
      .getMany();
    const syncable = games.filter((game) => game.steamAppId != null && game.steamAppId > 0);
    if (syncable.length === 0) {
      this.logger.log('暂无可同步的 Steam 游戏');
      return;
    }

    const rows = await this.syncRepository
      .createQueryBuilder('record')
      .select('record.gameId', 'gameId')
      .addSelect('MAX(record.syncedAt)', 'lastSyncedAt')
      .groupBy('record.gameId')
      .getRawMany<{ gameId: string | number; lastSyncedAt: Date | string | null }>();
    const lastSyncedAtByGame = new Map<number, number>();
    for (const row of rows) {
      const gameId = Number(row.gameId);
      if (!Number.isFinite(gameId)) continue;
      const time = row.lastSyncedAt ? new Date(row.lastSyncedAt).getTime() : 0;
      lastSyncedAtByGame.set(gameId, Number.isFinite(time) ? time : 0);
    }

    const candidate = pickNextGameForSchedule(syncable, lastSyncedAtByGame);
    if (!candidate) return;
    try {
      const result = await this.syncGame(candidate.id, 'schedule', 'system');
      this.logger.log(
        `定时同步游戏「${candidate.name}」完成：自动补齐 ${result.autoFilled.length} 项，冲突 ${result.conflicts.length} 项`,
      );
    } catch (error) {
      if (error instanceof BusinessException && error.msg === GAME_SYNC_BUSY_MESSAGE) {
        this.logger.warn('已有游戏资料同步任务正在执行，本次定时同步跳过');
        return;
      }
      throw error;
    }
  }

  private async createRecord(params: {
    game: PostGameEntity;
    status: 'success' | 'failed';
    errorMessage?: string;
    triggerType: GameSyncTriggerType;
    operator: string;
    autoFilled?: GameSyncAutoFilledItem[];
    conflicts?: GameSyncConflictItem[];
    syncedAt: Date;
  }): Promise<GameSourceSyncEntity> {
    const entity = this.syncRepository.create({
      gameId: params.game.id,
      gameName: params.game.name || '',
      gameIcon: params.game.icon || null,
      source: this.steamProvider.source,
      sourceKey: params.game.steamAppId != null ? String(params.game.steamAppId) : null,
      triggerType: params.triggerType,
      status: params.status,
      errorMessage: params.errorMessage ? trimMessage(params.errorMessage) : null,
      autoFilled: params.autoFilled ?? [],
      conflicts: params.conflicts ?? [],
      operator: params.operator,
      syncedAt: params.syncedAt,
    });
    return this.syncRepository.save(entity);
  }

  /** 每个游戏最新一条同步记录（按最大 ID 取；用于冲突提醒只展示最新快照，避免历史重复） */
  private async getLatestRecords(): Promise<GameSourceSyncEntity[]> {
    const rows = await this.syncRepository
      .createQueryBuilder('record')
      .select('MAX(record.id)', 'id')
      .groupBy('record.gameId')
      .getRawMany<{ id: string | number }>();
    const ids = rows.map((row) => Number(row.id)).filter((id) => Number.isFinite(id));
    if (ids.length === 0) return [];
    return this.syncRepository.find({ where: { id: In(ids) }, order: { id: 'DESC' } });
  }

  private buildSummary(
    latestRecords: GameSourceSyncEntity[],
    totalRecords: number,
    failedRecords: number,
  ): GameSyncSummary {
    let pendingGames = 0;
    let pendingConflicts = 0;
    for (const record of latestRecords) {
      const pending = this.getPendingConflicts(record).length;
      if (pending > 0) {
        pendingGames += 1;
        pendingConflicts += pending;
      }
    }
    return { pendingGames, pendingConflicts, totalRecords, failedRecords };
  }

  private getConflicts(record: GameSourceSyncEntity): GameSyncConflictItem[] {
    return readJsonArray<GameSyncConflictItem>(record.conflicts);
  }

  private getPendingConflicts(record: GameSourceSyncEntity): GameSyncConflictItem[] {
    return this.getConflicts(record).filter((item) => item.status === 'pending');
  }

  private toIsoTime(value: Date | string | null | undefined): string | null {
    if (!value) return null;
    const time = value instanceof Date ? value : new Date(value);
    return Number.isNaN(time.getTime()) ? null : time.toISOString();
  }
}
