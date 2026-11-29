<!-- 全局图片裁剪弹窗：配合 composables/useImageCrop 的 cropImage() 使用，挂载在 app.vue 跨布局可用。
     裁剪 UI/编码下沉共享包 @nest-acticle/ui（与 admin 端同款同管线：vue-cropper + compressImage
     WebP q0.9 + 1600px 上限），此壳只做 useImageCrop 状态接线与 client 侧错误提示 -->
<template>
  <ImageCropDialog
    v-model="state.open"
    :img-src="state.src"
    :title="state.title"
    :aspect-ratio="state.aspectRatio ? [state.aspectRatio, 1] : undefined"
    @confirm="handleConfirm"
    @error="handleError" />
</template>

<script setup lang="ts">
import { ImageCropDialog } from '@nest-acticle/ui'
import '@nest-acticle/ui/style.css'

const state = useImageCrop()

// 确认：编码已在对话框内完成（WebP q0.9 + 1600 上限），confirmCrop 落 File（按实际类型命名）
const handleConfirm = ({ blob }: { blob: Blob; type: string; fallback: boolean }) => {
  confirmCrop(blob)
}

// 裁剪失败提示（对话框经 error 事件透出，弹窗保持现场可重试）
const handleError = (message: string) => {
  showToast(message, 'error')
}
</script>
