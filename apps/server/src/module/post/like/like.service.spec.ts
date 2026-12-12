import { PostLikeService } from './like.service';

/**
 * 点赞管理列表（文章赞 + 评论赞并成一条时间线）：
 * - 类型筛选决定出哪条分支；按评论内容筛选时文章赞分支不出
 * - 公共筛选落到两条分支各自的表别名上，参数全部占位符绑定
 * - 合并后统一排序分页、总数按合并结果计；行拼平带 likeType
 * 列表走 Repository.query（手写 UNION ALL），mock 只认 SQL 文本与参数
 */
describe('PostLikeService', () => {
  const likeRepo = {
    query: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const articleRepo = {
    manager: { transaction: jest.fn() },
  };
  let service: PostLikeService;
  // 每个用例里列表查询（第一条非 COUNT 的 SQL）的文本
  let listSql: string;
  // 每个用例里列表查询的入参
  let listParams: unknown[];

  /** 默认取数：列表回空、总数回 7（字符串，验证数字化）；用例可覆盖 rows */
  const mockQuery = (rows: Record<string, any>[] = [], total: string | number = '7') => {
    likeRepo.query.mockImplementation((sql: string, params: unknown[]) => {
      if (sql.startsWith('SELECT COUNT(*)')) {
        return Promise.resolve([{ total }]);
      }
      listSql = sql;
      listParams = params;
      return Promise.resolve(rows);
    });
  };

  beforeEach(() => {
    jest.resetAllMocks();
    mockQuery();
    service = new PostLikeService(likeRepo as any, articleRepo as any);
  });

  describe('findAdminList', () => {
    it('缺省全部：两条分支 UNION ALL，按时间倒序分页，总数按合并结果计', async () => {
      const res = await service.findAdminList({ pageNum: 2, pageSize: 10 } as any);

      const branches = listSql.split(' UNION ALL ');
      expect(branches).toHaveLength(2);
      // 两条分支同构：列的顺序一致，文章赞分支的评论相关列补 NULL
      expect(branches[0]).toContain("SELECT 'article' AS like_type, l.id, l.user_id, l.create_time, l.article_id");
      expect(branches[0]).toContain('NULL AS comment_id, NULL AS comment_content');
      expect(branches[0]).toContain('FROM post_like l');
      expect(branches[0]).not.toContain('post_comment');
      expect(branches[1]).toContain("SELECT 'comment' AS like_type, l.id, l.user_id, l.create_time, a.id AS article_id");
      expect(branches[1]).toContain('FROM post_comment_like l');
      expect(branches[1]).toContain('LEFT JOIN post_comment c ON c.id = l.comment_id');
      expect(branches[1]).toContain('LEFT JOIN sys_user ru ON ru.user_id = c.reply_user_id');
      // 分支 SQL 以换行加缩进开头，匹配时留出空白
      expect(listSql).toMatch(/^SELECT \* FROM \(\(\s+SELECT 'article'/);
      expect(listSql).toMatch(/ORDER BY t\.create_time DESC, t\.like_type, t\.id DESC LIMIT \? OFFSET \?$/);
      expect(listParams).toEqual([10, 10]);
      expect(likeRepo.query).toHaveBeenNthCalledWith(2, expect.stringMatching(/^SELECT COUNT\(\*\) AS total FROM \(\(\s+SELECT '\w+' AS like_type[\s\S]*\)\s*\) t$/), []);
      expect(res.data.total).toBe(7);
    });

    it('type=article：只出文章赞分支', async () => {
      await service.findAdminList({ pageNum: 1, pageSize: 10, type: 'article' } as any);

      expect(listSql).toContain("SELECT 'article' AS like_type");
      expect(listSql).toContain('FROM post_like l');
      expect(listSql).not.toContain('UNION ALL');
      expect(listSql).not.toContain('post_comment');
    });

    it('type=comment：只出评论赞分支', async () => {
      await service.findAdminList({ pageNum: 1, pageSize: 10, type: 'comment' } as any);

      expect(listSql).toContain("SELECT 'comment' AS like_type");
      expect(listSql).toContain('FROM post_comment_like l');
      expect(listSql).not.toContain('UNION ALL');
      expect(listSql).not.toContain('post_like l');
    });

    it('公共筛选：文章标题 / 点赞人 / 点赞时间落到两条分支各自的表别名上，参数先文章赞后评论赞', async () => {
      await service.findAdminList({
        pageNum: 1,
        pageSize: 10,
        title: '上线',
        nickName: '小明',
        params: { beginTime: '2026-12-01 00:00:00', endTime: '2026-12-12 23:59:59' },
      } as any);

      const where = 'WHERE a.title LIKE ? AND u.nick_name LIKE ? AND l.create_time BETWEEN ? AND ?';
      const [article, comment] = listSql.split(' UNION ALL ');
      expect(article).toContain(where);
      expect(comment).toContain(where);
      expect(listParams).toEqual([
        '%上线%',
        '%小明%',
        '2026-12-01 00:00:00',
        '2026-12-12 23:59:59',
        '%上线%',
        '%小明%',
        '2026-12-01 00:00:00',
        '2026-12-12 23:59:59',
        10,
        0,
      ]);
    });

    it('按评论内容筛选：只进评论赞分支，且文章赞分支不出（文章赞不可能命中）', async () => {
      await service.findAdminList({ pageNum: 1, pageSize: 10, content: '写得好' } as any);

      expect(listSql).not.toContain('UNION ALL');
      expect(listSql).toContain("SELECT 'comment' AS like_type");
      expect(listSql).toContain('WHERE c.content LIKE ?');
      expect(listParams).toEqual(['%写得好%', 10, 0]);
    });

    it('type=comment 与评论内容同时给：评论内容排在公共筛选之后', async () => {
      await service.findAdminList({ pageNum: 1, pageSize: 10, type: 'comment', title: '上线', content: '写得好' } as any);

      expect(listSql).toContain('WHERE a.title LIKE ? AND c.content LIKE ?');
      expect(listParams).toEqual(['%上线%', '%写得好%', 10, 0]);
    });

    it('type=article 且按评论内容筛选：两类都不可能命中，直接返回空、不发查询', async () => {
      const res = await service.findAdminList({ pageNum: 1, pageSize: 10, type: 'article', content: '写得好' } as any);

      expect(res.data).toEqual({ list: [], total: 0 });
      expect(likeRepo.query).not.toHaveBeenCalled();
    });

    it('行拼平：带 likeType；评论已删 / 文章已删时降级 null；空昵称归一为 null', async () => {
      mockQuery(
        [
          {
            like_type: 'article',
            id: 3,
            user_id: 8,
            create_time: '2026-12-12 11:00:00.000',
            article_id: 5,
            article_title: '标题',
            article_cover: '/c.png',
            nick_name: '小明',
            comment_id: null,
            comment_content: null,
            comment_user_id: null,
            parent_id: null,
            reply_nick_name: null,
            comment_nick_name: null,
          },
          {
            like_type: 'comment',
            // 两张表主键各自自增：与上一行的 id 相同也是不同记录，靠 likeType 区分
            id: 3,
            user_id: 8,
            create_time: '2026-12-12 10:00:00.000',
            article_id: null,
            article_title: null,
            article_cover: null,
            nick_name: '小明',
            comment_id: 9,
            comment_content: '回复',
            comment_user_id: 6,
            parent_id: 2,
            reply_nick_name: '',
            comment_nick_name: '路人',
          },
        ],
        2,
      );

      const res = await service.findAdminList({ pageNum: 1, pageSize: 10 } as any);

      expect(res.data.total).toBe(2);
      expect(res.data.list[0]).toEqual({
        likeType: 'article',
        id: 3,
        commentId: null,
        commentContent: null,
        commentUserId: null,
        commentNickName: null,
        parentId: null,
        replyNickName: null,
        articleId: 5,
        articleTitle: '标题',
        articleCover: '/c.png',
        userId: 8,
        nickName: '小明',
        createTime: '2026-12-12 11:00:00.000',
      });
      expect(res.data.list[1]).toEqual({
        likeType: 'comment',
        id: 3,
        commentId: 9,
        commentContent: '回复',
        commentUserId: 6,
        commentNickName: '路人',
        parentId: 2,
        replyNickName: null,
        articleId: null,
        articleTitle: null,
        articleCover: null,
        userId: 8,
        nickName: '小明',
        createTime: '2026-12-12 10:00:00.000',
      });
    });
  });
});
