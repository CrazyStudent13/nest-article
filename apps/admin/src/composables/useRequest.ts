import { ApiError, classifyHttpError, DEFAULT_TIMEOUT_MS, UPLOAD_TIMEOUT_MS, type ApiResponse } from '@nest-article/shared';
import { isValidBlob, serializeQuery } from '@nest-article/utils';
import { saveAs } from 'file-saver';
import { ofetch, type FetchError, type FetchOptions } from 'ofetch';

import useUserStore from '@/store/modules/user';
import { getToken } from '@/utils/auth';
import cache from '@/utils/cache';
import errorCode from '@/utils/errorCode';

// ==================== 类型定义 ====================

/**
 * 信封请求的入参类型：ofetch 迁移后自持（不再依赖 axios 配置类型）
 * （isToken / repeatSubmit / showMsg 写在配置顶层，request 按顶层读取）
 */
export interface EnvelopeRequestConfig {
  url: string;
  method?: FetchOptions['method'];
  /** GET 查询参数：沿用 serializeQuery 序列化口径（与迁移前一致，不用 ofetch 内置 query） */
  params?: any;
  /** 请求体：普通对象走 JSON（ofetch 自动 stringify），FormData 原样透传由浏览器带 boundary */
  data?: any;
  headers?: Record<string, string>;
  /** 超时 ms，默认 DEFAULT_TIMEOUT_MS=10000（大文件上传等场景单独放宽） */
  timeout?: number;
  /** 取消信号（AbortController.signal）：abort 后请求静默失败，不弹提示（双端契约） */
  signal?: AbortSignal;
  responseType?: 'blob' | 'arraybuffer';
  /** 是否不携带 token（默认携带） */
  isToken?: boolean;
  /** 是否跳过防重复提交拦截（默认拦截） */
  repeatSubmit?: boolean;
  /** 业务错误是否弹提示（默认弹） */
  showMsg?: boolean;
}

type RequestConfig = EnvelopeRequestConfig;

interface SessionObj {
  url: string;
  data: string;
  time: number;
}

interface DownloadConfig {
  headers?: Record<string, string>;
  responseType?: 'blob' | 'arraybuffer';
  /** 超时 ms，默认 UPLOAD_TIMEOUT_MS=60000（导出/下载属长任务，不适用 JSON 接口的 10s 口径） */
  timeout?: number;
}

// 是否显示重新登录
export const isRelogin = { show: false };

// ==================== 工具函数 ====================

/**
 * 统一处理业务错误码
 * 信封错误码（HTTP 200 但 code 非 200）与 HTTP 错误（4xx/5xx 真实状态码）共用
 * data：信封附带数据（双端契约 ApiError.data，如 603 的 { stopTime, stopReason }），透传给调用方
 */
function processBizError(code: number, msg: string, showMessage: boolean, data: any = null): Promise<never> {
  switch (code) {
    case 401:
      if (!isRelogin.show) {
        isRelogin.show = true;
        ElMessageBox.confirm('登录状态已过期，您可以继续留在该页面，或者重新登录', '系统提示', {
          confirmButtonText: '重新登录',
          cancelButtonText: '取消',
          type: 'warning'
        })
          .then(() => {
            // 标记在登出完成后才复位，登出接口自身触发的 401 不会重复弹窗
            useUserStore()
              .logOut()
              .then(() => {
                isRelogin.show = false;
                window.location.href = '/index';
              });
          })
          .catch(() => {
            isRelogin.show = false;
          });
      }
      return Promise.reject(new ApiError(code, '无效的会话，或者会话已过期，请重新登录。', data));

    case 500:
      if (showMessage) {
        ElMessage({ message: msg, type: 'error' });
      }
      return Promise.reject(new ApiError(code, msg, data));

    case 601:
      if (showMessage) {
        ElMessage({ message: msg, type: 'warning' });
      }
      return Promise.reject(new ApiError(code, msg, data));

    default:
      if (showMessage) {
        ElNotification.error({ title: msg });
      }
      // reject 统一 ApiError 形状（双端契约，见 shared types/http.ts），调用方可按 error.code 分支
      return Promise.reject(new ApiError(code, msg, data));
  }
}

const BASE_API = (import.meta as any).env.VITE_APP_BASE_API as string;

// 二进制响应：成功与错误路径都不做信封解析（错误由 download() 自行还原提示）
const isBinary = (config: RequestConfig) => config.responseType === 'blob' || config.responseType === 'arraybuffer';

/**
 * 防重复提交用的请求体指纹。
 * JSON.stringify(FormData) 恒为 '{}'（FormData 无自有可枚举属性），直接用会让所有上传请求
 * 指纹相同而互相误拦；这里对 FormData 按「字段名 + 文件名/大小/类型」取值，
 * 普通对象仍走 JSON.stringify（与迁移前一致），无请求体归一为空串。
 */
function fingerprintBody(data: any): string {
  if (data instanceof FormData) {
    const parts: string[] = [];
    // FormDataEntryValue = File | string；append(Blob) 会被浏览器包成 File，故只需判 File
    data.forEach((value, key) => {
      if (value instanceof File) {
        parts.push(`${key}=file:${value.name}:${value.size}:${value.type}`);
      } else {
        parts.push(`${key}=${String(value)}`);
      }
    });
    return `formdata:${parts.join('|')}`;
  }
  return typeof data === 'object' && data !== null ? JSON.stringify(data) : String(data ?? '');
}

/**
 * 统一请求入口（ofetch 迁移版）：行为对齐原 axios 拦截器链——
 * token 注入 / GET 参数 serializeQuery 拼串 / 防重复提交（sessionStorage 1s 窗口）/
 * 响应原样返回（getInfo 扁平结构依赖此点）/ 信封 code!==200 与 HTTP 错误走 processBizError
 * 显式 retry: 0：管理端 POST 多为发布/审核/删除等非幂等操作，禁用 ofetch 默认的失败重试
 */
// 模块私有（不具名导出）：与迁移前一致不进 auto-imports 全局面，
// 对外经 default 与 useRequest().request 两个既有出口使用
async function request<T = any>(config: RequestConfig): Promise<T> {
  const showMessage = config.showMsg !== false;
  const method = (config.method || 'get').toUpperCase() as FetchOptions['method'];

  // 查询参数映射查询串（沿用 serializeQuery，移除末尾 & 与迁移前一致）
  // URL 拼接对齐 axios combineURLs 语义：base 去尾斜杠、url 补前导斜杠
  // （download() 等调用传不带斜杠的 url——'system/dict/type/export'，直接字符串拼接会拼成 /apisystem/...）
  // 不限方法：axios 时代仅 GET 在拦截器里手工拼串，非 GET 的 params 由 axios 自己拼进 URL；
  // ofetch 无等价行为（fetchOpts 不含 query），若这里只处理 GET，PUT/POST 的 params 会静默蒸发——
  // 已踩坑：updateAuthRole（PUT+params，服务端 @Query() 只认 query）因此 500、
  // importData（POST+params）的 updateSupport 恒为 undefined，「更新已存在用户」勾选失效
  let url = `${BASE_API.replace(/\/+$/, '')}/${(config.url || '').replace(/^\/+/, '')}`;
  if (config.params) {
    let query = serializeQuery(config.params);
    if (query.endsWith('&')) {
      query = query.slice(0, -1);
    }
    // url 已带查询串时用 & 续接（download() 之外的调用方可能自带 ?）
    url = `${url}${url.includes('?') ? '&' : '?'}${query}`;
  }

  // 是否携带 token / 是否防重复提交
  const skipToken = config.isToken === false;
  const skipRepeatSubmit = config.repeatSubmit === false;

  const headers: Record<string, string> = { ...config.headers };
  if (getToken() && !skipToken) {
    headers['Authorization'] = `Bearer ${getToken()}`; // 让每个请求携带自定义token 请根据实际情况自行修改
  }

  let body: any;
  if (config.data instanceof FormData) {
    body = config.data; // 不设 Content-Type，由浏览器自动 multipart/form-data; boundary=...
  } else if (config.data !== undefined) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json;charset=utf-8';
    body = config.data; // 普通对象由 ofetch 自动 JSON.stringify
  }

  if (!skipRepeatSubmit && (method === 'POST' || method === 'PUT')) {
    // 去重键用完整 url（含查询串）：同端点不同 params 属不同请求，不应互相拦截
    // （importData 的 updateSupport 这类差异只在 params 里）
    const requestObj: SessionObj = {
      url,
      data: fingerprintBody(config.data),
      time: Date.now()
    };

    const sessionObj = cache.session.getJSON('sessionObj') as SessionObj | null;

    if (sessionObj === undefined || sessionObj === null) {
      cache.session.setJSON('sessionObj', requestObj);
    } else {
      const s_url = sessionObj.url; // 请求地址
      const s_data = sessionObj.data; // 请求数据
      const s_time = sessionObj.time; // 请求时间
      const interval = 1000; // 间隔时间(ms)，小于此时间视为重复提交

      // 必须与「本次请求」的 url 比：写成 s_url === sessionObj.url 是自比较（恒真），
      // 会让 URL 完全不参与去重键，跨端点的请求互相误拦
      if (s_data === requestObj.data && requestObj.time - s_time < interval && s_url === requestObj.url) {
        const message = '数据正在处理，请勿重复提交';
        console.warn(`[${s_url}]: ${message}`);
        // 与双端契约一致：HTTP 层所有失败路径都抛 ApiError（调用方可按 error.code 分支）
        return Promise.reject(new ApiError(0, message));
      } else {
        cache.session.setJSON('sessionObj', requestObj);
      }
    }
  }

  // options 显式收宽为 FetchOptions（R=ResponseType 全集）：responseType 按调用动态取值，
  // 让 ofetch 泛型推断固定在宽类型上，返回值在函数出口统一收窄为 Promise<T>
  const fetchOpts: FetchOptions = {
    method,
    body,
    headers,
    signal: config.signal,
    timeout: config.timeout ?? DEFAULT_TIMEOUT_MS,
    retry: 0,
    responseType: config.responseType === 'arraybuffer' ? 'arrayBuffer' : config.responseType
  };

  return ofetch(url, fetchOpts).then(
    (res) => {
      // 二进制数据则直接返回
      if (isBinary(config)) {
        return res;
      }

      // 未设置状态码则默认成功状态（getInfo 扁平结构同样在此原样透出）
      const data = res as any;
      const code = data?.code || 200;
      if (code === 200) {
        return res;
      }

      const msg = errorCode[code as keyof typeof errorCode] || data?.msg || `系统接口${code}异常`;
      return processBizError(code, msg, showMessage, data?.data ?? null);
    },
    (error: FetchError<any>) => {
      console.error('Request error:', error);

      // 分类口径在 shared classifyHttpError（双端契约，见 types/http.ts 规则表）
      const classified = classifyHttpError(error);

      if (classified.kind === 'http') {
        // 后端返回真实 HTTP 状态码（4xx/5xx）时响应体仍是统一信封，按信封 code 走统一错误处理；
        // 二进制响应（文件下载）的错误由 download() 自行解析信封提示，避免双重提示
        if (isBinary(config)) {
          throw error;
        }
        // 文案链保持 admin 既有行为：errorCode 映射 → 信封 msg → 默认
        const errMsg =
          errorCode[classified.code as keyof typeof errorCode] || (error.data && error.data.msg) || `系统接口${classified.code}异常`;
        return processBizError(classified.code, errMsg, showMessage, classified.data);
      }

      if (classified.kind === 'aborted') {
        // 主动取消（signal）：静默失败不提示（双端契约）；类型与 client 对齐抛 ApiError
        throw new ApiError(classified.code, classified.msg);
      }

      // 网络层失败 / 超时：统一文案出自 shared（NETWORK_ERROR_MSG / TIMEOUT_ERROR_MSG）
      ElMessage({ message: classified.msg, type: 'error', duration: 5000 });
      throw new ApiError(classified.code, classified.msg);
    }
  ) as Promise<T>;
}

/**
 * 信封请求：JSON 响应原样返回（即 { code, msg, data } 信封本身），
 * api 层经此封装按信封契约收敛类型
 * （契约类型来自 @nest-article/shared 的 ApiResponse，与 client apiFetch 同源）。
 * 仅用于 JSON 信封端点；二进制下载走 download()。
 */
export function requestEnvelope<T = unknown>(config: EnvelopeRequestConfig): Promise<ApiResponse<T>> {
  return request(config) as unknown as Promise<ApiResponse<T>>;
}

// 通用下载方法
export function download(url: string, params: any, filename: string, config?: DownloadConfig) {
  const downloadLoadingInstance = ElLoading.service({ text: '正在下载数据，请稍候', background: 'rgba(0, 0, 0, 0.7)' });

  return request<Blob>({
    url,
    method: 'post',
    // 与迁移前 transformRequest + x-www-form-urlencoded 等价：直接以序列化串作请求体
    data: serializeQuery(params),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    responseType: 'blob',
    // 导出/下载属长任务，默认放宽到上传口径（此前落 10s，大数据量导出会在传输中被掐）
    timeout: UPLOAD_TIMEOUT_MS,
    ...config
  })
    .then(async (data: any) => {
      const isBlob = isValidBlob(data);
      if (isBlob) {
        const blob = new Blob([data]);
        saveAs(blob, filename);
      } else {
        const resText = await data.text();
        const rspObj = JSON.parse(resText);
        const errMsg = errorCode[rspObj.code as keyof typeof errorCode] || rspObj.msg || `系统接口${rspObj.code}异常`;
        ElMessage.error(errMsg);
      }
      downloadLoadingInstance.close();
    })
    .catch(async (r: FetchError<any>) => {
      console.error(r);
      // 网络失败/超时/主动取消：请求层已按契约提示（取消为静默），这里不再弹第二次，
      // 否则「下载文件出现错误」会盖掉真实的超时/网络文案
      if (r instanceof ApiError) {
        downloadLoadingInstance.close();
        return;
      }
      // 错误响应体可能被 responseType 包成 Blob，解析信封还原具体错误信息
      let errMsg = '下载文件出现错误，请联系管理员！';
      try {
        let payload: any = r?.data ?? (r?.response as any)?._data;
        if (payload instanceof Blob) {
          payload = JSON.parse(await payload.text());
        }
        if (payload?.code && payload.code !== 200) {
          errMsg = errorCode[payload.code as keyof typeof errorCode] || payload.msg || errMsg;
        }
      } catch {
        // 解析失败保留默认提示
      }
      ElMessage.error(errMsg);
      downloadLoadingInstance.close();
    });
}

/**
 * HTTP 请求 Composable
 * @example
 * const { request, download } = useRequest()
 */
export function useRequest() {
  return {
    request,
    download
  };
}

export default request;
