export const MISFIRE_POLICY_LABELS: Record<string, string> = {
  '0': '默认策略',
  '1': '立即执行',
  '2': '执行一次',
  '3': '放弃执行'
};

export const jobStatusLabel = (status?: string | null) => {
  if (status === '0') return '已启用';
  if (status === '1') return '已暂停';
  return '—';
};

const isCronWildcard = (value: string) => value === '*' || value === '?';
const isSingleNumber = (value: string) => /^\d+$/.test(value);
const cronStep = (value: string) => {
  const match = /^(\d+|\*)\/(\d+)$/.exec(value);
  if (!match) return null;
  const step = Number(match[2]);
  return Number.isInteger(step) && step > 0 ? step : null;
};

/** 将常见 Cron 规则翻译成可读频率，复杂规则回退为「按 Cron 周期循环执行」 */
export const describeCron = (expression?: string | null) => {
  const raw = String(expression || '').trim();
  if (!raw) return '未配置 Cron';
  const parts = raw.split(/\s+/);
  if (parts.length < 6) return '按 Cron 周期循环执行';
  const [second, minute, hour, day, month, week] = parts;
  if (![day, month, week].every(isCronWildcard)) return '按 Cron 周期循环执行';

  if (isCronWildcard(minute) && isCronWildcard(hour)) {
    if (isCronWildcard(second)) return '每秒执行一次';
    const secStep = cronStep(second);
    if (secStep) return `每 ${secStep} 秒执行一次`;
    if (isSingleNumber(second)) return '每分钟执行一次';
  }

  if (isCronWildcard(hour) && isSingleNumber(second) && Number(second) === 0) {
    if (isCronWildcard(minute)) return '每分钟执行一次';
    const minStep = cronStep(minute);
    if (minStep) return `每 ${minStep} 分钟执行一次`;
    if (isSingleNumber(minute)) return `每小时第 ${minute} 分钟执行一次`;
  }

  if (isSingleNumber(second) && isSingleNumber(minute) && isSingleNumber(hour)) {
    return `每天 ${hour.padStart(2, '0')}:${minute.padStart(2, '0')} 执行一次`;
  }

  return '按 Cron 周期循环执行';
};

export const misfirePolicyLabel = (value?: string | number | null) => {
  if (value === undefined || value === null) return '—';
  return MISFIRE_POLICY_LABELS[String(value)] || '—';
};
