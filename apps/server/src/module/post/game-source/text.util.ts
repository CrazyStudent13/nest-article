/** 外部资料源文本清洗公共工具（Steam / DLsite 等来源共用） */

export const trimByCodePoints = (value: string, maxLength: number): string =>
  Array.from(value).slice(0, maxLength).join('');

const decodeCodePoint = (codePoint: number): string =>
  Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : '';

/** 解码 HTML 文本里的常见实体（先解 &amp; 之外的实体，避免二次解码） */
export function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => decodeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => decodeCodePoint(Number(dec)))
    .replace(/&amp;/gi, '&');
}

/** 清洗 HTML 简介为纯文本：去脚本样式与标签、保留换行、解码实体并限制长度 */
export function cleanSourceText(value?: string | null, maxLength = 5000): string {
  const raw = (value ?? '').trim();
  if (!raw) return '';
  const withBreaks = raw
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<[^>]*>/g, '');
  const normalized = decodeHtmlEntities(withBreaks)
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return trimByCodePoints(normalized, maxLength);
}
