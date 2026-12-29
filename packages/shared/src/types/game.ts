/**
 * 游戏相关的线格式类型
 *
 * 契约来源（修改任一侧时必须同步）：
 * - apps/server/src/module/post/game/entities/game.entity.ts
 * - apps/server/src/module/post/game/game.service.ts（articleCount 实时统计挂载）
 * - apps/server/src/module/post/game/dto/index.ts（ListPostGameDto）
 */
import type { PagingParams } from './api';

/**
 * 游戏线格式类型（PostGameEntity 的 JSON 序列化形状）
 *
 * 游戏库是管理端维护的全局目录（无归属用户、无发布/审核流程），任何作者都可把文章关联到正常状态的游戏。
 * articleCount 为非表列的实时统计值（guest 端点只计已发布文章）；为兼容表单模型等局部场景字段全部可选。
 */
export interface Game {
  id?: number;
  /** 游戏名称 */
  name?: string;
  /** 封面（相对上传路径，展示时需拼 apiBase） */
  cover?: string;
  /** 别名（多个用逗号分隔） */
  aliases?: string;
  /** 发售平台/售卖商店（字典 game_platform 的值，如 Steam、DLsite，多个用逗号分隔） */
  platforms?: string;
  /** 发售日期（YYYY-MM-DD，未定为 null） */
  releaseDate?: string | null;
  /** 商店或官网链接（http/https） */
  storeUrl?: string;
  /** 原名（日文/首发语言原名） */
  originalName?: string;
  /** 官方译名 */
  officialName?: string;
  /** 英文名 */
  englishName?: string;
  /** 类型（字典 game_genre 的值，多个用逗号分隔） */
  genres?: string;
  /** 年龄判定（字典 game_age_rating 的值，如 18+） */
  ageRating?: string;
  /** 支持语言（字典 game_language 的值，多个用逗号分隔） */
  languages?: string;
  /** 游戏容量（如 1.12 GB） */
  fileSize?: string;
  /** 版本号（如 v1.0） */
  version?: string;
  /** 发行商 */
  publisher?: string;
  /** 开发商 */
  developer?: string;
  /** 游戏简介（详情页「关于游戏」段落，换行按原样展示） */
  description?: string;
  /** 关联文章数量（server 恒返回，guest 端点为已发布文章的实时统计值） */
  articleCount?: number;
  sort?: number;
  /** 以下为 BaseEntity 通用列 */
  delFlag?: string;
  /** 数据状态（0 正常 1 停用） */
  status?: string;
  createBy?: string;
  createTime?: string | null;
  updateBy?: string;
  updateTime?: string | null;
  remark?: string;
}

/**
 * 游戏列表查询参数（对应 server ListPostGameDto）
 */
export interface GameQueryParams extends PagingParams {
  /** 名称模糊搜索（同时匹配别名、原名、英文名） */
  name?: string;
  /** 数据状态（0 正常 1 停用） */
  status?: string;
}