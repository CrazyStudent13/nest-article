<template>
  <div class="user-info-head" @click="triggerSelect()">
    <img class="img-circle img-lg" :src="imgSource" title="点击上传头像" />
    <!-- 裁剪对话框（共享 @nest-article/ui，与 client 同款 UI）：选中文件后弹出、仅裁剪刚选的图——流程与 client 同序（先选图后裁剪） -->
    <ImageCropDialog
      v-model="dialogVisible"
      :img-src="cropSource"
      title="修改头像"
      :aspect-ratio="[1, 1]"
      @confirm="handleCropConfirm"
      @error="handleCropError" />
    <input ref="fileInputRef" accept="image/*" style="display: none" type="file" @change="handleFileChange" />
  </div>
</template>

<script setup lang="ts">
import { uploadAvatar } from '@/api/system/user';
import defAva from '@/assets/images/avatar.webp';
import useUserStore from '@/store/modules/user';
import { getImageUrl } from '@/utils/image';
import { ImageCropDialog } from '@nest-article/ui';
import '@nest-article/ui/style.css';

// ==================== Props ====================
const props = defineProps({
  user: {
    type: Object,
    default: () => ({})
  }
});

// ==================== Emits ====================
const emit = defineEmits(['updateAvatar']);

// ==================== 实例和字段 ====================
const userStore = useUserStore();

// ==================== 响应式数据 ====================
const dialogVisible = ref(false);
const imgSource = ref(''); // 头像展示（默认头像 / 已上传头像）
const cropSource = ref(''); // 裁剪源（选中的新图，dataURL）
const fileInputRef = ref<HTMLInputElement | null>(null);

// ==================== 监听 Props 变化 ====================
// 监听 user prop 变化，更新头像显示（profile 页已对 avatar 做过 getImageUrl/默认头像处理，
// 且 getImageUrl 对 /static 构建资产幂等——直接使用即可，再包装会错拼 /api 前缀）
watch(
  () => props.user?.avatar,
  (newAvatar) => {
    // 如果头像为空，使用默认头像；否则使用 getImageUrl 处理
    const imgUrl = newAvatar ? getImageUrl(newAvatar) : defAva;
    imgSource.value = imgUrl;
    // 同时更新 store，保持一致
    userStore.avatar = imgUrl;
  },
  { immediate: true }
);

// ==================== 方法定义 ====================

// 点击头像 → 打开文件选择（选中后再弹裁剪，与 client 同序）
const triggerSelect = () => {
  fileInputRef.value?.click();
};

// 选择图片文件：校验类型与 2MB 上限，读入为裁剪源并弹出裁剪对话框
const handleFileChange = (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) {
    return;
  }

  // 验证文件类型
  if (!file.type.startsWith('image/')) {
    ElMessage.error('文件格式错误，请上传图片类型，如：JPG，PNG 后缀的文件');
    return;
  }

  // 验证文件大小 2MB 以内
  if (file.size > 2 * 1024 * 1024) {
    ElMessage.error('头像图片大小不能超过 2MB');
    return;
  }

  // 读取文件 → 设为裁剪源 → 弹出裁剪对话框（失败提示，不弹窗）
  const reader = new FileReader();
  reader.readAsDataURL(file);
  reader.onload = () => {
    cropSource.value = reader.result as string;
    dialogVisible.value = true;
  };
  reader.onerror = () => {
    ElMessage.error('图片读取失败，请重试');
  };
};

// 裁剪确认：编码已在对话框内完成（WebP q0.9 统一口径），这里只接结果上传
const handleCropConfirm = async ({ blob, type, fallback }: { blob: Blob; type: string; fallback: boolean }) => {
  if (fallback) {
    ElMessage.warning('图片编码失败，将使用原图上传');
  }
  // 生成带时间戳的文件名，扩展名按实际编码类型落（WebP 统一口径）
  const ext = type === 'image/webp' ? 'webp' : type === 'image/jpeg' ? 'jpg' : 'png';
  const fileName = `avatar_${Date.now()}.${ext}`;

  // 创建 FormData
  const formData = new FormData();
  formData.append('avatarfile', new File([blob], fileName, { type }), fileName);

  try {
    // 上传到服务器
    const response = await uploadAvatar(formData);

    // 后端返回的 data 就是完整的用户对象，包含 avatar 字段
    const avatarPath = response.data.avatar || response.data.imgUrl;

    // 获取完整的图片 URL（使用统一工具方法）
    const imgUrl = getImageUrl(avatarPath);

    // 1. 先通知父组件更新（这样外部头像会立即刷新）
    emit('updateAvatar', avatarPath);

    // 2. 更新 Pinia Store
    userStore.avatar = imgUrl;

    // 3. 更新本地显示
    imgSource.value = imgUrl;

    // 4. 关闭弹窗
    dialogVisible.value = false;

    // 5. 显示成功提示
    ElMessage.success('修改成功');
  } catch (error) {
    console.error('上传头像失败:', error);
    ElMessage.error('上传头像失败，请重试');
  }
};

// 裁剪失败提示（对话框经 error 事件透出，宿主自行渲染）
const handleCropError = (message: string) => {
  ElMessage.error(message);
};
</script>

<style lang="scss" scoped>
.user-info-head {
  position: relative;
  display: inline-block;
  height: 120px;
}

.user-info-head:hover:after {
  content: '+';
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  color: #eee;
  background: rgba(0, 0, 0, 0.5);
  font-size: 24px;
  font-style: normal;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  cursor: pointer;
  line-height: 110px;
  border-radius: 50%;
}

/* 以下三条原为 ruoyi.scss 全局规则，仅头像裁剪使用，收编于此 */
.img-circle {
  border-radius: 50%;
}

.img-lg {
  width: 120px;
  height: 120px;
}
</style>
