// 个人空间隐私设置（服务端持久化，sys_user.space_privacy）：
// - 本人设置面板走 profile 接口读写（GET/PUT /api/system/user/profile/privacy），需登录态
// - 本人空间、访客视角与他人空间走 guest 接口读取（GET /api/system/user/guest/privacy）
// 文章、专栏始终公开，邮箱始终仅本人可见，均不在此配置范围内。
import { toValue } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { DEFAULT_SPACE_PRIVACY, normalizeSpacePrivacy } from '@nest-article/shared'
import type { SpacePrivacyModule, SpacePrivacySettings } from '@nest-article/shared'

export { DEFAULT_SPACE_PRIVACY, SPACE_PRIVACY_KEYS, isSpacePrivacyModule } from '@nest-article/shared'
export type { SpacePrivacyModule, SpacePrivacySettings } from '@nest-article/shared'

export interface SpacePrivacyOption {
  key: SpacePrivacyModule
  label: string
  desc: string
}

export const SPACE_PRIVACY_OPTIONS: SpacePrivacyOption[] = [
  { key: 'collect', label: '收藏集', desc: '我创建的收藏集，以及订阅的专栏与收藏集' },
  { key: 'follow', label: '关注', desc: '我关注的人' },
  { key: 'fans', label: '粉丝', desc: '关注我的人' },
  { key: 'like', label: '点赞', desc: '我点赞过的文章' }
]

export type SpacePrivacySource = 'profile' | 'guest'

export interface UseSpacePrivacyOptions {
  // profile=本人设置面板（带登录态读写）；guest=公开可见性读取（空间渲染用，游客也可访问）
  source?: SpacePrivacySource
}

// 页面侧用法：传入响应式 userId（当前查看的空间主人 / 当前登录用户）。
// 不做内部自动 watch，由调用方在登录态/空间切换时调用 load（或 reset + load），
// 这样空间页可以自行编排「先拿隐私配置再决定加载哪些 tab」的顺序。
export const useSpacePrivacy = (
  userId: MaybeRefOrGetter<number | null | undefined>,
  options: UseSpacePrivacyOptions = {}
) => {
  const source = options.source ?? 'profile'
  const settings = ref<SpacePrivacySettings>({ ...DEFAULT_SPACE_PRIVACY })
  const loading = ref(false)
  const loaded = ref(false)
  const saving = ref(false)
  const error = ref<string | null>(null)
  // 请求序号：切换空间/重试/复位都会作废旧请求，迟到的响应不落地
  let seq = 0

  const reset = () => {
    seq++
    settings.value = { ...DEFAULT_SPACE_PRIVACY }
    loading.value = false
    loaded.value = false
    saving.value = false
    error.value = null
  }

  const load = async (): Promise<SpacePrivacySettings | null> => {
    const id = toValue(userId)
    const current = ++seq
    error.value = null
    if (!id || id < 1) {
      settings.value = { ...DEFAULT_SPACE_PRIVACY }
      loading.value = false
      loaded.value = false
      return null
    }
    loading.value = true
    loaded.value = false
    try {
      const res =
        source === 'guest'
          ? await apiFetch<Partial<SpacePrivacySettings>>('/api/system/user/guest/privacy', {
              query: { id },
              silent401: true
            })
          : await apiFetch<Partial<SpacePrivacySettings>>('/api/system/user/profile/privacy')
      if (current !== seq) {
        return null
      }
      settings.value = normalizeSpacePrivacy(res.data)
      loaded.value = true
      return settings.value
    } catch (err: any) {
      if (current !== seq) {
        return null
      }
      error.value = err?.message || '隐私设置加载失败'
      return null
    } finally {
      if (current === seq) {
        loading.value = false
      }
    }
  }

  const isVisible = (module: SpacePrivacyModule) => settings.value[module] !== false

  // 仅服务端保存成功后才更新本地态；失败向上抛错由页面 toast 提示，不改动当前状态
  const setVisible = async (module: SpacePrivacyModule, visible: boolean): Promise<SpacePrivacySettings> => {
    const id = toValue(userId)
    if (!id) {
      throw new Error('未登录，无法保存隐私设置')
    }
    const current = seq
    saving.value = true
    try {
      const res = await apiFetch<Partial<SpacePrivacySettings>>('/api/system/user/profile/privacy', {
        method: 'PUT',
        body: { [module]: visible }
      })
      const next = normalizeSpacePrivacy(res.data)
      if (current === seq) {
        settings.value = next
        loaded.value = true
        error.value = null
      }
      return next
    } finally {
      if (current === seq) {
        saving.value = false
      }
    }
  }

  return { settings, loading, loaded, saving, error, load, reset, isVisible, setVisible }
}
