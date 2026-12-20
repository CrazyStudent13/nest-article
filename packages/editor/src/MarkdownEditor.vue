<!-- 共享 Markdown 编辑器：textarea + 工具栏 + Ctrl+B/I 快捷键 + 字数/行数统计 + 左写右预览 + 粘贴/按钮图片上传。
     上传经 uploadImage 回调注入（裁剪/上传/地址补全是宿主业务，包不绑死任何 app 的体系）；
     预览渲染走 @nest-article/markdown 的 createMarkdownRenderer，与前台文章页同源；
     工具栏/快捷键/字数统计逻辑自 client useMarkdownEditor 逐行迁入（集合不变）。
     只读态（readonly，审核锁定等场景）：textarea 只读、隐藏工具栏、快捷键/粘贴/拖入全部短路；
     不传该 prop 时行为与旧版完全一致（两端既有用法向后兼容）。 -->
<template>
  <div
    ref="rootRef"
    class="na-md-editor"
    :class="{ 'na-md-editor-dragging': dragging, 'na-md-editor-readonly': readonly }"
    :style="{ height }"
    @dragenter="handleDragEnter"
    @dragover="handleDragOver"
    @dragleave="handleDragLeave"
    @drop="handleDrop"
  >
    <!-- 工具栏（只读态隐藏：插入类操作对只读内容无意义，逐个按钮禁用反而留一排灰按钮） -->
    <div v-if="!readonly" class="na-md-editor-toolbar">
      <button class="na-md-editor-tool-btn na-md-editor-tool-text" type="button" title="标题" @click="cycleHeading">H</button>
      <button class="na-md-editor-tool-btn na-md-editor-tool-text" type="button" title="加粗 (Ctrl+B)" @click="wrapInline('**', '**', '加粗文本')"><b>B</b></button>
      <button class="na-md-editor-tool-btn na-md-editor-tool-text" type="button" title="斜体 (Ctrl+I)" @click="wrapInline('*', '*', '斜体文本')"><i>I</i></button>

      <span class="na-md-editor-tool-divider" />

      <button class="na-md-editor-tool-btn na-md-editor-tool-text" type="button" title="引用" @click="toggleLinePrefix('> ')">”</button>
      <button class="na-md-editor-tool-btn" type="button" title="链接" @click="openLinkModal">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        </svg>
      </button>
      <button class="na-md-editor-tool-btn" type="button" title="上传图片" :disabled="uploading" @click="pickImage">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <path d="m21 15-5-5L5 21" />
        </svg>
      </button>

      <span class="na-md-editor-tool-divider" />

      <button class="na-md-editor-tool-btn na-md-editor-tool-text na-md-editor-tool-code" type="button" title="行内代码" @click="wrapInline('`', '`', '代码')"><span>&lt;/&gt;</span></button>
      <button class="na-md-editor-tool-btn" type="button" title="代码块" @click="insertCodeBlock">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="16 18 22 12 16 6" />
          <polyline points="8 6 2 12 8 18" />
        </svg>
      </button>

      <span class="na-md-editor-tool-divider" />

      <button class="na-md-editor-tool-btn" type="button" title="无序列表" @click="toggleLinePrefix('- ')">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <line x1="9" y1="6" x2="21" y2="6" />
          <line x1="9" y1="12" x2="21" y2="12" />
          <line x1="9" y1="18" x2="21" y2="18" />
          <circle cx="4.5" cy="6" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="4.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="4.5" cy="18" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      </button>
      <button class="na-md-editor-tool-btn na-md-editor-tool-text" type="button" title="有序列表" @click="toggleOrderedList">1.</button>
      <button class="na-md-editor-tool-btn" type="button" title="表格" @click="insertTable">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <line x1="3" y1="10" x2="21" y2="10" />
          <line x1="3" y1="15" x2="21" y2="15" />
          <line x1="12" y1="4" x2="12" y2="20" />
        </svg>
      </button>
      <button class="na-md-editor-tool-btn na-md-editor-tool-text" type="button" title="分割线" @click="insertHr">—</button>
      <input ref="imgInput" class="na-md-editor-img-input" type="file" accept="image/*" @change="handleImgChange" />
    </div>

    <!-- 左写右预览 -->
    <div class="na-md-editor-body">
      <textarea
        ref="taRef"
        v-model="content"
        class="na-md-editor-input"
        :placeholder="placeholder"
        :readonly="readonly"
        @keydown="handleTextareaKeydown"
        @paste="handlePaste"
        @scroll="handleScrollSync"
      />
      <div v-if="preview" ref="previewRef" class="na-md-editor-preview">
        <!-- 预览 HTML 由 @nest-article/markdown 产出（宿主需引入其 style.css），与文章详情页渲染同源；
             markdown 包全部样式命名空间在 .markdown-body 下，必须像两端 MdViewer 壳一样挂该类 -->
        <div class="markdown-body">
          <div v-html="previewHtml"></div>
        </div>
      </div>
    </div>

    <!-- 文件拖入提示（图片走上传，.md 走正文导入） -->
    <div v-if="dragging" class="na-md-editor-drop-hint">松开导入 Markdown 文件或图片</div>

    <!-- 状态栏：字数/行数/阅读时长内置，其余状态（如草稿保存提示）经 status-extra 插槽追加 -->
    <footer class="na-md-editor-status">
      <span>字数 {{ charCount }}</span>
      <span>行数 {{ lineCount }}</span>
      <span v-if="readingMinutes">约 {{ readingMinutes }} 分钟</span>
      <slot name="status-extra" />
      <span v-if="importNotice" class="na-md-editor-notice">{{ importNotice }}</span>
    </footer>

    <!-- 链接插入弹窗（Teleport 到 body，替代原生 window.prompt） -->
    <Teleport to="body">
      <div v-if="linkModalOpen" class="na-md-editor-modal-mask" @click.self="closeLinkModal">
        <div class="na-md-editor-modal" role="dialog" aria-label="插入链接">
          <div class="na-md-editor-modal-title">插入链接</div>
          <input
            ref="linkUrlRef"
            v-model="linkUrl"
            class="na-md-editor-modal-input"
            type="text"
            placeholder="链接地址（https://…）"
            @keydown.enter.prevent="confirmLinkModal"
            @keydown.esc="closeLinkModal"
          />
          <input
            v-model="linkText"
            class="na-md-editor-modal-input"
            type="text"
            placeholder="链接文本（默认用选中文字）"
            @keydown.enter.prevent="confirmLinkModal"
            @keydown.esc="closeLinkModal"
          />
          <div class="na-md-editor-modal-actions">
            <button type="button" class="na-md-editor-modal-btn" @click="closeLinkModal">取消</button>
            <button type="button" class="na-md-editor-modal-btn primary" :disabled="!linkUrl.trim()" @click="confirmLinkModal">插入</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import ClipboardJS from 'clipboard';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { bindImageLightbox, createMarkdownRenderer, parseMarkdownFrontMatter, renderMermaidDiagrams } from '@nest-article/markdown';

import { useMarkdownEditor } from './composables/useMarkdownEditor';

const props = withDefaults(
  defineProps<{
    /** 正文内容（v-model） */
    modelValue: string;
    /** 图片上传回调：入参原始 File，返回 markdown 可用的 URL；未传时粘贴/按钮上传静默忽略并 console.warn */
    uploadImage?: (file: File) => Promise<string>;
    /** 占位文案 */
    placeholder?: string;
    /** 编辑器整体高度 */
    height?: string;
    /** 是否左写右预览（预览渲染与前台文章页同源） */
    preview?: boolean;
    /** 只读态：textarea 只读、隐藏工具栏、快捷键/粘贴/拖入短路（审核锁定等场景，宿主不传时行为不变） */
    readonly?: boolean;
  }>(),
  {
    uploadImage: undefined,
    placeholder: '请输入内容（支持 Markdown 语法）',
    height: '100%',
    preview: true,
    readonly: false
  }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  /** 拖入 .md 并插入后触发：title 取自 YAML front matter，宿主可在标题为空时回填 */
  (e: 'markdown-import', payload: { title: string; fileName: string }): void;
}>();

// 双向绑定桥：包内读写都走这个可写 computed，宿主侧只依赖 v-model
const content = computed({
  get: () => props.modelValue,
  set: (value: string) => emit('update:modelValue', value)
});

const taRef = ref<HTMLTextAreaElement | null>(null);
const {
  charCount,
  lineCount,
  readingMinutes,
  replaceRange,
  cycleHeading,
  wrapInline,
  toggleLinePrefix,
  toggleOrderedList,
  insertCodeBlock,
  insertTable,
  insertHr,
  handleShortcut
} = useMarkdownEditor(content, taRef);

// ---------- 链接插入弹窗：替代原生 window.prompt（无校验/无回显），默认文本取当前选区 ----------
const linkModalOpen = ref(false);
const linkUrl = ref('');
const linkText = ref('');
const linkUrlRef = ref<HTMLInputElement | null>(null);

const openLinkModal = () => {
  const el = taRef.value;
  linkUrl.value = '';
  linkText.value = el ? el.value.slice(el.selectionStart, el.selectionEnd) : '';
  linkModalOpen.value = true;
  nextTick(() => {
    linkUrlRef.value?.focus();
  });
};

const closeLinkModal = () => {
  linkModalOpen.value = false;
  // 归还焦点到编辑区（选区在 blur 后仍保留，直接补全）
  taRef.value?.focus();
};

const confirmLinkModal = () => {
  let url = linkUrl.value.trim();
  if (!url) {
    return;
  }
  // 无协议前缀时按 https 补全（example.com → https://example.com；相对路径/锚点不受影响）
  if (!/^https?:\/\//i.test(url) && !url.startsWith('/') && !url.startsWith('#')) {
    url = `https://${url}`;
  }
  wrapInline('[', `](${url})`, linkText.value.trim() || url);
  linkModalOpen.value = false;
  taRef.value?.focus();
};

// ---------- 预览：渲染器与前台文章页同源，200ms 防抖（输入即时性由 textarea 本身保证，长文每键全量渲染会卡） ----------
const renderer = createMarkdownRenderer();
const previewHtml = ref('');
const previewRef = ref<HTMLElement | null>(null);

let previewTimer: ReturnType<typeof setTimeout> | null = null;

const tryRenderMermaid = () => {
  if (typeof window === 'undefined') {
    return;
  }
  nextTick(async () => {
    const host = previewRef.value;
    if (!host || !host.querySelector('.mermaid')) {
      return;
    }
    try {
      await renderMermaidDiagrams(host);
    } catch (error) {
      console.warn('[MarkdownEditor] mermaid 渲染失败:', error);
    }
  });
};

const schedulePreviewRender = () => {
  if (previewTimer) {
    clearTimeout(previewTimer);
    previewTimer = null;
  }
  if (!props.preview) {
    previewHtml.value = '';
    return;
  }
  const renderNow = () => {
    previewHtml.value = props.modelValue ? renderer.render(props.modelValue) : '';
  };
  // SSR 环境无定时器语义，直接同步渲染（当前两端消费场景均为客户端，防御性兜底）
  if (typeof window === 'undefined') {
    renderNow();
    return;
  }
  previewTimer = setTimeout(() => {
    previewTimer = null;
    renderNow();
    tryRenderMermaid();
  }, 200);
};

watch(() => props.modelValue, schedulePreviewRender, { immediate: true });
watch(() => props.preview, schedulePreviewRender);

// 预览代码块复制按钮：与两端 MdViewer 壳一致的绑定与反馈（ClipboardJS 全局委托，卸载销毁）
let clipboard: ClipboardJS | null = null;
let unbindLightbox: (() => void) | null = null;

const rootRef = ref<HTMLElement | null>(null);

onMounted(() => {
  // 预览区图片点击放大（事件委托绑在根元素，v-html 重渲染无需重绑）
  if (rootRef.value) {
    unbindLightbox = bindImageLightbox(rootRef.value);
  }
  clipboard = new ClipboardJS('.copy-btn');
  clipboard.on('success', (event) => {
    event.clearSelection();
    const trigger = event.trigger as HTMLElement | undefined;
    if (trigger) {
      trigger.textContent = '已复制';
      trigger.classList.add('copied');
      setTimeout(() => {
        trigger.textContent = '复制';
        trigger.classList.remove('copied');
      }, 1500);
    }
  });
  clipboard.on('error', (event) => {
    console.error('Action:', event.action);
    console.error('Trigger:', event.trigger);
  });
});

onBeforeUnmount(() => {
  if (previewTimer) {
    clearTimeout(previewTimer);
    previewTimer = null;
  }
  if (importNoticeTimer) {
    clearTimeout(importNoticeTimer);
    importNoticeTimer = null;
  }
  unbindLightbox?.();
  unbindLightbox = null;
  clipboard?.destroy();
  clipboard = null;
});

// 快捷键入口（只读态短路）：不拦默认行为，Tab 仍可移动焦点，textarea 本身 readonly 挡住键入
const handleTextareaKeydown = (event: KeyboardEvent) => {
  if (props.readonly) {
    return;
  }
  handleShortcut(event);
};

// ---------- 图片上传（工具栏按钮 + 粘贴）：经 uploadImage 回调交宿主处理 ----------
const imgInput = ref<HTMLInputElement | null>(null);
const uploading = ref(false);

const pickImage = () => {
  imgInput.value?.click();
};

const handleImgChange = (event: Event) => {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (file) {
    uploadAndInsert(file);
  }
};

// 粘贴截图直接进入上传流程（只读态短路：不拦默认行为，readonly textarea 粘贴本就无效）
const handlePaste = (event: ClipboardEvent) => {
  if (props.readonly) {
    return;
  }
  const file = Array.from(event.clipboardData?.files || []).find((f) => /^image\//.test(f.type));
  if (file) {
    event.preventDefault();
    uploadAndInsert(file);
  }
};

// 图片上传：先取当前选区（宿主的裁剪弹窗/网络等待会夺走焦点与光标，插入位置必须在回调前捕获），
// 成功后以 markdown 图片语法回填原选区；失败/取消的提示由宿主回调负责，组件保证不插入残缺内容
const uploadAndInsert = (file: File) => {
  const upload = props.uploadImage;
  if (!upload) {
    console.warn('[MarkdownEditor] 未提供 uploadImage 回调，图片上传已忽略');
    return;
  }
  const el = taRef.value;
  const start = el ? el.selectionStart : content.value.length;
  const end = el ? el.selectionEnd : content.value.length;
  uploading.value = true;
  upload(file)
    .then((url) => {
      if (url) {
        replaceRange(start, end, `![${file.name}](${url})`);
      }
    })
    .catch(() => {
      // 宿主已提示，这里不吞错也不插入
    })
    .finally(() => {
      uploading.value = false;
      if (imgInput.value) {
        imgInput.value.value = '';
      }
    });
};

// 供宿主外部插入内容（如裁剪回调回填）
const insertText = (text: string) => {
  const el = taRef.value;
  const start = el ? el.selectionStart : content.value.length;
  const end = el ? el.selectionEnd : content.value.length;
  replaceRange(start, end, text);
};

defineExpose({ insertText });

// ---------- 拖拽文件：图片走上传链路，.md/.markdown 读取后剥 front matter、按光标插入正文并抛出标题 ----------
const dragging = ref(false);
let dragDepth = 0;

const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types || []).includes('Files');

// 只读态拖拽短路：不 preventDefault 即非合法投放目标，浏览器会拒绝投放（光标显示禁行），
// 松手既不导入也不会触发浏览器打开文件（只有未拦截的 drop 才会导航，而非 drop 被拒）
const handleDragEnter = (event: DragEvent) => {
  if (!hasFiles(event) || props.readonly) {
    return;
  }
  event.preventDefault();
  dragDepth += 1;
  dragging.value = true;
};

const handleDragOver = (event: DragEvent) => {
  if (!hasFiles(event) || props.readonly) {
    return;
  }
  // 只拦截文件拖拽以允许 drop；textarea 内选区拖动（非文件）不受影响
  event.preventDefault();
  dragging.value = true;
};

const handleDragLeave = () => {
  dragDepth = Math.max(dragDepth - 1, 0);
  if (dragDepth === 0) {
    dragging.value = false;
  }
};

// Markdown 文件导入：先捕获选区（读取文件/解析期间焦点与光标可能变化），正文去掉 front matter 后
// 按光标插入；前后补空行避免与相邻内容粘连，title 交给宿主决定是否回填
// 上限 1MB：整段读进 textarea，超大导出文件会卡死编辑器，状态栏即时提示被拒
const MAX_MARKDOWN_FILE_SIZE = 1024 * 1024;
const importNotice = ref('');
let importNoticeTimer: ReturnType<typeof setTimeout> | null = null;

const showImportNotice = (message: string) => {
  importNotice.value = message;
  if (importNoticeTimer) {
    clearTimeout(importNoticeTimer);
  }
  importNoticeTimer = setTimeout(() => {
    importNoticeTimer = null;
    importNotice.value = '';
  }, 3500);
};

const importMarkdownFile = (file: File) => {
  if (file.size > MAX_MARKDOWN_FILE_SIZE) {
    console.warn('[MarkdownEditor] Markdown 文件超过 1MB，已取消导入:', file.name);
    showImportNotice(`文件超过 1MB，未导入：${file.name}`);
    return;
  }
  const el = taRef.value;
  const start = el ? el.selectionStart : content.value.length;
  const end = el ? el.selectionEnd : content.value.length;
  file
    .text()
    .then((raw) => {
      const { data, content: body } = parseMarkdownFrontMatter(raw);
      const text = body.replace(/^(?:\r?\n)+/, '').replace(/\s+$/, '');
      if (!text) {
        console.warn('[MarkdownEditor] Markdown 文件正文为空:', file.name);
        return;
      }
      const max = content.value.length;
      const safeStart = Math.min(start, max);
      const safeEnd = Math.min(end, max);
      const before = content.value.slice(0, safeStart);
      const after = content.value.slice(safeEnd);
      const prefix = before && !before.endsWith('\n') ? '\n\n' : '';
      const suffix = after && !after.startsWith('\n') ? '\n\n' : '';
      const caret = safeStart + prefix.length + text.length;
      replaceRange(safeStart, safeEnd, `${prefix}${text}${suffix}`, caret, caret);
      const title = typeof data.title === 'string' ? data.title.trim() : '';
      emit('markdown-import', { title, fileName: file.name });
    })
    .catch(() => {
      console.warn('[MarkdownEditor] Markdown 文件读取失败:', file.name);
    });
};

const handleDrop = (event: DragEvent) => {
  if (props.readonly) {
    return;
  }
  dragDepth = 0;
  dragging.value = false;
  const files = Array.from(event.dataTransfer?.files || []);
  if (files.length === 0) {
    return;
  }
  // 有文件时阻止浏览器默认打开文件；非 Markdown/图片文件静默忽略
  event.preventDefault();
  const markdownFile = files.find((f) => /\.(md|markdown)$/i.test(f.name) || f.type === 'text/markdown');
  if (markdownFile) {
    importMarkdownFile(markdownFile);
    return;
  }
  const imageFile = files.find((f) => /^image\//.test(f.type));
  if (imageFile) {
    uploadAndInsert(imageFile);
  }
};

// ---------- 编辑/预览滚动同步（单向：编辑区按滚动比例带动预览；预览隐藏/窄屏时跳过） ----------
const handleScrollSync = () => {
  const ta = taRef.value;
  const pv = previewRef.value;
  if (!ta || !pv || !props.preview || pv.offsetWidth === 0) {
    return;
  }
  const ratio = ta.scrollTop / Math.max(ta.scrollHeight - ta.clientHeight, 1);
  pv.scrollTop = ratio * (pv.scrollHeight - pv.clientHeight);
};
</script>

<style lang="less">
// 颜色走宿主 CSS 变量并提供回退默认值（参照 @nest-article/markdown 的做法）：client 深浅主题经
// tokens 切换生效；admin 无该变量体系，回退值即浅色主题。样式以 .na-md-editor 命名空间隔离。
.na-md-editor {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 0;

  // 拖入文件时的高亮提示
  &.na-md-editor-dragging {
    outline: 2px dashed var(--color-primary, #4f6bff);
    outline-offset: -2px;
  }

  // 只读态：编辑区即纯展示，指针退化为默认（工具栏已隐藏）
  &.na-md-editor-readonly {
    .na-md-editor-input {
      cursor: default;
    }
  }

  // ---------- 工具栏 ----------
  &-toolbar {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 2px;
    height: 44px;
    padding: 0 12px;
    background-color: var(--color-surface, #ffffff);
    border-bottom: 1px solid var(--color-border-light, #f0f1f3);
    overflow-x: auto;

    .na-md-editor-tool-btn {
      flex-shrink: 0;
      width: 34px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      border: 0;
      border-radius: var(--radius-sm, 4px);
      background-color: transparent;
      color: var(--color-text-2, #4e5969);
      cursor: pointer;
      transition:
        background-color 0.15s ease,
        color 0.15s ease;

      &:hover:not(:disabled) {
        background-color: var(--color-bg, #f7f8fa);
        color: var(--color-text-1, #1f2329);
      }

      &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
    }

    .na-md-editor-tool-text {
      font-size: 14px;
      font-weight: 600;
      font-family: Georgia, serif;

      i {
        font-weight: 400;
      }
    }

    .na-md-editor-tool-code {
      font-size: 11px;
      font-family: Consolas, Monaco, monospace;
      font-weight: 400;
    }

    .na-md-editor-tool-divider {
      flex-shrink: 0;
      width: 1px;
      height: 16px;
      margin: 0 6px;
      background-color: var(--color-border-light, #f0f1f3);
    }
  }

  // 隐藏原生文件选择框
  .na-md-editor-img-input {
    display: none;
  }

  // ---------- 编辑区 ----------
  &-body {
    flex: 1;
    display: flex;
    overflow: hidden;
  }

  &-input {
    flex: 1;
    min-width: 0;
    padding: 24px 32px;
    border: 0;
    outline: none;
    resize: none;
    background-color: var(--color-surface, #ffffff);
    font-size: 15px;
    line-height: 1.9;
    font-family: inherit;
    color: var(--color-text-1, #1f2329);
    caret-color: var(--color-primary, #4f6bff);

    &::placeholder {
      color: var(--color-text-3, #86909c);
    }
  }

  &-preview {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    padding: 24px 40px;
    background-color: var(--color-surface, #ffffff);
    border-left: 1px solid var(--color-border-light, #f0f1f3);
  }

  // 文件拖入时覆盖编辑区（不挡事件，松手仍落在根节点）
  &-drop-hint {
    position: absolute;
    top: 45px;
    right: 0;
    bottom: 29px;
    left: 0;
    z-index: 5;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    font-size: 14px;
    font-weight: 600;
    color: var(--color-primary, #4f6bff);
    background-color: rgba(79, 107, 255, 0.08);
  }

  // ---------- 状态栏 ----------
  &-status {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 16px;
    height: 28px;
    padding: 0 20px;
    background-color: var(--color-surface, #ffffff);
    border-top: 1px solid var(--color-border-light, #f0f1f3);
    font-size: 12px;
    color: var(--color-text-3, #86909c);
  }

  &-notice {
    margin-left: auto;
    color: var(--color-danger, #e5484d);
  }
}

// 窄屏（≤900px）隐藏预览，写作聚焦单栏
@media (max-width: 900px) {
  .na-md-editor-preview {
    display: none;
  }
}

// ---------- 链接插入弹窗（Teleport 到 body，颜色走宿主变量带回退） ----------
.na-md-editor-modal-mask {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: rgba(0, 0, 0, 0.45);
}

.na-md-editor-modal {
  width: 420px;
  max-width: calc(100vw - 48px);
  padding: 20px;
  border-radius: var(--radius-md, 8px);
  background-color: var(--color-surface, #ffffff);

  .na-md-editor-modal-title {
    margin-bottom: 14px;
    font-size: 15px;
    font-weight: 600;
    color: var(--color-text-1, #1f2329);
  }

  .na-md-editor-modal-input {
    width: 100%;
    margin-bottom: 10px;
    padding: 8px 10px;
    border: 1px solid var(--color-border-light, #f0f1f3);
    border-radius: var(--radius-sm, 4px);
    outline: none;
    background-color: var(--color-bg, #f7f8fa);
    font-size: 13px;
    color: var(--color-text-1, #1f2329);
    box-sizing: border-box;

    &::placeholder {
      color: var(--color-text-3, #86909c);
    }

    &:focus {
      border-color: var(--color-primary, #4f6bff);
      background-color: var(--color-surface, #ffffff);
    }
  }

  .na-md-editor-modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 4px;

    .na-md-editor-modal-btn {
      padding: 6px 16px;
      border: 1px solid var(--color-border-light, #f0f1f3);
      border-radius: var(--radius-sm, 4px);
      background-color: transparent;
      font-size: 13px;
      color: var(--color-text-1, #1f2329);
      cursor: pointer;

      &.primary {
        background-color: var(--color-primary, #4f6bff);
        border-color: var(--color-primary, #4f6bff);
        color: #ffffff;

        &:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
      }
    }
  }
}
</style>
