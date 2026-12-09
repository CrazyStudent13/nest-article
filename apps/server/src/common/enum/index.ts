/**
 * 缓存的key 枚举
 *
 */
export enum CacheEnum {
  /**
   * 登录用户 redis key
   */
  LOGIN_TOKEN_KEY = 'login_tokens:',

  /**
   * 验证码 redis key
   */
  CAPTCHA_CODE_KEY = 'captcha_codes:',

  /**
   * 参数管理 cache key
   */
  SYS_CONFIG_KEY = 'sys_config:',

  /**
   * 字典管理 cache key
   */
  SYS_DICT_KEY = 'sys_dict:',

  /**
   * 防重提交 redis key
   */
  REPEAT_SUBMIT_KEY = 'repeat_submit:',

  /**
   * 限流 redis key
   */
  RATE_LIMIT_KEY = 'rate_limit:',

  /**
   * 登录账户密码错误次数 redis key
   */
  PWD_ERR_CNT_KEY = 'pwd_err_cnt:',

  /**
   * 注册 IP 频率限制 redis key
   */
  REGISTER_RATE_KEY = 'register_rate:',

  /**
   * 注册邮箱验证码 redis key（值为验证码 SHA-256）
   */
  EMAIL_CODE_KEY = 'email_code:',

  /**
   * 邮箱验证码发送频率（按邮箱）redis key
   */
  EMAIL_SEND_RATE_KEY = 'email_send_rate:',

  /**
   * 邮箱验证码发送频率（按邮箱，每小时上限）redis key
   */
  EMAIL_SEND_HOURLY_KEY = 'email_send_hourly:',

  /**
   * 邮箱验证码发送频率（按 IP）redis key
   */
  EMAIL_SEND_IP_KEY = 'email_send_ip_rate:',

  /**
   * 密码重置令牌 redis key（一次性，值为 { userId, email }；key 后缀为令牌 SHA-256）
   */
  PWD_RESET_TOKEN_KEY = 'pwd_reset_token:',

  /**
   * 密码重置令牌索引（按 userId 的 Set，成员为令牌 SHA-256，用于快速作废该用户全部令牌）
   */
  PWD_RESET_TOKEN_INDEX_KEY = 'pwd_reset_token_index:',

  /**
   * 密码重置邮件发送冷却（按邮箱）redis key
   */
  PWD_RESET_SEND_RATE_KEY = 'pwd_reset_send_rate:',

  /**
   * 密码重置邮件每小时发送上限（按邮箱）redis key
   */
  PWD_RESET_SEND_HOURLY_KEY = 'pwd_reset_send_hourly:',

  /**
   * 密码重置邮件发送频率（按 IP）redis key
   */
  PWD_RESET_SEND_IP_KEY = 'pwd_reset_send_ip_rate:',

  /**
   * 密码重置提交频率（按 IP）redis key
   */
  PWD_RESET_IP_KEY = 'pwd_reset_ip_rate:',

  /**
   * 密码重置令牌预校验频率（按 IP）redis key
   */
  PWD_RESET_VERIFY_IP_KEY = 'pwd_reset_verify_ip_rate:',

  /**
   * 登录账户密码错误次数 redis key
   */
  GZ_TYPE = 'gz_type:',
  /**
   * 微信code存储
   */
  MA_CODE = 'ma_code:',

  /**
   * 用户
   */
  SYS_USER_KEY = 'user:',

  /**
   * 菜单
   */
  SYS_MENU_KEY = 'sys_menu:',
}

/**
 * 删除标志:0代表存在 1代表删除
 */
export enum DelFlagEnum {
  /**
   * 存在
   */
  NORMAL = '0',
  /**
   * 删除
   */
  DELETE = '1',
}

/**
 * 数据状态:0正常,1停用
 */
export enum StatusEnum {
  /**
   * 正常
   */
  NORMAL = '0',
  /**
   * 停用
   */
  STOP = '1',
}

/**
 * 性别:0男,1女
 */
export enum SexEnum {
  /**
   * 男
   */
  MAN = '0',
  /**
   * 女
   */
  WOMAN = '1',
}

/**
 * 排序规则枚举
 */
export enum SortRuleEnum {
  ASCENDING = 'ascending',
  DESCENDING = 'descending',
}

/**
 * char类型字段枚举
 */
export enum CharEnum {
  ENABLE = '0',
  DISABLE = '1',
}
