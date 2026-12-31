import { Controller, Get, Post, Body, Put, Param, Query, Delete, HttpCode } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBody } from '@nestjs/swagger';
import { PostGameService } from './game.service';
import { CreatePostGameDto, UpdatePostGameDto, ListPostGameDto, PushGameInfoDto, GuestListPostGameDto } from './dto/index';
import { RequirePermission } from 'src/common/decorators/require-premission.decorator';
import { NotRequireAuth, User, UserDto } from 'src/module/system/user/user.decorator';

@ApiTags('游戏管理')
@Controller('post/game')
export class PostGameController {
  constructor(private readonly postGameService: PostGameService) {}

  @ApiOperation({ summary: '游戏-创建' })
  @ApiBody({ type: CreatePostGameDto, required: true })
  @RequirePermission('post:game:add')
  @Post()
  @HttpCode(200)
  create(@Body() createDto: CreatePostGameDto, @User() user: UserDto) {
    return this.postGameService.create(createDto, user);
  }

  /**
   * 查询游戏列表（游客可访问，仅返回正常状态的游戏；articleCount 只计已发布文章）
   * 可选 lang 指定 description 解析语言，缺省按简体中文优先回退
   */
  @ApiOperation({ summary: '游戏-游客-列表' })
  @NotRequireAuth()
  @Get('/guest/list')
  findGuestAll(@Query() query: GuestListPostGameDto) {
    return this.postGameService.findGuestAll(query);
  }

  /**
   * 查询游戏详情（游客可访问，仅返回正常状态的游戏）
   * 可选 lang 指定 description 解析语言；响应另含 5 个语言简介原列与 5 个语言别名/译名列（及兼容聚合 aliases）
   */
  @ApiOperation({ summary: '游戏-游客-详情' })
  @NotRequireAuth()
  @Get('/guest/detail')
  findGuestOne(@Query('id') id: number, @Query('lang') lang?: string) {
    return this.postGameService.findGuestOne(id, lang);
  }

  /**
   * 游戏资料推送与远端比对（登录用户可调用，不挂权限串）：
   * 已收录的游戏只读比对并补齐空字段，未收录的 Steam 游戏按推送资料入库
   */
  @ApiOperation({ summary: '游戏-资料推送比对' })
  @ApiBody({ type: PushGameInfoDto })
  @HttpCode(200)
  @Post('info/push')
  pushInfo(@Body() dto: PushGameInfoDto, @User() user: UserDto) {
    return this.postGameService.pushInfo(dto, user);
  }

  @ApiOperation({ summary: '游戏-列表' })
  @RequirePermission('post:game:list')
  @Get('/list')
  findAll(@Query() query: ListPostGameDto) {
    return this.postGameService.findAll(query);
  }

  @ApiOperation({ summary: '游戏-详情' })
  @RequirePermission('post:game:query')
  @Get(':id')
  findOne(@Param('id') id: number) {
    return this.postGameService.findOne(id);
  }

  @ApiOperation({ summary: '游戏-更新' })
  @ApiBody({ type: UpdatePostGameDto, required: true })
  @RequirePermission('post:game:edit')
  @Put()
  update(@Body() updateDto: UpdatePostGameDto, @User() user: UserDto) {
    return this.postGameService.update(updateDto, user);
  }

  @ApiOperation({ summary: '游戏-删除' })
  @RequirePermission('post:game:remove')
  @Delete(':ids')
  remove(@Param('ids') ids: string) {
    const idList = ids.split(',').map((id) => +id);
    return this.postGameService.remove(idList);
  }
}