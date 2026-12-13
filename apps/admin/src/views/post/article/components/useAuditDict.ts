/**
 * 文章审核三组枚举的字典封装（字典优先、共享枚举文案兜底）
 *
 * 取值范围仍然只来自 @nest-article/shared 的 Audit*Enum：服务端 DTO（如 ListArticleAuditDto）只接受这些枚举值，
 * 字典即使被管理员多配一项，也不能让下拉/筛选项多出一个 value——否则请求会带着服务端不认识的值直接 400。
 * 字典在这一层只负责「文案 + el-tag 颜色」（颜色由 components/DictTag 取字典项的 list_class），
 * 下拉选项的取值与顺序一律按枚举声明顺序生成。
 *
 * 回落规则：该组字典还没加载（首次进入页面 / 请求失败）或某一项被管理员删掉时，文案回落到
 * AUDIT_*_LABELS（共享包里的枚举文案），保证界面不出现空白文案；文案表里也没有的取值原样显示。
 * 列表/抽屉的状态、类型、AI 分析标签走 <dict-tag>（颜色取字典 list_class），
 * 抽屉里的纯文本与「审核历史」等场景则用这里返回的 label 函数，保证同一状态在页面各处文案一致。
 *
 * 注意：useDict 是 composable，useAuditDict 只能在 setup 里调用。
 */
import {
  AUDIT_AI_STATUS_LABELS,
  AUDIT_RECORD_KIND_LABELS,
  AUDIT_RECORD_STATUS_LABELS,
  AuditAiStatusEnum,
  AuditRecordKindEnum,
  AuditRecordStatusEnum,
} from '@nest-article/shared';

import { useDict } from '@/composables/useDict';

import type { AuditOption } from './auditOptions';
import type { Ref } from 'vue';

/** 字典项（@/store/modules/dict 的 DictItem，这里只用到 label / value） */
interface DictItem {
  label: string;
  value: string;
}

/** 三组字典的类型名（与 apps/server/db/init.sql 的 sys_dict_type 一致） */
const STATUS_DICT_TYPE = 'post_audit_record_status';
const KIND_DICT_TYPE = 'post_audit_record_kind';
const AI_STATUS_DICT_TYPE = 'post_audit_ai_status';

/** 审核记录状态取值（顺序即 AuditRecordStatusEnum 声明顺序） */
const STATUS_VALUES: string[] = Object.values(AuditRecordStatusEnum);
/** 审核记录类型取值（顺序即 AuditRecordKindEnum 声明顺序） */
const KIND_VALUES: string[] = Object.values(AuditRecordKindEnum);
/** AI 分析状态取值（顺序即 AuditAiStatusEnum 声明顺序） */
const AI_STATUS_VALUES: string[] = Object.values(AuditAiStatusEnum);

/**
 * 查文案：字典命中用字典 label，未命中回落到共享枚举文案，再查不到原样显示取值
 * @param items 该组字典的响应式数据（未加载时为空数组）
 * @param labels 共享枚举文案表（兜底）
 * @param value 记录上的取值
 */
const dictLabelOf = (items: Ref<DictItem[] | undefined>, labels: Readonly<Record<string, string>>, value?: string | null): string => {
  if (value === undefined || value === null || value === '') return '';
  const matched = (items.value || []).find((item) => item.value == value);
  return matched?.label || labels[value] || value;
};

/** 生成下拉选项：value 与顺序固定来自枚举，label 走字典、共享文案兜底 */
const toDictOptions = (values: string[], items: Ref<DictItem[] | undefined>, labels: Readonly<Record<string, string>>): AuditOption[] =>
  values.map((value) => ({ value, label: dictLabelOf(items, labels, value) }));

/**
 * 文章审核的字典文案与筛选选项
 * 只能在 setup 里调用（内部通过 useDict 加载三组字典）
 */
export function useAuditDict() {
  const dicts = useDict(STATUS_DICT_TYPE, KIND_DICT_TYPE, AI_STATUS_DICT_TYPE) as unknown as Record<string, Ref<DictItem[]>>;
  const { post_audit_record_status: statusDict, post_audit_record_kind: kindDict, post_audit_ai_status: aiStatusDict } = dicts;

  return {
    /** 审核记录状态文案（字典优先，共享枚举文案兜底） */
    statusLabel: (status?: string | null) => dictLabelOf(statusDict, AUDIT_RECORD_STATUS_LABELS, status),
    /** 审核记录类型文案（字典优先，共享枚举文案兜底） */
    kindLabel: (kind?: string | null) => dictLabelOf(kindDict, AUDIT_RECORD_KIND_LABELS, kind),
    /** AI 分析状态文案（字典优先，共享枚举文案兜底） */
    aiStatusLabel: (aiStatus?: string | null) => dictLabelOf(aiStatusDict, AUDIT_AI_STATUS_LABELS, aiStatus),
    /** 状态筛选项：value / 顺序来自枚举，label 走字典 */
    statusOptions: computed(() => toDictOptions(STATUS_VALUES, statusDict, AUDIT_RECORD_STATUS_LABELS)),
    /** 类型筛选项：value / 顺序来自枚举，label 走字典 */
    kindOptions: computed(() => toDictOptions(KIND_VALUES, kindDict, AUDIT_RECORD_KIND_LABELS)),
    /** AI 分析状态筛选项：value / 顺序来自枚举，label 走字典 */
    aiStatusOptions: computed(() => toDictOptions(AI_STATUS_VALUES, aiStatusDict, AUDIT_AI_STATUS_LABELS))
  };
}
