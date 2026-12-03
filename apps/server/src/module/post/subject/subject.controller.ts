import { Controller, Get, Post, Body, Put, Param, Query, Delete, HttpCode, ParseIntPipe } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBody } from '@nestjs/swagger';
import { PostSubjectService } from './subject.service';
import { CreatePostSubjectDto, UpdatePostSubjectDto, ListPostSubjectDto } from './dto/index';
import { RequirePermission } from 'src/common/decorators/require-premission.decorator';
import { NotRequireAuth, User, UserDto } from 'src/module/system/user/user.decorator';

@ApiTags('专栏管理')
@Controller('post/subject')
export class PostSubjectController {
  constructor(private readonly postSubjectService: PostSubjectService) {}

  @ApiOperation({ summary: '专栏-创建' })
  @ApiBody({ type: CreatePostSubjectDto, required: true })
  @RequirePermission('post:subject:add')
  @Post()
  @HttpCode(200)
  create(@Body() createDto: CreatePostSubjectDto, @User() user: UserDto) {
    return this.postSubjectService.create(createDto, user);
  }

  /**
   * 查询专栏列表（游客可访问，仅返回已发布专栏；登录态回填 isSubscribed）
   */
  @ApiOperation({ summary: '专栏-游客-列表' })
  @NotRequireAuth()
  @Get('/guest/list')
  findGuestAll(@Query() query: ListPostSubjectDto, @User() user: UserDto) {
    return this.postSubjectService.findGuestAll(query, user);
  }

  /**
   * 查询专栏详情（游客可访问，仅返回已发布专栏；登录态回填 isSubscribed）
   */
  @ApiOperation({ summary: '专栏-游客-详情' })
  @NotRequireAuth()
  @Get('/guest/detail')
  findGuestOne(@Query('id') id: number, @User() user: UserDto) {
    return this.postSubjectService.findGuestOne(id, user);
  }

  /**
   * 指定用户订阅的专栏列表（公开：个人空间专栏栏本人/访客共用；isSubscribed 按当前登录者计算）
   */
  @ApiOperation({ summary: '专栏-指定用户订阅的专栏列表' })
  @NotRequireAuth()
  @Get('/guest/subscribed')
  findGuestSubscribed(@Query() query: ListPostSubjectDto, @User() user: UserDto) {
    return this.postSubjectService.findGuestSubscribed(query, user);
  }

  /**
   * 订阅专栏（幂等；仅已发布专栏、不能订阅自己的）
   */
  @ApiOperation({ summary: '专栏-订阅' })
  @HttpCode(200)
  @Post('/:id/subscribe')
  subscribe(@Param('id', ParseIntPipe) id: number, @User() user: UserDto) {
    return this.postSubjectService.subscribe(id, user.userId);
  }

  /**
   * 退订专栏（幂等）
   */
  @ApiOperation({ summary: '专栏-退订' })
  @HttpCode(200)
  @Delete('/:id/subscribe')
  unsubscribe(@Param('id', ParseIntPipe) id: number, @User() user: UserDto) {
    return this.postSubjectService.unsubscribe(id, user.userId);
  }

  @ApiOperation({ summary: '专栏-列表' })
  @RequirePermission('post:subject:list')
  @Get('/list')
  findAll(@Query() query: ListPostSubjectDto) {
    return this.postSubjectService.findAll(query);
  }

  /**
   * 我的专栏列表（登录用户，服务端强制只查自己的；创作者中心专栏管理数据源）
   * 不挂权限串（同 article/my/list、comment/my/list 口径）：注册用户角色（member）没有 post:subject:list，
   * 而管理端 /list 可查任意人（含他人草稿/待发布/下架与审核字段），不能下放给普通用户
   */
  @ApiOperation({ summary: '专栏-我的列表' })
  @Get('/my/list')
  findMyAll(@Query() query: ListPostSubjectDto, @User() user: UserDto) {
    return this.postSubjectService.findMyAll(query, user);
  }

  @ApiOperation({ summary: '专栏-详情' })
  @RequirePermission('post:subject:query')
  @Get(':id')
  findOne(@Param('id') id: number) {
    return this.postSubjectService.findOne(id);
  }

  @ApiOperation({ summary: '专栏-更新' })
  @ApiBody({ type: UpdatePostSubjectDto, required: true })
  @RequirePermission('post:subject:edit')
  @Put()
  update(@Body() updateDto: UpdatePostSubjectDto, @User() user: UserDto) {
    return this.postSubjectService.update(updateDto, user);
  }

  @ApiOperation({ summary: '专栏-删除' })
  @RequirePermission('post:subject:remove')
  @Delete(':ids')
  remove(@Param('ids') ids: string, @User() user: UserDto) {
    const idList = ids.split(',').map((id) => +id);
    return this.postSubjectService.remove(idList, user);
  }
}
