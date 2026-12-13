import dayjs from 'dayjs';

/**
 * 统一的时间展示口径（管理端审核相关页面共用）
 * @param value 时间值（ISO 字符串 / Date / 时间戳）
 * @param empty 无值时的占位符（默认「—」；表格里希望留空时传 ''）
 */
export const formatTime = (value?: string | number | Date | null, empty = '—'): string => (value ? dayjs(value).format('YYYY-MM-DD HH:mm:ss') : empty);
