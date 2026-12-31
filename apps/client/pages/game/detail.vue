<!-- 游戏详情页：顶部紧凑游戏信息卡（标题后带括号版本小标+原名副标题同行；开发商/发行商/首发日期/年龄判定彩色文字/类型/发售平台/支持语言/游戏容量网格平铺，发售平台为售卖商店、备注为 http(s) 链接时标签可点击跳转官网，年龄判定按字典 listClass 映射纯彩色文字；标签选项走公开字典 game_genre/game_platform/game_language + 商店按钮；下方简介紧贴，两行截断、展开紧跟第 2 行文字末尾）+ 关联文章列表（标题旁带总数徽标；首屏 10 条，"加载更多"手动翻页，到底提示"已经到底了"）；游戏下无文章时空态；游戏不存在时服务端渲染按 404 响应并 noindex -->
<template>
  <div class="game">
    <template v-if="hasGame">
      <section class="game-header">
        <div class="header-hero">
          <div class="cover">
            <img v-if="coverUrl" :src="coverUrl" :alt="game.name || ''" />
            <div v-else class="cover-placeholder">
              <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="6" y1="12" x2="10" y2="12" />
                <line x1="8" y1="10" x2="8" y2="14" />
                <line x1="15" y1="13" x2="15.01" y2="13" />
                <line x1="18" y1="11" x2="18.01" y2="11" />
                <rect x="2" y="6" width="20" height="12" rx="2" />
              </svg>
            </div>
          </div>
          <div class="info">
            <div class="title-line">
              <h1 class="title">{{ game.name || '游戏详情' }}</h1>
              <span v-if="game.version" class="title-version">（{{ game.version }}）</span>
              <p v-if="subtitleName" class="subtitle" :title="subtitleName">{{ subtitleName }}</p>
            </div>
            <div class="meta">
              <div v-if="game.developer" class="meta-item">
                <span class="meta-label">开发商</span>
                <span class="meta-value" :title="game.developer">{{ game.developer }}</span>
              </div>
              <div v-if="game.publisher" class="meta-item">
                <span class="meta-label">发行商</span>
                <span class="meta-value" :title="game.publisher">{{ game.publisher }}</span>
              </div>
              <div class="meta-item">
                <span class="meta-label">首发日期</span>
                <span class="meta-value">{{ game.releaseDate || '未定' }}</span>
              </div>
              <div v-if="ageRatingText" class="meta-item">
                <span class="meta-label">年龄判定</span>
                <span class="age-text" :style="{ color: ageRatingText.color }">{{ ageRatingText.label }}</span>
              </div>
              <div v-if="genreTags.length" class="meta-item span-2">
                <span class="meta-label">类型</span>
                <span class="meta-tags">
                  <CommonTag v-for="tag in genreTags" :key="tag.label" tone="purple" size="md">{{ tag.label }}</CommonTag>
                </span>
              </div>
              <div v-if="platformTags.length" class="meta-item span-2">
                <span class="meta-label">发售平台</span>
                <span class="meta-tags">
                  <template v-for="tag in platformTags" :key="tag.label">
                    <a v-if="tag.url" :href="tag.url" target="_blank" rel="noopener noreferrer" class="tag-link" :title="`前往 ${tag.label} 官网`">
                      <CommonTag tone="primary" size="md">{{ tag.label }}</CommonTag>
                    </a>
                    <CommonTag v-else tone="primary" size="md">{{ tag.label }}</CommonTag>
                  </template>
                </span>
              </div>
              <div v-if="languageTags.length" class="meta-item span-2">
                <span class="meta-label">支持语言</span>
                <span class="meta-tags">
                  <CommonTag v-for="tag in languageTags" :key="tag.label" tone="success" size="md">{{ tag.label }}</CommonTag>
                </span>
              </div>
              <div v-if="game.fileSize" class="meta-item">
                <span class="meta-label">游戏容量</span>
                <span class="meta-value" :title="game.fileSize">{{ game.fileSize }}</span>
              </div>
            </div>
          </div>
          <div v-if="storeLinks.length" class="store-links">
            <a v-for="link in storeLinks" :key="`${link.platform}-${link.url}`" class="store-btn" :href="link.url" target="_blank" rel="noopener noreferrer" :title="`前往 ${link.platform}`">
              {{ link.platform || '商店页面' }}
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M7 17L17 7M7 7h10v10" />
              </svg>
            </a>
          </div>
        </div>
        <!-- 简介独立分区压在头图下方：默认两行截断、「展开」紧跟第 2 行可见文字末尾；展开后「收起」inline 跟在文末 -->
        <div v-if="game.description" class="desc" :class="{ expanded: descExpanded }">
          <p ref="descRef" class="desc-text"><span ref="descSpanRef">{{ displayDescText }}</span><button
              v-if="descExpanded || descOverflow"
              class="desc-toggle"
              :class="{ 'toggle-wrapped': descToggleWrapped }"
              type="button"
              @click="toggleDesc"
            >{{ descExpanded ? '收起' : '展开' }}</button></p>
        </div>
      </section>

      <section class="feed-panel">
        <div class="feed-header">
          <h2 class="feed-title">关联文章<span v-if="articleTotal" class="feed-count">{{ articleTotal }}</span></h2>
          <div class="feed-tools">
            <CommonSearchBox
              v-model="keyword"
              placeholder="搜索关联文章"
              :maxlength="64"
              @input="onKeywordInput"
              @keyup.enter="applyKeyword"
            />
            <CommonSelect v-model="sortKey" class="sort-select" :options="sortOptions" aria-label="文章排序" />
          </div>
        </div>

        <template v-if="articles.length">
          <article-card
            v-for="item in articles"
            :key="item.id || item.title"
            :card-info="item"
            @click="handleRowClick(item)"
          />
        </template>
        <CommonEmptyState v-else-if="articleStatus === 'pending'">加载中…</CommonEmptyState>
        <CommonEmptyState v-else-if="appliedKeyword">未找到与“{{ appliedKeyword }}”相关的文章</CommonEmptyState>
        <CommonEmptyState v-else>该游戏下还没有文章</CommonEmptyState>

        <div v-if="articles.length && !finished" class="feed-loadmore">
          <button class="loadmore-btn" type="button" :disabled="loading" @click="loadMore">
            {{ loading ? '加载中…' : loadError ? '加载失败，点击重试' : '加载更多' }}
          </button>
        </div>
        <p v-else-if="articles.length && finished && loadedMore" class="feed-end">已经到底了</p>
      </section>
    </template>

    <section v-else-if="gameStatus === 'pending'" class="feed-panel">
      <CommonEmptyState text="加载中…" />
    </section>

    <section v-else class="feed-panel game-not-found">
      <h1 class="not-found-title">游戏不存在</h1>
      <p class="not-found-desc">该游戏不存在或已下架</p>
      <NuxtLink class="btn primary not-found-action" to="/">返回首页</NuxtLink>
    </section>
  </div>
</template>

<script setup lang="ts">
import { getGameStoreLinks, type Article, type Game } from '@nest-article/shared'

const route = useRoute()
const config = useRuntimeConfig()
// 严格校验正整数 id：缺 id 或非数字时不发请求，防止空 gameId 透传文章列表拉出全站文章流
const validGameId = computed(() => {
  const raw = String(route.query.id ?? '').trim()
  if (!/^\d+$/.test(raw)) {
    return 0
  }
  const num = Number(raw)
  return Number.isSafeInteger(num) && num > 0 ? num : 0
})
const gameId = computed(() => (validGameId.value ? String(validGameId.value) : ''))

const { data: gameRes, refresh: refreshGame, status: gameStatus } = await useFetch<{ data?: Game | null }>(
  `${config.public.apiBase}/api/post/game/guest/detail`,
  {
    query: computed(() => ({
      id: gameId.value
    })),
    immediate: validGameId.value > 0,
    watch: false,
    default: () => ({ data: null })
  }
)

const game = computed(() => gameRes.value?.data || {})
const hasGame = computed(() => validGameId.value > 0 && !!gameRes.value?.data?.id)

// 游戏不存在 / id 无效时服务端渲染按 404 响应并声明 noindex；请求进行中不算「不存在」
useNotFoundStatus(() => !hasGame.value && gameStatus.value !== 'pending')

useSeoMeta({
  title: () => (game.value.name ? `${game.value.name} - 游戏 - ${SITE_NAME}` : `游戏详情 - ${SITE_NAME}`),
  ogTitle: () => game.value.name || '游戏详情',
  description: () => (game.value.name ? `${game.value.name} 的游戏信息与关联文章。` : `${SITE_NAME}的游戏详情页。`)
})
const coverUrl = computed(() => toCoverUrl(config.public.apiBase, game.value.cover))
// 标签选项走公开数据字典（游客经 useDict 拉取）：库中存 dictValue 逗号串，展示时映射为 dictLabel；字典未加载完成先回退原值避免水合错位
const platformDict = useDict('game_platform')
const genreDict = useDict('game_genre')
const ageDict = useDict('game_age_rating')
const languageDict = useDict('game_language')
const toTagLabels = (csv: string | undefined, dict: { dictLabel: string; dictValue: string }[]) =>
  (csv || '').split(',').map((item) => item.trim()).filter(Boolean).map((val) => ({ label: dict.find((d) => d.dictValue === val)?.dictLabel || val }))
const genreTags = computed(() => toTagLabels(game.value.genres, genreDict.value))
// 平台字典「备注」约定填官网 https 链接：填了链接的标签可点击新窗口跳转，普通备注文字或非 http(s) 一律按纯文本标签处理
const platformTags = computed(() =>
  (game.value.platforms || '').split(',').map((item) => item.trim()).filter(Boolean).map((val) => {
    const hit = platformDict.value.find((d) => d.dictValue === val)
    const remark = (hit?.remark || '').trim()
    return { label: hit?.dictLabel || val, url: /^https?:\/\/\S+$/.test(remark) ? remark : '' }
  }),
)
const languageTags = computed(() => toTagLabels(game.value.languages, languageDict.value))
const AGE_COLORS: Record<string, string> = {
  success: '#3fb060',
  primary: 'var(--color-primary)',
  info: 'var(--color-primary)',
  warning: '#e6832d',
  danger: '#d1242f',
}
const ageRatingText = computed(() => {
  const raw = game.value.ageRating || ''
  if (!raw) return null
  const hit = ageDict.value.find((d) => d.dictValue === raw)
  return { label: hit?.dictLabel || raw, color: (hit?.listClass && AGE_COLORS[hit.listClass]) || '#d1242f' }
})
// 当前无语言切换，标题默认展示主名称（name），副标题取首发名，其次英文别名首项；后续做 i18n 时在此按 locale 映射 aliases* 等
const subtitleName = computed(() => {
  const firstEnAlias = (game.value.aliasesEn || '')
    .split(/[,，;；]/)
    .map((item) => item.trim())
    .find(Boolean)
  return game.value.originalName || firstEnAlias || ''
})
const storeLinks = computed(() => getGameStoreLinks(game.value))

// 简介两行截断：收起态用屏外同宽探针二分试出第 2 行能放下「展开」的最长前缀，按钮紧跟可见文本末尾；
// 展开态「收起」inline 跟在文末，末行太满时按剩余宽度判定换行右对齐
const descExpanded = ref(false)
const descOverflow = ref(false)
const descCollapsedText = ref(game.value.description || '')
const descToggleWrapped = ref(false)
const descRef = ref<HTMLElement | null>(null)
const descSpanRef = ref<HTMLElement | null>(null)
const displayDescText = computed(() => (descExpanded.value ? game.value.description : descCollapsedText.value))

const measureDesc = () => {
  const pEl = descRef.value
  const spanEl = descSpanRef.value
  if (!pEl || !spanEl) {
    descOverflow.value = false
    descToggleWrapped.value = false
    return
  }
  if (descExpanded.value) {
    const btn = pEl.querySelector<HTMLElement>('.desc-toggle')
    const range = document.createRange()
    range.selectNodeContents(spanEl)
    const rects = range.getClientRects()
    const lastLine = rects.length ? rects[rects.length - 1] : null
    // 按末行剩余宽度判断而非按钮当前位置：block 态按钮独占一行，用位置判断会自锁回不去 inline
    descToggleWrapped.value = !!btn && !!lastLine && lastLine.right + 6 + btn.offsetWidth > pEl.getBoundingClientRect().right + 1
    return
  }
  const full = game.value.description || ''
  const width = pEl.clientWidth
  if (!width || !full) {
    descOverflow.value = false
    descCollapsedText.value = full
    return
  }
  const cs = getComputedStyle(pEl)
  const lineH = parseFloat(cs.lineHeight) || 24.5
  // 探针挂在 body 下匹配不到 .desc 祖先选择器，字体/行距/空白处理全部内联，保证与页面一致
  const probe = document.createElement('p')
  probe.style.cssText = `position:fixed;left:-9999px;top:0;visibility:hidden;pointer-events:none;box-sizing:content-box;width:${width}px;margin:0;display:block;overflow:visible;max-height:none;`
  probe.style.fontFamily = cs.fontFamily
  probe.style.fontSize = cs.fontSize
  probe.style.lineHeight = cs.lineHeight
  probe.style.letterSpacing = cs.letterSpacing
  probe.style.whiteSpace = cs.whiteSpace
  probe.style.textAlign = cs.textAlign
  const probeSpan = document.createElement('span')
  const probeBtn = document.createElement('button')
  probeBtn.type = 'button'
  probeBtn.style.cssText = `margin:0 0 0 6px;padding:0;border:none;background:none;display:inline-block;white-space:nowrap;font-family:${cs.fontFamily};font-size:${cs.fontSize};line-height:${cs.lineHeight};`
  probeBtn.textContent = '展开'
  probe.append(probeSpan, probeBtn)
  document.body.appendChild(probe)
  try {
    const probeTop = probe.getBoundingClientRect().top
    const probeRight = probe.getBoundingClientRect().right
    const fits = (text: string) => {
      probeSpan.textContent = text
      const btnRect = probeBtn.getBoundingClientRect()
      return btnRect.bottom - probeTop <= 2 * lineH + 1 && btnRect.right <= probeRight + 1
    }
    if (fits(full)) {
      descOverflow.value = false
      descCollapsedText.value = full
    } else {
      let lo = 0
      let hi = full.length
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        if (fits(full.slice(0, mid) + '…')) lo = mid
        else hi = mid - 1
      }
      descOverflow.value = true
      descCollapsedText.value = full.slice(0, lo) + '…'
    }
  } finally {
    probe.remove()
  }
}
const toggleDesc = () => {
  descExpanded.value = !descExpanded.value
  nextTick(measureDesc)
}
watch(() => game.value.description, async () => {
  descExpanded.value = false
  descCollapsedText.value = game.value.description || ''
  await nextTick()
  measureDesc()
})
onMounted(() => {
  measureDesc()
  window.addEventListener('resize', measureDesc)
})

// 文章流筛选：标题搜索（400ms 防抖）+ 排序；gameId 之外的参数直接透传给 guest/list
const keyword = ref('')
const appliedKeyword = ref('')
const sortOptions = [
  { value: 'latest', label: '最新发布' },
  { value: 'oldest', label: '最早发布' },
  { value: 'reads', label: '最多阅读' },
  { value: 'likes', label: '最多点赞' }
] as const
type SortKey = (typeof sortOptions)[number]['value']
const sortKey = ref<SortKey>('latest')
let keywordTimer: ReturnType<typeof setTimeout> | undefined
const applyKeyword = () => {
  if (keywordTimer) {
    clearTimeout(keywordTimer)
    keywordTimer = undefined
  }
  appliedKeyword.value = keyword.value.trim()
}
const onKeywordInput = () => {
  if (keywordTimer) {
    clearTimeout(keywordTimer)
  }
  keywordTimer = setTimeout(applyKeyword, 400)
}
onBeforeUnmount(() => {
  window.removeEventListener('resize', measureDesc)
  if (keywordTimer) {
    clearTimeout(keywordTimer)
  }
})

const feedFilters = computed(() => {
  const filters: Record<string, any> = { gameId: gameId.value }
  if (appliedKeyword.value) {
    filters.title = appliedKeyword.value
  }
  // 最新发布走服务端默认（publishTime DESC），其余显式传排序字段
  if (sortKey.value === 'oldest') {
    filters.orderByColumn = 'publishTime'
    filters.isAsc = 'ascending'
  } else if (sortKey.value === 'reads') {
    filters.orderByColumn = 'readNum'
    filters.isAsc = 'descending'
  } else if (sortKey.value === 'likes') {
    filters.orderByColumn = 'likeNum'
    filters.isAsc = 'descending'
  }
  return filters
})

const { data: articleRes, refresh: refreshArticles, status: articleStatus } = await useFetch<{
  data?: { list?: Article[]; total?: number }
}>(`${config.public.apiBase}/api/post/article/guest/list`, {
  query: computed(() => ({
    ...feedFilters.value,
    pageNum: 1,
    pageSize: 10
  })),
  // 仅当游戏存在时才拉取文章列表，防止无效/不存在 id 落空透传拉出全站文章
  immediate: hasGame.value,
  watch: false,
  default: () => ({ data: { list: [] } })
})

// 筛选条件与首屏查询共用，加载更多时自动携带搜索与排序参数
const { articles, total, loading, loadError, finished, loadedMore, loadMore, reset } = useArticleFeed(
  articleRes,
  feedFilters
)

// 搜索/排序变化时仅在有效游戏下重拉首屏文章
watch([appliedKeyword, sortKey], () => {
  if (hasGame.value) {
    refreshArticles()
  }
})

// 关联文章总数徽标用游戏关联文章总数（guest 口径：已发布），不随搜索/排序的筛选结果变化
const articleTotal = computed(() => game.value.articleCount ?? total.value)

// SPA 切换游戏：先清空旧数据避免串游戏；无效 id 直接停在错误态不发请求，有效 id 先查游戏再拉文章
let switchSeq = 0
watch(validGameId, async (id) => {
  const seq = ++switchSeq
  if (keywordTimer) {
    clearTimeout(keywordTimer)
    keywordTimer = undefined
  }
  keyword.value = ''
  appliedKeyword.value = ''
  sortKey.value = 'latest'
  reset()
  gameRes.value = { data: null }
  articleRes.value = { data: { list: [] } }
  if (!id) {
    return
  }
  await refreshGame()
  if (seq !== switchSeq || !hasGame.value) {
    return
  }
  await refreshArticles()
})

const handleRowClick = (item: Article) => {
  return navigateTo({
    path: '/article/detail',
    query: {
      id: item.id
    }
  })
}
</script>

<style lang="less" scoped>
.game-header {
  margin-bottom: 24px;
  background-color: var(--color-surface);
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-md);
  overflow: hidden;

  .header-hero {
    display: flex;
    align-items: flex-start;
    gap: 20px;
    padding: 20px 24px 16px;
    background: linear-gradient(135deg, var(--color-primary-light) 0%, var(--color-surface) 62%);
  }

  .cover {
    flex-shrink: 0;
    width: 140px;
    height: 140px;
    border-radius: var(--radius-md);
    overflow: hidden;
    background-color: var(--color-bg);
    box-shadow: var(--shadow-2);

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      transition: transform 0.3s ease;
    }

    &:hover img {
      transform: scale(1.05);
    }

    .cover-placeholder {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-primary);
      background-color: var(--color-primary-light);
    }
  }

  .info {
    flex: 1;
    min-width: 0;

    .title-line {
      display: flex;
      align-items: baseline;
      gap: 12px;
      min-width: 0;
    }

    .title {
      flex-shrink: 0;
      margin: 0;
      font-size: 22px;
      font-weight: 600;
      line-height: 1.4;
      color: var(--color-text-1);
    }

    .title-version {
      flex-shrink: 0;
      margin-left: -6px;
      font-size: 12px;
      color: var(--color-text-3);
      white-space: nowrap;
    }

    .subtitle {
      flex: 1;
      min-width: 0;
      margin: 0;
      font-size: 13px;
      line-height: 1.4;
      color: var(--color-text-3);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .meta {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      grid-auto-flow: dense;
      gap: 14px 16px;
      margin-top: 14px;
    }

    .meta-item {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      font-size: 13px;
      line-height: 24px;
    }

    .age-text {
      font-weight: 600;
      white-space: nowrap;
    }

    .meta-label {
      flex: 0 0 48px;
      font-size: 12px;
      color: var(--color-text-3);
    }

    .meta-value {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--color-text-2);
    }

    .meta-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      min-width: 0;
    }

    .tag-link {
      display: inline-flex;
      cursor: pointer;
      transition: opacity 0.2s ease;

      &:hover {
        opacity: 0.8;
      }
    }

    .span-2 {
      grid-column: span 2;
    }
  }
}

.store-links {
  flex-shrink: 0;
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  max-width: 280px;
}

// 商店入口：与专栏详情右侧动作同款描边按钮
.store-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 14px;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-sm);
  background-color: transparent;
  font-size: 13px;
  color: var(--color-primary);
  transition: background-color 0.2s ease;

  &:hover {
    background-color: var(--color-primary-light);
  }
}

// 简介独立分区：分隔线 + 二级正文色；收起态 max-height 只作测量前的兜底，最终按二分结果精确截断
.desc {
  padding: 12px 24px 14px;
  border-top: 1px solid var(--color-border-light);

  .desc-text {
    margin: 0;
    font-size: 13px;
    line-height: 1.75;
    color: var(--color-text-2);
    white-space: pre-line;
    max-height: 3.5em;
    overflow: hidden;
  }

  .desc-toggle {
    margin: 0 0 0 6px;
    padding: 0;
    border: none;
    background: none;
    font-family: inherit;
    font-size: inherit;
    line-height: inherit;
    white-space: nowrap;
    color: var(--color-primary);
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }
  }

  &.expanded {
    .desc-text {
      max-height: none;
      overflow: visible;
    }

    .desc-toggle {
      // 末行太满放不下时由脚本加 inline-block 类
      &.toggle-wrapped {
        display: block;
        width: fit-content;
        margin-left: auto;
        margin-top: 2px;
      }
    }
  }
}

.feed-count {  display: inline-block;
  margin-left: 8px;
  padding: 0 6px;
  border-radius: var(--radius-sm);
  background-color: var(--color-primary-light);
  font-size: 12px;
  font-weight: 400;
  line-height: 18px;
  color: var(--color-primary);
  vertical-align: 2px;
}

// 文章流工具条：标题搜索 + 排序
.feed-header {
  flex-wrap: wrap;
  gap: 10px;

  .feed-tools {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }
}

.sort-select {
  min-width: 108px;
}

@media (max-width: 1100px) {
  .game-header .meta {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 640px) {
  .game-header {
    .header-hero {
      flex-wrap: wrap;
      gap: 14px;
      padding: 16px;
    }

    .store-links {
      max-width: none;
      justify-content: flex-start;
    }

    .cover {
      width: 104px;
      height: 104px;
    }

    .title-line {
      flex-wrap: wrap;
      gap: 0 8px;
    }

    .meta {
      grid-template-columns: minmax(0, 1fr);
      gap: 8px;
      margin-top: 10px;

      .span-2 {
        grid-column: 1 / -1;
      }
    }
  }

  .store-btn {
    order: 3;
  }

  .desc {
    padding: 14px 16px 16px;
  }

  .feed-header .feed-tools {
    width: 100%;
  }
}

// 游戏不存在 / 无效 id 错误态
.game-not-found {
  padding: 64px 24px;
  text-align: center;

  .not-found-title {
    margin: 0 0 8px;
    font-size: 18px;
    font-weight: 600;
    color: var(--color-text-1);
  }

  .not-found-desc {
    margin: 0 0 20px;
    font-size: 14px;
    color: var(--color-text-3);
  }

  .not-found-action {
    display: inline-block;
    padding: 7px 18px;
    border-radius: var(--radius-sm);
    background-color: var(--color-primary);
    font-size: 13px;
    color: #fff;
    transition: opacity 0.2s ease;

    &:hover {
      opacity: 0.9;
    }
  }
}
</style>