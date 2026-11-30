import request, { requestEnvelope } from '@/composables/useRequest';

import type { ApiResponse } from '@nest-acticle/shared';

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
    headers: {
      isToken: false
    },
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

// 获取验证码
export function getCodeImg(username: string, type: string): Promise<ApiResponse<CaptchaData>> {
  return requestEnvelope<CaptchaData>({
    url: '/captchaImage',
    headers: {
      isToken: false
    },
    method: 'get',
    params: { username, type },
    timeout: 20000
  });
}
