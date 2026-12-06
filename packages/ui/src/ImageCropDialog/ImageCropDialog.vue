<!--
/**
 * ImageCropDialog 图片裁剪对话框（admin/client 共享，UI 与交互逐一对齐）
 * @description 单栏舞台 + 底部工具行的轻量弹窗，VueCropper 全站唯一挂载点；
 *              确认后统一走 @nest-article/utils compressImage 编码（WebP q0.9 + 1600px 尺寸上限），
 *              产出 Blob 经 confirm 事件交宿主自行上传（封面 /common/upload、头像 uploadAvatar 各自接接口）。
 * @theme 样式跟随宿主 --color-* 语义 token（client 暗色模式自动跟随），未定义时落到内置浅色兜底值：
 *        --color-surface（卡片底）/ --color-bg（舞台与工具 hover 底）/ --color-text-1/2/3（文字层次）
 *        / --color-border-light（幽灵按钮描边）/ --color-primary + --color-primary-hover（主按钮）。
 *
 * @example
 * import { ImageCropDialog } from '@nest-article/ui'
 * import '@nest-article/ui/style.css'
 *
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
import { ref } from 'vue';

import { compressImage } from '@nest-article/utils';
import 'vue-cropper/dist/index.css';
// 直引编译产物子路径——包 types 声明链拖入未带 d.ts 的原始 TS 源（见 types/vue-cropper.d.ts）
import { VueCropper } from 'vue-cropper/dist/vue-cropper.es.js';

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

// 纯 emit 契约：组件不做任何宿主 UI 反馈（无 element-plus 依赖），提示由宿主各自渲染
// （admin ElMessage / client showToast），错误信息经 error 事件透出
const emit = defineEmits(['update:modelValue', 'confirm', 'skip', 'error']);

const cropperRef = ref<any>(null);
const encoding = ref(false);

const rotateLeft = () => cropperRef.value?.rotateLeft();
const rotateRight = () => cropperRef.value?.rotateRight();
const changeScale = (num: number) => cropperRef.value?.changeScale(num || 1);
const resetCropper = () => cropperRef.value?.refresh();

const handleCancel = () => emit('update:modelValue', false);

// 确定：取选区 Blob → compressImage 编码（WebP q0.9 + 1600px 上限）→ confirm 交宿主上传；
// 对话框不自行关闭——上传成败由宿主决定何时收起（失败保持现场）
const handleConfirm = () => {
  if (encoding.value) {
    return;
  }
  encoding.value = true;
  cropperRef.value?.getCropBlob(async (blob: Blob | null) => {
    if (!blob) {
      encoding.value = false;
      // 裁剪失败交宿主提示
      emit('error', '裁剪图片失败');
      return;
    }
    try {
      const encoded = await compressImage(blob);
      encoding.value = false;
      emit('confirm', { blob: encoded, type: encoded.type, fallback: false });
    } catch {
      // 编码失败回落裁剪原图（宿主按实际类型命名），不阻塞流程
      encoding.value = false;
      emit('confirm', { blob, type: blob.type, fallback: true });
    }
  });
};
</script>

<style scoped lang="scss">
// 与 client 端 Common/ImageCropModal 同款骨架；主题 token 未定义时落到内置浅色兜底值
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
  background-color: var(--color-surface, #fff);
  border-radius: var(--radius-md, 8px);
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
    color: var(--color-text-1, #303133);
  }

  .modal-close {
    padding: 0 4px;
    border: 0;
    background-color: transparent;
    font-size: 20px;
    line-height: 24px;
    color: var(--color-text-3, #909399);
    cursor: pointer;

    &:hover {
      color: var(--color-text-1, #303133);
    }
  }
}

.crop-stage {
  height: 360px;
  background-color: var(--color-bg, #f7f8fa);
  border-radius: var(--radius-md, 6px);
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
    border-radius: var(--radius-sm, 6px);
    background-color: transparent;
    color: var(--color-text-2, #606266);
    cursor: pointer;
    transition:
      background-color 0.15s ease,
      color 0.15s ease;

    &:hover {
      background-color: var(--color-bg, #f7f8fa);
      color: var(--color-text-1, #303133);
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
    border-radius: var(--radius-sm, 6px);
    font-size: 13px;
    line-height: 20px;
    cursor: pointer;
    transition: all 0.15s ease;

    &.ghost {
      border-color: var(--color-border-light, #dcdfe6);
      background-color: var(--color-surface, #fff);
      color: var(--color-text-2, #606266);

      &:hover {
        color: var(--color-primary, #409eff);
        border-color: var(--color-primary-light, #c6e2ff);
      }
    }

    &.primary {
      background-color: var(--color-primary, #409eff);
      color: #fff;

      &:hover {
        background-color: var(--color-primary-hover, #79bbff);
      }

      &:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
    }
  }
}
</style>
