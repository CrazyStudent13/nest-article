import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from 'src/common/decorators/require-premission.decorator';
import { ResultData } from 'src/common/utils/result';
import { User, UserDto } from 'src/module/system/user/user.decorator';
import { PostAuditRuleService } from './audit-rule.service';
import { AiAuditConfigService } from './ai/ai-config.service';
import { PreviewAuditRuleDto, SaveAiAuditConfigDto, SaveAuditRuleDto, SetAiAuditEnabledDto, TestAiAuditConfigDto } from './dto/index';

/**
 * 审核规则控制器（管理端）
 * 规则版本 = 站长配置的审核标准与风险分类：保存一次生成一个新版本并生效，旧版本可恢复；
 * 试跑用当前表单里的规则分析一篇文章，只返回 AI 结论、不落库
 * 每个端点都声明了权限串（post:auditRule:*）：全局 PermissionGuard 对未声明的路由只校验登录
 */
@ApiTags('文章审核规则')
@Controller('post/article/audit-rule')
export class PostAuditRuleController {
  constructor(
    private readonly ruleService: PostAuditRuleService,
    private readonly aiConfigService: AiAuditConfigService,
  ) {}

  /**
   * 当前生效的规则 + AI 接入状态（规则页顶部与表单回显）
   */
  @ApiOperation({ summary: '审核规则-当前生效版本' })
  @RequirePermission('post:auditRule:list')
  @Get('/current')
  findCurrent() {
    return this.ruleService.findCurrent();
  }

  /**
   * 版本历史（版本号降序）
   * 静态路径声明在 /:id 之前，避免被详情路由截获
   */
  @ApiOperation({ summary: '审核规则-版本历史' })
  @RequirePermission('post:auditRule:list')
  @Get('/list')
  findList() {
    return this.ruleService.findList();
  }

  /**
   * 保存为新版本并立即生效
   */
  @ApiOperation({ summary: '审核规则-保存新版本' })
  @ApiBody({ type: SaveAuditRuleDto, required: true })
  @RequirePermission('post:auditRule:edit')
  @HttpCode(200)
  @Post()
  save(@Body() dto: SaveAuditRuleDto, @User() user: UserDto) {
    return this.ruleService.save(dto, user.username);
  }

  /**
   * 恢复某个历史版本生效
   */
  @ApiOperation({ summary: '审核规则-恢复版本' })
  @RequirePermission('post:auditRule:edit')
  @Put('/:id/activate')
  activate(@Param('id', ParseIntPipe) id: number) {
    return this.ruleService.activate(id);
  }

  /**
   * 试跑：用当前表单里的规则（不传则用当前生效版本）分析一篇文章，不落库
   */
  @ApiOperation({ summary: '审核规则-试跑' })
  @ApiBody({ type: PreviewAuditRuleDto, required: true })
  @RequirePermission('post:auditRule:edit')
  @HttpCode(200)
  @Post('/preview')
  preview(@Body() dto: PreviewAuditRuleDto) {
    return this.ruleService.preview(dto);
  }

  /**
   * AI 接入配置列表（管理端表格：密钥只回显掩码，使用中的排最前）
   */
  @ApiOperation({ summary: 'AI 接入配置-列表' })
  @RequirePermission('post:auditRule:list')
  @Get('/ai')
  findAiConfigList() {
    return this.aiConfigService.list().then((items) => ResultData.ok(items));
  }

  /**
   * 新建 AI 接入配置（密钥加密落库；勾选使用中会停用其它行，立即热生效）
   */
  @ApiOperation({ summary: 'AI 接入配置-新建' })
  @ApiBody({ type: SaveAiAuditConfigDto, required: true })
  @RequirePermission('post:auditRule:edit')
  @HttpCode(200)
  @Post('/ai')
  createAiConfig(@Body() dto: SaveAiAuditConfigDto, @User() user: UserDto) {
    return this.aiConfigService.create(dto, user.username).then((item) => ResultData.ok(item));
  }

  /**
   * 编辑 AI 接入配置（apiKey 留空沿用旧密钥；勾选使用中会停用其它行）
   */
  @ApiOperation({ summary: 'AI 接入配置-编辑' })
  @ApiBody({ type: SaveAiAuditConfigDto, required: true })
  @RequirePermission('post:auditRule:edit')
  @Put('/ai/:id')
  updateAiConfig(@Param('id', ParseIntPipe) id: number, @Body() dto: SaveAiAuditConfigDto, @User() user: UserDto) {
    return this.aiConfigService.update(id, dto, user.username).then((item) => ResultData.ok(item));
  }

  /**
   * 切换某行配置是否使用中（启用一行会停用其它行；停用最后一行后 AI 关闭）
   */
  @ApiOperation({ summary: 'AI 接入配置-启停' })
  @ApiBody({ type: SetAiAuditEnabledDto, required: true })
  @RequirePermission('post:auditRule:edit')
  @Put('/ai/:id/enabled')
  setAiConfigEnabled(@Param('id', ParseIntPipe) id: number, @Body() dto: SetAiAuditEnabledDto, @User() user: UserDto) {
    return this.aiConfigService.setEnabled(id, dto.enabled, user.username).then((item) => ResultData.ok(item));
  }

  /**
   * 删除 AI 接入配置（删掉使用中的那行时 AI 关闭）
   */
  @ApiOperation({ summary: 'AI 接入配置-删除' })
  @RequirePermission('post:auditRule:edit')
  @Delete('/ai/:id')
  removeAiConfig(@Param('id', ParseIntPipe) id: number) {
    return this.aiConfigService.remove(id).then(() => ResultData.ok(true));
  }

  /**
   * 测试 AI 接入连接：密钥与接口地址同源——入参给了 apiKey 才用入参的地址；带 id 时用该行已保存的密钥，
   * 只发往该行保存的地址（地址改了要重填密钥）；都没带时用当前使用中配置及其地址
   */
  @ApiOperation({ summary: 'AI 接入配置-测试连接' })
  @ApiBody({ type: TestAiAuditConfigDto, required: false })
  @RequirePermission('post:auditRule:edit')
  @HttpCode(200)
  @Post('/ai/test')
  testAiConfig(@Body() dto: TestAiAuditConfigDto) {
    return this.aiConfigService.test(dto).then((result) => ResultData.ok(result));
  }

  /**
   * 某个版本详情（查看历史版本的内容）
   */
  @ApiOperation({ summary: '审核规则-版本详情' })
  @RequirePermission('post:auditRule:query')
  @Get('/:id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.ruleService.findOne(id);
  }
}
