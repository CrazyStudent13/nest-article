<!-- 密码重置页（未登录可访问）：只接受邮件里的 #token 专属链接；无令牌（含直接输入路由）只提示「邮件链接 / 管理员」两个渠道，不提供邮箱输入 -->
<template>
  <div class="reset-page">
    <div class="reset-card">
      <h1 class="card-title">重置密码</h1>

      <!-- 无令牌：重置只能从邮件链接进入，不允许手动输入邮箱 -->
      <template v-if="!token">
        <p class="card-desc">重置密码只能通过邮件中的专属链接进行。请检查账号绑定邮箱（含垃圾邮件箱）里的重置邮件，直接点击其中链接。</p>
        <p class="card-desc">如果链接已过期、收不到邮件，或账号未绑定邮箱，请联系管理员处理。</p>
        <div class="result-block">
          <button class="btn primary" type="button" @click="goLogin">去登录</button>
        </div>
      </template>

      <!-- 链接校验中 -->
      <p v-else-if="phase === 'verify'" class="card-desc">正在校验重置链接…</p>

      <!-- 链接无效 -->
      <div v-else-if="phase === 'invalid'" class="result-block">
        <p class="result-text">重置链接无效或已过期。链接 30 分钟内有效且仅可使用一次；请回到邮件重新打开，或联系管理员获取新链接。</p>
        <button class="btn primary" type="button" @click="goLogin">去登录</button>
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
            <span>6-20 位</span>
            <span>需包含数字、字母、特殊字符中的至少两类</span>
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
useSeoMeta({
  title: `重置密码 - ${SITE_NAME}`
})

type Phase = 'verify' | 'invalid' | 'form' | 'done'

const route = useRoute()
const { verifyResetToken, resetPassword, clearLocalAuth } = useUser()
const { openLogin } = useAuthModal()

// 重置链接把令牌放在 #token（哈希不会发往服务端）
const resolveToken = () => {
  const rawHash = route.hash.startsWith('#') ? route.hash.slice(1) : route.hash
  return new URLSearchParams(rawHash).get('token') || ''
}

const token = ref(resolveToken())
const phase = ref<Phase>(token.value ? 'verify' : 'invalid')

if (import.meta.client && token.value) {
  // 令牌已读入内存，立即从地址栏移除，避免截屏、复制或后续跳转经 Referer 带出
  history.replaceState(history.state, '', route.path)
}

// 带令牌进入时先只读校验（不消费），无效提示回邮件重开或联系管理员
onMounted(async () => {
  if (!token.value) return
  try {
    await verifyResetToken(token.value)
    phase.value = 'form'
  } catch {
    phase.value = 'invalid'
  }
})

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
    // 400：令牌过期/已被使用，停止继续尝试，引导回邮件重开或联系管理员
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
