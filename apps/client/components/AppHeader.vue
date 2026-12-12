<!-- 全站吸顶导航：品牌+栏目导航+文章搜索（回车跳首页带 title 参数）；已登录创作者中心入口悬停展开面板（250ms 延迟关闭防误消）、点击新窗口进 /creator；右侧用户区（通知铃铛+头像昵称+退出）由 CommonHeaderUser 提供，与创作者中心顶栏共用，未登录仅登录/注册按钮。<=768px（手机与平板/小窗口）栏目导航收进菜单按钮、搜索收成图标、暗色切换收进菜单；<=640px 再收紧内边距、站点名与按钮 -->
<template>
  <header class="header">
    <div class="inner">
      <div class="left">
        <!-- 窄屏菜单按钮：<=768px 显示，收纳栏目导航（内联导航在该断点隐藏） -->
        <button
          class="menu-btn"
          type="button"
          :aria-expanded="mobileMenuOpen"
          aria-controls="mobile-menu"
          :aria-label="mobileMenuOpen ? '收起菜单' : '展开菜单'"
          @click="toggleMobileMenu"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <line x1="4" y1="7" x2="20" y2="7" />
            <line x1="4" y1="12" x2="20" y2="12" />
            <line x1="4" y1="17" x2="20" y2="17" />
          </svg>
        </button>
        <NuxtLink to="/" class="brand">
          <span class="brand-logo">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
              <path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2z" />
            </svg>
          </span>
          <span class="brand-name">{{ SITE_NAME }}</span>
        </NuxtLink>

        <nav class="nav" role="navigation">
          <NuxtLink
            v-for="item in navs"
            :key="item.match"
            :to="item.to"
            class="nav-link"
            :class="{ active: isActive(item.match) }"
          >
            {{ item.title }}
          </NuxtLink>
        </nav>
      </div>

      <div class="right">
        <!-- 暗色模式切换：浅色 / 深色一键互切（跟随系统等完整选项仍在个人设置页）。
             当前主题只有客户端可知，包 ClientOnly 防水合差异，占位同尺寸防跳动；<=768px 收进菜单栏 -->
        <ClientOnly>
          <button
            class="theme-btn"
            type="button"
            :aria-label="isDark ? '切换到浅色模式' : '切换到深色模式'"
            :title="isDark ? '切换到浅色模式' : '切换到深色模式'"
            @click="toggleTheme"
          >
            <svg v-if="isDark" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <line x1="12" y1="2" x2="12" y2="5" />
              <line x1="12" y1="19" x2="12" y2="22" />
              <line x1="4.2" y1="4.2" x2="6.3" y2="6.3" />
              <line x1="17.7" y1="17.7" x2="19.8" y2="19.8" />
              <line x1="2" y1="12" x2="5" y2="12" />
              <line x1="19" y1="12" x2="22" y2="12" />
              <line x1="4.2" y1="19.8" x2="6.3" y2="17.7" />
              <line x1="17.7" y1="6.3" x2="19.8" y2="4.2" />
            </svg>
            <svg v-else viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
          </button>
          <template #placeholder>
            <span class="theme-btn theme-btn--placeholder" aria-hidden="true" />
          </template>
        </ClientOnly>

        <form class="search" @submit.prevent="handleSearch">
          <button class="search-btn" type="submit" aria-label="搜索">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
              <path
                d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z"
              />
            </svg>
          </button>
          <input v-model="keyword" type="search" placeholder="搜索文章" />
        </form>

        <!-- 窄屏搜索触发按钮：<=768px 显示，点击展开下拉搜索栏 -->
        <button
          class="mobile-search-btn"
          type="button"
          :aria-expanded="mobileSearchOpen"
          aria-label="展开搜索"
          @click="toggleMobileSearch"
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
            <path
              d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z"
            />
          </svg>
        </button>

        <!-- 创作者中心入口：仿掘金——悬停展开面板，点击新窗口进创作者中心（保留主站浏览状态）；未登录不展示 -->
        <div v-if="isLoggedIn" class="creator-entry" @mouseenter="openPanel" @mouseleave="closePanelSoon">
          <NuxtLink to="/creator" class="creator-btn" target="_blank">
            <span class="creator-label-full">创作者中心</span>
            <span class="creator-label-short">创作</span>
            <svg class="arrow" :class="{ open: creatorOpen }" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </NuxtLink>

          <div class="creator-panel" :class="{ open: creatorOpen }">
            <div class="entry-grid">
              <button v-for="entry in creatorEntries" :key="entry.key" class="entry-item" type="button" @click="handleEntry(entry)">
                <span class="entry-icon" :class="`icon-${entry.key}`" v-html="entry.icon" />
                <span class="entry-label">{{ entry.label }}</span>
              </button>
            </div>
          </div>
        </div>

        <!-- 已登录：通知铃铛 + 头像昵称 + 退出（与创作者中心共用 HeaderUser）；未登录：登录/注册按钮 -->
        <CommonHeaderUser />
        <template v-if="!isLoggedIn">
          <button class="auth-btn login" type="button" @click="openLogin()">登录</button>
          <button class="auth-btn register" type="button" @click="openRegister()">注册</button>
        </template>
      </div>
    </div>

    <!-- 窄屏下拉搜索栏：<=768px 显示，提交搜索、点关闭按钮、打开菜单或路由变化后收起（点站头外与 Esc 目前不收起） -->
    <div v-if="mobileSearchOpen" class="mobile-search">
      <form class="mobile-search-form" @submit.prevent="handleSearch">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
          <path
            d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z"
          />
        </svg>
        <input ref="mobileSearchInput" v-model="keyword" type="search" placeholder="搜索文章" />
        <button class="mobile-search-submit" type="submit">搜索</button>
        <button class="mobile-search-close" type="button" aria-label="收起搜索" @click="closeMobileSearch">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </form>
    </div>

    <!-- 窄屏菜单：<=768px 显示，栏目导航与暗色开关收在这里；点链接、点外、按 Esc 或路由变化后收起 -->
    <div v-if="mobileMenuOpen" id="mobile-menu" class="mobile-menu">
      <NuxtLink
        v-for="item in navs"
        :key="item.match"
        :to="item.to"
        class="mobile-menu-link"
        :class="{ active: isActive(item.match) }"
        @click="closeMobileMenu"
      >
        {{ item.title }}
      </NuxtLink>
      <div class="mobile-menu-row">
        <span>深色模式</span>
        <button class="mobile-menu-switch" type="button" @click="toggleTheme">{{ isDark ? '关闭' : '开启' }}</button>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
const route = useRoute()

const navs = [
  { title: '首页', to: '/', match: '/' },
  { title: '专栏', to: '/column/list', match: '/column' }
]

const isActive = (match: string) => {
  // 首页即文章列表，文章详情页也保持首页高亮
  if (match === '/') {
    return route.path === '/' || route.path.startsWith('/article')
  }
  return route.path.startsWith(match)
}

const keyword = ref((route.query.title as string) || '')

// 路由上的搜索词变化时同步输入框（如点击"清除搜索"）
watch(
  () => route.query.title,
  (value) => {
    keyword.value = (value as string) || ''
  }
)

const mobileSearchOpen = ref(false)
const mobileSearchInput = ref<HTMLInputElement | null>(null)

const toggleMobileSearch = () => {
  mobileSearchOpen.value = !mobileSearchOpen.value
  if (mobileSearchOpen.value) {
    nextTick(() => mobileSearchInput.value?.focus())
  }
}

const closeMobileSearch = () => {
  mobileSearchOpen.value = false
}

// ---------- 窄屏菜单（栏目导航收纳）：与下拉搜索栏互斥，同时只开一个 ----------
const mobileMenuOpen = ref(false)

const closeMobileMenu = () => {
  mobileMenuOpen.value = false
}

const toggleMobileMenu = () => {
  mobileMenuOpen.value = !mobileMenuOpen.value
}

watch(mobileMenuOpen, (open) => {
  if (open) {
    mobileSearchOpen.value = false
  }
})

watch(mobileSearchOpen, (open) => {
  if (open) {
    closeMobileMenu()
  }
})

// 点站头以外或按 Esc 收起
const onMenuOutsideClick = (event: MouseEvent) => {
  if (mobileMenuOpen.value && !(event.target as HTMLElement | null)?.closest('.header')) {
    closeMobileMenu()
  }
}

const onMenuKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    closeMobileMenu()
  }
}

watch(mobileMenuOpen, (open) => {
  if (open) {
    document.addEventListener('click', onMenuOutsideClick)
    document.addEventListener('keydown', onMenuKeydown)
  } else {
    document.removeEventListener('click', onMenuOutsideClick)
    document.removeEventListener('keydown', onMenuKeydown)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onMenuOutsideClick)
  document.removeEventListener('keydown', onMenuKeydown)
})

// 路由切换时自动收起窄屏搜索栏与菜单
watch(() => route.fullPath, () => {
  closeMobileSearch()
  closeMobileMenu()
})

const handleSearch = () => {
  const title = keyword.value.trim()
  mobileSearchOpen.value = false
  return navigateTo({ path: '/', query: title ? { title } : {} })
}

const { openLogin, openRegister } = useAuthModal()
const { isLoggedIn } = useUser()

// ---------- 暗色模式切换：浅色 / 深色互切（跟随系统等完整选项在个人设置页的通用设置） ----------
const { isDark, setMode } = useTheme()

const toggleTheme = () => {
  setMode(isDark.value ? 'light' : 'dark')
}

// ---------- 创作者中心入口（悬停出面板，点击进 /creator，页面守卫负责登录拦截） ----------
// 创作入口清单：未来扩展（沸点/笔记等）往数组加项即可
const creatorEntries = [
  {
    key: 'write',
    label: '写文章',
    icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/></svg>'
  },
  {
    key: 'drafts',
    label: '草稿箱',
    icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/></svg>'
  }
] as const

type CreatorEntry = (typeof creatorEntries)[number]

// 入口 → 跳转目标（草稿箱带 ?drafts=1，编辑器载入后自动展开草稿箱面板）
const entryRoute = (entry: CreatorEntry) => {
  if (entry.key === 'drafts') {
    return '/editor/new?drafts=1'
  }
  return '/editor/new'
}

const handleEntry = (entry: CreatorEntry) => {
  return navigateTo(entryRoute(entry))
}

// 面板显隐：悬停打开，离开后延迟 250ms 关闭——鼠标穿过按钮与面板的空隙、或短暂划出都不会立刻消失
const creatorOpen = ref(false)
let closeTimer: ReturnType<typeof setTimeout> | null = null

const openPanel = () => {
  if (closeTimer) {
    clearTimeout(closeTimer)
    closeTimer = null
  }
  creatorOpen.value = true
}

const closePanelSoon = () => {
  if (closeTimer) {
    clearTimeout(closeTimer)
  }
  closeTimer = setTimeout(() => {
    creatorOpen.value = false
  }, 250)
}
</script>

<style lang="less" scoped>
.header {
  position: sticky;
  top: 0;
  z-index: 100;
  background-color: var(--header-bg);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--color-border-light);

  .inner {
    max-width: var(--container-width);
    margin: 0 auto;
    padding: 0 16px;
    height: 60px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  // 品牌与导航不参与压缩：宽度不够时由右侧搜索框让位，左右两组不会叠在一起
  .left {
    display: flex;
    align-items: center;
    gap: 24px;
    flex-shrink: 0;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 10px;

    .brand-logo {
      width: 30px;
      height: 30px;
      border-radius: var(--radius-sm);
      background-image: var(--gradient-brand);
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: var(--shadow-1);
    }

    .brand-name {
      font-size: 18px;
      font-weight: 600;
      color: var(--color-text-1);
      letter-spacing: 0.02em;
      white-space: nowrap;
    }
  }

  .nav {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .nav-link {
    display: inline-block;
    padding: 6px 14px;
    border-radius: var(--radius-sm);
    font-size: 14px;
    color: var(--color-text-2);
    transition:
      color 0.2s ease,
      background-color 0.2s ease;

    &:hover {
      color: var(--color-text-1);
      background-color: var(--color-bg);
    }

    &.active {
      color: var(--color-primary);
      background-color: var(--color-primary-light);
      font-weight: 500;
    }
  }

  .right {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }

  // 桌面顶栏里唯一可收缩的一项：其余都是固定宽度且不折行，空间不足时只会挤搜索框（下限 120px）
  .search {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 180px;
    min-width: 120px;
    // 上下内边距与创作者中心/登录按钮一致（5px）
    padding: 5px 8px 5px 12px;
    border-radius: var(--radius-sm);
    background-color: var(--color-bg);
    color: var(--color-text-3);
    transition:
      box-shadow 0.2s ease,
      background-color 0.2s ease;

    // 焦点环用 inset box-shadow：不占布局空间（border 会把搜索框撑得比创作者中心按钮高 2px）
    &:focus-within {
      background-color: var(--color-surface);
      box-shadow: inset 0 0 0 1px var(--color-primary);
      color: var(--color-primary);
    }

    .search-btn {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 2px;
      border: 0;
      background-color: transparent;
      color: inherit;
      cursor: pointer;
    }

    input {
      flex: 1;
      min-width: 0;
      border: 0;
      outline: none;
      background-color: transparent;
      font-size: 13px;
      // 显式行高对齐按钮文字（13px × 1.75 = 22.75px，UA 默认 normal 偏矮），搜索框总高与创作者中心按钮一致
      line-height: 1.75;
      color: var(--color-text-1);

      &::placeholder {
        color: var(--color-text-3);
      }
    }
  }

  .auth-btn {
    padding: 5px 16px;
    border-radius: var(--radius-sm);
    font-size: 13px;
    white-space: nowrap;
    transition:
      background-color 0.2s ease,
      color 0.2s ease,
      border-color 0.2s ease;

    &.login {
      background-color: var(--color-primary);
      color: #fff;

      &:hover {
        background-color: var(--color-primary-hover);
      }
    }

    &.register {
      color: var(--color-primary);
      border: 1px solid var(--color-primary);

      &:hover {
        background-color: var(--color-primary-light);
      }
    }
  }

  // 创作者中心入口：主色按钮 + 悬停下拉面板（参考掘金：悬停出面板，点击进页面）
  // 显隐由 JS（mouseenter/mouseleave + 关闭延迟）驱动 .open 类，配透明桥解决按钮与面板间空隙的 hover 断链
  .creator-entry {
    position: relative;
    flex-shrink: 0;

    .creator-btn {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 5px 16px;
      border: 0;
      border-radius: var(--radius-sm);
      background-color: var(--color-primary);
      font-size: 13px;
      color: #fff;
      white-space: nowrap;
      cursor: pointer;
      transition: background-color 0.2s ease;

      &:hover {
        background-color: var(--color-primary-hover);
      }

      .arrow {
        transition: transform 0.2s ease;

        &.open {
          transform: rotate(180deg);
        }
      }
    }

    .creator-panel {
      position: absolute;
      top: calc(100% + 12px);
      right: 0;
      padding: 24px 20px;
      border-radius: var(--radius-md);
      background-color: var(--color-surface);
      border: 1px solid var(--color-border-light);
      box-shadow: var(--shadow-2);
      z-index: 101;
      opacity: 0;
      visibility: hidden;
      transform: translateY(-4px);
      transition:
        opacity 0.15s ease,
        transform 0.15s ease,
        visibility 0.15s;
      pointer-events: none;

      // 透明桥：盖住按钮与面板之间的空隙，鼠标划过不脱离悬停链
      &::before {
        content: '';
        position: absolute;
        top: -12px;
        left: 0;
        right: 0;
        height: 12px;
      }

      &.open {
        opacity: 1;
        visibility: visible;
        transform: translateY(0);
        pointer-events: auto;
      }

      // 入口网格：图标方块 + 文字竖排（未来加项自动横排延伸）
      .entry-grid {
        display: flex;
        gap: 24px;
      }

      .entry-item {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        padding: 0;
        border: 0;
        background-color: transparent;
        cursor: pointer;

        .entry-icon {
          width: 40px;
          height: 40px;
          border-radius: var(--radius-sm);
          display: flex;
          align-items: center;
          justify-content: center;
          transition:
            transform 0.2s ease,
            filter 0.2s ease;

          // 写文章：品牌蓝实底白图标；草稿箱：绿色浅底描边图标
          &.icon-write {
            background-color: var(--color-primary);
            color: #fff;
          }

          &.icon-drafts {
            background-color: rgba(63, 176, 96, 0.12);
            color: #3fb060;
          }
        }

        .entry-label {
          font-size: 12px;
          color: var(--color-text-2);
          transition: color 0.2s ease;
        }

        &:hover {
          .entry-icon {
            transform: translateY(-2px);
            filter: brightness(1.05);
          }

          .entry-label {
            color: var(--color-text-1);
          }
        }
      }
    }
  }

  // 顶栏图标钮（32×32）：暗色切换、窄屏菜单按钮、窄屏搜索触发共用同一套外观。
  // 菜单与搜索钮默认隐藏、<=768px 才显示；暗色切换相反（<=768px 收进菜单栏）
  .menu-btn,
  .mobile-search-btn,
  .theme-btn {
    display: none;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background-color: var(--color-bg);
    color: var(--color-text-2);
    cursor: pointer;
    flex-shrink: 0;
    transition:
      color 0.2s ease,
      background-color 0.2s ease;

    &:hover {
      color: var(--color-primary);
      background-color: var(--color-primary-light);
    }
  }

  .theme-btn {
    display: flex;

    // ClientOnly 占位：同尺寸占位，但不显示底色、不响应悬停，避免水合前出现一个空按钮
    &.theme-btn--placeholder {
      background-color: transparent;
      pointer-events: none;
    }
  }

  .creator-label-short {
    display: none;
  }

  .mobile-search {
    display: none;
    padding: 8px 12px 10px;
    border-top: 1px solid var(--color-border-light);
    background-color: var(--color-surface);

    .mobile-search-form {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 8px 4px 12px;
      border-radius: var(--radius-sm);
      background-color: var(--color-bg);
      color: var(--color-text-3);

      &:focus-within {
        background-color: var(--color-surface);
        box-shadow: inset 0 0 0 1px var(--color-primary);
        color: var(--color-primary);
      }

      input {
        flex: 1;
        min-width: 0;
        border: 0;
        outline: none;
        background-color: transparent;
        font-size: 13px;
        line-height: 1.75;
        color: var(--color-text-1);

        &::placeholder {
          color: var(--color-text-3);
        }
      }

      .mobile-search-submit {
        flex-shrink: 0;
        padding: 4px 10px;
        border: 0;
        border-radius: var(--radius-sm);
        background-color: var(--color-primary);
        font-size: 12px;
        color: #fff;
        cursor: pointer;
      }

      .mobile-search-close {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        padding: 0;
        border: 0;
        background-color: transparent;
        color: var(--color-text-3);
        cursor: pointer;
      }
    }
  }

  // 窄屏菜单栏：<=768px 显示，栏目导航竖排（容器样式与下拉搜索栏一致）
  .mobile-menu {
    display: none;
    padding: 6px 0;
    border-top: 1px solid var(--color-border-light);
    background-color: var(--color-surface);

    .mobile-menu-link {
      display: block;
      padding: 11px 20px;
      font-size: 14px;
      color: var(--color-text-2);
      text-decoration: none;
      transition:
        color 0.2s ease,
        background-color 0.2s ease;

      &:hover {
        color: var(--color-text-1);
        background-color: var(--color-bg);
      }

      &.active {
        color: var(--color-primary);
        font-weight: 500;
      }
    }

    // 暗色模式行：左标签 + 右侧描边小按钮（与顶栏「注册」按钮同一套描边样式）
    .mobile-menu-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 6px;
      padding: 8px 20px;
      border-top: 1px solid var(--color-border-light);
      font-size: 14px;
      color: var(--color-text-2);
    }

    .mobile-menu-switch {
      padding: 4px 12px;
      border: 1px solid var(--color-primary);
      border-radius: var(--radius-sm);
      background-color: transparent;
      font-size: 12px;
      color: var(--color-primary);
      cursor: pointer;
      transition: background-color 0.2s ease;

      &:hover {
        background-color: var(--color-primary-light);
      }
    }
  }

  // 通知/用户区（铃铛、头像昵称、退出）的样式在 CommonHeaderUser 内，主站与创作者中心共用
}

// 窄屏断点 768px：已登录的完整顶栏（导航 + 暗色切换 + 搜索框 + 创作者中心 + 通知 + 头像 + 退出）
// 在这个宽度以下放不下，栏目导航收进菜单按钮、搜索收成图标、暗色切换收进菜单栏。
// 641–768px 保留站点名与常规按钮尺寸；手机（<=640px）再由下方规则收紧
@media (max-width: 768px) {
  .header {
    .left {
      gap: 12px;
    }

    // 内联栏目导航收进菜单按钮，给右侧用户区让出宽度
    .nav {
      display: none;
    }

    .menu-btn {
      display: flex;
    }

    .mobile-menu {
      display: block;
    }

    // 暗色切换在窄屏收进菜单栏，不单独占位
    .theme-btn {
      display: none;
    }

    .search {
      display: none;
    }

    .mobile-search-btn {
      display: flex;
    }

    .mobile-search {
      display: block;
    }
  }
}

// 手机：进一步收紧内边距，站点名隐藏，创作者中心文案与登录/注册按钮改紧凑尺寸
@media (max-width: 640px) {
  .header {
    .inner {
      padding: 0 10px;
      gap: 8px;
    }

    .left {
      gap: 8px;
    }

    .brand .brand-name {
      display: none;
    }

    .right {
      gap: 6px;
    }

    .creator-entry .creator-btn {
      padding: 5px 8px;
      gap: 4px;
      font-size: 12px;
    }

    .creator-label-full {
      display: none;
    }

    .creator-label-short {
      display: inline;
    }

    .auth-btn {
      padding: 4px 10px;
      font-size: 12px;
    }
  }
}
</style>
