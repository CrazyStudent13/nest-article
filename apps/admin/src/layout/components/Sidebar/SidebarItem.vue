<template>
  <div v-if="!item.hidden">
    <template v-if="hasOneShowingChild(item.children, item) && (!onlyOneChild.children || onlyOneChild.noShowingChildren) && !item.alwaysShow">
      <app-link v-if="onlyOneChild.meta" :to="resolvePath(onlyOneChild.path, onlyOneChild.query)">
        <el-menu-item :class="{ 'submenu-title-noDropdown': !isNest }" :index="resolvePath(onlyOneChild.path)">
          <svg-icon :icon-class="onlyOneChild.meta.icon || (item.meta && item.meta.icon)" />
          <template #title>
            <span class="menu-title" :title="hasTitle(onlyOneChild.meta.title)">{{ onlyOneChild.meta.title }}</span>
          </template>
        </el-menu-item>
      </app-link>
    </template>

    <el-sub-menu v-else ref="subMenu" :index="resolvePath(item.path)" popper-append-to-body>
      <template v-if="item.meta" #title>
        <svg-icon :icon-class="item.meta && item.meta.icon" />
        <span class="menu-title" :title="hasTitle(item.meta.title)">{{ item.meta.title }}</span>
      </template>

      <sidebar-item v-for="child in item.children" :key="child.path" :base-path="resolvePath(child.path)" class="nest-menu" :is-nest="true" :item="child" />
    </el-sub-menu>
  </div>
</template>

<script setup lang="ts">
import { isExternal } from '@nest-article/utils';

import { getNormalPath } from '@/composables/common/useCommon';

import AppLink from './Link.vue';

import type { PropType } from 'vue';
import type { AppRouteRecordRaw } from '@/router';

const props = defineProps({
  // route object
  item: {
    type: Object as PropType<AppRouteRecordRaw>,
    required: true
  },
  isNest: {
    type: Boolean,
    default: false
  },
  basePath: {
    type: String,
    default: ''
  }
});

// 运行时两态：子路由项本身（hasOneShowingChild 命中唯一子路由）或父记录的降级快照（path 清空 + noShowingChildren 标记）
const onlyOneChild = ref<Partial<AppRouteRecordRaw> & { noShowingChildren?: boolean }>({});

function hasOneShowingChild(children = [], parent) {
  if (!children) {
    children = [];
  }
  const showingChildren = children.filter((item) => {
    if (item.hidden) {
      return false;
    } else {
      // Temp set(will be used if only has one showing child)
      onlyOneChild.value = item;
      return true;
    }
  });

  // When there is only one child router, the child router is displayed by default
  if (showingChildren.length === 1) {
    return true;
  }

  // Show parent if there are no child router to display
  if (showingChildren.length === 0) {
    onlyOneChild.value = { ...parent, path: '', noShowingChildren: true };
    return true;
  }

  return false;
}

// 双重载：模板把单参调用结果直接喂给 el-menu-item 的 :index（string），带 query 的双参调用（app-link 的 :to）才可能返回定位对象
function resolvePath(routePath: string): string;
function resolvePath(routePath: string, routeQuery: string): string | { path: string; query: any };
function resolvePath(routePath: string, routeQuery?: string): string | { path: string; query: any } {
  if (isExternal(routePath)) {
    return routePath;
  }
  if (isExternal(props.basePath)) {
    return props.basePath;
  }
  if (routeQuery) {
    const query = JSON.parse(routeQuery);
    return { path: getNormalPath(`${props.basePath}/${routePath}`), query: query };
  }
  return getNormalPath(`${props.basePath}/${routePath}`);
}

function hasTitle(title) {
  if (title.length > 5) {
    return title;
  } else {
    return '';
  }
}
</script>
