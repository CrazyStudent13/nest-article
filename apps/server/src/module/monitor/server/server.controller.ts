import { Controller, Get } from '@nestjs/common';
import { ServerService } from './server.service';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { RequirePermission } from 'src/common/decorators/require-premission.decorator';

// 挂 monitor:server:list（菜单 112 声明的权限串）：此前未声明权限串，全局守卫只校验登录，
// 任何注册用户都能读到主机名、操作系统与网卡信息
@ApiTags('系统监控-服务监控')
@Controller('monitor/server')
export class ServerController {
  constructor(private readonly serverService: ServerService) {}
  @ApiOperation({
    summary: '在线用户-列表',
  })
  @RequirePermission('monitor:server:list')
  @Get()
  getInfo() {
    return this.serverService.getInfo();
  }
}
