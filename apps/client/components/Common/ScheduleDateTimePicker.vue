<!-- 站内定时发布时间选择器：触发器展示易读日期与时间，浮层内用月历 + 时分下拉 + 常用时间完成选择。
     值仍沿用 YYYY-MM-DDTHH:mm（本机时区），与 useArticleSchedule 的范围校验、提交转换完全兼容；
     可选窗口每次打开 / 确认都会刷新（8 小时后至 7 天内）：窗口外日期保留但置灰禁用，不可用时分与常用项不列出，
     边界日期切换时越界时分自动夹到合法时刻。
     草稿态：点「确定」才写回 v-model，点取消、Esc 或外部均放弃本次改动并恢复原值。 -->
<template>
  <div ref="rootRef" class="schedule-picker" :class="{ open }">
    <button
      ref="triggerRef"
      class="schedule-trigger"
      type="button"
      aria-haspopup="dialog"
      :aria-expanded="open"
      :aria-label="selected ? `选择定时发布时间，当前 ${selected.ariaLabel}` : '选择定时发布时间'"
      @click="toggle"
    >
      <span class="schedule-trigger-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <line x1="16" y1="3" x2="16" y2="7" />
          <line x1="8" y1="3" x2="8" y2="7" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      </span>
      <span v-if="selected" class="schedule-trigger-date">
        {{ selected.dateLabel }}
        <span class="schedule-trigger-weekday">{{ selected.weekday }}</span>
      </span>
      <span v-else class="schedule-trigger-placeholder">选择日期与时间</span>
      <span v-if="selected" class="schedule-trigger-time">{{ selected.time }}</span>
      <svg
        class="schedule-trigger-chevron"
        viewBox="0 0 24 24"
        width="12"
        height="12"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <polyline points="6 9 12 15 18 9" />
      </svg>
    </button>

    <div v-if="open" ref="panelRef" class="schedule-panel" :style="panelStyle" role="dialog" aria-label="选择定时发布时间">
      <div class="calendar-head">
        <button class="calendar-nav" type="button" aria-label="上个月" :disabled="!canPrevMonth" @click="shiftMonth(-1)">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <span class="calendar-title">{{ monthLabel }}</span>
        <button class="calendar-nav" type="button" aria-label="下个月" :disabled="!canNextMonth" @click="shiftMonth(1)">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      </div>

      <div class="weekdays" aria-hidden="true">
        <span v-for="weekday in WEEK_HEADERS" :key="weekday">{{ weekday }}</span>
      </div>
      <div class="days" role="grid" :aria-label="monthLabel">
        <button
          v-for="day in calendarDays"
          :key="day.value"
          class="day"
          :class="{ selected: day.selected, today: day.isToday, outside: !day.inMonth }"
          type="button"
          role="gridcell"
          :disabled="day.disabled"
          :aria-selected="day.selected"
          :aria-current="day.isToday ? 'date' : undefined"
          :aria-label="day.label"
          @click="pickDay(day)"
        >
          {{ day.day }}
        </button>
      </div>

      <div class="time-row">
        <span class="time-row-label">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <polyline points="12 7 12 12 15.5 14" />
          </svg>
          时间
        </span>
        <span class="time-selects">
          <span class="time-select">
            <select :value="draftHour" aria-label="小时" @change="onHourChange">
              <option v-for="hour in availableHours" :key="hour" :value="hour">{{ pad2(hour) }}</option>
            </select>
            <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </span>
          <span class="time-unit">时</span>
          <span class="time-select">
            <select :value="draftMinute" aria-label="分钟" @change="onMinuteChange">
              <option v-for="minute in availableMinutes" :key="minute" :value="minute">{{ pad2(minute) }}</option>
            </select>
            <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </span>
          <span class="time-unit">分</span>
        </span>
      </div>

      <div v-if="availablePresets.length" class="presets">
        <span class="presets-label">常用</span>
        <button v-for="preset in availablePresets" :key="preset.label" class="preset" :class="{ active: isPresetActive(preset) }" type="button" @click="applyPreset(preset)">
          {{ preset.label }}
        </button>
      </div>

      <div class="panel-footer">
        <span class="draft-summary" aria-live="polite">{{ draftSummary }}</span>
        <span class="panel-actions">
          <button class="panel-btn ghost" type="button" @click="cancel">取消</button>
          <button class="panel-btn primary" type="button" @click="confirm">确定</button>
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import dayjs from 'dayjs'
import { defaultScheduleInput, scheduleMaxInput, scheduleMinInput } from '~/composables/content/useArticleSchedule'

const model = defineModel<string>({ required: true })

const HOURS = Array.from({ length: 24 }, (_, index) => index)
const MINUTES = Array.from({ length: 60 }, (_, index) => index)
const WEEK_HEADERS = ['一', '二', '三', '四', '五', '六', '日']
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const PRESETS = [
  { label: '09:00', hour: 9, minute: 0 },
  { label: '12:00', hour: 12, minute: 0 },
  { label: '18:00', hour: 18, minute: 0 },
  { label: '21:00', hour: 21, minute: 0 }
]

const pad2 = (value: number) => String(value).padStart(2, '0')
const timeOf = (value: string) => new Date(value).getTime()

const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const open = ref(false)
// 浮层用 fixed 定位并随视口翻转：空间足够时贴在触发器下方并与左右边缘对齐，不足时翻到上方，仍不足则夹在视口内滚动
const panelStyle = ref<Record<string, string>>({})
const positionPanel = () => {
  const trigger = triggerRef.value
  if (!trigger) {
    return
  }
  const triggerRect = trigger.getBoundingClientRect()
  const gap = 8
  const margin = 12
  // 与触发器同宽（窄屏最少保留能完整容纳月历的 304px，极窄视口再夹到视口内）
  const panelWidth = Math.min(Math.max(triggerRect.width, 304), window.innerWidth - margin * 2)
  const panelHeight = panelRef.value?.offsetHeight ?? 392
  let top = triggerRect.bottom + gap
  if (top + panelHeight > window.innerHeight - margin) {
    const above = triggerRect.top - gap - panelHeight
    top = above >= margin ? above : Math.max(margin, window.innerHeight - margin - panelHeight)
  }
  const left = Math.max(margin, Math.min(triggerRect.right - panelWidth, window.innerWidth - margin - panelWidth))
  panelStyle.value = { top: `${top}px`, left: `${left}px`, width: `${panelWidth}px` }
}

// 可用窗口：打开与确认时都按当前时刻重新计算，避免弹窗停留过久后选中时间滑出 8 小时下限
const minValue = ref(scheduleMinInput())
const maxValue = ref(scheduleMaxInput())
const refreshBounds = () => {
  minValue.value = scheduleMinInput()
  maxValue.value = scheduleMaxInput()
}
const minDate = computed(() => minValue.value.slice(0, 10))
const maxDate = computed(() => maxValue.value.slice(0, 10))
const minHour = computed(() => Number(minValue.value.slice(11, 13)))
const maxHour = computed(() => Number(maxValue.value.slice(11, 13)))
const minMinute = computed(() => Number(minValue.value.slice(14, 16)))
const maxMinute = computed(() => Number(maxValue.value.slice(14, 16)))

const selected = computed(() => {
  const raw = model.value?.trim()
  if (!raw) {
    return null
  }
  const date = dayjs(raw)
  if (!date.isValid()) {
    return null
  }
  return {
    dateLabel: date.format('YYYY年M月D日'),
    weekday: WEEKDAYS[date.day()],
    time: date.format('HH:mm'),
    ariaLabel: `${date.format('YYYY年M月D日')} ${WEEKDAYS[date.day()]} ${date.format('HH:mm')}`
  }
})

// 浮层内先编辑草稿，确认时才写回；默认值沿用「明天 09:00」，空值打开也不会无从下手
const draftDate = ref('')
const draftHour = ref(9)
const draftMinute = ref(0)
const viewMonth = ref(dayjs().startOf('month'))

const draftValue = computed(() => `${draftDate.value}T${pad2(draftHour.value)}:${pad2(draftMinute.value)}`)
const draftSummary = computed(() => {
  const date = dayjs(draftValue.value)
  return `${date.format('M月D日')} ${WEEKDAYS[date.day()]} · ${date.format('HH:mm')}`
})

const setDraftFromTime = (timestamp: number) => {
  const safeTime = Math.min(Math.max(timestamp, timeOf(minValue.value)), timeOf(maxValue.value))
  const date = dayjs(safeTime)
  draftDate.value = date.format('YYYY-MM-DD')
  draftHour.value = date.hour()
  draftMinute.value = date.minute()
}

const normalizeDraft = () => {
  const timestamp = timeOf(draftValue.value)
  setDraftFromTime(Number.isNaN(timestamp) ? timeOf(minValue.value) : timestamp)
}

const toggle = () => {
  if (open.value) {
    close(false)
    return
  }
  refreshBounds()
  const raw = model.value?.trim()
  const current = raw ? timeOf(raw) : Number.NaN
  setDraftFromTime(Number.isNaN(current) ? timeOf(defaultScheduleInput()) : current)
  viewMonth.value = dayjs(draftDate.value).startOf('month')
  positionPanel()
  open.value = true
  nextTick(positionPanel)
}

const monthLabel = computed(() => viewMonth.value.format('YYYY年M月'))
// YYYY-MM 可直接比较先后；导航限制在包含可选日期的月份区间内
const canPrevMonth = computed(() => viewMonth.value.format('YYYY-MM') > minValue.value.slice(0, 7))
const canNextMonth = computed(() => viewMonth.value.format('YYYY-MM') < maxValue.value.slice(0, 7))

const shiftMonth = (delta: number) => {
  if ((delta < 0 && !canPrevMonth.value) || (delta > 0 && !canNextMonth.value)) {
    return
  }
  viewMonth.value = viewMonth.value.add(delta, 'month').startOf('month')
}

// 周一为一周始的 6×7 月历；上下月补齐格在窗口内也可直接点选
const calendarDays = computed(() => {
  const monthStart = viewMonth.value.startOf('month')
  const offset = (monthStart.day() + 6) % 7
  const gridStart = monthStart.subtract(offset, 'day')
  const today = dayjs().format('YYYY-MM-DD')
  return Array.from({ length: 42 }, (_, index) => {
    const date = gridStart.add(index, 'day')
    const value = date.format('YYYY-MM-DD')
    return {
      value,
      day: date.date(),
      inMonth: date.month() === viewMonth.value.month(),
      isToday: value === today,
      selected: value === draftDate.value,
      disabled: value < minDate.value || value > maxDate.value,
      label: `${date.format('YYYY年M月D日')} ${WEEKDAYS[date.day()]}`
    }
  })
})

const pickDay = (day: (typeof calendarDays.value)[number]) => {
  if (day.disabled) {
    return
  }
  draftDate.value = day.value
  normalizeDraft()
  if (!day.inMonth) {
    viewMonth.value = dayjs(draftDate.value).startOf('month')
  }
}

// 边界日期的非法时分不列出；其余日期任意时分均可选
const isHourUnavailable = (hour: number) => (draftDate.value === minDate.value && hour < minHour.value) || (draftDate.value === maxDate.value && hour > maxHour.value)

const isMinuteUnavailable = (minute: number) =>
  (draftDate.value === minDate.value && draftHour.value === minHour.value && minute < minMinute.value) ||
  (draftDate.value === maxDate.value && draftHour.value === maxHour.value && minute > maxMinute.value)

const availableHours = computed(() => HOURS.filter((hour) => !isHourUnavailable(hour)))
const availableMinutes = computed(() => MINUTES.filter((minute) => !isMinuteUnavailable(minute)))

const onHourChange = (event: Event) => {
  draftHour.value = Number((event.target as HTMLSelectElement).value)
  normalizeDraft()
}

const onMinuteChange = (event: Event) => {
  draftMinute.value = Number((event.target as HTMLSelectElement).value)
  normalizeDraft()
}

const presetValue = (preset: (typeof PRESETS)[number]) => `${draftDate.value}T${pad2(preset.hour)}:${pad2(preset.minute)}`
const isPresetUnavailable = (preset: (typeof PRESETS)[number]) => {
  const timestamp = timeOf(presetValue(preset))
  return timestamp < timeOf(minValue.value) || timestamp > timeOf(maxValue.value)
}
const isPresetActive = (preset: (typeof PRESETS)[number]) => !isPresetUnavailable(preset) && draftHour.value === preset.hour && draftMinute.value === preset.minute
// 常用时间只保留当前日期落在可选窗口内的项；边界日期可能一项都不剩，此时整行收起
const availablePresets = computed(() => PRESETS.filter((preset) => !isPresetUnavailable(preset)))
const applyPreset = (preset: (typeof PRESETS)[number]) => {
  if (isPresetUnavailable(preset)) {
    return
  }
  draftHour.value = preset.hour
  draftMinute.value = preset.minute
}

// 常用时间整行的显隐会改变浮层高度：切换日期且浮层已展开时，等 DOM 更新后重新定位，避免较矮视口下重新长高时超出底部
watch(
  () => availablePresets.value.length,
  () => {
    if (open.value) {
      nextTick(positionPanel)
    }
  }
)

const close = (restoreFocus = false) => {
  open.value = false
  if (restoreFocus) {
    nextTick(() => triggerRef.value?.focus())
  }
}

const cancel = () => close(true)

const confirm = () => {
  refreshBounds()
  setDraftFromTime(timeOf(draftValue.value))
  model.value = draftValue.value
  close(true)
}

const onDocumentClick = (event: MouseEvent) => {
  if (open.value && rootRef.value && !rootRef.value.contains(event.target as Node)) {
    close(false)
  }
}

const onDocumentKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && open.value) {
    event.stopPropagation()
    close(true)
  }
}

const onViewportChange = () => {
  if (open.value) {
    positionPanel()
  }
}

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeydown)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onDocumentKeydown)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
})
</script>

<style lang="less" scoped>
.schedule-picker {
  position: relative;
  flex: 1;
  width: 100%;
  min-width: 0;
}

.schedule-trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 36px;
  padding: 5px 10px;
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
  color: var(--color-text-1);
  text-align: left;
  cursor: pointer;
  transition:
    border-color 0.2s ease,
    background-color 0.2s ease,
    box-shadow 0.2s ease;

  &:hover {
    border-color: var(--color-border);
    background-color: var(--color-surface);
  }

  &:focus-visible {
    outline: none;
    border-color: var(--color-primary);
    box-shadow: 0 0 0 3px var(--color-primary-light);
  }
}

.schedule-picker.open .schedule-trigger {
  border-color: var(--color-primary);
  background-color: var(--color-surface);
  box-shadow: 0 0 0 3px var(--color-primary-light);
}

.schedule-trigger-icon {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: var(--radius-sm);
  background-color: var(--color-primary-light);
  color: var(--color-primary);
}

.schedule-trigger-date {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  line-height: 1.25;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-1);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.schedule-trigger-weekday {
  margin-left: 3px;
  font-weight: 400;
  color: var(--color-text-2);
}

.schedule-trigger-placeholder {
  flex: 1;
  font-size: 13px;
  color: var(--color-text-3);
}

.schedule-trigger-time {
  flex-shrink: 0;
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  background-color: var(--color-primary-light);
  font-size: 13px;
  font-weight: 600;
  line-height: 18px;
  color: var(--color-primary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.schedule-trigger-chevron {
  flex-shrink: 0;
  color: var(--color-text-3);
  transition: transform 0.2s ease;
}

.schedule-picker.open .schedule-trigger-chevron {
  transform: rotate(180deg);
}

.schedule-panel {
  position: fixed;
  z-index: 50;
  max-width: calc(100vw - 24px);
  max-height: calc(100vh - 24px);
  overflow-y: auto;
  padding: 12px;
  background-color: var(--color-surface);
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
}

.calendar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}

.calendar-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-1);
}

.calendar-nav {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: var(--radius-sm);
  background-color: transparent;
  color: var(--color-text-2);
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;

  &:hover:not(:disabled) {
    background-color: var(--color-bg);
    color: var(--color-text-1);
  }

  &:disabled {
    opacity: 0.3;
    cursor: not-allowed;
  }

  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 1px;
  }
}

.weekdays,
.days {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
}

.weekdays {
  margin-bottom: 2px;

  span {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 24px;
    font-size: 12px;
    color: var(--color-text-3);
  }
}

.days {
  row-gap: 2px;
}

.day {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 29px;
  border: 0;
  border-radius: var(--radius-sm);
  background-color: transparent;
  font-size: 13px;
  color: var(--color-text-1);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;

  &:hover:not(:disabled):not(.selected) {
    background-color: var(--color-bg);
  }

  &.outside {
    color: var(--color-text-2);
  }

  // 可选且今天：主色描边 + 主色文字；若今天落在窗口外，则保持禁用灰色，仅字重略强化，避免看起来可点
  &.today:not(.selected):not(:disabled) {
    color: var(--color-primary);
    font-weight: 600;
    box-shadow: inset 0 0 0 1px var(--color-primary);
  }

  &.today:disabled {
    font-weight: 600;
  }

  &.selected {
    background-color: var(--color-primary);
    color: #fff;
    font-weight: 600;
  }

  // 窗口外日期保留在当前月历中但明显弱于可选日期：三级文字灰、无底色、无悬停反馈
  &:disabled {
    background-color: transparent;
    color: var(--color-text-3);
    font-weight: 400;
    cursor: not-allowed;
  }

  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 1px;
  }
}

.time-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--color-border-light);
}

.time-row-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--color-text-2);
}

.time-selects {
  display: flex;
  align-items: center;
  gap: 6px;
}

.time-select {
  position: relative;
  display: inline-flex;
  align-items: center;

  select {
    appearance: none;
    width: 58px;
    height: 28px;
    padding: 0 24px 0 10px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background-color: var(--color-bg);
    font-size: 13px;
    color: var(--color-text-1);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    outline: none;
    transition:
      border-color 0.2s ease,
      box-shadow 0.2s ease;

    &:hover {
      border-color: var(--color-primary);
    }

    &:focus-visible {
      border-color: var(--color-primary);
      box-shadow: 0 0 0 2px var(--color-primary-light);
    }
  }

  svg {
    position: absolute;
    right: 8px;
    color: var(--color-text-3);
    pointer-events: none;
  }
}

.time-unit {
  font-size: 12px;
  color: var(--color-text-2);
}

.presets {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--color-border-light);
}

.presets-label {
  margin-right: 2px;
  font-size: 12px;
  color: var(--color-text-3);
  white-space: nowrap;
}

.preset {
  flex: 1;
  padding: 3px 0;
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-sm);
  background-color: transparent;
  font-size: 12px;
  line-height: 18px;
  color: var(--color-text-2);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease,
    color 0.15s ease;

  &:hover {
    border-color: var(--color-primary);
    background-color: var(--color-primary-light);
    color: var(--color-primary);
  }

  &.active {
    border-color: var(--color-primary);
    background-color: var(--color-primary-light);
    color: var(--color-primary);
    font-weight: 600;
  }

  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 1px;
  }
}

.panel-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 10px;
}

.draft-summary {
  min-width: 0;
  font-size: 11px;
  color: var(--color-text-3);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.panel-actions {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.panel-btn {
  padding: 3px 12px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease,
    color 0.15s ease;

  &.ghost {
    border-color: var(--color-border);
    background-color: transparent;
    color: var(--color-text-2);

    &:hover {
      border-color: var(--color-text-3);
      color: var(--color-text-1);
    }
  }

  &.primary {
    border-color: var(--color-primary);
    background-color: var(--color-primary);
    color: #fff;

    &:hover {
      border-color: var(--color-primary-hover);
      background-color: var(--color-primary-hover);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 1px;
  }
}
</style>
