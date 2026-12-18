<!-- 个人设置页：左侧菜单切换四面板——个人资料（昵称/性别/签名可改，邮箱仅展示不可改+头像 1:1 裁剪上传）、隐私设置（个人空间各模块公开范围，服务端持久化）、账号设置（邮箱重置密码，注销按钮占位未开放）、通用设置（浅色/深色/跟随系统，仅存当前浏览器）；未登录弹登录框并回首页 -->
<template>
  <div class="settings-page">
    <div class="settings-card">
      <!-- 左侧：返回链接 + 菜单（与内容同一块面板） -->
      <aside class="side-column">
        <NuxtLink to="/user/space" class="back-link">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
            <path d="M15.54 3.46 7.8 11.2a.6.6 0 0 0 0 .85l7.74 7.74 1.13-1.13-7.31-7.31 7.3-7.31-1.12-1.13z" />
          </svg>
          返回个人主页
        </NuxtLink>
        <nav class="side-menu">
          <button
            v-for="item in menus"
            :key="item.key"
            class="menu-item"
            :class="{ active: activeMenu === item.key }"
            type="button"
            @click="activeMenu = item.key"
          >
            <span class="menu-icon" v-html="item.icon" />
            <span>{{ item.label }}</span>
          </button>
        </nav>
      </aside>

      <!-- 右侧内容 -->
      <section class="content-panel">
        <!-- 个人资料 -->
        <template v-if="activeMenu === 'profile'">
          <h1 class="panel-title">个人资料</h1>
          <div class="panel-body profile-layout">
            <form class="settings-form" @submit.prevent="handleSaveProfile">
              <label class="form-row">
                <span class="form-label">昵称</span>
                <input v-model="editForm.nickName" class="form-input" type="text" maxlength="30" placeholder="请输入昵称" />
              </label>
              <label class="form-row">
                <span class="form-label">邮箱</span>
                <input :value="editForm.email" class="form-input" type="email" placeholder="未绑定邮箱" disabled />
              </label>
              <label class="form-row">
                <span class="form-label">性别</span>
                <!-- 选项走数据字典 sys_user_sex（0男 1女 2未知），未选过时占位 -->
                <CommonSelect
                  v-model="editForm.sex"
                  class="form-select"
                  :options="sexSelectOptions"
                  placeholder="请选择"
                  :disabled="!sexSelectOptions.length"
                />
              </label>
              <label class="form-row">
                <span class="form-label">签名</span>
                <div class="sig-wrap">
                  <input v-model="editForm.signature" class="form-input" type="text" maxlength="50" placeholder="介绍一下自己" />
                  <span class="sig-count" :class="{ 'sig-count--max': editForm.signature.length >= 50 }">{{ editForm.signature.length }}/50</span>
                </div>
              </label>
              <div class="form-actions">
                <button class="btn primary" type="submit" :disabled="saving">{{ saving ? '保存中…' : '保存' }}</button>
              </div>
            </form>

            <!-- 右侧头像（参考掘金：表单在左，头像在右） -->
            <div class="avatar-side">
              <button class="avatar-btn" type="button" :disabled="avatarUploading" :title="avatarUploading ? '上传中…' : '点击上传头像'" @click="fileInput?.click()">
                <img v-if="avatarUrl" class="avatar" :src="avatarUrl" alt="头像" />
                <span v-else class="avatar avatar-fallback">{{ avatarFallback }}</span>
              </button>
              <input ref="fileInput" class="avatar-input" type="file" accept="image/*" @change="handleAvatarChange" />
              <span class="avatar-label">{{ avatarUploading ? '上传中…' : '上传头像' }}</span>
              <span class="avatar-hint">格式：支持 JPG、PNG、JPEG</span>
              <span class="avatar-hint">大小：5M 以内</span>
            </div>
          </div>
        </template>

        <!-- 隐私设置：主区域只放可开关模块，固定公开/不公开项收在底部说明区，避免与可设置项抢层级 -->
        <template v-else-if="activeMenu === 'privacy'">
          <h1 class="panel-title">隐私设置</h1>
          <div class="panel-body">
            <h2 class="section-title">个人空间展示</h2>
            <p class="section-desc">以下模块默认所有人可见，可按需设为仅自己可见；关闭后访客看不到对应标签页，切换后即时保存。</p>

            <div v-if="privacyLoading && !privacyLoaded" class="privacy-status">正在读取隐私设置…</div>
            <div v-else-if="privacyError && !privacyLoaded" class="privacy-status is-error">
              <span>{{ privacyError }}</span>
              <button class="privacy-retry" type="button" @click="loadPrivacy()">重试</button>
            </div>
            <div v-else class="privacy-list">
              <div v-for="opt in SPACE_PRIVACY_OPTIONS" :key="opt.key" class="privacy-item">
                <div class="privacy-item-info">
                  <span class="privacy-item-label">{{ opt.label }}</span>
                  <span class="privacy-item-desc">{{ opt.desc }}</span>
                </div>
                <div class="privacy-toggle">
                  <span class="privacy-state" :class="{ 'is-private': !privacySettings[opt.key] }">
                    {{ privacySettings[opt.key] ? '所有人可见' : '仅自己可见' }}
                  </span>
                  <button
                    class="privacy-switch"
                    :class="{ on: privacySettings[opt.key] }"
                    type="button"
                    role="switch"
                    :aria-checked="privacySettings[opt.key]"
                    :aria-label="`${opt.label}是否对外公开`"
                    :disabled="privacySaving || !privacyLoaded"
                    @click="togglePrivacy(opt)"
                  >
                    <span class="switch-thumb" />
                  </button>
                </div>
              </div>
            </div>

            <!-- 固定规则：不可配置项收到底部弱化展示；与上方列表共用最后一行底边框作唯一分隔线，标题与「个人空间展示」同级 -->
            <div class="privacy-fixed">
              <h2 class="section-title privacy-fixed-title">固定规则</h2>
              <div class="privacy-fixed-grid">
                <span class="privacy-fixed-tag is-public">始终公开</span>
                <span class="privacy-fixed-text">文章、专栏：访客始终可见，无需设置</span>
                <span class="privacy-fixed-tag is-private">始终不公开</span>
                <span class="privacy-fixed-text">邮箱：仅本人可见，不会展示给其他访客</span>
              </div>
            </div>
          </div>
        </template>

        <!-- 账号设置 -->
        <template v-else-if="activeMenu === 'account'">
          <h1 class="panel-title">账号设置</h1>
          <div class="panel-body">
            <div class="setting-row">
              <div class="row-info">
                <span class="row-label">重置密码</span>
                <span class="row-desc">
                  {{ maskedEmail ? `重置链接将发送至 ${maskedEmail}` : '账号未绑定邮箱，请联系管理员重置密码' }}
                </span>
              </div>
              <button
                class="row-action"
                type="button"
                :disabled="!emailBound || resetSending || resetCooldown > 0"
                @click="handleSendResetEmail"
              >
                {{ resetSending ? '发送中…' : resetCooldown > 0 ? `${resetCooldown}s 后重试` : '发送重置邮件' }}
              </button>
            </div>

            <div class="setting-row">
              <div class="row-info">
                <span class="row-label">账号注销</span>
                <!-- 与隐私政策「如需注销账号，请联系站长处理」同一口径：自助注销未开放，直接给出站务邮箱（桌面端设置页没有页脚，不能只写「见页脚」） -->
                <span class="row-desc">暂未开放自助注销，如需注销账号请发邮件至 {{ SITE_EMAIL }} 联系站长</span>
              </div>
              <button class="row-action" type="button" disabled title="暂未开放，如需注销请联系站长">注销</button>
            </div>
          </div>
        </template>

        <!-- 通用设置 -->
        <template v-else>
          <h1 class="panel-title">通用设置</h1>
          <div class="panel-body">
            <h2 class="section-title">页面设置</h2>
            <p class="section-desc">该设置仅保存在当前浏览器</p>
            <div class="theme-cards">
              <button
                v-for="opt in themeOptions"
                :key="opt.value"
                class="theme-card"
                :class="{ active: mode === opt.value }"
                type="button"
                @click="setMode(opt.value as ThemeMode)"
              >
                <span class="theme-preview" :class="`preview-${opt.value}`">
                  <span class="bar bar-title" />
                  <span class="bar" />
                  <span class="bar" />
                  <span class="bar bar-short" />
                </span>
                <span class="theme-label">
                  <span class="radio-dot" />
                  {{ opt.label }}
                </span>
              </button>
            </div>
          </div>
        </template>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import dayjs from 'dayjs'
import { SPACE_PRIVACY_OPTIONS, useSpacePrivacy } from '~/composables/user/useSpacePrivacy'
import type { SpacePrivacyOption } from '~/composables/user/useSpacePrivacy'

// 登录守卫走 auth middleware：未登录弹登录框并回首页，token 失效恢复失败同样回首页
definePageMeta({
  middleware: 'auth'
})

const config = useRuntimeConfig()
const { user, updateProfile, updateAvatar, sendResetPasswordEmail } = useUser()
const { mode, setMode } = useTheme()


const menus = [
  {
    key: 'profile',
    label: '个人资料',
    icon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm0 2c-4.42 0-8 2.24-8 5v3h16v-3c0-2.76-3.58-5-8-5z"/></svg>'
  },
  {
    key: 'privacy',
    label: '隐私设置',
    icon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"/></svg>'
  },
  {
    key: 'account',
    label: '账号设置',
    icon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M21 2h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1zm-9 5H3a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1zM21 13h-6a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-7a1 1 0 0 0-1-1z"/></svg>'
  },
  {
    key: 'general',
    label: '通用设置',
    icon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M19.14 12.94a7.07 7.07 0 0 0 .06-.94 7.07 7.07 0 0 0-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7.03 7.03 0 0 0-1.62-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54c-.59.24-1.13.56-1.62.94l-2.39-.96a.5.5 0 0 0-.61.22L2.72 8.84a.5.5 0 0 0 .12.64l2.03 1.58a7.07 7.07 0 0 0 0 1.88l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.14.24.42.34.61.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.25.42.5.42h3.84c.25 0 .45-.18.5-.42l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.24.1.5 0 .61-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58zM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7z"/></svg>'
  }
]
const activeMenu = ref('profile')

// 页面守卫与登录态恢复已由 auth middleware 先行（主题初始化由 plugins/theme.client 全局负责）

// ---------- 隐私设置（服务端持久化：本人读取/保存走 profile 接口，切换开关即时保存） ----------
const privacyUserId = computed(() => user.value?.userId ?? null)
const {
  settings: privacySettings,
  loading: privacyLoading,
  loaded: privacyLoaded,
  saving: privacySaving,
  error: privacyError,
  load: loadPrivacy,
  reset: resetPrivacy,
  setVisible: setPrivacyVisible
} = useSpacePrivacy(privacyUserId, { source: 'profile' })

// 登录后拉取本人设置；退出清空本地态；换号重新拉取（SSR 阶段不做依赖登录态的读取，交给客户端）
watch(
  privacyUserId,
  (id) => {
    if (!import.meta.client) {
      return
    }
    if (!id) {
      resetPrivacy()
      return
    }
    loadPrivacy()
  },
  { immediate: true }
)

const togglePrivacy = async (option: SpacePrivacyOption) => {
  if (privacySaving.value || !privacyLoaded.value) {
    return
  }
  const next = !privacySettings.value[option.key]
  try {
    await setPrivacyVisible(option.key, next)
    showToast(`隐私设置已更新：「${option.label}」${next ? '所有人可见' : '仅自己可见'}`, 'success')
  } catch (error: any) {
    showToast(error?.message || '保存失败，请稍后重试', 'error')
  }
}

// ---------- 个人资料 ----------
const avatarUrl = computed(() => toCoverUrl(config.public.apiBase, user.value?.avatar))
const avatarFallback = computed(() => (user.value?.nickName || user.value?.userName || '用户').slice(0, 1))

const loadedUserId = ref<number | null>(null)
const saving = ref(false)
const editForm = reactive({ nickName: '', email: '', sex: '', signature: '' })
// 重置密码：只按账号绑定的邮箱（email 列）发信，未绑定则引导联系管理员
const emailBound = computed(() => !!user.value?.email)
const maskedEmail = computed(() => {
  const email = user.value?.email || ''
  const at = email.indexOf('@')
  if (at <= 0) return email
  const name = email.slice(0, at)
  return `${name.slice(0, 2)}${'*'.repeat(Math.max(name.length - 2, 1))}${email.slice(at)}`
})
const resetSending = ref(false)
const resetCooldown = ref(0)
let resetTimer: ReturnType<typeof setInterval> | null = null
// 性别选项走数据字典 sys_user_sex（0男 1女 2未知）
const sexOptions = useDict('sys_user_sex')
const sexSelectOptions = computed(() =>
  sexOptions.value.map((item) => ({ value: item.dictValue, label: item.dictLabel }))
)
const fileInput = ref<HTMLInputElement | null>(null)
const avatarUploading = ref(false)

const resetForms = () => {
  loadedUserId.value = null
  editForm.nickName = ''
  editForm.email = ''
  editForm.sex = ''
  editForm.signature = ''
}

// 表单初值：按 userId 跟踪已同步的账号——退出清空全部表单，换号重新回填，避免同账号更新头像/资料时冲掉编辑态
// 注册约定 userName=邮箱且后端 email 列可能为空，回填时用邮箱格式的账号兜底
watch(
  user,
  (val) => {
    if (!val) {
      resetForms()
      return
    }
    if (loadedUserId.value === val.userId) {
      return
    }
    editForm.nickName = val.nickName || ''
    editForm.email = val.email || ''
    editForm.sex = val.sex || ''
    editForm.signature = val.signature || ''
    loadedUserId.value = val.userId
  },
  { immediate: true }
)

const handleSaveProfile = async () => {
  const nickName = editForm.nickName.trim()
  if (!nickName) {
    return showToast('请输入昵称', 'error')
  }
  saving.value = true
  try {
    await updateProfile({ nickName, sex: editForm.sex || undefined, signature: editForm.signature.trim() })
    showToast('资料已更新', 'success')
  } catch (error: any) {
    showToast(error?.message || '保存失败，请稍后重试', 'error')
  } finally {
    saving.value = false
  }
}

const handleAvatarChange = async (event: Event) => {
  const inputEl = event.target as HTMLInputElement
  const file = inputEl.files?.[0]
  inputEl.value = '' // 允许连续选择同一文件
  if (!file) {
    return
  }
  if (!/^image\//.test(file.type)) {
    return showToast('请选择图片文件', 'error')
  }
  if (file.size > 5 * 1024 * 1024) {
    return showToast('图片不能超过 5MB', 'error')
  }
  // 先裁剪成方形再上传；取消裁剪则静默结束
  let cropped: File
  try {
    cropped = await cropImage(file, { title: '裁剪头像', aspectRatio: 1 })
  } catch {
    return
  }
  avatarUploading.value = true
  try {
    await updateAvatar(cropped)
    showToast('头像已更新', 'success')
  } catch (error: any) {
    showToast(error?.message || '头像上传失败', 'error')
  } finally {
    avatarUploading.value = false
  }
}

// ---------- 账号设置 ----------
const handleSendResetEmail = async () => {
  const email = user.value?.email
  if (!email) {
    return showToast('账号未绑定邮箱，请联系管理员重置密码', 'error')
  }
  resetSending.value = true
  try {
    await sendResetPasswordEmail(email)
    // 与后端文案同口径：不透露邮箱是否已注册
    showToast('如果该邮箱已注册，重置邮件已发送，请查收', 'success')
    startResetCooldown()
  } catch (error: any) {
    showToast(error?.message || '发送失败，请稍后重试', 'error')
  } finally {
    resetSending.value = false
  }
}

// 前端冷却与后端 60 秒发信冷却对齐，避免用户连点后收到 429
const startResetCooldown = () => {
  if (resetTimer) clearInterval(resetTimer)
  resetCooldown.value = 60
  resetTimer = setInterval(() => {
    resetCooldown.value -= 1
    if (resetCooldown.value <= 0 && resetTimer) {
      clearInterval(resetTimer)
      resetTimer = null
    }
  }, 1000)
}

onBeforeUnmount(() => {
  if (resetTimer) clearInterval(resetTimer)
})

// ---------- 通用设置 ----------
const themeOptions = [
  { value: 'light', label: '浅色模式' },
  { value: 'dark', label: '深色模式' },
  { value: 'system', label: '跟随系统' }
] as const

// 未使用但保留 registerTime 供后续展示扩展
const registerTime = computed(() => {
  const value = user.value?.createTime
  if (!value) {
    return ''
  }
  const formatted = dayjs(value).format('YYYY-MM-DD')
  return formatted === 'Invalid Date' ? '' : formatted
})
void registerTime
</script>

<style lang="less" scoped>
.settings-page {
  padding: 0 0 8px;
}

// 整块面板：左侧菜单 + 右侧内容，撑满可用宽度
.settings-card {
  display: flex;
  align-items: stretch;
  background-color: var(--color-surface);
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-md);
  overflow: hidden;
}

// 左侧：返回链接 + 菜单
.side-column {
  flex-shrink: 0;
  width: 200px;
  padding: 16px 12px;
  border-right: 1px solid var(--color-border-light);

  .back-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin: 4px 4px 14px;
    font-size: 13px;
    color: var(--color-text-2);
    text-decoration: none;
    transition: color 0.2s ease;

    &:hover {
      color: var(--color-primary);
    }
  }
}

// 左侧菜单
.side-menu {
  display: flex;
  flex-direction: column;
  gap: 4px;

  .menu-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 11px 16px;
    border: 0;
    border-radius: var(--radius-sm);
    background-color: transparent;
    font-size: 14px;
    color: var(--color-text-1);
    cursor: pointer;
    text-align: left;
    transition:
      background-color 0.2s ease,
      color 0.2s ease;

    &:hover {
      background-color: var(--color-bg);
    }

    &.active {
      background-color: var(--color-primary-light);
      color: var(--color-primary);
      font-weight: 500;
    }

    .menu-icon {
      display: flex;
      align-items: center;
    }
  }
}

// 右侧内容
.content-panel {
  flex: 1;
  min-width: 0;
  padding: 24px 28px;

  .panel-title {
    margin: 0 0 20px;
    font-size: 20px;
    font-weight: 600;
    color: var(--color-text-1);
    padding-bottom: 16px;
    border-bottom: 1px solid var(--color-border-light);
  }

  .panel-body {
    min-height: 320px;
  }

  .section-title {
    margin: 0 0 6px;
    font-size: 15px;
    font-weight: 600;
    color: var(--color-text-1);
  }

  .section-desc {
    margin: 0 0 16px;
    font-size: 12px;
    color: var(--color-text-3);
  }
}

// 个人资料：左表单 + 右头像（参考掘金设置页布局）
.profile-layout {
  display: flex;
  gap: 24px;
  align-items: flex-start;

  .settings-form {
    flex: 1;
    min-width: 0;
  }
}

// 右侧头像
.avatar-side {
  flex-shrink: 0;
  width: 170px;
  display: flex;
  flex-direction: column;
  align-items: center;

  .avatar-btn {
    padding: 0;
    margin-bottom: 12px;
    border: 0;
    background-color: transparent;
    cursor: pointer;
    line-height: 0;

    &:disabled {
      cursor: wait;
    }
  }

  .avatar {
    width: 80px;
    height: 80px;
    border-radius: var(--radius-full);
    object-fit: cover;
    background-color: var(--color-bg);

    &.avatar-fallback {
      display: flex;
      align-items: center;
      justify-content: center;
      background-image: var(--gradient-brand);
      color: #fff;
      font-size: 28px;
    }
  }

  .avatar-label {
    font-size: 13px;
    color: var(--color-text-2);
    margin-bottom: 6px;
  }

  .avatar-hint {
    font-size: 12px;
    line-height: 20px;
    color: var(--color-text-3);
  }
}

.avatar-input {
  display: none;
}

// 表单
.settings-form {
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
    max-width: 320px;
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

    &:disabled {
      background-color: var(--color-bg);
      color: var(--color-text-3);
      cursor: not-allowed;
    }
  }

  // 个性签名输入：实时字数计数叠在输入框右侧
  .sig-wrap {
    position: relative;
    flex: 1;
    max-width: 320px;

    .form-input {
      width: 100%;
      max-width: none;
      padding-right: 44px;
    }

    .sig-count {
      position: absolute;
      right: 10px;
      top: 50%;
      transform: translateY(-50%);
      font-size: 12px;
      color: var(--color-text-3);
      pointer-events: none;

      &.sig-count--max {
        color: #d1242f;
      }
    }
  }

  .form-select {
    flex: 1;
    max-width: 140px;
  }

  .form-actions {
    margin: 8px 0 0 96px;
  }

  .btn.primary {
    padding: 8px 24px;
    border: 0;
    border-radius: var(--radius-sm);
    background-color: var(--color-primary);
    color: #fff;
    font-size: 13px;
    cursor: pointer;
    transition: background-color 0.2s ease;

    &:hover:not(:disabled) {
      background-color: var(--color-primary-hover);
    }

    &:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
  }
}

// 账号设置行
.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 0;
  border-bottom: 1px solid var(--color-border-light);

  &:last-child {
    border-bottom: none;
  }

  .row-info {
    display: flex;
    align-items: baseline;
    flex: 1;
    min-width: 0;
    flex-wrap: wrap;
    gap: 4px 16px;

    .row-label {
      flex-shrink: 0;
      white-space: nowrap;
      font-size: 14px;
      color: var(--color-text-1);
    }

    .row-desc {
      min-width: 0;
      font-size: 12px;
      color: var(--color-text-3);
    }
  }

  .row-action {
    padding: 0;
    margin-left: 16px;
    border: 0;
    background-color: transparent;
    font-size: 13px;
    color: var(--color-primary);
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;

    &:hover:not(:disabled) {
      text-decoration: underline;
    }

    &:disabled {
      color: var(--color-text-3);
      cursor: not-allowed;
    }
  }
}

// 隐私设置：可开关模块为主列表（上方唯一视觉重心），固定规则收到底部弱化说明区
.privacy-status {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 16px 0;
  border-top: 1px solid var(--color-border-light);
  border-bottom: 1px solid var(--color-border-light);
  font-size: 13px;
  color: var(--color-text-3);

  &.is-error {
    color: #d1242f;
  }

  .privacy-retry {
    padding: 0;
    border: 0;
    background-color: transparent;
    font-size: 13px;
    color: var(--color-primary);
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }
  }
}

.privacy-list {
  border-top: 1px solid var(--color-border-light);

  .privacy-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 14px 0;
    border-bottom: 1px solid var(--color-border-light);

    .privacy-item-info {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 4px 16px;

      .privacy-item-label {
        flex-shrink: 0;
        font-size: 14px;
        font-weight: 500;
        color: var(--color-text-1);
        white-space: nowrap;
      }

      .privacy-item-desc {
        min-width: 0;
        font-size: 12px;
        color: var(--color-text-3);
      }
    }
  }
}

.privacy-toggle {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 10px;

  .privacy-state {
    font-size: 12px;
    color: var(--color-text-2);
    white-space: nowrap;

    &.is-private {
      color: var(--color-text-3);
    }
  }

  .privacy-switch {
    position: relative;
    width: 40px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-full);
    background-color: var(--color-border);
    cursor: pointer;
    transition: background-color 0.2s ease;

    .switch-thumb {
      position: absolute;
      top: 2px;
      left: 2px;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background-color: #fff;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
      transition: transform 0.2s ease;
    }

    &.on {
      background-color: var(--color-primary);

      .switch-thumb {
        transform: translateX(18px);
      }
    }

    &:focus-visible {
      outline: 2px solid var(--color-primary);
      outline-offset: 2px;
    }

    &:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
  }
}

// 底部固定规则：沿用上方列表最后一行的底边框作为唯一分隔线，不再额外加 border-top 形成双线；
// 左右不内缩，与上方标题/列表左缘对齐；标题复用 .section-title 与「个人空间展示」同级；
// 两列网格让「始终公开 / 始终不公开」占同一列宽，右侧说明文字也自然对齐
.privacy-fixed {
  margin-top: 24px;

  .privacy-fixed-title {
    margin-bottom: 10px;
  }

  .privacy-fixed-grid {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: baseline;
    gap: 4px 10px;
    font-size: 12px;
    line-height: 20px;
    color: var(--color-text-3);
  }

  .privacy-fixed-tag {
    font-weight: 500;
    color: var(--color-text-2);
    white-space: nowrap;
  }

  .privacy-fixed-text {
    min-width: 0;
  }
}

// 窄屏：侧栏改为顶部横向菜单。200px 固定侧栏在手机上会把内容区挤到不足 150px（表单与保存按钮被裁出屏幕）
@media (max-width: 768px) {
  .settings-card {
    flex-direction: column;
  }

  .side-column {
    width: 100%;
    padding: 10px 12px 0;
    border-right: 0;
    border-bottom: 1px solid var(--color-border-light);

    .back-link {
      margin-bottom: 8px;
    }
  }

  .side-menu {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 2px;

    .menu-item {
      flex: 1 0 auto;
      width: auto;
      justify-content: center;
      padding: 10px 8px 12px;
      text-align: center;
    }
  }

  .content-panel {
    padding: 20px 16px;
  }

  .profile-layout {
    flex-direction: column-reverse;

    .avatar-side {
      width: 100%;
    }
  }
}

// 主题卡片
.theme-cards {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;

  .theme-card {
    width: 164px;
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background-color: var(--color-bg);
    cursor: pointer;
    overflow: hidden;
    transition: border-color 0.2s ease;

    &:hover {
      border-color: var(--color-text-3);
    }

    &.active {
      border-color: var(--color-primary);

      .theme-label {
        color: var(--color-primary);
        background-color: var(--color-primary-light);

        .radio-dot {
          border-color: var(--color-primary);

          &::after {
            opacity: 1;
          }
        }
      }
    }

    .theme-preview {
      display: flex;
      flex-direction: column;
      gap: 6px;
      height: 96px;
      padding: 14px;
      background-color: #ffffff;

      .bar {
        height: 8px;
        border-radius: 4px;
        background-color: #e5e6eb;

        &.bar-title {
          width: 45%;
          height: 10px;
        }

        &.bar-short {
          width: 60%;
        }
      }

      &.preview-dark {
        background-color: #101014;

        .bar {
          background-color: #33353d;
        }
      }

      &.preview-system {
        background: linear-gradient(90deg, #ffffff 50%, #101014 50%);

        .bar {
          background-color: #e5e6eb;
        }

        .bar:nth-child(even) {
          background-color: #33353d;
        }
      }
    }

    .theme-label {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 14px;
      font-size: 13px;
      color: var(--color-text-1);
      background-color: var(--color-surface);
      border-top: 1px solid var(--color-border);

      .radio-dot {
        position: relative;
        width: 14px;
        height: 14px;
        border-radius: var(--radius-full);
        border: 1px solid var(--color-text-3);

        &::after {
          content: '';
          position: absolute;
          inset: 2px;
          border-radius: var(--radius-full);
          background-color: var(--color-primary);
          opacity: 0;
          transition: opacity 0.15s ease;
        }
      }
    }
  }
}
</style>
