import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Response } from 'express';
import { Repository, In } from 'typeorm';
import { ResultData } from 'src/common/utils/result';
import { applyLike, paginate } from 'src/common/query';
import { CacheEnum } from 'src/common/enum/index';
import { ExportTable } from 'src/common/utils/export';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { SysDictTypeEntity } from './entities/dict.type.entity';
import { SysDictDataEntity } from './entities/dict.data.entity';
import { CreateDictTypeDto, UpdateDictTypeDto, ListDictType, CreateDictDataDto, UpdateDictDataDto, ListDictData } from './dto/index';
import { RedisService } from 'src/module/common/redis/redis.service';

// 全部字典共用一个缓存 key，value 为 { dictType: dictDataList }
const DICT_ALL_CACHE_KEY = `${CacheEnum.SYS_DICT_KEY}all`;
// 公开字典类型列表（is_public=Y），游客可读白名单
const DICT_PUBLIC_TYPES_CACHE_KEY = `${CacheEnum.SYS_DICT_KEY}public-types`;

@Injectable()
export class DictService {
  constructor(
    @InjectRepository(SysDictTypeEntity)
    private readonly sysDictTypeEntityRep: Repository<SysDictTypeEntity>,
    @InjectRepository(SysDictDataEntity)
    private readonly sysDictDataEntityRep: Repository<SysDictDataEntity>,
    private readonly redisService: RedisService,
  ) {}
  async createType(CreateDictTypeDto: CreateDictTypeDto) {
    await this.sysDictTypeEntityRep.save(CreateDictTypeDto);
    await this.clearDictCache();
    return ResultData.ok();
  }

  async deleteType(dictIds: number[]) {
    await this.sysDictTypeEntityRep.update({ dictId: In(dictIds) }, { delFlag: '1' });
    await this.clearDictCache();
    return ResultData.ok();
  }

  async updateType(updateDictTypeDto: UpdateDictTypeDto) {
    await this.sysDictTypeEntityRep.update({ dictId: updateDictTypeDto.dictId }, updateDictTypeDto);
    await this.clearDictCache();
    return ResultData.ok();
  }

  async findAllType(query: ListDictType) {
    const entity = this.sysDictTypeEntityRep.createQueryBuilder('entity');
    entity.where('entity.delFlag = :delFlag', { delFlag: '0' });

    applyLike(entity, 'entity.dictName', query.dictName);
    applyLike(entity, 'entity.dictType', query.dictType);

    if (query.status) {
      entity.andWhere('entity.status = :status', { status: query.status });
    }

    if (query.params?.beginTime && query.params?.endTime) {
      entity.andWhere('entity.createTime BETWEEN :start AND :end', { start: query.params.beginTime, end: query.params.endTime });
    }

    paginate(entity, query);

    const [list, total] = await entity.getManyAndCount();

    return ResultData.ok({
      list,
      total,
    });
  }

  async findOneType(dictId: number) {
    const data = await this.sysDictTypeEntityRep.findOne({
      where: {
        dictId: dictId,
        delFlag: '0',
      },
    });
    return ResultData.ok(data);
  }

  async findOptionselect() {
    const data = await this.sysDictTypeEntityRep.find({
      where: {
        delFlag: '0',
      },
    });
    return ResultData.ok(data);
  }

  // 字典数据
  async createDictData(createDictDataDto: CreateDictDataDto) {
    await this.sysDictDataEntityRep.save(createDictDataDto);
    await this.clearDictCache();
    return ResultData.ok();
  }

  async deleteDictData(dictIds: number[]) {
    await this.sysDictDataEntityRep.update({ dictCode: In(dictIds) }, { delFlag: '1' });
    await this.clearDictCache();
    return ResultData.ok();
  }

  async updateDictData(updateDictDataDto: UpdateDictDataDto) {
    await this.sysDictDataEntityRep.update({ dictCode: updateDictDataDto.dictCode }, updateDictDataDto);
    await this.clearDictCache();
    return ResultData.ok();
  }

  async findAllData(query: ListDictData) {
    const entity = this.sysDictDataEntityRep.createQueryBuilder('entity');
    entity.where('entity.delFlag = :delFlag', { delFlag: '0' });
    applyLike(entity, 'entity.dictLabel', query.dictLabel);
    applyLike(entity, 'entity.dictType', query.dictType);

    if (query.status) {
      entity.andWhere('entity.status = :status', { status: query.status });
    }
    paginate(entity, query);

    const [list, total] = await entity.getManyAndCount();

    return ResultData.ok({
      list,
      total,
    });
  }

  /**
   * 根据字典类型查询字典数据
   * 缓存只有“有/无”两种状态，缺失时重建全部字典；
   * 传 fresh=true 走 rebuildIfStale 60 秒限频重建（间隔内回落读缓存，防登录态反复 fresh 打库写 Redis）；
   * 命中但查无此类型时同样走 rebuildIfStale 限频自愈重建——字典可能在 CRUD 之外变更
   * （删卷重建/手工 SQL 入库），全量缓存陈旧后不自愈则新类型登录态查询永远返回空；
   * 确实不存在的类型重建后仍为空，|| [] 兜底不变；
   * 不做访问控制：管理端/服务端内部调用（如举报理由）走这里；游客入口见 findOneDataTypeForGuest
   */
  async findOneDataType(dictType: string, fresh = false) {
    let dicts = fresh ? await this.rebuildIfStale() : null;
    if (!dicts) {
      dicts = await this.readDictCache();
    }
    if (dicts && !Object.prototype.hasOwnProperty.call(dicts, dictType)) {
      const rebuilt = await this.rebuildIfStale();
      dicts = rebuilt ?? (await this.readDictCache());
    }
    if (!dicts) {
      dicts = await this.rebuildDictCache();
    }
    return ResultData.ok(dicts[dictType] || []);
  }

  /**
   * 游客视角查询字典：仅公开字典（is_public=Y）可读，其余返回 403；
   * 登录用户的查询不限字典，仍走 findOneDataType。
   * 游客不接受 fresh 参数：强制走 Redis 缓存（未命中才重建），避免未登录请求传 fresh=true 绕过缓存直打数据库；
   * 白名单未放行且全量缓存也查无此类型时，可能是白名单缓存陈旧（新公开字典未经 CRUD 入库），
   * 限频自愈重建后复判一次；全量缓存已收录则确实未公开，直接 403（恶意打随机类型最多每 60s 触发一次重建）
   */
  async findOneDataTypeForGuest(dictType: string) {
    if (!(await this.readPublicDictTypes()).includes(dictType)) {
      const all = await this.readDictCache();
      if (all && Object.prototype.hasOwnProperty.call(all, dictType)) {
        throw new BusinessException(403, '该字典未公开');
      }
      await this.rebuildIfStale();
      if (!(await this.readPublicDictTypes()).includes(dictType)) {
        throw new BusinessException(403, '该字典未公开');
      }
    }
    return this.findOneDataType(dictType);
  }

  /**
   * 字典版本号：取字典类型和字典数据中最后一次修改时间
   * 返回格式如 2026-10-22 04:03:43，方便人工识别
   */
  async getDictVersion() {
    const stats = await this.sysDictTypeEntityRep.query(`
      SELECT COALESCE(
        DATE_FORMAT(MAX(update_time), '%Y-%m-%d %H:%i:%s'),
        DATE_FORMAT(MAX(create_time), '%Y-%m-%d %H:%i:%s')
      ) AS latest
      FROM sys_dict_type
      UNION ALL
      SELECT COALESCE(
        DATE_FORMAT(MAX(update_time), '%Y-%m-%d %H:%i:%s'),
        DATE_FORMAT(MAX(create_time), '%Y-%m-%d %H:%i:%s')
      ) AS latest
      FROM sys_dict_data
    `);

    const latest = stats
      .map((item: { latest: string | null }) => item.latest || '')
      .sort()
      .pop();

    return ResultData.ok({ version: latest || '1970-01-01 00:00:00' });
  }

  /**
   * 获取所有字典数据，按字典类型分组
   * fresh=true 走 rebuildIfStale 60 秒限频重建（间隔内回落读缓存，防频繁全量查库写 Redis）；
   * 缓存缺失时仍直接重建，不受限频间隔阻塞
   * @returns 返回所有字典数据，格式为 { dictType: [dictDataList] }
   */
  async findAllDictData(fresh = false) {
    try {
      const rebuilt = fresh ? await this.rebuildIfStale() : null;
      if (rebuilt) {
        return ResultData.ok(rebuilt);
      }

      const cached = await this.readDictCache();
      if (cached) {
        return ResultData.ok(cached);
      }

      // 缓存缺失时，从数据库重建全部字典缓存
      return ResultData.ok(await this.rebuildDictCache());
    } catch (error) {
      console.error('获取全部字典数据失败:', error);
      throw error;
    }
  }

  /** 读取全量字典缓存，未命中返回 null */
  private async readDictCache(): Promise<Record<string, any[]> | null> {
    return await this.redisService.get(DICT_ALL_CACHE_KEY);
  }

  /** 读取公开字典类型列表（游客读字典的类型白名单），未命中先重建缓存 */
  private async readPublicDictTypes(): Promise<string[]> {
    const cached = await this.redisService.get(DICT_PUBLIC_TYPES_CACHE_KEY);
    if (cached) {
      return cached;
    }
    await this.rebuildDictCache();
    return (await this.redisService.get(DICT_PUBLIC_TYPES_CACHE_KEY)) || [];
  }

  async findOneDictData(dictCode: number) {
    const data = await this.sysDictDataEntityRep.findOne({
      where: {
        dictCode: dictCode,
        delFlag: '0',
      },
    });
    return ResultData.ok(data);
  }

  /**
   * 导出字典数据为xlsx文件
   * @param res
   */
  async export(res: Response, body: ListDictType) {
    delete body.pageNum;
    delete body.pageSize;
    const list = await this.findAllType(body);
    const options = {
      sheetName: '字典数据',
      data: list.data.list,
      header: [
        { title: '字典主键', dataIndex: 'dictId' },
        { title: '字典名称', dataIndex: 'dictName' },
        { title: '字典类型', dataIndex: 'dictType' },
        { title: '状态', dataIndex: 'status' },
        { title: '是否公开', dataIndex: 'isPublic' },
        { title: '所属模块', dataIndex: 'dictModule' },
      ],
    };
    ExportTable(options, res);
  }

  /**
   * 导出字典数据为xlsx文件
   * @param res
   */
  async exportData(res: Response, body: ListDictType) {
    delete body.pageNum;
    delete body.pageSize;
    const list = await this.findAllData(body);
    const options = {
      sheetName: '字典数据',
      data: list.data.list,
      header: [
        { title: '字典主键', dataIndex: 'dictCode' },
        { title: '字典名称', dataIndex: 'dictLabel' },
        { title: '字典类型', dataIndex: 'dictValue' },
        { title: '备注', dataIndex: 'remark' },
      ],
    };
    ExportTable(options, res);
  }

  /**
   * 刷新字典缓存
   * @returns
   */
  async resetDictCache() {
    await this.rebuildDictCache();
    return ResultData.ok();
  }

  /**
   * 删除字典缓存
   * @returns
   */
  async clearDictCache() {
    await this.redisService.del(DICT_ALL_CACHE_KEY);
    await this.redisService.del(DICT_PUBLIC_TYPES_CACHE_KEY);
  }

  /** 重建中的任务，避免冷启动时并发重复查库 */
  private rebuildTask: Promise<Record<string, any[]>> | null = null;

  /** 限频自愈重建的全部字典缓存任务，同一时刻只执行一次 */
  private async rebuildDictCache(): Promise<Record<string, any[]>> {
    if (this.rebuildTask) {
      return this.rebuildTask;
    }

    const task = this.buildDictCache().finally(() => {
      if (this.rebuildTask === task) {
        this.rebuildTask = null;
      }
    });
    this.rebuildTask = task;
    return task;
  }

  /** 限频自愈：上次触发的时间戳（进程内） */
  private lastStaleRebuildAt = 0;

  /** 自愈重建限频间隔：间隔内重复触发直接跳过，防未知/随机类型循环查询打库 */
  private static readonly STALE_REBUILD_INTERVAL = 60 * 1000;

  /**
   * 缓存陈旧自愈 / fresh 限频重建：60s 限频 + 单飞兜底并发，
   * 间隔内重复触发直接返回 null（调用方回落读缓存），防未知类型或登录态高频 fresh 循环打库
   */
  private async rebuildIfStale(): Promise<Record<string, any[]> | null> {
    const now = Date.now();
    if (now - this.lastStaleRebuildAt < DictService.STALE_REBUILD_INTERVAL) {
      return null;
    }
    this.lastStaleRebuildAt = now;
    return this.rebuildDictCache();
  }

  /**
   * 从数据库加载全部字典并覆盖缓存
   * 直接覆盖而不先删除，避免重建失败时出现缓存空窗
   */
  private async buildDictCache(): Promise<Record<string, any[]>> {
    const entity = this.sysDictTypeEntityRep.createQueryBuilder('entity');
    entity.where('entity.delFlag = :delFlag', { delFlag: '0' });
    entity.leftJoinAndMapMany('entity.dictTypeList', SysDictDataEntity, 'dictType', 'dictType.dictType = entity.dictType AND dictType.delFlag = :dataDelFlag', { dataDelFlag: '0' });
    // 字典项按 dict_sort 升序映射，否则缓存里是 MySQL 返回的乱序，下拉框顺序随机
    entity.orderBy('dictType.dictSort', 'ASC');
    const list = await entity.getMany();

    const result: Record<string, any[]> = {};
    const publicTypes: string[] = [];
    list.forEach((item: any) => {
      if (item.dictType) {
        result[item.dictType] = item.dictTypeList || [];
        if (item.isPublic === 'Y') {
          publicTypes.push(item.dictType);
        }
      }
    });

    await this.redisService.set(DICT_ALL_CACHE_KEY, result);
    await this.redisService.set(DICT_PUBLIC_TYPES_CACHE_KEY, publicTypes);
    return result;
  }
}
