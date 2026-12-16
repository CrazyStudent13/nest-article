import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { BusinessType } from 'src/common/constant/business.constant';
import { Operlog } from 'src/common/decorators/operlog.decorator';
import { RequirePermission } from 'src/common/decorators/require-premission.decorator';
import { User, UserDto } from 'src/module/system/user/user.decorator';
import { GrantUserRestrictionDto, ListUserRestrictionDto, RevokeUserRestrictionDto } from './dto/index';
import { UserRestrictionService } from './user-restriction.service';

/**
 * 用户处罚（禁评 / 禁言）管理端控制器
 * - 仅管理员/具备 system:restriction:* 权限的角色可访问；编辑角色默认不授权
 * - 独立管理入口；举报处理弹窗走 /post/report/handle 联动，共用 UserRestrictionService.grantInTransaction
 */
@ApiTags('用户处罚')
@ApiBearerAuth()
@Controller('system/restriction')
export class UserRestrictionController {
  constructor(private readonly restrictionService: UserRestrictionService) {}

  @ApiOperation({ summary: '用户处罚-记录列表' })
  @RequirePermission('system:restriction:list')
  @Get('/list')
  findList(@Query() query: ListUserRestrictionDto) {
    return this.restrictionService.findList(query);
  }

  @ApiOperation({ summary: '用户处罚-可处罚会员搜索（新增弹窗用户选择器）' })
  @ApiQuery({ name: 'keyword', required: false, description: '账号或昵称模糊关键字' })
  @RequirePermission('system:restriction:add')
  @Get('/members')
  findMembers(@Query('keyword') keyword?: string) {
    return this.restrictionService.findMemberOptions(keyword);
  }

  @ApiOperation({ summary: '用户处罚-新增禁评/禁言' })
  @ApiBody({ type: GrantUserRestrictionDto, required: true })
  @RequirePermission('system:restriction:add')
  @Post()
  @Operlog({ businessType: BusinessType.INSERT })
  grant(@Body() dto: GrantUserRestrictionDto, @User() user: UserDto) {
    return this.restrictionService.grant(dto, user.userId ?? user.user?.userId);
  }

  @ApiOperation({ summary: '用户处罚-解除生效处罚' })
  @ApiBody({ type: RevokeUserRestrictionDto, required: true })
  @RequirePermission('system:restriction:revoke')
  @Put('/:id/revoke')
  @Operlog({ businessType: BusinessType.UPDATE })
  revoke(@Param('id', ParseIntPipe) id: number, @Body() dto: RevokeUserRestrictionDto, @User() user: UserDto) {
    return this.restrictionService.revoke(id, user.userId ?? user.user?.userId, dto?.reason);
  }
}
