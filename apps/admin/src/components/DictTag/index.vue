<template>
  <!-- 命中字典项：按后端配置的 elTagType 渲染彩色标签 -->
  <!-- disable-transitions：字典异步加载后标签类型切换会残留旧标签，关掉过渡避免重复渲染 -->
  <el-tag v-if="matched" :type="tagType" disable-transitions effect="light" size="small">{{ matched.label }}</el-tag>
  <!-- 未命中但有值：以 info 标签展示原值，保持信息可见 -->
  <el-tag v-else-if="hasValue" disable-transitions type="info" effect="light" size="small">{{ value }}</el-tag>
</template>

<script setup lang="ts">
import useDictStore from '@/store/modules/dict';

const props = defineProps({
  // 字典类型
  type: {
    type: String,
    required: true
  },
  // 字典值（null/undefined/'' 不渲染任何内容）
  value: {
    type: [String, Number],
    default: undefined
  }
});

const dictStore = useDictStore();

const matched = computed(() => (dictStore.getDict(props.type) || []).find((item) => item.value == props.value));
const hasValue = computed(() => props.value !== undefined && props.value !== null && props.value !== '');
// el-tag 的 type 仅接受五态；字典项 elTagType 为后端字符串（listClass），收敛到合法取值
const tagType = computed(
  () => (matched.value?.elTagType || 'default') as 'primary' | 'success' | 'warning' | 'info' | 'danger'
);

// 字典缺失时触发加载（store 层自带本地缓存与并发请求去重）
watchEffect(() => {
  if (!dictStore.getDict(props.type)) {
    dictStore.loadDict(props.type).catch(() => {});
  }
});
</script>
