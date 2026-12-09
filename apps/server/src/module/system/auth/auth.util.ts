/**
 * 拼装密码重置邮件链接：令牌放在 URL fragment（#token=），不会随请求发往服务端，也不会进入访问日志
 */
export function buildResetPasswordLink(clientBaseUrl: string, token: string): string {
  return `${clientBaseUrl}/reset-password#token=${token}`;
}
