<!-- 密码重置页（未登录可访问）：无 token 时为「请求重置链接」（从登录弹窗进入会带入已填邮箱），带 token 时加载即校验并展示「设置新密码」；重置成功会作废令牌并下线该账号全部旧会话 -->
<template>
  <div class="reset-page">
    <div class="reset-card">
      <h1 class="card-title">重置密码</h1>

      <!-- 请求重置链接 / 已发送 -->
      <template v-if="phase === 'request' || phase === 'mail-sent'">
        <template v-if="phase === 'request'">
          <p class="card-desc">输入账号绑定的邮箱，我们会发送一封含重置链接的邮件，链接 30 分钟内有效。</p>
          <form class="reset-form" novalidate @submit.prevent="handleRequest">
            <label class="form-row">
              <span class="form-label">邮箱</span>
              <input v-model.trim="requestEmail" class="form-input" type="email" maxlength="50" placeholder="请输入注册邮箱" />
            </label>
            <button class="btn primary" type="submit" :disabled="sending">{{ sending ? '发送中…' : '发送重置邮件' }}</button>
          </form>
        </template>
        <div v-else class="result-block">
          <p class="result-text">如果该邮箱已注册，重置邮件已发送，请查收（若未收到请注意垃圾邮件箱）。</p>
          <button class="btn primary" type="button" :disabled="sending || resendCooldown > 0" @click="handleRequest">
            {{ resendCooldown > 0 ? `${resendCooldown}s 后可重新发送` : '重新发送' }}
          </button>
        </div>
      </template>

      <!-- 链接校验中 -->
      <p v-else-if="phase === 'verify'" class="card-desc">正在校验重置链接…</p>

      <!-- 链接无效 -->
      <div v-else-if="phase === 'invalid'" class="result-block">
        <p class="result-text">重置链接无效或已过期。链接 30 分钟内有效且仅可使用一次，请重新申请。</p>
        <button class="btn primary" type="button" @click="phase = 'request'">重新申请</button>
      </div>

      <!-- 设置新密码 -->
      <template v-else-if="phase === 'form'">
        <p class="card-desc">为账号设置新密码，提交后该账号的所有登录状态将失效，需用新密码重新登录。</p>
        <form class="reset-form" novalidate @submit.prevent="handleReset">
          <label class="form-row">
            <span class="form-label">新密码</span>
            <input v-model="newPwd" class="form-input" type="password" maxlength="20" placeholder="6-20 位，至少两类字符" />
          </label>
          <label class="form-row">
            <span class="form-label">确认新密码</span>
            <input v-model="confirmPwd" class="form-input" type="password" maxlength="20" placeholder="再次输入新密码" />
          </label>
          <div class="form-hint">
            <span v-for="line in passwordHintLines" :key="line">{{ line }}</span>
          </div>
          <button class="btn primary" type="submit" :disabled="submitting">{{ submitting ? '提交中…' : '确认重置' }}</button>
        </form>
      </template>

      <!-- 重置成功 -->
      <div v-else class="result-block">
        <p class="result-text">密码重置成功，请使用新密码登录。</p>
        <button class="btn primary" type="button" @click="goLogin">去登录</button>
      </div>

      <div class="card-footer">
        <NuxtLink to="/" class="footer-link">返回首页</NuxtLink>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { EMAIL_RE } from '@nest-article/utils'

useSeoMeta({
  title: `重置密码 - ${SITE_NAME}`
})

// 密码规则与注册同源，按中文逗号拆成多行展示，避免重置页与注册弹窗文案漂移
const passwordHintLines = PASSWORD_HINT.split('，')

type Phase = 'request' | 'mail-sent' | 'verify' | 'invalid' | 'form' | 'done'

const route = useRoute()
const { sendResetPasswordEmail, verifyResetToken, resetPassword, clearLocalAuth } = useUser()
const { openLogin } = useAuthModal()

// 登录弹窗点「忘记密码」时通过 Nuxt 共享状态把已填邮箱带过来（不放进 URL，避免邮箱进地址栏/访问日志）
const pendingResetEmail = useState<string>('reset-email', () => '')

// 重置链接把令牌放在 #token（哈希不会发往服务端）
const resolveToken = () => {
  const rawHash = route.hash.startsWith('#') ? route.hash.slice(1) : route.hash
  return new URLSearchParams(rawHash).get('token') || ''
}

const token = ref(resolveToken())
const phase = ref<Phase>(token.value ? 'verify' : 'request')
const requestEmail = ref('')

// 预填只在共享状态有值时发生，读完即清：后续再进重置页不带上旧邮箱。
// 用 watch 而不是只在创建时读一次——用户可能正停在本页（如点了头部「登录」打开弹窗），
// 此时是同路由跳转、页面不会重建，一次性读取会漏掉预填，旧邮箱还会残留到下次进本页
const applyPendingEmail = (email: string) => {
  if (!email) {
    return
  }
  requestEmail.value = email
  pendingResetEmail.value = ''
  // 「已发送 / 链接无效」态下换邮箱重新申请：回到请求表单
  if (phase.value === 'mail-sent' || phase.value === 'invalid') {
    phase.value = 'request'
  }
}
watch(pendingResetEmail, applyPendingEmail, { immediate: true })

if (import.meta.client && token.value) {
  // 令牌已读入内存，立即从地址栏移除，避免截屏、复制或后续跳转经 Referer 带出
  history.replaceState(history.state, '', route.path)
}

// 带令牌进入时先只读校验（不消费），无效直接给「重新申请」入口
onMounted(async () => {
  if (!token.value) return
  try {
    await verifyResetToken(token.value)
    phase.value = 'form'
  } catch {
    phase.value = 'invalid'
  }
})

// ---------- 请求重置链接 ----------
const sending = ref(false)
const resendCooldown = ref(0)
let cooldownTimer: ReturnType<typeof setInterval> | null = null

const startCooldown = () => {
  if (cooldownTimer) clearInterval(cooldownTimer)
  resendCooldown.value = 60
  cooldownTimer = setInterval(() => {
    resendCooldown.value -= 1
    if (resendCooldown.value <= 0 && cooldownTimer) {
      clearInterval(cooldownTimer)
      cooldownTimer = null
    }
  }, 1000)
}

const handleRequest = async () => {
  if (!EMAIL_RE.test(requestEmail.value)) {
    return showToast('请输入正确的邮箱', 'error')
  }
  sending.value = true
  try {
    await sendResetPasswordEmail(requestEmail.value)
    phase.value = 'mail-sent'
    startCooldown()
  } catch (error: any) {
    showToast(error?.message || '发送失败，请稍后重试', 'error')
  } finally {
    sending.value = false
  }
}

// ---------- 设置新密码 ----------
const newPwd = ref('')
const confirmPwd = ref('')
const submitting = ref(false)

const handleReset = async () => {
  if (newPwd.value.length < 6) {
    return showToast('新密码至少 6 位', 'error')
  }
  if (newPwd.value.length > 20) {
    return showToast('新密码不能超过 20 位', 'error')
  }
  if (!isPasswordComplexEnough(newPwd.value)) {
    return showToast('新密码需包含数字、字母、特殊字符中的至少两类', 'error')
  }
  if (newPwd.value !== confirmPwd.value) {
    return showToast('两次输入的新密码不一致', 'error')
  }
  submitting.value = true
  try {
    await resetPassword({ token: token.value, newPassword: newPwd.value })
    // 后端已下线该账号全部会话；本地若残留登录态一并清掉
    if (getToken()) {
      clearLocalAuth()
    }
    phase.value = 'done'
    showToast('密码重置成功，请使用新密码登录', 'success')
  } catch (error: any) {
    // 400：令牌过期/已被使用，停止继续尝试，引导重新申请
    if (error?.code === 400) {
      phase.value = 'invalid'
    }
    showToast(error?.message || '重置失败，请稍后重试', 'error')
  } finally {
    submitting.value = false
  }
}

const goLogin = () => {
  navigateTo('/')
  openLogin()
}

onBeforeUnmount(() => {
  if (cooldownTimer) clearInterval(cooldownTimer)
})
</script>

<style lang="less" scoped>
.reset-page {
  display: flex;
  justify-content: center;
  padding: 48px 0 64px;
}

.reset-card {
  width: 100%;
  max-width: 420px;
  padding: 28px 32px 20px;
  background-color: var(--color-surface);
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-md);

  .card-title {
    margin: 0 0 12px;
    font-size: 20px;
    font-weight: 600;
    color: var(--color-text-1);
  }

  .card-desc {
    margin: 0 0 20px;
    font-size: 13px;
    line-height: 22px;
    color: var(--color-text-3);
  }
}

.reset-form {
  .form-row {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 14px;
  }

  .form-label {
    flex-shrink: 0;
    width: 84px;
    font-size: 13px;
    color: var(--color-text-2);
    text-align: right;
  }

  .form-input {
    flex: 1;
    padding: 9px 12px;
    border: 1px solid var(--color-border-light);
    border-radius: var(--radius-sm);
    background-color: var(--color-bg);
    font-size: 13px;
    color: var(--color-text-1);
    outline: none;
    transition: border-color 0.2s ease;

    &:focus {
      border-color: var(--color-primary);
      background-color: var(--color-surface);
    }
  }

  .form-hint {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0 0 16px 96px;
    font-size: 12px;
    line-height: 18px;
    color: var(--color-text-3);
  }

  .btn.primary {
    width: 100%;
  }
}

.result-block {
  .result-text {
    margin: 0 0 20px;
    font-size: 13px;
    line-height: 22px;
    color: var(--color-text-2);
  }

  .btn.primary {
    width: 100%;
  }
}

.card-footer {
  margin-top: 20px;
  padding-top: 14px;
  border-top: 1px solid var(--color-border-light);
  text-align: center;

  .footer-link {
    font-size: 13px;
    color: var(--color-text-3);
    text-decoration: none;

    &:hover {
      color: var(--color-primary);
    }
  }
}
</style>
