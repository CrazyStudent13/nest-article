import { DictService } from './dict.service';

/**
 * 字典服务缓存与 fresh 限频路径：
 * - findOneDataType / findAllDictData：fresh=true 复用 rebuildIfStale 60 秒限频，窗口内回落读 Redis 缓存不查库
 * - 缓存缺失（Redis 返回 null）时即使处于 60 秒窗口内仍重建，确保不返回空
 * - findOneDataTypeForGuest：游客分支维持仅读公开字典、无 fresh 参数
 */
describe('DictService（fresh 60 秒限频）', () => {
  const makeQb = (rows: any[] = []) => {
    const qb: Record<string, jest.Mock> = {};
    for (const step of ['where', 'leftJoinAndMapMany', 'orderBy']) {
      qb[step] = jest.fn().mockReturnValue(qb);
    }
    qb.getMany = jest.fn().mockResolvedValue(rows);
    return qb;
  };

  let qb: ReturnType<typeof makeQb>;
  const dictTypeRepo = { createQueryBuilder: jest.fn() };
  const dictDataRepo = {};
  const redisStore = new Map<string, any>();
  const redisService = {
    get: jest.fn(async (key: string) => (redisStore.has(key) ? redisStore.get(key) : null)),
    set: jest.fn(async (key: string, val: any) => {
      redisStore.set(key, val);
      return 'OK';
    }),
    del: jest.fn(async (key: string) => {
      redisStore.delete(key);
      return 1;
    }),
  };

  let service: DictService;

  beforeEach(() => {
    jest.resetAllMocks();
    redisStore.clear();
    qb = makeQb([
      { dictType: 'post_feedback_type', isPublic: 'Y', dictTypeList: [{ dictValue: '1', dictLabel: '功能建议' }] },
      { dictType: 'sys_internal', isPublic: 'N', dictTypeList: [{ dictValue: '0', dictLabel: '内部' }] },
    ]);
    dictTypeRepo.createQueryBuilder.mockReturnValue(qb);
    redisService.get.mockImplementation(async (key: string) => (redisStore.has(key) ? redisStore.get(key) : null));
    redisService.set.mockImplementation(async (key: string, val: any) => {
      redisStore.set(key, val);
      return 'OK';
    });

    service = new DictService(dictTypeRepo as any, dictDataRepo as any, redisService as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('findOneDataType(fresh=true)：首次重建，60 秒内再次 fresh 回落读缓存不查库，超过 60 秒允许再次重建', async () => {
    let now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);

    const first = await service.findOneDataType('post_feedback_type', true);
    expect(first.data).toHaveLength(1);
    expect(qb.getMany).toHaveBeenCalledTimes(1);

    // 30 秒后再次传 fresh=true：命中 60 秒限频，回落缓存不查库
    now += 30_000;
    const second = await service.findOneDataType('post_feedback_type', true);
    expect(second.data).toHaveLength(1);
    expect(qb.getMany).toHaveBeenCalledTimes(1);

    // 超过 60 秒后再次 fresh=true：允许重新查库重建
    now += 31_000;
    await service.findOneDataType('post_feedback_type', true);
    expect(qb.getMany).toHaveBeenCalledTimes(2);
  });

  it('findAllDictData(fresh=true)：与 findOneDataType 共用 60 秒限频窗口，窗口内回落读缓存', async () => {
    let now = 2_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);

    const first = await service.findAllDictData(true);
    expect(Object.keys(first.data)).toEqual(['post_feedback_type', 'sys_internal']);
    expect(qb.getMany).toHaveBeenCalledTimes(1);

    now += 10_000;
    const second = await service.findAllDictData(true);
    expect(Object.keys(second.data)).toEqual(['post_feedback_type', 'sys_internal']);
    expect(qb.getMany).toHaveBeenCalledTimes(1);
  });

  it('缓存缺失时即使仍在 60 秒限频窗口内，也会重建而不返回空', async () => {
    let now = 3_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);

    await service.findAllDictData(true);
    expect(qb.getMany).toHaveBeenCalledTimes(1);

    // 模拟清缓存后 5 秒内请求
    redisStore.clear();
    now += 5_000;
    const res = await service.findAllDictData(true);
    expect(Object.keys(res.data)).toEqual(['post_feedback_type', 'sys_internal']);
    expect(qb.getMany).toHaveBeenCalledTimes(2);
  });

  it('findOneDataTypeForGuest：公开字典放行，非公开字典返回 403', async () => {
    const pub = await service.findOneDataTypeForGuest('post_feedback_type');
    expect(pub.data).toHaveLength(1);

    await expect(service.findOneDataTypeForGuest('sys_internal')).rejects.toMatchObject({
      code: 403,
      msg: '该字典未公开',
    });
  });
});
