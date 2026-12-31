<!-- 游戏悬浮资料卡：把游戏行对象作为 game 传入，悬浮触发元素即展示仿前台详情页的资料卡（封面、名称（版本）/商店入口/原名、
     开发商/发行商/首发日期/年龄判定/容量等 meta、类型/支持语言字典标签、全文简介）。
     默认触发元素是游戏名称文本；调用方可传 #reference 插槽换成自己的触发元素。 -->
<template>
  <el-popover placement="top-start" :width="640" trigger="hover" :show-after="150" :hide-after="80">
    <template #reference>
      <slot name="reference" :game="game">
        <span class="game-name-trigger">
          <img v-if="iconUrl" class="game-name-trigger__icon" :src="iconUrl" :alt="game.name || ''" />
          <span class="game-name-trigger__name">{{ game.name || '游戏' }}</span>
        </span>
      </slot>
    </template>
    <div class="game-card">
      <div class="game-card__hero">
        <div class="game-card__cover">
          <img v-if="coverUrl" :src="coverUrl" :alt="game.name || ''" />
          <div v-else class="game-card__cover-placeholder">
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="6" y1="12" x2="10" y2="12" />
              <line x1="8" y1="10" x2="8" y2="14" />
              <line x1="15" y1="13" x2="15.01" y2="13" />
              <line x1="18" y1="11" x2="18.01" y2="11" />
              <rect x="2" y="6" width="20" height="12" rx="2" />
            </svg>
          </div>
        </div>
        <div class="game-card__info">
          <!-- 首排参考前台详情页：名称（版本）+ 商店入口 + 副标题（首发名/英文别名）同行排布；别名收进名称的悬浮提示 -->
          <div class="game-card__title-row">
            <span class="game-card__title" :title="game.aliases ? `别名/译名：${game.aliases}` : undefined">{{ game.name || '未命名游戏' }}</span>
            <span v-if="game.version" class="game-card__version">（{{ game.version }}）</span>
            <span v-if="subtitleName" class="game-card__title-extra" :title="subtitleName">{{ subtitleName }}</span>
          </div>
          <div class="game-card__meta">
            <div v-if="game.developer" class="game-card__meta-item">
              <span class="game-card__meta-label">开发商</span>
              <span class="game-card__meta-value" :title="game.developer">{{ game.developer }}</span>
            </div>
            <div v-if="game.publisher" class="game-card__meta-item">
              <span class="game-card__meta-label">发行商</span>
              <span class="game-card__meta-value" :title="game.publisher">{{ game.publisher }}</span>
            </div>
            <div class="game-card__meta-item">
              <span class="game-card__meta-label">首发日期</span>
              <span class="game-card__meta-value">{{ game.releaseDate || '未定' }}</span>
            </div>
            <div v-if="ageRatingText" class="game-card__meta-item">
              <span class="game-card__meta-label">年龄判定</span>
              <span class="game-card__age" :style="{ color: ageRatingText.color }">{{ ageRatingText.label }}</span>
            </div>
            <div v-if="game.fileSize" class="game-card__meta-item">
              <span class="game-card__meta-label">游戏容量</span>
              <span class="game-card__meta-value" :title="game.fileSize">{{ game.fileSize }}</span>
            </div>
          </div>
          <div v-if="genreLabels.length || languageLabels.length" class="game-card__tags">
            <template v-if="genreLabels.length">
              <el-tag v-for="label in genreLabels" :key="`genre-${label}`" effect="plain" size="small" type="warning" disable-transitions>{{ label }}</el-tag>
            </template>
            <template v-if="languageLabels.length">
              <el-tag v-for="label in languageLabels" :key="`language-${label}`" effect="plain" size="small" type="success" disable-transitions>{{ label }}</el-tag>
            </template>
          </div>
          <div v-if="storeLinks.length" class="game-card__stores">
            <a
              v-for="link in storeLinks"
              :key="`${link.platform}-${link.url}`"
              class="game-card__store-link"
              :href="link.url"
              :title="`打开 ${link.platform} 页面`"
              target="_blank"
              rel="noopener noreferrer"
            >{{ link.platform || '商店' }}</a>
          </div>
        </div>
      </div>
      <!-- 简介默认全文展开，悬浮卡场景不做截断/收起交互 -->
      <div v-if="game.description" class="game-card__desc">
        <p class="desc-text">{{ game.description }}</p>
      </div>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { getGameStoreLinks, type Game } from '@nest-article/shared';
import { computed } from 'vue';

import useDictStore from '@/store/modules/dict';
import { getImageUrl } from '@/utils/image';

interface DictItem {
  label: string;
  value: string;
  elTagType?: string;
}

const props = defineProps<{
  game: Game;
}>();

// 字典经 store 读取：useDict 返回对象的索引签名在 TS 解构下不可用
const dictStore = useDictStore();
['game_genre', 'game_age_rating', 'game_language'].forEach((type) => {
  dictStore.loadDict(type).catch(() => {});
});
const dictList = (type: string) => (dictStore.getDict(type) || []) as DictItem[];

const coverUrl = computed(() => (props.game.cover ? getImageUrl(props.game.cover) : ''));
// 触发元素前置的方形小图标，与 SaveHub 等外部应用按同一图标对齐
const iconUrl = computed(() => (props.game.icon ? getImageUrl(props.game.icon) : ''));
// 与前台详情页同口径：副标题取首发名，其次英文别名首项
const firstAlias = (value?: string) =>
  (value || '')
    .split(/[,，;；]/)
    .map((item) => item.trim())
    .find(Boolean) || '';
const subtitleName = computed(() => props.game.originalName || firstAlias(props.game.aliasesEn));
const storeLinks = computed(() => getGameStoreLinks(props.game));

const splitCsv = (value?: string) => (value ? value.split(',').map((item) => item.trim()).filter(Boolean) : []);
const toLabels = (values: string[], dict: DictItem[]) => values.map((value) => dict.find((item) => item.value === value)?.label || value);

const genreLabels = computed(() => toLabels(splitCsv(props.game.genres), dictList('game_genre')));
const languageLabels = computed(() => toLabels(splitCsv(props.game.languages), dictList('game_language')));

// 年龄判定沿用字典 listClass 配色，未匹配时按最高风险红色兜底
const AGE_COLORS: Record<string, string> = {
  success: 'var(--el-color-success)',
  primary: 'var(--el-color-primary)',
  warning: 'var(--el-color-warning)',
  danger: 'var(--el-color-danger)',
};
const ageRatingText = computed(() => {
  const value = (props.game.ageRating || '').trim();
  if (!value) return null;
  const hit = dictList('game_age_rating').find((item) => item.value === value);
  const color = AGE_COLORS[hit?.elTagType || 'danger'] || AGE_COLORS.danger;
  return { label: hit?.label || value, color };
});
</script>

<style lang="scss" scoped>
.game-name-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  vertical-align: middle;
  cursor: help;
  border-bottom: 1px dashed var(--el-border-color);

  &:hover {
    color: var(--el-color-primary);
    border-bottom-color: currentColor;
  }
}

.game-name-trigger__icon {
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  border-radius: 4px;
  object-fit: cover;
}

.game-name-trigger__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

// 游戏悬浮资料卡：封面 + 标题/译名/别名 + meta 网格 + 字典标签 + 简介摘要（弹层 teleport 到 body，样式随插槽内容走 scoped）
.game-card {
  color: var(--el-text-color-primary);
  font-size: 13px;
  line-height: 1.6;
  text-align: left;
}

// 左右等高：stretch 让封面跟随右侧信息高度拉伸（不低于 120px），图片 object-fit cover 不变形
.game-card__hero {
  display: flex;
  align-items: stretch;
  gap: 14px;
}

.game-card__cover {
  position: relative;
  flex-shrink: 0;
  width: 120px;
  min-height: 120px;
  border-radius: 8px;
  overflow: hidden;
  background: var(--el-fill-color-light);

  // 图层绝对定位铺满：图片固有比例不参与容器高度计算，hero 高度严格由右侧信息决定，左右底边才真正对齐
  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    // 封面悬浮动效与前台详情页同款：缓慢放大
    transition: transform 0.3s ease;
  }

  &:hover img {
    transform: scale(1.05);
  }
}

.game-card__cover-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.game-card__info {
  flex: 1;
  min-width: 0;
}

.game-card__title-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.game-card__title {
  max-width: 60%;
  overflow: hidden;
  flex-shrink: 0;
  font-size: 15px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.game-card__version {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.game-card__title-extra {
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.game-card__stores {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}

.game-card__store-link {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border: 1px solid var(--el-color-primary-light-5);
  border-radius: 4px;
  color: var(--el-color-primary);
  font-size: 12px;
  line-height: 18px;
  text-decoration: none;
  cursor: pointer;

  &:hover {
    background-color: var(--el-color-primary-light-9);
  }
}

.game-card__meta {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 14px;
  margin-top: 10px;
  // 浅底面板把 meta 区托成独立视觉块，与标题行、标签行拉开层次
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--el-fill-color-light);
}

.game-card__meta-item {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 12px;
}

.game-card__meta-label {
  flex: 0 0 48px;
  color: var(--el-text-color-secondary);
}

.game-card__meta-value {
  min-width: 0;
  overflow: hidden;
  color: var(--el-text-color-regular);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.game-card__age {
  font-weight: 600;
  white-space: nowrap;
}

.game-card__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 10px;
}

// 简介区默认全文展开，仅以分隔线与上方信息区分
.game-card__desc {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--el-border-color-lighter);

  .desc-text {
    margin: 0;
    font-size: 12px;
    line-height: 1.75;
    color: var(--el-text-color-regular);
    white-space: pre-line;
  }
}
</style>
