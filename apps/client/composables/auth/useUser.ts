// 用户登录态：token 存 cookie，用户信息存全局 state（刷新页面后靠 getInfo 恢复）
import { UPLOAD_TIMEOUT_MS } from '@nest-article/shared'
import type { ActiveUserRestriction } from '@nest-article/shared'

export interface AuthUser {
  userId: number
  userName: string
  nickName: string
  email: string
  avatar: string
  sex?: string
  createTime?: string
  signature?: string
  /** 角色 key 列表（登录时快照，如 admin / editor / member）：内容管理角色判定用，口径同服务端 isContentManager */
  roles?: string[]
  /** 当前生效的禁评/禁言（/getInfo 实时查询返回；null 表示无处罚。到期后本地按 endTime 自动忽略） */
  restriction?: ActiveUserRestriction | null
}

export interface CaptchaInfo {
  captchaEnabled: boolean
  img: string
  uuid: string
  /** 接口请求失败标记：区分「后端确认无需验证码」与「获取验证码异常」，供登录弹窗保留重试入口 */
  failed?: boolean
}

export interface RegisterConfig {
  emailRegisterEnabled: boolean
}

export interface RegisterPayload {
  username: string
  password: string
  email?: string
  emailCode?: string
  code?: string
  uuid?: string
}

export const useUser = () => {
  const user = useState<AuthUser | null>('auth-user', () => null)
  const isLoggedIn = computed(() => !!user.value)

  // 登录：成功后写入 token 并拉取用户信息
  // username 字段按后端 LoginDto 命名，值传邮箱（后端暂按 userName 查询，邮箱直登待后端放开）
  const login = async (payload: { username: string; password: string; code?: string; uuid?: string }) => {
    const res = await apiFetch<{ token: string }>('/api/login', { method: 'POST', body: payload })
    setToken(res.data?.token)
    await fetchUserInfo()
    return res
  }

  // 注册：后端开启邮箱验证码时须带 email + emailCode，否则须带图片验证码 code + uuid
  // 成功后无 data，由调用方引导用户登录；后端 nickName 默认取账号本身
  const register = async (payload: RegisterPayload) => {
    return await apiFetch('/api/register', { method: 'POST', body: payload })
  }

  // 注册页配置：决定注册用邮箱验证码还是图片验证码
  const fetchRegisterConfig = async (): Promise<RegisterConfig> => {
    try {
      const res = await apiFetch<RegisterConfig>('/api/register/config')
      return res.data ?? { emailRegisterEnabled: false }
    } catch {
      return { emailRegisterEnabled: false }
    }
  }

  // 发送注册邮箱验证码（后端有 60 秒冷却与每小时上限）
  const sendRegisterEmailCode = async (email: string) => {
    await apiFetch('/api/register/emailCode', { method: 'POST', body: { email } })
  }

  // 当前登录用户信息（token 失效时清空登录态）
  const fetchUserInfo = async () => {
    try {
      // silent401：会话过期时安静退回游客态（清 token 由下方 catch 兜底），
      // 不弹登录框——公开页继续以游客渲染，需要登录的页面由 auth middleware 拦
      const res = await apiFetch('/api/getInfo', { silent401: true })
      // getInfo 的 user 在顶层而非 data 里；响应带密码散列，只保留展示需要的字段。
      // roles 是登录时快照的角色 key 列表（顶层字段，不随 user 下发），会员/管理角色的发布链路据此区分
      const raw: any = (res as any).user
      const roleList: any[] = Array.isArray((res as any).roles) ? (res as any).roles : []
      const restriction: ActiveUserRestriction | null = (res as any).restriction ?? null
      user.value = raw
        ? {
            userId: raw.userId,
            userName: raw.userName,
            nickName: raw.nickName,
            email: raw.email,
            avatar: raw.avatar,
            sex: raw.sex,
            createTime: raw.createTime,
            signature: raw.signature,
            roles: roleList.map((item) => (typeof item === 'string' ? item : item?.roleKey)).filter(Boolean),
            restriction
          }
        : null
    } catch (error) {
      clearToken()
      user.value = null
      useNotify().resetUnread()
      throw error
    }
  }

  // 有 token 无用户时静默恢复登录态：头部/文章详情页的组件级恢复与 auth middleware 守卫共用
  // 失败静默不外抛（fetchUserInfo 内部已清空本地态），调用方按各自场景兜底
  const ensureUserRestored = async () => {
    if (getToken() && !user.value) {
      try {
        await fetchUserInfo()
      } catch {
        // 与原头部/详情页的 .catch(() => {}) 行为一致：恢复失败不阻塞渲染
      }
    }
  }

  // 仅清本地登录态（不请求后端）：供 apiFetch 的 401 统一出口使用
  // （logout 会请求 /api/logout，token 已失效时反而再吃一个 401）
  const clearLocalAuth = () => {
    clearToken()
    user.value = null
    useNotify().resetUnread()
  }

  // 发言处罚状态同步：604 错误信封带最新 restriction，或客户端刷新时直接更新，无需重新登录
  const setActiveRestriction = (restriction: ActiveUserRestriction | null) => {
    if (user.value) {
      user.value = { ...user.value, restriction: restriction ?? null }
    }
  }

  // 验证码：登录场景按账号失败次数动态判断（3 次后返回 captchaEnabled: true）；
  // 注册场景传 type='register' 无条件生成图片验证码
  const fetchCaptcha = async (username: string, type?: 'register'): Promise<CaptchaInfo> => {
    try {
      const res = await apiFetch<CaptchaInfo>('/api/captchaImage', {
        query: type ? { username, type } : { username }
      })
      return res.data ?? { captchaEnabled: false, img: '', uuid: '' }
    } catch {
      // 显式透出 failed 标记，避免调用方将网络异常误判为「无需验证码」而隐藏重试占位
      return { captchaEnabled: false, img: '', uuid: '', failed: true }
    }
  }

  // 退出：无论接口结果如何都清空本地登录态与通知未读数
  const logout = async () => {
    try {
      await apiFetch('/api/logout', { method: 'POST' })
    } catch {
      // 接口失败不阻塞本地退出
    }
    clearToken()
    user.value = null
    useNotify().resetUnread()
  }

  // 修改个人资料：昵称/性别/个性签名，成功后同步本地 state（头部昵称即时更新）；邮箱仅展示，不开放修改
  const updateProfile = async (payload: { nickName?: string; sex?: string; signature?: string }) => {
    await apiFetch('/api/system/user/profile', { method: 'PUT', body: payload })
    if (user.value) {
      user.value = { ...user.value, ...payload }
    }
  }

  // 上传头像：form-data 字段名固定为 avatarfile，返回后端生成的相对路径并同步本地 state
  const updateAvatar = async (file: File) => {
    const form = new FormData()
    form.append('avatarfile', file)
    const res = await apiFetch<{ imgUrl: string }>('/api/system/user/profile/avatar', {
      method: 'POST',
      body: form,
      timeout: UPLOAD_TIMEOUT_MS
    })
    const imgUrl = res.data?.imgUrl || ''
    if (user.value && imgUrl) {
      user.value = { ...user.value, avatar: imgUrl }
    }
    return imgUrl
  }

  // 忘记密码：向注册邮箱发送一次性重置链接（后端对未注册邮箱同样返回成功文案，防账号枚举）
  const sendResetPasswordEmail = async (email: string) => {
    await apiFetch('/api/forgotPassword', { method: 'POST', body: { email } })
  }

  // 校验重置令牌（改密页加载时预校验，只读不消费）；令牌放请求体，避免出现在 URL/日志
  const verifyResetToken = async (token: string) => {
    await apiFetch('/api/resetPassword/verify', { method: 'POST', body: { token } })
  }

  // 提交新密码：令牌一次性，成功后该账号全部旧会话失效，需用新密码重新登录
  const resetPassword = async (payload: { token: string; newPassword: string }) => {
    await apiFetch('/api/resetPassword', { method: 'POST', body: payload })
  }

  // 他人空间公开资料（guest 免登录，昵称/头像/个性签名/账号状态，与文章列表携带的 userInfo 同口径）；
  // status='1' 表示账号已停用，供空间页展示对外可见的停用标识；用户不存在/已删除返回 null，调用方降级占位展示
  const fetchGuestProfile = async (
    userId: number
  ): Promise<{ userId: number; nickName: string; avatar?: string | null; signature?: string | null; status?: string } | null> => {
    const res = await apiFetch<{ userId: number; nickName: string; avatar?: string | null; signature?: string | null; status?: string }>(
      '/api/system/user/guest/profile',
      { query: { id: userId } }
    )
    return res.data ?? null
  }

  return {
    user,
    isLoggedIn,
    login,
    register,
    fetchRegisterConfig,
    sendRegisterEmailCode,
    fetchUserInfo,
    ensureUserRestored,
    clearLocalAuth,
    setActiveRestriction,
    fetchCaptcha,
    logout,
    updateProfile,
    updateAvatar,
    sendResetPasswordEmail,
    verifyResetToken,
    resetPassword,
    fetchGuestProfile
  }
}
