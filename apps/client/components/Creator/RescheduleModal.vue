<!-- 修改定时发布时间弹窗（创作者中心行卡「修改时间」）：仅内容已过审、等待到点的文章；
     可选范围与提交时同一窗口（8 小时后至 7 天内，见 useArticleSchedule），服务端同样校验；
     打开时用当前定时时间回填（已不在窗口内则留空重选），保存成功抛 done 由页面刷新列表 -->
<template>
  <Teleport to="body">
    <div v-if="open" class="reschedule-overlay" @click.self="open = false">
      <div class="reschedule-modal">
        <div class="modal-head">
          <h2>修改定时发布时间</h2>
          <button class="modal-close" type="button" @click="open = false">×</button>
        </div>
        <p class="reschedule-article">{{ article?.title || '' }}</p>
        <label class="modal-row">
          <span class="row-label">定时时间</span>
          <span class="row-field">
            <input v-model="value" class="form-input" type="datetime-local" :min="scheduleMinInput()" :max="scheduleMaxInput()" />
          </span>
        </label>
        <p class="range-hint">可选范围：{{ SCHEDULE_WINDOW_LABEL }}；想更早发布请用「立即发布」</p>
        <p v-if="tip" class="form-tip tip-error">{{ tip }}</p>
        <div class="modal-actions">
          <button class="btn ghost" type="button" @click="open = false">取消</button>
          <button class="btn primary" type="button" :disabled="saving" @click="submit">{{ saving ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import type { Article } from '@nest-article/shared'
import { useSubmitLock } from '@nest-article/ui'
import { SCHEDULE_WINDOW_LABEL, scheduleMaxInput, scheduleMinInput, toScheduleInput, validateScheduleInput } from '~/composables/content/useArticleSchedule'

const props = defineProps<{
  // 待修改的文章（标题展示 + 取当前定时时间回填）；弹窗关闭时可为 null
  article: Article | null
}>()

const emit = defineEmits<{
  (e: 'done'): void
}>()

// 显隐双向绑定：模型名须与页面的 v-model:open 对应（漏写名字会退化成 modelValue，弹窗永远打不开）；
// 页面置 true 打开，遮罩点击 / × / 取消 / 保存成功后关闭
const open = defineModel<boolean>('open', { default: false })
const value = ref('')
const tip = ref('')
// 保存的提交锁：点击的同一时刻同步上锁（进行中重复点击被忽略），保存请求结束才解锁；busy 即保存按钮的禁用与「保存中…」
const { busy: saving, run: runSave } = useSubmitLock()

const { rescheduleArticle } = useArticleManage()

// 打开时回填：当前定时时间仍在可选窗口内才带出来（如临近到点已不足 8 小时，窗口内的更早时间只能走立即发布）
watch(open, (visible) => {
  if (visible) {
    const current = toScheduleInput(props.article?.scheduledPublishTime)
    value.value = current && !validateScheduleInput(current) ? current : ''
    tip.value = ''
  }
})

// 保存入口：锁在点击的同一时刻上，保存过程见 doSubmit
const submit = () => runSave(doSubmit)

const doSubmit = async () => {
  const invalid = validateScheduleInput(value.value)
  if (invalid) {
    tip.value = invalid
    return
  }
  if (!props.article?.id) {
    return
  }
  tip.value = ''
  try {
    // 转成带时区的 ISO 串：服务端按绝对时刻校验窗口，不受浏览器与服务端时区差异影响
    await rescheduleArticle({ id: props.article.id, scheduledPublishTime: new Date(value.value).toISOString() })
    showToast('已修改定时发布时间', 'success')
    open.value = false
    emit('done')
  } catch (error: any) {
    tip.value = error?.message || '保存失败，请稍后重试'
  }
}
</script>

<style lang="less" scoped>
.reschedule-overlay {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: rgba(0, 0, 0, 0.45);

  .reschedule-modal {
    width: 420px;
    max-width: calc(100vw - 32px);
    padding: 20px 24px;
    background-color: var(--color-surface);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-2);

    .modal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 14px;

      h2 {
        font-size: 17px;
        font-weight: 600;
        color: var(--color-text-1);
      }

      .modal-close {
        padding: 0 4px;
        border: 0;
        background-color: transparent;
        font-size: 20px;
        line-height: 24px;
        color: var(--color-text-3);
        cursor: pointer;

        &:hover {
          color: var(--color-text-1);
        }
      }
    }

    .reschedule-article {
      margin: 0 0 14px;
      font-size: 13px;
      color: var(--color-text-2);
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    .modal-row {
      display: flex;
      gap: 12px;
      margin-bottom: 14px;

      .row-label {
        flex-shrink: 0;
        width: 48px;
        padding-top: 8px;
        font-size: 13px;
        color: var(--color-text-2);
        text-align: right;
      }

      .row-field {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 8px;
      }
    }

    .form-input {
      flex: 1;
      min-width: 0;
      padding: 8px 12px;
      border: 1px solid var(--color-border-light);
      border-radius: var(--radius-sm);
      background-color: var(--color-bg);
      font-size: 13px;
      color: var(--color-text-1);
      outline: none;
      transition: border-color 0.2s ease;

      &:focus {
        border-color: var(--color-primary);
      }
    }

    // 可选范围提示：与输入区左缘对齐
    .range-hint {
      margin: -6px 0 14px 60px;
      font-size: 12px;
      color: var(--color-text-3);
    }

    .form-tip {
      margin: 0 0 4px 60px;
      font-size: 12px;

      &.tip-error {
        color: #d1242f;
      }
    }

    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      margin-top: 18px;

      .btn {
        padding: 7px 18px;
        border-radius: var(--radius-sm);
        font-size: 13px;
        cursor: pointer;
        transition: all 0.2s ease;

        &.ghost {
          border: 1px solid var(--color-border);
          background-color: transparent;
          color: var(--color-text-2);

          &:hover {
            border-color: var(--color-primary);
            color: var(--color-primary);
          }
        }

        &.primary {
          border: 0;
          background-color: var(--color-primary);
          color: #fff;

          &:hover:not(:disabled) {
            background-color: var(--color-primary-hover);
          }

          &:disabled {
            opacity: 0.6;
            cursor: not-allowed;
          }
        }
      }
    }
  }
}
</style>
