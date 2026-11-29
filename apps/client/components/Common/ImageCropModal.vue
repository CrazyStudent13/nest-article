<!-- 全局图片裁剪弹窗：配合 composables/useImageCrop 的 cropImage() 使用，挂载在 app.vue 跨布局可用。
     裁剪内核与 admin 收敛为同款 vue-cropper（异步加载不进 SSR/首屏），导出统一走共享 compressImage
     （WebP q0.9 + 1600px 尺寸上限，@nest-acticle/utils）——两端上传图片同参数同管线 -->
<template>
  <Teleport to="body">
    <div v-if="state.open" class="crop-overlay" @click.self="handleCancel">
      <div class="crop-modal">
        <div class="modal-head">
          <h2>{{ state.title }}</h2>
          <button class="modal-close" type="button" @click="handleCancel">×</button>
        </div>

        <div class="crop-stage">
          <VueCropper
            v-if="cropperReady"
            ref="cropperRef"
            :auto-crop="true"
            :fixed="!!state.aspectRatio"
            :fixed-number="state.aspectRatio ? [state.aspectRatio, 1] : [1, 1]"
            :full="true"
            :center-box="true"
            :info="true"
            output-type="png"
            :can-move="true"
            :original="true"
            :auto-crop-width="320"
            :auto-crop-height="180"
            :can-scale="true"
            :img="state.src"
            style="width: 100%; height: 100%" />
        </div>

        <!-- 工具：旋转 / 缩放 / 重置 -->
        <div class="crop-tools">
          <button class="tool" type="button" title="向左旋转 90°" @click="rotateLeft">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="1 4 1 10 7 10" />
              <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
            </svg>
          </button>
          <button class="tool" type="button" title="向右旋转 90°" @click="rotateRight">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="23 4 23 10 17 10" />
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
            </svg>
          </button>
          <button class="tool" type="button" title="放大" @click="changeScale(1)">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.5" y2="16.5" />
              <line x1="8" y1="11" x2="14" y2="11" />
              <line x1="11" y1="8" x2="11" y2="14" />
            </svg>
          </button>
          <button class="tool" type="button" title="缩小" @click="changeScale(-1)">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.5" y2="16.5" />
              <line x1="8" y1="11" x2="14" y2="11" />
            </svg>
          </button>
          <button class="tool tool-text" type="button" title="恢复原图" @click="resetCropper">重置</button>
        </div>

        <div class="modal-actions">
          <button class="btn ghost" type="button" @click="handleCancel">取消</button>
          <button class="btn primary" type="button" :disabled="confirming" @click="handleConfirm">
            {{ confirming ? '处理中…' : '确认裁剪' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { compressImage } from '@nest-acticle/utils'

import 'vue-cropper/dist/index.css'

// vue-cropper 异步加载：只在弹窗打开时拉取 chunk，不进 SSR 与首屏 bundle（与原 cropperjs 动态引入同口径）。
// 直引编译产物子路径——包 types 声明链拖入未带 d.ts 的原始 TS 源会被 vue-tsc 跟进报错，类型由 types/vue-cropper.d.ts 接管
const VueCropper = defineAsyncComponent(async () => {
  const m = await import('vue-cropper/dist/vue-cropper.es.js')
  return m.VueCropper
})

const state = useImageCrop()
const cropperRef = ref<any>(null)
const cropperReady = ref(false)
const confirming = ref(false)

// 弹窗开合驱动 VueCropper 挂载/卸载（v-if 销毁即释放裁剪实例与预览地址）
watch(
  () => state.value.open,
  async (open) => {
    if (open) {
      await nextTick()
      cropperReady.value = true
    } else {
      cropperReady.value = false
      confirming.value = false
    }
  }
)

const rotateLeft = () => cropperRef.value?.rotateLeft()
const rotateRight = () => cropperRef.value?.rotateRight()
const changeScale = (num: number) => cropperRef.value?.changeScale(num || 1)
const resetCropper = () => cropperRef.value?.refresh()

const handleCancel = () => cancelCrop()

// 确认：取选区 Blob → 共享 compressImage 编码（WebP q0.9 + 1600 上限，与 admin 同参数）→ confirmCrop 落 File
const handleConfirm = () => {
  if (!cropperRef.value || confirming.value) {
    return
  }
  confirming.value = true
  cropperRef.value.getCropBlob(async (blob: Blob | null) => {
    if (!blob) {
      confirming.value = false
      showToast('裁剪失败，请重试', 'error')
      return
    }
    try {
      const encoded = await compressImage(blob)
      confirming.value = false
      confirmCrop(encoded)
    } catch {
      // 编码失败回落裁剪原图（confirmCrop 按实际类型命名），不阻塞流程
      confirming.value = false
      confirmCrop(blob)
    }
  })
}
</script>

<style lang="less" scoped>
.crop-overlay {
  position: fixed;
  inset: 0;
  z-index: 300;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: rgba(0, 0, 0, 0.45);
}

.crop-modal {
  width: 560px;
  max-width: calc(100vw - 32px);
  padding: 16px 20px;
  background-color: var(--color-surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
}

.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;

  h2 {
    font-size: 16px;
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

.crop-stage {
  height: 360px;
  background-color: var(--color-bg);
  border-radius: var(--radius-sm);
  overflow: hidden;
}

.crop-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 12px 0 4px;

  .tool {
    width: 34px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: var(--radius-sm);
    background-color: transparent;
    color: var(--color-text-2);
    cursor: pointer;
    transition:
      background-color 0.15s ease,
      color 0.15s ease;

    &:hover {
      background-color: var(--color-bg);
      color: var(--color-text-1);
    }

    &.tool-text {
      width: auto;
      padding: 0 12px;
      font-size: 13px;
    }
  }
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 12px;

  // 按钮样式走全局 .btn/.btn.ghost/.btn.primary（base.less），此处只管布局
}

@media (max-width: 640px) {
  .crop-stage {
    height: 260px;
  }
}
</style>
