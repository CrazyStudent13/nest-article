# nest-article · AI 协作约定

本仓库的流程约定沉淀在 `.agents/skills/`。所有 AI 工具动手前先读对应 skill。

- **提交**：按 [.agents/skills/commit/SKILL.md](.agents/skills/commit/SKILL.md) 写 commit message——首行 `<type>(<scope>): <中文主题>`，**禁止破折号**（release / merge 同样）；空一行后的说明用 `- ` 一条一条分条，别挤成一大段。禁止自造 type/scope、emoji、`Co-Authored-By` 等 AI 署名。仓库已配 `.githooks/commit-msg` 自动校验（clone 后执行 `git config core.hooksPath .githooks` 启用；根 `pnpm install` 的 `prepare` 也会自动设置）。
- **本地拉起**：按 [.agents/skills/local-dev/SKILL.md](.agents/skills/local-dev/SKILL.md)（用户说「拉起项目」时）。
- **发版**：按 [.agents/skills/release/SKILL.md](.agents/skills/release/SKILL.md)，不要自行改版本号、打 tag 或推送。
- 用户没明确要求时：不 commit、不 push、不改 tag。
