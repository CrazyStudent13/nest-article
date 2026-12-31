import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from 'src/common/decorators/require-premission.decorator';
import { ResultData } from 'src/common/utils/result';
import { User, UserDto } from 'src/module/system/user/user.decorator';
import { ResolveGameSyncConflictDto } from './dto/index';
import { GameSourceService } from './game-source.service';

const getOperator = (user?: UserDto): string =>
  user?.user?.nickName || user?.user?.userName || user?.username || '';

@ApiTags('游戏资料同步')
@Controller('post/game/sync')
export class GameSourceController {
  constructor(private readonly gameSourceService: GameSourceService) {}

  @ApiOperation({ summary: '游戏资料同步-摘要' })
  @RequirePermission('post:game:list')
  @Get('summary')
  async getSummary() {
    return ResultData.ok(await this.gameSourceService.getSummary());
  }

  @ApiOperation({ summary: '游戏资料同步-总览（冲突分组与同步记录）' })
  @RequirePermission('post:game:list')
  @Get('overview')
  async getOverview() {
    return ResultData.ok(await this.gameSourceService.getOverview());
  }

  @ApiOperation({ summary: '游戏资料同步-处理冲突（采用抓取或忽略）' })
  @ApiBody({ type: ResolveGameSyncConflictDto, required: true })
  @RequirePermission('post:game:edit')
  @Post('conflict/resolve')
  @HttpCode(200)
  async resolveConflict(@Body() dto: ResolveGameSyncConflictDto, @User() user: UserDto) {
    return ResultData.ok(await this.gameSourceService.resolveConflict(dto, getOperator(user)));
  }

  @ApiOperation({ summary: '游戏资料同步-手动同步单条游戏（Steam）' })
  @RequirePermission('post:game:edit')
  @Post(':id')
  @HttpCode(200)
  async syncOne(@Param('id') id: number, @User() user: UserDto) {
    return ResultData.ok(await this.gameSourceService.syncGame(Number(id), 'manual', getOperator(user)));
  }
}
