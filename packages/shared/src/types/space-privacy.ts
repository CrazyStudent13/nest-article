/**
 * 个人空间隐私设置：控制访客能否看到空间里的可配置模块（收藏集/关注/粉丝/点赞）。
 * 文章、专栏始终公开，邮箱始终仅本人可见，均不在此配置范围内。
 * true = 所有人可见，false = 仅自己可见；未设置（null/undefined）全部公开。
 * 已有配置损坏、缺字段或字段非布尔时，对应模块保守回落为仅自己可见，避免隐私配置失效后反向公开。
 */
export const SPACE_PRIVACY_KEYS = ['collect', 'follow', 'fans', 'like'] as const;

export type SpacePrivacyModule = (typeof SPACE_PRIVACY_KEYS)[number];

export type SpacePrivacySettings = Record<SpacePrivacyModule, boolean>;

export const DEFAULT_SPACE_PRIVACY: SpacePrivacySettings = {
  collect: true,
  follow: true,
  fans: true,
  like: true,
};

export const PRIVATE_SPACE_PRIVACY: SpacePrivacySettings = {
  collect: false,
  follow: false,
  fans: false,
  like: false,
};

export const isSpacePrivacyModule = (key: string): key is SpacePrivacyModule =>
  (SPACE_PRIVACY_KEYS as readonly string[]).includes(key);

/**
 * 把未知输入收敛成合法的完整设置。
 * 只有 null/undefined 视为“从未设置”并回落全公开；非对象、缺字段、非布尔值按 fail-closed 处理。
 */
export const normalizeSpacePrivacy = (input: unknown): SpacePrivacySettings => {
  if (input == null) {
    return { ...DEFAULT_SPACE_PRIVACY };
  }
  if (typeof input !== 'object' || Array.isArray(input)) {
    return { ...PRIVATE_SPACE_PRIVACY };
  }
  const record = input as Record<string, unknown>;
  const settings: SpacePrivacySettings = { ...PRIVATE_SPACE_PRIVACY };
  for (const key of SPACE_PRIVACY_KEYS) {
    if (typeof record[key] === 'boolean') {
      settings[key] = record[key] as boolean;
    }
  }
  return settings;
};
