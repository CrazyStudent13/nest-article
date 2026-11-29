<!--
/**
 * 图片裁剪对话框（admin 版，UI/交互与 client 端 Common/ImageCropModal 逐一对齐）
 * @description 单栏舞台 + 底部工具行的轻量弹窗（非 el-dialog 双栏预览版），VueCropper 全站唯一挂载点；
 *              导出统一走共享 compressImage（WebP q0.9 + 1600px 尺寸上限，@nest-acticle/utils），
 *              上传由父级自行接各自接口（封面 /common/upload、头像 uploadAvatar）。
 *              两端改裁剪交互时对照 client 版同步即可，类名/结构保持一致便于对照维护。
 *
 * @example
 * <ImageCropDialog v-model="visible" :img-src="source" :aspect-ratio="[16, 9]" @confirm="onConfirm" />
 */
-->
<template>
  <Teleport to="body">
    <div v-if="modelValue" class="crop-overlay" @click.self="handleCancel">
      <div class="crop-modal">
        <div class="modal-head">
          <h2>{{ title }}</h2>
          <button class="modal-close" type="button" @click="handleCancel">×</button>
        </div>

        <div class="crop-stage">
          <VueCropper
            v-if="modelValue"
            ref="cropperRef"
            :img="imgSrc"
            :auto-crop="true"
            :fixed="!!aspectRatio"
            :fixed-number="aspectRatio || [1, 1]"
            :full="true"
            :center-box="true"
            :info="true"
            output-type="png"
            :can-move="true"
            :original="true"
            :auto-crop-width="320"
            :auto-crop-height="180"
            :can-scale="true"
            style="width: 100%; height: 100%" />
        </div>

        <!-- 工具：旋转 / 缩放 / 重置（图标与 client 版一致） -->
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
          <button v-if="showSkip" class="btn ghost" type="button" @click="emit('skip')">跳过裁切</button>
          <button class="btn ghost" type="button" @click="handleCancel">取消</button>
          <button class="btn primary" type="button" :disabled="encoding" @click="handleConfirm">
            {{ encoding ? '处理中…' : '确认裁剪' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { VueCropper } from 'vue-cropper';
import 'vue-cropper/dist/index.css';

import { compressImage } from '@/utils/image';

defineProps({
  modelValue: {
    type: Boolean,
    default: false
  },
  // 裁剪源（dataURL / objectURL 均可）
  imgSrc: {
    type: String,
    default: ''
  },
  title: {
    type: String,
    default: '裁剪图片'
  },
  // 裁剪框固定宽高比 [w, h]（如 [16, 9]、[1, 1]）；不传自由裁剪
  aspectRatio: {
    type: Array,
    default: null
  },
  showSkip: {
    type: Boolean,
    default: false
  }
});

const emit = defineEmits(['update:modelValue', 'confirm', 'skip']);

const cropperRef = ref<any>(null);
const encoding = ref(false);

const rotateLeft = () => cropperRef.value?.rotateLeft();
const rotateRight = () => cropperRef.value?.rotateRight();
const changeScale = (num: number) => cropperRef.value?.changeScale(num || 1);
const resetCropper = () => cropperRef.value?.refresh();

const handleCancel = () => emit('update:modelValue', false);

// 确定：取选区 Blob → 共享 compressImage 编码（WebP q0.9 + 1600px 上限）→ 交父级上传；
// 对话框不自行关闭——上传成败由父级决定何时收起（失败保持现场）
const handleConfirm = () => {
  if (encoding.value) {
    return;
  }
  encoding.value = true;
  cropperRef.value?.getCropBlob(async (blob: Blob | null) => {
    if (!blob) {
      encoding.value = false;
      ElMessage.error('裁剪图片失败');
      return;
    }
    try {
      const encoded = await compressImage(blob);
      encoding.value = false;
      emit('confirm', { blob: encoded, type: encoded.type });
    } catch {
      // 编码失败回落裁剪原图（父级按实际类型命名），不阻塞流程
      encoding.value = false;
      ElMessage.warning('图片编码失败，将使用原图上传');
      emit('confirm', { blob, type: blob.type });
    }
  });
};
</script>

<style scoped lang="scss">
// 与 client 端 Common/ImageCropModal 同款骨架（遮罩 + 居中卡片），色值按 admin 主题直写
.crop-overlay {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background-color: rgba(0, 0, 0, 0.45);
}

.crop-modal {
  width: 560px;
  max-width: 100%;
  max-height: 80vh;
  overflow-y: auto;
  padding: 16px 20px;
  background-color: #fff;
  border-radius: 8px;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.22);
}

.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;

  h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: #303133;
  }

  .modal-close {
    padding: 0 4px;
    border: 0;
    background-color: transparent;
    font-size: 20px;
    line-height: 24px;
    color: #909399;
    cursor: pointer;

    &:hover {
      color: #303133;
    }
  }
}

.crop-stage {
  height: 360px;
  background-color: #f7f8fa;
  border-radius: 6px;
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
    border-radius: 6px;
    background-color: transparent;
    color: #606266;
    cursor: pointer;
    transition:
      background-color 0.15s ease,
      color 0.15s ease;

    &:hover {
      background-color: #f7f8fa;
      color: #303133;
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

  .btn {
    padding: 8px 16px;
    border: 1px solid transparent;
    border-radius: 6px;
    font-size: 13px;
    line-height: 20px;
    cursor: pointer;
    transition: all 0.15s ease;

    &.ghost {
      border-color: #dcdfe6;
      background-color: #fff;
      color: #606266;

      &:hover {
        color: #409eff;
        border-color: #c6e2ff;
      }
    }

    &.primary {
      background-color: #409eff;
      color: #fff;

      &:hover {
        background-color: #79bbff;
      }

      &:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
    }
  }
}
</style>
