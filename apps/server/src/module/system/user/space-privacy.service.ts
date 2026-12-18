import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DEFAULT_SPACE_PRIVACY, FORBIDDEN_CODE, PRIVATE_SPACE_PRIVACY, SPACE_PRIVACY_KEYS, normalizeSpacePrivacy, type SpacePrivacyModule, type SpacePrivacySettings } from '@nest-article/shared';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { UserEntity } from './entities/sys-user.entity';

const SPACE_PRIVACY_LABELS: Record<SpacePrivacyModule, string> = {
  collect: '收藏集',
  follow: '关注',
  fans: '粉丝',
  like: '点赞',
};

/**
 * 个人空间隐私设置：持久化在 sys_user.space_privacy（JSON 文本，缺省全公开），
 * 读侧走库不入 Redis 快照，保证设置保存后所有访客请求立即按新值生效。
 * 本人读取/更新在个人中心接口，访客空间渲染靠 guest/privacy，隐藏模块的数据接口按 assertVisible 拒绝非本人访问
 */
@Injectable()
export class SpacePrivacyService {
  private readonly logger = new Logger(SpacePrivacyService.name);

  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {}

  /**
   * NULL/空串代表老用户从未设置，继续全公开；已有值损坏时不能静默解除隐藏，按全部仅自己可见兜底并记录告警。
   * 合法 JSON 中缺失或非布尔的字段同样由 normalizeSpacePrivacy fail-closed。
   */
  private parse(raw: string | null | undefined, userId?: number): SpacePrivacySettings {
    if (raw == null || raw === '') {
      return { ...DEFAULT_SPACE_PRIVACY };
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('space privacy must be an object');
      }
      const settings = normalizeSpacePrivacy(parsed);
      const invalidFields = SPACE_PRIVACY_KEYS.filter((key) => typeof (parsed as Record<string, unknown>)[key] !== 'boolean');
      if (invalidFields.length) {
        this.logger.warn(`用户 ${userId ?? '未知'} 的个人空间隐私配置存在缺失或非布尔字段（${invalidFields.join(', ')}），对应模块按仅自己可见处理`);
      }
      return settings;
    } catch {
      this.logger.warn(`用户 ${userId ?? '未知'} 的个人空间隐私配置无法解析，按全部仅自己可见处理`);
      return { ...PRIVATE_SPACE_PRIVACY };
    }
  }

  /** 读取用户的隐私设置（未设置/用户不存在按全公开；已有值损坏或字段缺失按 fail-closed） */
  async getSettings(userId: number): Promise<SpacePrivacySettings> {
    if (!userId || userId < 1) {
      return { ...DEFAULT_SPACE_PRIVACY };
    }
    const row = await this.userRepo.findOne({
      where: { userId, delFlag: '0' },
      select: ['userId', 'spacePrivacy'],
    });
    return this.parse(row?.spacePrivacy, userId);
  }

  /**
   * 列出给定用户中已把指定模块设为仅自己可见的人。
   * 供列表/通知等“一对多投影”在分页前排除隐藏数据；本人永远不隐藏，重复/非法 id 自动忽略。
   * 用户不存在或已软删时与 getSettings 同口径，按全公开处理。
   */
  async findHiddenUserIds(userIds: number[], module: SpacePrivacyModule, viewerId?: number): Promise<number[]> {
    const ids = [...new Set(userIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))].filter((id) => id !== viewerId);
    if (!ids.length) {
      return [];
    }
    const rows = await this.userRepo.find({
      where: { userId: In(ids), delFlag: '0' },
      select: ['userId', 'spacePrivacy'],
    });
    const settingsByUser = new Map(rows.map((row) => [row.userId, this.parse(row.spacePrivacy, row.userId)]));
    return ids.filter((id) => {
      const settings = settingsByUser.get(id);
      return !!settings && !settings[module];
    });
  }

  /**
   * 补丁式更新：只接受合法模块的布尔值，其余字段忽略；返回更新后的完整设置。
   * “读整份 JSON → 合并 → 整份写回”必须持有用户行写锁，否则并发修改不同开关会互相覆盖（丢设置后可能反向公开）。
   */
  async updateSettings(userId: number, patch: Partial<Record<SpacePrivacyModule, unknown>>): Promise<SpacePrivacySettings> {
    return this.userRepo.manager.transaction(async (manager) => {
      const repo = manager.getRepository(UserEntity);
      const row = await repo.findOne({
        where: { userId, delFlag: '0' },
        select: ['userId', 'spacePrivacy'],
        lock: { mode: 'pessimistic_write' },
      });
      if (!row) {
        throw new BusinessException(400, '用户不存在');
      }
      const next = { ...this.parse(row.spacePrivacy, userId) };
      for (const key of SPACE_PRIVACY_KEYS) {
        if (typeof patch?.[key] === 'boolean') {
          next[key] = patch[key] as boolean;
        }
      }
      await repo.update({ userId, delFlag: '0' }, { spacePrivacy: JSON.stringify(next) });
      return next;
    });
  }

  /** 非本人访问被设为「仅自己可见」的模块时拒绝；本人始终放行 */
  async assertVisible(userId: number, module: SpacePrivacyModule, viewerId?: number): Promise<void> {
    if (viewerId && viewerId === userId) {
      return;
    }
    const settings = await this.getSettings(userId);
    if (!settings[module]) {
      throw new BusinessException(FORBIDDEN_CODE, `该用户的${SPACE_PRIVACY_LABELS[module]}仅自己可见`);
    }
  }
}
