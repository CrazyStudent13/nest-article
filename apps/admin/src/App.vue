<template>
  <el-config-provider :locale="zhCn" :size="size">
    <router-view />
  </el-config-provider>
</template>

<script setup lang="ts">
import zhCn from 'element-plus/es/locale/lang/zh-cn';

import useAppStore from '@/store/modules/app';
import useSettingsStore from '@/store/modules/settings';
import { handleThemeStyle } from '@/utils/theme';

const appStore = useAppStore();

// el-config-provider 的 size 仅接受三态枚举；cookie 存储值收敛到合法取值（异常值回退 default，el-plus 亦按默认处理）
const size = computed(() => (['default', 'small', 'large'].includes(appStore.size) ? appStore.size : 'default') as 'default' | 'small' | 'large');

onMounted(() => {
  nextTick(() => {
    // 初始化主题样式
    handleThemeStyle(useSettingsStore().theme);
  });
});
</script>
