<!-- 全局图片裁剪弹窗：配合 composables/common/useImageCrop 的 cropImage() 使用，挂载在 app.vue 跨布局可用。
     裁剪 UI/编码下沉共享包 @nest-article/ui（与 admin 端同款同管线：vue-cropper + compressImage
     WebP q0.9 + 1600px 上限），此壳只做 useImageCrop 状态接线与 client 侧错误提示 -->
<template>
  <ImageCropDialog
    :model-value="state.open"
    :img-src="state.src"
    :title="state.title"
    :aspect-ratio="state.aspectRatio ? [state.aspectRatio, 1] : undefined"
    @update:model-value="handleVisibleChange"
    @confirm="handleConfirm"
    @error="handleError" />
</template>

<script setup lang="ts">
import { ImageCropDialog } from '@nest-article/ui'
import '@nest-article/ui/style.css'

const state = useImageCrop()

// 取消/点 ×/点遮罩关闭：对话框 emit update:modelValue(false)，由此兑现 cancelCrop（reject 'cancel' + 释放 objectURL）；
// 确认裁剪路径由 handleConfirm -> confirmCrop 先清空句柄并关闭，不触发此事件（即使触发亦幂等安全）
const handleVisibleChange = (visible: boolean) => {
  if (!visible) {
    cancelCrop()
  }
}

// 确认：编码已在对话框内完成（WebP q0.9 + 1600 上限），confirmCrop 落 File（按实际类型命名）
const handleConfirm = ({ blob }: { blob: Blob; type: string; fallback: boolean }) => {
  confirmCrop(blob)
}

// 裁剪失败提示（对话框经 error 事件透出，弹窗保持现场可重试）
const handleError = (message: string) => {
  showToast(message, 'error')
}
</script>
