import { PostNotifyService } from './notify.service';
import { PostCommentEntity } from '../comment/entities/comment.entity';
import { PostArticleEntity } from '../article/entities/article.entity';

/**
 * 通知已读水位（铃铛角标）：
 * - markRead 把互动分类水位推至当前（原子 upsert），缺省推平全部互动分类、带 category 只推该分类
 * - unreadCount：互动五分类（comment/like/collect/follow/update）按 create_time 严格比较；like = 文章赞 + 评论赞两路合计；
 *   system（sys_notice）走**逐条已读**——
 *   NOT EXISTS post_notify_read(category='n:<noticeId>') 标记，无水位比较（见 notify.service 注释）
 * - 水位与互动列均为 datetime(3) 毫秒粒度，服务层只需保证毫秒精度的 Date 原样透传（不截断到秒）
 */
describe('PostNotifyService（已读水位）', () => {
  const WATERMARK = new Date('2026-11-24T10:00:00.123+08:00');

  // 每个仓库独立的链式 qb：where/andWhere/innerJoin/leftJoin 自返回，末端 getCount
  const makeChain = () => {
    const chain: Record<string, jest.Mock> = {};
    for (const step of ['where', 'andWhere', 'innerJoin', 'leftJoin', 'select', 'addSelect', 'orderBy', 'addOrderBy', 'skip', 'take']) {
      chain[step] = jest.fn().mockReturnValue(chain);
    }
    chain.getCount = jest.fn().mockResolvedValue(0);
    chain.getRawMany = jest.fn().mockResolvedValue([]);
    chain.getRawAndEntities = jest.fn().mockResolvedValue({ raw: [], entities: [] });
    return chain;
  };
  const commentChain = makeChain();
  const likeChain = makeChain();
  const commentLikeChain = makeChain();
  const collectChain = makeChain();
  const followChain = makeChain();
  const updateChain = makeChain();
  const systemChain = makeChain();

  const readRepo = {
    find: jest.fn(),
    manager: { transaction: jest.fn(), query: jest.fn() },
  };
  const repos = {
    commentRepo: { createQueryBuilder: jest.fn().mockReturnValue(commentChain) },
    likeRepo: { createQueryBuilder: jest.fn().mockReturnValue(likeChain) },
    commentLikeRepo: { createQueryBuilder: jest.fn().mockReturnValue(commentLikeChain) },
    collectRepo: { createQueryBuilder: jest.fn().mockReturnValue(collectChain) },
    collectionRepo: {},
    articleRepo: { createQueryBuilder: jest.fn().mockReturnValue(updateChain) },
    followRepo: { createQueryBuilder: jest.fn().mockReturnValue(followChain) },
    noticeRepo: { createQueryBuilder: jest.fn().mockReturnValue(systemChain) },
  };
  const spacePrivacy = { findHiddenUserIds: jest.fn() };
  let service: PostNotifyService;

  beforeEach(() => {
    jest.resetAllMocks();
    // resetAllMocks 会清掉 mockReturnValue，重建 qb 路由
    repos.commentRepo.createQueryBuilder.mockReturnValue(commentChain);
    repos.likeRepo.createQueryBuilder.mockReturnValue(likeChain);
    repos.commentLikeRepo.createQueryBuilder.mockReturnValue(commentLikeChain);
    repos.collectRepo.createQueryBuilder.mockReturnValue(collectChain);
    repos.articleRepo.createQueryBuilder.mockReturnValue(updateChain);
    repos.followRepo.createQueryBuilder.mockReturnValue(followChain);
    repos.noticeRepo.createQueryBuilder.mockReturnValue(systemChain);
    for (const chain of [commentChain, likeChain, commentLikeChain, collectChain, followChain, updateChain, systemChain]) {
      for (const step of ['where', 'andWhere', 'innerJoin', 'leftJoin', 'select', 'addSelect', 'orderBy', 'addOrderBy', 'skip', 'take']) {
        chain[step].mockReturnValue(chain);
      }
      chain.getCount.mockResolvedValue(0);
      chain.getRawMany.mockResolvedValue([]);
      chain.getRawAndEntities.mockResolvedValue({ raw: [], entities: [] });
    }
    spacePrivacy.findHiddenUserIds.mockResolvedValue([]);
    // transaction 直接以 mock manager 执行回调
    readRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb({ query: jest.fn() }));
    service = new PostNotifyService(
      readRepo as any,
      repos.commentRepo as any,
      repos.likeRepo as any,
      repos.commentLikeRepo as any,
      repos.collectRepo as any,
      repos.collectionRepo as any,
      repos.articleRepo as any,
      repos.followRepo as any,
      repos.noticeRepo as any,
      spacePrivacy as any,
    );
  });

  describe('markRead', () => {
    it('缺省推平全部互动分类：comment/like/collect/follow/update 各 upsert 一条水位（system 走逐条已读不占水位）', async () => {
      const manager = { query: jest.fn() };
      readRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

      await service.markRead(7);

      const categories = manager.query.mock.calls.map((call) => call[1][1]);
      expect(categories).toEqual(['comment', 'like', 'collect', 'follow', 'update']);
      // 水位值原样透传（同一 Date 实例写满 INSERT/UPDATE 槽位），不截断不换算
      for (const call of manager.query.mock.calls) {
        expect(call[1][0]).toBe(7);
        expect(call[1][2]).toBeInstanceOf(Date);
        expect(call[1][3]).toBe(call[1][2]);
      }
    });

    it('带 category 只推该分类', async () => {
      const manager = { query: jest.fn() };
      readRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

      await service.markRead(7, 'like');

      expect(manager.query).toHaveBeenCalledTimes(1);
      expect(manager.query.mock.calls[0][1]).toEqual([7, 'like', expect.any(Date), expect.any(Date)]);
    });
  });

  describe('readNotices', () => {
    it('逐条写已读标记：category=n:<noticeId>，去重且最多 100 条', async () => {
      const manager = { query: jest.fn() };
      readRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

      await service.readNotices(7, [3, 3, 5]);

      expect(manager.query).toHaveBeenCalledTimes(2);
      expect(manager.query.mock.calls[0][1]).toEqual([7, 'n:3', expect.any(Date)]);
      expect(manager.query.mock.calls[1][1]).toEqual([7, 'n:5', expect.any(Date)]);
    });

    it('无有效 id（越界/非正整数）直接返回，不发查询', async () => {
      const manager = { query: jest.fn() };
      readRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

      await service.readNotices(7, [0, -1]);

      expect(manager.query).not.toHaveBeenCalled();
    });

    it('全部已读：一条 INSERT...SELECT 覆盖可见公告，登录人参数贯穿写入与可见性过滤', async () => {
      // readAllNotices 不走事务，直接 readRepo.manager.query
      const managerQuery = jest.fn();
      readRepo.manager.query = managerQuery;

      await service.readAllNotices(7);

      expect(managerQuery).toHaveBeenCalledTimes(1);
      expect(String(managerQuery.mock.calls[0][0])).toContain('INSERT INTO post_notify_read');
      expect(managerQuery.mock.calls[0][1]).toEqual([7, expect.any(Date), 7]);
    });
  });

  describe('unreadCount', () => {
    it('互动五分类按水位比较；system 链挂 NOT EXISTS 逐条已读过滤且不计水位', async () => {
      readRepo.find.mockResolvedValue([{ category: 'like', readTime: WATERMARK }]);
      likeChain.getCount.mockResolvedValue(2);
      commentChain.getCount.mockResolvedValue(3);
      followChain.getCount.mockResolvedValue(1);
      updateChain.getCount.mockResolvedValue(5);
      systemChain.getCount.mockResolvedValue(4);

      const res = await service.unreadCount(7);

      expect(likeChain.andWhere).toHaveBeenCalledWith('like.createTime > :likeRead', { likeRead: WATERMARK });
      const createTimeFilters = (chain: Record<string, jest.Mock>) => chain.andWhere.mock.calls.filter((call) => String(call[0]).includes('createTime >'));
      expect(createTimeFilters(commentChain)).toHaveLength(0);
      expect(createTimeFilters(collectChain)).toHaveLength(0);
      expect(createTimeFilters(followChain)).toHaveLength(0);
      // system：无水位比较，但必须挂逐条已读排除（NOT EXISTS），否则角标永远清不掉
      expect(createTimeFilters(systemChain)).toHaveLength(0);
      const notExistsFilters = systemChain.andWhere.mock.calls.filter((call) => String(call[0]).includes('NOT EXISTS'));
      expect(notExistsFilters).toHaveLength(1);
      // 评论赞并入 like：同一条水位也挂到评论赞链上（进「赞和收藏」栏一次清两路）
      expect(commentLikeChain.andWhere).toHaveBeenCalledWith('like.createTime > :commentLikeRead', { commentLikeRead: WATERMARK });
      expect(res.data).toEqual({ comment: 3, like: 2, collect: 0, follow: 1, update: 5, system: 4, total: 15 });
    });

    it('like = 文章赞 + 评论赞两路合计；评论赞口径排除自赞并限定已发布未删文章（与列表口径一致，角标才清得掉）', async () => {
      readRepo.find.mockResolvedValue([{ category: 'like', readTime: WATERMARK }]);
      likeChain.getCount.mockResolvedValue(2);
      commentLikeChain.getCount.mockResolvedValue(1);

      const res = await service.unreadCount(7);

      expect(commentLikeChain.innerJoin).toHaveBeenCalledWith(PostCommentEntity, 'comment', 'comment.id = like.commentId');
      expect(commentLikeChain.innerJoin).toHaveBeenCalledWith(PostArticleEntity, 'article', 'article.id = comment.articleId');
      expect(commentLikeChain.where).toHaveBeenCalledWith('comment.userId = :userId', { userId: 7 });
      const conditions = commentLikeChain.andWhere.mock.calls.map((call) => String(call[0]));
      expect(conditions).toContain('like.userId <> :userId');
      expect(conditions).toContain('article.delFlag = :delFlag');
      expect(conditions).toContain('article.publishStatus = :publishStatus');
      expect(res.data).toMatchObject({ like: 3 });
      expect(res.data.total).toBe(3);
    });

    it('无 like 水位时两路赞都不挂时间过滤，全部计为未读', async () => {
      readRepo.find.mockResolvedValue([]);
      likeChain.getCount.mockResolvedValue(2);
      commentLikeChain.getCount.mockResolvedValue(1);

      const res = await service.unreadCount(7);

      const createTimeFilters = (chain: Record<string, jest.Mock>) => chain.andWhere.mock.calls.filter((call) => String(call[0]).includes('createTime >'));
      expect(createTimeFilters(likeChain)).toHaveLength(0);
      expect(createTimeFilters(commentLikeChain)).toHaveLength(0);
      expect(res.data).toMatchObject({ like: 3, total: 3 });
    });

    it('收到的收藏：创建者隐藏 collect 后排除其收藏，未读 collect 角标与列表同口径', async () => {
      readRepo.find.mockResolvedValue([]);
      collectChain.getRawMany.mockResolvedValue([{ ownerId: 99 }, { ownerId: 100 }]);
      spacePrivacy.findHiddenUserIds.mockResolvedValue([99]);

      await service.unreadCount(7);

      expect(spacePrivacy.findHiddenUserIds).toHaveBeenCalledWith([99, 100], 'collect', 7);
      expect(collectChain.andWhere).toHaveBeenCalledWith('collection.userId NOT IN (:...hiddenOwnerIds)', { hiddenOwnerIds: [99] });
      expect(collectChain.getCount).toHaveBeenCalled();
    });

    it('update：有水位时按 publish_time 秒级截断比较，并保留订阅/关注时间基线', async () => {
      readRepo.find.mockResolvedValue([{ category: 'update', readTime: WATERMARK }]);

      await service.unreadCount(7);

      const publishTimeFilter = updateChain.andWhere.mock.calls.find((call) => String(call[0]).includes('DATE_FORMAT(:updateRead'));
      expect(publishTimeFilter).toBeTruthy();
      expect(String(publishTimeFilter![0])).toContain('article.publishTime >');
      expect(publishTimeFilter![1]).toEqual({ updateRead: WATERMARK });
      // 订阅/关注前的老文章不计入更新：两类来源的基线条件始终存在
      const baselineFilter = updateChain.andWhere.mock.calls.find(
        (call) => String(call[0]).includes('sub.create_time') && String(call[0]).includes('f.create_time'),
      );
      expect(baselineFilter).toBeTruthy();
      expect(String(baselineFilter![0])).toContain('post_subject_sub');
      expect(String(baselineFilter![0])).toContain('post_follow');
    });
  });

  describe('findUpdates', () => {
    it('两类来源按文章合并，回传来源标记，分页并按发布时间倒序', async () => {
      updateChain.getRawAndEntities.mockResolvedValue({
        raw: [
          {
            article_id: 12,
            article_title: '新攻略',
            article_desc: '简介',
            article_cover: '/upload/a.png',
            article_author: '旧昵称',
            article_user_id: 5,
            article_subject_id: 3,
            article_publish_time: '2026-12-02 10:00:00',
            via_subject: 1,
            via_follow: 0,
            subject_title: '游戏攻略整理',
            author_nick_name: '达尼亚',
          },
          {
            article_id: 13,
            article_title: '关注作者的新文',
            article_desc: null,
            article_cover: null,
            article_author: null,
            article_user_id: 8,
            article_subject_id: 0,
            article_publish_time: '2026-12-02 09:00:00',
            via_subject: 0,
            via_follow: 1,
            subject_title: null,
            author_nick_name: '某某',
          },
        ],
        entities: [],
      });
      updateChain.getCount.mockResolvedValue(2);

      const res = await service.findUpdates(7, { pageNum: 1, pageSize: 10 } as any);

      expect(updateChain.orderBy).toHaveBeenCalledWith('article.publishTime', 'DESC');
      expect(updateChain.addOrderBy).toHaveBeenCalledWith('article.id', 'DESC');
      expect(updateChain.skip).toHaveBeenCalledWith(0);
      expect(updateChain.take).toHaveBeenCalledWith(10);
      expect(res.data.total).toBe(2);
      expect(res.data.list[0]).toEqual({
        articleId: 12,
        articleTitle: '新攻略',
        articleDesc: '简介',
        articleCover: '/upload/a.png',
        author: '达尼亚',
        authorId: 5,
        publishTime: '2026-12-02 10:00:00',
        subjectId: 3,
        subjectTitle: '游戏攻略整理',
        viaSubject: true,
        viaFollow: false,
      });
      expect(res.data.list[1]).toEqual({
        articleId: 13,
        articleTitle: '关注作者的新文',
        articleDesc: null,
        articleCover: null,
        author: '某某',
        authorId: 8,
        publishTime: '2026-12-02 09:00:00',
        subjectId: 0,
        subjectTitle: null,
        viaSubject: false,
        viaFollow: true,
      });
    });

    it('带 keyword 时按标题/作者昵称/冗余作者名模糊筛选，trim 后绑定 %kw%', async () => {
      await service.findUpdates(7, { pageNum: 1, pageSize: 10, keyword: '  攻略 ' } as any);

      expect(updateChain.andWhere).toHaveBeenCalledWith(
        '(article.title LIKE :kw OR authorUser.nickName LIKE :kw OR article.author LIKE :kw)',
        { kw: '%攻略%' },
      );
    });

    it('keyword 为空白时不追加筛选条件', async () => {
      await service.findUpdates(7, { pageNum: 1, pageSize: 10, keyword: '   ' } as any);

      const likeOrCall = updateChain.andWhere.mock.calls.find((call) => String(call[0]).includes('LIKE :kw'));
      expect(likeOrCall).toBeUndefined();
    });
  });
});
