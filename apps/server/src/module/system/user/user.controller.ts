import { Controller, Get, Post, Body, Put, Param, Query, Res, Delete, Request, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBody, ApiConsumes, ApiQuery, ApiBearerAuth } from '@nestjs/swagger';
import { UserService } from './user.service';
import { UserExcelService } from './user-excel.service';
import { Response } from 'express';
import { RequirePermission } from 'src/common/decorators/require-premission.decorator';
import { RequireRole } from 'src/common/decorators/require-role.decorator';
import { CreateUserDto, UpdateUserDto, ListUserDto, ChangeStatusDto, ResetPwdDto, UpdateProfileDto, UpdatePwdDto, UpdateSpacePrivacyDto } from './dto/index';
import { FileInterceptor } from '@nestjs/platform-express';
import { ResultData } from 'src/common/utils/result';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { User, UserDto, UserTool, UserToolType, NotRequireAuth } from 'src/module/system/user/user.decorator';
import { BusinessType } from 'src/common/constant/business.constant';
import { Operlog } from 'src/common/decorators/operlog.decorator';
import { UPLOAD_MAX_SIZE_BYTES, PERM_PROFILE_VIEW, PERM_PROFILE_EDIT } from 'src/common/constant/index';

@ApiTags('用户管理')
@ApiBearerAuth()
@Controller('system/user')
export class UserController {
  constructor(
    private readonly userService: UserService,
    private readonly userExcelService: UserExcelService,
  ) {}

  @ApiOperation({
    summary: '个人中心 - 用户信息',
  })
  // 个人中心接口只操作当前登录用户自己，使用独立权限串（与管理端用户管理隔离）
  @RequirePermission(PERM_PROFILE_VIEW)
  @Get('/profile')
  profile(@User() user: UserDto) {
    // 会话快照含密码哈希（updatePwd 比对依赖），仅在响应层剥离
    const { password: _password, ...info } = user.user;
    return ResultData.ok(info);
  }

  @ApiOperation({
    summary: '个人中心 - 读取空间隐私设置',
  })
  @RequirePermission(PERM_PROFILE_VIEW)
  @Get('/profile/privacy')
  getSpacePrivacy(@User() user: UserDto) {
    return this.userService.getSpacePrivacy(user.user.userId);
  }

  @ApiOperation({
    summary: '个人中心 - 更新空间隐私设置',
  })
  @RequirePermission(PERM_PROFILE_EDIT)
  @Operlog({ businessType: BusinessType.UPDATE })
  @Put('/profile/privacy')
  updateSpacePrivacy(@User() user: UserDto, @Body() dto: UpdateSpacePrivacyDto) {
    return this.userService.updateSpacePrivacy(user.user.userId, dto);
  }

  @ApiOperation({
    summary: '用户-公开资料（guest，昵称/头像/签名/账号状态）',
  })
  // 他人空间资料卡公开可看：与文章列表携带的 userInfo 同口径，仅公开昵称、头像、个性签名与账号状态
  @NotRequireAuth()
  @Get('/guest/profile')
  findGuestProfile(@Query('id') id: string) {
    return this.userService.findGuestProfile(+id);
  }

  @ApiOperation({
    summary: '用户-空间隐私设置（guest，公开的模块可见性）',
  })
  // 访客空间渲染前读取：只返回收藏集/关注/粉丝/点赞的可见性开关，不含任何模块数据
  @NotRequireAuth()
  @Get('/guest/privacy')
  findGuestSpacePrivacy(@Query('id') id: string) {
    return this.userService.findGuestSpacePrivacy(+id);
  }

  @ApiOperation({
    summary: '个人中心-修改用户信息',
  })
  @RequirePermission(PERM_PROFILE_EDIT)
  @Put('/profile')
  @Operlog({ businessType: BusinessType.UPDATE })
  updateProfile(@User() user: UserDto, @Body() updateProfileDto: UpdateProfileDto) {
    return this.userService.updateProfile(user, updateProfileDto);
  }

  @ApiOperation({
    summary: '个人中心 - 上传用户头像',
  })
  @RequirePermission(PERM_PROFILE_EDIT)
  @Post('/profile/avatar')
  @UseInterceptors(FileInterceptor('avatarfile', { limits: { fileSize: UPLOAD_MAX_SIZE_BYTES } }))
  async avatar(@UploadedFile() avatarfile: Express.Multer.File, @User() user: UserDto) {
    if (!avatarfile) {
      throw new BusinessException(500, '请上传头像文件');
    }
    // 传递作者名（使用用户昵称或用户名）；文件落地 + 头像落库 + 会话刷新收口在 user.service.uploadAvatar
    const authorName = user.user.nickName || user.user.userName;
    const imgUrl = await this.userService.uploadAvatar(user.user.userId, avatarfile, authorName, user.token);

    return ResultData.ok({ imgUrl });
  }

  @ApiOperation({
    summary: '个人中心-修改密码',
  })
  @RequirePermission(PERM_PROFILE_EDIT)
  @Operlog({ businessType: BusinessType.UPDATE })
  @Put('/profile/updatePwd')
  updatePwd(@User() user: UserDto, @Body() updatePwdDto: UpdatePwdDto) {
    return this.userService.updatePwd(user, updatePwdDto);
  }

  @ApiOperation({
    summary: '用户-创建',
  })
  @ApiBody({
    type: CreateUserDto,
    required: true,
  })
  @RequirePermission('system:user:add')
  @Post()
  create(@Body() createUserDto: CreateUserDto, @UserTool() { injectCreate }: UserToolType) {
    return this.userService.create(injectCreate(createUserDto));
  }

  @ApiOperation({
    summary: '用户-列表',
  })
  @RequirePermission('system:user:list')
  @Get('list')
  findAll(@Query() query: ListUserDto) {
    return this.userService.findAll(query);
  }

  @ApiOperation({
    summary: '用户-角色列表',
  })
  @RequirePermission('system:user:add')
  @Get()
  findRoleAll() {
    return this.userService.findRoleAll();
  }

  @ApiOperation({
    summary: '用户-分配角色-详情',
  })
  @RequireRole('admin')
  @Get('authRole/:id')
  authRole(@Param('id') id: string) {
    return this.userService.authRole(+id);
  }

  @ApiOperation({
    summary: '用户-角色信息-更新',
  })
  @RequireRole('admin')
  @Put('authRole')
  updateAuthRole(@Query() query) {
    return this.userService.updateAuthRole(query);
  }

  @ApiOperation({
    summary: '用户-详情',
  })
  @RequirePermission('system:user:query')
  @Get(':userId')
  findOne(@Param('userId') userId: string) {
    return this.userService.findOne(+userId);
  }

  @ApiOperation({
    summary: '用户-停用角色',
  })
  @ApiBody({
    type: ChangeStatusDto,
    required: true,
  })
  @RequireRole('admin')
  @Put('changeStatus')
  changeStatus(@Body() changeStatusDto: ChangeStatusDto) {
    return this.userService.changeStatus(changeStatusDto);
  }

  @ApiOperation({
    summary: '用户-更新',
  })
  @ApiBody({
    type: UpdateUserDto,
    required: true,
  })
  @RequirePermission('system:user:edit')
  @Put()
  async update(@Body() updateUserDto: UpdateUserDto, @User() user: UserDto) {
    const userId = user.user.userId;
    const uuid = user.token;

    const result = await this.userService.update(updateUserDto, userId);
    await this.userService.updateRedisUserRolesAndPermissions(uuid, userId);

    return result;
  }

  @ApiOperation({
    summary: '用户-重置密码',
  })
  @ApiBody({
    type: ResetPwdDto,
    required: true,
  })
  @RequireRole('admin')
  @Put('resetPwd')
  resetPwd(@Body() body: ResetPwdDto) {
    return this.userService.resetPwd(body);
  }

  @ApiOperation({
    summary: '用户-删除',
  })
  @RequireRole('admin')
  @Delete(':id')
  remove(@Param('id') ids: string) {
    const menuIds = ids.split(',').map((id) => +id);
    return this.userService.remove(menuIds);
  }

  @ApiOperation({ summary: '导出用户信息数据为 xlsx' })
  @RequirePermission('system:user:export')
  @Post('/export')
  async export(@Res() res: Response, @Body() body: ListUserDto, @User() user: UserDto): Promise<void> {
    return this.userExcelService.export(res, body, user.user);
  }

  @ApiOperation({ summary: '导入用户信息数据从 xlsx' })
  @RequirePermission('system:user:add')
  @Post('/importData')
  @UseInterceptors(FileInterceptor('file'))
  async importData(@UploadedFile() file: Express.Multer.File, @Query('updateSupport') updateSupport: string, @User() user: UserDto) {
    return this.userExcelService.importData(file, updateSupport === '1', user);
  }

  @ApiOperation({ summary: '下载用户导入模板' })
  @RequirePermission('system:user:add')
  @Post('/downloadTemplate')
  async downloadTemplate(@Res() res: Response): Promise<void> {
    return this.userExcelService.downloadTemplate(res);
  }
}
