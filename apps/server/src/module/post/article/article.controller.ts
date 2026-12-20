import { Controller, Get, Post, Body, Put, Param, Query, Delete, HttpCode, ParseIntPipe, Req } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBody } from '@nestjs/swagger';
import { Request } from 'express';
import { PostArticleService } from './article.service';
import { CreatePostArticleDto, UpdatePostArticleDto, UpdateArticleSubjectDto, ListPostArticleDto } from './dto/index';
import { ArticleScheduleActionDto, RescheduleArticleDto } from '../audit/dto/index';
import { PostArticleScheduleService } from '../audit/publish-schedule.service';
import { RequirePermission } from 'src/common/decorators/require-premission.decorator';
import { GetClientIp } from 'src/common/utils/index';
import { NotRequireAuth, User, UserDto } from 'src/module/system/user/user.decorator';

/**
 * 文章控制器
 * 提供文章的RESTful API接口
 */
@ApiTags('文章管理')
@Controller('post/article')
export class PostArticleController {
  constructor(
    private readonly postArticleService: PostArticleService,
    private readonly scheduleService: PostArticleScheduleService,
  ) {}

  /**
   * 创建文章
   */
  @ApiOperation({ summary: '文章-创建' })
  @ApiBody({ type: CreatePostArticleDto, required: true })
  @RequirePermission('post:article:add')
  @Post()
  @HttpCode(200)
  create(@Body() createDto: CreatePostArticleDto, @User() user: UserDto) {
    return this.postArticleService.create(createDto, user);
  }

  /**
   * 查询文章列表（游客可访问，默认仅返回已发布文章；带登录态看自己的空间时已下架文章一并返回）
   */
  @ApiOperation({ summary: '文章-游客-列表' })
  @NotRequireAuth()
  @Get('/guest/list')
  findGuestAll(@Query() query: ListPostArticleDto, @User() user?: UserDto) {
    return this.postArticleService.findGuestAll(query, user);
  }

  /**
   * 查询文章详情（游客可访问，仅返回已发布文章；带登录态时已下架文章对作者本人/后台角色开放）
   */
  @ApiOperation({ summary: '文章-游客-详情' })
  @NotRequireAuth()
  @Get('/guest/detail')
  findGuestOne(@Query('id') id: number, @User() user?: UserDto) {
    return this.postArticleService.findGuestOne(id, user);
  }

  /**
   * 记录一次阅读（游客可访问，详情页打开时上报，阅读数原子自增）
   * 登录用户按用户维度 24 小时内去重；游客按 IP 维度去重（同 IP 多账号互不吞计）
   */
  @ApiOperation({ summary: '文章-游客-记录阅读' })
  @NotRequireAuth()
  @HttpCode(200)
  @Post('/guest/read/:id')
  recordRead(@Param('id', ParseIntPipe) id: number, @Req() request: Request, @User() user?: UserDto) {
    return this.postArticleService.recordRead(id, GetClientIp(request), user?.userId);
  }

  /**
   * 查询文章列表（管理员）
   */
  @ApiOperation({ summary: '文章-管理员-列表' })
  @RequirePermission('post:article:list')
  @Get('/list')
  findAll(@Query() query: ListPostArticleDto) {
    return this.postArticleService.findAll(query);
  }

  /**
   * 我的文章列表（登录用户，服务端强制只查自己的；创作者中心文章管理数据源）
   * 不挂权限串（同 comment/my/list 口径）：注册用户角色（member）没有 post:article:list，
   * 而管理端 /list 可查任意人（含他人草稿/审核字段），不能下放给普通用户
   */
  @ApiOperation({ summary: '文章-我的列表' })
  @Get('/my/list')
  findMyAll(@Query() query: ListPostArticleDto, @User() user: UserDto) {
    return this.postArticleService.findMyAll(query, user);
  }

  /**
   * 关注 feed（登录用户）：我关注的作者发布的文章，按发布时间倒序
   * 不挂权限串（同 /my/list 口径）：普通注册用户即可访问，只能看到已发布文章
   */
  @ApiOperation({ summary: '文章-关注 feed' })
  @Get('/follow/list')
  findFollowAll(@Query() query: ListPostArticleDto, @User() user: UserDto) {
    return this.postArticleService.findFollowAll(query, user);
  }

  /**
   * 批量设置文章专栏归属（专栏侧管理文章：勾选加入，取消勾选传 subjectId=0 移出）
   * 不挂权限串（同 /my/list 口径）：只能操作本人文章，服务端二次校验归属
   */
  @ApiOperation({ summary: '文章-批量设置专栏' })
  @ApiBody({ type: UpdateArticleSubjectDto, required: true })
  @Put('/subject')
  updateSubjectBatch(@Body() dto: UpdateArticleSubjectDto, @User() user: UserDto) {
    return this.postArticleService.updateSubjectBatch(dto, user);
  }

  /**
   * 修改定时发布时间（作者，内容已过审、尚未到点；可选窗口与提交时相同：8 小时后至 7 天内）
   * 不挂权限串（同 /my/list 口径）：只能操作本人文章，服务层校验归属与状态
   */
  @ApiOperation({ summary: '文章-修改定时发布时间' })
  @ApiBody({ type: RescheduleArticleDto, required: true })
  @HttpCode(200)
  @Put('/schedule')
  reschedule(@Body() dto: RescheduleArticleDto, @User() user: UserDto) {
    return this.scheduleService.reschedule(dto, user);
  }

  /**
   * 立即发布定时中的文章（作者；内容已过审无需再审，禁言期拦截）
   */
  @ApiOperation({ summary: '文章-定时发布-立即发布' })
  @ApiBody({ type: ArticleScheduleActionDto, required: true })
  @HttpCode(200)
  @Put('/schedule/publish-now')
  publishNow(@Body() dto: ArticleScheduleActionDto, @User() user: UserDto) {
    return this.scheduleService.publishNow(dto.id, user);
  }

  /**
   * 取消定时发布（作者；文章回草稿，要发需重新提交审核）
   */
  @ApiOperation({ summary: '文章-定时发布-取消' })
  @ApiBody({ type: ArticleScheduleActionDto, required: true })
  @HttpCode(200)
  @Put('/schedule/cancel')
  cancelSchedule(@Body() dto: ArticleScheduleActionDto, @User() user: UserDto) {
    return this.scheduleService.cancel(dto.id, user);
  }

  /**
   * 查询文章详情（管理员）
   */
  @ApiOperation({ summary: '文章-详情' })
  @RequirePermission('post:article:query')
  @Get(':id')
  findOne(@Param('id') id: number) {
    return this.postArticleService.findOne(id);
  }

  /**
   * 更新文章
   */
  @ApiOperation({ summary: '文章-更新' })
  @ApiBody({ type: UpdatePostArticleDto, required: true })
  @RequirePermission('post:article:edit')
  @Put()
  update(@Body() updateDto: UpdatePostArticleDto, @User() user: UserDto) {
    return this.postArticleService.update(updateDto, user);
  }

  /**
   * 删除文章（支持单个或批量删除）
   */
  @ApiOperation({ summary: '文章-删除' })
  @RequirePermission('post:article:remove')
  @Delete(':ids')
  remove(@Param('ids') ids: string, @User() user: UserDto) {
    const idList = ids.split(',').map((id) => +id);
    return this.postArticleService.remove(idList, user);
  }
}
