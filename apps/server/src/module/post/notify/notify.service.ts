import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ResultData } from 'src/common/utils/result';
import { PublishStatusEnum } from '@nest-article/shared';
import { NOTICE_READ_PREFIX, PostNotifyReadEntity } from './entities/notify-read.entity';
import { PostCommentEntity } from '../comment/entities/comment.entity';
import { PostLikeEntity } from '../like/entities/like.entity';
import { scopeReceivedArticleLike } from '../like/like.service';
import { PostCommentLikeEntity } from '../comment-like/entities/comment-like.entity';
import { scopeReceivedCommentLike } from '../comment-like/comment-like.service';
import { PostCollectionArticleEntity } from '../collection/entities/collection-article.entity';
import { PostCollectionEntity } from '../collection/entities/collection.entity';
import { PostArticleEntity } from '../article/entities/article.entity';
import { PostFollowEntity } from '../follow/entities/follow.entity';
import { PostSubjectEntity } from '../subject/entities/subject.entity';
import { UserEntity } from 'src/module/system/user/entities/sys-user.entity';
import { SpacePrivacyService } from 'src/module/system/user/space-privacy.service';
import { SysNoticeEntity } from 'src/module/system/notice/entities/notice.entity';
import { paginate } from 'src/common/query';
import { UpdateListDto } from './dto/index';

/**
 * 互动通知分类（与 post_notify_read.category 对应；
 * 新增私信等分类上线时在此扩列，init.sql 的 varchar(16) 足够容纳。
 * like（赞）= 他人赞我的文章 + 他人赞我的评论两路合计，共用一条水位——通知中心「赞和收藏」栏进栏一并清。
 * 系统通知（sys_notice，含举报反馈定向通知）**不走分类水位**：它是逐条已读模型——
 * post_notify_read 以 category='n:<noticeId>' 记「该用户已读过的通知」，未读数 =
 * 可见公告中无已读标记的条数（见 receivedSystemQb / readNotices），
 * 进系统通知栏只把**本页**通知标已读，角标随之回落、行级未读样式得以保留
 */
export const NotifyCategory = {
  COMMENT: 'comment',
  LIKE: 'like',
  COLLECT: 'collect',
  FOLLOW: 'follow',
  UPDATE: 'update',
} as const;

/**
 * 互动通知服务
 * 已读采用「水位」模型：post_notify_read 记每分类最后已读时刻，未读数 =
 * 互动记录 create_time 晚于水位的条数；进通知中心一次性把全部互动分类推平
 * 水位列与互动 create_time 均为 datetime(3) 毫秒粒度——秒级粒度下 markRead
 * 同秒到达的互动（create_time = 水位）被严格 > 永久排除、漏红标；毫秒级后
 * 残余窗口缩至同毫秒并发，属存储粒度极限
 */
@Injectable()
export class PostNotifyService {
  constructor(
    @InjectRepository(PostNotifyReadEntity)
    private readonly readRepo: Repository<PostNotifyReadEntity>,
    @InjectRepository(PostCommentEntity)
    private readonly commentRepo: Repository<PostCommentEntity>,
    @InjectRepository(PostLikeEntity)
    private readonly likeRepo: Repository<PostLikeEntity>,
    @InjectRepository(PostCommentLikeEntity)
    private readonly commentLikeRepo: Repository<PostCommentLikeEntity>,
    @InjectRepository(PostCollectionArticleEntity)
    private readonly collectRepo: Repository<PostCollectionArticleEntity>,
    @InjectRepository(PostCollectionEntity)
    private readonly collectionRepo: Repository<PostCollectionEntity>,
    @InjectRepository(PostArticleEntity)
    private readonly articleRepo: Repository<PostArticleEntity>,
    @InjectRepository(PostFollowEntity)
    private readonly followRepo: Repository<PostFollowEntity>,
    @InjectRepository(SysNoticeEntity)
    private readonly noticeRepo: Repository<SysNoticeEntity>,
    private readonly spacePrivacyService: SpacePrivacyService,
  ) {}

  /**
   * 收到的评论未读条件：别人评论我发布的文章 或 别人回复我的评论（同一条只计一次），
   * 与 comment.service.findReceivedList 的口径严格一致——角标数必须能被列表清掉
   */
  private receivedCommentQb(userId: number) {
    return this.commentRepo
      .createQueryBuilder('comment')
      .innerJoin(PostArticleEntity, 'article', 'article.id = comment.articleId')
      // OR 整体必须再套一层外括号：TypeORM 不自动加，否则后续 andWhere（已发布/未删/水位）
      // 因 AND 优先级更高只约束右支，左支完全绕过过滤
      .where('((article.userId = :userId AND comment.userId <> :userId) OR (comment.replyUserId = :userId AND comment.userId <> :userId))', { userId })
      .andWhere('article.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('article.publishStatus = :publishStatus', { publishStatus: PublishStatusEnum.PUBLISHED });
  }

  /**
   * 收到的赞未读条件：他人点赞我发布的已发布文章
   * 口径直接取 like.service.scopeReceivedArticleLike —— 与「收到的赞」列表同一个出口，不再是两份实现
   */
  private receivedLikeQb(userId: number) {
    return scopeReceivedArticleLike(this.likeRepo.createQueryBuilder('like'), userId);
  }

  /**
   * 收到的评论赞未读条件：他人点赞我发表的、挂在已发布未删文章下的评论（自赞不计）
   * 口径直接取 comment-like.service.scopeReceivedCommentLike —— 与「收到的评论赞」列表同一个出口
   */
  private receivedCommentLikeQb(userId: number) {
    return scopeReceivedCommentLike(this.commentLikeRepo.createQueryBuilder('like'), userId);
  }

  /**
   * 收到的收藏未读条件：他人把我的已发布文章收进 ta 的公开收藏集，
   * 与 collection.service.findReceivedList 口径严格一致（私密集不产生通知，自收藏不计）
   */
  private receivedCollectQb(userId: number, hiddenOwnerIds: number[] = []) {
    const qb = this.collectRepo
      .createQueryBuilder('relation')
      .innerJoin(PostArticleEntity, 'article', 'article.id = relation.articleId')
      .innerJoin(PostCollectionEntity, 'collection', 'collection.id = relation.collectionId')
      .where('article.userId = :userId', { userId })
      .andWhere('article.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('article.publishStatus = :publishStatus', { publishStatus: PublishStatusEnum.PUBLISHED })
      .andWhere('relation.userId <> :userId', { userId })
      .andWhere('collection.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('collection.visibility = :visibility', { visibility: '0' });
    if (hiddenOwnerIds.length) {
      qb.andWhere('collection.userId NOT IN (:...hiddenOwnerIds)', { hiddenOwnerIds });
    }
    return qb;
  }

  /**
   * “收到的收藏”候选创建者：只查我收到的收藏涉及哪些收藏集主人，再交给隐私服务批量判断。
   * 与 collection.findReceivedList 的列表口径同源，隐藏后列表与未读角标一起消失。
   */
  private async hiddenCollectOwnerIds(userId: number): Promise<number[]> {
    const ownerRows: Array<Record<string, any>> = await this.collectRepo
      .createQueryBuilder('candidateRelation')
      .innerJoin(PostArticleEntity, 'candidateArticle', 'candidateArticle.id = candidateRelation.articleId')
      .innerJoin(PostCollectionEntity, 'candidateCollection', 'candidateCollection.id = candidateRelation.collectionId')
      .select('DISTINCT candidateCollection.userId', 'ownerId')
      .where('candidateArticle.userId = :userId', { userId })
      .andWhere('candidateRelation.userId <> :userId', { userId })
      .getRawMany();
    return this.spacePrivacyService.findHiddenUserIds(
      ownerRows.map((row) => Number(row.ownerId)),
      'collect',
      userId,
    );
  }

  /**
   * 收到的关注未读条件：他人关注我，与 follow.service.findReceivedList 口径一致
   * 服务层已禁止自关注，DB 层仍兜底排除 follower = following 的脏行
   */
  private receivedFollowQb(userId: number) {
    return this.followRepo
      .createQueryBuilder('follow')
      .where('follow.followingId = :userId', { userId })
      .andWhere('follow.followerId <> :userId', { userId });
  }

  /**
   * 更新通知的「专栏订阅」来源条件：我订阅的专栏里、订阅之后发布的文章。
   * 专栏须处于正常且已发布状态；「把既有老文章归入专栏」不算更新（publish_time 早于订阅时间）
   */
  private subscribedUpdateExpr() {
    return `EXISTS (
      SELECT 1 FROM post_subject_sub sub
      INNER JOIN post_subject s ON s.id = sub.subject_id
      WHERE sub.subject_id = article.subject_id
        AND sub.user_id = :userId
        AND article.publish_time > sub.create_time
        AND s.del_flag = '0'
        AND s.status = '0'
        AND s.publish_status = :subjectPublished
    )`;
  }

  /**
   * 更新通知的「关注作者」来源条件：我关注的作者在关注之后发布的文章。
   * 与专栏来源同为 publish_time 基线，关注前的老文章不算更新
   */
  private followedUpdateExpr() {
    return `EXISTS (
      SELECT 1 FROM post_follow f
      WHERE f.following_id = article.user_id
        AND f.follower_id = :userId
        AND article.publish_time > f.create_time
    )`;
  }

  /**
   * 更新通知未读/列表条件（通知中心「更新通知」栏）：我订阅的专栏与我关注的作者
   * 在订阅、关注之后发布的新文章（不含自己写的），两类来源按文章去重。
   * 文章须已发布可见；专栏来源额外要求专栏正常且已发布，关注来源只看文章本身。
   * 更新时间用 publish_time（秒级 datetime），未读水位比较时由 SQL 截断到秒（见 unreadCount）
   */
  private receivedUpdateQb(userId: number) {
    return this.articleRepo
      .createQueryBuilder('article')
      .where('article.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('article.publishStatus = :publishStatus', { publishStatus: PublishStatusEnum.PUBLISHED })
      .andWhere('article.userId <> :userId', { userId })
      .andWhere(`(${this.subscribedUpdateExpr()} OR ${this.followedUpdateExpr()})`, {
        userId,
        subjectPublished: PublishStatusEnum.PUBLISHED,
      });
  }

  /**
   * 系统通知未读条件：生效中的全员公告 + 发给我的定向通知（举报反馈等），
   * 与 notice.service.findAll 的 scope=mine 口径严格一致（delFlag='0' + status='0' + 定向过滤），
   * 并排除已读标记（post_notify_read category='n:<noticeId>'）——角标数必须能被列表/详情的标已读动作清掉
   */
  private receivedSystemQb(userId: number) {
    return this.noticeRepo
      .createQueryBuilder('notice')
      .where('notice.delFlag = :delFlag', { delFlag: '0' })
      .andWhere('notice.status = :status', { status: '0' })
      .andWhere('(notice.userId IS NULL OR notice.userId = :userId)', { userId })
      .andWhere(
        'NOT EXISTS (SELECT 1 FROM post_notify_read r WHERE r.user_id = :readUserId AND r.category = CONCAT(:readPrefix, notice.notice_id))',
        { readUserId: userId, readPrefix: NOTICE_READ_PREFIX },
      );
  }

  /**
   * 未读计数（铃铛红标）：按分类返回，total 为互动五分类 + 系统通知合计。
   * 互动五分类走时间 > 水位；system 走逐条已读（NOT EXISTS 标记，无水位比较）
   */
  async unreadCount(userId: number) {
    const [watermarks, hiddenCollectOwnerIds] = await Promise.all([this.readRepo.find({ where: { userId } }), this.hiddenCollectOwnerIds(userId)]);
    const readMap = new Map(watermarks.map((row) => [row.category, row.readTime]));

    const commentQb = this.receivedCommentQb(userId);
    const commentRead = readMap.get(NotifyCategory.COMMENT);
    if (commentRead) {
      commentQb.andWhere('comment.createTime > :commentRead', { commentRead });
    }

    const likeQb = this.receivedLikeQb(userId);
    const likeRead = readMap.get(NotifyCategory.LIKE);
    if (likeRead) {
      likeQb.andWhere('like.createTime > :likeRead', { likeRead });
    }
    // 「赞」= 文章赞 + 评论赞两路合计，共用同一条 like 水位（参数名各自独立，不依赖 builder 级共享）
    const commentLikeQb = this.receivedCommentLikeQb(userId);
    if (likeRead) {
      commentLikeQb.andWhere('like.createTime > :commentLikeRead', { commentLikeRead: likeRead });
    }

    const collectQb = this.receivedCollectQb(userId, hiddenCollectOwnerIds);
    const collectRead = readMap.get(NotifyCategory.COLLECT);
    if (collectRead) {
      collectQb.andWhere('relation.createTime > :collectRead', { collectRead });
    }

    const followQb = this.receivedFollowQb(userId);
    const followRead = readMap.get(NotifyCategory.FOLLOW);
    if (followRead) {
      followQb.andWhere('follow.createTime > :followRead', { followRead });
    }

    const updateQb = this.receivedUpdateQb(userId);
    const updateRead = readMap.get(NotifyCategory.UPDATE);
    if (updateRead) {
      // publish_time 为秒级 datetime：把毫秒水位截断到秒再严格比较，
      // 同秒内新发布的文章按已读处理（窗口 ≤1s，避免毫秒水位把同秒文章永久排除）
      updateQb.andWhere("article.publishTime > DATE_FORMAT(:updateRead, '%Y-%m-%d %H:%i:%s')", { updateRead });
    }

    // 六路计数互不依赖，并发发出只等最慢的一条（角标每次页面加载都取，串行就是六次往返叠起来）；
    // 各 builder 独立、参数各自绑定，并发不共享可变状态
    const [comment, articleLike, commentLike, collect, follow, update, system] = await Promise.all([
      commentQb.getCount(),
      likeQb.getCount(),
      commentLikeQb.getCount(),
      collectQb.getCount(),
      followQb.getCount(),
      updateQb.getCount(),
      this.receivedSystemQb(userId).getCount(),
    ]);
    const like = articleLike + commentLike;

    return ResultData.ok({ comment, like, collect, follow, update, system, total: comment + like + collect + follow + update + system });
  }

  /**
   * 更新通知列表（通知中心「更新通知」栏）：我订阅的专栏与我关注的作者在订阅、关注之后
   * 发布的新文章，按文章去重、最新在前；与未读计数同口径，进入该栏推平 update 水位。
   * keyword 在来源口径内模糊筛选：文章标题 / 作者当前昵称 / 发布时冗余的作者名
   * （作者已删或改名时昵称联查为空，回退冗余列仍可命中）
   */
  async findUpdates(userId: number, query: UpdateListDto) {
    const entity = this.receivedUpdateQb(userId)
      .select([
        'article.id',
        'article.title',
        'article.desc',
        'article.cover',
        'article.author',
        'article.userId',
        'article.subjectId',
        'article.publishTime',
      ])
      .leftJoin(PostSubjectEntity, 'subject', 'subject.id = article.subjectId')
      // 关注来源行展示作者当前昵称（article.author 为发布时冗余列，可能为空或已改名）
      .leftJoin(UserEntity, 'authorUser', 'authorUser.userId = article.userId')
      .addSelect(`(${this.subscribedUpdateExpr()})`, 'via_subject')
      .addSelect(`(${this.followedUpdateExpr()})`, 'via_follow')
      .addSelect('subject.title', 'subject_title')
      .addSelect('authorUser.nickName', 'author_nick_name')
      .orderBy('article.publishTime', 'DESC')
      .addOrderBy('article.id', 'DESC');

    const keyword = query.keyword?.trim();
    if (keyword) {
      // OR 组必须整体加括号，否则与来源/可见性条件按 AND 优先级组合后只约束最后一支
      entity.andWhere('(article.title LIKE :kw OR authorUser.nickName LIKE :kw OR article.author LIKE :kw)', {
        kw: `%${keyword}%`,
      });
    }

    paginate(entity, query);

    const { raw } = await entity.getRawAndEntities();
    const total = await entity.getCount();

    const list = raw.map((row: Record<string, any>) => ({
      articleId: row.article_id,
      articleTitle: row.article_title,
      articleDesc: row.article_desc,
      articleCover: row.article_cover,
      author: row.author_nick_name || row.article_author || null,
      authorId: row.article_user_id,
      publishTime: row.article_publish_time,
      subjectId: row.article_subject_id,
      subjectTitle: row.subject_title ?? null,
      viaSubject: Number(row.via_subject) === 1,
      viaFollow: Number(row.via_follow) === 1,
    }));

    return ResultData.ok({ list, total });
  }

  /**
   * 系统通知逐条标已读（进详情页标单条时调用）
   * 写 post_notify_read category='n:<noticeId>'（INSERT IGNORE，重复标幂等）；
   * 只接收数字 id（调用方传列表页/详情页拿到的 noticeId），不校验可见性——
   * 已读标记是用户私有状态，标记不可见通知无泄露无副作用
   */
  async readNotices(userId: number, noticeIds: number[]) {
    const ids = [...new Set(noticeIds.filter((id) => Number.isInteger(id) && id > 0))].slice(0, 100);
    if (!ids.length) {
      return ResultData.ok();
    }
    const now = new Date();
    await this.readRepo.manager.transaction(async (manager) => {
      for (const noticeId of ids) {
        await manager.query(
          'INSERT IGNORE INTO post_notify_read (user_id, category, read_time) VALUES (?, ?, ?)',
          [userId, `${NOTICE_READ_PREFIX}${noticeId}`, now],
        );
      }
    });
    return ResultData.ok();
  }

  /**
   * 系统通知全部标已读（列表「全部已读」按钮）：一条 INSERT...SELECT 把当前可见公告
   * （生效中 + 全员或定向给我，与 receivedSystemQb 可见性口径一致）全部写已读标记，
   * ON DUPLICATE KEY 幂等；已读过的行仅刷新标记时间，无副作用
   */
  async readAllNotices(userId: number) {
    const now = new Date();
    await this.readRepo.manager.query(
      `INSERT INTO post_notify_read (user_id, category, read_time)
       SELECT ?, CONCAT('n:', notice_id), ? FROM sys_notice
       WHERE del_flag = '0' AND status = '0' AND (user_id IS NULL OR user_id = ?)
       ON DUPLICATE KEY UPDATE read_time = VALUES(read_time)`,
      [userId, now, userId],
    );
    return ResultData.ok();
  }

  /**
   * 标记已读（互动分类）：把分类的水位推至当前，角标随即清零
   * 带 category 只推该分类（通知中心逐栏进入逐栏清），缺省推平全部互动分类（含更新通知）；
   * 系统通知不走此端点（逐条已读见 readNotices）
   * 水位为 datetime(3) 毫秒粒度，与互动 create_time 同粒度比较（类注释附粒度论证）
   */
  async markRead(userId: number, category?: string) {
    const now = new Date();
    const categories = category ? [category] : Object.values(NotifyCategory);
    await this.readRepo.manager.transaction(async (manager) => {
      for (const cat of categories) {
        // 先查后插在并发首次进入时会撞 (user_id, category) 主键，直接原子 upsert 推进水位
        await manager.query(
          'INSERT INTO post_notify_read (user_id, category, read_time) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE read_time = ?',
          [userId, cat, now, now],
        );
      }
    });
    return ResultData.ok();
  }
}
