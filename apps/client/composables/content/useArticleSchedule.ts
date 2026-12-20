// 文章定时发布（client 侧公共逻辑）：「待发布（定时）」判定、可选时间窗口与站内日期时间选择器的取值换算。
// 可选窗口与服务端同一来源（@nest-article/shared 的 ARTICLE_SCHEDULE_MIN_LEAD_MS / MAX_LEAD_MS：8 小时后至 7 天内），
// 提交审核与过审后改时间共用同一窗口；服务端同样校验，这里只为把选择器范围与提示做在前面
import dayjs from 'dayjs'
import { ARTICLE_SCHEDULE_MAX_LEAD_MS, ARTICLE_SCHEDULE_MIN_LEAD_MS, ARTICLE_SCHEDULE_WINDOW_LABEL, PublishStatusEnum } from '@nest-article/shared'
import type { Article } from '@nest-article/shared'

const MINUTE = 60 * 1000
const toInput = (time: number) => dayjs(time).format('YYYY-MM-DDTHH:mm')

/**
 * 文章是否处于「待发布（定时）」：内容已过审、等待到点（publish_status=1 待发布 + 定时时间非空）。
 * 服务端约定定时时间非空当且仅当处于该状态，游客详情不回 auditStatus，凭这两个字段即可判定
 */
export const isArticleScheduled = (article?: Pick<Article, 'publishStatus' | 'scheduledPublishTime'> | null) => article?.publishStatus === PublishStatusEnum.PENDING && !!article.scheduledPublishTime

/** 可选窗口文案（选择器提示与校验失败提示共用） */
export const SCHEDULE_WINDOW_LABEL = ARTICLE_SCHEDULE_WINDOW_LABEL

/** 日期时间选择器的下限：now + 8 小时，向上取整到分钟（贴着下限选的时间到达服务端时已不足 8 小时会被拒） */
export const scheduleMinInput = () => toInput(Math.ceil((Date.now() + ARTICLE_SCHEDULE_MIN_LEAD_MS) / MINUTE) * MINUTE)

/** 日期时间选择器的上限：now + 7 天 */
export const scheduleMaxInput = () => toInput(Date.now() + ARTICLE_SCHEDULE_MAX_LEAD_MS)

/**
 * 校验 YYYY-MM-DDTHH:mm 表单值是否在可选窗口内（按本机时区解析）
 * @returns 不在窗口内时返回提示文案，合法返回空串
 */
export const validateScheduleInput = (value: string): string => {
  const time = new Date(value).getTime()
  const lead = time - Date.now()
  if (!value || Number.isNaN(time) || lead < ARTICLE_SCHEDULE_MIN_LEAD_MS || lead > ARTICLE_SCHEDULE_MAX_LEAD_MS) {
    return `定时发布时间须在 ${SCHEDULE_WINDOW_LABEL}`
  }
  return ''
}

/** 切到「定时发布」时的默认时间：明天 09:00（距现在 10～34 小时，恒在窗口内） */
export const defaultScheduleInput = () => dayjs().add(1, 'day').hour(9).minute(0).second(0).format('YYYY-MM-DDTHH:mm')

/** 服务端回的定时时间（ISO 串）转日期时间选择器的值 */
export const toScheduleInput = (value?: string | null) => (value ? dayjs(value).format('YYYY-MM-DDTHH:mm') : '')

/** 选择器的本机时间值转提交给服务端的带时区 ISO 串（先经 validateScheduleInput 校验） */
export const scheduleInputToIso = (value: string) => new Date(value).toISOString()
