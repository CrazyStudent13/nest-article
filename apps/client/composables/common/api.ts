// 后端统一请求封装：拼 apiBase、携带 token、解析 { code, msg, data } 信封
// 页面级数据请求仍走 useFetch（可 SSR），此处供事件触发的交互型请求（登录等）使用
// 后端约定：错误协议已迁移——业务异常抛真实 HTTP 状态码，由 AllExceptionsFilter 统一出 { code, msg, data } 信封
// （信封 code 为业务码，多数与 HTTP 状态一致，专属业务码可与之不同，如 602 账号已存在归 HTTP 500，前端以信封 code 为准）
// 信封契约类型与统一错误类来自 @nest-article/shared（server ResultData 的镜像）；
// ApiError 本体在 shared（双端唯一权威定义），此处 re-export 保持既有 import 路径不变
import { ApiError, classifyHttpError, DEFAULT_TIMEOUT_MS, USER_RESTRICTED_CODE, type ApiResponse } from '@nest-article/shared'

export { ApiError }

// 401 统一出口：token 缺失/失效时清空本地登录态并弹登录框（原先 401 只抛错，各页 catch 行为不一）
// 克制原则（防循环/防重复弹）：
// - 登录/退出接口自身的 401 不处理：登录失败弹框会叠在打开的登录框上，退出接口的 401 再弹登录框属循环体验
// - 弹窗已打开时只清态不重复弹：一次导航内并发多个 401 请求只弹一次
const handleUnauthorized = (url: string) => {
  if (url.startsWith('/api/login') || url.startsWith('/api/logout')) {
    return
  }
  useUser().clearLocalAuth()
  const { isOpen, openLogin } = useAuthModal()
  if (!isOpen.value) {
    openLogin()
  }
}

export const apiFetch = async <T = any>(url: string, opts: Record<string, any> = {}): Promise<ApiResponse<T>> => {
  const config = useRuntimeConfig()
  // silent401：静默恢复登录态等后台调用用——401 只抛错不弹登录框不清态，
  // 由调用方兜底（公开页保持游客态继续渲染，需要登录的页面由 auth middleware 拦）
  // anonymous：以游客身份发请求（不带 Authorization）——guest/list 类端点对「本人」会放宽
  // 可见性（额外返回已下架文章），「模拟读者所见」的调用（如发文预览作者卡）必须匿名，
  // 才能与匿名渲染的基准（详情页 AuthorCard 的 useFetch）口径一致
  const { silent401, anonymous, ...fetchOpts } = opts
  let body: ApiResponse<T>
  try {
    body = await $fetch<ApiResponse<T>>(`${config.public.apiBase}${url}`, {
      ...fetchOpts,
      // 双端契约（shared types/http.ts 规则表）：retry:0 禁用 ofetch 默认失败重试
      // （登录/评论/点赞均为非幂等 POST，静默重发有重复副作用风险，对齐 admin）；
      // 默认超时堵住无限等待（ofetch 默认不限时），上传等长任务由调用方显式放宽
      retry: 0,
      timeout: (fetchOpts.timeout as number | undefined) ?? DEFAULT_TIMEOUT_MS,
      headers: {
        ...(anonymous ? {} : { Authorization: `Bearer ${getToken() || ''}` }),
        ...(fetchOpts.headers || {})
      }
    })
  } catch (error: any) {
    // 分类口径在 shared classifyHttpError（非 2xx 信封 / 网络失败 / 超时 / 主动取消）；
    // 业务异常走真实 HTTP 状态码（如撞号 602 → HTTP 500），信封业务码从响应体取回；
    // 归一后的 code===401 同时覆盖 HTTP 401 与信封 401 两种形态，统一走 401 出口
    const { code, msg, data } = classifyHttpError(error)
    if (code === 401 && !silent401) {
      handleUnauthorized(url)
    }
    // 604 发言受限：服务端信封带最新生效处罚（类型/原因/到期时间），立即同步前端状态供页面展示受限提示
    if (code === USER_RESTRICTED_CODE && data && typeof data === 'object' && (data as any).restriction) {
      useUser().setActiveRestriction((data as any).restriction)
    }
    throw new ApiError(code, msg, data)
  }
  // HTTP 200 但信封 code 非 200：业务码原样透出
  if (body.code !== 200) {
    if (body.code === 401 && !silent401) {
      handleUnauthorized(url)
    }
    throw new ApiError(body.code, body.msg || '请求失败', body.data ?? null)
  }
  return body
}
