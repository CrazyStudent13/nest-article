<!-- 反馈弹窗：类型下拉走字典 post_feedback_type 懒加载（弹窗 v-if 挂载即登录态，满足 useDict 登录守卫——
     非公开字典登录用户可读，游客不可提交故无需公开）；内容 textarea maxlength 500 与服务端 DTO 同限；
     截图附件走 /common/upload（登录即可，≤3 张，支持点击选图、拖拽图片到附件区与 textarea 粘贴截图）；
     附件区固定三列宫格，每张图占一格不横向溢排；提交成功 toast + emit('done') 由挂点（FeedbackWidget）关弹窗；
     频控等业务错误在弹窗内提示不打断填写现场 -->
<template>
  <Teleport to="body">
    <div
      class="feedback-overlay"
      @click.self="emit('close')"
      @dragover="handleOverlayDragOver"
      @drop="handleOverlayDrop"
    >
      <div class="feedback-modal">
        <div class="modal-head">
          <h2>意见反馈</h2>
          <button class="modal-close" type="button" @click="emit('close')">×</button>
        </div>

        <p class="feedback-lead">遇到问题或有功能建议？告诉我们，处理结果会通过系统通知回复给你。</p>

        <div class="feedback-row">
          <span class="row-label">反馈类型</span>
          <CommonSelect
            v-model="form.type"
            class="type-select"
            :options="typeSelectOptions"
            :placeholder="typeOptions.length ? '请选择反馈类型' : '类型加载中…'"
            :disabled="!typeOptions.length"
          />
        </div>

        <div class="feedback-row">
          <span class="row-label">反馈内容</span>
          <span class="row-field">
            <textarea
              v-model="form.content"
              class="form-textarea"
              rows="5"
              maxlength="500"
              placeholder="请描述你遇到的问题或建议（1-500 字）"
              @paste="onPaste"
            />
            <span class="char-count" :class="{ over: form.content.length >= 500 }">{{ form.content.length }}/500</span>
          </span>
        </div>

        <div class="feedback-row">
          <span class="row-label">
            截图附件
            <span class="row-hint">（可选，至多 3 张；支持拖拽或粘贴截图）</span>
          </span>
          <div
            class="attach-zone"
            :class="{ dragging: attachDragging, full: form.attachments.length >= MAX_ATTACHMENTS }"
            @dragenter="handleAttachDragEnter"
            @dragover="handleAttachDragOver"
            @dragleave="handleAttachDragLeave"
            @drop="handleAttachDrop"
          >
            <!-- 空态：整块可选图/可拖入的放大区域 -->
            <button
              v-if="!form.attachments.length"
              class="attach-empty"
              type="button"
              :disabled="uploadingCount > 0"
              @click="pickFiles"
            >
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <path d="m21 15-5-5L5 21" />
              </svg>
              <span class="attach-empty-title">{{ uploadingCount > 0 ? `上传中 ${uploadingCount}` : '点击选择或拖拽图片到此处' }}</span>
              <span class="attach-empty-hint">支持 JPG、PNG；也可在内容框直接粘贴截图</span>
            </button>

            <!-- 已选图：固定三列宫格，每个附件/添加入口各占一格，不会横向持续排布 -->
            <div v-else class="attach-grid">
              <div v-for="(url, index) in form.attachments" :key="url" class="attach-thumb">
                <img :src="resolveUrl(url)" alt="反馈截图" />
                <button class="attach-remove" type="button" title="移除" @click="removeAttachment(index)">×</button>
              </div>
              <button
                v-if="form.attachments.length < MAX_ATTACHMENTS"
                class="attach-add"
                type="button"
                :disabled="uploadingCount > 0"
                @click="pickFiles"
              >
                <template v-if="uploadingCount > 0">上传中 {{ uploadingCount }}</template>
                <template v-else>
                  <span class="attach-add-plus">+</span>
                  <span>添加截图</span>
                </template>
              </button>
            </div>

            <div v-if="attachDragging" class="attach-drop-mask">松开上传截图</div>
          </div>
          <input ref="fileInputRef" class="attach-input" type="file" accept="image/*" multiple @change="onFilesChange" />
        </div>

        <p v-if="tip" class="form-tip tip-error">{{ tip }}</p>

        <div class="modal-actions">
          <button class="btn ghost" type="button" @click="emit('close')">取消</button>
          <button class="btn primary" type="button" :disabled="submitting || uploadingCount > 0" @click="confirmSubmit">
            {{ uploadingCount > 0 ? '图片上传中…' : submitting ? '提交中…' : '提交反馈' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { useSubmitLock } from '@nest-article/ui'
import { toCoverUrl } from '~/utils/cover'

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'done'): void
}>()

// 附件张数上限与服务端 DTO 同限（ArrayMaxSize(3)）；单文件大小由上传接口兜底（10MB）
const MAX_ATTACHMENTS = 3

// 类型选项走字典（运营可在管理端扩类型，前端不写死）；弹窗 v-if 挂载即已登录，满足登录守卫
const typeOptions = useDict('post_feedback_type')
const typeSelectOptions = computed(() =>
  typeOptions.value.map((item) => ({ value: item.dictValue, label: item.dictLabel }))
)
const { submitFeedback } = useFeedback()
const { uploadImage } = useUpload()

const config = useRuntimeConfig()
// 上传返回 /profile/ 相对 URL，预览需拼 apiBase（同封面/头像补全口径）
const resolveUrl = (url: string) => toCoverUrl(config.public.apiBase, url)

const form = reactive({ type: '', content: '', attachments: [] as string[] })
const tip = ref('')
// 提交锁：点击「提交反馈」的同一时刻同步上锁，提交结束才解锁；进行中重复点击被锁忽略
const { busy: submitting, run: runSubmit } = useSubmitLock()
const uploadingCount = ref(0)
const fileInputRef = ref<HTMLInputElement | null>(null)

const pickFiles = () => {
  fileInputRef.value?.click()
}

const onFilesChange = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  // 点击选择不经 useFileDrop 的图片过滤（拖拽/粘贴路径已各自过滤），这里补同一套类型校验；
  // 混选时忽略非图片、上传图片，口径与拖拽路径一致
  const images = files.filter((file) => file.type.startsWith('image/'))
  if (files.length && !images.length) {
    tip.value = '请选择图片文件'
    return
  }
  await uploadFiles(images)
}

// 粘贴截图：内容框 paste 事件里截获剪贴板图片文件，走同一上传通道（文本粘贴不受影响）。
// 剪贴板同时带文字与位图时（聊天窗口/截图工具复制文字常附位图）优先尊重文字：不拦默认粘贴、忽略图——
// 用户粘的是字，不应冒出一张文字截图；只有纯图（无 text/plain）才拦下上传
const onPaste = async (event: ClipboardEvent) => {
  const files = Array.from(event.clipboardData?.files || []).filter((file) => file.type.startsWith('image/'))
  if (!files.length) {
    return
  }
  if (event.clipboardData?.getData('text/plain')?.trim()) {
    return
  }
  event.preventDefault()
  await uploadFiles(files)
}

const uploadFiles = async (files: File[]) => {
  for (const file of files) {
    if (form.attachments.length >= MAX_ATTACHMENTS) {
      tip.value = `截图附件至多 ${MAX_ATTACHMENTS} 张`
      break
    }
    uploadingCount.value += 1
    try {
      // path 归档到 feedback 子目录（服务端 FILE 上传通道按 path 分目录）
      const url = await uploadImage(file, 'feedback')
      if (url) {
        form.attachments.push(url)
        tip.value = ''
      }
    } catch (error: any) {
      tip.value = error?.message || '图片上传失败，请稍后再试'
    } finally {
      uploadingCount.value -= 1
    }
  }
}

const removeAttachment = (index: number) => {
  form.attachments.splice(index, 1)
}

// 截图附件拖拽上传：拖拽事件由 useFileDrop 统一处理，仅接收图片文件
const {
  dragging: attachDragging,
  handleDragEnter: handleAttachDragEnter,
  handleDragOver: handleAttachDragOver,
  handleDragLeave: handleAttachDragLeave,
  handleDrop: handleAttachDrop,
  handleOverlayDragOver,
  handleOverlayDrop
} = useFileDrop({
  disabled: () => uploadingCount.value > 0,
  onFiles: (files) => {
    const images = files.filter((file) => file.type.startsWith('image/'))
    if (!images.length) {
      tip.value = '请选择图片文件'
      return
    }
    void uploadFiles(images)
  }
})

// 提交入口：锁在点击的同一时刻上（按钮「提交中…」+ 禁用），校验与请求都在锁内；校验不通过时
// 上锁与解锁落在同一个任务内，按钮不闪。提交过程见 doSubmit
const confirmSubmit = () => runSubmit(doSubmit)

const doSubmit = async () => {
  if (!form.type) {
    tip.value = '请选择反馈类型'
    return
  }
  const content = form.content.trim()
  if (!content) {
    tip.value = '请填写反馈内容'
    return
  }
  if (content.length > 500) {
    tip.value = '反馈内容不能超过 500 字'
    return
  }
  tip.value = ''
  try {
    await submitFeedback({ type: form.type, content, attachments: form.attachments })
    showToast('反馈已提交，感谢你的建议', 'success')
    emit('done')
  } catch (error: any) {
    // 频控/类型无效等业务错误在弹窗内提示，不打断填写现场
    tip.value = error?.message || '提交失败，请稍后再试'
  }
}
</script>

<style lang="less" scoped>
// 与举报弹窗同款骨架：居中卡片 + 遮罩点击关闭
.feedback-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background-color: rgba(0, 0, 0, 0.45);
}

.feedback-modal {
  width: 440px;
  max-width: 100%;
  max-height: 80vh;
  overflow-y: auto;
  padding: 20px 24px;
  background-color: var(--color-surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
}

.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;

  h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    color: var(--color-text-1);
  }

  .modal-close {
    padding: 0 4px;
    border: 0;
    background-color: transparent;
    font-size: 20px;
    line-height: 1;
    color: var(--color-text-3);
    cursor: pointer;

    &:hover {
      color: var(--color-text-1);
    }
  }
}

.feedback-lead {
  margin: 0 0 14px;
  font-size: 13px;
  line-height: 20px;
  color: var(--color-text-3);
}

.feedback-row {
  margin-bottom: 14px;

  .row-label {
    display: block;
    margin-bottom: 8px;
    font-size: 13px;
    color: var(--color-text-2);

    .row-hint {
      color: var(--color-text-3);
      font-size: 12px;
    }
  }

  // 类型下拉：宽度跟随表单行，外观由 CommonSelect 统一
  .type-select {
    display: block;
    width: 100%;
  }
}

.row-field {
  position: relative;
  display: block;

  .form-textarea {
    display: block;
    width: 100%;
    padding: 8px 12px;
    border: 1px solid var(--color-border-light);
    border-radius: var(--radius-sm);
    background-color: var(--color-surface);
    font-size: 13px;
    line-height: 20px;
    color: var(--color-text-1);
    resize: vertical;
    box-sizing: border-box;

    &:focus {
      outline: none;
      border-color: var(--color-primary);
    }
  }

  .char-count {
    position: absolute;
    right: 10px;
    bottom: 8px;
    font-size: 11px;
    color: var(--color-text-3);

    &.over {
      color: #d1242f;
    }
  }
}

// 截图附件拖拽区：整行宽的虚线容器，空态整块可点击或拖入；有图后切固定三列宫格（至多 3 张，每张占一格）
.attach-zone {
  position: relative;
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-sm);
  background-color: var(--color-bg);
  transition:
    border-color 0.2s ease,
    background-color 0.2s ease;

  &:hover:not(.full) {
    border-color: var(--color-primary);
  }

  &.dragging {
    border-color: var(--color-primary);
    border-style: solid;
  }

  .attach-empty {
    width: 100%;
    min-height: 148px;
    padding: 16px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    border: 0;
    background-color: transparent;
    color: var(--color-text-3);
    cursor: pointer;

    &:hover:not(:disabled) {
      color: var(--color-primary);
    }

    &:disabled {
      cursor: wait;
      opacity: 0.7;
    }

    .attach-empty-title {
      font-size: 13px;
      color: var(--color-text-2);
    }

    .attach-empty-hint {
      font-size: 12px;
      line-height: 18px;
      color: var(--color-text-3);
      text-align: center;
    }
  }

  .attach-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    padding: 10px;

    .attach-thumb {
      position: relative;
      aspect-ratio: 4 / 3;
      border-radius: var(--radius-sm);
      overflow: hidden;
      border: 1px solid var(--color-border-light);
      background-color: var(--color-surface);

      img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }

      .attach-remove {
        position: absolute;
        top: 3px;
        right: 3px;
        width: 20px;
        height: 20px;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 0;
        border-radius: 50%;
        background-color: rgba(0, 0, 0, 0.55);
        font-size: 13px;
        line-height: 1;
        color: #fff;
        cursor: pointer;

        &:hover {
          background-color: rgba(0, 0, 0, 0.75);
        }
      }
    }

    .attach-add {
      aspect-ratio: 4 / 3;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      border: 1px dashed var(--color-border);
      border-radius: var(--radius-sm);
      background-color: var(--color-surface);
      font-size: 12px;
      color: var(--color-text-3);
      cursor: pointer;
      transition:
        color 0.2s ease,
        border-color 0.2s ease,
        background-color 0.2s ease;

      .attach-add-plus {
        font-size: 22px;
        line-height: 1;
      }

      &:hover:not(:disabled) {
        color: var(--color-primary);
        border-color: var(--color-primary);
        background-color: var(--color-primary-light);
      }

      &:disabled {
        cursor: wait;
        opacity: 0.7;
      }
    }
  }

  // 拖入图片时的提示层：覆盖整个附件区，提示松手即上传
  .attach-drop-mask {
    position: absolute;
    inset: 0;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-sm);
    background-color: var(--color-primary-light);
    font-size: 13px;
    font-weight: 500;
    color: var(--color-primary);
    pointer-events: none;
  }
}

// 隐藏的原生 file input：由「+」按钮程序化触发
.attach-input {
  display: none;
}

.form-tip {
  margin: 0 0 10px;
  font-size: 13px;

  &.tip-error {
    color: #d1242f;
  }
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 4px;
}
</style>
