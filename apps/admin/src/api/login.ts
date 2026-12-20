import request, { requestEnvelope } from '@/composables/common/useRequest';

import type { ApiResponse } from '@nest-article/shared';

// ==================== 契约类型 ====================

/** /login 信封 data（server ResultData.ok({ token, ... })） */
export interface LoginResult {
  token: string;
}

/** /captchaImage 信封 data（server ResultData.ok({ captchaEnabled, img, uuid })） */
export interface CaptchaData {
  captchaEnabled: boolean;
  img: string;
  uuid: string;
}

/**
 * /getInfo 返回（RuoYi 扁平结构：user/roles/permissions 与 code/msg 同级，不走标准 data 信封）
 */
export interface UserInfoResponse {
  code: number;
  msg: string;
  user: {
    userId: number;
    userName: string;
    avatar?: string | null;
    [key: string]: any;
  };
  roles: string[];
  permissions: string[];
}

// ==================== 接口 ====================

// 登录方法
export function login(username: string, password: string, code?: string, uuid?: string): Promise<ApiResponse<LoginResult>> {
  return requestEnvelope<LoginResult>({
    url: '/login',
    // 不携带 token：isToken 写在配置顶层（拦截器按顶层读取，放进 headers 不生效）
    isToken: false,
    // 不参与防重复提交拦截：重复提交由登录按钮的 loading 锁挡住，失败后 1 秒内重试是正常操作，
    // 被拦截时请求发不出去、按钮只闪一下，提示的「数据正在处理」也与事实不符
    repeatSubmit: false,
    method: 'post',
    data: { username, password, code, uuid }
  });
}

// 获取用户详细信息（扁平结构，不能套 requestEnvelope 的 data 信封）
export function getInfo(): Promise<UserInfoResponse> {
  return request({
    url: '/getInfo',
    method: 'get'
  }) as unknown as Promise<UserInfoResponse>;
}

// 退出方法（token 由请求头携带，服务端从 @User() 取）
export function logout(): Promise<ApiResponse<null>> {
  return requestEnvelope<null>({
    url: '/logout',
    method: 'post'
  });
}

// 获取验证码（免登录接口，不携带 token）
export function getCodeImg(username: string, type: string): Promise<ApiResponse<CaptchaData>> {
  return requestEnvelope<CaptchaData>({
    url: '/captchaImage',
    isToken: false,
    method: 'get',
    params: { username, type },
    timeout: 20000
  });
}
