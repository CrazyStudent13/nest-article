import { Logger } from '@nestjs/common';
import { PostArticleScheduleWorker } from './publish-schedule.worker';

/**
 * 文章定时发布后台任务（setInterval + 单飞标志，全部用假定时器驱动）：
 * - 启动即跑一轮（补发停机期间到点的文章），之后每 30 秒一轮；关闭后不再起轮
 * - 单飞：上一轮没跑完时，定时器触发直接跳过
 * - 一轮执行异常只记日志，不产生未处理的 rejection，下一轮照常
 */
describe('PostArticleScheduleWorker', () => {
  const scheduleService = { publishDue: jest.fn() };
  let worker: PostArticleScheduleWorker;

  /** 等在途的异步链跑完：跨一次宏任务即可把纯 promise 的 await 链清空 */
  const flush = async () => {
    await jest.advanceTimersByTimeAsync(0);
    await jest.advanceTimersByTimeAsync(0);
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    scheduleService.publishDue.mockResolvedValue(0);
    worker = new PostArticleScheduleWorker(scheduleService as any);
  });

  it('启动即跑一轮，之后每 30 秒一轮；关闭后不再起轮', async () => {
    worker.onApplicationBootstrap();
    await flush();
    expect(scheduleService.publishDue).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(30 * 1000);
    expect(scheduleService.publishDue).toHaveBeenCalledTimes(2);

    worker.onApplicationShutdown();
    await jest.advanceTimersByTimeAsync(60 * 1000);
    expect(scheduleService.publishDue).toHaveBeenCalledTimes(2);
  });

  it('单飞：上一轮没跑完时，定时器触发直接跳过，跑完后下一轮照常', async () => {
    let release: (published: number) => void = () => undefined;
    scheduleService.publishDue.mockImplementationOnce(() => new Promise<number>((resolve) => (release = resolve)));
    worker.onApplicationBootstrap();
    await flush();
    expect(scheduleService.publishDue).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(30 * 1000);
    expect(scheduleService.publishDue).toHaveBeenCalledTimes(1);

    release(1);
    await flush();
    await jest.advanceTimersByTimeAsync(30 * 1000);
    expect(scheduleService.publishDue).toHaveBeenCalledTimes(2);
    worker.onApplicationShutdown();
  });

  it('一轮执行异常只记日志不抛出，下一轮照常', async () => {
    const loggerError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    scheduleService.publishDue.mockRejectedValueOnce(new Error('db down'));
    worker.onApplicationBootstrap();
    await flush();
    expect(loggerError).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(30 * 1000);
    expect(scheduleService.publishDue).toHaveBeenCalledTimes(2);
    loggerError.mockRestore();
    worker.onApplicationShutdown();
  });
});
