import 'reflect-metadata';
import fs from 'fs';
import path from 'path';
import { PATH_METADATA } from '@nestjs/common/constants';

import { CacheController } from './cache/cache.controller';
import { JobController } from './job/job.controller';
import { JobLogController } from './job/job-log.controller';
import { LoginlogController } from './loginlog/loginlog.controller';
import { OnlineController } from './online/online.controller';
import { OperlogController } from './operlog/operlog.controller';
import { ServerController } from './server/server.controller';

/**
 * 监控模块权限兜底：模块内每个端点都必须声明权限串
 * 全局 PermissionGuard 对未声明权限串的路由只校验登录——漏挂即等于向全部注册用户开放
 * （2026-12-06 补：缓存监控 7 个、服务监控 1 个、操作日志 3 个端点此前均未声明，
 * 任何登录用户可清空 Redis、按任意键名读缓存值（含会话快照）、读删操作日志）
 */
describe('monitor 模块端点权限元数据', () => {
  const controllers = [CacheController, JobController, JobLogController, LoginlogController, OnlineController, OperlogController, ServerController];

  it.each(controllers.map((controller) => [controller.name, controller] as const))('%s 的每个端点都声明了权限串', (_name, controller) => {
    const prototype = controller.prototype;
    const handlers = Object.getOwnPropertyNames(prototype)
      .filter((key) => key !== 'constructor')
      .filter((key) => typeof prototype[key] === 'function' && Reflect.hasMetadata(PATH_METADATA, prototype[key]));

    // 防过滤条件失效后空集合恒真
    expect(handlers.length).toBeGreaterThan(0);

    const unguarded = handlers.filter((key) => typeof Reflect.getMetadata('permission', prototype[key]) !== 'string');
    expect(unguarded).toEqual([]);
  });

  it('清单与磁盘上的控制器文件一一对应（监控模块新增控制器须登记到上面的数组）', () => {
    const files = fs
      .readdirSync(__dirname, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => fs.readdirSync(path.join(__dirname, entry.name)).filter((name) => name.endsWith('.controller.ts')));

    expect(files).toHaveLength(controllers.length);
  });
});
