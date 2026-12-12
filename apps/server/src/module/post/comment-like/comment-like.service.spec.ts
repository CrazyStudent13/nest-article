import { In } from 'typeorm';
import { PostCommentLikeService } from './comment-like.service';
import { PostCommentEntity } from '../comment/entities/comment.entity';
import { PostArticleEntity } from '../article/entities/article.entity';
import { PublishStatusEnum } from '@nest-article/shared';

/**
 * 评论点赞核心路径：
 * - 点赞前置校验（评论存在 + 所属文章已发布未删）、INSERT IGNORE 幂等、点赞数读时 COUNT
 * - 取消点赞不做前置校验（页面停留期间目标被删也应静默成功）
 * - 批量状态、批量计数（IN + GROUP BY，数字化转换）
 * - 收到的赞 / 管理列表的口径与 raw 拼平
 * 查询构建器 mock 与 follow spec 同款：链式自返回 + 末端取数
 */
describe('PostCommentLikeService', () => {
  const makeChain = () => {
    const chain: Record<string, jest.Mock> = {};
    for (const step of ['select', 'addSelect', 'innerJoin', 'leftJoin', 'where', 'andWhere', 'groupBy', 'skip', 'take', 'orderBy', 'addOrderBy']) {
      chain[step] = jest.fn().mockReturnValue(chain);
    }
    chain.getRawMany = jest.fn().mockResolvedValue([]);
    chain.getRawAndEntities = jest.fn().mockResolvedValue({ raw: [], entities: [] });
    chain.getCount = jest.fn().mockResolvedValue(0);
    chain.getOne = jest.fn().mockResolvedValue(null);
    return chain;
  };

  const STEPS = ['select', 'addSelect', 'innerJoin', 'leftJoin', 'where', 'andWhere', 'groupBy', 'skip', 'take', 'orderBy', 'addOrderBy'];

  // likeRepo 的 builder：计数聚合链与列表链共用同一 mock（每个用例各自设末端返回值）
  const likeChain = makeChain();
  // commentRepo 的 builder：点赞前置校验链
  const checkChain = makeChain();

  const likeRepo = {
    find: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
    query: jest.fn().mockResolvedValue({ affectedRows: 1 }),
    createQueryBuilder: jest.fn(),
  };
  const commentRepo = {
    createQueryBuilder: jest.fn(),
  };
  let service: PostCommentLikeService;

  beforeEach(() => {
    jest.resetAllMocks();
    likeRepo.find.mockResolvedValue([]);
    likeRepo.count.mockResolvedValue(0);
    likeRepo.delete.mockResolvedValue({ affected: 1 });
    likeRepo.query.mockResolvedValue({ affectedRows: 1 });
    likeRepo.createQueryBuilder.mockReturnValue(likeChain);
    commentRepo.createQueryBuilder.mockReturnValue(checkChain);
    for (const chain of [likeChain, checkChain]) {
      for (const step of STEPS) {
        chain[step].mockReturnValue(chain);
      }
      chain.getRawMany.mockResolvedValue([]);
      chain.getRawAndEntities.mockResolvedValue({ raw: [], entities: [] });
      chain.getCount.mockResolvedValue(0);
      chain.getOne.mockResolvedValue(null);
    }
    service = new PostCommentLikeService(likeRepo as any, commentRepo as any);
  });

  describe('like', () => {
    it('评论不存在或所属文章不可见：抛业务异常，不写点赞记录', async () => {
      checkChain.getOne.mockResolvedValue(null);

      await expect(service.like(404, 7)).rejects.toMatchObject({ msg: '评论不存在或文章不可见' });
      expect(likeRepo.query).not.toHaveBeenCalled();
      expect(likeRepo.count).not.toHaveBeenCalled();
    });

    it('前置校验限定已发布未删文章（与评论 guest 列表可见性一致）', async () => {
      checkChain.getOne.mockResolvedValue({ id: 3 });

      await service.like(3, 7);

      expect(checkChain.innerJoin).toHaveBeenCalledWith(PostArticleEntity, 'article', 'article.id = comment.articleId');
      expect(checkChain.where).toHaveBeenCalledWith('comment.id = :commentId', { commentId: 3 });
      const conditions = checkChain.andWhere.mock.calls.map((call) => [String(call[0]), call[1]]);
      expect(conditions).toContainEqual(['article.delFlag = :delFlag', { delFlag: '0' }]);
      expect(conditions).toContainEqual(['article.publishStatus = :publishStatus', { publishStatus: PublishStatusEnum.PUBLISHED }]);
    });

    it('点赞成功：参数化 INSERT IGNORE（评论, 点赞人），点赞数读时 COUNT', async () => {
      checkChain.getOne.mockResolvedValue({ id: 3 });
      likeRepo.count.mockResolvedValue(2);

      const res = await service.like(3, 7);

      expect(likeRepo.query).toHaveBeenCalledWith('INSERT IGNORE INTO post_comment_like (comment_id, user_id) VALUES (?, ?)', [3, 7]);
      expect(likeRepo.count).toHaveBeenCalledWith({ where: { commentId: 3 } });
      expect(res.data).toEqual({ liked: true, likeCount: 2 });
    });

    it('重复点赞幂等：INSERT IGNORE affectedRows=0 仍返回已赞与当前计数', async () => {
      checkChain.getOne.mockResolvedValue({ id: 3 });
      likeRepo.query.mockResolvedValue({ affectedRows: 0 });
      likeRepo.count.mockResolvedValue(5);

      const res = await service.like(3, 7);

      expect(res.data).toEqual({ liked: true, likeCount: 5 });
    });
  });

  describe('unlike', () => {
    it('按（评论, 点赞人）物理删除后回读计数；不做前置校验', async () => {
      likeRepo.count.mockResolvedValue(1);

      const res = await service.unlike(3, 7);

      expect(likeRepo.delete).toHaveBeenCalledWith({ commentId: 3, userId: 7 });
      expect(likeRepo.count).toHaveBeenCalledWith({ where: { commentId: 3 } });
      // 评论被删/文章下架后取消点赞也应静默成功，不触发可见性校验
      expect(commentRepo.createQueryBuilder).not.toHaveBeenCalled();
      expect(res.data).toEqual({ liked: false, likeCount: 1 });
    });

    it('未点赞过（无记录可删）：幂等返回未赞与当前计数', async () => {
      likeRepo.delete.mockResolvedValue({ affected: 0 });
      likeRepo.count.mockResolvedValue(4);

      const res = await service.unlike(3, 7);

      expect(res.data).toEqual({ liked: false, likeCount: 4 });
    });
  });

  describe('status', () => {
    it('一批评论 id 去重后按（当前用户, 评论 id 集）批查，只回已赞过的评论 id', async () => {
      likeRepo.find.mockResolvedValue([{ commentId: 3 }, { commentId: 9 }]);

      const res = await service.status(7, { ids: [3, 9, 3] });

      expect(likeRepo.find).toHaveBeenCalledTimes(1);
      const arg = likeRepo.find.mock.calls[0][0];
      expect(arg.where.userId).toBe(7);
      expect(arg.where.commentId.value).toEqual([3, 9]);
      expect(arg.select).toEqual(['commentId']);
      expect(res.data).toEqual({ likedIds: [3, 9] });
    });
  });

  describe('countByComments', () => {
    it('空 id 列表不发查询，返回空 Map', async () => {
      const counts = await service.countByComments([]);

      expect(likeRepo.createQueryBuilder).not.toHaveBeenCalled();
      expect(counts.size).toBe(0);
    });

    it('IN + GROUP BY 聚合，id 去重，MySQL 聚合值数字化后入 Map', async () => {
      likeChain.getRawMany.mockResolvedValue([
        { commentId: 3, cnt: '12' },
        { commentId: '9', cnt: 1 },
      ]);

      const counts = await service.countByComments([3, 9, 3]);

      expect(likeChain.where).toHaveBeenCalledWith('like.commentId IN (:...ids)', { ids: [3, 9] });
      expect(likeChain.groupBy).toHaveBeenCalledWith('like.commentId');
      expect(counts.get(3)).toBe(12);
      expect(counts.get(9)).toBe(1);
      expect(counts.has(5)).toBe(false);
    });
  });

  describe('findReceivedList', () => {
    it('口径：我发表的评论 + 他人点赞 + 文章已发布未删；最新在前并分页', async () => {
      await service.findReceivedList(7, { pageNum: 1, pageSize: 10 } as any);

      expect(likeChain.innerJoin).toHaveBeenCalledWith(PostCommentEntity, 'comment', 'comment.id = like.commentId');
      expect(likeChain.innerJoin).toHaveBeenCalledWith(PostArticleEntity, 'article', 'article.id = comment.articleId');
      expect(likeChain.where).toHaveBeenCalledWith('comment.userId = :userId', { userId: 7 });
      // 自赞不算接收通知；userId 显式传参注册，不依赖 builder 级共享
      expect(likeChain.andWhere).toHaveBeenCalledWith('like.userId <> :userId', { userId: 7 });
      const conditions = likeChain.andWhere.mock.calls.map((call) => String(call[0]));
      expect(conditions).toContain('article.delFlag = :delFlag');
      expect(conditions).toContain('article.publishStatus = :publishStatus');
      expect(likeChain.orderBy).toHaveBeenCalledWith('like.createTime', 'DESC');
      expect(likeChain.skip).toHaveBeenCalledWith(0);
      expect(likeChain.take).toHaveBeenCalledWith(10);
    });

    it('raw 键拼平为通知行形状（昵称空值兜底、标题缺失降级 null）', async () => {
      likeChain.getRawAndEntities.mockResolvedValue({
        raw: [
          {
            like_id: 11,
            like_user_id: 8,
            like_comment_id: 3,
            like_create_time: '2026-12-12 10:00:00.000',
            liker_nick_name: '小明',
            liker_avatar: '/upload/a.png',
            comment_content: '写得好',
            article_id: 5,
            article_title: '评论点赞上线',
            article_cover: '/upload/c.png',
          },
          {
            like_id: 12,
            like_user_id: 0,
            like_comment_id: 4,
            like_create_time: '2026-12-12 09:00:00.000',
            liker_nick_name: null,
            liker_avatar: null,
            comment_content: '回复',
            article_id: 5,
            article_title: null,
            article_cover: null,
          },
        ],
        entities: [],
      });
      likeChain.getCount.mockResolvedValue(2);

      const res = await service.findReceivedList(7, { pageNum: 1, pageSize: 10 } as any);

      expect(res.data.total).toBe(2);
      expect(res.data.list[0]).toEqual({
        id: 11,
        userId: 8,
        nickName: '小明',
        avatar: '/upload/a.png',
        commentId: 3,
        commentContent: '写得好',
        articleId: 5,
        articleTitle: '评论点赞上线',
        articleCover: '/upload/c.png',
        createTime: '2026-12-12 10:00:00.000',
      });
      expect(res.data.list[1]).toMatchObject({ nickName: '', avatar: null, articleTitle: null, articleCover: null });
    });
  });

  describe('findAdminList', () => {
    it('筛选：文章标题 / 评论内容 / 点赞人昵称模糊匹配，时间范围按点赞时间', async () => {
      await service.findAdminList({
        pageNum: 2,
        pageSize: 10,
        title: '上线',
        content: '写得好',
        nickName: '小明',
        params: { beginTime: '2026-12-01 00:00:00', endTime: '2026-12-12 23:59:59' },
      } as any);

      expect(likeChain.andWhere).toHaveBeenCalledWith('article.title LIKE :article_title_kw', { article_title_kw: '%上线%' });
      expect(likeChain.andWhere).toHaveBeenCalledWith('comment.content LIKE :comment_content_kw', { comment_content_kw: '%写得好%' });
      expect(likeChain.andWhere).toHaveBeenCalledWith('user.nickName LIKE :user_nickName_kw', { user_nickName_kw: '%小明%' });
      expect(likeChain.andWhere).toHaveBeenCalledWith('like.createTime BETWEEN :start AND :end', {
        start: '2026-12-01 00:00:00',
        end: '2026-12-12 23:59:59',
      });
      expect(likeChain.orderBy).toHaveBeenCalledWith('like.createTime', 'DESC');
      expect(likeChain.skip).toHaveBeenCalledWith(10);
      expect(likeChain.take).toHaveBeenCalledWith(10);
    });

    it('无筛选条件时不追加任何 where', async () => {
      await service.findAdminList({ pageNum: 1, pageSize: 10 } as any);

      expect(likeChain.andWhere).not.toHaveBeenCalled();
    });

    it('raw 拼平为管理行：带被点赞的评论、评论人与所属文章；评论已删时降级 null', async () => {
      likeChain.getRawAndEntities.mockResolvedValue({
        raw: [
          {
            like_id: 21,
            like_user_id: 8,
            like_comment_id: 3,
            like_create_time: '2026-12-12 10:00:00.000',
            comment_content: '回复',
            comment_user_id: 6,
            comment_parent_id: 2,
            comment_reply_user_id: 5,
            replyUser_nick_name: '楼主',
            commentUser_nick_name: '路人',
            article_id: 5,
            article_title: '评论点赞上线',
            user_nick_name: '小明',
          },
          {
            like_id: 22,
            like_user_id: 8,
            like_comment_id: 99,
            like_create_time: '2026-12-12 09:00:00.000',
            comment_content: null,
            comment_user_id: null,
            comment_parent_id: null,
            comment_reply_user_id: null,
            replyUser_nick_name: null,
            commentUser_nick_name: null,
            article_id: null,
            article_title: null,
            user_nick_name: '小明',
          },
        ],
        entities: [],
      });

      const res = await service.findAdminList({ pageNum: 1, pageSize: 10 } as any);

      expect(res.data.list[0]).toEqual({
        id: 21,
        commentId: 3,
        commentContent: '回复',
        commentUserId: 6,
        commentNickName: '路人',
        parentId: 2,
        replyNickName: '楼主',
        articleId: 5,
        articleTitle: '评论点赞上线',
        userId: 8,
        nickName: '小明',
        createTime: '2026-12-12 10:00:00.000',
      });
      expect(res.data.list[1]).toEqual({
        id: 22,
        commentId: 99,
        commentContent: null,
        commentUserId: null,
        commentNickName: null,
        parentId: null,
        replyNickName: null,
        articleId: null,
        articleTitle: null,
        userId: 8,
        nickName: '小明',
        createTime: '2026-12-12 09:00:00.000',
      });
    });
  });

  describe('removeByIds', () => {
    it('纯删明细（无计数回减），按 id 集物理删除', async () => {
      await service.removeByIds([21, 22]);

      expect(likeRepo.delete).toHaveBeenCalledWith({ id: In([21, 22]) });
      expect(likeRepo.count).not.toHaveBeenCalled();
      expect(likeRepo.query).not.toHaveBeenCalled();
    });
  });
});
