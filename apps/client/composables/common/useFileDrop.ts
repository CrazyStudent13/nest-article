// 文件拖拽投放通用逻辑（封面、反馈附件共用）：拖拽态高亮 + dragDepth 抵消子元素进出触发的 dragleave +
// 松手交付文件列表 + 弹窗遮罩兜底阻止浏览器直接打开拖入文件；disabled 期间仍拦截浏览器默认行为，但不进入高亮也不回调。
// 高亮复位的三重保障：1) 弹窗（专栏编辑/反馈/发布）每次打开都是全新挂载（v-if），useFileDrop 卸载时
// onBeforeUnmount(reset) 自动复位；2) 松手（drop）与遮罩兜底投放即复位；3) 看门狗兜底——Esc 取消拖拽等场景
// 浏览器可能不派发 dragleave（Firefox 曾有此缺陷），dragover 悬停期间按规范 ≤350ms 一次持续触发，
// 超过间隔没有再来即视为拖拽已结束，复位拖拽态，防止「松开上传」高亮残留在仍开着的弹窗上
const DRAGOVER_WATCHDOG_MS = 1000

export interface FileDropOptions {
  onFiles: (files: File[]) => void
  disabled?: () => boolean
}

export const useFileDrop = (options: FileDropOptions) => {
  const dragging = ref(false)
  let dragDepth = 0
  let dragoverWatchdog: ReturnType<typeof setTimeout> | null = null

  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types || []).includes('Files')

  const disarmWatchdog = () => {
    if (dragoverWatchdog) {
      clearTimeout(dragoverWatchdog)
      dragoverWatchdog = null
    }
  }

  const reset = () => {
    dragDepth = 0
    dragging.value = false
    disarmWatchdog()
  }

  const armWatchdog = () => {
    if (dragoverWatchdog) {
      clearTimeout(dragoverWatchdog)
    }
    dragoverWatchdog = setTimeout(reset, DRAGOVER_WATCHDOG_MS)
  }

  const handleDragEnter = (event: DragEvent) => {
    if (!hasFiles(event)) {
      return
    }
    event.preventDefault()
    if (options.disabled?.()) {
      return
    }
    dragDepth += 1
    dragging.value = true
    armWatchdog()
  }

  const handleDragOver = (event: DragEvent) => {
    if (!hasFiles(event)) {
      return
    }
    event.preventDefault()
    if (options.disabled?.()) {
      return
    }
    dragging.value = true
    armWatchdog()
  }

  const handleDragLeave = () => {
    dragDepth = Math.max(dragDepth - 1, 0)
    if (dragDepth === 0) {
      dragging.value = false
    }
  }

  const handleDrop = (event: DragEvent) => {
    const files = Array.from(event.dataTransfer?.files || [])
    if (!files.length) {
      return
    }
    event.preventDefault()
    reset()
    if (options.disabled?.()) {
      return
    }
    options.onFiles(files)
  }

  // 拖到弹窗非目标区松手时阻止浏览器直接打开文件，避免填写/编辑现场丢失
  const handleOverlayDragOver = (event: DragEvent) => {
    if (hasFiles(event)) {
      event.preventDefault()
    }
  }

  const handleOverlayDrop = (event: DragEvent) => {
    if (!event.dataTransfer?.files?.length) {
      return
    }
    event.preventDefault()
    reset()
  }

  onBeforeUnmount(reset)

  return {
    dragging,
    reset,
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handleOverlayDragOver,
    handleOverlayDrop
  }
}
