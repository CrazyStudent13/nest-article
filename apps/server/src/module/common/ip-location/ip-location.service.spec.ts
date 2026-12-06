import iconv from 'iconv-lite';
import { IpLocationService } from './ip-location.service';

describe('IpLocationService', () => {
  const fetchMock = jest.spyOn(globalThis, 'fetch');
  let service: IpLocationService;

  const gbkResponse = (text: string, ok = true, status = 200) => {
    const buffer = iconv.encode(text, 'gbk');
    const body = buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength,
    ) as ArrayBuffer;
    return { ok, status, arrayBuffer: async () => body } as unknown as Response;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new IpLocationService();
  });

  it('2xx 时解码 GBK JSON 返回 addr', async () => {
    fetchMock.mockResolvedValueOnce(gbkResponse('{"ip":"1.2.3.4","addr":"广东省深圳市 电信"}'));

    await expect(service.getIpAddress('1.2.3.4')).resolves.toBe('广东省深圳市 电信');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://whois.pconline.com.cn/ipJson.jsp?ip=1.2.3.4&json=true',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('非 2xx 返回未知', async () => {
    fetchMock.mockResolvedValueOnce(gbkResponse('', false, 503));

    await expect(service.getIpAddress('1.2.3.4')).resolves.toBe('未知');
  });

  it('请求失败（超时/网络错误）返回未知', async () => {
    fetchMock.mockRejectedValueOnce(new Error('This operation was aborted'));

    await expect(service.getIpAddress('1.2.3.4')).resolves.toBe('未知');
  });

  it('响应不是合法 JSON 时返回未知', async () => {
    fetchMock.mockResolvedValueOnce(gbkResponse('not a json{'));

    await expect(service.getIpAddress('1.2.3.4')).resolves.toBe('未知');
  });
});
