import { BusinessException } from 'src/common/exceptions/business.exception';
import { DlsiteGameSourceProvider } from './dlsite.provider';

describe('DlsiteGameSourceProvider', () => {
  const jsonResponse = (status: number, body: unknown) =>
    ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    }) as unknown as Response;

  const product = {
    workno: 'RJ01234567',
    work_name: 'サンプル作品',
    maker_name: 'サンプルサークル',
    regist_date: '2024-05-17 00:00:00',
    age_category: 3,
    genres: [{ id: 1, name: 'ロールプレイング' }],
    image_main: { url: '//img.dlsite.jp/sample.jpg' },
    intro_s: '紹介文',
  };

  let fetchSpy: jest.SpyInstance;
  let provider: DlsiteGameSourceProvider;

  beforeEach(() => {
    provider = new DlsiteGameSourceProvider();
    fetchSpy = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it('按编号前缀请求对应站点并归一资料', async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse(200, [product]));

    const fetched = await provider.fetchGame('rj01234567');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toBe(
      'https://www.dlsite.com/maniax/api/=/product.json?workno=RJ01234567&locale=ja_JP',
    );
    expect(fetched).toMatchObject({
      originalName: 'サンプル作品',
      developer: 'サンプルサークル',
      releaseDate: '2024-05-17',
      ageRating: '18+',
      genres: '角色扮演,成人向',
      platforms: 'DLsite',
      cover: 'https://img.dlsite.jp/sample.jpg',
      storeUrl: 'https://www.dlsite.com/maniax/work/=/product_id/RJ01234567.html',
      descriptionJa: '紹介文',
    });
  });

  it('推断站点无结果或 HTTP 错误时回退 maniax 再试一次', async () => {
    fetchSpy
      .mockResolvedValueOnce(jsonResponse(200, []))
      .mockResolvedValueOnce(jsonResponse(200, [product]));

    const fetched = await provider.fetchGame('VJ123456');

    expect(fetchSpy.mock.calls.map((call) => call[0])).toEqual([
      'https://www.dlsite.com/pro/api/=/product.json?workno=VJ123456&locale=ja_JP',
      'https://www.dlsite.com/maniax/api/=/product.json?workno=VJ123456&locale=ja_JP',
    ]);
    expect(fetched.storeUrl).toBe('https://www.dlsite.com/maniax/work/=/product_id/VJ123456.html');
  });

  it('全部站点 HTTP 失败时抛出最后状态码，全部空结果时抛出未返回资料', async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse(404, null)).mockResolvedValueOnce(jsonResponse(500, null));
    await expect(provider.fetchGame('VJ123456')).rejects.toMatchObject({
      msg: 'DLsite 接口返回 HTTP 500（作品编号 VJ123456）',
    });

    fetchSpy.mockReset().mockResolvedValueOnce(jsonResponse(200, []));
    await expect(provider.fetchGame('RJ01234567')).rejects.toMatchObject({
      msg: 'DLsite 未返回作品编号 RJ01234567 的资料（可能已下架或不可访问）',
    });
  });

  it('非法编号、返回数据无法解析、超时与网络异常分别抛出对应错误', async () => {
    await expect(provider.fetchGame('bad')).rejects.toMatchObject({
      msg: 'DLsite 作品编号格式不正确（bad）',
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => {
        throw new Error('invalid json');
      },
    } as unknown as Response);
    await expect(provider.fetchGame('RJ01234567')).rejects.toMatchObject({
      msg: 'DLsite 返回数据无法解析（作品编号 RJ01234567）',
    });

    fetchSpy.mockRejectedValueOnce(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
    await expect(provider.fetchGame('RJ01234567')).rejects.toMatchObject({
      msg: 'DLsite 请求超时（作品编号 RJ01234567）',
    });

    fetchSpy.mockRejectedValueOnce(new Error('connect failed'));
    const networkError = await provider.fetchGame('RJ01234567').catch((error) => error);
    expect(networkError).toBeInstanceOf(BusinessException);
    expect(networkError.msg).toBe('DLsite 请求失败（作品编号 RJ01234567）：connect failed');
  });
});
