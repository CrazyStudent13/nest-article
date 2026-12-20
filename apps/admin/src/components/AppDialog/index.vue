<!-- 管理端弹窗统一入口：包一层 el-dialog，只固定默认行为，不写任何样式（外观沿用 Element Plus 默认与全局规则）。
     默认挂到 body（避免被页面布局层级遮挡）、禁用点遮罩关闭（防止表单填到一半误触丢失）；
     其余属性、事件、插槽原样透传，页面按 el-dialog 的用法写即可。 -->
<template>
  <el-dialog v-bind="$attrs" :append-to-body="appendToBody" :close-on-click-modal="closeOnClickModal">
    <template v-for="name in Object.keys($slots)" :key="name" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false });

withDefaults(
  defineProps<{
    appendToBody?: boolean;
    closeOnClickModal?: boolean;
  }>(),
  { appendToBody: true, closeOnClickModal: false }
);
</script>
