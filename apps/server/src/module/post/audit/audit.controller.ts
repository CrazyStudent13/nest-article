import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from 'src/common/decorators/require-premission.decorator';
import { User, UserDto } from 'src/module/system/user/user.decorator';
import { PostAuditService } from './audit.service';
import { ListArticleAuditDto, ReviewArticleAuditDto, SubmitArticleAuditDto } from './dto/index';

/**
 * 文章审核控制器
 * 作者侧：提交 / 撤回 / 查看自己文章的最近一次提交；管理侧：队列 / 详情 / 人工审核 / 重新分析
 */
@ApiTags('文章审核')
@Controller('post/article/audit')
export class PostAuditController {
  constructor(private readonly auditService: PostAuditService) {}

  /**
   * 作者提交审核（新建 / 草稿 / 已下架 / 已发布修改稿，同一入口带全文）
   */
  @ApiOperation({ summary: '文章审核-提交' })
  @ApiBody({ type: SubmitArticleAuditDto, required: true })
  @RequirePermission('post:article:submitAudit')
  @HttpCode(200)
  @Post('/submit')
  submit(@Body() dto: SubmitArticleAuditDto, @User() user: UserDto) {
    return this.auditService.submit(dto, user);
  }

  /**
   * 作者撤回待审核的提交
   * 不挂权限串（同 /my/list 口径）：只要登录即可到达，是否为提交人本人由服务层校验
   */
  @ApiOperation({ summary: '文章审核-撤回' })
  @HttpCode(200)
  @Post('/:id/withdraw')
  withdraw(@Param('id', ParseIntPipe) id: number, @User() user: UserDto) {
    return this.auditService.withdraw(id, user);
  }

  /**
   * 作者视角的最近一条审核记录（编辑器载入用）
   * 不挂权限串（同 /my/list 口径）：服务层校验须为文章作者或内容管理角色
   * 静态路径声明在 /:id 之前，避免被详情路由截获
   */
  @ApiOperation({ summary: '文章审核-我的最近记录' })
  @Get('/my/latest')
  findMyLatest(@Query('articleId') articleId: string, @User() user: UserDto) {
    return this.auditService.findMyLatest(Number(articleId), user);
  }

  /**
   * 审核队列（管理端，默认待审核）
   */
  @ApiOperation({ summary: '文章审核-队列' })
  @RequirePermission('post:article:audit')
  @Get('/list')
  findAll(@Query() query: ListArticleAuditDto) {
    return this.auditService.findList(query);
  }

  /**
   * 人工审核（通过 / 驳回）
   */
  @ApiOperation({ summary: '文章审核-人工审核' })
  @ApiBody({ type: ReviewArticleAuditDto, required: true })
  @RequirePermission('post:article:audit')
  @HttpCode(200)
  @Post('/review')
  review(@Body() dto: ReviewArticleAuditDto, @User() user: UserDto) {
    return this.auditService.review(dto, user.user.userId);
  }

  /**
   * 重新 AI 分析（管理端）
   */
  @ApiOperation({ summary: '文章审核-重新分析' })
  @RequirePermission('post:article:audit')
  @HttpCode(200)
  @Post('/:id/reanalyze')
  reanalyze(@Param('id', ParseIntPipe) id: number) {
    return this.auditService.reanalyze(id);
  }

  /**
   * 审核详情（管理端：记录全文 + 线上内容 + 历史）
   */
  @ApiOperation({ summary: '文章审核-详情' })
  @RequirePermission('post:article:audit')
  @Get('/:id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.auditService.findDetail(id);
  }
}
