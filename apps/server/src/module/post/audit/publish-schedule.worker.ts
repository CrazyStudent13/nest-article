import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { PostArticleScheduleService } from './publish-schedule.service';

/** 轮询间隔（毫秒）：到点的定时文章最迟在一个间隔内发布 */
const POLL_MS = 30 * 1000;

/**
 * 文章定时发布的后台任务
 * 每轮把到点的「待发布（定时）」文章发布出去（PostArticleScheduleService.publishDue）：
 * - 定时时间落库、按库轮询，不在内存里给每篇文章挂定时器——进程重启不丢任务，停机期间到点的首轮即补发
 * - 单飞标志保证同一时刻只有一轮在跑；发布本身靠条件更新抢占，多进程同时轮询也不会重复发
 * - 异常全部吞在轮内（只记日志），保证定时器触发不产生未处理的 rejection
 */
@Injectable()
export class PostArticleScheduleWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PostArticleScheduleWorker.name);
  private timer?: NodeJS.Timeout;
  /** 单飞标志：上一轮没跑完时，新一轮直接跳过 */
  private running = false;
  /** 关闭中：在跑的一轮处理完手头这篇就收尾 */
  private stopping = false;

  constructor(private readonly scheduleService: PostArticleScheduleService) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.tick(), POLL_MS);
    this.logger.log(`文章定时发布后台任务已启动，轮询间隔 ${POLL_MS}ms`);
    // 启动即跑一轮：停机期间到点的文章在这里补发，不等首个轮询周期
    void this.tick();
  }

  onApplicationShutdown() {
    this.stopping = true;
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  private async tick() {
    if (this.running || this.stopping) {
      return;
    }
    this.running = true;
    try {
      const published = await this.scheduleService.publishDue();
      if (published) {
        this.logger.log(`定时发布：本轮发布 ${published} 篇`);
      }
    } catch (error) {
      this.logger.error(`定时发布后台任务本轮执行异常：${(error as Error)?.message}`, (error as Error)?.stack);
    } finally {
      this.running = false;
    }
  }
}
