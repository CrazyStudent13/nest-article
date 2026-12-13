import 'reflect-metadata';
import fs from 'fs';
import path from 'path';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { PostAuditController } from './audit.controller';
import { PostAuditRuleController } from './audit-rule.controller';

/**
 * 文章审核模块权限兜底：全局 PermissionGuard 对未声明权限串的路由只校验登录——漏挂即等于向全部注册用户开放
 * - 审核队列、人工审核、审核规则与 AI 试跑都是管理端能力，一旦漏挂，任何注册用户都能看到待审文章全文、
 *   改写审核标准、甚至用自己的规则消耗站长的模型额度
 * - 只有两个「作者本人」接口不挂权限串（撤回、我的最近记录）：是否本人由服务层校验，同 /my/list 口径
 * 照 monitor-guards.spec 的写法：直接读路由元数据断言
 */
describe('文章审核模块端点权限元数据', () => {
  type Controller = new (...args: any[]) => any;

  /** 控制器上的全部路由处理方法名 */
  const handlersOf = (controller: Controller) => {
    const prototype = controller.prototype;
    return Object.getOwnPropertyNames(prototype)
      .filter((key) => key !== 'constructor')
      .filter((key) => typeof prototype[key] === 'function' && Reflect.hasMetadata(PATH_METADATA, prototype[key]));
  };
  const permissionOf = (controller: Controller, handler: string) => Reflect.getMetadata('permission', controller.prototype[handler]) as unknown;

  it('PostAuditController 未声明权限串的端点只有撤回与我的最近记录', () => {
    const handlers = handlersOf(PostAuditController);

    // 防过滤条件失效后空集合恒真
    expect(handlers.length).toBeGreaterThan(0);
    expect(handlers.filter((key) => typeof permissionOf(PostAuditController, key) !== 'string')).toEqual(['withdraw', 'findMyLatest']);
  });

  it('PostAuditController 其余端点的权限串', () => {
    expect(handlersOf(PostAuditController).map((key) => [key, permissionOf(PostAuditController, key)])).toEqual([
      ['submit', 'post:article:submitAudit'],
      ['withdraw', undefined],
      ['findMyLatest', undefined],
      ['findAll', 'post:article:audit'],
      ['review', 'post:article:audit'],
      ['reanalyze', 'post:article:audit'],
      ['findOne', 'post:article:audit'],
    ]);
  });

  it('PostAuditRuleController 的每个端点都声明了权限串', () => {
    const handlers = handlersOf(PostAuditRuleController);

    // 防过滤条件失效后空集合恒真
    expect(handlers.length).toBeGreaterThan(0);
    expect(handlers.filter((key) => typeof permissionOf(PostAuditRuleController, key) !== 'string')).toEqual([]);
  });

  it('审核规则接口的方法、路径与权限串与管理端契约一致（种子只给了 list / query / edit 三个按钮权限）', () => {
    expect(Reflect.getMetadata(PATH_METADATA, PostAuditRuleController)).toBe('post/article/audit-rule');

    const routes = handlersOf(PostAuditRuleController).map((key) => ({
      handler: key,
      method: RequestMethod[Reflect.getMetadata(METHOD_METADATA, PostAuditRuleController.prototype[key]) as keyof typeof RequestMethod],
      path: Reflect.getMetadata(PATH_METADATA, PostAuditRuleController.prototype[key]),
      permission: permissionOf(PostAuditRuleController, key),
    }));
    expect(routes).toEqual([
      { handler: 'findCurrent', method: 'GET', path: '/current', permission: 'post:auditRule:list' },
      { handler: 'findList', method: 'GET', path: '/list', permission: 'post:auditRule:list' },
      { handler: 'save', method: 'POST', path: '/', permission: 'post:auditRule:edit' },
      { handler: 'activate', method: 'PUT', path: '/:id/activate', permission: 'post:auditRule:edit' },
      { handler: 'preview', method: 'POST', path: '/preview', permission: 'post:auditRule:edit' },
      { handler: 'findAiConfigList', method: 'GET', path: '/ai', permission: 'post:auditRule:list' },
      { handler: 'createAiConfig', method: 'POST', path: '/ai', permission: 'post:auditRule:edit' },
      { handler: 'updateAiConfig', method: 'PUT', path: '/ai/:id', permission: 'post:auditRule:edit' },
      { handler: 'setAiConfigEnabled', method: 'PUT', path: '/ai/:id/enabled', permission: 'post:auditRule:edit' },
      { handler: 'removeAiConfig', method: 'DELETE', path: '/ai/:id', permission: 'post:auditRule:edit' },
      { handler: 'testAiConfig', method: 'POST', path: '/ai/test', permission: 'post:auditRule:edit' },
      { handler: 'findOne', method: 'GET', path: '/:id', permission: 'post:auditRule:query' },
    ]);
  });

  it('清单与磁盘上的控制器文件一一对应（审核模块新增控制器须登记到上面的断言里）', () => {
    const files = fs
      .readdirSync(__dirname, { withFileTypes: true })
      .flatMap((entry) =>
        entry.isDirectory() ? fs.readdirSync(path.join(__dirname, entry.name)).filter((name) => name.endsWith('.controller.ts')) : [entry.name],
      )
      .filter((name) => name.endsWith('.controller.ts'));

    expect(files).toHaveLength(2);
  });
});
