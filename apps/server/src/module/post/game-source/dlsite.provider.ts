import { Injectable, Logger } from '@nestjs/common';
import { BusinessException } from 'src/common/exceptions/business.exception';
import type { GameSyncFetched } from './game-sync.util';
import {
  buildDlsiteFetched,
  normalizeDlsiteWorkId,
  resolveDlsiteSite,
  type DlsiteProductPayload,
  type DlsiteSite,
} from './dlsite.util';

const DLSITE_REQUEST_HEADERS = {
  Accept: 'application/json',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
};

interface DlsiteProductResult {
  ok: boolean;
  product?: DlsiteProductPayload | null;
  status?: number;
}

/**
 * DLsite 资料源：按作品编号请求 product.json 并归一为游戏同步字段
 * 站点路径按编号前缀推断（RJ 同人 / VJ 美少女游戏 / BJ 漫画），推断站点无结果时回退 maniax 再试一次
 */
@Injectable()
export class DlsiteGameSourceProvider {
  readonly source = 'dlsite';
  private readonly logger = new Logger(DlsiteGameSourceProvider.name);
  private readonly requestTimeoutMs = 8000;

  async fetchGame(dlsiteId: string): Promise<GameSyncFetched> {
    const workno = normalizeDlsiteWorkId(dlsiteId);
    if (!workno) {
      throw new BusinessException(500, `DLsite 作品编号格式不正确（${dlsiteId}）`);
    }

    const primarySite = resolveDlsiteSite(workno);
    const sites: DlsiteSite[] = primarySite === 'maniax' ? ['maniax'] : [primarySite, 'maniax'];
    let sawValidResponse = false;
    let lastHttpStatus: number | null = null;
    for (let index = 0; index < sites.length; index += 1) {
      const site = sites[index];
      const result = await this.requestProduct(workno, site);
      if (!result.ok) {
        lastHttpStatus = result.status ?? null;
        if (index < sites.length - 1) {
          this.logger.warn(`DLsite ${site} 返回 HTTP ${result.status}（作品编号 ${workno}），尝试其他站点`);
        }
        continue;
      }
      sawValidResponse = true;
      if (result.product) {
        return buildDlsiteFetched(workno, site, result.product);
      }
    }
    if (!sawValidResponse && lastHttpStatus != null) {
      throw new BusinessException(500, `DLsite 接口返回 HTTP ${lastHttpStatus}（作品编号 ${workno}）`);
    }
    throw new BusinessException(500, `DLsite 未返回作品编号 ${workno} 的资料（可能已下架或不可访问）`);
  }

  private async requestProduct(workno: string, site: DlsiteSite): Promise<DlsiteProductResult> {
    const url = `https://www.dlsite.com/${site}/api/=/product.json?workno=${encodeURIComponent(workno)}&locale=ja_JP`;
    let response: Response;
    try {
      response = await fetch(url, {
        headers: DLSITE_REQUEST_HEADERS,
        signal: AbortSignal.timeout(this.requestTimeoutMs),
      });
    } catch (error) {
      const name = (error as Error)?.name;
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new BusinessException(500, `DLsite 请求超时（作品编号 ${workno}）`);
      }
      const detail = (error as Error)?.message || '网络异常';
      throw new BusinessException(500, `DLsite 请求失败（作品编号 ${workno}）：${detail}`);
    }
    if (!response.ok) {
      return { ok: false, status: response.status };
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new BusinessException(500, `DLsite 返回数据无法解析（作品编号 ${workno}）`);
    }
    if (!Array.isArray(payload)) {
      throw new BusinessException(500, `DLsite 返回数据无法解析（作品编号 ${workno}）`);
    }
    const first = payload[0];
    if (!first || typeof first !== 'object' || Array.isArray(first)) {
      return { ok: true, product: null };
    }
    return { ok: true, product: first as DlsiteProductPayload };
  }
}
