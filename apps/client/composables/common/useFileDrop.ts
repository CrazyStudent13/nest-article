// 文件拖拽投放通用逻辑（封面、反馈附件共用）：拖拽态高亮 + dragDepth 抵消子元素进出触发的 dragleave +
// 松手交付文件列表 + 弹窗遮罩兜底阻止浏览器直接打开拖入文件；disabled 期间仍拦截浏览器默认行为，但不进入高亮也不回调
export interface FileDropOptions {
  onFiles: (files: File[]) => void
  disabled?: () => boolean
}

export const useFileDrop = (options: FileDropOptions) => {
  const dragging = ref(false)
  let dragDepth = 0

  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types || []).includes('Files')

  const reset = () => {
    dragDepth = 0
    dragging.value = false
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
