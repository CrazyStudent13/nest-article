import { In } from 'typeorm';
import { PostCommentService } from './comment.service';
import { PostCommentEntity } from './entities/comment.entity';
import { PostCommentLikeEntity } from '../comment-like/entities/comment-like.entity';
import { PostArticleEntity } from '../article/entities/article.entity';

/**
 * 评论服务与评论点赞的两处交汇（点赞数读时 COUNT，明细在 post_comment_like）：
 * - guest 列表每行带 likeCount（没有点赞记录的补 0），新建评论返回 likeCount=0
 * - 删评论（本人删除 / 管理删除）在同一事务里把被删评论及其级联后代的点赞记录一并清掉
 */
describe('PostCommentService（评论点赞交汇）', () => {
  const makeChain = () => {
    const chain: Record<string, jest.Mock> = {};
    for (const step of ['leftJoin', 'addSelect', 'where', 'andWhere', 'orderBy', 'update', 'set']) {
      chain[step] = jest.fn().mockReturnValue(chain);
    }
    chain.getRawAndEntities = jest.fn().mockResolvedValue({ raw: [], entities: [] });
    chain.getCount = jest.fn().mockResolvedValue(0);
    chain.execute = jest.fn().mockResolvedValue({ affected: 1 });
    return chain;
  };

  const listChain = makeChain();
  const updateChain = makeChain();

  const articleRepo = {
    findOne: jest.fn().mockResolvedValue(null),
    manager: { transaction: jest.fn() },
  };
  const commentRepo = {
    find: jest.fn().mockResolvedValue([]),
    createQueryBuilder: jest.fn(),
  };
  const commentLikeService = {
    countByComments: jest.fn().mockResolvedValue(new Map()),
  };

  // 事务内 manager：find 按 where 形状分流（parentId=找子代 / id=取待计数行）
  const makeManager = () => ({
    findOne: jest.fn().mockResolvedValue(null),
    insert: jest.fn().mockResolvedValue({ identifiers: [{ id: 5 }] }),
    increment: jest.fn().mockResolvedValue({ affected: 1 }),
    find: jest.fn().mockResolvedValue([]),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
    createQueryBuilder: jest.fn().mockReturnValue(updateChain),
  });

  let service: PostCommentService;

  beforeEach(() => {
    jest.resetAllMocks();
    articleRepo.findOne.mockResolvedValue(null);
    commentRepo.find.mockResolvedValue([]);
    commentRepo.createQueryBuilder.mockReturnValue(listChain);
    commentLikeService.countByComments.mockResolvedValue(new Map());
    for (const chain of [listChain, updateChain]) {
      for (const step of ['leftJoin', 'addSelect', 'where', 'andWhere', 'orderBy', 'update', 'set']) {
        chain[step].mockReturnValue(chain);
      }
      chain.getRawAndEntities.mockResolvedValue({ raw: [], entities: [] });
      chain.getCount.mockResolvedValue(0);
      chain.execute.mockResolvedValue({ affected: 1 });
    }
    service = new PostCommentService(commentRepo as any, articleRepo as any, commentLikeService as any, { assertAllowed: jest.fn().mockResolvedValue(undefined) } as any);
  });

  describe('create', () => {
    it('新建评论返回 likeCount=0，与刷新后的列表行形状一致', async () => {
      const manager = makeManager();
      manager.findOne.mockImplementation((entity: unknown) =>
        Promise.resolve(entity === PostArticleEntity ? { id: 1 } : { userId: 7, nickName: '小明', avatar: null }),
      );
      articleRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

      const res = await service.create({ articleId: 1, content: '沙发' }, 7);

      expect(res.data).toMatchObject({ id: 5, likeCount: 0, parentId: null });
    });
  });

  describe('findGuestList', () => {
    it('每行带 likeCount：当前页全部评论 id 一次批量计数，没有点赞记录的补 0', async () => {
      articleRepo.findOne.mockResolvedValue({ id: 1 });
      const base = { articleId: 1, userId: 7, content: '', parentId: null, replyUserId: null };
      commentRepo.find.mockResolvedValue([
        { ...base, id: 3, parentId: null, createTime: new Date('2026-12-12T10:00:00Z') },
        { ...base, id: 4, parentId: 3, createTime: new Date('2026-12-12T10:01:00Z') },
      ]);
      listChain.getRawAndEntities.mockResolvedValue({
        raw: [
          { comment_id: 4, comment_article_id: 1, comment_user_id: 7, comment_content: '回复', comment_create_time: '2026-12-12 10:01:00.000', comment_parent_id: 3, comment_reply_user_id: 7, replyUser_nick_name: '小明' },
          { comment_id: 3, comment_article_id: 1, comment_user_id: 7, comment_content: '根评论', comment_create_time: '2026-12-12 10:00:00.000', comment_parent_id: null, comment_reply_user_id: null, replyUser_nick_name: null },
        ],
        entities: [],
      });
      commentLikeService.countByComments.mockResolvedValue(
        new Map([
          [3, 2],
          [99, 7],
        ]),
      );

      const res = await service.findGuestList({ articleId: 1, pageNum: 1, pageSize: 10 } as any);

      expect(commentLikeService.countByComments).toHaveBeenCalledTimes(1);
      // 只查当前页取到的评论（根 + 后代），不把全量评论 id 都带进去
      expect([...commentLikeService.countByComments.mock.calls[0][0]].sort()).toEqual([3, 4]);
      expect(res.data.list.find((item: { id: number }) => item.id === 3).likeCount).toBe(2);
      expect(res.data.list.find((item: { id: number }) => item.id === 4).likeCount).toBe(0);
    });

    it('计数查询失败时整个列表请求失败（不返回缺点赞数的半成品行）', async () => {
      articleRepo.findOne.mockResolvedValue({ id: 1 });
      commentRepo.find.mockResolvedValue([{ id: 3, articleId: 1, userId: 7, content: '根评论', parentId: null, replyUserId: null, createTime: new Date() }]);
      commentLikeService.countByComments.mockRejectedValue(new Error('db down'));

      await expect(service.findGuestList({ articleId: 1 } as any)).rejects.toThrow('db down');
    });
  });

  describe('删除评论级联清理点赞记录', () => {
    // 根评论 3 → 回复 4：collectCascade 依次 find「3 的子代」「4 的子代（无）」，最后按 id 集取待计数行
    const wireCascade = (children: { id: number; articleId: number }[], rows: { id: number; articleId: number }[]) => {
      const manager = makeManager();
      const byParent = [children, []];
      manager.find.mockImplementation((_entity: unknown, opts: { where: Record<string, unknown> }) =>
        Promise.resolve((opts.where.parentId ? byParent.shift() : rows) as { id: number; articleId: number }[]),
      );
      return manager;
    };

    it('本人删除带回复的评论：评论与其后代、以及它们的点赞记录在同一事务内删除', async () => {
      const manager = wireCascade([{ id: 4, articleId: 1 }], [
        { id: 3, articleId: 1 },
        { id: 4, articleId: 1 },
      ]);
      manager.findOne.mockResolvedValue({ id: 3, userId: 7 });
      articleRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

      const res = await service.removeOwn(3, 7);

      expect(manager.delete).toHaveBeenCalledWith(PostCommentEntity, { id: In([3, 4]) });
      expect(manager.delete).toHaveBeenCalledWith(PostCommentLikeEntity, { commentId: In([3, 4]) });
      // 两条 delete 落在同一个事务里
      expect(articleRepo.manager.transaction).toHaveBeenCalledTimes(1);
      expect(res.data).toEqual({ removed: 2 });
    });

    it('管理端批量删除：同样级联清理点赞记录', async () => {
      const manager = wireCascade([], [{ id: 3, articleId: 1 }]);
      articleRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

      await service.removeByIds([3]);

      expect(manager.delete).toHaveBeenCalledWith(PostCommentEntity, { id: In([3]) });
      expect(manager.delete).toHaveBeenCalledWith(PostCommentLikeEntity, { commentId: In([3]) });
    });

    it('非本人评论被拒绝：不删任何东西', async () => {
      const manager = makeManager();
      manager.findOne.mockResolvedValue({ id: 3, userId: 8 });
      articleRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

      await expect(service.removeOwn(3, 7)).rejects.toMatchObject({ msg: '只能删除自己的评论' });
      expect(manager.delete).not.toHaveBeenCalled();
    });
  });
});
