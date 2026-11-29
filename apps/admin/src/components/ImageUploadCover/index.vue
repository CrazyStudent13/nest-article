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
    <el-upload ref="uploadRef" :action="uploadUrl" :before-upload="handleBeforeUpload" :http-request="customUpload" :show-file-list="false" accept="image/*" class="cover-uploader">
      <!-- 预览区域 -->
      <div v-if="imageUrl" class="cover-preview">
        <img :src="imageUrl" class="cover-image" alt="封面" />
        <div class="cover-actions" @click.stop>
          <div class="action-item" @click="handlePreview">
            <el-icon><ZoomIn /></el-icon>
            <span>预览</span>
          </div>
          <div class="action-item" @click="handleReupload">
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
    </el-upload>

    <!-- 预览对话框 -->
    <el-dialog v-model="previewVisible" append-to-body title="封面预览" width="900px">
      <img :src="imageUrl" class="preview-full" alt="预览" />
    </el-dialog>

    <!-- 裁切对话框（共享收敛版）：编码在对话框内完成，这里只接结果上传 -->
    <ImageCropDialog
      v-model="cropDialogVisible"
      :img-src="cropImageSource"
      title="裁切封面"
      :aspect-ratio="fixedNumber"
      :preview-width="previewWidth"
      :preview-height="computedPreviewHeight"
      :show-skip="true"
      @confirm="handleCropConfirm"
      @skip="skipCropAndUpload" />
  </div>
</template>

<script setup lang="ts">
import { Delete, Plus, Refresh, ZoomIn } from '@element-plus/icons-vue';

import { getToken } from '@/utils/auth';
import { compressImage } from '@/utils/image';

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
  // 容器宽度
  width: {
    type: String,
    default: '100%'
  },
  // 容器高度（支持具体值或aspect-ratio）
  height: {
    type: String,
    default: ''
  },
  // 宽高比（如 16/9, 4/3, 1/1）
  aspectRatio: {
    type: String,
    default: '16 / 9'
  },
  // 预览框宽度（像素）
  previewWidth: {
    type: Number,
    default: 300
  },
  // 预览框高度（像素），如果为 0 则根据宽高比自动计算
  previewHeight: {
    type: Number,
    default: 0
  },
  // 预览框宽高比（如 16/9, 4/3, 1/1），仅当 previewHeight 为 0 时生效
  previewRatio: {
    type: String,
    default: '16 / 9'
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

const uploadRef = ref(null);
const imageUrl = ref('');
const previewVisible = ref(false);
const uploadUrl = ref(`${import.meta.env.VITE_APP_BASE_API}/common/upload`);

// 裁切相关数据
const cropDialogVisible = ref(false);
const cropImageSource = ref('');
const cropObjectUrl = ref('');
const currentUploadFile = ref<File | null>(null); // 保存当前待上传的文件

// 计算裁切框的固定宽高比（与预览框一致）
const fixedNumber = computed(() => {
  const ratio = props.previewRatio.split('/');
  return [parseFloat(ratio[0]), parseFloat(ratio[1])];
});

// 计算预览框高度
const computedPreviewHeight = computed(() => {
  if (props.previewHeight > 0) {
    return props.previewHeight;
  }
  // 根据预览宽高比计算高度
  const ratio = props.previewRatio.split('/');
  const ratioValue = parseFloat(ratio[0]) / parseFloat(ratio[1]);
  return Math.round(props.previewWidth / ratioValue);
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
 * 上传前验证
 */
function handleBeforeUpload(file: File) {
  // 验证文件类型
  const isImage = file.type.startsWith('image/');
  if (!isImage) {
    ElMessage.error('只能上传图片文件!');
    return false;
  }

  // 验证文件大小
  const isLtMaxSize = file.size / 1024 / 1024 < props.maxSize;
  if (!isLtMaxSize) {
    ElMessage.error(`图片大小不能超过 ${props.maxSize}MB!`);
    return false;
  }

  // 执行自定义验证回调
  if (props.beforeUploadCheck && typeof props.beforeUploadCheck === 'function') {
    const checkResult = props.beforeUploadCheck();
    if (checkResult === false) {
      // 验证失败，阻止上传
      return false;
    }
  }

  // 验证通过，继续处理
  // 如果启用了裁切功能，打开裁切对话框
  if (props.enableCrop) {
    openCropDialog(file);
  } else {
    // 否则直接压缩上传
    void processUpload(file, baseNameOf(file.name));
  }

  // 阻止默认上传行为（因为我们已经手动处理了）
  return false;
}

/**
 * 自定义上传逻辑（el-upload http-request 挂名，实际处理在 before-upload 分流）
 */
function customUpload(options: { file: File }) {
  void processUpload(options.file, baseNameOf(options.file.name));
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
function handleCropConfirm({ blob, type }: { blob: Blob; type: string }) {
  void processUpload(blob, 'cover', type);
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
 * 统一上传管线：压缩编码 → FormData → 上传（裁切/跳过/免裁三条路径共用，原 customUpload + submitCrop 两份重复逻辑收敛于此）
 * @param source 待上传图片（原图 File 或裁剪编码产物 Blob）
 * @param fileBaseName 目标文件名主干（不含扩展名，扩展名按实际编码类型落）
 * @param sourceType 产物的 MIME 类型（裁剪产物携带；原图路径缺省按压缩结果）
 */
async function processUpload(source: Blob | File, fileBaseName: string, sourceType?: string) {
  // 显示加载提示
  const loading = ElLoading.service({
    lock: true,
    text: '正在处理图片...',
    background: 'rgba(0, 0, 0, 0.7)'
  });

  try {
    // 统一压缩编码（跳过/免裁路径同样生效，大图等比缩至 1600 上限）
    let encoded: Blob = source;
    try {
      encoded = await compressImage(source);
    } catch (error) {
      console.error('图片编码失败，使用原图上传:', error);
      ElMessage.warning('图片编码失败，将使用原图上传');
    }

    // 按实际类型命名（client 裁剪导出同口径）
    const type = sourceType || encoded.type || 'image/png';
    const ext = type === 'image/webp' ? 'webp' : type === 'image/jpeg' ? 'jpg' : 'png';
    const uploadFile = new File([encoded], `${fileBaseName}.${ext}`, { type });

    // 构建FormData
    const formData = new FormData();
    formData.append('file', uploadFile);

    // 添加路径参数
    if (props.path) {
      formData.append('path', props.path);
    }

    // 发送请求
    const response = await fetch(uploadUrl.value, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${getToken()}`
      },
      body: formData
    });

    const res = await response.json();

    if (res.code === 200) {
      const data = res.data;
      // 优先使用后端返回的 url 字段，如果没有则拼接 fileName
      const previewUrl = data.url || (data.fileName.startsWith('http') || data.fileName.startsWith('/') ? data.fileName : `${import.meta.env.VITE_APP_BASE_API}${data.fileName}`);

      // 更新预览URL
      imageUrl.value = previewUrl;

      // 触发v-model更新（通常保存 fileName 或 url）
      emit('update:modelValue', data.url || data.fileName);

      // 收起裁切对话框
      cropDialogVisible.value = false;

      ElMessage.success('上传成功');
    } else {
      ElMessage.error(res.msg || '上传失败');
    }
  } catch (error) {
    console.error('上传失败:', error);
    ElMessage.error('上传失败，请重试');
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
 * 重新上传
 */
function handleReupload() {
  if (uploadRef.value) {
    uploadRef.value.$el.querySelector('input').click();
  }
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
  :deep(.el-upload) {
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
