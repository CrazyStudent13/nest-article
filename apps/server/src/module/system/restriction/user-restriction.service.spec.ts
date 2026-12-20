import { IsNull } from 'typeorm';
import {
  USER_RESTRICTED_CODE,
  UserRestrictionDurationEnum,
  UserRestrictionStatusEnum,
  UserRestrictionTypeEnum,
} from '@nest-article/shared';
import { SysNoticeEntity } from 'src/module/system/notice/entities/notice.entity';
import { UserEntity } from 'src/module/system/user/entities/sys-user.entity';
import { UserRestrictionEntity } from './entities/user-restriction.entity';
import { UserRestrictionService } from './user-restriction.service';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const makeRow = (overrides: Record<string, any> = {}): UserRestrictionEntity =>
  ({
    id: 1,
    userId: 7,
    type: UserRestrictionTypeEnum.MUTE,
    reason: '多次在评论区发布广告引流',
    startTime: new Date(Date.now() - HOUR),
    endTime: new Date(Date.now() + DAY),
    grantedBy: 1,
    source: 'manual',
    sourceId: null,
    revokedAt: null,
    revokedBy: null,
    revokeReason: null,
    createTime: new Date(),
    ...overrides,
  }) as UserRestrictionEntity;

describe('UserRestrictionService', () => {
  const restrictionRepo: any = { find: jest.fn(), manager: { transaction: jest.fn() } };
  const userRepo: any = { find: jest.fn(), query: jest.fn(), createQueryBuilder: jest.fn() };
  let service: UserRestrictionService;
  let manager: any;

  const makeManager = () => ({
    findOne: jest.fn().mockResolvedValue({ userId: 7, nickName: '会员七' }),
    query: jest.fn().mockResolvedValue([{ roleKey: 'member' }]),
    find: jest.fn().mockResolvedValue([]),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    create: jest.fn((_entity: unknown, data: Record<string, any>) => ({ ...data })),
    save: jest.fn(async (_entity: unknown, data: Record<string, any>) => ({ ...data, id: 99 })),
    insert: jest.fn().mockResolvedValue({}),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    restrictionRepo.find.mockResolvedValue([]);
    userRepo.find.mockResolvedValue([]);
    manager = makeManager();
    restrictionRepo.manager.transaction.mockImplementation(async (cb: (m: any) => any) => cb(manager));
    service = new UserRestrictionService(restrictionRepo, userRepo);
  });

  describe('assertAllowed（服务端强制校验）', () => {
    it('禁评：拦截评论/回复，不拦发文；报错带 604、具体原因和解除时间', async () => {
      restrictionRepo.find.mockResolvedValue([makeRow({ type: UserRestrictionTypeEnum.COMMENT, reason: '评论区刷屏辱骂他人' })]);

      await expect(service.assertAllowed(7, 'publish')).resolves.toBeUndefined();
      let error: any;
      try {
        await service.assertAllowed(7, 'comment');
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe(USER_RESTRICTED_CODE);
      expect(error.data.restriction).toMatchObject({ type: 'comment', reason: '评论区刷屏辱骂他人' });
      expect(error.msg).toContain('禁评期');
      expect(error.msg).toContain('处罚原因：评论区刷屏辱骂他人');
      expect(error.msg).toMatch(/解除时间：\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/);
    });

    it('禁言：评论与发文/更新/提交审核都拦截，报错明确指出原因与永久有效', async () => {
      restrictionRepo.find.mockResolvedValue([makeRow({ reason: '多次发布违规广告', endTime: null })]);

      for (const capability of ['comment', 'publish'] as const) {
        await expect(service.assertAllowed(7, capability)).rejects.toMatchObject({ code: 604 });
      }
      await expect(service.assertAllowed(7, 'publish')).rejects.toMatchObject({
        msg: expect.stringContaining('处罚原因：多次发布违规广告；解除时间：永久（需管理员解除）'),
      });
    });

    it('已到期或已解除的记录不再拦截；多条脏数据同时生效时按更重的禁言处理', async () => {
      restrictionRepo.find.mockResolvedValue([
        makeRow({ id: 1, type: 'comment', endTime: new Date(Date.now() - 1000) }),
        makeRow({ id: 2, type: 'comment', revokedAt: new Date(), revokeReason: '管理员解除' }),
        makeRow({ id: 3, type: 'mute', endTime: new Date(Date.now() + DAY) }),
      ]);

      await expect(service.assertAllowed(7, 'publish')).rejects.toMatchObject({ code: 604 });
      restrictionRepo.find.mockResolvedValue([makeRow({ endTime: new Date(Date.now() - 1000) })]);
      await expect(service.assertAllowed(7, 'comment')).resolves.toBeUndefined();
    });
  });

  describe('grantInTransaction（授予 + 同事务通知）', () => {
    const dto = (overrides: Record<string, any> = {}) => ({
      userId: 7,
      type: UserRestrictionTypeEnum.COMMENT,
      duration: UserRestrictionDurationEnum.SEVEN_DAYS,
      reason: '  多次发表攻击性评论  ',
      ...overrides,
    });

    it('仅注册会员可被处罚：自动从查询结果识别角色，含后台角色的账号被拒绝且不写库', async () => {
      manager.query.mockResolvedValue([{ roleKey: 'member' }, { roleKey: 'editor' }]);
      await expect(service.grantInTransaction(manager, dto() as any, 1)).rejects.toMatchObject({ code: 400, msg: '仅注册会员账号可被禁评或禁言' });
      expect(manager.save).not.toHaveBeenCalled();
      expect(manager.insert).not.toHaveBeenCalled();

      manager.query.mockResolvedValue([{ roleKey: 'editor' }]);
      await expect(service.grantInTransaction(manager, dto() as any, 1)).rejects.toMatchObject({ msg: '仅注册会员账号可被禁评或禁言' });
    });

    it('新增禁评：保存生效记录并同事务写“账号处罚”通知，通知逐字包含原因、类型和解除时间', async () => {
      const before = Date.now();
      const saved = await service.grantInTransaction(manager, dto() as any, 1);
      const after = Date.now();

      expect(saved).toMatchObject({ userId: 7, type: 'comment', reason: '多次发表攻击性评论', grantedBy: 1, source: 'manual', revokedAt: null });
      expect(saved.startTime.getTime()).toBeGreaterThanOrEqual(before);
      expect(saved.endTime.getTime() - saved.startTime.getTime()).toBe(7 * DAY);
      expect(manager.insert).toHaveBeenCalledWith(
        SysNoticeEntity,
        expect.objectContaining({
          noticeTitle: '你的账号已被禁评',
          noticeType: '6',
          userId: 7,
          createBy: 'system',
          status: '0',
        }),
      );
      const notice = manager.insert.mock.calls[0][1];
      expect(notice.noticeContent).toContain('**处罚原因**：多次发表攻击性评论');
      expect(notice.noticeContent).toContain('**禁评**');
      expect(notice.noticeContent).toContain('**解除时间**：');
      expect(notice.noticeContent).not.toContain('永久有效');
    });

    it('永久禁言：end_time=null，通知说明永久有效与受限范围', async () => {
      const saved = await service.grantInTransaction(
        manager,
        dto({ type: UserRestrictionTypeEnum.MUTE, duration: UserRestrictionDurationEnum.PERMANENT }) as any,
        1,
      );
      expect(saved.endTime).toBeNull();
      const notice = manager.insert.mock.calls[0][1];
      expect(notice.noticeTitle).toBe('你的账号已被禁言');
      expect(notice.noticeContent).toContain('**解除时间**：永久有效（需管理员解除）');
      expect(notice.noticeContent).toContain('仍可撤回审核、下架或删除自己的内容');
    });

    it('同档顺延：新到期时间 = 原到期时间 + 新时长；旧记录标记被替代并保留，仍只产生一条生效记录', async () => {
      const oldEnd = new Date(Date.now() + 2 * HOUR);
      const old = makeRow({ id: 5, type: 'comment', endTime: oldEnd, reason: '旧原因' });
      manager.find.mockResolvedValue([old]);

      const saved = await service.grantInTransaction(
        manager,
        dto({ duration: UserRestrictionDurationEnum.ONE_DAY, reason: '再次违规' }) as any,
        1,
      );

      expect(saved.endTime.getTime()).toBe(oldEnd.getTime() + DAY);
      expect(manager.update).toHaveBeenCalledWith(
        UserRestrictionEntity,
        { id: 5 },
        expect.objectContaining({ revokedBy: 1, revokeReason: '同档顺延，被新处罚替代' }),
      );
      expect(manager.save).toHaveBeenCalledTimes(1);
      expect(manager.insert).toHaveBeenCalledWith(SysNoticeEntity, expect.objectContaining({ noticeContent: expect.stringContaining('再次违规') }));
    });

    it('永久同档再次处罚仍为永久；自定义截止时间需晚于当前到期时间', async () => {
      manager.find.mockResolvedValue([makeRow({ id: 5, type: 'mute', endTime: null })]);
      const saved = await service.grantInTransaction(manager, dto({ type: 'mute', duration: '7d' }) as any, 1);
      expect(saved.endTime).toBeNull();

      manager.find.mockResolvedValue([makeRow({ id: 6, type: 'mute', endTime: new Date(Date.now() + 10 * DAY) })]);
      await expect(
        service.grantInTransaction(manager, dto({ type: 'mute', duration: 'custom', endTime: new Date(Date.now() + DAY).toISOString() }) as any, 1),
      ).rejects.toMatchObject({ code: 400, msg: expect.stringContaining('自定义截止时间需晚于当前处罚到期时间') });
    });

    it('升级：禁评生效中可升级为禁言，禁评被替代、禁言立即从当前时间计算', async () => {
      const oldEnd = new Date(Date.now() + 30 * DAY);
      manager.find.mockResolvedValue([makeRow({ id: 8, type: 'comment', endTime: oldEnd })]);

      const saved = await service.grantInTransaction(
        manager,
        dto({ type: UserRestrictionTypeEnum.MUTE, duration: UserRestrictionDurationEnum.ONE_HOUR }) as any,
        2,
      );

      expect(saved).toMatchObject({ type: 'mute', id: 99 });
      expect(saved.endTime.getTime()).toBeLessThan(oldEnd.getTime());
      expect(manager.update).toHaveBeenCalledWith(UserRestrictionEntity, { id: 8 }, expect.objectContaining({ revokeReason: '升级为禁言，被新处罚替代', revokedBy: 2 }));
      expect(manager.insert.mock.calls[0][1].noticeTitle).toBe('你的账号已被禁言');
    });

    it('禁言生效中拒绝再发禁评，不关闭原记录也不写通知', async () => {
      manager.find.mockResolvedValue([makeRow({ id: 9, type: 'mute' })]);
      await expect(service.grantInTransaction(manager, dto({ type: 'comment' }) as any, 1)).rejects.toMatchObject({
        code: 400,
        msg: '当前已有更重的禁言处罚生效中，无需再禁评',
      });
      expect(manager.update).not.toHaveBeenCalled();
      expect(manager.insert).not.toHaveBeenCalled();
    });

    it('校验必填原因、非法自定义时间（过去）与角色不存在', async () => {
      await expect(service.grantInTransaction(manager, dto({ reason: '   ' }) as any, 1)).rejects.toMatchObject({ code: 400, msg: '请填写处罚原因' });
      await expect(
        service.grantInTransaction(manager, dto({ duration: 'custom', endTime: new Date(Date.now() - 1000).toISOString() }) as any, 1),
      ).rejects.toMatchObject({ code: 400, msg: '自定义截止时间必须晚于当前时间' });
      manager.query.mockResolvedValue([]);
      await expect(service.grantInTransaction(manager, dto() as any, 1)).rejects.toMatchObject({ msg: '仅注册会员账号可被禁评或禁言' });
    });

    it('举报处理联动：落来源 source=report 与 source_id', async () => {
      const saved = await service.grantInTransaction(manager, dto({ type: 'mute' }) as any, 9, { source: 'report', sourceId: 321 });
      expect(saved).toMatchObject({ source: 'report', sourceId: 321 });
    });
  });

  describe('并发安全：同一用户的授予串行，不会出现两条同时生效', () => {
    const dto = (overrides: Record<string, any> = {}) => ({
      userId: 7,
      type: UserRestrictionTypeEnum.COMMENT,
      duration: UserRestrictionDurationEnum.SEVEN_DAYS,
      reason: '多次发表攻击性评论',
      ...overrides,
    });
    const EXCLUSIVE_LOCK = { mode: 'pessimistic_write' };

    it('先排他锁住目标用户行，再带锁读该用户的处罚记录，之后才关旧插新写通知', async () => {
      manager.find.mockResolvedValue([makeRow({ id: 5, type: UserRestrictionTypeEnum.COMMENT })]);

      await service.grantInTransaction(manager, dto() as any, 1);

      expect(manager.findOne).toHaveBeenCalledWith(UserEntity, {
        where: { userId: 7, delFlag: '0' },
        select: ['userId', 'nickName'],
        lock: EXCLUSIVE_LOCK,
      });
      // 旧记录也必须是加锁读：举报联动的事务此前已建立可重复读快照，普通读看不到等锁期间别人刚提交的处罚
      expect(manager.find).toHaveBeenCalledTimes(1);
      expect(manager.find).toHaveBeenCalledWith(UserRestrictionEntity, { where: { userId: 7, revokedAt: IsNull() }, lock: EXCLUSIVE_LOCK });
      // 顺序：锁用户行 → 读旧记录 → 写操作
      const [lockUserRow, readOldRows] = [manager.findOne.mock.invocationCallOrder[0], manager.find.mock.invocationCallOrder[0]];
      expect(lockUserRow).toBeLessThan(readOldRows);
      for (const write of [manager.update, manager.save, manager.insert]) {
        expect(write.mock.invocationCallOrder[0]).toBeGreaterThan(readOldRows);
      }
    });

    it('加锁读在目标校验之前：账号不是纯注册会员时拒绝，不再读旧记录也不写库', async () => {
      manager.query.mockResolvedValue([{ roleKey: 'member' }, { roleKey: 'editor' }]);

      await expect(service.grantInTransaction(manager, dto() as any, 1)).rejects.toMatchObject({ msg: '仅注册会员账号可被禁评或禁言' });

      expect(manager.findOne).toHaveBeenCalledWith(UserEntity, expect.objectContaining({ lock: EXCLUSIVE_LOCK }));
      expect(manager.find).not.toHaveBeenCalled();
      expect(manager.update).not.toHaveBeenCalled();
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('管理端入口 grant：整段授予跑在同一个事务里，加锁读写走的都是事务 manager（锁到提交才释放）', async () => {
      const res = await service.grant(dto() as any, 1);

      expect(res).toMatchObject({ code: 200, data: { id: 99 } });
      expect(restrictionRepo.manager.transaction).toHaveBeenCalledTimes(1);
      expect(manager.findOne).toHaveBeenCalledWith(UserEntity, expect.objectContaining({ lock: EXCLUSIVE_LOCK }));
      expect(manager.find).toHaveBeenCalledWith(UserRestrictionEntity, expect.objectContaining({ lock: EXCLUSIVE_LOCK }));
      expect(manager.save).toHaveBeenCalledTimes(1);
      expect(manager.insert).toHaveBeenCalledTimes(1);
    });

    it('模拟行锁：两个并发授予同一用户，后到的在用户行锁上等待，拿到锁后读到先到者刚提交的记录并同档顺延，最终只有一条生效', async () => {
      /** 已提交的处罚行 */
      const committed: UserRestrictionEntity[] = [];
      let nextId = 100;
      /** 目标用户行上的排他锁：有事务持有时，别的事务的加锁读排队等它释放 */
      let holder: symbol | null = null;
      const waiters: Array<() => void> = [];
      const acquire = async (me: symbol) => {
        while (holder) {
          await new Promise<void>((resolve) => waiters.push(resolve));
        }
        holder = me;
      };
      const release = (me: symbol) => {
        if (holder !== me) return;
        holder = null;
        waiters.shift()?.();
      };
      /** 让第一个事务停在「写新记录」上，制造第二个授予并发到达的窗口 */
      let openGate: () => void = () => undefined;
      let gateNextSave: Promise<void> | null = new Promise<void>((resolve) => (openGate = resolve));
      /** 一个事务的 manager：写直接落到 committed（别的事务拿到锁之前读不到），事务结束释放行锁 */
      const beginTx = () => {
        const me = Symbol('tx');
        const txManager = {
          findOne: jest.fn(async () => {
            await acquire(me);
            return { userId: 7, nickName: '会员七' };
          }),
          query: jest.fn().mockResolvedValue([{ roleKey: 'member' }]),
          find: jest.fn(async () => committed.filter((row) => !row.revokedAt)),
          update: jest.fn(async (_entity: unknown, { id }: { id: number }, patch: Record<string, unknown>) => {
            Object.assign(committed.find((row) => row.id === id)!, patch);
            return { affected: 1 };
          }),
          create: jest.fn((_entity: unknown, data: Record<string, unknown>) => ({ ...data })),
          save: jest.fn(async (_entity: unknown, data: Record<string, unknown>) => {
            if (gateNextSave) {
              await gateNextSave;
              gateNextSave = null;
            }
            const row = { ...data, id: nextId++ } as UserRestrictionEntity;
            committed.push(row);
            return row;
          }),
          insert: jest.fn().mockResolvedValue({}),
        };
        return { manager: txManager, commit: () => release(me) };
      };
      const flushPromises = () => new Promise<void>((resolve) => setImmediate(resolve));
      const transactions: ReturnType<typeof beginTx>[] = [];
      restrictionRepo.manager.transaction.mockImplementation(async (cb: (m: any) => any) => {
        const tx = beginTx();
        transactions.push(tx);
        try {
          return await cb(tx.manager);
        } finally {
          tx.commit();
        }
      });

      const first = service.grant(dto() as any, 1);
      await flushPromises();
      const second = service.grant(dto() as any, 2);
      await flushPromises();

      // 第一个授予拿到锁、读完（空的）旧记录，停在写新记录上；第二个已发起加锁读但还在等锁
      expect(transactions).toHaveLength(2);
      const [firstTx, secondTx] = transactions;
      expect(committed).toHaveLength(0);
      expect(firstTx.manager.find).toHaveBeenCalledTimes(1);
      expect(secondTx.manager.findOne).toHaveBeenCalledTimes(1);
      expect(secondTx.manager.find).not.toHaveBeenCalled();
      expect(secondTx.manager.save).not.toHaveBeenCalled();

      openGate();
      const [firstRes, secondRes] = await Promise.all([first, second]);

      // 后到的授予读到先到者刚提交的记录：关掉它并顺延，表里只有一条生效
      expect(firstRes.data.id).toBe(100);
      expect(secondRes.data.id).toBe(101);
      expect(secondTx.manager.find).toHaveBeenCalledTimes(1);
      expect(committed).toHaveLength(2);
      expect(committed.filter((row) => !row.revokedAt)).toHaveLength(1);
      expect(committed[0]).toMatchObject({ id: 100, grantedBy: 1, revokedBy: 2, revokeReason: '同档顺延，被新处罚替代' });
      expect(committed[1].revokedAt).toBeNull();
      expect(committed[1].endTime.getTime()).toBe(committed[0].endTime.getTime() + 7 * DAY);
      // 两次授予各发一张处罚通知
      expect(firstTx.manager.insert).toHaveBeenCalledTimes(1);
      expect(secondTx.manager.insert).toHaveBeenCalledTimes(1);
    });
  });

  describe('revoke（解除 + 同事务通知）', () => {
    it('解除生效中的处罚：写解除人/原因并向用户发送解除通知', async () => {
      manager.findOne.mockResolvedValue(makeRow({ id: 12, type: 'mute', reason: '发布违规广告' }));
      const res = await service.revoke(12, 1, '核实申诉通过');
      expect(res.code).toBe(200);
      expect(manager.update).toHaveBeenCalledWith(
        UserRestrictionEntity,
        { id: 12, revokedAt: expect.anything() },
        expect.objectContaining({ revokedBy: 1, revokeReason: '核实申诉通过' }),
      );
      expect(manager.insert).toHaveBeenCalledWith(
        SysNoticeEntity,
        expect.objectContaining({ noticeTitle: '你的账号处罚已解除', noticeType: '6', userId: 7 }),
      );
      const notice = manager.insert.mock.calls[0][1];
      expect(notice.noticeContent).toContain('原处罚原因**：发布违规广告');
      expect(notice.noticeContent).toContain('解除说明**：核实申诉通过');
    });

    it('已到期 / 已解除记录拒绝重复操作，不写库不发通知', async () => {
      manager.findOne.mockResolvedValue(makeRow({ id: 12, endTime: new Date(Date.now() - 1000) }));
      await expect(service.revoke(12, 1)).rejects.toMatchObject({ code: 400, msg: '该处罚已到期，无需解除' });
      manager.findOne.mockResolvedValue(makeRow({ id: 12, revokedAt: new Date(), revokeReason: '管理员解除' }));
      await expect(service.revoke(12, 1)).rejects.toMatchObject({ msg: '该处罚已解除或被新处罚替代，请勿重复操作' });
      expect(manager.update).not.toHaveBeenCalled();
      expect(manager.insert).not.toHaveBeenCalled();
    });

    it('记录不存在拒绝', async () => {
      manager.findOne.mockResolvedValue(null);
      await expect(service.revoke(999, 1)).rejects.toMatchObject({ code: 400, msg: '处罚记录不存在' });
    });
  });

  describe('状态推导与批量生效查询', () => {
    it('deriveStatus：生效中 / 已到期 / 已解除（被替代）', () => {
      const now = new Date('2026-12-16T12:00:00.000Z');
      expect(service.deriveStatus({ revokedAt: null, endTime: null }, now)).toBe(UserRestrictionStatusEnum.ACTIVE);
      expect(service.deriveStatus({ revokedAt: null, endTime: new Date('2026-12-16T12:00:00.001Z') }, now)).toBe(UserRestrictionStatusEnum.ACTIVE);
      expect(service.deriveStatus({ revokedAt: null, endTime: now }, now)).toBe(UserRestrictionStatusEnum.EXPIRED);
      expect(service.deriveStatus({ revokedAt: now, endTime: new Date('2026-12-17T12:00:00.000Z') }, now)).toBe(UserRestrictionStatusEnum.REVOKED);
    });

    it('getActiveMap：整页多用户按 userId 归并，取生效中最重的一条，过期/解除不返回', async () => {
      restrictionRepo.find.mockResolvedValue([
        makeRow({ id: 1, userId: 7, type: 'comment', endTime: new Date(Date.now() + DAY) }),
        makeRow({ id: 2, userId: 8, type: 'mute', endTime: new Date(Date.now() + DAY) }),
        makeRow({ id: 3, userId: 9, type: 'mute', endTime: new Date(Date.now() - DAY) }),
        makeRow({ id: 4, userId: 10, type: 'comment', revokedAt: new Date() }),
      ]);
      const map = await service.getActiveMap([7, 8, 9, 10, 8]);
      expect([...map.keys()].sort()).toEqual([7, 8]);
      expect(map.get(7)?.type).toBe('comment');
      expect(map.get(8)?.type).toBe('mute');
      expect(restrictionRepo.find).toHaveBeenCalledTimes(1);
    });
  });
});
