import { In, ObjectLiteral, Repository, SelectQueryBuilder } from 'typeorm';
import { UserEntity } from 'src/module/system/user/entities/sys-user.entity';
import { PostSubjectEntity } from 'src/module/post/subject/entities/subject.entity';
import { PostGameEntity } from 'src/module/post/game/entities/game.entity';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { EDITOR_ROLE_KEY } from 'src/common/constant';

/**
 * 公共查询层工具
 * 收口 service 层反复复制的查询模式：手写分页、LIKE 模糊拼接、逐行用户查询（N+1）、归属校验
 */

/**
 * 分页：pageNum 与 pageSize 同时存在时生效，缺任一则返回全量
 * 与既有 `if (query.pageSize && query.pageNum)` 手写语义保持一致（不补默认值）
 * @param qb 查询构建器（就地追加 skip/take，并原样返回以便链式调用）
 * @param query 携带 pageNum/pageSize 的查询参数
 */
export function paginate<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  query: { pageNum?: number; pageSize?: number },
): SelectQueryBuilder<T> {
  if (query.pageSize && query.pageNum) {
    qb.skip(query.pageSize * (query.pageNum - 1)).take(query.pageSize);
  }
  return qb;
}

/**
 * 模糊搜索：keyword 存在（真值）时追加 `${field} LIKE '%keyword%'` 条件，替代手写 LIKE 拼接
 * 绑定参数名由字段名派生（如 article.title → :article_title_kw），同一构建器多次调用互不覆盖
 * @param qb 查询构建器（就地追加 andWhere，并原样返回以便链式调用）
 * @param field 完整列引用，如 'article.title'
 * @param keyword 模糊关键字，为空时不追加任何条件
 */
export function applyLike<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  field: string,
  keyword?: string,
): SelectQueryBuilder<T> {
  if (keyword) {
    const paramName = `${field.replace(/[^a-zA-Z0-9]/g, '_')}_kw`;
    qb.andWhere(`${field} LIKE :${paramName}`, { [paramName]: `%${keyword}%` });
  }
  return qb;
}

/**
 * 批量回填用户公开信息：一次 IN 批查替代列表逐行 findOne（消 N+1）
 * 行为与既有逐行 findOne 完全一致：
 * - 行的 userId 为空值（0/null/undefined）或查不到对应用户（含已软删用户，此处本就不带 delFlag 过滤）时，目标字段回填 null；
 * - 查到时目标字段为仅含 select 声明字段的普通对象（与原对象字面量回填形状一致）。
 * @param list 带 userId 的行数组
 * @param userRepository 用户实体仓库
 * @param opts.select 批查用户时 select 的公开字段，默认 ['userId', 'nickName', 'avatar']
 * @param opts.field 用户信息回填到行上的目标字段名，默认 'userInfo'
 * @returns 新行数组（每行浅拷贝并追加目标字段），不修改入参行
 */
export async function attachUserInfo<T extends { userId?: number | null }>(
  list: T[],
  userRepository: Repository<UserEntity>,
  opts?: {
    select?: string[];
    field?: string;
  },
): Promise<Array<T & Record<string, any>>> {
  const selectFields = opts?.select ?? ['userId', 'nickName', 'avatar'];
  const targetField = opts?.field ?? 'userInfo';

  // 去重后批查；userId 假值直接排除（与原逐行 if (item.userId) 跳过逻辑一致）
  const userIds = [...new Set(list.map((item) => item.userId).filter(Boolean))];
  const userMap = new Map<number, Record<string, any>>();

  if (userIds.length > 0) {
    const users = await userRepository.find({
      where: { userId: In(userIds) },
      select: selectFields as any,
    });
    for (const user of users) {
      // 与原回填对象字面量一致：仅保留 select 声明的字段
      const info: Record<string, any> = {};
      for (const key of selectFields) {
        info[key] = user[key];
      }
      userMap.set(user.userId, info);
    }
  }

  return list.map((item) => ({
    ...item,
    [targetField]: userMap.get(item.userId) ?? null,
  }));
}

/**
 * 归属校验：管理员放行，否则仅资源本人放行
 * 判定与既有 `user.roles?.includes('admin')` + `entity.userId !== user.user.userId` 组合完全一致。
 * 返回是否放行（布尔值而非抛错），403 文案由调用方自行决定并 throw BusinessException（统一错误协议已全量迁移，
 * 由 AllExceptionsFilter 统一出 {code,msg,data} 信封）——各调用点文案不同（如"无权修改此文章"/"无权发布此文章"）
 * @param user 当前登录用户（UserDto 结构）
 * @param entity 携带创建者 userId 的资源行
 */
export function assertOwnership(
  user: { user?: { userId?: number }; roles?: string[] },
  entity: { userId?: number },
): boolean {
  if (user?.roles?.includes('admin')) {
    return true;
  }
  return entity.userId === user?.user?.userId;
}

/**
 * 是否内容管理角色：超管或编辑
 */
export function isContentManager(user: { roles?: string[] }): boolean {
  return !!user?.roles?.some((role) => role === 'admin' || role === EDITOR_ROLE_KEY);
}

/**
 * 内容管理归属校验：超管/编辑放行，否则仅资源本人放行
 * 供文章、专栏的修改与上下架使用；删除类动作与收藏集等个人数据仍走 assertOwnership（仅超管放行）——
 * 删除须管理员拍板，编辑不因内容管理身份获得删除他人内容或改动他人收藏集的能力
 * @param user 当前登录用户（UserDto 结构）
 * @param entity 携带创建者 userId 的资源行
 */
export function assertContentOwnership(
  user: { user?: { userId?: number }; roles?: string[] },
  entity: { userId?: number },
): boolean {
  if (isContentManager(user)) {
    return true;
  }
  return entity.userId === user?.user?.userId;
}

/**
 * 服务层权限判断（与 PermissionGuard.hasPermission 同口径）：'*:*:*' 通配（超级管理员）或精确匹配。
 * 守卫只做端点准入；service 内的条件性放开（如文章状态编辑按权限串分支）用本函数复判——
 * 直接 `permissions.includes('xxx')` 会把 '*:*:*' 的超级管理员误判成无权限（2026-11-25 管理端恢复上架被 403 实测）
 * @param user 当前登录用户（UserDto 结构，permissions 为登录时快照）
 * @param permission 权限串
 */
export function hasPermission(user: { permissions?: string[] }, permission: string): boolean {
  const ALL_PERMISSION = '*:*:*';
  const permissions = user?.permissions || [];
  return permissions.includes(ALL_PERMISSION) || permissions.includes(permission);
}

/**
 * 校验文章关联专栏的存在性与归属：
 * subjectId 非空且非 0 时要求专栏存在且未软删（delFlag='0'），且 subject.userId === 文章作者 userId；
 * 仅内容管理角色放行（超管/编辑，isContentManager；不以 post:subject:edit 放行，
 * 因普通 member 角色同样持有 post:subject:edit 用于编辑自己的专栏）
 * 文章创建 / 更新 / 提交审核共用（原为 PostArticleService 私有方法，文章审核接入时抽出）
 * @param subjectRepo 专栏仓储
 * @param subjectId 目标专栏 id（空值或 0 表示未归类，直接放行）
 * @param authorUserId 文章作者 userId（归属以作者而非操作者为准）
 * @param operator 操作者
 */
export async function assertValidSubject(
  subjectRepo: Repository<PostSubjectEntity>,
  subjectId: number | null | undefined,
  authorUserId: number,
  operator: { roles?: string[] },
): Promise<void> {
  if (!subjectId) {
    return;
  }

  const subject = await subjectRepo.findOne({
    where: { id: subjectId, delFlag: '0' },
    select: ['id', 'userId'],
  });
  if (!subject) {
    throw new BusinessException(400, '专栏不存在');
  }

  if (!isContentManager(operator) && subject.userId !== authorUserId) {
    throw new BusinessException(403, '无权将文章关联到他人专栏');
  }
}

/**
 * 校验文章关联游戏的存在性与可用状态：
 * gameId 非空且非 0 时要求游戏存在、未软删（delFlag='0'）且正常（status='0'）。
 * 游戏库是管理端维护的全局目录（无归属用户），任何作者都可关联，不做归属校验（区别于专栏）。
 * 文章创建 / 更新 / 提交审核共用
 * @param gameRepo 游戏仓储
 * @param gameId 目标游戏 id（空值或 0 表示未关联，直接放行）
 */
export async function assertValidGame(
  gameRepo: Repository<PostGameEntity>,
  gameId: number | null | undefined,
): Promise<void> {
  if (!gameId) {
    return;
  }

  const game = await gameRepo.findOne({
    where: { id: gameId, delFlag: '0', status: '0' },
    select: ['id'],
  });
  if (!game) {
    throw new BusinessException(400, '游戏不存在或已停用');
  }
}
