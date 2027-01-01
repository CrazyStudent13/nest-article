import { USER_RESTRICTED_CODE, PublishStatusEnum } from '@nest-article/shared';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { PostCommentService } from 'src/module/post/comment/comment.service';
import { PostArticleService } from 'src/module/post/article/article.service';
import { PostAuditService } from 'src/module/post/audit/audit.service';
import { PostSubjectService } from 'src/module/post/subject/subject.service';

/**
 * 写入口接入覆盖：评论、文章、审核、专栏服务在写库/频控之前调用发言处罚校验；
 * 禁言保留的止损动作（本人下架已发布文章）不被处罚校验拦住。
 * UserRestrictionService 自身判定规则见 user-restriction.service.spec.ts，本文件只验证接入位置与顺序。
 */
describe('用户发言处罚-服务层写入口接入', () => {
  const member = {
    userId: 7,
    user: { userId: 7, nickName: '会员七' },
    roles: ['member'],
    permissions: ['post:article:add', 'post:subject:add', 'post:article:submitAudit'],
  } as any;
  const restricted = () =>
    new BusinessException(USER_RESTRICTED_CODE, '你当前处于禁言期，暂不能操作。处罚原因：多次发布违规广告；解除时间：2026-12-20 12:00:00', {
      restriction: { id: 1, type: 'mute', reason: '多次发布违规广告', startTime: new Date().toISOString(), endTime: new Date(Date.now() + 86400000).toISOString() },
    });
  let restriction: { assertAllowed: jest.Mock };

  beforeEach(() => {
    restriction = { assertAllowed: jest.fn().mockRejectedValue(restricted()) };
  });

  it('评论：禁评/禁言校验在开启事务之前，被拒后不写评论、不递增计数', async () => {
    const articleRepo = { manager: { transaction: jest.fn() } };
    const service = new PostCommentService({} as any, articleRepo as any, {} as any, restriction as any);

    await expect(service.create({ articleId: 1, content: '评论内容' } as any, 7)).rejects.toMatchObject({ code: USER_RESTRICTED_CODE });
    expect(restriction.assertAllowed).toHaveBeenCalledWith(7, 'comment');
    expect(articleRepo.manager.transaction).not.toHaveBeenCalled();
  });

  it('文章：新建（含草稿）先校验 publish；被拒后不查专栏也不落库', async () => {
    const articleRepo = { save: jest.fn(), create: jest.fn(), manager: { transaction: jest.fn() } };
    const subjectRepo = { findOne: jest.fn() };
    const service = new PostArticleService(articleRepo as any, {} as any, {} as any, {} as any, subjectRepo as any, {} as any, {} as any, restriction as any);

    await expect(service.create({ title: '新文章', content: '正文', subjectId: 9 } as any, member)).rejects.toMatchObject({ code: USER_RESTRICTED_CODE });
    expect(restriction.assertAllowed).toHaveBeenCalledWith(7, 'publish');
    expect(subjectRepo.findOne).not.toHaveBeenCalled();
    expect(articleRepo.save).not.toHaveBeenCalled();
  });

  describe('文章更新：禁言只拦“继续发言/上架”，放行本人下架止损', () => {
    const articleRow = (overrides: Record<string, any> = {}) => ({
      id: 10,
      userId: 7,
      title: '旧标题',
      desc: '旧简介',
      content: '旧正文',
      cover: '',
      subjectId: 0,
      source: '0',
      publishStatus: PublishStatusEnum.PUBLISHED,
      auditStatus: '2',
      publishTime: new Date(),
      likeNum: 0,
      readNum: 0,
      commentNum: 0,
      collectNum: 0,
      delFlag: '0',
      ...overrides,
    });
    const makeService = (row: Record<string, any>, auditService: any = {}) => {
      const articleRepo = {
        findOne: jest.fn().mockResolvedValue(row),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
        manager: { transaction: jest.fn() },
      };
      const service = new PostArticleService(
        articleRepo as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        auditService as any,
        restriction as any,
      );
      return { service, articleRepo };
    };

    it('改标题/正文：publish 校验被拒，不写库', async () => {
      const { service, articleRepo } = makeService(articleRow());
      await expect(service.update({ id: 10, title: '改过的标题' } as any, member)).rejects.toMatchObject({ code: USER_RESTRICTED_CODE });
      expect(restriction.assertAllowed).toHaveBeenCalledWith(7, 'publish');
      expect(articleRepo.update).not.toHaveBeenCalled();
    });

    it('重新上架已下架文章：publish 校验被拒', async () => {
      const { service, articleRepo } = makeService(articleRow({ publishStatus: PublishStatusEnum.OFFLINE }));
      await expect(service.update({ id: 10, title: '旧标题', publishStatus: PublishStatusEnum.PUBLISHED } as any, member)).rejects.toMatchObject({
        code: USER_RESTRICTED_CODE,
      });
      expect(restriction.assertAllowed).toHaveBeenCalledWith(7, 'publish');
      expect(articleRepo.update).not.toHaveBeenCalled();
    });

    it('本人下架已发布文章（只改状态、内容不变）：即使禁言校验会拒绝也放行', async () => {
      const { service, articleRepo } = makeService(articleRow());
      const res = await service.update(
        { id: 10, title: '旧标题', desc: '旧简介', content: '旧正文', cover: '', subjectId: 0, source: '0', publishStatus: PublishStatusEnum.OFFLINE } as any,
        member,
      );
      expect(res.code).toBe(200);
      expect(restriction.assertAllowed).not.toHaveBeenCalled();
      expect(articleRepo.update).toHaveBeenCalledWith(
        { id: 10, publishStatus: PublishStatusEnum.PUBLISHED },
        expect.objectContaining({ publishStatus: PublishStatusEnum.OFFLINE }),
      );
    });
  });

  it('审核提交：校验先于限频自增与并发锁，被拒不吃提交配额', async () => {
    const redisService = { incr: jest.fn(), getClient: jest.fn() };
    const service = new PostAuditService({} as any, {} as any, {} as any, {} as any, {} as any, redisService as any, {} as any, restriction as any);

    await expect(service.submit({ title: '新文章', content: '正文' } as any, member)).rejects.toMatchObject({ code: USER_RESTRICTED_CODE });
    expect(restriction.assertAllowed).toHaveBeenCalledWith(7, 'publish');
    expect(redisService.incr).not.toHaveBeenCalled();
    expect(redisService.getClient).not.toHaveBeenCalled();
  });

  it('专栏新建 / 更新：校验 publish；被拒后不落库', async () => {
    const subjectRepo = {
      findOne: jest.fn().mockResolvedValue({ id: 5, userId: 7, title: '旧专栏', delFlag: '0' }),
      create: jest.fn(),
      save: jest.fn(),
      update: jest.fn(),
    };
    const service = new PostSubjectService(subjectRepo as any, {} as any, {} as any, restriction as any, {} as any);

    await expect(service.create({ title: '新专栏', desc: '简介' } as any, member)).rejects.toMatchObject({ code: USER_RESTRICTED_CODE });
    await expect(service.update({ id: 5, title: '改名的专栏' } as any, member)).rejects.toMatchObject({ code: USER_RESTRICTED_CODE });
    expect(restriction.assertAllowed).toHaveBeenCalledTimes(2);
    expect(restriction.assertAllowed).toHaveBeenNthCalledWith(1, 7, 'publish');
    expect(restriction.assertAllowed).toHaveBeenNthCalledWith(2, 7, 'publish');
    expect(subjectRepo.save).not.toHaveBeenCalled();
    expect(subjectRepo.update).not.toHaveBeenCalled();
  });
});
