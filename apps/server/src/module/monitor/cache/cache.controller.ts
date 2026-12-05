import { Controller, Get, Post, Body, Patch, Param, Delete } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBody, ApiConsumes, ApiQuery, ApiBearerAuth } from '@nestjs/swagger';
import { CacheService } from './cache.service';
import { RequirePermission } from 'src/common/decorators/require-premission.decorator';

/**
 * 缓存监控全部端点统一挂 monitor:cache:list（菜单 113/114 声明的权限串）：
 * 此前一个权限装饰器都没有——全局守卫对未声明权限串的路由只校验登录，等于任何注册用户都能读任意键值
 * （含 login_tokens:* 会话快照）、按前缀删键、清空整个库。清理动作沿用同一权限串（菜单未拆独立清理权限），
 * 因此只读角色不应授予缓存监控
 */
@ApiTags('缓存管理')
@Controller('monitor/cache')
export class CacheController {
  constructor(private readonly cacheService: CacheService) {}
  @ApiOperation({
    summary: '缓存监控信息',
  })
  @RequirePermission('monitor:cache:list')
  @Get()
  getInfo() {
    return this.cacheService.getInfo();
  }

  @ApiOperation({
    summary: '缓存列表',
  })
  @RequirePermission('monitor:cache:list')
  @Get('/getNames')
  getNames() {
    return this.cacheService.getNames();
  }

  @ApiOperation({
    summary: '键名列表',
  })
  @RequirePermission('monitor:cache:list')
  @Get('/getKeys/:id')
  getKeys(@Param('id') id: string) {
    return this.cacheService.getKeys(id);
  }

  @ApiOperation({
    summary: '缓存内容',
  })
  @RequirePermission('monitor:cache:list')
  @Get('/getValue/:cacheName/:cacheKey')
  getValue(@Param() params: string[]) {
    return this.cacheService.getValue(params);
  }

  @ApiOperation({
    summary: '清理缓存名称',
  })
  @RequirePermission('monitor:cache:list')
  @Delete('/clearCacheName/:cacheName')
  clearCacheName(@Param('cacheName') cacheName: string) {
    return this.cacheService.clearCacheName(cacheName);
  }

  @ApiOperation({
    summary: '清理缓存键名',
  })
  @RequirePermission('monitor:cache:list')
  @Delete('/clearCacheKey/:cacheKey')
  clearCacheKey(@Param('cacheKey') cacheKey: string) {
    return this.cacheService.clearCacheKey(cacheKey);
  }

  @ApiOperation({
    summary: '清理全部',
  })
  @RequirePermission('monitor:cache:list')
  @Delete('/clearCacheAll')
  clearCacheAll() {
    return this.cacheService.clearCacheAll();
  }
}
