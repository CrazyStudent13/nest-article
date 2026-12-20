import { createHash } from 'crypto';

/**
 * 文章审核的纯函数工具：内容规范化、内容哈希、变更判定、JSON 列解析
 * 服务端各处（提交、人工审核、发布把关、存量回填）共用同一口径，保证文章行与快照算出的哈希一致
 */

/** 参与审核判定的内容字段：标题 / 简介 / 正文 / 封面（专栏归属、来源等元数据变更不算内容修改） */
export const AUDITABLE_KEYS = ['title', 'desc', 'content', 'cover'] as const;

export type AuditableKey = (typeof AUDITABLE_KEYS)[number];

export interface AuditableContent {
  title?: string | null;
  desc?: string | null;
  content?: string | null;
  cover?: string | null;
}

/** 单字段规范化：空值统一为空串，去首尾空白 */
const normalizeField = (value: unknown): string => (value === undefined || value === null ? '' : String(value).trim());

/**
 * 内容规范化：各字段去首尾空白，空值统一为空串
 */
export function normalizeContent(input: AuditableContent): Record<AuditableKey, string> {
  return {
    title: normalizeField(input.title),
    desc: normalizeField(input.desc),
    content: normalizeField(input.content),
    cover: normalizeField(input.cover),
  };
}

/**
 * 内容哈希：sha256(规范化 JSON)。键序固定，同一内容在文章行与审核快照上算出的值一致
 */
export function computeContentHash(input: AuditableContent): string {
  const content = normalizeContent(input);
  return createHash('sha256')
    .update(JSON.stringify({ title: content.title, desc: content.desc, content: content.content, cover: content.cover }))
    .digest('hex');
}

/**
 * 内容是否有实质变化：patch 只带部分字段，未带的沿用 current 的值
 * @param current 当前内容（文章行）
 * @param patch 更新请求携带的内容字段
 */
export function isContentChanged(current: AuditableContent, patch: AuditableContent): boolean {
  const before = normalizeContent(current);
  const merged: AuditableContent = { ...before };
  for (const key of AUDITABLE_KEYS) {
    if (patch[key] !== undefined) {
      merged[key] = patch[key];
    }
  }
  const after = normalizeContent(merged);
  return AUDITABLE_KEYS.some((key) => before[key] !== after[key]);
}

/**
 * 解析 JSON 列：TypeORM 实体读取时已是对象，原生 SQL / 部分驱动下是字符串，统一按值解析
 * @param value 列值
 * @param fallback 解析失败或为空时的回退值
 */
export function parseJsonColumn<T>(value: unknown, fallback: T): T {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  if (typeof value === 'object') {
    return value as T;
  }
  try {
    return JSON.parse(String(value)) as T;
  } catch {
    return fallback;
  }
}

/**
 * 统计正文里的图片数量：Markdown 图片语法与 <img> 标签都算
 * - 行内式 ![alt](url)
 * - 引用式 ![alt][ref] 与折叠引用式 ![alt][]（及快捷式 ![alt]）：须有对应的定义行 [ref]: url 才渲染成图片，
 *   只计能解析到定义的（没有定义的按普通文字渲染，不是图片）
 * 图片不在 AI 审核范围内，数量随审核详情返回，提醒审核人留意
 */
export function countContentImages(markdown?: string | null): number {
  const source = markdown || '';
  const inlineImages = source.match(/!\[[^\]]*\]\([^)]*\)/g)?.length ?? 0;
  const referenceImages = countReferenceImages(source);
  const htmlImages = source.match(/<img\b/gi)?.length ?? 0;
  return inlineImages + referenceImages + htmlImages;
}

/** 引用式链接的定义行：[label]: url，行首最多 3 个空格缩进（CommonMark 口径） */
const REFERENCE_DEFINITION_PATTERN = /^ {0,3}\[([^\]]+)\]:\s*\S/;
/** 引用式图片的使用处：![alt][ref] / ![alt][] / ![alt]；紧跟 ( 的是行内式，交给行内式的匹配，这里排除 */
const REFERENCE_IMAGE_PATTERN = /!\[([^\]]*)\](?!\()(?:\s*\[([^\]]*)\])?/g;

/** 引用标签归一：去首尾空白、连续空白压成一个、不区分大小写（CommonMark 链接标签口径） */
const normalizeReferenceLabel = (label: string): string => label.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * 统计引用式图片数量：引用须能解析到定义行才算图片；同一引用用几次算几张（渲染出几张）
 * @param source 正文（Markdown）
 */
function countReferenceImages(source: string): number {
  const definedLabels = new Set<string>();
  for (const line of source.split(/\r?\n/)) {
    const definition = REFERENCE_DEFINITION_PATTERN.exec(line);
    if (definition) {
      definedLabels.add(normalizeReferenceLabel(definition[1]));
    }
  }
  if (!definedLabels.size) {
    return 0;
  }

  let count = 0;
  let usage: RegExpExecArray | null;
  REFERENCE_IMAGE_PATTERN.lastIndex = 0;
  while ((usage = REFERENCE_IMAGE_PATTERN.exec(source))) {
    // 折叠引用式 / 快捷式的标签就是 alt 本身
    const label = normalizeReferenceLabel(usage[2] || usage[1]);
    if (definedLabels.has(label)) {
      count += 1;
    }
  }
  return count;
}
