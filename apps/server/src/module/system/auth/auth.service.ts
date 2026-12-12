import { EntityManager, Repository } from 'typeorm';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService as NestConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomInt, randomBytes, createHash } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { ACCOUNT_DISABLED_CODE, ACCOUNT_EXISTS_CODE } from '@nest-article/shared';
import { EMAIL_RE, normalizeEmail } from '@nest-article/utils';
import { RedisService } from 'src/module/common/redis/redis.service';
import { GetNowDate, GenerateUUID } from 'src/common/utils/index';
import { CacheEnum, DelFlagEnum, StatusEnum } from 'src/common/enum/index';
import {
  LOGIN_TOKEN_EXPIRESIN,
  REGISTER_IP_LIMIT,
  REGISTER_RATE_EXPIRESIN,
  SYS_USER_TYPE,
  EMAIL_CODE_EXPIRESIN,
  EMAIL_SEND_COOLDOWN,
  EMAIL_SEND_HOURLY_EXPIRESIN,
  EMAIL_SEND_HOURLY_LIMIT,
  EMAIL_SEND_IP_EXPIRESIN,
  EMAIL_SEND_IP_LIMIT,
  REGISTER_DEFAULT_ROLE_KEY,
  PWD_RESET_TOKEN_EXPIRESIN,
  PWD_RESET_TOKEN_PATTERN,
  PWD_RESET_SEND_COOLDOWN,
  PWD_RESET_SEND_HOURLY_LIMIT,
  PWD_RESET_SEND_HOURLY_EXPIRESIN,
  PWD_RESET_SEND_IP_LIMIT,
  PWD_RESET_SEND_IP_EXPIRESIN,
  PWD_RESET_IP_LIMIT,
  PWD_RESET_IP_EXPIRESIN,
  PWD_RESET_VERIFY_IP_LIMIT,
  PWD_RESET_VERIFY_IP_EXPIRESIN,
  PWD_RESET_TOKEN_INDEX_EXPIRESIN,
  PWD_RESET_MAIL_RETRY_LIMIT,
  PWD_RESET_MAIL_RETRY_BASE_DELAY,
} from 'src/common/constant/index';
import { ResultData, SUCCESS_CODE } from 'src/common/utils/result';
import { BusinessException } from 'src/common/exceptions/business.exception';
import { LoginDto, RegisterDto, ResetPasswordDto } from './dto/index';
import { buildResetPasswordLink } from './auth.util';
import { ClientInfoDto } from 'src/common/decorators/common.decorator';
import { Captcha } from 'src/common/decorators/captcha.decorator';
import { recordLoginFailure, clearLoginFailure } from 'src/common/utils/login-captcha';
import { UserType } from '../user/dto/user';
import { UserDto } from '../user/user.decorator';
import { UserEntity } from '../user/entities/sys-user.entity';
import { SysUserWithRoleEntity } from '../user/entities/user-width-role.entity';
import { SysRoleEntity } from '../role/entities/role.entity';
import { UserService } from '../user/user.service';
import { MenuService } from '../menu/menu.service';
import { ConfigService } from '../config/config.service';
import { MailService } from 'src/module/common/mail/mail.service';
import { LoginlogService } from 'src/module/monitor/loginlog/loginlog.service';
import { IpLocationService } from 'src/module/common/ip-location/ip-location.service';
import { DEFAULT_COLLECTION_NAME } from 'src/module/post/collection/collection.service';

// 不存在/已注销账号使用的令牌索引 userId：保持与正常路径相同的 Redis 操作成本，不会命中真实用户
const PWD_RESET_TIMING_DUMMY_USER_ID = 0;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly jwtService: JwtService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService, // @Captcha 装饰器按名注入依赖，名字不可改
    private readonly userService: UserService,
    private readonly loginlogService: LoginlogService,
    private readonly ipLocationService: IpLocationService,
    private readonly menuService: MenuService,
    private readonly mailService: MailService,
    // @nestjs/config 的全局配置（app.clientBaseUrl 等），与上方 system/config 的 ConfigService（字典参数）区分
    private readonly nestConfigService: NestConfigService,
  ) {}

  /**
   * 登陆：IP 归属地解析 + 凭证校验（含动态验证码）+ 登录日志
   * @param user
   * @returns
   */
  async login(user: LoginDto, clientInfo: ClientInfoDto) {
    const loginLog = {
      ...clientInfo,
      userName: user.username,
      status: '0',
      msg: '',
      loginTime: new Date(),
    };
    try {
      const loginLocation = await this.ipLocationService.getIpAddress(clientInfo.ipaddr);
      loginLog.loginLocation = loginLocation;
    } catch (error) {
      this.logger.warn(`登录 IP 归属地解析失败: ${error?.message ?? error}`);
    }
    try {
      const loginRes = await this.doLogin(user, loginLog);
      loginLog.status = loginRes.code === SUCCESS_CODE ? '0' : '1';
      loginLog.msg = loginRes.msg;
      this.safeCreateLoginLog(loginLog);
      return loginRes;
    } catch (error) {
      // throw 协议下登录失败不再有返回信封可读：catch 到业务异常补记失败日志（与原 return fail 的日志行为一致）后原样重抛
      if (error instanceof BusinessException) {
        loginLog.status = '1';
        loginLog.msg = error.msg;
        this.safeCreateLoginLog(loginLog);
      }
      throw error;
    }
  }

  /**
   * 登录日志异步录入：失败仅告警，不影响登录主流程（防 unhandledRejection）
   */
  private safeCreateLoginLog(loginLog) {
    this.loginlogService.create(loginLog).catch((error) => {
      this.logger.warn(`登录日志录入失败: ${error?.message ?? error}`);
    });
  }

  /**
   * 登录凭证校验与会话签发
   * @param user
   * @param clientInfo 含登录日志扩展字段的客户端信息
   */
  @Captcha('user')
  private async doLogin(user: LoginDto, clientInfo: ClientInfoDto) {
    const data = await this.userRepo.findOne({
      where: {
        userName: user.username,
      },
      select: ['userId', 'password'],
    });

    if (!(data && (await bcrypt.compare(user.password, data.password)))) {
      // 累计密码错误次数，达到阈值后下次登录需要验证码
      await recordLoginFailure(this.redisService, user.username);
      throw new BusinessException(500, `账号或密码错误`);
    }

    await clearLoginFailure(this.redisService, user.username);
    this.userService.clearCacheByUserId(data.userId);

    const userData = await this.userService.getUserinfo(data.userId);

    if (userData.delFlag === DelFlagEnum.DELETE) {
      throw new BusinessException(500, `您已被禁用，如需正常使用请联系管理员`);
    }
    if (userData.status === StatusEnum.STOP) {
      // 专属业务码 + 停用原因/时间：停用用户无法登录、收不到站内信，
      // 触达点在登录拦截——前端登录弹窗按码渲染处置说明与申诉指引（HTTP 映射 403）
      throw new BusinessException(ACCOUNT_DISABLED_CODE, '账号已被停用', {
        stopTime: userData.stopTime,
        stopReason: userData.stopReason,
      });
    }

    /**
     * 更新用户登录信息
     */
    const loginDate = new Date();
    await this.userRepo.update(
      {
        userId: data.userId,
      },
      {
        loginDate: loginDate,
        loginIp: clientInfo.ipaddr,
      },
    );

    const uuid = GenerateUUID();
    const token = this.createToken({ uuid: uuid, userId: userData.userId });
    const permissions = await this.userService.getUserPermissions(userData.userId);
    const roles = userData.roles.map((item) => item.roleKey);

    const userInfo = {
      browser: clientInfo.browser,
      ipaddr: clientInfo.ipaddr,
      loginLocation: clientInfo.loginLocation,
      loginTime: loginDate,
      os: clientInfo.os,
      permissions: permissions,
      roles: roles,
      token: uuid,
      user: userData,
      userId: userData.userId,
      username: userData.userName,
    };

    await this.updateRedisToken(uuid, userInfo);

    return ResultData.ok(
      {
        token,
      },
      '登录成功',
    );
  }

  /**
   * 退出登陆：删除 Redis 会话 + 登录日志
   * @param user
   * @param clientInfo
   */
  async logout(user: UserDto, clientInfo: ClientInfoDto) {
    const loginLog = {
      ...clientInfo,
      status: '0',
      msg: '退出成功',
      loginTime: new Date(),
    };
    if (user?.token) {
      await this.redisService.del(`${CacheEnum.LOGIN_TOKEN_KEY}${user.token}`);
    }
    try {
      const loginLocation = await this.ipLocationService.getIpAddress(clientInfo.ipaddr);
      loginLog.loginLocation = loginLocation;
    } catch (error) {
      this.logger.warn(`登出 IP 归属地解析失败: ${error?.message ?? error}`);
    }
    this.safeCreateLoginLog(loginLog);
    return ResultData.ok();
  }

  /**
   * 注册
   */
  async register(user: RegisterDto, ipaddr: string) {
    // 邮箱统一归一化后再做验证码校验、查重与入库，避免大小写/首尾空格变体绕过查重。
    // 图形验证码模式前台不传 email，但前台账号就是邮箱：省略 email 且 username 为邮箱格式时补存，
    // 否则这批账号在邮箱冻结（v1.13）与改密只走邮箱（v1.14）之后没有任何自助找回通道。
    const usernameEmail = normalizeEmail(user.username);
    const email = normalizeEmail(user.email) || (EMAIL_RE.test(usernameEmail) ? usernameEmail : '');
    user.email = email || undefined;
    // 注册验证：已配置邮件服务走邮箱验证码，否则走图片验证码（不通过直接 throw）
    await this.validateRegisterVerification(user);
    const loginDate = GetNowDate();
    // IP 注册频率限制：同一 IP 每小时最多 REGISTER_IP_LIMIT 次（含验证码失败的尝试）
    const rateCount = await this.redisService.incr(CacheEnum.REGISTER_RATE_KEY + ipaddr, REGISTER_RATE_EXPIRESIN);
    if (rateCount > REGISTER_IP_LIMIT) {
      throw new BusinessException(429, '注册过于频繁，请稍后再试');
    }
    // 撞号三条路径统一出 ACCOUNT_EXISTS_CODE 专属业务码（HTTP 仍归 500）：前端按码转登录引导，不再匹配文案
    const checkUserNameUnique = await this.userRepo.findOne({
      where: {
        userName: user.username,
      },
      select: ['userName'],
    });
    if (checkUserNameUnique) {
      throw new BusinessException(ACCOUNT_EXISTS_CODE, '该账号已注册，请直接登录');
    }
    // 邮箱占用查重（归一化后精确匹配；未填邮箱时跳过）
    if (email) {
      const checkEmailUnique = await this.userRepo.findOne({
        where: {
          email,
        },
        select: ['userId'],
      });
      if (checkEmailUnique) {
        throw new BusinessException(ACCOUNT_EXISTS_CODE, '该邮箱已被其他账号使用');
      }
    }
    user['userName'] = user.username;
    user['nickName'] = user.username;
    user['password'] = await bcrypt.hash(user.password, 10);
    try {
      // 建用户、绑默认角色、建默认收藏夹打包为事务：任一失败连同用户一起回滚，避免"有账号无角色/无默认收藏夹"的半成功状态
      await this.userRepo.manager.transaction(async (manager) => {
        const createdUser = await manager.save(UserEntity, { ...user, email: email || null, userType: SYS_USER_TYPE.CUSTOM, loginDate });
        await this.assignRegisterRole(createdUser.userId, manager);
        // 默认收藏夹与用户同事务创建；INSERT IGNORE + post_collection.uk_user_default 唯一索引幂等防并发
        await manager.query(
          'INSERT IGNORE INTO post_collection (user_id, name, `desc`, visibility, is_default) VALUES (?, ?, NULL, ?, ?)',
          [createdUser.userId, DEFAULT_COLLECTION_NAME, '0', '1'],
        );
      });
    } catch (error) {
      // 并发注册撞车时前置查重拦不住，靠 user_name / email 唯一索引兜底（ER_DUP_ENTRY）
      if (error?.code === 'ER_DUP_ENTRY') {
        if (String(error?.message || '').includes('uniq_user_email')) {
          throw new BusinessException(ACCOUNT_EXISTS_CODE, '该邮箱已被其他账号使用');
        }
        throw new BusinessException(ACCOUNT_EXISTS_CODE, '该账号已注册，请直接登录');
      }
      throw error;
    }
    // 邮箱验证码一次性使用，注册成功后才作废（失败可凭原码重试）
    if (email) {
      await this.redisService.del(CacheEnum.EMAIL_CODE_KEY + email);
    }
    return ResultData.ok();
  }

  /**
   * 给注册用户绑定默认角色（role_key 查询，避免各环境角色 ID 不一致）
   * 角色缺失时只告警不阻断注册，避免角色未初始化导致注册整体不可用
   */
  private async assignRegisterRole(userId: number, manager: EntityManager): Promise<void> {
    const role = await manager.findOne(SysRoleEntity, {
      where: { roleKey: REGISTER_DEFAULT_ROLE_KEY, delFlag: '0' },
      select: ['roleId'],
    });
    if (!role) {
      this.logger.warn(`未找到默认注册角色 role_key=${REGISTER_DEFAULT_ROLE_KEY}，新注册用户将无任何权限`);
      return;
    }
    await manager.insert(SysUserWithRoleEntity, { userId, roleId: role.roleId });
  }

  /**
   * 注册验证方式校验：
   * - 已配置邮件服务（邮箱验证码注册开启）→ 校验邮箱验证码；验证通过不删码，注册失败可凭原码重试
   * - 未配置 → 图片验证码（原 @Captcha('user','always') 行为）
   * 校验不通过直接 throw BusinessException
   */
  private async validateRegisterVerification(user: RegisterDto): Promise<void> {
    if (this.mailService.isEnabled()) {
      const email = normalizeEmail(user.email);
      if (!email) throw new BusinessException(500, '请输入邮箱');
      if (!user.emailCode) throw new BusinessException(500, '请输入邮箱验证码');
      const storedHash = await this.redisService.get(CacheEnum.EMAIL_CODE_KEY + email);
      if (!storedHash) throw new BusinessException(500, '邮箱验证码已过期，请重新获取');
      if (String(storedHash) !== this.sha256(String(user.emailCode))) throw new BusinessException(500, '邮箱验证码错误');
      return;
    }
    if (!user.code) throw new BusinessException(500, '请输入验证码');
    const code = await this.redisService.get(CacheEnum.CAPTCHA_CODE_KEY + user.uuid);
    if (!code) throw new BusinessException(500, '验证码已过期');
    if (String(code) !== String(user.code)) throw new BusinessException(500, '验证码错误');
    // 图片验证码一次性使用，校验通过后立即作废
    await this.redisService.del(CacheEnum.CAPTCHA_CODE_KEY + user.uuid);
  }

  /**
   * 检查邮箱是否已被账号占用（注册发码用）
   * active 区分未注销账号：软删除的历史行仍占着 uniq_user_email，需按发布说明的清理 SQL 释放
   */
  async checkEmailRegistered(email: string) {
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) {
      return ResultData.ok({ exists: false, active: false });
    }
    const exist = await this.userRepo.findOne({
      where: { email: normalizedEmail },
      select: ['userId', 'delFlag'],
    });
    return ResultData.ok({ exists: !!exist, active: !!exist && exist.delFlag !== DelFlagEnum.DELETE });
  }

  /**
   * 发送注册邮箱验证码
   * @param email 收件邮箱
   * @param ipaddr 客户端 IP，用于发送频率限制
   */
  async sendEmailCode(email: string, ipaddr: string) {
    if (!this.mailService.isEnabled()) {
      throw new BusinessException(500, '邮箱验证码注册未开启');
    }
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) {
      throw new BusinessException(500, '请输入邮箱');
    }
    // 三层限流先于账号查询：已注册/未注册走同一计数路径，避免限流行为成为枚举信号
    // 同一邮箱发码冷却
    const emailCount = await this.redisService.incr(CacheEnum.EMAIL_SEND_RATE_KEY + normalizedEmail, EMAIL_SEND_COOLDOWN);
    if (emailCount > 1) {
      const cooldownSec = (await this.redisService.ttl(CacheEnum.EMAIL_SEND_RATE_KEY + normalizedEmail)) || EMAIL_SEND_COOLDOWN / 1000;
      throw new BusinessException(429, `验证码发送过于频繁，请 ${Math.max(Math.ceil(cooldownSec), 1)} 秒后再试`);
    }
    // 同一邮箱每小时发码上限，防止单个邮箱被轰炸触发邮件服务商拦截
    const hourlyCount = await this.redisService.incr(CacheEnum.EMAIL_SEND_HOURLY_KEY + normalizedEmail, EMAIL_SEND_HOURLY_EXPIRESIN);
    if (hourlyCount > EMAIL_SEND_HOURLY_LIMIT) {
      const hourlySec = (await this.redisService.ttl(CacheEnum.EMAIL_SEND_HOURLY_KEY + normalizedEmail)) || EMAIL_SEND_HOURLY_EXPIRESIN / 1000;
      throw new BusinessException(429, `该邮箱本小时内发码次数已达上限，请 ${Math.max(Math.ceil(hourlySec / 60), 1)} 分钟后再试`);
    }
    // 同一 IP 发码频率限制
    const ipCount = await this.redisService.incr(CacheEnum.EMAIL_SEND_IP_KEY + ipaddr, EMAIL_SEND_IP_EXPIRESIN);
    if (ipCount > EMAIL_SEND_IP_LIMIT) {
      throw new BusinessException(429, '操作过于频繁，请稍后再试');
    }

    const okMsg = '验证码已发送，请查收邮件';
    // 已注册邮箱不发验证码，但给邮箱主人发一封「账号已存在」提醒：接口响应文案与未注册完全一致（防枚举），
    // 只静默成功会让用户拿不到码、永远卡在注册页，「邮箱已被使用」又要等到提交才看得到。
    const emailRes = await this.checkEmailRegistered(normalizedEmail);
    if (emailRes.data?.exists) {
      if (emailRes.data.active) {
        try {
          await this.mailService.sendAccountExistsEmail(normalizedEmail);
        } catch (error) {
          console.error('发送账号已存在提醒邮件失败:', error);
          // 发信失败不占用发码冷却，用户可立即重试（与未注册路径同口径）
          try {
            await this.redisService.del(CacheEnum.EMAIL_SEND_RATE_KEY + normalizedEmail);
          } catch (cleanupError) {
            console.error('发送账号已存在提醒失败清理异常:', cleanupError);
          }
        }
      }
      return ResultData.ok(null, okMsg);
    }
    // 6 位数字验证码，Redis 只存 SHA-256 哈希，存 5 分钟，注册成功后才作废（失败可重试）
    const code = String(randomInt(0, 1000000)).padStart(6, '0');
    await this.redisService.set(CacheEnum.EMAIL_CODE_KEY + normalizedEmail, this.sha256(code), EMAIL_CODE_EXPIRESIN);
    try {
      await this.mailService.sendVerificationCode(normalizedEmail, code, EMAIL_CODE_EXPIRESIN / 1000 / 60);
    } catch (error) {
      console.error('发送注册验证码邮件失败:', error);
      // 发信失败也不改变响应：与已注册邮箱保持同一状态，避免 SMTP 故障时形成枚举信号
      try {
        await this.redisService.del(CacheEnum.EMAIL_CODE_KEY + normalizedEmail);
        // 发送失败不占用发码冷却，用户可立即重试；每小时上限与 IP 限流照常计数防刷
        await this.redisService.del(CacheEnum.EMAIL_SEND_RATE_KEY + normalizedEmail);
      } catch (cleanupError) {
        console.error('发送注册验证码失败清理异常:', cleanupError);
      }
    }
    return ResultData.ok(null, okMsg);
  }

  /**
   * 忘记密码：向账号绑定邮箱发送一次性重置链接
   * 防账号枚举：邮箱未注册/已注销时返回相同的成功文案与状态，并执行等价的令牌清理与建令牌操作
   * 发信移出请求链路：SMTP 耗时与失败都不影响响应
   * 频率限制与注册发码同口径（冷却 / 邮箱小时上限 / IP 小时上限），发送失败不占用冷却
   */
  async forgotPassword(email: string, ipaddr: string) {
    if (!this.mailService.isEnabled()) {
      throw new BusinessException(500, '邮件服务未开启，暂不支持邮箱重置密码');
    }
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) {
      throw new BusinessException(500, '请输入邮箱');
    }
    // 站点地址缺失时发出去的链接不可用，宁可明确报错也不发残缺邮件
    const clientBaseUrl = this.nestConfigService.get<string>('app.clientBaseUrl');
    if (!clientBaseUrl) {
      this.logger.error('密码重置发信失败：未配置 app.clientBaseUrl / CLIENT_BASE_URL');
      throw new BusinessException(500, '密码重置服务未配置站点地址，请联系管理员');
    }

    // 同一邮箱冷却：60 秒内重复提交直接拦截（响应时间差异不足以构成枚举信号）
    const emailCount = await this.redisService.incr(CacheEnum.PWD_RESET_SEND_RATE_KEY + normalizedEmail, PWD_RESET_SEND_COOLDOWN);
    if (emailCount > 1) {
      const cooldownSec = (await this.redisService.ttl(CacheEnum.PWD_RESET_SEND_RATE_KEY + normalizedEmail)) || PWD_RESET_SEND_COOLDOWN / 1000;
      throw new BusinessException(429, `重置邮件发送过于频繁，请 ${Math.max(Math.ceil(cooldownSec), 1)} 秒后再试`);
    }
    // 同一邮箱每小时上限：防单个邮箱被反复触发发信
    const hourlyCount = await this.redisService.incr(CacheEnum.PWD_RESET_SEND_HOURLY_KEY + normalizedEmail, PWD_RESET_SEND_HOURLY_EXPIRESIN);
    if (hourlyCount > PWD_RESET_SEND_HOURLY_LIMIT) {
      const hourlySec = (await this.redisService.ttl(CacheEnum.PWD_RESET_SEND_HOURLY_KEY + normalizedEmail)) || PWD_RESET_SEND_HOURLY_EXPIRESIN / 1000;
      throw new BusinessException(429, `该邮箱本小时内申请重置次数已达上限，请 ${Math.max(Math.ceil(hourlySec / 60), 1)} 分钟后再试`);
    }
    // 同一 IP 每小时上限：防批量探测
    const ipCount = await this.redisService.incr(CacheEnum.PWD_RESET_SEND_IP_KEY + ipaddr, PWD_RESET_SEND_IP_EXPIRESIN);
    if (ipCount > PWD_RESET_SEND_IP_LIMIT) {
      throw new BusinessException(429, '操作过于频繁，请稍后再试');
    }

    const user = await this.userRepo.findOne({
      where: { email: normalizedEmail },
      select: ['userId', 'email', 'userName', 'delFlag'],
    });
    const okMsg = '如果该邮箱已注册，重置邮件已发送，请查收';
    const deliverableUser = user && user.delFlag !== DelFlagEnum.DELETE ? user : null;
    const indexUserId = deliverableUser?.userId ?? PWD_RESET_TIMING_DUMMY_USER_ID;

    // 未注册 / 已注销也执行同样的清理与建令牌操作：保持 Redis 成本一致，仅不发送邮件
    await this.revokeResetTokens(indexUserId);
    const boundEmail = normalizeEmail(deliverableUser?.email);
    const { token, tokenKey } = await this.issueResetToken(indexUserId, boundEmail);

    if (!deliverableUser) {
      return ResultData.ok(null, okMsg);
    }

    const link = buildResetPasswordLink(clientBaseUrl, token);
    this.dispatchResetPasswordEmail(deliverableUser.userId, boundEmail, link, tokenKey, normalizedEmail);
    return ResultData.ok(null, okMsg);
  }

  /**
   * 生成一次性重置令牌：先登记到该用户索引，再写令牌键
   * Redis 只存令牌的 SHA-256 哈希（键后缀与索引成员均同），原始令牌仅出现在发给用户的邮件里
   * 索引 TTL 比令牌长 1 分钟，避免索引先过期后旧令牌失去索引、无法在重新申请时回收
   */
  private async issueResetToken(userId: number, email: string) {
    const token = randomBytes(32).toString('hex');
    const tokenHash = this.sha256(token);
    const indexKey = CacheEnum.PWD_RESET_TOKEN_INDEX_KEY + userId;
    const tokenKey = CacheEnum.PWD_RESET_TOKEN_KEY + tokenHash;
    await this.redisService.sadd(indexKey, [tokenHash]);
    await this.redisService.pexpire(indexKey, PWD_RESET_TOKEN_INDEX_EXPIRESIN);
    await this.redisService.set(tokenKey, { userId, email }, PWD_RESET_TOKEN_EXPIRESIN);
    return { token, tokenKey };
  }

  /**
   * 后台发送重置邮件：不阻塞响应；失败按指数退避重试，全部失败后回收令牌与邮箱冷却
   */
  private dispatchResetPasswordEmail(userId: number, email: string, link: string, tokenKey: string, rateKeyEmail: string) {
    setImmediate(() => {
      this.sendResetPasswordEmail(userId, email, link, tokenKey, rateKeyEmail).catch((error) => {
        this.logger.error(`密码重置邮件后台任务异常（userId=${userId}）：${error?.message ?? error}`);
      });
    });
  }

  private async sendResetPasswordEmail(
    userId: number,
    email: string,
    link: string,
    tokenKey: string,
    rateKeyEmail: string,
  ) {
    let lastError: any;
    for (let attempt = 1; attempt <= PWD_RESET_MAIL_RETRY_LIMIT; attempt++) {
      try {
        await this.mailService.sendPasswordResetEmail(email, link, PWD_RESET_TOKEN_EXPIRESIN / 1000 / 60);
        return;
      } catch (error) {
        lastError = error;
        if (attempt < PWD_RESET_MAIL_RETRY_LIMIT) {
          const delay = PWD_RESET_MAIL_RETRY_BASE_DELAY * 2 ** (attempt - 1);
          this.logger.warn(
            `密码重置邮件发送失败，${delay}ms 后重试（userId=${userId}，第 ${attempt}/${PWD_RESET_MAIL_RETRY_LIMIT} 次）：${error?.message ?? error}`,
          );
          await this.sleep(delay);
        }
      }
    }

    this.logger.error(
      `密码重置邮件重试 ${PWD_RESET_MAIL_RETRY_LIMIT} 次仍失败（userId=${userId}）：${lastError?.message ?? lastError}`,
    );
    try {
      // 先删令牌，只有确实删掉（说明本次令牌仍是最新）才释放邮箱冷却：
      // 期间用户重新申请会作废旧令牌，此时冷却键属于新请求，删掉等于给新请求免冷却
      const removed = await this.redisService.del(tokenKey);
      if (removed > 0) {
        // 发送失败不占用冷却，用户可立即重试
        await this.redisService.del(CacheEnum.PWD_RESET_SEND_RATE_KEY + rateKeyEmail);
      }
    } catch (cleanupError) {
      this.logger.error(`密码重置失败清理异常（userId=${userId}）：${cleanupError?.message ?? cleanupError}`);
    }
  }

  private sleep(ms: number) {
    return new Promise<void>((resolve) => setTimeout(resolve, ms));
  }

  /**
   * 令牌消费成功后从用户索引移除，避免索引残留；索引已过期时 SREM 返回 0 不影响改密
   */
  private async removeTokenFromIndex(userId: number, tokenHash: string) {
    try {
      await this.redisService.srem(CacheEnum.PWD_RESET_TOKEN_INDEX_KEY + userId, [tokenHash]);
    } catch (error) {
      this.logger.warn(`重置令牌索引清理失败（userId=${userId}）：${error?.message ?? error}`);
    }
  }

  /**
   * 校验重置令牌是否有效（改密页加载时预校验，避免用户填完密码才被告知链接过期）
   * 只读校验，不消费令牌；客户端提交原始令牌，这里先哈希再查 Redis
   */
  async verifyResetToken(token: string, ipaddr: string) {
    // 只读接口也按 IP 限流：令牌本身不可猜，这里防的是无需任何凭证的刷接口成本
    const ipCount = await this.redisService.incr(CacheEnum.PWD_RESET_VERIFY_IP_KEY + ipaddr, PWD_RESET_VERIFY_IP_EXPIRESIN);
    if (ipCount > PWD_RESET_VERIFY_IP_LIMIT) {
      throw new BusinessException(429, '操作过于频繁，请稍后再试');
    }
    if (!PWD_RESET_TOKEN_PATTERN.test(token)) {
      throw new BusinessException(400, '重置令牌格式不正确');
    }
    const data = await this.redisService.get(CacheEnum.PWD_RESET_TOKEN_KEY + this.sha256(token));
    if (!data) {
      throw new BusinessException(400, '重置链接无效或已过期，请从邮件重新打开或联系管理员');
    }
    return ResultData.ok({ valid: true });
  }

  /**
   * 重置密码：校验并消费一次性令牌，写入新密码后强制下线全部旧会话
   * 令牌用 Redis GETDEL 原子消费，保证一次性；消费后任何失败都需重新申请
   */
  async resetPassword(dto: ResetPasswordDto, ipaddr: string) {
    // IP 限流纵深防御：令牌本身为 256 位随机串，正常无法猜中
    const ipCount = await this.redisService.incr(CacheEnum.PWD_RESET_IP_KEY + ipaddr, PWD_RESET_IP_EXPIRESIN);
    if (ipCount > PWD_RESET_IP_LIMIT) {
      throw new BusinessException(429, '操作过于频繁，请稍后再试');
    }

    // 先只读校验，让「账号已注销」「新密码与原密码相同」这类可预见失败不白白消费令牌
    const tokenHash = this.sha256(dto.token);
    const tokenKey = CacheEnum.PWD_RESET_TOKEN_KEY + tokenHash;
    const peek = await this.redisService.get(tokenKey);
    if (!peek) {
      throw new BusinessException(400, '重置链接无效或已过期，请从邮件重新打开或联系管理员');
    }
    const user = await this.userRepo.findOne({
      where: { userId: peek.userId },
      select: ['userId', 'userName', 'password', 'delFlag'],
    });
    if (!user || user.delFlag === DelFlagEnum.DELETE) {
      throw new BusinessException(400, '账号不存在或已注销');
    }
    if (await bcrypt.compare(dto.newPassword, user.password)) {
      throw new BusinessException(500, '新密码不能与原密码相同');
    }

    // 原子消费：并发提交同一令牌时只有一个请求能拿到值；随后从用户索引移除
    const raw = await this.redisService.getClient().getdel(tokenKey);
    if (!raw) {
      throw new BusinessException(400, '重置链接无效或已过期，请从邮件重新打开或联系管理员');
    }
    await this.removeTokenFromIndex(peek.userId, tokenHash);

    const password = await bcrypt.hash(dto.newPassword, 10);
    await this.userRepo.update({ userId: user.userId }, { password });
    // 改密后失效该用户全部旧会话（含可能被盗用的登录态），强制用新密码重新登录；
    // 与 updatePwd 同口径：踢会话失败仅告警，此时密码已落库，不能误报失败
    try {
      await this.userService.kickUserSessions([user.userId]);
    } catch (error: any) {
      this.logger.warn(`重置密码后失效旧会话失败（userId=${user.userId}）：${error?.message}`);
    }
    // 清登录失败计数，避免重置后首次登录仍被要求输入验证码
    try {
      await this.redisService.del(CacheEnum.PWD_ERR_CNT_KEY + user.userName);
    } catch {
      // 计数清理失败不影响重置结果，最坏多输一次验证码
    }
    return ResultData.ok(null, '密码重置成功，请使用新密码登录');
  }

  /**
   * 作废某账号的全部未使用重置令牌（重新申请时调用，保证仅最新链接有效）
   * 索引成员是令牌哈希，按 userId 读取索引后直接拼出令牌键，不再全库 KEYS 扫描
   */
  private async revokeResetTokens(userId: number) {
    const indexKey = CacheEnum.PWD_RESET_TOKEN_INDEX_KEY + userId;
    const tokenHashes = await this.redisService.smembers(indexKey);
    if (tokenHashes.length) {
      await this.redisService.del(tokenHashes.map((tokenHash) => CacheEnum.PWD_RESET_TOKEN_KEY + tokenHash));
    }
    await this.redisService.del(indexKey);
  }

  /**
   * 一次性凭证只落不可逆哈希：Redis 数据泄露时无法还原出可用的重置令牌/邮箱验证码
   */
  private sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  /**
   * 获取路由菜单
   */
  async getRouters(userId: number) {
    const menus = await this.menuService.getMenuListByUserId(userId);
    return ResultData.ok(menus);
  }

  // updateRedisUserRolesAndPermissions 已下沉到 user.service（管理端改角色后的会话刷新属用户域，
  // 原先 user.controller 经本方法间接调 user.service，@Global 拆除后不再跨模块绕行）

  /**
   * 更新redis中的元数据
   * @param token
   * @param metaData
   */
  async updateRedisToken(token: string, metaData: Partial<UserType>) {
    const oldMetaData = await this.redisService.get(`${CacheEnum.LOGIN_TOKEN_KEY}${token}`);

    let newMetaData = metaData;
    if (oldMetaData) {
      newMetaData = Object.assign(oldMetaData, metaData);
    }

    await this.redisService.set(`${CacheEnum.LOGIN_TOKEN_KEY}${token}`, newMetaData, LOGIN_TOKEN_EXPIRESIN);
  }

  /**
   * 从数据声明生成令牌
   *
   * @param payload 数据声明
   * @return 令牌
   */
  createToken(payload: { uuid: string; userId: number }): string {
    const accessToken = this.jwtService.sign(payload);
    return accessToken;
  }

  /**
   * 从令牌中获取数据声明
   *
   * @param token 令牌
   * @return 数据声明
   */
  parseToken(token: string) {
    try {
      if (!token) return null;
      const payload = this.jwtService.verify(token.replace('Bearer ', ''));
      return payload;
    } catch (error) {
      return null;
    }
  }
}
