import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from 'src/common/decorators/require-premission.decorator';
import { ResultData } from 'src/common/utils/result';
import { User, UserDto } from 'src/module/system/user/user.decorator';
import { PostAuditRuleService } from './audit-rule.service';
import { AiAuditConfigService } from './ai/ai-config.service';
import { PreviewAuditRuleDto, SaveAiAuditConfigDto, SaveAuditRuleDto, TestAiAuditConfigDto } from './dto/index';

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
   * AI 接入配置（只读视图：密钥只回显掩码；数据库未配置时回显环境变量兜底值）
   */
  @ApiOperation({ summary: 'AI 接入配置-查看' })
  @RequirePermission('post:auditRule:list')
  @Get('/ai')
  async findAiConfig() {
    await this.aiConfigService.refresh();
    // 与规则接口同口径返回 ResultData（管理端 requestEnvelope 按 { code, data } 取 data）
    return ResultData.ok(this.aiConfigService.getView());
  }

  /**
   * 保存 AI 接入配置（管理端填写密钥，加密落库；保存后立即热生效，不需要重启）
   */
  @ApiOperation({ summary: 'AI 接入配置-保存' })
  @ApiBody({ type: SaveAiAuditConfigDto, required: true })
  @RequirePermission('post:auditRule:edit')
  @Put('/ai')
  saveAiConfig(@Body() dto: SaveAiAuditConfigDto, @User() user: UserDto) {
    return this.aiConfigService.save(dto, user.username).then((view) => ResultData.ok(view));
  }

  /**
   * 清除数据库里的 AI 接入配置，回退到服务端环境变量
   */
  @ApiOperation({ summary: 'AI 接入配置-清除（回退环境变量）' })
  @RequirePermission('post:auditRule:edit')
  @Delete('/ai')
  resetAiConfig() {
    return this.aiConfigService.reset().then((view) => ResultData.ok(view));
  }

  /**
   * 测试 AI 接入连接：字段留空时用当前生效配置，返回成功/失败与耗时（错误信息脱敏）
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
