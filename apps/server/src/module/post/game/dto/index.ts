import { IsString, IsNumber, IsOptional, IsInt, IsIn, Length, Matches, Min, Max, ValidateIf, IsArray, ArrayMinSize, ArrayMaxSize, ValidateNested } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { GAME_DESCRIPTION_LANGS, GameDescriptionLang } from '@nest-article/shared';
import { PagingDto } from 'src/common/dto/index';
import { Type } from 'class-transformer';

export class GameStoreLinkDto {
  @ApiProperty({ description: '商店/平台名称（如 Steam、DLsite）' })
  @IsString()
  @Length(1, 64)
  platform: string;

  @ApiProperty({ description: '商店链接（http/https）' })
  @IsString()
  @Length(1, 512)
  @Matches(/^https?:\/\/\S+$/, { message: '商店链接须以 http:// 或 https:// 开头' })
  url: string;
}

export class CreatePostGameDto {
  @ApiProperty({ required: true, description: '游戏主名称（展示名）' })
  @IsString()
  @Length(1, 128)
  name: string;

  @ApiProperty({ required: false, description: '封面' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  cover?: string;

  @ApiProperty({ required: false, description: '游戏图标（方形小图）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  icon?: string;

  @ApiProperty({ required: false, description: '别名/译名（简体中文，多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  aliasesZhHans?: string;

  @ApiProperty({ required: false, description: '别名/译名（繁体中文，多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  aliasesZhHant?: string;

  @ApiProperty({ required: false, description: '别名/译名（英文，多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  aliasesEn?: string;

  @ApiProperty({ required: false, description: '别名/译名（日文，多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  aliasesJa?: string;

  @ApiProperty({ required: false, description: '别名/译名（韩文，多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  aliasesKo?: string;

  @ApiProperty({ required: false, description: '发售平台（售卖商店，字典 game_platform 值，多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  platforms?: string;

  @ApiProperty({ required: false, description: '发售日期（YYYY-MM-DD，空串表示未定）' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: '发售日期格式须为 YYYY-MM-DD' })
  @ValidateIf((o) => !!o.releaseDate)
  releaseDate?: string;

  @ApiProperty({ required: false, description: '首条商店链接（http/https，未传 storeLinks 时作单链接兼容入参）' })
  @IsOptional()
  @IsString()
  @Length(0, 512)
  @ValidateIf((o) => !!o.storeUrl)
  @Matches(/^https?:\/\/\S+$/, { message: '商店链接须以 http:// 或 https:// 开头' })
  storeUrl?: string;

  @ApiProperty({ required: false, type: [GameStoreLinkDto], description: '商店链接列表（多平台售卖链接，至多 20 条）' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => GameStoreLinkDto)
  storeLinks?: GameStoreLinkDto[];

  @ApiProperty({ required: false, description: 'Steam AppID（外部应用匹配键，可从商店链接自动识别）' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  steamAppId?: number;

  @ApiProperty({ required: false, description: 'DLsite 作品编号（外部来源匹配键，如 RJ01234567，可从商店链接自动识别）' })
  @IsOptional()
  @IsString()
  @Length(0, 32)
  @ValidateIf((o) => !!o.dlsiteId)
  @Matches(/^[A-Za-z]{2,4}\d{5,10}$/, { message: 'DLsite 作品编号格式不正确（如 RJ01234567）' })
  dlsiteId?: string;

  @ApiProperty({ required: false, description: '首发名（游戏首发时的原始名称）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  originalName?: string;

  @ApiProperty({ required: false, description: '类型（字典 game_genre 值，多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  genres?: string;

  @ApiProperty({ required: false, description: '年龄判定（字典 game_age_rating 值）' })
  @IsOptional()
  @IsString()
  @Length(0, 32)
  ageRating?: string;

  @ApiProperty({ required: false, description: '支持语言（字典 game_language 值，多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  languages?: string;

  @ApiProperty({ required: false, description: '游戏容量（如 1.12 GB）' })
  @IsOptional()
  @IsString()
  @Length(0, 32)
  fileSize?: string;

  @ApiProperty({ required: false, description: '版本号（如 v1.0）' })
  @IsOptional()
  @IsString()
  @Length(0, 32)
  version?: string;

  @ApiProperty({ required: false, description: '发行商' })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  publisher?: string;

  @ApiProperty({ required: false, description: '开发商' })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  developer?: string;

  @ApiProperty({ required: false, description: '游戏简介（简体中文）' })
  @IsOptional()
  @IsString()
  @Length(0, 5000)
  descriptionZhHans?: string;

  @ApiProperty({ required: false, description: '游戏简介（繁体中文）' })
  @IsOptional()
  @IsString()
  @Length(0, 5000)
  descriptionZhHant?: string;

  @ApiProperty({ required: false, description: '游戏简介（英文）' })
  @IsOptional()
  @IsString()
  @Length(0, 5000)
  descriptionEn?: string;

  @ApiProperty({ required: false, description: '游戏简介（日文）' })
  @IsOptional()
  @IsString()
  @Length(0, 5000)
  descriptionJa?: string;

  @ApiProperty({ required: false, description: '游戏简介（韩文）' })
  @IsOptional()
  @IsString()
  @Length(0, 5000)
  descriptionKo?: string;

  @ApiProperty({ required: false, description: '排序' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  sort?: number;

  @ApiProperty({ required: false, description: '数据状态（0 正常 1 停用）' })
  @IsOptional()
  @IsIn(['0', '1'])
  status?: string;
}

export class UpdatePostGameDto extends CreatePostGameDto {
  @ApiProperty({ required: true, description: '游戏ID' })
  @IsNumber()
  id: number;
}

export class ListPostGameDto extends PagingDto {
  @ApiProperty({ required: false, description: '游戏主名称（模糊搜索，同时匹配首发名与各语言别名/译名）' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiProperty({ required: false, description: '数据状态（0 正常 1 停用）' })
  @IsOptional()
  @IsIn(['0', '1'])
  status?: string;

  @ApiProperty({ required: false, description: '类型（字典值，包含匹配）' })
  @IsOptional()
  @IsString()
  @Length(1, 64)
  @ValidateIf((o) => !!o.genres)
  genres?: string;

  @ApiProperty({ required: false, description: '发售平台（字典值，包含匹配）' })
  @IsOptional()
  @IsString()
  @Length(1, 64)
  @ValidateIf((o) => !!o.platforms)
  platforms?: string;

  @ApiProperty({ required: false, description: '年龄判定（字典值，精确匹配）' })
  @IsOptional()
  @IsString()
  @Length(1, 32)
  @ValidateIf((o) => !!o.ageRating)
  ageRating?: string;

  @ApiProperty({ required: false, description: '支持语言（字典值，包含匹配）' })
  @IsOptional()
  @IsString()
  @Length(1, 64)
  @ValidateIf((o) => !!o.languages)
  languages?: string;

  @ApiProperty({ required: false, description: '发售日期起（YYYY-MM-DD，含当天）' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @ValidateIf((o) => !!o.releaseDateBegin)
  releaseDateBegin?: string;

  @ApiProperty({ required: false, description: '发售日期止（YYYY-MM-DD，含当天）' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @ValidateIf((o) => !!o.releaseDateEnd)
  releaseDateEnd?: string;

  @ApiProperty({ required: false, description: '录入时间起（YYYY-MM-DD 或完整时间，含当天起）' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/)
  @ValidateIf((o) => !!o.createTimeBegin)
  createTimeBegin?: string;

  @ApiProperty({ required: false, description: '录入时间止（YYYY-MM-DD 或完整时间，纯日期自动含当天收尾）' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/)
  @ValidateIf((o) => !!o.createTimeEnd)
  createTimeEnd?: string;
}

/**
 * 游戏资料推送单条 DTO（SaveHub 客户端与远端比对）
 */
export class PushGameInfoItemDto {
  @ApiProperty({ required: false, description: 'Steam AppID' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  steamAppId?: number;

  @ApiProperty({ required: true, description: '游戏名称' })
  @IsString()
  @Length(1, 128)
  name: string;

  @ApiProperty({ required: false, type: [String], description: '别名列表（至多 20 条，入库时按文本语言自动归入对应语言列）' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Length(1, 255, { each: true })
  aliases?: string[];

  @ApiProperty({ required: false, description: '资料来源（如 steam）' })
  @IsOptional()
  @IsString()
  @Length(1, 32)
  source?: string;

  @ApiProperty({ required: false, description: '封面地址（http/https）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  @ValidateIf((o) => !!o.cover)
  @Matches(/^https?:\/\/\S+$/, { message: '封面须以 http:// 或 https:// 开头' })
  cover?: string;

  @ApiProperty({ required: false, description: '游戏图标地址（http/https 或 /profile/ 开头的站内路径）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  @ValidateIf((o) => !!o.icon)
  @Matches(/^(https?:\/\/\S+|\/profile\/[^\s"'<>]+)$/, { message: '图标须以 http://、https:// 或 /profile/ 开头' })
  icon?: string;

  @ApiProperty({ required: false, description: '首发日期（YYYY-MM-DD）' })
  @IsOptional()
  @IsString()
  @Length(0, 10)
  @ValidateIf((o) => !!o.releaseDate)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: '首发日期格式须为 YYYY-MM-DD' })
  releaseDate?: string;

  @ApiProperty({ required: false, description: '开发商' })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  developer?: string;

  @ApiProperty({ required: false, description: '发行商' })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  publisher?: string;

  @ApiProperty({ required: false, description: '类型（字典 game_genre 值，多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 255)
  genres?: string;

  @ApiProperty({ required: false, description: '支持语言（字典 game_language 值，多个用逗号分隔）' })
  @IsOptional()
  @IsString()
  @Length(0, 128)
  languages?: string;

  @ApiProperty({ required: false, description: '游戏简介（缺省按文本主语言自动归类到对应语言列）' })
  @IsOptional()
  @IsString()
  @Length(0, 5000)
  description?: string;

  @ApiProperty({ required: false, enum: [...GAME_DESCRIPTION_LANGS], description: '简介语言（可选；显式指定时按该语言入库，缺省自动识别）' })
  @IsOptional()
  @IsIn([...GAME_DESCRIPTION_LANGS])
  descriptionLang?: GameDescriptionLang;
}

/**
 * 游客端游戏列表查询 DTO
 */
export class GuestListPostGameDto extends ListPostGameDto {
  @ApiProperty({ required: false, description: '简介语言（zh-Hans / zh-Hant / en / ja / ko 或常见 locale，如 zh-CN、en-US；缺省简体中文优先）' })
  @IsOptional()
  @IsString()
  lang?: string;
}

/**
 * 游戏资料推送 DTO（登录用户；已收录只读比对并补齐空字段，未收录的 Steam 游戏入库）
 */
export class PushGameInfoDto {
  @ApiProperty({ required: true, type: [PushGameInfoItemDto], description: '待比对游戏列表（1-200 条）' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PushGameInfoItemDto)
  games: PushGameInfoItemDto[];
}