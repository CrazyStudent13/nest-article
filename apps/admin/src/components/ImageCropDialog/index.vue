<!--
/**
 * 图片裁剪对话框（admin 共享收敛版）
 * @description VueCropper 全站唯一挂载点：封面、头像等上传场景共用一套裁剪交互与编码管线
 * @features
 * - 左侧裁剪区（固定比例或固定尺寸选区）+ 右侧实时预览（矩形/圆形）
 * - 缩放/旋转工具栏；可选「跳过裁切」「重新选图」按钮
 * - 确定后统一走 compressImage 编码（WebP q0.9 + 1600px 尺寸上限，见 utils/image.ts）
 * - 只负责产出编码后的 Blob，上传由父级自行接各自接口（封面 /common/upload、头像 uploadAvatar）
 *
 * @example
 * <ImageCropDialog v-model="visible" :img-src="source" :aspect-ratio="[16, 9]" @confirm="onConfirm" />
 */
-->
<template>
  <el-dialog :model-value="modelValue" append-to-body :title="title" :width="width" @opened="cropperReady = true" @close="handleClose" @closed="cropperReady = false">
    <el-row :gutter="20">
      <el-col :span="12">
        <div class="cropper-wrapper">
          <VueCropper
            v-if="cropperReady"
            ref="cropperRef"
            :img="imgSrc"
            :auto-crop="true"
            :fixed="!!aspectRatio"
            :fixed-number="aspectRatio || [1, 1]"
            :fixed-box="fixedBox"
            :full="true"
            :center-box="true"
            :info="true"
            output-type="png"
            :can-move="true"
            :original="true"
            :auto-crop-width="cropBoxWidth"
            :auto-crop-height="cropBoxHeight"
            :can-scale="canScale"
            @real-time="handleRealTime"
            style="width: 100%; height: 100%" />
        </div>
      </el-col>
      <el-col :span="12">
        <div class="crop-preview-container">
          <div class="crop-preview-box" :class="{ 'is-circle': circlePreview }" :style="previewBoxStyle">
            <div v-if="previews.url" class="crop-preview-scaler" :style="scalerStyle">
              <img :src="previews.url" :style="previews.img" alt="裁剪预览" />
            </div>
          </div>
          <p class="preview-tip">实时预览</p>
        </div>
      </el-col>
    </el-row>
    <template #footer>
      <div class="crop-dialog-footer">
        <div class="footer-left">
          <el-button :icon="Plus" circle title="放大" @click="changeScale(1)" />
          <el-button :icon="Minus" circle title="缩小" @click="changeScale(-1)" />
          <el-button :icon="RefreshLeft" circle title="向左旋转" @click="rotateLeft" />
          <el-button :icon="RefreshRight" circle title="向右旋转" @click="rotateRight" />
        </div>
        <div class="footer-right">
          <el-button v-if="showReselect" @click="emit('reselect')">重新选图</el-button>
          <el-button @click="emit('update:modelValue', false)">取 消</el-button>
          <el-button v-if="showSkip" type="info" @click="emit('skip')">跳过裁切</el-button>
          <el-button type="primary" :loading="encoding" @click="handleConfirm">确 定</el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { Minus, Plus, RefreshLeft, RefreshRight } from '@element-plus/icons-vue';
import { VueCropper } from 'vue-cropper';
import 'vue-cropper/dist/index.css';

import { compressImage } from '@/utils/image';

const props = defineProps({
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
  width: {
    type: String,
    default: '900px'
  },
  // 裁剪框固定宽高比 [w, h]（如 [16, 9]）；fixedBox 场景选区尺寸固定可不传
  aspectRatio: {
    type: Array,
    default: null
  },
  // 选区是否固定尺寸（头像场景，配合 cropBoxWidth/Height）
  fixedBox: {
    type: Boolean,
    default: false
  },
  cropBoxWidth: {
    type: Number,
    default: 200
  },
  cropBoxHeight: {
    type: Number,
    default: 200
  },
  canScale: {
    type: Boolean,
    default: true
  },
  // 预览形状：圆头像传 true
  circlePreview: {
    type: Boolean,
    default: false
  },
  previewWidth: {
    type: Number,
    default: 300
  },
  // 预览框高度，0 时按 aspectRatio 推导
  previewHeight: {
    type: Number,
    default: 0
  },
  showSkip: {
    type: Boolean,
    default: false
  },
  showReselect: {
    type: Boolean,
    default: false
  }
});

const emit = defineEmits(['update:modelValue', 'confirm', 'skip', 'reselect']);

const cropperRef = ref(null);
// VueCropper 挂载门控：等 el-dialog @opened（过渡完成、容器有实际尺寸）再挂载——
// 跟 modelValue 直接挂载会在弹窗动画期以零尺寸初始化，裁剪区只出棋盘格底不见图
const cropperReady = ref(false);
const previews = ref<Record<string, any>>({});
const encoding = ref(false);

// 预览框高度：0 时按裁剪比例推导（无比例则正方形）
const previewBoxHeight = computed(() => {
  if (props.previewHeight > 0) {
    return props.previewHeight;
  }
  const [w, h] = props.aspectRatio || [1, 1];
  return Math.round(props.previewWidth / (w / h));
});

const previewBoxStyle = computed(() => ({
  width: `${props.previewWidth}px`,
  height: `${previewBoxHeight.value}px`
}));

// 实时预览缩放对齐：vue-cropper 的 real-time 样式以选区实际尺寸为基准，
// 预览窗设为选区尺寸后再等比缩放到预览框，内容才能与选区对齐
const scalerStyle = computed(() => {
  const cropW = previews.value.w;
  const cropH = previews.value.h;
  if (!cropW || !cropH) {
    return {};
  }
  const scale = Math.min(props.previewWidth / cropW, previewBoxHeight.value / cropH);
  return {
    width: `${cropW}px`,
    height: `${cropH}px`,
    transform: `scale(${scale})`,
    transformOrigin: 'top left'
  };
});

const changeScale = (num: number) => {
  cropperRef.value?.changeScale(num || 1);
};

const rotateLeft = () => {
  cropperRef.value?.rotateLeft();
};

const rotateRight = () => {
  cropperRef.value?.rotateRight();
};

const handleRealTime = (data: Record<string, any>) => {
  previews.value = data;
};

const handleClose = () => {
  emit('update:modelValue', false);
  previews.value = {};
};

// 确定：取选区 Blob → 统一参数压缩编码（WebP q0.9 + 1600px 上限）→ 交父级上传；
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
// 裁剪器包裹层（棋盘格背景模拟遮罩）
.cropper-wrapper {
  width: 100%;
  height: 400px;
  border: 2px solid var(--el-border-color);
  border-radius: 8px;
  overflow: hidden;
  background-color: #f5f5f5;
  background-image:
    linear-gradient(45deg, #e0e0e0 25%, transparent 25%),
    linear-gradient(-45deg, #e0e0e0 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #e0e0e0 75%),
    linear-gradient(-45deg, transparent 75%, #e0e0e0 75%);
  background-size: 20px 20px;
  background-position:
    0 0,
    0 10px,
    10px -10px,
    -10px 0px;
}

.crop-preview-container {
  width: 100%;
  height: 400px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;

  .crop-preview-box {
    border: 2px dashed var(--el-border-color);
    border-radius: 8px;
    overflow: hidden;
    background-color: var(--el-fill-color-lighter);
    position: relative;
    transition: all 0.3s;

    // 圆形预览（头像场景）
    &.is-circle {
      border-radius: 50%;
      border-style: solid;
      box-shadow: 0 0 4px #ccc;
    }
  }

  .crop-preview-scaler {
    position: relative;
    overflow: hidden;

    img {
      position: absolute;
      top: 0;
      left: 0;
      display: block;
    }
  }

  .preview-tip {
    margin-top: 12px;
    font-size: 14px;
    color: var(--el-text-color-secondary);
  }
}

.crop-dialog-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 10px;

  .footer-left {
    display: flex;
    gap: 10px;
  }

  .footer-right {
    display: flex;
    gap: 10px;
  }
}
</style>
