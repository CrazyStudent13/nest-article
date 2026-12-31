<!--
/**
 * 封面裁切上传组件
 * @description 支持图片上传、在线裁切、统一压缩编码的封面图片上传组件
 * @features
 * - 支持图片格式验证和大小限制
 * - 提供在线裁切功能（共享 ImageCropDialog，裁切框比例与预览框保持一致）
 * - 统一压缩编码：WebP q0.9 + 1600px 尺寸上限（utils/image.ts IMAGE_ENCODE_DEFAULTS，裁剪与跳过/免裁路径同口径）
 * - 支持预览、更换、删除等操作
 * - 可选裁切模式，支持跳过裁切直接上传
 *
 * @example
 * // 基础使用（启用裁切）
 * <ImageUploadCover v-model="coverUrl" />
 *
 * // 自定义尺寸
 * <ImageUploadCover v-model="coverUrl" :max-size="10" width="400px" />
 *
 * // 禁用裁切功能
 * <ImageUploadCover v-model="coverUrl" :enable-crop="false" />
 */
-->
<template>
  <div class="upload-cover-container">
    <!-- 上传热区：点击打开文件选择（预览操作按钮点击已 stop 冒泡） -->
    <div class="cover-uploader" @click="triggerSelect">
      <!-- 预览区域 -->
      <div v-if="imageUrl" class="cover-preview">
        <img :src="imageUrl" class="cover-image" alt="封面" />
        <div v-if="compact" class="cover-actions compact-actions" @click.stop>
          <div class="compact-replace-btn" title="更换图标" role="button" aria-label="更换图标" @click="triggerSelect">
            <el-icon><Refresh /></el-icon>
          </div>
        </div>
        <div v-else class="cover-actions" @click.stop>
          <div class="action-item" @click="handlePreview">
            <el-icon><ZoomIn /></el-icon>
            <span>预览</span>
          </div>
          <div class="action-item" @click="triggerSelect">
            <el-icon><Refresh /></el-icon>
            <span>更换</span>
          </div>
          <div v-if="showDeleteBtn" class="action-item" @click="handleRemove">
            <el-icon><Delete /></el-icon>
            <span>删除</span>
          </div>
        </div>
      </div>

      <!-- 上传占位符 -->
      <div v-else class="cover-placeholder">
        <el-icon class="placeholder-icon">
          <Plus />
        </el-icon>
        <span class="placeholder-text">{{ uploadText }}</span>
        <span v-if="sizeTip" class="placeholder-tip">{{ sizeTip }}</span>
      </div>
    </div>
    <input ref="fileInputRef" accept="image/*" style="display: none" type="file" @change="handleFileChange" />

    <!-- 预览对话框 -->
    <AppDialog v-model="previewVisible" title="封面预览" width="900px">
      <img :src="imageUrl" class="preview-full" alt="预览" />
    </AppDialog>

    <!-- 裁切对话框（共享 @nest-article/ui，与 client 同款 UI）：编码在对话框内完成，这里只接结果上传 -->
    <ImageCropDialog
      v-model="cropDialogVisible"
      :img-src="cropImageSource"
      title="裁切封面"
      :aspect-ratio="fixedNumber"
      :show-skip="true"
      @confirm="handleCropConfirm"
      @error="handleCropError"
      @skip="skipCropAndUpload" />
  </div>
</template>

<script setup lang="ts">
import { Delete, Plus, Refresh, ZoomIn } from '@element-plus/icons-vue';
import { ImageCropDialog } from '@nest-article/ui';
import '@nest-article/ui/style.css';

import { uploadCommonImage } from '@/composables/common/useImageUpload';

const props = defineProps({
  modelValue: {
    type: String,
    default: ''
  },
  // 最大文件大小(MB)
  maxSize: {
    type: Number,
    default: 5
  },
  // 上传路径参数
  path: {
    type: String,
    default: ''
  },
  // 建议尺寸提示
  sizeTip: {
    type: String,
    default: '建议尺寸 800x450'
  },
  // 上传提示文字
  uploadText: {
    type: String,
    default: '上传封面'
  },
  // 是否显示删除按钮
  showDeleteBtn: {
    type: Boolean,
    default: true
  },
  // 紧凑模式：hover 仅显示一个更换图标按钮，不展示预览/删除/文字（适合小尺寸图标）
  compact: {
    type: Boolean,
    default: false
  },
  // 容器宽度
  width: {
    type: String,
    default: '100%'
  },
  // 宽高比（如 16/9, 4/3, 1/1），同时是上传热区的占位比例
  aspectRatio: {
    type: String,
    default: '16 / 9'
  },
  // 裁切框宽高比（如 16/9, 4/3, 1/1），不传与占位比例一致
  cropRatio: {
    type: String,
    default: ''
  },
  // 是否启用裁切功能
  enableCrop: {
    type: Boolean,
    default: true
  },
  // 上传前验证回调，返回 false 则阻止上传
  beforeUploadCheck: {
    type: Function,
    default: null
  }
});

const emit = defineEmits(['update:modelValue']);

const fileInputRef = ref<HTMLInputElement | null>(null);
const imageUrl = ref('');
const previewVisible = ref(false);

// 裁切相关数据
const cropDialogVisible = ref(false);
const cropImageSource = ref('');
const cropObjectUrl = ref('');
const currentUploadFile = ref<File | null>(null); // 保存当前待上传的文件

// 计算裁切框的固定宽高比（默认与占位比例一致，cropRatio 可覆盖）
const fixedNumber = computed(() => {
  const ratio = (props.cropRatio || props.aspectRatio).split('/');
  return [parseFloat(ratio[0]), parseFloat(ratio[1])];
});

// 监听modelValue变化
watch(
  () => props.modelValue,
  (val) => {
    if (val) {
      imageUrl.value = val.startsWith('http') || val.startsWith('/') ? val : `${import.meta.env.VITE_APP_BASE_API}${val}`;
    } else {
      imageUrl.value = '';
    }
  },
  { immediate: true }
);

// 裁切对话框收起时清理现场
watch(cropDialogVisible, (visible) => {
  if (!visible) {
    if (cropObjectUrl.value) {
      URL.revokeObjectURL(cropObjectUrl.value);
      cropObjectUrl.value = '';
    }
    cropImageSource.value = '';
    currentUploadFile.value = null;
  }
});

/**
 * 打开文件选择
 */
function triggerSelect() {
  fileInputRef.value?.click();
}

/**
 * 文件选择校验：类型 / 大小 / 自定义回调，通过后分流裁切或直传
 */
function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) {
    return;
  }

  // 验证文件类型
  if (!file.type.startsWith('image/')) {
    ElMessage.error('只能上传图片文件!');
    return;
  }

  // 验证文件大小
  if (file.size / 1024 / 1024 >= props.maxSize) {
    ElMessage.error(`图片大小不能超过 ${props.maxSize}MB!`);
    return;
  }

  // 执行自定义验证回调
  if (props.beforeUploadCheck && typeof props.beforeUploadCheck === 'function') {
    if (props.beforeUploadCheck() === false) {
      return;
    }
  }

  // 校验通过：启用裁切则打开对话框，否则直接压缩上传
  if (props.enableCrop) {
    openCropDialog(file);
  } else {
    void processUpload(file, baseNameOf(file.name));
  }
}

/**
 * 打开裁切对话框
 */
function openCropDialog(file: File) {
  currentUploadFile.value = file;
  cropObjectUrl.value = URL.createObjectURL(file);
  cropImageSource.value = cropObjectUrl.value;
  cropDialogVisible.value = true;
}

/**
 * 裁切确认：编码已在对话框内完成（WebP q0.9 + 1600px 上限），这里只接结果上传
 */
function handleCropConfirm({ blob }: { blob: Blob }) {
  // 编码回落提示已由共享助手统一弹出（fallback 标记不再需要逐个调用方处理）
  void processUpload(blob, 'cover');
}

/**
 * 裁切失败提示（对话框经 error 事件透出，宿主自行渲染）
 */
function handleCropError(message: string) {
  ElMessage.error(message);
}

/**
 * 跳过裁切直接上传（原图走同一压缩管线）
 */
function skipCropAndUpload() {
  if (!currentUploadFile.value) {
    ElMessage.error('没有可上传的文件');
    return;
  }
  cropDialogVisible.value = false;
  void processUpload(currentUploadFile.value, baseNameOf(currentUploadFile.value.name));
}

/**
 * 统一上传管线：压缩编码与上传由共享助手 uploadCommonImage 完成（裁切/跳过/免裁三条路径共用），这里只接结果与收尾
 * @param source 待上传图片（原图 File 或裁剪编码产物 Blob）
 * @param fileBaseName 目标文件名主干（不含扩展名，扩展名按实际编码类型落）
 */
async function processUpload(source: Blob | File, fileBaseName: string) {
  // 显示加载提示
  const loading = ElLoading.service({
    lock: true,
    text: '正在处理图片...',
    background: 'rgba(0, 0, 0, 0.7)'
  });

  try {
    // 压缩编码与上传由共享助手完成（WebP q0.9 + 1600px 上限，失败回落原图）；
    // 上传失败信封由 useRequest 拦截器统一 message 提示，这里保持现场不重复提示
    const saved = await uploadCommonImage(source, { baseName: fileBaseName, path: props.path || undefined });
    if (!saved) {
      ElMessage.error('上传失败：未获取到图片地址');
      return;
    }

    // 更新预览URL（优先后端 url，相对路径拼完整地址）
    imageUrl.value = saved.startsWith('http') || saved.startsWith('/') ? saved : `${import.meta.env.VITE_APP_BASE_API}${saved}`;
    // 触发v-model更新（通常保存 fileName 或 url）
    emit('update:modelValue', saved);
    // 收起裁切对话框
    cropDialogVisible.value = false;
    ElMessage.success('上传成功');
  } catch (error) {
    console.error('上传失败:', error);
  } finally {
    loading.close();
  }
}

/**
 * 取文件名主干（去扩展名）
 */
function baseNameOf(name: string) {
  return name.replace(/\.[^.]+$/, '') || 'image';
}

/**
 * 删除封面
 */
function handleRemove() {
  imageUrl.value = '';
  emit('update:modelValue', '');
  ElMessage.success('已删除封面');
}

/**
 * 预览封面
 */
function handlePreview() {
  if (imageUrl.value) {
    previewVisible.value = true;
  }
}
</script>

<style scoped lang="scss">
.upload-cover-container {
  width: 100%;
}

.cover-uploader {
  border: 2px dashed var(--el-border-color);
  border-radius: 8px;
  cursor: pointer;
  position: relative;
  overflow: hidden;
  transition: all 0.3s;
  width: v-bind(width);
  aspect-ratio: v-bind(aspectRatio);

  &:hover {
    border-color: var(--el-color-primary);
  }
}

.cover-preview {
  width: 100%;
  height: 100%;
  position: relative;
  border-radius: 6px;
  overflow: hidden;

  .cover-image {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .cover-actions {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 20px;
    opacity: 0;
    transition: opacity 0.3s;
    background: rgba(0, 0, 0, 0.5);
    color: #fff;

    .action-item {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      padding: 10px 16px;
      border-radius: 8px;
      transition: all 0.3s;

      .el-icon {
        font-size: 24px;
      }

      span {
        font-size: 14px;
      }

      &:hover {
        background: rgba(255, 255, 255, 0.15);
      }

      &:nth-child(3):hover {
        color: #f56c6c;
      }
    }
  }

  .cover-actions.compact-actions {
    gap: 0;
    background: rgba(0, 0, 0, 0.38);

    .compact-replace-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 38px;
      height: 38px;
      padding: 0;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.94);
      color: var(--el-text-color-primary);
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
      transition: transform 0.2s, color 0.2s;

      .el-icon {
        font-size: 20px;
      }

      &:hover {
        color: var(--el-color-primary);
        transform: scale(1.08);
      }
    }
  }

  &:hover .cover-actions {
    opacity: 1;
  }
}

.cover-placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background: var(--el-fill-color-lighter);

  .placeholder-icon {
    font-size: 40px;
    color: var(--el-color-primary);
    margin-bottom: 12px;
  }

  .placeholder-text {
    font-size: 14px;
    color: var(--el-text-color-regular);
    margin-bottom: 4px;
  }

  .placeholder-tip {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}

.preview-full {
  width: 100%;
  max-height: 70vh;
  object-fit: contain;
  display: block;
  margin: 0 auto;
}
</style>
