// 全站共享的登录/注册弹窗状态：任何组件一行代码即可唤起
export type AuthModalMode = 'login' | 'register'

export interface AuthModalOpenOptions {
  redirectTo?: string
}

// 仅接受以单斜杠开头的站内相对路径，防止开放重定向（如 //evil.com 或 https://...）
const sanitizeRedirect = (options?: AuthModalOpenOptions | Event) => {
  const target = options && 'redirectTo' in options ? options.redirectTo : undefined
  if (!target || !target.startsWith('/') || target.startsWith('//')) {
    return ''
  }
  return target
}

export const useAuthModal = () => {
  const isOpen = useState('auth-modal-open', () => false)
  const mode = useState<AuthModalMode>('auth-modal-mode', () => 'login')
  const redirectTo = useState<string>('auth-modal-redirect', () => '')

  const open = (next: AuthModalMode = 'login', options?: AuthModalOpenOptions | Event) => {
    mode.value = next
    redirectTo.value = sanitizeRedirect(options)
    isOpen.value = true
  }

  const openLogin = (options?: AuthModalOpenOptions | Event) => open('login', options)
  const openRegister = () => open('register')

  const consumeRedirect = () => {
    const target = redirectTo.value
    redirectTo.value = ''
    return target
  }

  const close = () => {
    isOpen.value = false
    redirectTo.value = ''
  }

  return { isOpen, mode, redirectTo, open, openLogin, openRegister, consumeRedirect, close }
}
