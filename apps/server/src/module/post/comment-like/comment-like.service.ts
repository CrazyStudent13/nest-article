import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { ResultData } from 'src/common/utils/result';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { applyLike, paginate } from 'src/common/query';
import { PublishStatusEnum } from '@nest-article/shared';
import { PostCommentLikeEntity } from './entities/comment-like.entity';
import { PostCommentEntity } from '../comment/entities/comment.entity';
import { PostArticleEntity } from '../article/entities/article.entity';
import { UserEntity } from 'src/module/system/user/entities/sys-user.entity';
import { CommentLikeStatusDto, ListCommentLikeDto, ListMyCommentLikeDto } from './dto/index';

/**
 * 评论点赞服务
 * 明细表 post_comment_like：一人一评一条（uk_comment_user + 参数化 INSERT IGNORE 幂等），取消即物理删除。
 * 点赞数不落冗余列，读时 COUNT（同粉丝数口径）——写路径没有计数要维护，
 * 管理端删记录、删评论级联清理都不需要回减
 */
@Injectable()
export class PostCommentLikeService {
  private readonly logger = new Logger(PostCommentLikeService.name);

  constructor(
    @InjectRepository(PostCommentLikeEntity)
    private readonly likeRepo: Repository<PostCommentLikeEntity>,
    @InjectRepository(PostCommentEntity)
    private readonly commentRepo: Repository<PostCommentEntity>,
  ) {}

  /**
   * 点赞（幂等：已点赞直接返回当前状态）
   * 仅已发布未删文章下的评论可点赞，与评论 guest 列表的可见性口径一致
   */
  async like(commentId: number, userId: number) {
    await this.assertLikeable(commentId);

    // 参数化 INSERT IGNORE + 唯一索引：并发重复点赞静默忽略，天然幂等。
    // 不用 query builder 的 orIgnore：TypeORM 0.3 对实体插入被忽略时仍回写自增 id，会抛错（同文章点赞）
    await this.likeRepo.query('INSERT IGNORE INTO post_comment_like (comment_id, user_id) VALUES (?, ?)', [
      commentId,
      userId,
    ]);

    return ResultData.ok({ liked: true, likeCount: await this.countByComment(commentId) });
  }

  /**
   * 取消点赞（幂等：未点赞直接返回当前状态）
   * 不校验评论与文章状态——页面停留期间评论被删/文章下架后，取消点赞应静默成功而不是报错
   */
  async unlike(commentId: number, userId: number) {
    await this.likeRepo.delete({ commentId, userId });
    return ResultData.ok({ liked: false, likeCount: await this.countByComment(commentId) });
  }

  /**
   * 批量点赞状态：当前用户在一批评论中已赞过的评论 id（评论区列表加载后 / 登录态就绪时调用）
   */
  async status(userId: number, dto: CommentLikeStatusDto) {
    const ids = [...new Set(dto.ids)];
    const rows = await this.likeRepo.find({
      where: { userId, commentId: In(ids) },
      select: ['commentId'],
    });
    return ResultData.ok({ likedIds: rows.map((row) => row.commentId) });
  }

  /**
   * 单条评论的点赞数（读时 COUNT）：点赞/取消的动作响应回读最新值，不回传应用层计算值
   */
  private countByComment(commentId: number) {
    return this.likeRepo.count({ where: { commentId } });
  }

  /**
   * 一批评论的点赞数（读时 COUNT，供评论列表拼 likeCount）
   * uk_comment_user 以 comment_id 为前缀，IN + GROUP BY 走索引范围扫描；没有点赞记录的评论不在返回的 Map 里
   */
  async countByComments(commentIds: number[]): Promise<Map<number, number>> {
    const counts = new Map<number, number>();
    const ids = [...new Set(commentIds)];
    if (!ids.length) {
      return counts;
    }
    const rows = await this.likeRepo
      .createQueryBuilder('like')
      .select('like.commentId', 'commentId')
      .addSelect('COUNT(*)', 'cnt')
      .where('like.commentId IN (:...ids)', { ids })
      .groupBy('like.commentId')
      .getRawMany<{ commentId: number | string; cnt: number | string }>();
    rows.forEach((row) => counts.set(Number(row.commentId), Number(row.cnt)));
    return counts;
  }

  /**
   * 收到的评论赞（通知中心「赞和收藏」栏：他人点赞我发表的评论），最新在前
   * 只取已发布未删文章下的评论；自己给自己点的赞不算接收通知。
   * 口径与 notify.service.receivedCommentLikeQb 严格一致——角标数必须能被这条列表清掉
   */
  async findReceivedList(userId: number, query: ListMyCommentLikeDto) {
    const entity = this.likeRepo.createQueryBuilder('like');
    entity
      .innerJoin(PostCommentEntity, 'comment', 'comment.id = like.commentId')
      .innerJoin(PostArticleEntity, 'article', 'article.id = comment.articleId')
      .leftJoin(UserEntity, 'liker', 'liker.userId = like.userId')
      .addSelect(['comment.content', 'article.id', 'article.title', 'article.cover', 'liker.nickName', 'liker.avatar'])
      .where('comment.userId = :userId', { userId })
      .andWhere('article.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('article.publishStatus = :publishStatus', { publishStatus: PublishStatusEnum.PUBLISHED })
      // 显式传第二参注册 userId：不依赖同 builder 内其他 where 挂载的同名参数（同文章点赞的收到的赞）
      .andWhere('like.userId <> :userId', { userId });

    paginate(entity, query);

    entity.orderBy('like.createTime', 'DESC');

    const { raw } = await entity.getRawAndEntities();
    const total = await entity.getCount();

    // raw 键格式为「别名_数据库列名」，别名保留原大小写
    const list = raw.map((row: Record<string, any>) => ({
      id: row.like_id,
      userId: row.like_user_id,
      nickName: row.liker_nick_name || '',
      avatar: row.liker_avatar || null,
      commentId: row.like_comment_id,
      commentContent: row.comment_content,
      articleId: row.article_id,
      articleTitle: row.article_title || null,
      articleCover: row.article_cover || null,
      createTime: row.like_create_time,
    }));

    return ResultData.ok({ list, total });
  }

  /**
   * 评论点赞管理列表（管理端，联被点赞的评论、评论人与所属文章）
   * 取数走 getRawAndEntities：like 实体 + join 出的评论/文章/用户展示列手动拼平
   */
  async findAdminList(query: ListCommentLikeDto) {
    const entity = this.likeRepo.createQueryBuilder('like');
    entity
      .leftJoin(PostCommentEntity, 'comment', 'comment.id = like.commentId')
      .leftJoin(PostArticleEntity, 'article', 'article.id = comment.articleId')
      .leftJoin(UserEntity, 'user', 'user.userId = like.userId')
      .leftJoin(UserEntity, 'commentUser', 'commentUser.userId = comment.userId')
      .leftJoin(UserEntity, 'replyUser', 'replyUser.userId = comment.replyUserId')
      .addSelect([
        'comment.content',
        'comment.userId',
        'comment.parentId',
        'comment.replyUserId',
        'article.id',
        'article.title',
        'user.nickName',
        'commentUser.nickName',
        'replyUser.nickName',
      ])
      .where('1 = 1');

    applyLike(entity, 'article.title', query.title);
    applyLike(entity, 'comment.content', query.content);
    applyLike(entity, 'user.nickName', query.nickName);

    if (query.params?.beginTime && query.params?.endTime) {
      entity.andWhere('like.createTime BETWEEN :start AND :end', {
        start: query.params.beginTime,
        end: query.params.endTime,
      });
    }

    paginate(entity, query);

    entity.orderBy('like.createTime', 'DESC');

    const { raw } = await entity.getRawAndEntities();
    const total = await entity.getCount();

    // raw 键格式为「别名_数据库列名」（非实体属性名）；评论已删时 comment_* 键为 null（正常情况删评论会级联清掉点赞）
    const list = raw.map((row: Record<string, any>) => ({
      id: row.like_id,
      commentId: row.like_comment_id,
      commentContent: row.comment_content ?? null,
      commentUserId: row.comment_user_id ?? null,
      commentNickName: row.commentUser_nick_name ?? null,
      parentId: row.comment_parent_id ?? null,
      replyNickName: row.replyUser_nick_name || null,
      articleId: row.article_id ?? null,
      articleTitle: row.article_title ?? null,
      userId: row.like_user_id,
      nickName: row.user_nick_name,
      createTime: row.like_create_time,
    }));

    return ResultData.ok({ list, total });
  }

  /**
   * 管理端批量删除点赞记录：纯删明细，读时 COUNT 的点赞数随之回落，没有计数列要回减
   */
  async removeByIds(ids: number[]) {
    const removed = await this.likeRepo.delete({ id: In(ids) });
    this.logger.log(`管理员删除评论点赞记录 ${removed.affected ?? 0} 条`);
    return ResultData.ok();
  }

  /**
   * 点赞前置校验：评论存在，且所属文章已发布未删（与评论 guest 列表可见性一致）
   */
  private async assertLikeable(commentId: number) {
    const comment = await this.commentRepo
      .createQueryBuilder('comment')
      .innerJoin(PostArticleEntity, 'article', 'article.id = comment.articleId')
      .select(['comment.id'])
      .where('comment.id = :commentId', { commentId })
      .andWhere('article.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('article.publishStatus = :publishStatus', { publishStatus: PublishStatusEnum.PUBLISHED })
      .getOne();
    if (!comment) {
      throw new BusinessException(500, '评论不存在或文章不可见');
    }
  }
}
