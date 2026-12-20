import { Logger } from '@nestjs/common';
import { LessThanOrEqual } from 'typeorm';
import { AuditStatusEnum, PublishStatusEnum, UserRestrictionTypeEnum } from '@nest-article/shared';
import { PostArticleScheduleService } from './publish-schedule.service';
import { PostArticleEntity } from '../article/entities/article.entity';
import { SysNoticeEntity } from 'src/module/system/notice/entities/notice.entity';
import { BusinessException } from 'src/common/exceptions/business.exception';

/**
 * 文章定时发布服务（先审后时的「时」）：
 * - publishDue：只取到点的待发布文章；禁言暂缓；条件更新未命中不发布；到点通知与发布同事务；单篇失败不影响同批
 * - 作者动作：改时间（与提交同一可选窗口，8 小时后至 7 天内）/ 立即发布（禁言拦截、自己操作不发通知）/
 *   取消定时（与撤回同一回退口径）；归属与状态校验
 * 事务 manager mock 与 audit spec 同款
 */
describe('PostArticleScheduleService', () => {
  const articleRepo = { find: jest.fn(), manager: { transaction: jest.fn() } };
  const restrictionService = { assertAllowed: jest.fn(), getActiveMap: jest.fn() };
  let manager: { findOne: jest.Mock; update: jest.Mock; insert: jest.Mock };
  let service: PostArticleScheduleService;

  /** 作者视角的登录用户（普通 member） */
  const author = (overrides: Record<string, any> = {}) => ({ userId: 7, user: { userId: 7 }, roles: ['member'], ...overrides });

  /** 处于「待发布（定时）」的文章行：已过审、从未发布过、一小时后到点 */
  const scheduledRow = (overrides: Record<string, any> = {}) => ({
    id: 10,
    userId: 7,
    title: '定时文章',
    delFlag: '0',
    publishStatus: PublishStatusEnum.PENDING,
    auditStatus: AuditStatusEnum.APPROVED,
    publishTime: null,
    scheduledPublishTime: new Date(Date.now() + 3600 * 1000),
    ...overrides,
  });

  beforeEach(() => {
    jest.resetAllMocks();
    manager = { findOne: jest.fn(), update: jest.fn().mockResolvedValue({ affected: 1 }), insert: jest.fn().mockResolvedValue({}) };
    articleRepo.manager.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));
    restrictionService.assertAllowed.mockResolvedValue(undefined);
    restrictionService.getActiveMap.mockResolvedValue(new Map());
    service = new PostArticleScheduleService(articleRepo as any, restrictionService as any);
  });

  describe('publishDue（后台任务每轮调用）', () => {
    it('按「未删除 + 待发布 + 已通过 + 到点」取数，条件更新置为已发布、落实际发布时间并清空定时时间，通知同事务', async () => {
      const now = new Date();
      const fullTitle = '这是一篇标题很长很长的文章名称用于验证定时发布通知标题保留完整名称不截断';
      expect(Array.from(fullTitle).length).toBeLessThanOrEqual(64);
      const due = scheduledRow({ title: fullTitle, scheduledPublishTime: new Date(now.getTime() - 60 * 1000) });
      articleRepo.find.mockResolvedValue([due]);

      expect(await service.publishDue(now)).toBe(1);

      const query = articleRepo.find.mock.calls[0][0];
      expect(query.where).toMatchObject({ delFlag: '0', publishStatus: PublishStatusEnum.PENDING, auditStatus: AuditStatusEnum.APPROVED });
      expect(query.where.scheduledPublishTime).toEqual(LessThanOrEqual(now));
      expect(query.order).toEqual({ id: 'ASC' });
      // 条件带上读到的定时时间与全部前置状态：读后被并发改时间 / 取消 / 删除 / 发布时 affected=0，不会发错
      expect(manager.update).toHaveBeenCalledWith(
        PostArticleEntity,
        expect.objectContaining({ id: 10, publishStatus: PublishStatusEnum.PENDING, auditStatus: AuditStatusEnum.APPROVED, delFlag: '0', scheduledPublishTime: due.scheduledPublishTime }),
        { publishStatus: PublishStatusEnum.PUBLISHED, publishTime: now, scheduledPublishTime: null },
      );
      // 到点通知：type=5、定向发给作者（通知列表据正文里的文章链接给「查看文章」入口）
      expect(manager.insert).toHaveBeenCalledTimes(1);
      const notice = manager.insert.mock.calls[0][1] as Record<string, any>;
      expect(notice).toMatchObject({ noticeType: '5', userId: 7, status: '0', createBy: 'system' });
      expect(notice.noticeTitle).toBe(`你的文章《${fullTitle}》已定时发布`);
      expect(notice.noticeContent).toContain('/article/detail?id=10');
    });

    it('条件更新未命中（读后状态已变）：不发布、不写通知', async () => {
      articleRepo.find.mockResolvedValue([scheduledRow({ scheduledPublishTime: new Date(Date.now() - 1000) })]);
      manager.update.mockResolvedValue({ affected: 0 });

      expect(await service.publishDue()).toBe(0);
      expect(manager.insert).not.toHaveBeenCalled();
    });

    it('到点时作者处于禁言期：暂缓、留在待发布等禁言结束后补发；禁评不影响发文', async () => {
      articleRepo.find.mockResolvedValue([
        scheduledRow({ id: 10, userId: 7, scheduledPublishTime: new Date(Date.now() - 3000) }),
        scheduledRow({ id: 11, userId: 8, scheduledPublishTime: new Date(Date.now() - 2000) }),
        scheduledRow({ id: 12, userId: 9, scheduledPublishTime: new Date(Date.now() - 1000) }),
      ]);
      restrictionService.getActiveMap.mockResolvedValue(
        new Map([
          [7, { type: UserRestrictionTypeEnum.MUTE }],
          [8, { type: UserRestrictionTypeEnum.COMMENT }],
        ]),
      );

      expect(await service.publishDue()).toBe(2);
      expect(manager.update.mock.calls.map((call) => call[1].id)).toEqual([11, 12]);
      expect(restrictionService.getActiveMap).toHaveBeenCalledTimes(1);
      expect(restrictionService.getActiveMap.mock.calls[0][0]).toEqual([7, 8, 9]);
    });

    it('整批被禁言暂缓时仍继续消费后续批次，不让队首积压饿死后面的到期文章', async () => {
      const now = new Date();
      const overdue = new Date(now.getTime() - 60 * 1000);
      const mutedBatch = Array.from({ length: 100 }, (_, index) => scheduledRow({ id: index + 1, userId: 7, scheduledPublishTime: overdue }));
      const later = scheduledRow({ id: 101, userId: 8, scheduledPublishTime: overdue });
      articleRepo.find.mockResolvedValueOnce(mutedBatch).mockResolvedValueOnce([later]);
      restrictionService.getActiveMap.mockImplementation(async (userIds: number[]) =>
        userIds.includes(7) ? new Map([[7, { type: UserRestrictionTypeEnum.MUTE }]]) : new Map(),
      );

      expect(await service.publishDue(now)).toBe(1);

      expect(articleRepo.find).toHaveBeenCalledTimes(2);
      expect(articleRepo.find.mock.calls[0][0].where.id.value).toBe(0);
      expect(articleRepo.find.mock.calls[1][0].where.id.value).toBe(100);
      expect(manager.update).toHaveBeenCalledTimes(1);
      expect(manager.update).toHaveBeenCalledWith(
        PostArticleEntity,
        expect.objectContaining({ id: 101 }),
        expect.objectContaining({ publishStatus: PublishStatusEnum.PUBLISHED, publishTime: now, scheduledPublishTime: null }),
      );
    });

    it('单篇发布异常不影响同批其余文章（状态未变，下一轮仍会命中）', async () => {
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      articleRepo.find.mockResolvedValue([scheduledRow({ id: 10, scheduledPublishTime: new Date(Date.now() - 2000) }), scheduledRow({ id: 11, scheduledPublishTime: new Date(Date.now() - 1000) })]);
      articleRepo.manager.transaction
        .mockImplementationOnce(async () => {
          throw new Error('db down');
        })
        .mockImplementationOnce(async (cb: (m: unknown) => unknown) => cb(manager));

      expect(await service.publishDue()).toBe(1);
      expect(manager.update).toHaveBeenCalledTimes(1);
    });
  });

  describe('作者动作（改时间 / 立即发布 / 取消定时）', () => {
    it('改时间：窗口内更新定时时间，条件带上原时间（与到点发布并发时以后提交的为准）', async () => {
      const row = scheduledRow();
      const scheduledAt = new Date(Date.now() + 12 * 3600 * 1000);
      manager.findOne.mockResolvedValue(row);

      await service.reschedule({ id: 10, scheduledPublishTime: scheduledAt.toISOString() } as any, author() as any);

      expect(manager.update).toHaveBeenCalledWith(PostArticleEntity, { id: 10, scheduledPublishTime: row.scheduledPublishTime }, { scheduledPublishTime: scheduledAt });
    });

    it('改时间：窗口外（8 小时内 / 7 天外）400 拒绝，不进事务', async () => {
      const tooSoon = new Date(Date.now() + 3600 * 1000).toISOString();
      const tooFar = new Date(Date.now() + 8 * 24 * 3600 * 1000).toISOString();

      await expect(service.reschedule({ id: 10, scheduledPublishTime: tooSoon } as any, author() as any)).rejects.toMatchObject({
        code: 400,
        msg: '定时发布时间须在 8 小时后至 7 天内',
      });
      await expect(service.reschedule({ id: 10, scheduledPublishTime: tooFar } as any, author() as any)).rejects.toMatchObject({ code: 400 });
      expect(articleRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('立即发布：置为已发布并落实际发布时间；作者自己操作不发通知', async () => {
      manager.findOne.mockResolvedValue(scheduledRow());

      await service.publishNow(10, author() as any);

      expect(manager.update).toHaveBeenCalledWith(PostArticleEntity, expect.objectContaining({ id: 10 }), {
        publishStatus: PublishStatusEnum.PUBLISHED,
        publishTime: expect.any(Date),
        scheduledPublishTime: null,
      });
      expect(manager.insert).not.toHaveBeenCalled();
    });

    it('立即发布：禁言期被拦（与提交审核同口径），不进事务', async () => {
      restrictionService.assertAllowed.mockRejectedValue(new BusinessException(604, '禁言中'));

      await expect(service.publishNow(10, author() as any)).rejects.toMatchObject({ code: 604 });
      expect(articleRepo.manager.transaction).not.toHaveBeenCalled();
    });

    it('取消定时：与撤回同一回退口径（从未发布过 → 草稿 + 未提交、结论缓存清空），定时时间一并清空；禁言期仍可取消', async () => {
      manager.findOne.mockResolvedValue(scheduledRow({ auditUserId: 3, auditTime: new Date() }));
      restrictionService.assertAllowed.mockRejectedValue(new BusinessException(604, '禁言中'));

      await service.cancel(10, author() as any);

      expect(restrictionService.assertAllowed).not.toHaveBeenCalled();
      expect(manager.update).toHaveBeenCalledWith(
        PostArticleEntity,
        { id: 10 },
        {
          publishStatus: PublishStatusEnum.DRAFT,
          auditStatus: AuditStatusEnum.NOT_SUBMITTED,
          auditUserId: null,
          auditTime: null,
          auditRemark: null,
          scheduledPublishTime: null,
        },
      );
    });

    it('归属与状态把关：他人文章 403、不在定时发布中 500、文章不存在 500，均不落库', async () => {
      manager.findOne.mockResolvedValueOnce(scheduledRow({ userId: 99 }));
      await expect(service.cancel(10, author() as any)).rejects.toMatchObject({ code: 403, msg: '只能操作自己的文章' });

      manager.findOne.mockResolvedValueOnce(scheduledRow({ publishStatus: PublishStatusEnum.PUBLISHED, scheduledPublishTime: null }));
      await expect(service.cancel(10, author() as any)).rejects.toMatchObject({ code: 500, msg: '文章不在定时发布中，请刷新后重试' });

      manager.findOne.mockResolvedValueOnce(null);
      await expect(service.cancel(10, author() as any)).rejects.toMatchObject({ code: 500, msg: '文章不存在' });

      expect(manager.update).not.toHaveBeenCalled();
    });
  });
});
