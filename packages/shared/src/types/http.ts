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
