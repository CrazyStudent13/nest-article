import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RescheduleArticleDto, SubmitArticleAuditDto } from './index';

/** 定时发布时间 DTO：除 ISO 格式外必须明确带时区，避免跨时区解释偏差 */
describe('定时发布时间 DTO 时区校验', () => {
  const submit = (scheduledPublishTime: string) =>
    plainToInstance(SubmitArticleAuditDto, { title: '标题', content: '正文', scheduledPublishTime });
  const reschedule = (scheduledPublishTime: string) => plainToInstance(RescheduleArticleDto, { id: 10, scheduledPublishTime });
  const messages = async (dto: object, property: string) =>
    (await validate(dto)).filter((error) => error.property === property).flatMap((error) => Object.values(error.constraints || {}));

  it.each(['2026-12-22T01:00:00.000Z', '2026-12-22T09:00:00+08:00'])('提交审核与改时间都接受带时区的 ISO 时间：%s', async (value) => {
    expect(await validate(submit(value))).toHaveLength(0);
    expect(await validate(reschedule(value))).toHaveLength(0);
  });

  it.each(['2026-12-22', '2026-12-22T09:00', '2026-12-22T09:00:00', '2026-12-22T09:00:00+0800'])('提交审核拒绝无明确时区的时间：%s', async (value) => {
    expect(await messages(submit(value), 'scheduledPublishTime')).toContain('定时发布时间必须携带时区（Z 或 ±HH:mm）');
  });

  it('修改定时时间同样拒绝无时区时间', async () => {
    expect(await messages(reschedule('2026-12-22T09:00:00'), 'scheduledPublishTime')).toContain('定时发布时间必须携带时区（Z 或 ±HH:mm）');
  });
});
