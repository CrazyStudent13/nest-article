import { Injectable, Logger } from '@nestjs/common';
import { BusinessException } from 'src/common/exceptions/business.exception';
import type { GameSyncFetched } from './game-sync.util';
import {
  buildSteamFetched,
  type SteamAppDetailsPayload,
  type SteamDetailsLang,
  STEAM_DETAILS_LANGS,
} from './steam.util';

interface SteamAppDetailsResponse {
  success?: boolean;
  data?: SteamAppDetailsPayload;
}

/**
 * Steam 资料源：按 AppID 抓取五语言 appdetails 并归一为游戏同步字段
 * 先请求英文基础数据（失败直接报错），其余四语言并发获取、单语言失败只跳过该语言
 */
@Injectable()
export class SteamGameSourceProvider {
  readonly source = 'steam';
  private readonly logger = new Logger(SteamGameSourceProvider.name);
  private readonly requestTimeoutMs = 8000;

  async fetchGame(steamAppId: number): Promise<GameSyncFetched> {
    const english = await this.requestDetails(steamAppId, 'english');
    if (!english) {
      throw new BusinessException(500, `Steam 未返回 AppID ${steamAppId} 的资料（可能已下架或不可访问）`);
    }

    const detailsByLang: Partial<Record<SteamDetailsLang, SteamAppDetailsPayload | null>> = {
      english,
    };
    const otherLangs = STEAM_DETAILS_LANGS.filter((lang) => lang !== 'english');
    const results = await Promise.all(
      otherLangs.map(async (lang) => {
        try {
          const data = await this.requestDetails(steamAppId, lang);
          return [lang, data] as const;
        } catch (error) {
          const message = error instanceof BusinessException ? error.msg : (error as Error)?.message || '未知错误';
          this.logger.warn(`Steam 获取 AppID ${steamAppId} 的 ${lang} 资料失败：${message}`);
          return [lang, null] as const;
        }
      }),
    );
    for (const [lang, data] of results) {
      detailsByLang[lang] = data;
    }

    return buildSteamFetched(steamAppId, detailsByLang);
  }

  private async requestDetails(steamAppId: number, lang: SteamDetailsLang): Promise<SteamAppDetailsPayload | null> {
    const url = `https://store.steampowered.com/api/appdetails?appids=${steamAppId}&l=${lang}`;
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(this.requestTimeoutMs),
      });
    } catch (error) {
      const name = (error as Error)?.name;
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new BusinessException(500, `Steam 请求超时（AppID ${steamAppId}）`);
      }
      const detail = (error as Error)?.message || '网络异常';
      throw new BusinessException(500, `Steam 请求失败（AppID ${steamAppId}）：${detail}`);
    }
    if (!response.ok) {
      throw new BusinessException(500, `Steam 接口返回 HTTP ${response.status}（AppID ${steamAppId}）`);
    }
    let payload: Record<string, SteamAppDetailsResponse>;
    try {
      payload = (await response.json()) as Record<string, SteamAppDetailsResponse>;
    } catch {
      throw new BusinessException(500, `Steam 返回数据无法解析（AppID ${steamAppId}）`);
    }
    const entry = payload?.[String(steamAppId)];
    if (!entry?.success || !entry.data) {
      return null;
    }
    return entry.data;
  }
}
