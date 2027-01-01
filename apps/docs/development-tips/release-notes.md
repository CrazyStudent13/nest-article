# 发布记录维护

发版时同步更新 [发布记录](/releases) 页的操作清单，也是 `.agents/skills/release` 发版 skill 第 4 步引用的详细动作源。

## 新增一条发布记录

1. **准备版本信息**：确认版本号 `vX.Y.Z`、发布日期与所属中版本。合并、tag、推送由 `.agents/skills/release/SKILL.md` 的流程在发布记录同步、本地构建通过后统一执行，这里只约定发布记录写法。

2. **中版本（minor）**——三处各追加一条：
   - 在 `.vitepress/theme/components/ReleaseOverview.vue` 的 `releases` 数组顶部加一条 `{ version, date, subject, anchor, patches: [] }`（anchor 为详情锚点，`.` → `-`）。
   - 在 `.vitepress/config.mts` 的 `/releases` 侧边栏 `items` 顶部新增一条时间线记录：

     ```ts
     { text: 'v1.1.0 · YYYY-MM-DD', link: '/releases#v1-1-0' },
     ```

     锚点由版本号生成，`.` 会变成 `-`，例如 `v1.1.0` 对应 `#v1-1-0`。
   - 复制下面的模板，放到「版本详情」的最上方并填写内容，没有的小节可以删除；新组 `<details>` 自带 `open`（默认展开最新版），记得同时摘掉上一组 `<details>` 上的 `open`。
3. **小版本（patch）**——并入所属中版本，不单独成行/成节/成条：
   - 「版本一览」：在所属中版本条目的 `patches` 数组追加 `{ version: 'vX.Y.Z', date: 'YYYY-MM-DD', subject: '一句话', anchor: 'vX-Y-Z' }`——表格自动出展开行、Git 标签格自动改显系列最新 tag `vX.Y.n`（2026-12-06 起不再铺 `vX.Y.0~vX.Y.n` 区间：发版是严格流程，看最新 tag 即知系列改到哪，也省列宽）。
   - 「版本详情」：所属中版本节包进 `### vX.Y.x（日期起 → 止）` 分组、自身降为 `####`（其小节顺延降一级为 `#####`）；patch 内容以 `#### vX.Y.Z` 子节追加到**同一 `<details>` 分组**末尾（系列内按发布先后），小节用 `#####`。锚点规则不变（`.` → `-`），标题降级不影响锚点。
   - 侧边栏：所属中版本条目设 `collapsed: true` 并挂 `items`，patch 以 `{ text: 'vX.Y.Z · 日期', link: '/releases#vX-Y-Z' }` 追加为子条目。
4. 中版本模板（patch 子节复用同一模板、标题整体降一级；`<details>` 包裹与 `<summary>` 两侧的空行是 Markdown 内嵌 HTML 的解析前提，不能省）：

```md
<details class="release-group" open>
<summary>

### v1.1.0

</summary>

**发布日期**：YYYY-MM-DD　**Git 标签**：`v1.1.0`

#### 新增

-

#### 变更

-

#### 修复

-

#### 升级注意

-

</details>
```
