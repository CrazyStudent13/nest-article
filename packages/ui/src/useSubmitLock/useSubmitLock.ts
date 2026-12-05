import { ref, type Ref } from 'vue';

/**
 * useSubmitLock 提交锁（admin/client 共享）
 * @description 把「点击即上锁 → 执行任务 → 任务结束解锁」收口到一处，供登录、保存这类一次性提交使用：
 *              busy 直接绑到按钮的 loading / disabled，任务里写真正的提交过程（校验、请求及其后的跳转）。
 *              锁在调用 run 的同一时刻同步上，不落在 await 或表单校验回调之后；任务结束前再次调用直接忽略，
 *              因此并发重入时不存在「第二个请求被拦下后把进行中的 loading 清掉」的问题。
 *              任务成功、抛错都会解锁；任务很短（如校验不通过直接返回）时上锁与解锁落在同一个任务内，按钮不闪。
 * @example
 * const { busy, run } = useSubmitLock()
 * const handleSubmit = () => run(async () => { if (!(await validate())) return; await save() })
 * @note 在组件 setup 内调用（Nuxt SSR 下模块级单例会跨请求共享状态）。
 */
export interface SubmitLock {
  /** 任务执行中：绑到按钮的 loading / disabled */
  busy: Ref<boolean>;
  /** 执行任务：同步上锁，任务结束后解锁；进行中再次调用直接忽略，返回 undefined */
  run: <T>(task: () => Promise<T> | T) => Promise<T | undefined>;
}

export function useSubmitLock(): SubmitLock {
  const busy = ref(false);

  const run = async <T>(task: () => Promise<T> | T): Promise<T | undefined> => {
    if (busy.value) return undefined;
    busy.value = true;
    try {
      return await task();
    } finally {
      busy.value = false;
    }
  };

  return { busy, run };
}
