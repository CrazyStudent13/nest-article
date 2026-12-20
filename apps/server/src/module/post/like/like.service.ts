import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, ObjectLiteral, Repository, SelectQueryBuilder } from 'typeorm';
import { ResultData } from 'src/common/utils/result';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { applyLike, paginate } from 'src/common/query';
import { PublishStatusEnum, SortRuleEnum, type LikeType } from '@nest-article/shared';
import { PostLikeEntity } from './entities/like.entity';
import { PostArticleEntity } from '../article/entities/article.entity';
import { UserEntity } from 'src/module/system/user/entities/sys-user.entity';
import { ListLikeDto, ListMyLikeDto } from './dto/index';
import { SpacePrivacyService } from 'src/module/system/user/space-privacy.service';

/** 把条件片段拼成 WHERE 子句；没有条件时返回空串 */
const whereSql = (conditions: string[]) => (conditions.length ? `WHERE ${conditions.join(' AND ')}` : '');

/**
 * 点赞管理列表的两条分支（UNION ALL 的两半）：
 * 列的顺序必须完全一致——合并结果的列名取自第一条分支，行拼平也按这个顺序读；
 * 文章赞分支把评论相关列补 NULL，评论赞分支把评论内容 / 评论人 / 被回复人一并联出来。
 * 列序只在这里维护一处，方法体只负责条件与分页，改列时两条分支不容易错位
 */
const articleLikeBranch = (where: string) => `
        SELECT 'article' AS like_type, l.id, l.user_id, l.create_time, l.article_id,
               a.title AS article_title, a.cover AS article_cover, u.nick_name,
               NULL AS comment_id, NULL AS comment_content, NULL AS comment_user_id,
               NULL AS parent_id, NULL AS reply_nick_name, NULL AS comment_nick_name
          FROM post_like l
          LEFT JOIN post_article a ON a.id = l.article_id
          LEFT JOIN sys_user u ON u.user_id = l.user_id
         ${where}`;

const commentLikeBranch = (where: string) => `
        SELECT 'comment' AS like_type, l.id, l.user_id, l.create_time, a.id AS article_id,
               a.title AS article_title, a.cover AS article_cover, u.nick_name,
               l.comment_id, c.content AS comment_content, c.user_id AS comment_user_id,
               c.parent_id, ru.nick_name AS reply_nick_name, cu.nick_name AS comment_nick_name
          FROM post_comment_like l
          LEFT JOIN post_comment c ON c.id = l.comment_id
          LEFT JOIN post_article a ON a.id = c.article_id
          LEFT JOIN sys_user u ON u.user_id = l.user_id
          LEFT JOIN sys_user cu ON cu.user_id = c.user_id
          LEFT JOIN sys_user ru ON ru.user_id = c.reply_user_id
         ${where}`;

/**
 * 「收到的赞」口径：他人点赞我发布的、已发布未删的文章，自赞不计（别名约定：点赞明细 like / 文章 article）。
 * 通知角标（notify.service）与列表（findReceivedList）共用这一个出口——角标数必须能被这条列表清掉，
 * 口径写两份迟早会漂移
 */
export function scopeReceivedArticleLike<T extends ObjectLiteral>(qb: SelectQueryBuilder<T>, userId: number) {
  return qb
    .innerJoin(PostArticleEntity, 'article', 'article.id = like.articleId')
    .where('article.userId = :userId', { userId })
    .andWhere('article.delFlag = :delFlag', { delFlag: '0' })
    .andWhere('article.publishStatus = :publishStatus', { publishStatus: PublishStatusEnum.PUBLISHED })
    // 显式传第二参注册 userId：不依赖同 builder 内其他 where 挂载的同名参数（builder 级共享能跑但脆弱）
    .andWhere('like.userId <> :userId', { userId });
}

/**
 * 点赞服务
 * 写路径（点赞/取消/管理删除）统一走事务，同步维护 post_article.like_num 计数
 */
@Injectable()
export class PostLikeService {
  private readonly logger = new Logger(PostLikeService.name);

  constructor(
    @InjectRepository(PostLikeEntity)
    private readonly likeRepo: Repository<PostLikeEntity>,
    @InjectRepository(PostArticleEntity)
    private readonly articleRepo: Repository<PostArticleEntity>,
    private readonly spacePrivacyService: SpacePrivacyService,
  ) {}

  /**
   * 点赞（幂等：已点赞直接返回当前状态）
   * 仅已发布文章可点赞
   */
  async like(articleId: number, userId: number) {
    const result = await this.articleRepo.manager.transaction(async (manager) => {
      const article = await manager.findOne(PostArticleEntity, {
        where: { id: articleId, delFlag: '0', publishStatus: PublishStatusEnum.PUBLISHED },
      });
      if (!article) {
        throw new BusinessException(500, '文章不存在或未发布');
      }

      // 参数化 INSERT IGNORE + 唯一索引：并发重复点赞静默忽略，天然幂等（affectedRows=0 表示已赞过）
      // 不用 query builder 的 orIgnore：TypeORM 0.3 对实体插入被忽略时仍回写自增 id，会抛错
      const inserted: any = await manager.query('INSERT IGNORE INTO post_like (article_id, user_id) VALUES (?, ?)', [
        articleId,
        userId,
      ]);
      if (inserted?.affectedRows) {
        await manager.increment(PostArticleEntity, { id: articleId }, 'likeNum', 1);
      }

      // 回读最新计数，避免并发下返回过期值
      const fresh = await manager.findOne(PostArticleEntity, { where: { id: articleId }, select: ['likeNum'] });
      return ResultData.ok({ liked: true, likeNum: fresh?.likeNum ?? article.likeNum });
    });
    return result;
  }

  /**
   * 取消点赞（幂等：未点赞直接返回当前状态）
   */
  async unlike(articleId: number, userId: number) {
    return this.articleRepo.manager.transaction(async (manager) => {
      const article = await manager.findOne(PostArticleEntity, {
        where: { id: articleId, delFlag: '0' },
      });
      if (!article) {
        throw new BusinessException(500, '文章不存在');
      }

      const removed = await manager.delete(PostLikeEntity, { articleId, userId });
      if (!removed.affected) {
        return ResultData.ok({ liked: false, likeNum: article.likeNum });
      }

      // 下限 0，防计数漂移后减成负数
      await manager
        .createQueryBuilder()
        .update(PostArticleEntity)
        .set({ likeNum: () => 'GREATEST(like_num - 1, 0)' })
        .where('id = :id', { id: articleId })
        .execute();
      const fresh = await manager.findOne(PostArticleEntity, { where: { id: articleId }, select: ['likeNum'] });
      return ResultData.ok({ liked: false, likeNum: fresh?.likeNum ?? Math.max(0, article.likeNum - 1) });
    });
  }

  /**
   * 当前用户对文章的点赞状态
   */
  async status(articleId: number, userId: number) {
    const liked = await this.likeRepo.findOne({
      where: { articleId, userId },
      select: ['id'],
    });
    return ResultData.ok({ liked: !!liked });
  }

  /**
   * 指定用户的点赞文章列表（个人空间点赞栏，本人/访客共用 guest/list）
   * 排序按点赞时间；行形状对齐 shared 的 LikedArticleItem（文章公开字段 + likeTime）
   */
  async findUserList(userId: number, query: ListMyLikeDto, viewerId?: number) {
    // 空间主人的隐私设置：点赞列表受 like 开关控制，仅本人可穿透
    await this.spacePrivacyService.assertVisible(userId, 'like', viewerId);
    const entity = this.likeRepo.createQueryBuilder('like');
    entity
      .leftJoin(PostArticleEntity, 'article', 'article.id = like.articleId')
      .leftJoin(UserEntity, 'user', 'user.userId = article.userId')
      .addSelect([
        'article.id',
        'article.title',
        'article.desc',
        'article.cover',
        'article.author',
        'article.userId',
        'article.readNum',
        'article.likeNum',
        'article.commentNum',
        'article.publishTime',
        'article.createTime',
        'user.nickName',
      ])
      .where('like.userId = :userId', { userId })
      .andWhere('article.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('article.publishStatus = :publishStatus', { publishStatus: PublishStatusEnum.PUBLISHED });

    applyLike(entity, 'article.title', query.title);

    paginate(entity, query);

    // 排序方向：ascending → 升序，其余（descending 或未传）→ 降序；isAsc 在 DTO 层已被 @IsEnum(SortRuleEnum) 约束，非枚举值进不到这里
    entity.orderBy('like.createTime', query.isAsc === SortRuleEnum.ASCENDING ? 'ASC' : 'DESC');

    const { raw } = await entity.getRawAndEntities();
    const total = await entity.getCount();

    // raw 键格式为「别名_数据库列名」；author 空时回退文章作者的昵称
    const list = raw.map((row: Record<string, any>) => ({
      id: row.article_id,
      title: row.article_title,
      desc: row.article_desc,
      cover: row.article_cover,
      author: row.article_author || row.user_nick_name || '',
      userId: row.article_user_id,
      readNum: row.article_read_num,
      likeNum: row.article_like_num,
      commentNum: row.article_comment_num,
      publishTime: row.article_publish_time,
      createTime: row.article_create_time,
      likeTime: row.like_create_time,
    }));

    return ResultData.ok({ list, total });
  }

  /**
   * 收到的赞（通知中心：他人点赞我发布的文章），联点赞人公开信息与文章标题封面，最新在前
   * 只取已发布未删除的文章；自己给自己点的赞不算接收通知
   */
  async findReceivedList(userId: number, query: ListMyLikeDto) {
    const entity = this.likeRepo.createQueryBuilder('like');
    // 口径与通知角标共用 scopeReceivedArticleLike（自赞不计、只取已发布未删文章）
    scopeReceivedArticleLike(entity, userId)
      .leftJoin(UserEntity, 'liker', 'liker.userId = like.userId')
      .addSelect(['article.id', 'article.title', 'article.desc', 'article.cover', 'liker.nickName', 'liker.avatar']);

    paginate(entity, query);

    entity.orderBy('like.createTime', 'DESC');

    const { raw } = await entity.getRawAndEntities();
    const total = await entity.getCount();

    // raw 键格式为「别名_数据库列名」，别名保留原大小写（liker → liker_nick_name）
    const list = raw.map((row: Record<string, any>) => ({
      id: row.like_id,
      userId: row.like_user_id,
      nickName: row.liker_nick_name || '',
      avatar: row.liker_avatar || null,
      articleId: row.article_id,
      articleTitle: row.article_title || null,
      articleDesc: row.article_desc || null,
      articleCover: row.article_cover || null,
      createTime: row.like_create_time,
    }));

    return ResultData.ok({ list, total });
  }

  /**
   * 点赞管理列表（管理端）：文章赞与评论赞并成一条时间线，最新在前
   * 两类点赞落在两张明细表（post_like / post_comment_like），用 UNION ALL 合并后统一排序分页——
   * 查询构建器的 union 不好控制分页与总数，这里手写两条同构的 SELECT，列的顺序保持一致（结果列名取自第一条分支）。
   * 筛选项在两条分支里落到各自的表别名上（l 点赞明细 / a 文章 / u 点赞人），参数全部用占位符绑定。
   * 两张表的主键各自自增会重号，所以行上带 likeType，删除按类型分流（/post/like/batch 与 /post/commentLike/batch）。
   */
  async findAdminList(query: ListLikeDto) {
    // 关键字一个入口同时搜「文章标题」和「被点赞评论的内容」：文章赞只有标题可比，评论赞标题或内容命中都算。
    // 于是类型、关键字、点赞人、时间四个条件可以任意组合，不必先切到「评论」才能搜评论内容
    const keyword = query.keyword?.trim();
    const keywordValue = keyword ? `%${keyword}%` : '';

    // 两条分支共用的筛选：点赞人 / 点赞时间（落在各自分支的表别名上，参数同名同序）
    const sharedConditions: string[] = [];
    const sharedValues: unknown[] = [];
    if (query.nickName) {
      sharedConditions.push('u.nick_name LIKE ?');
      sharedValues.push(`%${query.nickName}%`);
    }
    if (query.params?.beginTime && query.params?.endTime) {
      sharedConditions.push('l.create_time BETWEEN ? AND ?');
      sharedValues.push(query.params.beginTime, query.params.endTime);
    }

    // 文章赞分支：关键字只可能命中文章标题
    const articleConditions = keyword ? ['a.title LIKE ?', ...sharedConditions] : sharedConditions;
    const articleValues = keyword ? [keywordValue, ...sharedValues] : [...sharedValues];
    // 评论赞分支：文章标题或评论本身命中都算
    const commentConditions = keyword ? ['(c.content LIKE ? OR a.title LIKE ?)', ...sharedConditions] : sharedConditions;
    const commentValues = keyword ? [keywordValue, keywordValue, ...sharedValues] : [...sharedValues];

    const branches: string[] = [];
    const params: unknown[] = [];
    if (query.type !== 'comment') {
      branches.push(articleLikeBranch(whereSql(articleConditions)));
      params.push(...articleValues);
    }
    if (query.type !== 'article') {
      branches.push(commentLikeBranch(whereSql(commentConditions)));
      params.push(...commentValues);
    }

    // type 只可能是 all / article / comment，至少有一条分支；这里不加空结果短路
    const union = branches.map((sql) => `(${sql})`).join(' UNION ALL ');
    const pageSize = query.pageSize ?? 10;
    const offset = pageSize * ((query.pageNum ?? 1) - 1);
    // 同一毫秒里可能有两类点赞：先按类型再按 id 定序，保证翻页稳定
    const rows: Record<string, any>[] = await this.likeRepo.query(
      `SELECT * FROM (${union}) t ORDER BY t.create_time DESC, t.like_type, t.id DESC LIMIT ? OFFSET ?`,
      [...params, pageSize, offset],
    );
    const counts: Array<{ total: number | string }> = await this.likeRepo.query(`SELECT COUNT(*) AS total FROM (${union}) t`, params);

    // 评论已删时 comment_* 为 null（正常情况删评论会级联清掉点赞）；文章赞行的评论相关列恒为 null
    const list = rows.map((row) => ({
      likeType: row.like_type as LikeType,
      id: row.id,
      commentId: row.comment_id ?? null,
      commentContent: row.comment_content ?? null,
      commentUserId: row.comment_user_id ?? null,
      commentNickName: row.comment_nick_name ?? null,
      parentId: row.parent_id ?? null,
      replyNickName: row.reply_nick_name || null,
      articleId: row.article_id ?? null,
      articleTitle: row.article_title ?? null,
      articleCover: row.article_cover ?? null,
      userId: row.user_id,
      nickName: row.nick_name ?? null,
      createTime: row.create_time,
    }));

    return ResultData.ok({ list, total: Number(counts[0]?.total ?? 0) });
  }

  /**
   * 管理端批量删除点赞记录：同步回减对应文章 like_num（下限 0）
   */
  async removeByIds(ids: number[]) {
    return this.articleRepo.manager.transaction(async (manager) => {
      const rows = await manager.find(PostLikeEntity, { where: { id: In(ids) } });
      if (!rows.length) {
        return ResultData.ok();
      }

      await manager.delete(PostLikeEntity, { id: In(rows.map((row) => row.id)) });

      // 按文章聚合回减计数，单篇文章最多减到 0
      const countByArticle = new Map<number, number>();
      rows.forEach((row) => countByArticle.set(row.articleId, (countByArticle.get(row.articleId) || 0) + 1));
      for (const [articleId, count] of countByArticle) {
        await manager
          .createQueryBuilder()
          .update(PostArticleEntity)
          .set({ likeNum: () => `GREATEST(like_num - ${count}, 0)` })
          .where('id = :id', { id: articleId })
          .execute();
      }

      this.logger.log(`管理员删除点赞记录 ${rows.length} 条，涉及文章 ${countByArticle.size} 篇`);
      return ResultData.ok();
    });
  }
}
