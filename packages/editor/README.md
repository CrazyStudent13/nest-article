# @nest-article/editor

Markdown 编辑器共享包：client（Nuxt）与 admin（Vue3）共用的编辑与预览组件——`MarkdownEditor`（textarea + 工具栏 + Ctrl+B/I 快捷键 + 字数/行数统计 + 左写右预览 + 粘贴/按钮/拖拽图片上传 + 拖入 .md 导入）与 `ArticlePreview`（发布前整页预览：详情页版式 + 正文渲染 + ESC/锁滚动）。编辑体验与前台写作完全一致；预览渲染走 `@nest-article/markdown`（预览即前台呈现）。

## 使用

```vue
<script setup lang="ts">
import { MarkdownEditor } from '@nest-article/editor'
import '@nest-article/editor/style.css'
import '@nest-article/markdown/style.css' // 预览区的 markdown-body 样式（与文章详情页同源）

// 上传经回调注入：裁剪/上传/地址补全是宿主业务
const uploadImage = (file: File) =>
  cropImage(file).then((cropped) => uploadToServer(cropped, 'article/content')).then((url) => toAbsUrl(url))
</script>

<template>
  <MarkdownEditor v-model="content" :upload-image="uploadImage">
    <template #status-extra>
      <span class="status-hint">附加状态（右对齐）</span>
    </template>
  </MarkdownEditor>
</template>
```

## API

props：

- `modelValue: string` — 正文内容（`v-model`）；
- `uploadImage?: (file: File) => Promise<string>` — 图片上传回调，返回 markdown 可用的 URL；未传时粘贴/按钮上传静默忽略并 `console.warn`。回调内 reject 即取消插入（提示由宿主负责）；
- `placeholder?: string` — 默认 `请输入内容（支持 Markdown 语法）`；
- `height?: string` — 编辑器整体高度，默认 `100%`；
- `preview?: boolean` — 左写右预览开关，默认 `true`（≤900px 窄屏自动隐藏预览）；
- `readonly?: boolean` — 只读态，默认 `false`（向后兼容，不传时行为完全不变）：textarea 只读、工具栏整体隐藏，快捷键、粘贴图片与文件拖入入口全部短路（拖入不拦截默认行为，浏览器直接拒绝投放），供宿主在审核锁定等只读场景使用。

emits：

- `update:modelValue`；
- `markdown-import` — 拖入 `.md` / `.markdown` 文件并插入后触发，载荷 `{ title: string; fileName: string }`。正文已按光标位置插入（YAML front matter 已剥离，不进入正文），`title` 取自 front matter，宿主可在标题为空时回填。

拖入文件时编辑器高亮并显示「松开导入 Markdown 文件或图片」：图片走 `uploadImage` 上传链路，`.md` 文件读取后按当前光标插入正文，不覆盖已有内容。`.md` 单文件上限 1MB，超限不导入并在状态栏提示文件名。

slots：

- `status-extra` — 底部状态栏附加内容（字数/行数右侧，宿主自行控制对齐/显隐）。

expose：

- `insertText(text: string)` — 在当前光标处插入文本（裁剪回填等外部插入用）。

## ArticlePreview（发布前预览）

按文章详情页版式拼装标题/作者/发布时间/专栏/封面/正文，正文复用 `@nest-article/markdown` 渲染（复制按钮/图片放大/mermaid 与详情页一致）。右栏内置作者卡（头像/昵称/文章/阅读/获赞）与目录（标题大纲、点击定位、滚动高亮），client 与 admin 看到同一套版式；`aside` 插槽可继续追加宿主自定义内容。

```vue
<script setup lang="ts">
import { ArticlePreview } from '@nest-article/editor'
import '@nest-article/editor/style.css'
import '@nest-article/markdown/style.css' // 正文 markdown-body 样式（与文章详情页同源）

const previewOpen = ref(false)
</script>

<template>
  <ArticlePreview
    v-model:open="previewOpen"
    :title="title"
    :content="content"
    :cover-url="coverUrl"
    :author-name="authorName"
    :author-avatar="authorAvatar"
    :author-href="authorHref"
    :author-stats="authorStats"
    :publish-time="publishTime"
    :subject-title="subjectTitle"
  >
</template>
```

props：

- `open?: boolean` — 遮罩显隐（支持 `v-model:open`），默认 `false`；
- `title?: string` — 文章标题，缺省显示「无标题」；
- `desc?: string` — 可选摘要，有值才显示在标题下方；
- `content?: string` — 正文 markdown；
- `coverUrl?: string` — 封面地址（相对/绝对由宿主补全）；
- `authorName?: string` — 作者昵称，缺省显示「佚名」；
- `authorAvatar?: string` — 作者头像（相对/绝对由宿主补全）；
- `authorHref?: string` — 作者空间链接；不传则作者区仅展示不可跳转；
- `authorStats?: { total; reads; likes } | null` — 作者统计，未传按 0 展示；
- `showAuthorCard?: boolean` — 是否展示右栏作者卡，默认 `true`；
- `publishTime?: string` — 发布时间；缺省时按打开时刻定格；
- `subjectTitle?: string` — 专栏名，有值才显示；
- `flagText?: string` — 顶栏左侧文案，默认 `预览 · 发布后的效果`；
- `annotations?: ArticlePreviewAnnotation[]` — 可选批注，传非空数组才启用左侧批注栏与原文高亮，默认 `[]`；
- `activeAnnotationId?: string | number | null` — 当前选中的批注 id（支持 `v-model:active-annotation-id`；不传时由组件内部维护）；以非空值打开预览时，对应批注卡片会自动闪两下高亮；
- `annotationTitle?: string` — 左侧批注栏标题，默认 `批注`。

emits：

- `update:open`；
- `update:activeAnnotationId` — 点击批注卡或正文高亮时发出新的选中 id；
- `annotation-click` — `{ annotation, index, source: 'card' | 'highlight' }`，点击批注卡 / 正文高亮时触发（与选中事件同时发出）。

slots：

- `aside` — 追加到右栏作者卡/目录之后（≤1000px 整体隐藏）；
- `annotation-card` — 自定义左侧批注卡内容，作用域参数：`{ annotation, index, order, active, located }`。`index` 是输入顺序（从 0 起），`order` 是按正文从上到下定位结果排出的展示序号（从 1 起，未定位的排在最后）。不传时用内置只读卡片；
- `annotations-header` — 自定义批注栏表头，作用域参数：`{ count }`。

expose：`scrollToAnnotation(id)` — 滚动到指定批注在正文中的位置（未定位到原文时无操作）。

目录在正文存在标题时自动展示（含点击定位与滚动高亮）。ESC 关闭（lightbox 打开时先关 lightbox），预览期间锁 body 滚动，退出时只还原自身加上的锁。

### 可选批注层（审核 / 作者反馈等只读或可编辑场景共用）

`annotations` 只是通用展示数据（`ArticlePreviewAnnotation`，由 `@nest-article/editor` 导出），不感知审核业务；审核状态、能否编辑、按钮等都通过 `#annotation-card` 插槽由宿主决定。

```ts
interface ArticlePreviewAnnotation {
  id: string | number
  quote: string // 要标出的原文片段（纯文本）
  occurrence?: number // 同一片段多次出现时指定第几次（从 0 起），不传取第一处
  label?: string // 卡片标题，如风险分类名
  note?: string // 卡片正文，如原因 / 审核意见
  tone?: 'danger' | 'warning' | 'info' | 'muted' // 强调色，默认 danger（红）；warning 琥珀 / info 蓝 / muted 灰
  statusText?: string // 卡片右上角状态文案，如「待确认」
}
```

```vue
<template>
  <ArticlePreview
    v-model:open="previewOpen"
    v-model:active-annotation-id="activeId"
    :title="title"
    :desc="desc"
    :content="content"
    :author-name="authorName"
    :flag-text="'审核预览 · 点击左侧批注可定位原文'"
    annotation-title="AI 审核意见"
    :annotations="annotations"
  >
    <!-- 可选：审核人可编辑批注文字、逐条选择「要求修改 / 忽略」；不传则是只读卡片 -->
    <template #annotation-card="{ annotation, order, active }">
      <div>{{ order }}. {{ annotation.label }} {{ annotation.statusText }}</div>
      <textarea v-model="annotation.note" />
      <button @click="setTone(annotation, 'danger')">要求修改</button>
      <button @click="setTone(annotation, 'muted')">忽略</button>
    </template>
  </ArticlePreview>
</template>
```

定位规则：

- 摘录会在标题 → 摘要 → 正文（渲染后的可见文字）里查找，忽略全部空白差异；支持跨粗体、链接等行内节点，命中片段会套上 `mark.na-annotation-mark` 并按 `tone` 着色；
- 同一摘录出现多次时优先按 `occurrence` 选第几处，不传取第一处；服务器在分析时可按「标题 → 摘要 → 正文」的可见文本顺序算出出现序号传入；
- 定位不到（Markdown 改写了文字、图片 alt、公式等）不会丢批注：卡片照常显示并带「未能在正文精确定位」提示，只是不做正文高亮与引线；正文中部分文本（排除按钮、svg、katex、script/style）参与匹配；
- 宽屏（≥960px）时左侧固定批注栏，卡片按对应高亮自上而下排布、重叠时顺延，SVG 曲线连接卡片与正文高亮；点击卡片 / 高亮双向联动选中。窄屏（<960px）自动变为正文上方的纵向批注列表（无引线、无绝对定位）；
- 高亮 <mark> 是组件动态插入的，样式全局收在 `.na-annotation-mark` 前缀下（覆盖 markdown 默认的黄色 mark 底）；引线/卡片使用 `.na-annotation-*` 命名空间，不会影响普通预览（不传 `annotations` 时零变化）；
- 关闭预览或组件卸载时会恢复被切分的文本节点；图片 / mermaid 异步撑高或窗口变化通过 `ResizeObserver` 自动重算引线。

## 样式

`dist/style.css` 为组件自身样式，规则分别收在 `.na-md-editor`、`.na-article-preview`、`.na-preview-author*` 与 `.na-toc-*` 命名空间下；颜色走宿主 CSS 变量（`--color-surface` / `--color-bg` / `--color-text-*` / `--color-border-light` / `--color-primary` / `--radius-sm`）并提供浅色回退默认值——client 主题经 tokens 生效，admin（无该变量体系）直接得到回退浅色。

预览区样式来自 `@nest-article/markdown/style.css`，由宿主显式引入（避免包内重复打包一份渲染样式）。

## 打包

vite lib mode（ESM + CJS，`cssFileName: style`）+ vue-tsc 生成 dts。说明：tsup 仅支持 esbuild 插件，`@vitejs/plugin-vue` 是 vite 插件无法挂入 tsup 管线，故 SFC 编译选型为 vite lib mode，产物 exports 形态与 `@nest-article/markdown` 对齐（双格式 js + 单一 types 入口 + style.css），两端零消费侧配置。
