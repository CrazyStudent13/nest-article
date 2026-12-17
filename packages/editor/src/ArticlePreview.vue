<!-- 文章预览共享组件：按文章详情页版式拼装标题/作者/发布时间/专栏/封面/正文（B 站风格）。
     正文渲染走 @nest-article/markdown，与前台文章页同一渲染栈（复制按钮/图片放大/mermaid 一致）。
     右侧栏默认内置作者卡 + 目录（两端同一套组件与版式），aside 插槽可追加宿主自定义内容；
     可选批注层（annotations）：在标题/简介/正文里定位摘录并高亮，左侧固定批注栏 + SVG 引线联动。
     批注只是通用展示能力（不感知审核业务）：卡片内容可用 #annotation-card 插槽完全自定义，
     色调/状态/是否定位到原文都由宿主传入的数据决定；不传 annotations 时版式与行为与以前完全一致。
     样式全部走 CSS 变量并带回退值，client 深浅主题与 admin 浅色主题均可直接使用；ESC/锁滚动随组件走。 -->
<template>
  <Teleport to="body">
    <div v-if="open" class="na-article-preview" role="dialog" aria-modal="true" aria-label="文章预览">
      <div class="na-article-preview-topbar">
        <span class="na-article-preview-flag">{{ flagText }}</span>
        <button class="na-article-preview-close" type="button" @click="close">关闭预览</button>
      </div>
      <div ref="scrollRef" class="na-article-preview-scroll">
        <div ref="layoutRef" class="na-article-preview-layout" :class="{ 'has-annotations': hasAnnotations }">
          <!-- 批注栏：固定在正文左侧（不是靠居中留白），引线用覆盖层 SVG 绘制 -->
          <aside v-if="hasAnnotations" class="na-annotation-rail" :aria-label="annotationTitle">
            <div class="na-annotation-rail__header">
              <slot name="annotations-header" :count="annotations.length">
                <span class="na-annotation-rail__title">{{ annotationTitle }}</span>
                <span class="na-annotation-rail__count">{{ annotations.length }} 条</span>
              </slot>
            </div>
            <div ref="cardsLayerRef" class="na-annotation-cards">
              <div
                v-for="(annotation, index) in annotations"
                :key="annotationKey(annotation.id)"
                class="na-annotation-card"
                :class="[
                  `na-annotation-card--${annotationTone(annotation)}`,
                  {
                    'is-active': activeKey === annotationKey(annotation.id),
                    'is-flash': flashKey === annotationKey(annotation.id),
                    'is-unlocated': !isLocated(annotation)
                  }
                ]"
                :data-annotation-key="annotationKey(annotation.id)"
                role="button"
                tabindex="0"
                @click="handleCardClick(annotation, index, $event)"
                @keydown="handleCardKeydown($event, annotation, index)"
              >
                <slot name="annotation-card" :annotation="annotation" :index="index" :order="displayOrder(annotation)" :active="activeKey === annotationKey(annotation.id)" :located="isLocated(annotation)">
                  <div class="na-annotation-card__head">
                    <span class="na-annotation-card__index">{{ displayOrder(annotation) }}</span>
                    <span v-if="annotation.label" class="na-annotation-card__label">{{ annotation.label }}</span>
                    <span v-if="annotation.statusText" class="na-annotation-card__status">{{ annotation.statusText }}</span>
                  </div>
                  <p class="na-annotation-card__quote">“{{ annotation.quote }}”</p>
                  <p v-if="annotation.note" class="na-annotation-card__note">{{ annotation.note }}</p>
                  <p v-if="!isLocated(annotation)" class="na-annotation-card__unlocated">未能在正文精确定位，可对照上方原文摘录查看</p>
                </slot>
              </div>
            </div>
          </aside>

          <article ref="panelRef" class="na-article-preview-panel" @click="handlePanelClick">
            <!-- 标题/简介由脚本写入 textContent，不让 Vue 托管文本节点：批注高亮会切分这里的文本节点 -->
            <h1 ref="titleRef" class="na-article-preview-title"></h1>
            <p v-if="descText" ref="descRef" class="na-article-preview-desc"></p>
            <div class="na-article-preview-meta">
              <span class="na-article-preview-author">{{ authorName || '佚名' }}</span>
              <span class="na-article-preview-meta-item">发布于 {{ displayTime }}</span>
              <span v-if="subjectTitle" class="na-article-preview-meta-item">{{ subjectTitle }}</span>
            </div>
            <img v-if="coverUrl" class="na-article-preview-cover" :src="coverUrl" :alt="title.trim() || '封面'" />
            <div ref="bodyRef" class="na-article-preview-body">
              <div class="markdown-body">
                <div v-html="html"></div>
              </div>
            </div>
          </article>
          <aside v-if="showAside" class="na-article-preview-aside">
            <PreviewAuthorCard
              v-if="showAuthorCard"
              :author-name="authorName"
              :avatar-url="authorAvatar"
              :href="authorHref"
              :stats="authorStats"
            />
            <ArticleToc
              v-if="hasToc"
              :content="content"
              container-selector=".na-article-preview-body"
              scroll-root-selector=".na-article-preview-scroll"
              :offset-top="24"
            />
            <slot name="aside" />
          </aside>

          <!-- 引线覆盖层：坐标与 layout 左上角对齐（1:1 CSS 像素）；窄屏切换为纵向批注列表时隐藏 -->
          <svg v-if="!narrowLayout && lines.length" class="na-annotation-lines" aria-hidden="true">
            <template v-for="line in lines" :key="line.key">
              <path
                :d="line.path"
                class="na-annotation-line"
                :class="[`na-annotation-line--${line.tone}`, { 'is-active': activeKey === line.key }]"
              />
              <circle
                :cx="line.x"
                :cy="line.y"
                r="3"
                class="na-annotation-line-dot"
                :class="[`na-annotation-line-dot--${line.tone}`, { 'is-active': activeKey === line.key }]"
              />
            </template>
          </svg>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import ClipboardJS from 'clipboard';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useSlots, watch } from 'vue';

import {
  bindImageLightbox,
  createMarkdownRenderer,
  extractMarkdownHeadings,
  isImageLightboxOpen,
  renderMermaidDiagrams
} from '@nest-article/markdown';

import ArticleToc from './ArticleToc.vue';
import PreviewAuthorCard from './PreviewAuthorCard.vue';
import {
  applyAnnotationHighlights,
  clearAnnotationHighlights,
  emptyHighlightState,
  normalizeAnnotationTone
} from './annotationAnchors';
import type { AnnotationHighlightState } from './annotationAnchors';
import type { ArticlePreviewAnnotation, ArticlePreviewAnnotationTone, PreviewAuthorStats } from './types';

interface Props {
  /** 遮罩显隐（支持 v-model:open） */
  open?: boolean;
  title?: string;
  /** 可选摘要（有值才显示在标题下方） */
  desc?: string;
  content?: string;
  /** 封面地址（相对/绝对由宿主补全，组件直接用于 img src） */
  coverUrl?: string;
  /** 作者昵称（右栏作者卡） */
  authorName?: string;
  /** 作者头像（相对/绝对由宿主补全） */
  authorAvatar?: string;
  /** 作者空间链接（client 传前台路由；admin 不传则作者区仅展示） */
  authorHref?: string;
  /** 作者统计（未传按 0 展示） */
  authorStats?: PreviewAuthorStats | null;
  /** 是否展示右栏作者卡，默认展示 */
  showAuthorCard?: boolean;
  /** 发布时间（如 "2026-11-27 10:30"）；缺省时按打开时刻定格，模拟发布后的展示 */
  publishTime?: string;
  /** 专栏名（有则显示在 meta 行） */
  subjectTitle?: string;
  /** 顶栏左侧说明文案，默认沿用普通发布预览的提示 */
  flagText?: string;
  /** 预览批注（传了非空数组才显示左侧批注栏与原文高亮） */
  annotations?: ArticlePreviewAnnotation[];
  /** 当前选中的批注 id（不传时为组件内部受控；支持 v-model:active-annotation-id） */
  activeAnnotationId?: string | number | null;
  /** 左侧批注栏标题 */
  annotationTitle?: string;
}

const props = withDefaults(defineProps<Props>(), {
  open: false,
  title: '',
  desc: '',
  content: '',
  coverUrl: '',
  authorName: '',
  authorAvatar: '',
  authorHref: '',
  authorStats: null,
  showAuthorCard: true,
  publishTime: '',
  subjectTitle: '',
  flagText: '预览 · 发布后的效果',
  annotations: () => [],
  activeAnnotationId: undefined,
  annotationTitle: '批注'
});

const slots = useSlots();

// 与详情页同口径：文章带标题大纲才展示目录
const hasToc = computed(() => extractMarkdownHeadings(props.content).length > 0);
const showAside = computed(() => props.showAuthorCard || hasToc.value || !!slots.aside);

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void;
  (e: 'update:activeAnnotationId', value: string | number | null): void;
  (e: 'annotation-click', payload: { annotation: ArticlePreviewAnnotation; index: number; source: 'card' | 'highlight' }): void;
}>();

const close = () => emit('update:open', false);

// ---------- 时间：有发布时间用发布者的，没有则打开时刻定格 ----------
const frozenTime = ref('');

const pad = (value: number) => String(value).padStart(2, '0');
const formatNow = () => {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
};

const displayTime = computed(() => props.publishTime || frozenTime.value);

// ---------- 正文渲染：与文章详情页同源（宿主需引入 @nest-article/markdown/style.css） ----------
const renderer = createMarkdownRenderer();
const html = computed(() => (props.content ? renderer.render(props.content) : ''));

const scrollRef = ref<HTMLElement | null>(null);
const layoutRef = ref<HTMLElement | null>(null);
const panelRef = ref<HTMLElement | null>(null);
const titleRef = ref<HTMLElement | null>(null);
const descRef = ref<HTMLElement | null>(null);
const bodyRef = ref<HTMLElement | null>(null);
const cardsLayerRef = ref<HTMLElement | null>(null);

const titleText = computed(() => props.title.trim() || '无标题');
const descText = computed(() => (props.desc || '').trim());

const annotationKey = (id: string | number) => String(id);
const annotationList = computed<ArticlePreviewAnnotation[]>(() => props.annotations || []);
const hasAnnotations = computed(() => annotationList.value.length > 0);
const annotationTone = (annotation: ArticlePreviewAnnotation): ArticlePreviewAnnotationTone => normalizeAnnotationTone(annotation.tone);

/** 标题 / 简介用 textContent 写入（不让 Vue 的文本节点被批注高亮替换掉） */
const syncTitleDesc = () => {
  if (titleRef.value) {
    titleRef.value.textContent = titleText.value;
  }
  if (descRef.value) {
    descRef.value.textContent = descText.value;
  }
};

// ---------- 批注高亮：只在标题/简介/正文中处理，不碰右侧作者卡/目录 ----------
let highlightState: AnnotationHighlightState = emptyHighlightState();
const locatedKeys = ref<Set<string>>(new Set());
const isLocated = (annotation: ArticlePreviewAnnotation) => locatedKeys.value.has(annotationKey(annotation.id));
const lines = ref<Array<{ key: string; tone: ArticlePreviewAnnotationTone; path: string; x: number; y: number }>>([]);
const narrowLayout = ref(false);
// 有定位时按正文从上到下的顺序给卡片排序/编号；未定位的排在最后
const orderedKeys = ref<string[]>([]);
const displayOrder = (annotation: ArticlePreviewAnnotation) => {
  const position = orderedKeys.value.indexOf(annotationKey(annotation.id));
  return position >= 0 ? position + 1 : annotationList.value.findIndex((item) => annotationKey(item.id) === annotationKey(annotation.id)) + 1;
};

// 受控/非受控的当前批注
const innerActiveKey = ref<string | null>(null);
const activeKey = computed<string | null>(() => {
  if (props.activeAnnotationId !== undefined) {
    return props.activeAnnotationId === null ? null : String(props.activeAnnotationId);
  }
  return innerActiveKey.value;
});

// 打开预览时若已指定选中批注，对应卡片闪两下提示位置（仅一次性，不随点击反复触发）
const FLASH_DURATION = 1100;
const flashKey = ref<string | null>(null);
let flashTimer: ReturnType<typeof setTimeout> | null = null;

const clearAnnotationFlash = () => {
  if (flashTimer) {
    clearTimeout(flashTimer);
    flashTimer = null;
  }
  flashKey.value = null;
};

const flashAnnotationCard = (key: string) => {
  clearAnnotationFlash();
  flashKey.value = key;
  flashTimer = setTimeout(() => {
    flashKey.value = null;
    flashTimer = null;
  }, FLASH_DURATION);
};

const syncActiveMarkClasses = () => {
  const key = activeKey.value;
  for (const [mark, keys] of highlightState.keysByMark) {
    mark.classList.toggle('is-active', !!key && keys.includes(key));
  }
};

// ---------- 引线布局：依据高亮 rect 与卡片 rect 计算卡片纵向位置和 SVG 曲线 ----------
let resizeObserver: ResizeObserver | null = null;
let layoutFrame = 0;
let refreshQueued = false;

const round = (value: number) => Math.round(value * 10) / 10;

const scheduleLayout = () => {
  if (typeof window === 'undefined' || layoutFrame) {
    return;
  }
  layoutFrame = window.requestAnimationFrame(() => {
    layoutFrame = 0;
    computeLayout();
  });
};

const computeLayout = () => {
  const layout = layoutRef.value;
  const layer = cardsLayerRef.value;
  if (!props.open || !layout || !layer || !annotationList.value.length) {
    lines.value = [];
    if (layer) {
      layer.style.minHeight = '';
    }
    return;
  }
  const cards = new Map<string, HTMLElement>();
  layer.querySelectorAll<HTMLElement>('.na-annotation-card').forEach((element) => {
    const key = element.dataset.annotationKey;
    if (key) {
      cards.set(key, element);
    }
  });
  if (narrowLayout.value) {
    lines.value = [];
    orderedKeys.value = [];
    layer.style.minHeight = '';
    for (const card of cards.values()) {
      card.style.top = '';
    }
    return;
  }

  const layoutRect = layout.getBoundingClientRect();
  const layerRect = layer.getBoundingClientRect();
  const gap = 12;
  interface AnchorItem {
    key: string;
    tone: ArticlePreviewAnnotationTone;
    height: number;
    desiredTop: number;
    order: number;
    markRect?: DOMRect;
    top?: number;
  }
  const anchored: AnchorItem[] = [];
  const unanchored: AnchorItem[] = [];
  let order = 0;
  for (const annotation of annotationList.value) {
    const key = annotationKey(annotation.id);
    const card = cards.get(key);
    if (!card) {
      continue;
    }
    const height = card.getBoundingClientRect().height;
    const tone = annotationTone(annotation);
    const firstMark = highlightState.marksByKey.get(key)?.[0];
    if (firstMark) {
      const rect = firstMark.getBoundingClientRect();
      anchored.push({
        key,
        tone,
        height,
        desiredTop: rect.top + rect.height / 2 - layerRect.top - height / 2,
        order: order++,
        markRect: rect
      });
    } else {
      unanchored.push({ key, tone, height, desiredTop: 0, order: order++ });
    }
  }
  anchored.sort((a, b) => a.desiredTop - b.desiredTop || a.order - b.order);
  orderedKeys.value = [...anchored.map((item) => item.key), ...unanchored.map((item) => item.key)];

  const tops = new Map<string, number>();
  let cursor = 0;
  for (const item of anchored) {
    const top = Math.max(cursor, Math.max(0, item.desiredTop));
    item.top = top;
    tops.set(item.key, top);
    cursor = top + item.height + gap;
  }
  for (const item of unanchored) {
    item.top = cursor;
    tops.set(item.key, cursor);
    cursor += item.height + gap;
  }

  for (const [key, card] of cards) {
    const top = tops.get(key);
    const next = top === undefined ? '' : `${round(top)}px`;
    if (card.style.top !== next) {
      card.style.top = next;
    }
  }
  const needed = Math.max(0, cursor - gap + 8);
  const minHeight = needed ? `${Math.round(needed)}px` : '';
  if (layer.style.minHeight !== minHeight) {
    layer.style.minHeight = minHeight;
  }

  const nextLines: Array<{ key: string; tone: ArticlePreviewAnnotationTone; path: string; x: number; y: number }> = [];
  for (const item of anchored) {
    if (!item.markRect || item.top === undefined) {
      continue;
    }
    const sx = layerRect.right - layoutRect.left + 3;
    const sy = layerRect.top + item.top + Math.min(item.height / 2, 30) - layoutRect.top;
    const ex = item.markRect.left - layoutRect.left - 4;
    const ey = item.markRect.top + item.markRect.height / 2 - layoutRect.top;
    const bend = Math.max(20, (ex - sx) * 0.5);
    const path = `M ${round(sx)} ${round(sy)} C ${round(sx + bend)} ${round(sy)}, ${round(ex - bend)} ${round(ey)}, ${round(ex)} ${round(ey)}`;
    nextLines.push({ key: item.key, tone: item.tone, path, x: round(ex), y: round(ey) });
  }
  lines.value = nextLines;
};

const applyHighlightsNow = () => {
  if (!props.open || !panelRef.value) {
    return;
  }
  syncTitleDesc();
  const markdownBody = bodyRef.value?.querySelector<HTMLElement>('.markdown-body') || null;
  highlightState = applyAnnotationHighlights(
    panelRef.value,
    [titleRef.value, descRef.value, markdownBody],
    annotationList.value
  );
  locatedKeys.value = new Set(highlightState.locatedKeys);
  syncActiveMarkClasses();
  scheduleLayout();
};

/** 清掉旧高亮后按最新数据重算（标题/简介/正文变化、批注增删改都走这里） */
const scheduleHighlightRefresh = () => {
  if (refreshQueued) {
    return;
  }
  refreshQueued = true;
  void nextTick(() => {
    refreshQueued = false;
    if (!props.open) {
      return;
    }
    applyHighlightsNow();
    observeLayoutTargets();
  });
};

const observeLayoutTargets = () => {
  if (typeof ResizeObserver === 'undefined') {
    return;
  }
  if (!resizeObserver) {
    resizeObserver = new ResizeObserver(() => scheduleLayout());
  }
  resizeObserver.disconnect();
  const targets: Element[] = [];
  if (panelRef.value) {
    targets.push(panelRef.value);
  }
  const layer = cardsLayerRef.value;
  if (layer) {
    targets.push(layer);
    layer.querySelectorAll<HTMLElement>('.na-annotation-card').forEach((card) => targets.push(card));
  }
  for (const target of targets) {
    resizeObserver.observe(target);
  }
};

const scrollToAnnotationInternal = (key: string, smooth: boolean) => {
  const scroll = scrollRef.value;
  const mark = highlightState.marksByKey.get(key)?.[0];
  if (!scroll || !mark) {
    return;
  }
  const scrollRect = scroll.getBoundingClientRect();
  const markRect = mark.getBoundingClientRect();
  const target = scroll.scrollTop + (markRect.top - scrollRect.top) - scroll.clientHeight / 2 + markRect.height / 2;
  if (typeof scroll.scrollTo === 'function') {
    scroll.scrollTo({ top: Math.max(0, target), behavior: smooth ? 'smooth' : 'auto' });
  } else {
    scroll.scrollTop = Math.max(0, target);
  }
};

/** 供宿主调用：滚到指定批注的原文位置（如中间命中列表点「查看详情」） */
const scrollToAnnotation = (id: string | number) => {
  const key = String(id);
  void nextTick(() => {
    if (!props.open) {
      return;
    }
    if (!highlightState.locatedKeys.has(key) && annotationList.value.some((item) => annotationKey(item.id) === key)) {
      applyHighlightsNow();
    }
    computeLayout();
    scrollToAnnotationInternal(key, true);
  });
};

const activateAnnotation = (annotation: ArticlePreviewAnnotation, index: number, source: 'card' | 'highlight') => {
  const key = annotationKey(annotation.id);
  if (props.activeAnnotationId === undefined) {
    innerActiveKey.value = key;
  }
  emit('update:activeAnnotationId', annotation.id);
  emit('annotation-click', { annotation, index, source });
  syncActiveMarkClasses();
};

const handleCardClick = (annotation: ArticlePreviewAnnotation, index: number, event: MouseEvent) => {
  const target = event.target as Element | null;
  if (target?.closest('button, textarea, input, select, a, label, [contenteditable="true"], [data-annotation-select="ignore"]')) {
    return;
  }
  activateAnnotation(annotation, index, 'card');
};

const handleCardKeydown = (event: KeyboardEvent, annotation: ArticlePreviewAnnotation, index: number) => {
  if (event.target !== event.currentTarget) {
    return;
  }
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    activateAnnotation(annotation, index, 'card');
  }
};

const handlePanelClick = (event: MouseEvent) => {
  const target = event.target as Element | null;
  const mark = target?.closest<HTMLElement>('.na-annotation-mark');
  if (!mark) {
    return;
  }
  const keys = highlightState.keysByMark.get(mark);
  if (!keys?.length) {
    return;
  }
  // 高亮片段可能在链接 / 图片等可点击内容里：点批注高亮只做选中，不触发宿主内容本身的跳转
  event.preventDefault();
  event.stopPropagation();
  const key = keys[0];
  const index = annotationList.value.findIndex((item) => annotationKey(item.id) === key);
  if (index >= 0) {
    activateAnnotation(annotationList.value[index], index, 'highlight');
  }
};

// ---------- 复制按钮 / 图片放大 / mermaid：绑定在预览正文根上，避免误伤遮罩后的编辑器 ----------
let clipboard: ClipboardJS | null = null;
let unbindLightbox: (() => void) | null = null;

const teardownBindings = () => {
  clipboard?.destroy();
  clipboard = null;
  unbindLightbox?.();
  unbindLightbox = null;
};

const teardownAnnotationDom = () => {
  if (layoutFrame && typeof window !== 'undefined') {
    window.cancelAnimationFrame(layoutFrame);
  }
  layoutFrame = 0;
  refreshQueued = false;
  resizeObserver?.disconnect();
  resizeObserver = null;
  clearAnnotationFlash();
  clearAnnotationHighlights(panelRef.value);
  highlightState = emptyHighlightState();
  locatedKeys.value = new Set();
  lines.value = [];
  orderedKeys.value = [];
  if (cardsLayerRef.value) {
    cardsLayerRef.value.style.minHeight = '';
  }
};

const renderMermaid = async () => {
  const body = bodyRef.value;
  if (!body || !body.querySelector('.mermaid')) {
    return;
  }
  try {
    await renderMermaidDiagrams(body);
  } catch (error) {
    console.warn('[ArticlePreview] mermaid 渲染失败:', error);
  }
};

const bindBody = async () => {
  await nextTick();
  const body = bodyRef.value;
  if (!body || !props.open) {
    return;
  }
  syncTitleDesc();
  unbindLightbox = bindImageLightbox(body);
  clipboard = new ClipboardJS('.copy-btn', { container: body });
  clipboard.on('success', (event) => {
    event.clearSelection();
    const trigger = event.trigger as HTMLElement | undefined;
    if (trigger) {
      trigger.textContent = '已复制';
      trigger.classList.add('copied');
      setTimeout(() => {
        trigger.textContent = '复制';
        trigger.classList.remove('copied');
      }, 1500);
    }
  });
  clipboard.on('error', (event) => {
    console.error('Action:', event.action);
    console.error('Trigger:', event.trigger);
  });
  await renderMermaid();
  if (!props.open) {
    return;
  }
  updateNarrowLayout();
  applyHighlightsNow();
  observeLayoutTargets();
  if (activeKey.value) {
    const key = activeKey.value;
    await nextTick();
    scrollToAnnotationInternal(key, false);
    if (props.open && activeKey.value === key) {
      flashAnnotationCard(key);
    }
  }
};

// ---------- 显隐副作用：定格时间、锁 body 滚动、绑定/解绑正文交互 ----------
// 只还原自己加上的锁，避免退出预览时误清掉其他弹窗（如 Element Dialog）的滚动锁
let scrollLocked = false;

const unlockScroll = () => {
  if (scrollLocked && typeof document !== 'undefined') {
    document.body.style.overflow = '';
    scrollLocked = false;
  }
};

const updateNarrowLayout = () => {
  narrowLayout.value = typeof window !== 'undefined' && window.matchMedia('(max-width: 959px)').matches;
};

const handleWindowResize = () => {
  updateNarrowLayout();
  scheduleLayout();
};

watch(
  () => props.open,
  (open) => {
    if (open) {
      if (typeof document !== 'undefined') {
        document.body.style.overflow = 'hidden';
        scrollLocked = true;
      }
      frozenTime.value = formatNow();
      void bindBody();
    } else {
      unlockScroll();
      teardownBindings();
      teardownAnnotationDom();
    }
  },
  { immediate: true }
);

// 预览开着时内容理论上不变，兜底处理外部异步回填（如编辑模式详情加载完成）
watch(
  () => props.content,
  () => {
    if (!props.open) {
      return;
    }
    void nextTick(async () => {
      await renderMermaid();
      if (!props.open) {
        return;
      }
      applyHighlightsNow();
      observeLayoutTargets();
    });
  }
);

// 标题/简介：先写回纯文本（会清掉上次高亮），再按最新文本重定位批注
watch(
  [titleText, descText],
  () => {
    if (!props.open) {
      return;
    }
    syncTitleDesc();
    scheduleHighlightRefresh();
  },
  { flush: 'post' }
);

watch(
  () => props.annotations,
  () => {
    if (props.open) {
      scheduleHighlightRefresh();
    }
  },
  { deep: true }
);

watch(
  () => props.activeAnnotationId,
  (value) => {
    if (!props.open) {
      return;
    }
    syncActiveMarkClasses();
    if (value === null || value === undefined) {
      return;
    }
    void nextTick(() => {
      if (!props.open) {
        return;
      }
      if (!highlightState.locatedKeys.has(String(value))) {
        applyHighlightsNow();
      }
      computeLayout();
      scrollToAnnotationInternal(String(value), true);
    });
  }
);

// ---------- ESC 关闭（lightbox 开着时让位：一次 ESC 只关一层） ----------
const handleKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && props.open && !isImageLightboxOpen()) {
    close();
  }
};

onMounted(() => {
  document.addEventListener('keydown', handleKeydown);
  window.addEventListener('resize', handleWindowResize);
  updateNarrowLayout();
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleKeydown);
  window.removeEventListener('resize', handleWindowResize);
  teardownBindings();
  teardownAnnotationDom();
  unlockScroll();
});

defineExpose({ scrollToAnnotation });
</script>

<style lang="less" scoped>
// ---------- 文章预览遮罩：版式对齐详情页；颜色/圆角走宿主变量并带 client 浅色主题回退值 ----------
.na-article-preview {
  position: fixed;
  inset: 0;
  z-index: 2800; // 低于 markdown lightbox（3000），预览内图片仍可放大
  display: flex;
  flex-direction: column;
  background-color: var(--color-bg, #f7f8fa);
}

.na-article-preview-topbar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 52px;
  padding: 0 20px;
  background-color: var(--color-surface, #ffffff);
  border-bottom: 1px solid var(--color-border-light, #f0f1f3);

  .na-article-preview-flag {
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-2, #4e5969);
  }

  .na-article-preview-close {
    padding: 5px 14px;
    border: 1px solid var(--color-border-light, #f0f1f3);
    border-radius: var(--radius-sm, 4px);
    background-color: transparent;
    font-size: 13px;
    color: var(--color-text-2, #4e5969);
    cursor: pointer;
    transition:
      color 0.2s ease,
      border-color 0.2s ease;

    &:hover {
      color: var(--color-primary, #4f6bff);
      border-color: var(--color-primary, #4f6bff);
    }
  }
}

.na-article-preview-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  // 顶部留白用 layout 的 margin 而非容器 padding：Chrome 的 sticky 约束线从滚动容器内容边起算，
  // padding-top + sticky top 会叠加把右栏在初始状态推低（右栏与正文卡片顶部错位）
  padding: 0 16px 48px;
}

// 两栏布局对齐详情页：正文卡片 + 右栏插槽（窄屏隐藏右栏）；有批注时在左侧再加固定批注栏
.na-article-preview-layout {
  position: relative;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  gap: 24px;
  margin-top: 32px;
}

.na-article-preview-panel {
  flex: 1;
  min-width: 0;
  max-width: 820px;
  padding: 36px 44px;
  background-color: var(--color-surface, #ffffff);
  border: 1px solid var(--color-border-light, #f0f1f3);
  border-radius: var(--radius-md, 12px);
}

.na-article-preview-aside {
  position: sticky;
  top: 24px;
  flex-shrink: 0;
  width: 240px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.na-article-preview-title {
  font-size: 28px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--color-text-1, #1f2329);
  margin-bottom: 16px;
}

.na-article-preview-desc {
  margin: -6px 0 16px;
  font-size: 15px;
  line-height: 1.7;
  white-space: pre-wrap;
  color: var(--color-text-2, #4e5969);
  overflow-wrap: anywhere;
}

.na-article-preview-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 16px;
  padding-bottom: 18px;
  margin-bottom: 24px;
  border-bottom: 1px solid var(--color-border-light, #f0f1f3);
  font-size: 13px;
  color: var(--color-text-3, #86909c);

  .na-article-preview-author {
    font-weight: 600;
    color: var(--color-text-1, #1f2329);
  }
}

.na-article-preview-cover {
  width: 100%;
  max-height: 440px;
  object-fit: cover;
  border-radius: var(--radius-md, 12px);
  margin-bottom: 24px;
}

// ---------- 批注栏 ----------
.na-annotation-rail {
  flex: 0 0 280px;
  width: 280px;
  align-self: stretch;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.na-annotation-rail__header {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  margin-bottom: 10px;
  padding: 0 2px;
  font-size: 13px;
  color: var(--color-text-2, #4e5969);
}

.na-annotation-rail__title {
  font-size: 15px;
  font-weight: 600;
  color: var(--color-text-1, #1f2329);
}

.na-annotation-rail__count {
  font-size: 12px;
  color: var(--color-text-3, #86909c);
}

.na-annotation-cards {
  position: relative;
  flex: 1;
  min-height: 0;
}

.na-annotation-card {
  --na-tone: #e5484d;
  --na-tone-soft: rgba(229, 72, 77, 0.12);
  --na-tone-soft-strong: rgba(229, 72, 77, 0.24);
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  box-sizing: border-box;
  padding: 11px 13px 12px;
  color: var(--color-text-2, #4e5969);
  font-size: 13px;
  line-height: 1.62;
  background-color: var(--color-surface, #ffffff);
  border: 1px solid var(--color-border-light, #e5e6eb);
  border-left: 3px solid var(--na-tone);
  border-radius: 10px;
  box-shadow: 0 1px 2px rgba(31, 35, 41, 0.04);
  cursor: pointer;
  outline: none;
  overflow-wrap: anywhere;
  transition:
    box-shadow 0.18s ease,
    border-color 0.18s ease,
    opacity 0.18s ease;

  &--danger {
    --na-tone: #e5484d;
    --na-tone-soft: rgba(229, 72, 77, 0.12);
    --na-tone-soft-strong: rgba(229, 72, 77, 0.24);
  }

  &--warning {
    --na-tone: #d97706;
    --na-tone-soft: rgba(217, 119, 6, 0.12);
    --na-tone-soft-strong: rgba(217, 119, 6, 0.24);
  }

  &--info {
    --na-tone: #4f6bff;
    --na-tone-soft: rgba(79, 107, 255, 0.12);
    --na-tone-soft-strong: rgba(79, 107, 255, 0.22);
  }

  &--muted {
    --na-tone: #86909c;
    --na-tone-soft: rgba(134, 144, 156, 0.12);
    --na-tone-soft-strong: rgba(134, 144, 156, 0.22);
  }

  &:hover {
    box-shadow: 0 3px 10px rgba(31, 35, 41, 0.08);
  }

  &.is-active {
    border-color: var(--na-tone);
    box-shadow: 0 0 0 2px var(--na-tone-soft);
  }

  // 打开带选中批注的预览时闪两下：红色背景 + 红圈脉冲，独立于卡片自身 tone
  &.is-flash {
    animation: na-annotation-card-flash 1s ease-in-out 1;
  }

  &.is-unlocated {
    border-left-style: dashed;
  }
}

@keyframes na-annotation-card-flash {
  0%,
  34%,
  74%,
  100% {
    border-color: var(--na-tone);
    background-color: var(--color-surface, #ffffff);
    box-shadow: 0 0 0 2px var(--na-tone-soft);
  }

  8%,
  18%,
  45%,
  55% {
    border-color: #e5484d;
    background-color: rgba(229, 72, 77, 0.34);
    box-shadow: 0 0 0 3px rgba(229, 72, 77, 0.42);
  }
}

@media (prefers-reduced-motion: reduce) {
  .na-annotation-card.is-flash {
    animation: none;
    border-color: #e5484d;
    background-color: rgba(229, 72, 77, 0.34);
  }
}

.na-annotation-card__head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
}

.na-annotation-card__index {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  box-sizing: border-box;
  font-size: 12px;
  font-weight: 600;
  line-height: 20px;
  color: var(--na-tone);
  background-color: var(--na-tone-soft);
  border-radius: 10px;
}

.na-annotation-card__label {
  font-weight: 600;
  color: var(--color-text-1, #1f2329);
}

.na-annotation-card__status {
  margin-left: auto;
  font-size: 12px;
  color: var(--na-tone);
}

.na-annotation-card__quote {
  margin: 8px 0 0;
  padding-left: 8px;
  border-left: 2px solid var(--na-tone-soft-strong);
  font-size: 12px;
  line-height: 1.6;
  color: var(--color-text-3, #86909c);
  white-space: pre-wrap;
}

.na-annotation-card__note {
  margin: 6px 0 0;
  color: var(--color-text-1, #1f2329);
  white-space: pre-wrap;
}

.na-annotation-card__unlocated {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--na-tone);
}

// ---------- 连接线 ----------
.na-annotation-lines {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
  z-index: 4;
}

.na-annotation-line {
  fill: none;
  stroke: var(--na-tone, #e5484d);
  stroke-width: 1.25;
  stroke-linecap: round;
  opacity: 0.42;
  transition:
    opacity 0.15s ease,
    stroke-width 0.15s ease;

  &--danger {
    --na-tone: #e5484d;
  }

  &--warning {
    --na-tone: #d97706;
  }

  &--info {
    --na-tone: #4f6bff;
  }

  &--muted {
    --na-tone: #86909c;
  }

  &.is-active {
    stroke-width: 2;
    opacity: 0.95;
  }
}

.na-annotation-line-dot {
  fill: var(--na-tone, #e5484d);
  opacity: 0.65;

  &--danger {
    --na-tone: #e5484d;
  }

  &--warning {
    --na-tone: #d97706;
  }

  &--info {
    --na-tone: #4f6bff;
  }

  &--muted {
    --na-tone: #86909c;
  }

  &.is-active {
    opacity: 1;
  }
}

@media (max-width: 1299px) and (min-width: 960px) {
  .na-annotation-rail {
    flex-basis: 232px;
    width: 232px;
  }

  .na-article-preview-layout.has-annotations {
    gap: 18px;
  }
}

@media (max-width: 1000px) {
  .na-article-preview-aside {
    display: none;
  }
}

// 窄屏没有左侧空间：批注改为正文上方的纵向列表（不画引线，由脚本清掉绝对定位）
@media (max-width: 959px) {
  .na-article-preview-layout.has-annotations {
    flex-direction: column;
    align-items: stretch;
    gap: 16px;
  }

  .na-annotation-rail {
    flex: none;
    width: 100%;
  }

  .na-annotation-rail__header {
    margin-bottom: 0;
  }

  .na-annotation-cards {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .na-annotation-card {
    position: static;
  }

  .na-annotation-lines {
    display: none;
  }
}

@media (max-width: 640px) {
  .na-article-preview-panel {
    padding: 24px 20px;
  }

  .na-article-preview-title {
    font-size: 22px;
  }
}
</style>

<style lang="less">
// 原文高亮 <mark> 是在脚本里动态创建并插入的（不带 Vue scoped 属性），样式必须写成全局；
// 类名统一 .na-annotation-mark 前缀，只作用于本组件生成的标记，不影响宿主。
// 选择器带 .na-article-preview 前缀提高优先级：正文 markdown 样式里 .markdown-body mark 自带黄色底，
// 需要覆盖它（尤其是链接、引用块里的命中片段）。
.na-article-preview mark.na-annotation-mark {
  --na-tone: #e5484d;
  --na-tone-soft: rgba(229, 72, 77, 0.16);
  --na-tone-soft-strong: rgba(229, 72, 77, 0.32);
  padding: 0 0.02em;
  color: inherit;
  background-color: var(--na-tone-soft);
  border-bottom: 2px solid var(--na-tone);
  border-radius: 2px;
  cursor: pointer;
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
  transition:
    background-color 0.15s ease,
    box-shadow 0.15s ease;

  &.na-annotation-mark--danger {
    --na-tone: #e5484d;
    --na-tone-soft: rgba(229, 72, 77, 0.16);
    --na-tone-soft-strong: rgba(229, 72, 77, 0.34);
  }

  &.na-annotation-mark--warning {
    --na-tone: #d97706;
    --na-tone-soft: rgba(217, 119, 6, 0.16);
    --na-tone-soft-strong: rgba(217, 119, 6, 0.34);
  }

  &.na-annotation-mark--info {
    --na-tone: #4f6bff;
    --na-tone-soft: rgba(79, 107, 255, 0.14);
    --na-tone-soft-strong: rgba(79, 107, 255, 0.3);
  }

  &.na-annotation-mark--muted {
    --na-tone: #86909c;
    --na-tone-soft: rgba(134, 144, 156, 0.16);
    --na-tone-soft-strong: rgba(134, 144, 156, 0.3);
  }

  &:hover,
  &.is-active {
    background-color: var(--na-tone-soft-strong);
  }

  &.is-active {
    box-shadow: 0 0 0 2px var(--na-tone-soft);
  }
}
</style>
