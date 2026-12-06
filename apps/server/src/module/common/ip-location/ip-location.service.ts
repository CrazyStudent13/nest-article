import { Injectable } from '@nestjs/common';
import iconv from 'iconv-lite';

@Injectable()
export class IpLocationService {
  /**
   * 获取ip地址信息
   * @param ip
   * @returns
   */
  async getIpAddress(ip: string) {
    try {
      const IP_URL = 'https://whois.pconline.com.cn/ipJson.jsp';
      // 归属地仅作展示，3s 超时防止第三方拖住登录与操作日志
      const response = await fetch(`${IP_URL}?ip=${ip}&json=true`, {
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      // 接口返回 GBK 编码，须从 arrayBuffer 解码
      const text = iconv.decode(Buffer.from(await response.arrayBuffer()), 'gbk');
      return JSON.parse(text).addr;
    } catch (error) {
      return '未知';
    }
  }
}
