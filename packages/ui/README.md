# @nest-acticle/ui

共享 UI 组件包：admin（Vue3 + Element Plus）与 client（Nuxt）共用的界面组件——目前含 `ImageCropDialog` 图片裁剪对话框（单栏舞台 + 旋转缩放重置工具行 + 取消/确认裁剪），与 client 端 `Common/ImageCropModal` 同款 UI/交互/类名结构，两端改裁剪交互时对照同步即可。

## 使用

```vue
<script setup lang="ts">
import { ImageCropDialog } from '@nest-acticle/ui'
import '@nest-acticle/ui/style.css'

// 确认事件携带编码后的 Blob（WebP q0.9 + 1600px 上限，见 @nest-acticle/utils compressImage），
// 上传/文件命名/错误提示都是宿主业务（组件纯 emit 契约，不含宿主 UI 反馈）
const onConfirm = ({ blob, type, fallback }: { blob: Blob; type: string; fallback: boolean }) => {
  if (fallback) {
    // 编码失败已回落裁剪原图，宿主可提示
  }
  uploadToServer(new File([blob], `file.${type === 'image/webp' ? 'webp' : 'png'}`, { type }))
}
const onError = (message: string) => showToast(message, 'error')
</script>

<template>
  <ImageCropDialog v-model="visible" :img-src="source" :aspect-ratio="[1, 1]" @confirm="onConfirm" @error="onError" />
</template>
```

## Props / 事件

| 名称 | 类型 | 说明 |
|---|---|---|
| `modelValue` | `boolean` | 弹窗显隐（v-model） |
| `imgSrc` | `string` | 裁剪源（dataURL / objectURL 均可） |
| `title` | `string` | 弹窗标题，默认「裁剪图片」 |
| `aspectRatio` | `[number, number]` | 裁剪框固定宽高比（如 `[16, 9]`、`[1, 1]`），不传自由裁剪 |
| `showSkip` | `boolean` | 是否显示「跳过裁切」按钮（封面场景用） |

事件：`confirm`（`{ blob, type, fallback }`——`fallback: true` 表示编码失败已回落原图）、`skip`、`update:modelValue`、`error`（裁剪失败信息）。

## 主题

样式跟随宿主 `--color-*` 语义 token（未定义时落内置浅色兜底值）：`--color-surface`（卡片底）、`--color-bg`（舞台/工具 hover 底）、`--color-text-1/2/3`（文字层次）、`--color-border-light`（描边）、`--color-primary` / `--color-primary-hover`（主按钮）。client 暗色模式经既有 token 自动跟随，admin 无需配置。

## 开发

```bash
pnpm --filter @nest-acticle/ui build   # vite lib mode 产物 dist（index.mjs/js + style.css + d.ts）
```

组件按文件夹组织：`src/<组件名>/`（SFC + 目录内 `index.ts`），新增组件加目录后在 `src/index.ts` 注册。
