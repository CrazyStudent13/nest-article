<template>
  <div class="app-container">
    <div class="main-card">
      <FilterBar :loading="game.loading" :more-active="moreActiveCount" @reset="game.resetQuery" @search="game.handleQuery">
        <el-form-item label="游戏主名称">
          <el-input v-model.trim="game.queryParams.name" clearable placeholder="主名称/首发名/别名译名" @keyup.enter="game.handleQuery" />
        </el-form-item>
        <el-form-item label="类型">
          <el-select v-model="game.queryParams.genres" clearable placeholder="全部">
            <el-option v-for="dict in game_genre" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="发售平台">
          <el-select v-model="game.queryParams.platforms" clearable placeholder="全部">
            <el-option v-for="dict in game_platform" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="game.queryParams.status" placeholder="数据状态" clearable>
            <el-option v-for="dict in sys_normal_disable" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <template #more>
          <el-form-item label="年龄判定">
            <el-select v-model="game.queryParams.ageRating" clearable placeholder="全部">
              <el-option v-for="dict in game_age_rating" :key="dict.value" :label="dict.label" :value="dict.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="支持语言">
            <el-select v-model="game.queryParams.languages" clearable placeholder="全部">
              <el-option v-for="dict in game_language" :key="dict.value" :label="dict.label" :value="dict.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="发售日期">
            <el-date-picker
              v-model="game.queryParams.releaseDateRange"
              type="daterange"
              value-format="YYYY-MM-DD"
              range-separator="至"
              start-placeholder="开始日期"
              end-placeholder="结束日期"
            />
          </el-form-item>
          <el-form-item label="录入时间">
            <el-date-picker
              v-model="game.queryParams.createTimeRange"
              type="daterange"
              value-format="YYYY-MM-DD"
              range-separator="至"
              start-placeholder="开始日期"
              end-placeholder="结束日期"
            />
          </el-form-item>
          <el-form-item label="排序方式">
            <el-select v-model="sortKey" placeholder="创建时间 倒序">
              <el-option v-for="opt in sortOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
            </el-select>
          </el-form-item>
        </template>
      </FilterBar>

      <el-row class="mb8" :gutter="10">
        <el-col :span="1.5">
          <el-button v-hasPermi="['post:game:add']" :icon="Plus" plain type="primary" @click="game.handleAdd">新增</el-button>
        </el-col>
        <el-col :span="1.5">
          <el-badge :hidden="!pendingConflictsCount" :max="99" :value="pendingConflictsCount">
            <el-button v-hasPermi="['post:game:list']" :icon="Refresh" plain type="primary" @click="openSyncDrawer">资料同步</el-button>
          </el-badge>
        </el-col>
        <el-col :span="1.5">
          <el-button v-hasPermi="['post:game:remove']" :disabled="game.multiple" :icon="Delete" plain type="danger" @click="game.handleDelete">删除</el-button>
        </el-col>
      </el-row>

      <el-table v-loading="game.loading" :data="game.list" @selection-change="game.handleSelectionChange">
        <el-table-column align="center" type="selection" width="55" />
        <el-table-column align="left" label="游戏主名称" prop="name" min-width="220">
          <template #default="scope">
            <GameHoverCard :game="scope.row" />
          </template>
        </el-table-column>
        <el-table-column align="center" label="发售日期" prop="releaseDate" width="120">
          <template #default="scope">
            <span>{{ scope.row.releaseDate || '未定' }}</span>
          </template>
        </el-table-column>
        <el-table-column align="left" label="发售平台" prop="platforms" width="130" show-overflow-tooltip>
          <template #default="scope">
            <span>{{ platformLabels(scope.row.platforms) }}</span>
          </template>
        </el-table-column>
        <el-table-column align="center" label="文章数量" prop="articleCount" width="100" />
        <el-table-column align="center" label="状态" prop="status" width="90">
          <template #default="scope">
            <dict-tag type="sys_normal_disable" :value="scope.row.status" />
          </template>
        </el-table-column>
        <el-table-column align="center" label="排序" prop="sort" width="80" />
        <el-table-column align="center" label="校对时间" prop="updateTime" width="180" />
        <el-table-column align="center" label="创建时间" prop="createTime" width="180" />
        <el-table-column align="center" class-name="small-padding" fixed="right" label="操作" width="240">
          <template #default="scope">
            <el-tooltip :content="syncDisabledReason(scope.row)" :disabled="!syncDisabledReason(scope.row)" placement="top">
              <span class="sync-row-btn-wrap">
                <el-button
                  v-hasPermi="['post:game:edit']"
                  :disabled="!!syncDisabledReason(scope.row) || syncingRowId === scope.row.id"
                  :icon="Refresh"
                  :loading="syncingRowId === scope.row.id"
                  link
                  type="primary"
                  @click="handleSyncRow(scope.row)"
                >
                  同步
                </el-button>
              </span>
            </el-tooltip>
            <el-button v-hasPermi="['post:game:edit']" :icon="Edit" link type="primary" @click="game.handleUpdate(scope.row)">修改</el-button>
            <el-button v-hasPermi="['post:game:remove']" :icon="Delete" link type="danger" @click="game.handleDelete(scope.row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>

      <pagination v-show="game.total > 0" v-model:limit="game.queryParams.pageSize" v-model:page="game.queryParams.pageNum" :total="game.total" @pagination="game.getList" />

      <!-- 添加或修改游戏抽屉 -->
      <el-drawer v-model="game.open" :title="game.title" append-to-body class="drawer-full-width game-drawer" :close-on-click-modal="false" direction="rtl">
        <template #header>
          <div class="game-drawer__header">
            <span class="game-drawer__title">{{ game.title }}</span>
            <span v-if="game.form?.name" class="game-drawer__name">{{ game.form.name }}</span>
          </div>
        </template>
        <div class="game-toolbar">
          <div class="game-toolbar__filter">
            <span class="game-toolbar__label">语言筛选</span>
            <el-radio-group v-model="languageFilter">
              <el-radio-button value="all">全部</el-radio-button>
              <el-radio-button v-for="lang in GAME_LANGS" :key="lang.value" :value="lang.value">{{ lang.label }}</el-radio-button>
            </el-radio-group>
          </div>
          <div class="game-toolbar__actions">
            <el-button link type="primary" @click="expandAllSections">展开全部</el-button>
            <el-button link type="primary" @click="collapseAllSections">收起全部</el-button>
          </div>
        </div>
        <div ref="formWrapRef" class="game-form-wrap">
          <el-form ref="gameRef" v-no-enter label-position="top" :model="game.form" :rules="rules" class="game-form">
            <el-collapse v-model="openSections" class="game-sections">
              <el-collapse-item name="basic">
                <template #title>
                  <div class="section-title">
                    <span class="section-title__text">基础信息</span>
                    <span class="section-title__hint">主名称、首发名、状态、年龄判定、厂商与展示图片</span>
                  </div>
                </template>
                <div class="basic-layout">
                  <div class="media-col">
                    <el-form-item label="封面图片" prop="cover">
                      <ImageUploadCover v-model="game.form.cover" path="game" :max-size="5" :before-upload-check="validateBeforeUpload" />
                    </el-form-item>
                    <el-form-item label="游戏图标" prop="icon">
                      <ImageUploadCover
                        v-model="game.form.icon"
                        compact
                        aspect-ratio="1 / 1"
                        crop-ratio="1 / 1"
                        path="game/icon"
                        size-tip=""
                        upload-text="上传图标"
                        width="100%"
                        :max-size="2"
                        :before-upload-check="validateBeforeUpload"
                      />
                    </el-form-item>
                  </div>
                  <div class="field-grid basic-grid">
                    <el-form-item label="游戏主名称（展示名）" prop="name">
                      <el-input v-model.trim="game.form.name" clearable maxlength="128" placeholder="前台与列表展示的主名称" />
                    </el-form-item>
                    <el-form-item label="首发名" prop="originalName">
                      <el-input v-model.trim="game.form.originalName" clearable maxlength="255" placeholder="游戏首发时的原始名称（原名）" />
                    </el-form-item>
                    <el-form-item label="年龄判定" prop="ageRating">
                      <el-select v-model="game.form.ageRating" clearable placeholder="请选择" style="width: 100%">
                        <el-option v-for="dict in game_age_rating" :key="dict.value" :label="dict.label" :value="dict.value" />
                      </el-select>
                    </el-form-item>
                    <el-form-item label="开发商" prop="developer">
                      <el-input v-model.trim="game.form.developer" clearable maxlength="128" placeholder="请输入开发商" />
                    </el-form-item>
                    <el-form-item label="发行商" prop="publisher">
                      <el-input v-model.trim="game.form.publisher" clearable maxlength="128" placeholder="请输入发行商" />
                    </el-form-item>
                    <el-form-item label="状态" prop="status">
                      <el-radio-group v-model="game.form.status" class="status-radio">
                        <el-radio v-for="dict in sys_normal_disable" :key="dict.value" :value="dict.value">{{ dict.label }}</el-radio>
                      </el-radio-group>
                    </el-form-item>
                  </div>
                </div>
              </el-collapse-item>

              <el-collapse-item name="taxonomy">
                <template #title>
                  <div class="section-title">
                    <span class="section-title__text">分类与标签</span>
                    <span class="section-title__hint">类型、平台与语言（均来自字典管理）</span>
                  </div>
                </template>
                <div class="field-grid field-grid--3">
                  <el-form-item label="类型" prop="genres">
                    <el-select v-model="genreValues" multiple filterable clearable collapse-tags collapse-tags-tooltip placeholder="请选择类型" style="width: 100%">
                      <el-option v-for="dict in game_genre" :key="dict.value" :label="dict.label" :value="dict.value" />
                    </el-select>
                  </el-form-item>
                  <el-form-item label="发售平台" prop="platforms">
                    <el-select v-model="platformValues" multiple filterable clearable collapse-tags collapse-tags-tooltip placeholder="请选择发售平台" style="width: 100%">
                      <el-option v-for="dict in game_platform" :key="dict.value" :label="dict.label" :value="dict.value" />
                    </el-select>
                  </el-form-item>
                  <el-form-item label="支持语言" prop="languages">
                    <el-select v-model="languageValues" multiple filterable clearable collapse-tags collapse-tags-tooltip placeholder="请选择支持语言" style="width: 100%">
                      <el-option v-for="dict in game_language" :key="dict.value" :label="dict.label" :value="dict.value" />
                    </el-select>
                  </el-form-item>
                </div>
              </el-collapse-item>

              <el-collapse-item name="release">
                <template #title>
                  <div class="section-title">
                    <span class="section-title__text">发售与商店</span>
                    <span class="section-title__hint">发售日期、版本容量与商店链接，粘贴 Steam / DLsite 链接会自动识别 AppID / 编号</span>
                  </div>
                </template>
                <div class="release-grid">
                  <el-form-item label="发售日期" prop="releaseDate">
                    <el-date-picker v-model="game.form.releaseDate" type="date" value-format="YYYY-MM-DD" placeholder="未定可留空" style="width: 100%" />
                  </el-form-item>
                  <el-form-item label="游戏容量" prop="fileSize">
                    <el-input v-model="fileSizeNumber" class="file-size-input" clearable inputmode="decimal" placeholder="数值">
                      <template #append>
                        <el-select v-model="fileSizeUnit" aria-label="容量单位" class="file-size-unit-select">
                          <el-option v-for="dict in game_file_size_unit" :key="dict.value" :label="dict.label" :value="dict.value" />
                        </el-select>
                      </template>
                    </el-input>
                  </el-form-item>
                  <el-form-item label="版本号" prop="version">
                    <el-input v-model.trim="game.form.version" clearable maxlength="32" placeholder="如 v1.0" />
                  </el-form-item>
                  <el-form-item label="Steam AppID" prop="steamAppId">
                    <el-input-number
                      v-model="game.form.steamAppId"
                      :min="1"
                      :max="2147483647"
                      :step="1"
                      controls-position="right"
                      placeholder="自动识别或填写"
                      style="width: 100%"
                    />
                  </el-form-item>
                  <el-form-item label="DLsite 编号" prop="dlsiteId">
                    <el-input v-model.trim="game.form.dlsiteId" clearable maxlength="32" placeholder="如 RJ01234567" />
                  </el-form-item>
                  <el-form-item label="排序" prop="sort">
                    <el-input-number v-model="game.form.sort" :min="0" :step="1" controls-position="right" placeholder="默认 0" style="width: 100%" />
                  </el-form-item>
                </div>
                <div class="store-links-field">
                  <div class="store-links-header">
                    <span class="store-links-label">商店链接</span>
                    <span class="store-links-tip">支持 Steam、DLsite、Epic 等多个售卖链接，粘贴 Steam / DLsite 链接会自动识别 AppID / 编号</span>
                    <el-button :icon="Plus" link type="primary" @click="addStoreLink">添加链接</el-button>
                  </div>
                  <div v-if="game.form.storeLinks?.length" class="store-links-list">
                    <div v-for="(row, index) in game.form.storeLinks" :key="index" class="store-link-row">
                      <el-form-item :prop="`storeLinks.${index}.platform`" :rules="storeLinkPlatformRules" class="store-link-platform-item" label-width="0">
                        <el-select v-model="row.platform" filterable allow-create default-first-option placeholder="选择或输入商店">
                          <el-option v-for="dict in game_platform" :key="dict.value" :label="dict.label" :value="dict.value" />
                        </el-select>
                      </el-form-item>
                      <el-form-item :prop="`storeLinks.${index}.url`" :rules="storeLinkUrlRules" class="store-link-url-item" label-width="0">
                        <el-input v-model.trim="row.url" clearable maxlength="512" placeholder="https://store.steampowered.com/app/..." @input="onStoreLinkInput(row, $event)" />
                      </el-form-item>
                      <el-button :icon="Delete" aria-label="删除该链接" class="store-link-remove" title="删除该链接" type="danger" link @click="removeStoreLink(index)" />
                    </div>
                  </div>
                  <div v-else class="store-links-empty">暂未添加商店链接</div>
                </div>
              </el-collapse-item>

              <el-collapse-item class="section-aliases" name="aliases">
                <template #title>
                  <div class="section-title">
                    <span class="section-title__text">别名与译名</span>
                    <span class="section-title__hint">
                      <template v-if="languageFilter === 'all'">按语言维护别名/译名，多个用逗号分隔；已填写 {{ aliasesFilledCount }} / 5</template>
                      <template v-else>当前仅显示「{{ selectedLanguageLabel }}」别名/译名，切换「全部」查看所有语言；已填写 {{ aliasesFilledCount }} / 5</template>
                    </span>
                  </div>
                </template>
                <div class="field-grid alias-grid" :class="{ 'description-grid--single': languageFilter !== 'all' }">
                  <el-form-item
                    v-for="lang in visibleLanguages"
                    :key="lang.aliasField"
                    :label="lang.label"
                    :prop="lang.aliasField"
                  >
                    <el-input
                      v-model.trim="game.form[lang.aliasField]"
                      clearable
                      maxlength="255"
                      :placeholder="lang.aliasPlaceholder"
                    />
                  </el-form-item>
                </div>
              </el-collapse-item>

              <el-collapse-item class="section-description" name="description">
                <template #title>
                  <div class="section-title">
                    <span class="section-title__text">游戏简介</span>
                    <span class="section-title__hint">
                      <template v-if="languageFilter === 'all'">多语言分列维护，前台按访客语言展示；已填写 {{ descriptionFilledCount }} / 5</template>
                      <template v-else>当前仅显示「{{ selectedLanguageLabel }}」简介，切换「全部」查看所有语言；已填写 {{ descriptionFilledCount }} / 5</template>
                    </span>
                  </div>
                </template>
                <div class="field-grid description-grid" :class="{ 'description-grid--single': languageFilter !== 'all' }">
                  <el-form-item
                    v-for="lang in visibleLanguages"
                    :key="lang.field"
                    :label="lang.label"
                    :prop="lang.field"
                  >
                    <el-input
                      v-model="game.form[lang.field]"
                      type="textarea"
                      :rows="languageFilter === 'all' ? 4 : 10"
                      maxlength="5000"
                      :placeholder="lang.placeholder"
                      show-word-limit
                    />
                  </el-form-item>
                </div>
              </el-collapse-item>
            </el-collapse>
          </el-form>
        </div>
        <template #footer>
          <div class="game-drawer__footer">
            <el-button :disabled="game.formLoading" @click="game.cancel">取 消</el-button>
            <el-button :loading="game.formLoading" type="primary" @click="game.submitForm">确 定</el-button>
          </div>
        </template>
      </el-drawer>

      <!-- 游戏资料同步抽屉（冲突提醒 + 同步记录） -->
      <GameSyncDrawer v-model="syncDrawerVisible" @changed="handleSyncChanged" />
    </div>
  </div>
</template>

<script setup name="Game">
// ==================== 导入区域 ====================
import { Delete, Edit, Plus, Refresh } from '@element-plus/icons-vue';
import { detectStorePlatform } from '@nest-article/shared';

import { listGame, addGame, delGame, getGame, updateGame, syncGame, getGameSyncSummary } from '@/api/post/game';
import ImageUploadCover from '@/components/ImageUploadCover/index.vue';
import { useCrud } from '@/composables/common/useCrud';
import { useDict } from '@/composables/common/useDict';

import GameSyncDrawer from './components/GameSyncDrawer.vue';

const { sys_normal_disable, game_platform, game_genre, game_age_rating, game_language, game_file_size_unit } = useDict(
  'sys_normal_disable',
  'game_platform',
  'game_genre',
  'game_age_rating',
  'game_language',
  'game_file_size_unit'
);

// ==================== 表单引用 ====================
const gameRef = ref(null);

// 表单校验规则（发售日期/商店链接的格式约束与服务端 DTO 同源）
const rules = {
  name: [{ required: true, message: '游戏主名称不能为空', trigger: 'blur' }]
};
const storeLinkPlatformRules = [{ required: true, message: '请选择或输入商店', trigger: ['blur', 'change'] }];
const storeLinkUrlRules = [{ pattern: /^https?:\/\/\S+$/, message: '链接须以 http:// 或 https:// 开头', trigger: 'blur' }];

// 折叠区生效条件数：年龄判定、支持语言、发售日期范围、录入时间范围
const moreActiveCount = computed(() => {
  let count = 0;
  if (game.queryParams.ageRating) count++;
  if (game.queryParams.languages) count++;
  if (Array.isArray(game.queryParams.releaseDateRange) && game.queryParams.releaseDateRange.length === 2) count++;
  if (Array.isArray(game.queryParams.createTimeRange) && game.queryParams.createTimeRange.length === 2) count++;
  return count;
});

// 可选字段清空后表单值是 undefined/''，JSON 会丢弃 undefined 导致服务端保留旧值，统一转 null 提交
const EMPTY_TO_NULL_FIELDS = [
  'cover', 'icon', 'originalName',
  'aliasesZhHans', 'aliasesZhHant', 'aliasesEn', 'aliasesJa', 'aliasesKo',
  'genres', 'platforms', 'ageRating', 'languages', 'developer', 'publisher',
  'releaseDate', 'fileSize', 'version', 'steamAppId', 'dlsiteId', 'sort',
  'descriptionZhHans', 'descriptionZhHant', 'descriptionEn', 'descriptionJa', 'descriptionKo'
];

// storeUrl 由服务端按 storeLinks 首项自动同步，提交时只传清洗后的 storeLinks
const buildGamePayload = (data) => {
  const payload = {
    ...data,
    storeLinks: (Array.isArray(data.storeLinks) ? data.storeLinks : [])
      .map((item) => ({ platform: (item.platform || '').trim(), url: (item.url || '').trim() }))
      .filter((item) => item.platform && item.url)
  };
  delete payload.aliases;
  delete payload.storeUrl;
  EMPTY_TO_NULL_FIELDS.forEach((key) => {
    if (payload[key] === undefined || payload[key] === '') {
      payload[key] = null;
    }
  });
  return payload;
};

// ==================== 游戏管理 ====================
const game = useCrud({
  api: {
    list: async (params) => {
      // 日期范围选择器的数组值拆成起止两个参数再传后端
      const { releaseDateRange, createTimeRange, ...rest } = params;
      const query = {
        ...rest,
        releaseDateBegin: releaseDateRange?.[0],
        releaseDateEnd: releaseDateRange?.[1],
        createTimeBegin: createTimeRange?.[0],
        createTimeEnd: createTimeRange?.[1]
      };
      const res = await listGame(query);
      // 格式化时间字段（releaseDate 是 YYYY-MM-DD 纯日期串，不做日期时间格式化）
      res.data.list.forEach((item) => {
        if (item.createTime) {
          item.createTime = dayjs(item.createTime).format('YYYY-MM-DD HH:mm:ss');
        }
        if (item.updateTime) {
          item.updateTime = dayjs(item.updateTime).format('YYYY-MM-DD HH:mm:ss');
        }
      });
      return res;
    },
    get: getGame,
    add: (data) => addGame(buildGamePayload(data)),
    update: (data) => updateGame(buildGamePayload(data)),
    del: delGame
  },
  idKey: 'id',
  name: '游戏',
  query: {
    name: undefined, status: undefined, genres: undefined, platforms: undefined, ageRating: undefined, languages: undefined,
    releaseDateRange: [], createTimeRange: [],
    isAsc: 'descending', orderByColumn: 'createTime'
  },
  form: {
    id: undefined, name: undefined, cover: undefined, icon: undefined,
    originalName: undefined,
    aliasesZhHans: undefined, aliasesZhHant: undefined, aliasesEn: undefined, aliasesJa: undefined, aliasesKo: undefined,
    genres: undefined, platforms: undefined, ageRating: undefined, languages: undefined, fileSize: undefined, version: undefined,
    developer: undefined, publisher: undefined,
    releaseDate: undefined, storeLinks: [], steamAppId: undefined, dlsiteId: undefined,
    descriptionZhHans: undefined, descriptionZhHant: undefined, descriptionEn: undefined, descriptionJa: undefined, descriptionKo: undefined,
    sort: 0, status: '0'
  },
  texts: {
    // 单行删除带游戏名称
    deleteConfirm: (ids, row) => `是否确认删除游戏${row?.name ? `"${row.name}"` : `编号为"${ids}"的数据项`}？`
  },
  formRef: gameRef
});

// 语言筛选项（同时对应 5 个多语言简介列与别名/译名列）
const GAME_LANGS = [
  { value: 'zh-Hans', label: '简体中文', field: 'descriptionZhHans', placeholder: '请输入简体中文简介', aliasField: 'aliasesZhHans', aliasPlaceholder: '简体中文别名、译名，多个用逗号分隔' },
  { value: 'zh-Hant', label: '繁体中文', field: 'descriptionZhHant', placeholder: '請輸入繁體中文簡介', aliasField: 'aliasesZhHant', aliasPlaceholder: '繁體中文別名、譯名，多個用逗號分隔' },
  { value: 'en', label: 'English', field: 'descriptionEn', placeholder: 'Enter English description', aliasField: 'aliasesEn', aliasPlaceholder: 'English aliases / translated titles, comma separated' },
  { value: 'ja', label: '日本語', field: 'descriptionJa', placeholder: '日本語の紹介文を入力', aliasField: 'aliasesJa', aliasPlaceholder: '日本語の別名・訳名（カンマ区切り）' },
  { value: 'ko', label: '한국어', field: 'descriptionKo', placeholder: '한국어 소개를 입력하세요', aliasField: 'aliasesKo', aliasPlaceholder: '한국어 별칭/번역명 (쉼표로 구분)' }
];

const ALL_SECTIONS = ['basic', 'taxonomy', 'release', 'aliases', 'description'];
const openSections = ref([...ALL_SECTIONS]);
const languageFilter = ref('all');
const formWrapRef = ref(null);

const visibleLanguages = computed(() =>
  languageFilter.value === 'all' ? GAME_LANGS : GAME_LANGS.filter((lang) => lang.value === languageFilter.value)
);
const selectedLanguageLabel = computed(() => GAME_LANGS.find((lang) => lang.value === languageFilter.value)?.label || '');
const aliasesFilledCount = computed(() => GAME_LANGS.filter((lang) => !!game.form?.[lang.aliasField]?.trim?.()).length);
const descriptionFilledCount = computed(() => GAME_LANGS.filter((lang) => !!game.form?.[lang.field]?.trim?.()).length);

const expandAllSections = () => {
  openSections.value = [...ALL_SECTIONS];
};
const collapseAllSections = () => {
  openSections.value = [];
};

// 切换具体语言时展开别名与简介区并滚动定位
watch(languageFilter, (val) => {
  if (val === 'all') return;
  const missing = ['aliases', 'description'].filter((name) => !openSections.value.includes(name));
  if (missing.length) {
    openSections.value = [...openSections.value, ...missing];
  }
  nextTick(() => {
    formWrapRef.value?.querySelector('.section-aliases')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
});

// 编辑抽屉每次打开恢复全部展开
watch(
  () => game.open,
  (visible) => {
    if (visible) {
      openSections.value = [...ALL_SECTIONS];
      fileSizeUnitDraft.value = fileSizeParts(game.form.fileSize).unit;
      game.form.storeLinks = Array.isArray(game.form.storeLinks)
        ? game.form.storeLinks.map((item) => ({ platform: item.platform || '', url: item.url || '' }))
        : game.form.storeUrl
          ? [{ platform: detectStorePlatform(game.form.storeUrl), url: game.form.storeUrl }]
          : [];
    }
  }
);

// 类型/发售平台/支持语言在库中以逗号分隔字典值存储，表单用多选数组双向桥接
const splitCsv = (val) => (val ? val.split(',').map((item) => item.trim()).filter(Boolean) : []);
// 必须动态读写 game.form：编辑回填会整体替换 form 对象，捕获旧对象会导致编辑时多选不回填且改动丢失
const csvField = (key) =>
  computed({
    get: () => splitCsv(game.form[key]),
    set: (val) => {
      game.form[key] = val?.length ? val.join(',') : undefined;
    }
  });
const genreValues = csvField('genres');
const platformValues = csvField('platforms');
const languageValues = csvField('languages');

// 游戏容量存库仍是「数值 + 单位」字符串（如 1.12 GB），单位选项来自字典 game_file_size_unit
const DEFAULT_FILE_SIZE_UNIT = 'GB';
const fileSizeUnitDraft = ref(DEFAULT_FILE_SIZE_UNIT);
const normalizeFileSizeUnit = (unit) => {
  const target = String(unit || '').toUpperCase();
  return game_file_size_unit.value.find((d) => String(d.value).toUpperCase() === target)?.value || DEFAULT_FILE_SIZE_UNIT;
};
const fileSizeParts = (raw) => {
  const match = String(raw || '').trim().match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]+)?$/);
  return { number: match?.[1] || '', unit: match?.[2] ? normalizeFileSizeUnit(match[2]) : fileSizeUnitDraft.value };
};
const fileSizeNumber = computed({
  get: () => fileSizeParts(game.form.fileSize).number,
  set: (val) => {
    const clean = String(val ?? '').replace(/[^\d.]/g, '');
    game.form.fileSize = clean ? `${clean} ${fileSizeUnit.value}` : undefined;
  }
});
const fileSizeUnit = computed({
  get: () => fileSizeParts(game.form.fileSize).unit,
  set: (unit) => {
    fileSizeUnitDraft.value = unit || DEFAULT_FILE_SIZE_UNIT;
    if (unit && fileSizeNumber.value) {
      game.form.fileSize = `${fileSizeNumber.value} ${unit}`;
    }
  }
});

// 列表平台列：CSV 字典值映射为 label 文本（卡片不再展示平台，列表快捷查看）
const platformLabels = (val) =>
  (val ? splitCsv(val).map((v) => game_platform.value.find((d) => d.value === v)?.label || v).join('、') : '');

// 排序筛选：一个下拉映射 orderByColumn + isAsc（服务端做实体字段白名单校验），切换即回到第一页重查
const sortOptions = [
  { value: 'createTime_desc', label: '创建时间 倒序' },
  { value: 'createTime_asc', label: '创建时间 正序' },
  { value: 'releaseDate_desc', label: '发售日期 倒序' },
  { value: 'releaseDate_asc', label: '发售日期 正序' },
  { value: 'updateTime_desc', label: '校对时间 倒序' },
  { value: 'sort_asc', label: '排序号 正序' }
];
const sortKey = computed({
  get: () => `${game.queryParams.orderByColumn}_${game.queryParams.isAsc === 'ascending' ? 'asc' : 'desc'}`,
  set: (val) => {
    const [column, dir] = val.split('_');
    game.queryParams.orderByColumn = column;
    game.queryParams.isAsc = dir === 'asc' ? 'ascending' : 'descending';
    game.handleQuery();
  }
});

// 商店链接为 Steam 时自动识别 AppID（store.steampowered.com 或 steamcommunity.com 的 /app/<id>），仅响应用户输入与粘贴，回填不触发
const syncSteamAppId = (url) => {
  const match = /(?:store\.steampowered\.com|steamcommunity\.com)\/app\/(\d+)/.exec(url || '');
  if (match) {
    game.form.steamAppId = Number(match[1]);
  }
};

// 商店链接为 DLsite 时自动识别作品编号（product_id/RJ01234567 或 ?product_id=RJ01234567），仅响应用户输入与粘贴
const syncDlsiteId = (url) => {
  if (!/dlsite\.com/i.test(url || '')) return;
  const match = /product_id[=/]([A-Za-z]{2,4}\d{5,10})/i.exec(url);
  if (match) {
    game.form.dlsiteId = match[1].toUpperCase();
  }
};

const addStoreLink = () => {
  game.form.storeLinks = [...(game.form.storeLinks || []), { platform: '', url: '' }];
};
const removeStoreLink = (index) => {
  game.form.storeLinks = (game.form.storeLinks || []).filter((_, i) => i !== index);
};
const onStoreLinkInput = (row, val) => {
  if (!row.platform) {
    row.platform = detectStorePlatform(val);
  }
  syncSteamAppId(val);
  syncDlsiteId(val);
};

// 上传前验证：必须填写游戏主名称（封面与图标共用）
const validateBeforeUpload = () => {
  if (!game.form.name || !game.form.name.trim()) {
    ElMessage.warning('请先填写游戏主名称');
    return false;
  }
  return true;
};

// 游戏资料同步：列表操作列单条手动同步 + 同步抽屉（冲突提醒/同步记录）
const syncDrawerVisible = ref(false);
const syncingRowId = ref(null);
const pendingConflictsCount = ref(0);

const refreshSyncSummary = async () => {
  try {
    const res = await getGameSyncSummary();
    pendingConflictsCount.value = res.data?.pendingConflicts || 0;
  } catch {
    /* 摘要加载失败不阻断列表 */
  }
};

const openSyncDrawer = () => {
  syncDrawerVisible.value = true;
};

const hasSyncKey = (row) => !!(row?.steamAppId || row?.dlsiteId?.trim?.());

const syncDisabledReason = (row) => {
  if (!hasSyncKey(row)) return '未设置 Steam AppID 或 DLsite 编号，无法同步';
  if (syncingRowId.value && syncingRowId.value !== row.id) return '已有同步任务正在执行';
  return '';
};

const handleSyncRow = async (row) => {
  if (!row?.id || syncingRowId.value) return;
  if (!hasSyncKey(row)) {
    ElMessage.warning('未设置 Steam AppID 或 DLsite 编号，无法同步');
    return;
  }
  syncingRowId.value = row.id;
  try {
    const res = await syncGame(row.id);
    const result = res.data || {};
    const autoCount = result.autoFilled?.length || 0;
    const conflictCount = result.conflicts?.length || 0;
    const parts = [];
    if (autoCount) parts.push(`自动补齐 ${autoCount} 项`);
    if (conflictCount) parts.push(`发现 ${conflictCount} 项冲突待确认`);
    ElMessage.success(parts.length ? `「${row.name}」同步完成：${parts.join('，')}` : `「${row.name}」同步完成，资料无变化`);
    // 同步成功会刷新 updateTime（列表「校对时间」），重新拉列表获取最新值
    await game.getList();
    refreshSyncSummary();
  } catch {
    /* 错误由请求层统一提示；失败会落同步记录，刷新摘要失败计数 */
    refreshSyncSummary();
  } finally {
    syncingRowId.value = null;
  }
};

const handleSyncChanged = ({ adopted } = {}) => {
  refreshSyncSummary();
  if (adopted) game.getList();
};

// 初始化加载
refreshSyncSummary();
game.getList();
</script>

<style lang="scss" scoped>
:global(.game-drawer .el-drawer__header) {
  margin-bottom: 0;
  padding: 16px 24px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background-color: var(--el-bg-color);
  color: var(--el-text-color-primary);
}

:global(.game-drawer .el-drawer__body) {
  display: flex;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
  background-color: var(--el-bg-color);
}

:global(.game-drawer .el-drawer__footer) {
  padding: 14px 24px;
  border-top: 1px solid var(--el-border-color-lighter);
  background-color: var(--el-bg-color);
}

.game-drawer__header {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.game-drawer__title {
  font-size: 16px;
  font-weight: 600;
  white-space: nowrap;
}

.game-drawer__name {
  max-width: 480px;
  padding: 2px 10px;
  overflow: hidden;
  border-radius: 999px;
  background-color: var(--el-fill-color);
  color: var(--el-text-color-regular);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.game-toolbar {
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 20px;
  padding: 12px 24px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background-color: var(--el-bg-color);
}

.game-toolbar__filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.game-toolbar__label {
  color: var(--el-text-color-regular);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
}

.game-toolbar__actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 4px;
}

.game-form-wrap {
  flex: 1;
  min-height: 0;
  padding: 20px 24px 24px;
  overflow-y: auto;
  background-color: var(--el-bg-color-page);
}

.game-form {
  :deep(.el-form-item) {
    margin-bottom: 16px;
  }

  :deep(.el-form-item__label) {
    margin-bottom: 6px;
    color: var(--el-text-color-regular);
    font-size: 13px;
    font-weight: 500;
    line-height: 20px;
  }
}

.game-sections {
  display: flex;
  flex-direction: column;
  gap: 14px;
  border: 0;
  background-color: transparent;

  :deep(.el-collapse-item) {
    overflow: hidden;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
    background-color: var(--el-bg-color);
  }

  :deep(.el-collapse-item__header) {
    width: 100%;
    height: auto;
    min-height: 52px;
    margin: 0;
    padding: 13px 20px;
    border-bottom: 0;
    border-radius: 0;
    background-color: var(--el-bg-color);
    line-height: 1.5;
    transition: background-color 0.2s ease;

    &:hover {
      background-color: var(--el-fill-color-light);
    }

    &.is-active {
      border-bottom: 1px solid var(--el-border-color-lighter);
    }
  }

  :deep(.el-collapse-item__title) {
    min-width: 0;
  }

  :deep(.el-collapse-item__arrow) {
    flex-shrink: 0;
    margin-left: 12px;
    color: var(--el-text-color-secondary);
  }

  :deep(.el-collapse-item__wrap) {
    border-bottom: 0;
    background-color: transparent;
  }

  :deep(.el-collapse-item__content) {
    padding: 18px 20px 4px;
    background-color: transparent;
  }
}

.section-title {
  display: flex;
  flex: 1;
  align-items: baseline;
  gap: 12px;
  min-width: 0;

  &__text {
    flex-shrink: 0;
    color: var(--el-text-color-primary);
    font-size: 15px;
    font-weight: 600;
  }

  &__hint {
    overflow: hidden;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    font-weight: 400;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.basic-layout {
  display: grid;
  grid-template-columns: 366px minmax(0, 1fr);
  gap: 28px;
  align-items: start;
}

.media-col {
  display: grid;
  grid-template-columns: 224px 126px;
  gap: 16px;
  align-items: start;
  min-width: 0;

  :deep(.el-form-item) {
    margin-bottom: 0;
  }
}

.field-grid,
.release-grid {
  display: grid;
  gap: 0 20px;
}

.field-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));

  &--3 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .span-2 {
    grid-column: span 2;
  }
}

.basic-grid {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 216px;
}

.alias-grid,
.description-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.release-grid {
  grid-template-columns: repeat(6, minmax(0, 1fr));
}

.store-links-field {
  margin-bottom: 18px;
}

.store-links-header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}

.store-links-label {
  color: var(--el-text-color-regular);
  font-size: 14px;
}

.store-links-tip {
  flex: 1;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.store-links-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.store-link-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;

  .el-form-item {
    margin-bottom: 0;
  }

  .store-link-platform-item {
    flex: 0 0 180px;
  }

  .store-link-url-item {
    flex: 1;
    min-width: 0;
  }

  .store-link-remove {
    flex-shrink: 0;
    height: 32px;
    margin: 0;
  }
}

.store-links-empty {
  padding: 8px 12px;
  border: 1px dashed var(--el-border-color-lighter);
  border-radius: 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.file-size-input .file-size-unit-select {
  width: 88px;
}

.status-radio {
  display: inline-flex;
  align-items: center;
  height: 32px;
}

.game-drawer__footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.sync-row-btn-wrap {
  display: inline-flex;
  align-items: center;
  margin-right: 12px;
}

@media (max-width: 1440px) {
  .release-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 1360px) {
  .basic-layout {
    grid-template-columns: 1fr;
    gap: 20px;
  }

  .basic-grid,
  .alias-grid,
  .description-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 760px) {
  .game-toolbar {
    padding: 10px 16px;
  }

  .game-form-wrap {
    padding: 14px 12px 20px;
  }

  .game-sections {
    :deep(.el-collapse-item__header) {
      padding: 12px 14px;
    }

    :deep(.el-collapse-item__content) {
      padding: 14px 14px 2px;
    }
  }

  .field-grid,
  .field-grid--3,
  .basic-grid,
  .release-grid,
  .alias-grid,
  .description-grid {
    grid-template-columns: 1fr;
  }

  .field-grid .span-2 {
    grid-column: auto;
  }

  .media-col {
    grid-template-columns: minmax(0, 1fr) 110px;
  }

  .store-link-row {
    flex-wrap: wrap;

    .store-link-platform-item {
      flex: 1 1 160px;
    }

    .store-link-url-item {
      flex: 1 1 100%;
      order: 3;
    }
  }
}

.description-grid--single {
  grid-template-columns: minmax(0, 1fr);
}
</style>