#!/usr/bin/env node
// 校验 commit message 是否符合 .agents/skills/commit/SKILL.md 的规范。
// 用法：node scripts/check-commit-msg.mjs <commit-msg-file>
// Git 的 commit-msg hook 会把暂存提交信息文件路径作为 $1 传入。
import { readFileSync } from 'node:fs';

const ALLOWED_TYPES = ['feat', 'fix', 'refactor', 'perf', 'style', 'docs', 'test', 'chore', 'revert'];
const ALLOWED_SCOPES = [
  'server',
  'admin',
  'client',
  'docs',
  'shared',
  'utils',
  'markdown',
  'editor',
  'ui',
  'skill',
  'deploy',
  'ci',
  'deps',
  'repo'
];
const MAX_SUBJECT_LENGTH = 72;
const VAGUE_SUBJECT = /^(wip|tmp|temp|update|updates?|changes?|fix(ed)?(\s+bug)?|修改|更新|优化|调整|修复(了)?(一些)?(问题|bug)?)$/i;
const DASH_IN_SUBJECT = /[\u2014\u2015]/;
const RELEASE_SUBJECT = /^release: v\d+\.\d+\.\d+（\d{4}-\d{2}-\d{2}）$/;
const MERGE_SUBJECT = /^merge: .+ → .+$/;

const file = process.argv[2] ?? '.git/COMMIT_EDITMSG';
let raw;
try {
  raw = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
} catch (error) {
  console.error(`[commit-msg] 无法读取提交信息文件 ${file}：${error.message}`);
  process.exit(2);
}

// git 的注释行（以 # 开头）不参与校验
const lines = raw.split(/\r?\n/).filter((line) => !line.startsWith('#'));
while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
const text = lines.join('\n').trim();

if (!text) {
  console.error('[commit-msg] 提交信息为空。格式：<type>(<scope>): <中文主题>，空一行后用 `- ` 分条写中文说明。');
  process.exit(1);
}

const messageLines = text.split('\n');
const subject = messageLines[0].trimEnd();
const errors = [];

// 专用前缀：发版、合并、git 默认 Revert
const isRelease = subject.startsWith('release: ');
const isMerge = subject.startsWith('merge: ');
const isDefaultMerge = subject.startsWith('Merge ');
const isDefaultRevert = subject.startsWith('Revert ') || subject.startsWith('Reapply ');
const isConventional = !isRelease && !isMerge && !isDefaultMerge && !isDefaultRevert;

if (isConventional) {
  const match = /^([a-z]+)(?:\(([a-z0-9-]+)\))?(!)?: (.+)$/.exec(subject);
  if (!match) {
    errors.push('首行格式应为 `<type>(<scope>): <主题>`（小写 type/scope、半角冒号 + 一个空格、主题非空）');
  } else {
    const [, type, scope, , title] = match;
    if (!ALLOWED_TYPES.includes(type)) {
      errors.push(`type "${type}" 不在允许列表：${ALLOWED_TYPES.join(' / ')}`);
    }
    if (!scope) {
      errors.push(`缺少 scope，必须是：${ALLOWED_SCOPES.join(' / ')}`);
    } else if (!ALLOWED_SCOPES.includes(scope)) {
      errors.push(`scope "${scope}" 不在允许列表：${ALLOWED_SCOPES.join(' / ')}`);
    }
    if (!title || title !== title.trim()) {
      errors.push('主题不能为空，也不能以空格开头 / 结尾');
    }
    if (/[。.,，;；:：!！?？]$/.test(title)) {
      errors.push('主题末尾不要加句号或其他句末标点');
    }
    if (VAGUE_SUBJECT.test(title.trim())) {
      errors.push('主题过于笼统：请写清做了什么 + 对象 / 结果');
    }
  }
} else if (isRelease) {
  if (!RELEASE_SUBJECT.test(subject)) {
    errors.push('发版提交首行只写 `release: vX.Y.Z（YYYY-MM-DD）`（不加说明、不加破折号；版本号对齐 / CHANGELOG / docs 同步等详情放正文分条）');
  }
} else if (isMerge) {
  if (!MERGE_SUBJECT.test(subject)) {
    errors.push('合并提交首行格式为 `merge: <source> → <target>`（可带极短版本标识，如 `merge: dev → master 发布 vX.Y.Z`；详细说明放正文分条）');
  }
}

// 所有我方约定格式（普通 / release / merge）共同遵守：禁破折号、首行 ≤ 72、禁 emoji
// git 默认生成的 Merge ... / Revert ... 放行，避免回滚历史旧提交被旧主题里的破折号卡住。
if (!isDefaultMerge && !isDefaultRevert) {
  if (DASH_IN_SUBJECT.test(subject)) {
    errors.push('首行不要用破折号（— / ——）追加说明：把详细说明放到正文，用 `- ` 分条');
  }
  const length = [...subject].length;
  if (length > MAX_SUBJECT_LENGTH) {
    errors.push(`首行共 ${length} 个字符，超过上限 ${MAX_SUBJECT_LENGTH}：把细节移到正文分条`);
  }
  if (/\p{Extended_Pictographic}/u.test(subject)) {
    errors.push('首行不要 emoji');
  }
}

if (messageLines.length > 1) {
  if (messageLines[1].trim() !== '') {
    errors.push('首行与正文之间必须空一行');
  } else {
    const bodyLines = messageLines.slice(2).filter((line) => line.trim() !== '');
    if (bodyLines.length > 0) {
      const invalid = bodyLines.filter((line) => !/^(?:- |\d+\. | {2,}\S)/.test(line));
      if (invalid.length > 0) {
        errors.push('正文请用 `- ` 一条一条分条列出（每条一行、每条只说一件事，续行缩进两个空格），不要写成一大段');
      }
    }
  }
}

if (/^\s*Co-Authored-By:/im.test(text)) {
  errors.push('不要添加 Co-Authored-By 等署名 trailer（用户明确要求除外）');
}
if (/(?:Generated (?:with|by) \[?(?:Claude|ChatGPT|Codex|Copilot|Cursor))|🤖/i.test(text)) {
  errors.push('不要添加 AI 生成署名 / 工具标记');
}

if (errors.length) {
  console.error('[commit-msg] 提交信息不符合规范（.agents/skills/commit/SKILL.md）：');
  for (const error of errors) console.error(`  - ${error}`);
  console.error('\n格式：<type>(<scope>): <中文主题>\n\n- 说明一\n- 说明二');
  console.error(`type：${ALLOWED_TYPES.join(' / ')}；scope：${ALLOWED_SCOPES.join(' / ')}`);
  console.error('当前首行：' + subject);
  process.exit(1);
}

console.log('[commit-msg] OK：' + subject);
