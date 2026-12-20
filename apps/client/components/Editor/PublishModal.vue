<!-- 编辑器发布/保存弹窗：封面 16:9 裁剪上传（点击选择或拖拽图片到封面框，悬浮移除）/
     选专栏（无已发布专栏整行隐藏）/简介/提交。
     状态与动作来自页面侧 usePublish() 的同一 reactive store 实例（publish prop），显隐 v-model；
     标题与按钮文案由 store 按角色给出：会员为「提交审核/提交修改」并注明通过后才会公开，
     管理角色编辑模式（editId）下为「编辑文章/保存修改」。
     会员的首发文章可定时发布：确认按钮是拆分按钮，主按钮按当前发布方式提交（默认审核通过后立即发布），
     箭头展开发布方式菜单，切到定时后在弹窗内选时间（可选范围与校验见 useArticleSchedule） -->
<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="publish-overlay"
      @click.self="open = false"
      @dragover="handleOverlayDragOver"
      @drop="handleOverlayDrop"
    >
      <div class="publish-modal">
        <div class="modal-head">
          <h2>{{ publish.publishTitle }}</h2>
          <button class="modal-close" type="button" @click="open = false">×</button>
        </div>

        <!-- 会员审核说明：提交后不立即公开，修改已发布文章时通过前对外仍是原内容 -->
        <p v-if="publish.auditNotice" class="audit-note">{{ publish.auditNotice }}</p>

        <!-- 定时发布（仅会员的首发文章可选）：切到定时后出现，时间的可选范围与服务端同一窗口（8 小时后至 7 天内） -->
        <template v-if="publish.useSchedule">
          <label class="modal-row">
            <span class="row-label">定时时间</span>
            <span class="row-field">
              <input
                v-model="publish.publishForm.scheduledPublishTime"
                class="form-input"
                type="datetime-local"
                :min="publish.scheduleMin()"
                :max="publish.scheduleMax()"
              />
            </span>
          </label>
          <p class="upload-hint">可选范围：{{ SCHEDULE_WINDOW_LABEL }}；审核在定时时间之后才通过的话，通过即发布</p>
        </template>

        <label class="modal-row">
          <span class="row-label">封面</span>
          <span
            class="row-field cover-field"
            :class="{ dragging: coverDragging }"
            @dragenter="handleCoverDragEnter"
            @dragover="handleCoverDragOver"
            @dragleave="handleCoverDragLeave"
            @drop="handleCoverDrop"
          >
            <button class="cover-box" type="button" :disabled="publish.coverUploading" @click="coverInput?.click()">
              <img v-if="publish.publishForm.cover" class="cover-img" :src="publish.coverPreview" alt="封面" />
              <span v-else class="cover-placeholder">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                {{ publish.coverUploading ? '上传中…' : '点击或拖拽上传封面' }}
              </span>
              <!-- 悬浮移除：已选封面时 hover 显现，点击不触发更换 -->
              <span
                v-if="publish.publishForm.cover && !publish.coverUploading && !coverDragging"
                class="cover-remove"
                role="button"
                tabindex="-1"
                @click.stop="publish.removeCover()"
              >
                移除
              </span>
              <span v-if="coverDragging" class="cover-drop-mask">松开上传封面</span>
            </button>
            <input ref="coverInput" class="img-input" type="file" accept="image/*" @change="publish.handleCoverChange" />
          </span>
        </label>
        <!-- 上传前提示限制，超限时顶部 toast 提醒 -->
        <p class="upload-hint">封面支持 JPG、PNG，不超过 5M，可拖拽图片到此上传</p>

        <!-- 没有任何已发布专栏时整行隐藏，发布不再强制选专栏；加载失败出「重新加载」供原地重试 -->
        <div v-if="publish.subjectsLoading || publish.subjects.length || publish.subjectsError" class="modal-row">
          <span class="row-label">专栏</span>
          <span class="row-field">
            <CommonSelect
              v-model="publish.publishForm.subjectId"
              class="subject-select"
              :options="subjectSelectOptions"
              :placeholder="publish.subjectsLoading ? '专栏加载中…' : '请选择专栏'"
              :disabled="publish.subjectsLoading || publish.subjectsError || !subjectSelectOptions.length"
            />
            <button v-if="publish.subjectsError" class="subject-retry" type="button" @click="publish.fetchSubjects">重新加载</button>
          </span>
        </div>

        <label class="modal-row">
          <span class="row-label">简介</span>
          <span class="row-field">
            <textarea
              v-model="publish.publishForm.desc"
              class="form-input form-textarea"
              rows="4"
              maxlength="255"
              placeholder="展示在文章列表的摘要，留空则不填"
            />
          </span>
        </label>

        <p v-if="publish.publishTip" class="form-tip tip-error">{{ publish.publishTip }}</p>

        <div class="modal-actions">
          <button class="btn ghost" type="button" @click="open = false">取消</button>
          <!-- 可定时时为拆分按钮：主按钮按当前发布方式提交，箭头展开方式菜单；菜单朝上展开（按钮在弹窗底部） -->
          <div ref="splitRef" class="split-btn" :class="{ split: publish.canSchedule, open: modeMenuOpen }">
            <button class="btn primary split-main" type="button" :disabled="publish.publishing || publish.subjectsLoading || publish.coverUploading" @click="publish.confirmPublish">
              {{ submitLabel }}
            </button>
            <template v-if="publish.canSchedule">
              <button
                class="btn primary split-toggle"
                type="button"
                :disabled="publish.publishing"
                aria-haspopup="listbox"
                aria-label="选择发布方式"
                :aria-expanded="modeMenuOpen"
                @click="modeMenuOpen = !modeMenuOpen"
              >
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>
              <ul v-show="modeMenuOpen" class="split-menu" role="listbox" aria-label="发布方式">
                <li>
                  <button class="split-option" :class="{ active: !publish.useSchedule }" type="button" role="option" :aria-selected="!publish.useSchedule" @click="pickPublishMode('immediate')">
                    审核通过后立即发布
                  </button>
                </li>
                <li>
                  <button class="split-option" :class="{ active: publish.useSchedule }" type="button" role="option" :aria-selected="publish.useSchedule" @click="pickPublishMode('scheduled')">
                    定时发布…
                  </button>
                </li>
              </ul>
            </template>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import type { PublishStore } from '~/composables/content/usePublish'
import { SCHEDULE_WINDOW_LABEL } from '~/composables/content/useArticleSchedule'

const props = defineProps<{
  // 页面侧 usePublish() 返回的 reactive store（状态+动作同源，页面与弹窗共用同一实例，随页面挂载销毁）
  publish: PublishStore
  // 编辑模式（?id=）标识：切换弹窗标题/确认按钮文案
  editId: string
}>()

const subjectSelectOptions = computed(() =>
  props.publish.subjects.map((item) => ({ value: String(item.id), label: item.title || '' }))
)

// 显隐双向绑定：页面 openPublish 校验通过后置 true，遮罩点击/×/取消/发布成功后关闭
const open = defineModel<boolean>()

// 封面选择框元素（上传动作 publish.handleCoverChange 从事件对象取文件并重置 value）
const coverInput = ref<HTMLInputElement | null>(null)

// 封面拖拽上传：与点击选择共用 publish.handleCoverFile；拖拽事件由 useFileDrop 统一处理
const {
  dragging: coverDragging,
  reset: resetCoverDragging,
  handleDragEnter: handleCoverDragEnter,
  handleDragOver: handleCoverDragOver,
  handleDragLeave: handleCoverDragLeave,
  handleDrop: handleCoverDrop,
  handleOverlayDragOver,
  handleOverlayDrop
} = useFileDrop({
  disabled: () => props.publish.coverUploading,
  onFiles: (files) => {
    const [file] = files
    if (file) {
      void props.publish.handleCoverFile(file)
    }
  }
})

watch(open, (visible) => {
  if (!visible) {
    resetCoverDragging()
    modeMenuOpen.value = false
  }
})

// 发布方式菜单（可定时时才有）：主按钮文案随当前方式变化，定时下显示「定时发布」
const modeMenuOpen = ref(false)
const splitRef = ref<HTMLElement | null>(null)
const submitLabel = computed(() => {
  if (props.publish.publishing) {
    return props.publish.confirmBusyLabel
  }
  return props.publish.useSchedule ? '定时发布' : props.publish.confirmLabel
})

// 切到定时时给出默认时间（明天 09:00，恒在可选窗口内），避免空值直接提交
const pickPublishMode = (mode: 'immediate' | 'scheduled') => {
  props.publish.publishForm.publishMode = mode
  if (mode === 'scheduled') {
    props.publish.initScheduleTime()
  }
  modeMenuOpen.value = false
}

const onDocumentClick = (event: MouseEvent) => {
  if (modeMenuOpen.value && splitRef.value && !splitRef.value.contains(event.target as Node)) {
    modeMenuOpen.value = false
  }
}

const onDocumentKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && modeMenuOpen.value) {
    modeMenuOpen.value = false
  }
}

// 提交期间收起菜单
watch(
  () => props.publish.publishing,
  (publishing) => {
    if (publishing) {
      modeMenuOpen.value = false
    }
  }
)

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onDocumentKeydown)
})
</script>

<style lang="less" scoped>
// 隐藏原生文件选择框（页面工具栏图片按钮的 .img-input 为各自 scoped 内的独立声明）
.img-input {
  display: none;
}

.publish-overlay {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: rgba(0, 0, 0, 0.45);

  .publish-modal {
    width: 480px;
    max-width: calc(100vw - 32px);
    padding: 20px 24px;
    background-color: var(--color-surface);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-2);

    .modal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 18px;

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

    .modal-row {
      display: flex;
      gap: 12px;
      margin-bottom: 14px;

      // 四字标签（定时时间）13px 约需 52px，列宽留到 56px 且不换行（此前 48px 会把四字标签折成两行）
      .row-label {
        flex-shrink: 0;
        width: 56px;
        padding-top: 8px;
        font-size: 13px;
        color: var(--color-text-2);
        text-align: right;
        white-space: nowrap;
      }

      .row-field {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 8px;

        .subject-select {
          flex: 1;
          min-width: 0;
        }

        .subject-retry {
          flex-shrink: 0;
          padding: 6px 10px;
          border: 1px solid var(--color-primary);
          border-radius: var(--radius-sm);
          background-color: transparent;
          font-size: 12px;
          color: var(--color-primary);
          cursor: pointer;
          white-space: nowrap;
          transition: background-color 0.2s ease;

          &:hover {
            background-color: var(--color-primary-light);
          }
        }
      }
    }

    // 会员审核说明：浅色提示条，与表单行留出间距
    .audit-note {
      margin: -6px 0 14px;
      padding: 8px 12px;
      border-radius: var(--radius-sm);
      background-color: var(--color-primary-light);
      font-size: 12px;
      line-height: 18px;
      color: var(--color-primary);
    }

    // 封面上传限制的前置提示：与输入区左缘对齐（标签列宽 56px + 间距 12px）
    .upload-hint {
      margin: -6px 0 14px 68px;
      font-size: 12px;
      color: var(--color-text-3);
    }

    .cover-field.dragging .cover-box {
      border-color: var(--color-primary);
      border-style: solid;
    }

    .cover-box {
      width: 240px;
      height: 135px;
      padding: 0;
      border: 1px dashed var(--color-border);
      border-radius: var(--radius-sm);
      background-color: var(--color-bg);
      cursor: pointer;
      overflow: hidden;
      transition: border-color 0.2s ease;
      position: relative;

      &:hover:not(:disabled) {
        border-color: var(--color-primary);
      }

      &:disabled {
        cursor: wait;
      }

      .cover-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }

      .cover-placeholder {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 6px;
        font-size: 12px;
        color: var(--color-text-3);
      }

      // 已选封面时的悬浮操作层：点击任意处可更换
      .cover-remove {
        position: absolute;
        right: 6px;
        bottom: 6px;
        padding: 3px 10px;
        border: 0;
        border-radius: var(--radius-sm);
        background-color: rgba(0, 0, 0, 0.55);
        color: #fff;
        font-size: 12px;
        cursor: pointer;
        opacity: 0;
        transition:
          opacity 0.2s ease,
          background-color 0.2s ease;

        &:hover {
          background-color: rgba(209, 36, 47, 0.8);
        }
      }

      // 拖入图片时的提示层：覆盖封面预览，提示松手即上传
      .cover-drop-mask {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background-color: var(--color-primary-light);
        font-size: 13px;
        color: var(--color-primary);
        pointer-events: none;
      }
    }

    &:hover .cover-remove {
      opacity: 1;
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

    .form-textarea {
      resize: vertical;
      line-height: 1.7;
    }

    .form-tip {
      margin: 0 0 4px 68px;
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

    // 拆分按钮：主按钮 + 箭头共用一个主色块（中间以细线分隔）；不可定时时不带箭头，与普通按钮无异
    .split-btn {
      display: inline-flex;
      position: relative;

      &.split .split-main {
        border-top-right-radius: 0;
        border-bottom-right-radius: 0;
      }

      .split-toggle {
        padding: 7px 8px;
        border-top-left-radius: 0;
        border-bottom-left-radius: 0;
        border-left: 1px solid rgba(255, 255, 255, 0.35);

        svg {
          display: block;
          color: #fff;
          transition: transform 0.2s ease;
        }
      }

      // 菜单朝上展开：按钮位于弹窗底部，朝下会被视口裁掉
      .split-menu {
        position: absolute;
        right: 0;
        bottom: calc(100% + 6px);
        z-index: 30;
        min-width: 100%;
        margin: 0;
        padding: 4px;
        list-style: none;
        background-color: var(--color-surface);
        border: 1px solid var(--color-border-light);
        border-radius: var(--radius-md);
        box-shadow: var(--shadow-2);
      }

      .split-option {
        display: block;
        width: 100%;
        padding: 6px 10px;
        border: 0;
        border-radius: var(--radius-sm);
        background-color: transparent;
        font-size: 13px;
        color: var(--color-text-2);
        text-align: left;
        white-space: nowrap;
        cursor: pointer;
        transition:
          background-color 0.15s ease,
          color 0.15s ease;

        &:hover {
          background-color: var(--color-bg);
          color: var(--color-text-1);
        }

        &.active {
          background-color: var(--color-primary-light);
          color: var(--color-primary);
          font-weight: 500;
        }
      }
    }

    .split-btn.open .split-toggle svg {
      transform: rotate(180deg);
    }
  }
}
</style>
