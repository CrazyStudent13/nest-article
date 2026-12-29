<template>
  <div class="app-container">
    <div class="main-card">
      <FilterBar :loading="game.loading" :more-active="moreActiveCount" @reset="game.resetQuery" @search="game.handleQuery">
        <el-form-item label="游戏名称">
          <el-input v-model.trim="game.queryParams.name" clearable placeholder="名称/原名/英文名/别名" @keyup.enter="game.handleQuery" />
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
          <el-button v-hasPermi="['post:game:remove']" :disabled="game.multiple" :icon="Delete" plain type="danger" @click="game.handleDelete">删除</el-button>
        </el-col>
      </el-row>

      <el-table v-loading="game.loading" :data="game.list" @selection-change="game.handleSelectionChange">
        <el-table-column align="center" type="selection" width="55" />
        <el-table-column align="left" label="游戏名称" prop="name" min-width="220">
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
        <el-table-column align="center" class-name="small-padding" fixed="right" label="操作" width="180">
          <template #default="scope">
            <el-button v-hasPermi="['post:game:edit']" :icon="Edit" link type="primary" @click="game.handleUpdate(scope.row)">修改</el-button>
            <el-button v-hasPermi="['post:game:remove']" :icon="Delete" link type="danger" @click="game.handleDelete(scope.row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>

      <pagination v-show="game.total > 0" v-model:limit="game.queryParams.pageSize" v-model:page="game.queryParams.pageNum" :total="game.total" @pagination="game.getList" />

      <!-- 添加或修改游戏抽屉 -->
      <el-drawer v-model="game.open" :title="game.title" size="600px" direction="rtl">
        <el-form ref="gameRef" v-no-enter label-width="100px" :model="game.form" :rules="rules">
          <el-form-item label="游戏名称" prop="name">
            <el-input v-model.trim="game.form.name" clearable maxlength="128" placeholder="请输入游戏名称" show-word-limit />
          </el-form-item>
          <el-form-item label="封面图片" prop="cover">
            <ImageUploadCover v-model="game.form.cover" path="game" :max-size="5" :before-upload-check="validateBeforeUpload" />
          </el-form-item>
          <el-form-item label="游戏图标" prop="icon">
            <ImageUploadCover
              v-model="game.form.icon"
              path="game/icon"
              :max-size="2"
              width="80px"
              aspect-ratio="1 / 1"
              crop-ratio="1 / 1"
              size-tip="方形小图，1:1 裁切"
              upload-text="上传图标"
              :before-upload-check="validateBeforeUpload"
            />
          </el-form-item>

          <el-divider content-position="left">名称与译名</el-divider>
          <el-form-item label="原名" prop="originalName">
            <el-input v-model.trim="game.form.originalName" clearable maxlength="255" placeholder="首发语言原名，如：極道無賴：横浜マッサージ店編" show-word-limit />
          </el-form-item>
          <el-form-item label="官方译名" prop="officialName">
            <el-input v-model.trim="game.form.officialName" clearable maxlength="255" placeholder="官方中文版名称，如：极道无赖：横滨按摩店篇" show-word-limit />
          </el-form-item>
          <el-form-item label="英文名" prop="englishName">
            <el-input v-model.trim="game.form.englishName" clearable maxlength="255" placeholder="英文名称" show-word-limit />
          </el-form-item>
          <el-form-item label="别名/译名" prop="aliases">
            <el-input v-model.trim="game.form.aliases" clearable maxlength="255" placeholder="常用译名、民间叫法，多个用逗号分隔，如：老头环,Elden Ring" show-word-limit />
          </el-form-item>

          <el-divider content-position="left">类型与平台</el-divider>
          <el-form-item label="类型" prop="genres">
            <el-select v-model="genreValues" multiple filterable clearable collapse-tags collapse-tags-tooltip placeholder="多选，选项在「系统管理 → 字典管理」维护" style="width: 100%">
              <el-option v-for="dict in game_genre" :key="dict.value" :label="dict.label" :value="dict.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="发售平台" prop="platforms">
            <el-select v-model="platformValues" multiple filterable clearable collapse-tags collapse-tags-tooltip placeholder="售卖商店多选，如 Steam、DLsite（字典维护）" style="width: 100%">
              <el-option v-for="dict in game_platform" :key="dict.value" :label="dict.label" :value="dict.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="年龄判定" prop="ageRating">
            <el-select v-model="game.form.ageRating" clearable placeholder="请选择年龄判定（字典维护）" style="width: 100%">
              <el-option v-for="dict in game_age_rating" :key="dict.value" :label="dict.label" :value="dict.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="支持语言" prop="languages">
            <el-select v-model="languageValues" multiple filterable clearable collapse-tags collapse-tags-tooltip placeholder="支持语言多选，如 简体中文、日语（字典维护）" style="width: 100%">
              <el-option v-for="dict in game_language" :key="dict.value" :label="dict.label" :value="dict.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="开发商" prop="developer">
            <el-input v-model.trim="game.form.developer" clearable maxlength="128" placeholder="开发商，如：WAKUWAKU" show-word-limit />
          </el-form-item>
          <el-form-item label="发行商" prop="publisher">
            <el-input v-model.trim="game.form.publisher" clearable maxlength="128" placeholder="发行商，如：WAKUWAKU" show-word-limit />
          </el-form-item>

          <el-divider content-position="left">发售与简介</el-divider>
          <el-form-item label="发售日期" prop="releaseDate">
            <el-date-picker v-model="game.form.releaseDate" type="date" value-format="YYYY-MM-DD" placeholder="未定可留空" style="width: 100%" />
          </el-form-item>
          <el-form-item label="游戏容量" prop="fileSize">
            <el-input v-model.trim="game.form.fileSize" clearable maxlength="32" placeholder="如：1.12 GB，可留空" />
          </el-form-item>
          <el-form-item label="版本号" prop="version">
            <el-input v-model.trim="game.form.version" clearable maxlength="32" placeholder="如：v1.0，可留空" />
          </el-form-item>
          <el-form-item label="商店链接" prop="storeUrl">
            <el-input v-model.trim="game.form.storeUrl" clearable maxlength="512" placeholder="商店或官网链接，须以 http:// 或 https:// 开头" @input="syncSteamAppId" />
          </el-form-item>
          <el-form-item label="Steam AppID" prop="steamAppId">
            <el-input-number
              v-model="game.form.steamAppId"
              :min="1"
              :max="2147483647"
              :step="1"
              controls-position="right"
              placeholder="可从商店链接自动识别，可留空"
              style="width: 100%"
            />
          </el-form-item>
          <el-divider content-position="left">游戏简介（多语言分列）</el-divider>
          <el-form-item label="简体中文" prop="descriptionZhHans">
            <el-input v-model="game.form.descriptionZhHans" type="textarea" :rows="3" maxlength="5000" placeholder="简体中文简介，展示在前台详情页简介区" show-word-limit />
          </el-form-item>
          <el-form-item label="繁体中文" prop="descriptionZhHant">
            <el-input v-model="game.form.descriptionZhHant" type="textarea" :rows="3" maxlength="5000" placeholder="繁体中文简介" show-word-limit />
          </el-form-item>
          <el-form-item label="English" prop="descriptionEn">
            <el-input v-model="game.form.descriptionEn" type="textarea" :rows="3" maxlength="5000" placeholder="English description" show-word-limit />
          </el-form-item>
          <el-form-item label="日本語" prop="descriptionJa">
            <el-input v-model="game.form.descriptionJa" type="textarea" :rows="3" maxlength="5000" placeholder="日本語の紹介文" show-word-limit />
          </el-form-item>
          <el-form-item label="한국어" prop="descriptionKo">
            <el-input v-model="game.form.descriptionKo" type="textarea" :rows="3" maxlength="5000" placeholder="한국어 소개" show-word-limit />
          </el-form-item>
          <el-form-item label="排序" prop="sort">
            <el-input-number v-model="game.form.sort" :min="0" :step="1" controls-position="right" />
          </el-form-item>
          <el-form-item label="状态" prop="status">
            <el-radio-group v-model="game.form.status">
              <el-radio v-for="dict in sys_normal_disable" :key="dict.value" :label="dict.value">{{ dict.label }}</el-radio>
            </el-radio-group>
          </el-form-item>
        </el-form>
        <template #footer>
          <div class="drawer-footer">
            <el-button @click="game.cancel">取 消</el-button>
            <el-button type="primary" @click="game.submitForm">确 定</el-button>
          </div>
        </template>
      </el-drawer>
    </div>
  </div>
</template>

<script setup name="Game">
// ==================== 导入区域 ====================
import { Delete, Edit, Plus } from '@element-plus/icons-vue';

import { listGame, addGame, delGame, getGame, updateGame } from '@/api/post/game';
import ImageUploadCover from '@/components/ImageUploadCover/index.vue';
import { useCrud } from '@/composables/common/useCrud';
import { useDict } from '@/composables/common/useDict';

const { sys_normal_disable, game_platform, game_genre, game_age_rating, game_language } = useDict('sys_normal_disable', 'game_platform', 'game_genre', 'game_age_rating', 'game_language');

// ==================== 表单引用 ====================
const gameRef = ref(null);

// 表单校验规则（发售日期/商店链接的格式约束与服务端 DTO 同源，空值放行）
const rules = {
  name: [{ required: true, message: '游戏名称不能为空', trigger: 'blur' }],
  storeUrl: [{ pattern: /^https?:\/\/\S+$/, message: '商店链接须以 http:// 或 https:// 开头', trigger: 'blur' }]
};

// 折叠区生效条件数：年龄判定、支持语言、发售日期范围、录入时间范围
const moreActiveCount = computed(() => {
  let count = 0;
  if (game.queryParams.ageRating) count++;
  if (game.queryParams.languages) count++;
  if (Array.isArray(game.queryParams.releaseDateRange) && game.queryParams.releaseDateRange.length === 2) count++;
  if (Array.isArray(game.queryParams.createTimeRange) && game.queryParams.createTimeRange.length === 2) count++;
  return count;
});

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
    add: addGame,
    update: updateGame,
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
    originalName: undefined, officialName: undefined, englishName: undefined, aliases: undefined,
    genres: undefined, platforms: undefined, ageRating: undefined, languages: undefined, fileSize: undefined, version: undefined,
    developer: undefined, publisher: undefined,
    releaseDate: undefined, storeUrl: undefined, steamAppId: undefined,
    descriptionZhHans: undefined, descriptionZhHant: undefined, descriptionEn: undefined, descriptionJa: undefined, descriptionKo: undefined,
    sort: 0, status: '0'
  },
  texts: {
    // 单行删除带游戏名称
    deleteConfirm: (ids, row) => `是否确认删除游戏${row?.name ? `"${row.name}"` : `编号为"${ids}"的数据项`}？`
  },
  formRef: gameRef
});

// 类型/发售平台/支持语言在库中以逗号分隔字典值存储，表单用多选数组双向桥接
const splitCsv = (val) => (val ? val.split(',').map((item) => item.trim()).filter(Boolean) : []);
const csvModel = (form, key) =>
  computed({
    get: () => splitCsv(form[key]),
    set: (val) => {
      form[key] = val?.length ? val.join(',') : undefined;
    }
  });
const genreValues = csvModel(game.form, 'genres');
const platformValues = csvModel(game.form, 'platforms');
const languageValues = csvModel(game.form, 'languages');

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

// 上传前验证：必须填写游戏名称（封面与图标共用）
const validateBeforeUpload = () => {
  if (!game.form.name || !game.form.name.trim()) {
    ElMessage.warning('请先填写游戏名称');
    return false;
  }
  return true;
};

// 初始化加载
game.getList();
</script>