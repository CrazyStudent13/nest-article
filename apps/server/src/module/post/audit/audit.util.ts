import { createHash } from 'crypto';
import { ARTICLE_SCHEDULE_MAX_LEAD_MS, ARTICLE_SCHEDULE_MIN_LEAD_MS, ARTICLE_SCHEDULE_WINDOW_LABEL, AuditStatusEnum, PublishStatusEnum } from '@nest-article/shared';

/**
 * 文章审核的纯函数工具：内容规范化、内容哈希、变更判定、JSON 列解析、定时发布判定
 * 服务端各处（提交、人工审核、发布把关、存量回填、定时发布）共用同一口径，保证文章行与快照算出的哈希一致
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

/** 定时发布时间不在可选窗口内时的提示（提交审核与过审后改时间共用） */
export const SCHEDULE_WINDOW_MESSAGE = `定时发布时间须在 ${ARTICLE_SCHEDULE_WINDOW_LABEL}`;

/**
 * 定时发布时间是否落在可选窗口内（now + 8 小时 ~ now + 7 天，含边界）
 * @param time 待校验的定时时间
 * @param now 基准时间（默认当前）
 */
export function isScheduleTimeInWindow(time: Date, now: Date = new Date()): boolean {
  const lead = time.getTime() - now.getTime();
  return lead >= ARTICLE_SCHEDULE_MIN_LEAD_MS && lead <= ARTICLE_SCHEDULE_MAX_LEAD_MS;
}

/**
 * 文章是否处于「待发布（定时）」：内容已过审、等待到点
 * （publish_status=1 待发布 + audit_status=2 审核通过 + 定时时间非空；定时时间非空当且仅当处于该状态）。
 * 该状态下内容对作者锁定——到点发出去的必须是过审的那份
 * @param article 文章行（或等价字段的局部对象）
 */
export function isSchedulePending(article: { publishStatus?: string | null; auditStatus?: string | null; scheduledPublishTime?: Date | string | null } | null | undefined): boolean {
  return !!article?.scheduledPublishTime && article.publishStatus === PublishStatusEnum.PENDING && article.auditStatus === AuditStatusEnum.APPROVED;
}

/** 站点时区偏移（+08:00，与 TypeORM 连接的 timezone 一致） */
const SITE_OFFSET_MS = 8 * 60 * 60 * 1000;

/**
 * 定时发布时间的展示文案（YYYY-MM-DD HH:mm，站点时区）
 * 不用 dayjs：插件在 common/utils 里按模块加载顺序扩展，直接引 dayjs 可能拿不到时区能力；
 * 站点时区固定无夏令时，按偏移读 UTC 字段即可
 * @param time 定时时间
 */
export function formatScheduleTime(time: Date | string): string {
  const shifted = new Date(new Date(time).getTime() + SITE_OFFSET_MS);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())} ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
}

/** 审核结论缓存（文章表 audit_* 四列的回写值） */
export interface AuditOutcome {
  status: AuditStatusEnum;
  auditUserId?: number | null;
  auditTime?: Date | null;
  auditRemark?: string | null;
}

/**
 * 首次发布的提交被撤回 / 驳回 / 取消定时后文章应回到的状态：
 * 从未发布过（无发布时间）→ 草稿；曾经发布过 → 已下架
 * - 驳回：审核结论缓存记为未通过，带审核人与驳回理由
 * - 撤回 / 取消定时：审核结论缓存清空（回到未提交）
 * @param article 文章行
 * @param outcome 审核结论缓存
 */
export function revertArticleState(article: { publishTime?: Date | null }, outcome: AuditOutcome) {
  return {
    publishStatus: article.publishTime ? PublishStatusEnum.OFFLINE : PublishStatusEnum.DRAFT,
    auditStatus: outcome.status,
    auditUserId: outcome.auditUserId ?? null,
    auditTime: outcome.auditTime ?? null,
    auditRemark: outcome.auditRemark ?? null,
  };
}

/** 通知标题里的文章标题摘要长度：标题列实体上限 50，含「」与结论词需留余量（同反馈回复口径） */
export const NOTICE_TITLE_SUMMARY_LENGTH = 20;

/** 审核结果通知类型（sys_notice.notice_type=5 审核结果，字典 sys_notice_type）；定时发布的到点通知同走此类型 */
export const AUDIT_NOTICE_TYPE = '5';

/** 通知标题里的文章标题摘要：清理换行/控制符后按 Unicode 码点截断加省略号（防劈断 emoji 代理对） */
export function summarizeNoticeTitle(title: string) {
  const normalized = (title || '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(normalized);
  return chars.length > NOTICE_TITLE_SUMMARY_LENGTH ? `${chars.slice(0, NOTICE_TITLE_SUMMARY_LENGTH).join('')}…` : normalized;
}
