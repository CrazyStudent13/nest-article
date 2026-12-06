/**
 * 双端统一 HTTP 契约
 *
 * 处理规则（client apiFetch 与 admin request 按本表实现，改口径必须两端同步）：
 * | 场景                     | 判定                            | 行为                                        |
 * |--------------------------|---------------------------------|---------------------------------------------|
 * | HTTP 非 2xx + 信封体      | code = data.code ?? status      | 401 → 登录流程；其余抛 ApiError               |
 * | HTTP 非 2xx + 非信封体    | code = status                   | 同上（msg 走文案映射或默认）                    |
 * | HTTP 200 + code !== 200  | code = body.code                | 同上                                        |
 * | 网络层失败                | 无响应                           | ApiError(code=0, 「后端接口连接异常」)          |
 * | 超时                     | AbortSignal 触发                 | ApiError(code=0, 「系统接口请求超时」)          |
 * | 主动取消（signal）        | abort                           | 静默抛出，两端都不提示                        |
 *
 * 端差异（有意保留，不属于本契约）：
 * - 401 的 UX：client 弹登录框，admin 弹「重新登录」确认框
 * - 提示哲学：admin 层内 toast（showMsg 可关），client throw-only 由调用方自理
 *
 * 已知限制：ofetch 1.5.1 传入外部 signal 时不创建内部 timeout 控制器——signal 与 timeout 同传时
 * 默认超时失效，组合场景须自行合并两个 signal（如 AbortSignal.any）；当前双端无组合调用方
 */

/**
 * 统一业务错误：双端 HTTP 层所有失败路径（非 2xx、信封 code!==200、网络/超时）的抛出物。
 * message 为可直接提示的 msg，code 为信封业务码（网络/超时类为 0），data 为信封附带数据
 * （如账号停用 603 携带 { stopTime, stopReason } 供登录弹窗渲染），调用方按 error.code 读取即可，不必 instanceof
 */
export class ApiError extends Error {
  readonly code: number

  readonly data: any

  constructor(code: number, message: string, data: any = null) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.data = data
  }
}

/** HTTP 层失败分类：http=有响应（信封或状态码），其余无响应 */
export type HttpErrorKind = 'http' | 'network' | 'timeout' | 'aborted'

export interface ClassifiedHttpError {
  kind: HttpErrorKind
  /** 信封业务码或 HTTP 状态码；非业务类（网络/超时/取消）为 0 */
  code: number
  /** 可直接提示的文案：信封 msg 或 error.message；网络/超时为统一文案常量 */
  msg: string
  /** 信封附带 data（仅 http 分类），如 603 的 { stopTime, stopReason } */
  data: any
}

/** 请求默认超时（JSON 接口口径，双端一致）；上传等长任务单独放宽 */
export const DEFAULT_TIMEOUT_MS = 10000

export const UPLOAD_TIMEOUT_MS = 60000

/** 非业务错误的统一文案（双端共用同一字符串，出自本文件不许另写） */
export const NETWORK_ERROR_MSG = '后端接口连接异常'

export const TIMEOUT_ERROR_MSG = '系统接口请求超时'

/**
 * fetch 层错误（ofetch FetchError 或原生 Error）→ 统一分类。
 * 判定口径（改动须两端同步，见文件头规则表）：
 * - 有响应（response/status/statusCode 任一存在）：kind='http'，code = data.code ?? status ?? statusCode（空值退 status，再退 500）
 * - 无响应按原始错误名分：DOMException TimeoutError（AbortSignal.timeout 超时）→ 'timeout'；
 *   AbortError（调用方主动 signal.abort）→ 'aborted'；message 含 timeout 兜底归 'timeout'；其余 → 'network'
 * msg 链对齐 client 现状：data.msg || error.message || '请求失败'（admin 的 errorCode 映射在其 wrapper 内另行优先）
 */
export function classifyHttpError(error: any): ClassifiedHttpError {
  if (error?.response || error?.status || error?.statusCode) {
    const body = error?.data ?? null
    const status = Number(error?.status ?? error?.statusCode) || 0
    const code = Number(body?.code ?? status) || status || 500
    return { kind: 'http', code, msg: String(body?.msg || error?.message || '请求失败'), data: body?.data ?? null }
  }
  const rawName = String(error?.name || '')
  const causeName = String(error?.cause?.name || '')
  // 超时优先判定：AbortSignal.timeout 的原始错误名是 TimeoutError（ofetch 包装后 error.name='FetchError'，
  // 原始名保留在 cause.name——两个名字都要查，只查 error.name 会把主动取消误判成网络错误）
  if (rawName === 'TimeoutError' || causeName === 'TimeoutError' || /timeout/i.test(error?.message || '')) {
    return { kind: 'timeout', code: 0, msg: TIMEOUT_ERROR_MSG, data: null }
  }
  if (rawName === 'AbortError' || causeName === 'AbortError') {
    return { kind: 'aborted', code: 0, msg: '请求已取消', data: null }
  }
  return { kind: 'network', code: 0, msg: NETWORK_ERROR_MSG, data: null }
}
