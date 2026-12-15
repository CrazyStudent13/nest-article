/**
 * ArticlePreview 批注定位工具（与具体业务无关）：
 * 把批注的原文摘录在渲染后的 DOM 文本里定位出来，并给命中的文本片段套上 <mark>。
 *
 * 比对口径与审核 AI 命中的服务端校验一致：忽略全部空白（模型摘录可能压掉换行/多敲空格）。
 * 只在 Vue 不托管子节点的位置操作 DOM（标题 / 简介由本组件用 textContent 写入，正文是 v-html）。
 */
import type { ArticlePreviewAnnotation, ArticlePreviewAnnotationTone } from './types';

const MARK_CLASS = 'na-annotation-mark';

/** 跳过的区域：按钮、图标（svg）、公式（katex 会同时渲染可读层与 MathML，避免重复匹配） */
const SKIP_ANCESTOR_SELECTOR = 'button, svg, .katex, script, style, noscript';

const TONE_PRIORITY: Record<ArticlePreviewAnnotationTone, number> = {
  danger: 0,
  warning: 1,
  info: 2,
  muted: 3
};

/** 归一化批注色调；未知取值按默认的 danger 处理 */
export const normalizeAnnotationTone = (tone?: string): ArticlePreviewAnnotationTone =>
  tone === 'warning' || tone === 'info' || tone === 'muted' ? tone : 'danger';

/** 去掉全部空白（与服务端 stripWhitespace 同口径） */
export const stripAnnotationWhitespace = (value: string): string => value.replace(/\s+/g, '');

interface TextOrigin {
  node: Text;
  offset: number;
}

interface TextRangePart {
  node: Text;
  start: number;
  end: number;
}

export interface LocatedAnnotation {
  key: string;
  tone: ArticlePreviewAnnotationTone;
  ranges: TextRangePart[];
}

/** 收集可参与定位的文本节点（按文档顺序，title → desc → body） */
const collectTextNodes = (roots: Array<HTMLElement | null | undefined>): Text[] => {
  const nodes: Text[] = [];
  for (const root of roots) {
    if (!root) {
      continue;
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let current = walker.nextNode();
    while (current) {
      const text = current as Text;
      const parent = text.parentElement;
      if (text.data && parent && !parent.closest(SKIP_ANCESTOR_SELECTOR)) {
        nodes.push(text);
      }
      current = walker.nextNode();
    }
  }
  return nodes;
};

/**
 * 在 textRoots 的可见文本里定位每条批注的摘录。
 * occurrence 对应“同一摘录在整份预览中的第几次出现”，缺省取第一处；找不到则不产出定位（调用方展示为未定位批注）。
 */
export const locateAnnotations = (
  textRoots: Array<HTMLElement | null | undefined>,
  annotations: ArticlePreviewAnnotation[]
): LocatedAnnotation[] => {
  const nodes = collectTextNodes(textRoots);
  const chars: string[] = [];
  const origins: TextOrigin[] = [];
  for (const node of nodes) {
    const data = node.data;
    for (let i = 0; i < data.length; i += 1) {
      const ch = data[i];
      if (/\s/.test(ch)) {
        continue;
      }
      chars.push(ch);
      origins.push({ node, offset: i });
    }
  }
  const normalizedText = chars.join('');
  if (!normalizedText) {
    return [];
  }

  const located: LocatedAnnotation[] = [];
  for (const annotation of annotations) {
    const key = String(annotation.id);
    const quote = stripAnnotationWhitespace(annotation.quote || '');
    if (!quote) {
      continue;
    }
    // 找出全部不重叠出现位置
    const matches: number[] = [];
    let from = normalizedText.indexOf(quote);
    while (from >= 0) {
      matches.push(from);
      from = normalizedText.indexOf(quote, from + quote.length);
    }
    if (!matches.length) {
      continue;
    }
    const hint = annotation.occurrence;
    const matchIndex = typeof hint === 'number' && Number.isInteger(hint) && hint >= 0 && hint < matches.length ? hint : 0;
    const start = matches[matchIndex];
    const end = start + quote.length;

    // 归一化位置 → 原文本节点偏移；同一节点内的片段合并成一段（包含中间被忽略的空白）
    const ranges: TextRangePart[] = [];
    let current: TextRangePart | null = null;
    for (let i = start; i < end; i += 1) {
      const origin = origins[i];
      if (current && current.node === origin.node) {
        current.end = origin.offset + 1;
        continue;
      }
      current = { node: origin.node, start: origin.offset, end: origin.offset + 1 };
      ranges.push(current);
    }
    located.push({ key, tone: normalizeAnnotationTone(annotation.tone), ranges });
  }
  return located;
};

export interface AnnotationHighlightState {
  /** 成功在正文里定位到（会高亮）的批注 key */
  locatedKeys: Set<string>;
  /** 每条批注对应的 <mark> 元素（同一条可能因跨粗体/链接等被切成多个） */
  marksByKey: Map<string, HTMLElement[]>;
  /** 每个 <mark> 覆盖的批注 key（可能同时高亮多条重叠批注） */
  keysByMark: Map<HTMLElement, string[]>;
  /** 本次创建的全部 <mark>（用于清理/切换 active） */
  marks: HTMLElement[];
}

export const emptyHighlightState = (): AnnotationHighlightState => ({
  locatedKeys: new Set(),
  marksByKey: new Map(),
  keysByMark: new Map(),
  marks: []
});

/** 把所有批注高亮恢复成普通文本并合并回原文本节点 */
export const clearAnnotationHighlights = (root: HTMLElement | null | undefined): void => {
  if (!root) {
    return;
  }
  const marks = Array.from(root.querySelectorAll<HTMLElement>(`mark.${MARK_CLASS}`));
  const parents = new Set<Node>();
  for (const mark of marks) {
    const parent = mark.parentNode;
    if (!parent) {
      continue;
    }
    parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
    parents.add(parent);
  }
  for (const parent of parents) {
    parent.normalize();
  }
};

/**
 * 清掉旧高亮后按当前 annotations 重新套上 <mark>（不修改原文文字，只切分文本节点）。
 * annotations 为空或全部定位不到时返回空状态。
 */
export const applyAnnotationHighlights = (
  root: HTMLElement | null | undefined,
  textRoots: Array<HTMLElement | null | undefined>,
  annotations: ArticlePreviewAnnotation[]
): AnnotationHighlightState => {
  clearAnnotationHighlights(root);
  const state = emptyHighlightState();
  if (!root || !annotations.length) {
    return state;
  }
  const located = locateAnnotations(textRoots, annotations);
  if (!located.length) {
    return state;
  }
  for (const item of located) {
    state.locatedKeys.add(item.key);
  }

  // 按文本节点汇总所有覆盖区间 → 切分点 → 每段取覆盖它的批注（支持多条批注部分重叠）
  const byNode = new Map<Text, Array<{ key: string; tone: ArticlePreviewAnnotationTone; start: number; end: number }>>();
  for (const item of located) {
    for (const range of item.ranges) {
      const list = byNode.get(range.node) || [];
      list.push({ key: item.key, tone: item.tone, start: range.start, end: range.end });
      byNode.set(range.node, list);
    }
  }

  for (const [node, entries] of byNode) {
    const parent = node.parentNode;
    if (!parent) {
      continue;
    }
    const data = node.data;
    const cuts = new Set<number>([0, data.length]);
    for (const entry of entries) {
      cuts.add(Math.max(0, Math.min(data.length, entry.start)));
      cuts.add(Math.max(0, Math.min(data.length, entry.end)));
    }
    const points = Array.from(cuts).sort((a, b) => a - b);
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < points.length - 1; i += 1) {
      const segStart = points[i];
      const segEnd = points[i + 1];
      if (segEnd <= segStart) {
        continue;
      }
      const covering = entries.filter((entry) => entry.start <= segStart && entry.end >= segEnd);
      if (!covering.length) {
        fragment.appendChild(document.createTextNode(data.slice(segStart, segEnd)));
        continue;
      }
      // 重叠时取优先级最高的色调（danger > warning > info > muted）
      const tone = covering.reduce<ArticlePreviewAnnotationTone>(
        (best, entry) => (TONE_PRIORITY[entry.tone] < TONE_PRIORITY[best] ? entry.tone : best),
        covering[0].tone
      );
      const keys = Array.from(new Set(covering.map((entry) => entry.key)));
      const mark = document.createElement('mark');
      mark.className = `${MARK_CLASS} ${MARK_CLASS}--${tone}`;
      mark.textContent = data.slice(segStart, segEnd);
      fragment.appendChild(mark);
      state.marks.push(mark);
      state.keysByMark.set(mark, keys);
      for (const key of keys) {
        const list = state.marksByKey.get(key) || [];
        list.push(mark);
        state.marksByKey.set(key, list);
      }
    }
    parent.replaceChild(fragment, node);
  }
  return state;
};
