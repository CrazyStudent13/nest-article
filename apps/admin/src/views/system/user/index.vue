<template>
  <div class="app-container">
    <div class="main-card">
      <el-row :gutter="20">
        <!--用户数据-->
        <el-col :span="24" :xs="24">
          <el-form v-show="user.showSearch" ref="queryRef" v-no-enter :inline="true" label-width="68px" :model="user.queryParams">
            <el-form-item label="用户账号" prop="userName">
              <el-input v-model.trim="user.queryParams.userName" clearable placeholder="请输入用户账号" style="width: 240px" @keyup.enter="user.handleQuery" />
            </el-form-item>
            <el-form-item label="状态" prop="status">
              <el-select v-model="user.queryParams.status" clearable placeholder="用户状态" style="width: 240px">
                <el-option v-for="dict in sys_normal_disable" :key="dict.value" :label="dict.label" :value="dict.value" />
              </el-select>
            </el-form-item>
            <el-form-item label="创建时间" style="width: 308px">
              <el-date-picker v-model="dateRange" end-placeholder="结束日期" range-separator="-" start-placeholder="开始日期" type="daterange" value-format="YYYY-MM-DD" />
            </el-form-item>
            <el-form-item>
              <el-button :icon="Search" type="primary" @click="user.handleQuery">搜索</el-button>
              <el-button :icon="Refresh" @click="resetQuery">重置</el-button>
            </el-form-item>
          </el-form>

          <el-row class="mb8" :gutter="10">
            <el-col :span="1.5">
              <el-button v-hasPermi="['system:user:add']" :icon="Plus" plain type="primary" @click="handleAdd">新增</el-button>
            </el-col>
            <el-col :span="1.5">
              <el-button v-hasPermi="['system:user:remove']" :disabled="user.multiple" :icon="Delete" plain type="danger" @click="user.handleDelete">删除</el-button>
            </el-col>
            <el-col :span="1.5">
              <el-button v-hasPermi="['system:user:import']" :icon="Upload" plain type="info" @click="handleImport">导入</el-button>
            </el-col>
            <el-col :span="1.5">
              <el-button v-hasPermi="['system:user:export']" :icon="Download" plain type="warning" @click="user.handleExport">导出</el-button>
            </el-col>
            <right-toolbar v-model:show-search="user.showSearch" :columns="columns" @query-table="user.getList" />
          </el-row>

          <el-table v-loading="user.loading" :data="user.list" :row-class-name="userRowClassName" @selection-change="user.handleSelectionChange">
            <el-table-column align="center" type="selection" width="50" />
            <el-table-column v-if="columns[0].visible" key="userId" align="center" label="用户编号" prop="userId" />
            <el-table-column v-if="columns[1].visible" key="userName" align="center" label="用户账号">
              <template #default="scope">
                <!-- 悬浮用户账号：资料卡汇总头像 / 昵称 / 邮箱 / 签名及登录信息、备注等私密资料（昵称已是邮箱时不重复展示邮箱） -->
                <el-popover placement="top-start" :width="340" trigger="hover" :show-after="150" :hide-after="80" popper-class="user-card-popper">
                  <template #reference>
                    <span class="user-account-trigger" :class="{ 'is-restricted': !!scope.row.activeRestriction }">{{ scope.row.userName }}</span>
                  </template>
                  <div class="user-card">
                    <div class="user-card__head">
                      <el-avatar :size="52" :src="getUserAvatar(scope.row.avatar)" />
                      <div class="user-card__ident">
                        <div class="user-card__name-row">
                          <span class="user-card__nick" :class="{ 'is-restricted': !!scope.row.activeRestriction }">{{ scope.row.nickName || '未设置昵称' }}</span>
                          <span v-if="sexSuffix(scope.row.sex)" class="user-card__sex">{{ sexSuffix(scope.row.sex) }}</span>
                          <el-tag
                            v-if="scope.row.activeRestriction && !cardEmail(scope.row)"
                            :type="scope.row.activeRestriction.type === 'mute' ? 'danger' : 'warning'"
                            class="user-card__tag"
                            disable-transitions
                            effect="light"
                            size="small"
                          >
                            {{ restrictionLabel(scope.row.activeRestriction.type) }}中
                          </el-tag>
                        </div>
                        <div v-if="cardEmail(scope.row)" class="user-card__email-row">
                          <span class="user-card__email" :class="{ 'is-restricted': !!scope.row.activeRestriction }">{{ cardEmail(scope.row) }}</span>
                          <el-tag
                            v-if="scope.row.activeRestriction"
                            :type="scope.row.activeRestriction.type === 'mute' ? 'danger' : 'warning'"
                            class="user-card__tag"
                            disable-transitions
                            effect="light"
                            size="small"
                          >
                            {{ restrictionLabel(scope.row.activeRestriction.type) }}中
                          </el-tag>
                        </div>
                      </div>
                    </div>
                    <p class="user-card__signature">{{ scope.row.signature || '未填写个性签名' }}</p>
                    <div class="user-card__grid">
                      <div v-if="cardAccount(scope.row)" class="user-card__item"><span>登录账号</span><span>{{ cardAccount(scope.row) }}</span></div>
                      <div class="user-card__item user-card__item--wide"><span>注册时间</span><span>{{ formatDateTime(scope.row.createTime) || '—' }}</span></div>
                      <div class="user-card__item user-card__item--wide"><span>最后登录</span><span>{{ formatDateTime(scope.row.loginDate) || '—' }}</span></div>
                      <div class="user-card__item"><span>登录地点</span><span>{{ scope.row.loginIp || '—' }}</span></div>
                      <div v-if="scope.row.remark" class="user-card__item user-card__item--wide"><span>备注信息</span><span>{{ scope.row.remark }}</span></div>
                      <div v-if="scope.row.status === '1' && scope.row.stopReason" class="user-card__item user-card__item--wide is-danger">
                        <span>停用原因</span><span>{{ scope.row.stopReason }}</span>
                      </div>
                      <div v-if="scope.row.activeRestriction" class="user-card__item user-card__item--wide is-danger">
                        <span>{{ restrictionLabel(scope.row.activeRestriction.type) }}原因</span><span>{{ scope.row.activeRestriction.reason }}</span>
                      </div>
                      <div v-if="scope.row.activeRestriction" class="user-card__item user-card__item--wide is-danger">
                        <span>解封时间</span><span>{{ restrictionEndText(scope.row.activeRestriction) }}</span>
                      </div>
                    </div>
                  </div>
                </el-popover>
              </template>
            </el-table-column>
            <el-table-column v-if="columns[2].visible" key="nickName" align="center" label="用户昵称" prop="nickName" :show-overflow-tooltip="true" />
            <el-table-column v-if="columns[3].visible" key="articleCount" align="center" label="文章数" prop="articleCount" width="76" />
            <el-table-column v-if="columns[4].visible" key="fanNum" align="center" label="粉丝量" prop="fanNum" width="90" />
            <el-table-column v-if="columns[5].visible" key="likeNum" align="center" label="获赞" prop="likeNum" width="76" />
            <el-table-column v-if="columns[6].visible" key="readNum" align="center" label="阅读" prop="readNum" width="84" />
            <el-table-column v-if="columns[7].visible" key="status" align="center" label="状态">
              <template #default="scope">
                <!-- 状态文案/配色走字典 sys_normal_disable（正常/停用），点击仍切换启停 -->
                <span class="user-status-cell">
                  <span style="cursor: pointer" @click="handleStatusClick(scope.row)">
                    <dict-tag type="sys_normal_disable" :value="scope.row.status" />
                  </span>
                  <!-- 当前生效的发言处罚（列表接口实时判定并批查回填）：与账号停用相互独立 -->
                  <el-tooltip v-if="scope.row.activeRestriction" :content="restrictionTip(scope.row.activeRestriction)" placement="top">
                    <el-tag :type="scope.row.activeRestriction.type === 'mute' ? 'danger' : 'warning'" disable-transitions effect="light" size="small">
                      {{ restrictionLabel(scope.row.activeRestriction.type) }}中
                    </el-tag>
                  </el-tooltip>
                </span>
              </template>
            </el-table-column>
            <el-table-column v-if="columns[8].visible" align="center" label="创建时间" prop="createTime" width="160">
              <template #default="scope">
                <span>{{ scope.row.createTime ? dayjs(scope.row.createTime).format('YYYY-MM-DD HH:mm:ss') : '' }}</span>
              </template>
            </el-table-column>
            <el-table-column align="center" class-name="small-padding" label="操作" width="205">
              <template #default="scope">
                <el-tooltip v-if="scope.row.userId !== 1" content="修改" placement="top">
                  <el-button v-hasPermi="['system:user:edit']" :icon="Edit" link type="primary" @click="handleUpdate(scope.row)" />
                </el-tooltip>
                <el-tooltip v-if="scope.row.userId !== 1" content="删除" placement="top">
                  <el-button v-hasPermi="['system:user:remove']" :icon="Delete" link type="danger" @click="user.handleDelete(scope.row)" />
                </el-tooltip>
                <el-tooltip v-if="scope.row.userId !== 1" content="重置密码" placement="top">
                  <el-button v-hasPermi="['system:user:resetPwd']" :icon="Key" link type="primary" @click="handleResetPwd(scope.row)" />
                </el-tooltip>
                <el-tooltip v-if="scope.row.userId !== 1" content="分配角色" placement="top">
                  <el-button v-hasPermi="['system:user:edit']" :icon="CircleCheck" link type="primary" @click="handleAuthRole(scope.row)" />
                </el-tooltip>
                <el-tooltip v-if="scope.row.restrictable" content="禁评 / 禁言处罚" placement="top">
                  <el-button v-hasPermi="['system:restriction:add']" :icon="Mute" link type="warning" @click="openRestriction(scope.row)" />
                </el-tooltip>
                <el-tooltip v-if="scope.row.activeRestriction" content="解除处罚" placement="top">
                  <el-button v-hasPermi="['system:restriction:revoke']" :icon="Unlock" link type="danger" @click="handleRevokeRestriction(scope.row)" />
                </el-tooltip>
              </template>
            </el-table-column>
          </el-table>
          <pagination v-show="user.total > 0" v-model:limit="user.queryParams.pageSize" v-model:page="user.queryParams.pageNum" :total="user.total" @pagination="user.getList" />
        </el-col>
      </el-row>

      <!-- 添加或修改用户配置对话框 -->
      <el-dialog v-model="user.open" append-to-body :title="user.title" width="600px">
        <el-form ref="userRef" v-no-enter label-width="80px" :model="user.form" :rules="rules">
          <el-row>
            <el-col :span="12">
              <el-form-item v-if="user.form.userId == undefined" label="用户账号" prop="userName">
                <el-input v-model.trim="user.form.userName" maxlength="50" placeholder="请输入用户账号" />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item v-if="user.form.userId == undefined" label="用户密码" prop="password">
                <el-input v-model.trim="user.form.password" maxlength="20" placeholder="请输入用户密码" show-password type="password" />
              </el-form-item>
            </el-col>
          </el-row>
          <el-row>
            <el-col :span="12">
              <el-form-item label="用户昵称" prop="nickName">
                <el-input v-model.trim="user.form.nickName" maxlength="50" placeholder="请输入用户昵称" />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="手机号码" prop="phonenumber">
                <el-input v-model.trim="user.form.phonenumber" maxlength="11" placeholder="请输入手机号码" />
              </el-form-item>
            </el-col>
          </el-row>
          <el-row>
            <el-col :span="12">
              <el-form-item label="邮箱" prop="email">
                <!-- 邮箱是账号身份标识，仅新增时填写，编辑时不可修改 -->
                <el-input v-model.trim="user.form.email" :disabled="user.form.userId !== undefined" maxlength="50" placeholder="请输入邮箱" />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="用户性别">
                <el-select v-model="user.form.sex" placeholder="请选择">
                  <el-option v-for="dict in sys_user_sex" :key="dict.value" :label="dict.label" :value="dict.value" />
                </el-select>
              </el-form-item>
            </el-col>
          </el-row>
          <el-row>
            <el-col :span="12">
              <el-form-item label="状态">
                <el-radio-group v-model="user.form.status">
                  <el-radio v-for="dict in sys_normal_disable" :key="dict.value" :label="dict.value">
                    {{ dict.label }}
                  </el-radio>
                </el-radio-group>
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="角色">
                <el-select v-model="user.form.roleIds" multiple placeholder="请选择">
                  <el-option v-for="item in roleOptions" :key="item.roleId" :disabled="item.status == 1" :label="item.roleName" :value="item.roleId" />
                </el-select>
              </el-form-item>
            </el-col>
          </el-row>
          <el-row>
            <el-col :span="24">
              <el-form-item label="备注">
                <el-input v-model.trim="user.form.remark" placeholder="请输入内容" type="textarea" />
              </el-form-item>
            </el-col>
          </el-row>
        </el-form>
        <template #footer>
          <div class="dialog-footer">
            <el-button type="primary" @click="user.submitForm">确 定</el-button>
            <el-button @click="user.cancel">取 消</el-button>
          </div>
        </template>
      </el-dialog>

      <!-- 用户导入对话框 -->
      <el-dialog v-model="upload.open" append-to-body :title="upload.title" width="400px">
        <el-upload ref="uploadRef" accept=".xlsx, .xls" :auto-upload="false" :disabled="upload.isUploading" drag :headers="upload.headers" :limit="1" :on-change="handleFileChange">
          <el-icon class="el-icon--upload"><upload-filled /></el-icon>
          <div class="el-upload__text">
            将文件拖到此处，或
            <em>点击上传</em>
          </div>
          <template #tip>
            <div class="el-upload__tip text-center">
              <div class="el-upload__tip">
                <el-checkbox v-model="upload.updateSupport" />
                是否更新已经存在的用户数据
              </div>
              <span>仅允许导入 xls、xlsx 格式文件。</span>
              <el-link style="font-size: 12px; vertical-align: baseline" type="primary" :underline="false" @click="downloadTemplate">下载模板</el-link>
            </div>
          </template>
        </el-upload>
        <template #footer>
          <div class="dialog-footer">
            <el-button type="primary" @click="submitFileForm">确 定</el-button>
            <el-button @click="upload.open = false">取 消</el-button>
          </div>
        </template>
      </el-dialog>

      <!-- 分配角色抽屉 -->
      <el-drawer v-model="authRoleOpen" direction="rtl" size="800px" title="分配角色">
        <el-form label-width="80px" :model="authRoleForm">
          <el-form-item label="选择角色">
            <el-select v-model="authRoleForm.roleIds" multiple placeholder="请选择角色" style="width: 100%">
              <el-option v-for="item in roleOptions" :key="item.roleId" :disabled="item.status == 1" :label="item.roleName" :value="item.roleId" />
            </el-select>
          </el-form-item>
        </el-form>
        <template #footer>
          <div style="display: flex; justify-content: flex-end; gap: 10px">
            <el-button type="primary" @click="submitAuthRoleForm">确 定</el-button>
            <el-button @click="cancelAuthRole">取 消</el-button>
          </div>
        </template>
      </el-drawer>

      <!-- 导入结果对话框 -->
      <el-dialog v-model="importResultVisible" append-to-body :title="'导入结果'" width="600px" :close-on-click-modal="false">
        <div class="import-result">
          <!-- 统计信息 -->
          <el-descriptions :column="3" size="default" title="统计信息">
            <el-descriptions-item>
              <template #label>
                <el-text type="success">成功</el-text>
              </template>
              <el-text type="success">{{ importResult.success }} 条</el-text>
            </el-descriptions-item>
            <el-descriptions-item>
              <template #label>
                <el-text type="danger">失败</el-text>
              </template>
              <el-text type="danger">{{ importResult.error }} 条</el-text>
            </el-descriptions-item>
            <el-descriptions-item>
              <template #label>
                <el-text>总计</el-text>
              </template>
              <el-text>{{ importResult.total }} 条</el-text>
            </el-descriptions-item>
            <el-descriptions-item v-if="importResult.hasErrorRows" label="缺失数据行号">
              <el-text>
                <span v-if="!importResult.isErrorRange">{{ importResult.errorRowsText }}</span>
                <span v-else>{{ importResult.errorRangeText }}（共 {{ importResult.errorCount }} 行）</span>
              </el-text>
            </el-descriptions-item>
          </el-descriptions>
          <br />

          <!-- 详细错误信息 -->
          <el-descriptions size="default" title="错误详情" />
          <el-table :data="importResult.errorDetails" size="small" style="width: 100%; max-height: 200px; overflow-y: auto">
            <el-table-column label="行号" prop="row" width="80" align="center">
              <template #default="scope">
                <el-text type="danger" tag="span">第{{ scope.row.row }}行</el-text>
              </template>
            </el-table-column>
            <el-table-column label="错误原因" prop="error" show-overflow-tooltip />
          </el-table>
        </div>
        <template #footer>
          <div class="dialog-footer">
            <el-button type="primary" @click="importResultVisible = false">确 定</el-button>
          </div>
        </template>
      </el-dialog>
    </div>
    <GrantRestrictionDialog v-model="restrictionOpen" :preset-user="restrictionTarget" @success="user.getList()" />
  </div>
</template>

<script setup name="User">
/**
 * TODO: 用户管理界面
 * 1，用户分配的侧拉抽屉再修改一个更靠谱的模式
 * 2，重置密码之后，应该用弹窗而不是提示，允许用户复制新密码
 * 3，导入功能, 需要后端接口添加创建时间
 * 4，用户再添加新用户的时候，需要做账号检测，已有账号不能再次添加
 */

import { CircleCheck, Delete, Download, Edit, Key, Mute, Plus, Refresh, Search, Unlock, Upload, UploadFilled } from '@element-plus/icons-vue';
import { USER_RESTRICTION_TYPE_LABELS } from '@nest-article/shared';
import { formatDateTime } from '@nest-article/utils';

import { revokeRestriction } from '@/api/system/restriction';
import { changeUserStatus, listUser, resetUserPwd, delUser, getUser, getAuthRole, updateAuthRole, importData, addUser, updateUser } from '@/api/system/user';
import { addDateRange } from '@/composables/useCommon';
import { useCrud } from '@/composables/useCrud';
import { useDict } from '@/composables/useDict';
import { download } from '@/composables/useRequest';
// ==================== 导入区域 ====================
import { getToken } from '@/utils/auth';
import { getUserAvatar } from '@/utils/image';
import GrantRestrictionDialog from '@/views/system/restriction/components/GrantRestrictionDialog.vue';

// ==================== 实例和字典 ====================
const { sys_normal_disable, sys_user_sex } = useDict('sys_normal_disable', 'sys_user_sex');

// 发言处罚（禁评/禁言）徽标与新增弹窗：与账号停用分开，徽标展示原因与到期时间
const restrictionOpen = ref(false);
const restrictionTarget = ref(null);
const restrictionLabel = (type) => USER_RESTRICTION_TYPE_LABELS[type] || type;
const restrictionEndText = (restriction) => (restriction.endTime ? formatDateTime(restriction.endTime) || '—' : '永久（需管理员解除）');
const restrictionTip = (restriction) => `${restrictionLabel(restriction.type)}原因：${restriction.reason}；解除时间：${restrictionEndText(restriction)}`;
const openRestriction = (row) => {
  restrictionTarget.value = { userId: row.userId, userName: row.userName, nickName: row.nickName };
  restrictionOpen.value = true;
};
// 用户管理列表内直接解除生效中的处罚（权限 system:restriction:revoke），解除后刷新列表与徽标
const handleRevokeRestriction = async (row) => {
  const restriction = row.activeRestriction;
  if (!restriction) return;
  const label = restrictionLabel(restriction.type);
  let reason = '';
  try {
    const result = await ElMessageBox.prompt(
      `确认解除「${row.nickName || row.userName}」的${label}处罚吗？解除后相关权限立即恢复，并向用户发送解除通知。`,
      `解除${label}处罚`,
      {
        confirmButtonText: '确认解除',
        cancelButtonText: '取消',
        type: 'warning',
        inputPlaceholder: '解除原因（可选，会写入历史与用户通知）',
        inputValue: '',
        inputValidator: (value) => !value || value.length <= 255 || '解除原因不能超过 255 字'
      }
    );
    reason = (result.value || '').trim();
  } catch {
    return;
  }
  try {
    await revokeRestriction(restriction.id, reason || undefined);
    ElMessage.success('处罚已解除，解除通知已发送');
    user.getList();
  } catch {
    /* 业务失败由请求层统一提示，保留当前列表 */
  }
};
const sexLabel = (value) => sys_user_sex.value?.find((item) => item.value === value)?.label || '未知';
// 与 client 个人空间同款：性别以括号后缀跟在昵称旁，未设置时不展示
const sexSuffix = (value) => (value === undefined || value === null || value === '' ? '' : `（${sexLabel(value)}）`);
const sameCardText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
// 昵称已作卡片主标题：邮箱/登录账号与昵称或邮箱重复时不再单列（如邮箱注册用户的昵称就是邮箱）
const cardEmail = (row) => ((row.email || '').trim() && !sameCardText(row.email, row.nickName) ? row.email : '');
const cardAccount = (row) =>
  (row.userName || '').trim() && !sameCardText(row.userName, row.nickName) && !sameCardText(row.userName, row.email) ? row.userName : '';
// 生效中的处罚：整行浅红底提示，账号名单独标红加粗
const userRowClassName = ({ row }) => (row.activeRestriction ? 'is-restricted-user' : '');

// ==================== 表单引用 ====================
const userRef = ref(null);
const uploadRef = ref(null);
const queryRef = ref(null);

// 表单校验规则
const rules = {
  userName: [
    { required: true, message: '用户账号不能为空', trigger: 'blur' },
    { min: 2, max: 50, message: '用户账号长度必须介于 2 和 50 之间', trigger: 'blur' }
  ],
  nickName: [{ required: true, message: '用户昵称不能为空', trigger: 'blur' }],
  password: [
    { required: true, message: '用户密码不能为空', trigger: 'blur' },
    { min: 5, max: 20, message: '用户密码长度必须介于 5 和 20 之间', trigger: 'blur' }
  ],
  email: [{ type: 'email', message: '请输入正确的邮箱地址', trigger: ['blur', 'change'] }],
  phonenumber: [{ pattern: /^1[3|4|5|6|7|8|9][0-9]\d{8}$/, message: '请输入正确的手机号码', trigger: 'blur' }]
};

// ==================== 用户管理（CRUD 状态机） ====================
const user = useCrud({
  api: {
    // 列表查询注入日期范围参数
    list: (params) => listUser(addDateRange(params, dateRange.value)),
    // 新增/修改走 useCrud 通用提交（roleIds 已在 form 内，页面只覆写对话框打开逻辑取角色选项）
    add: addUser,
    update: updateUser,
    del: delUser
  },
  idKey: 'userId',
  name: '用户',
  query: { userName: undefined, status: undefined },
  form: {
    userId: undefined,
    userName: undefined,
    nickName: undefined,
    password: undefined,
    phonenumber: undefined,
    email: undefined,
    sex: undefined,
    status: '0',
    remark: undefined,
    roleIds: []
  },
  exportUrl: 'system/user/export',
  queryRef,
  formRef: userRef
});

// ==================== 页面特有状态 ====================
const dateRange = ref([]);
const initPassword = ref(undefined);
const roleOptions = ref([]);

// 列显隐信息
const columns = reactive([
  { key: 0, label: `用户编号`, visible: true },
  { key: 1, label: `用户账号`, visible: true },
  { key: 2, label: `用户昵称`, visible: true },
  { key: 3, label: `文章数`, visible: true },
  { key: 4, label: `粉丝量`, visible: true },
  { key: 5, label: `获赞`, visible: true },
  { key: 6, label: `阅读`, visible: true },
  { key: 7, label: `状态`, visible: true },
  { key: 8, label: `创建时间`, visible: true }
]);

// 用户导入参数
const upload = reactive({
  // 是否显示弹出层（用户导入）
  open: false,
  // 弹出层标题（用户导入）
  title: '',
  // 是否禁用上传
  isUploading: false,
  // 是否更新已经存在的用户数据
  updateSupport: 0,
  // 设置上传的请求头部
  headers: { Authorization: `Bearer ${getToken()}` },
  // 上传的地址
  url: `${import.meta.env.VITE_APP_BASE_API}system/user/importData`
});

// 导入结果显示
const importResultVisible = ref(false);
const importResult = reactive({
  success: 0,
  error: 0,
  total: 0,
  hasErrorRows: false,
  errorRowsText: '',
  isErrorRange: false,
  errorRangeText: '',
  errorCount: 0,
  hasErrorDetails: false,
  errorDetails: [],
  hasSuccessRows: false,
  successRowsText: '',
  hasMoreSuccessRows: false
});

// 授权角色抽屉
const authRoleOpen = ref(false);
const authRoleForm = reactive({
  userId: undefined,
  roleIds: []
});

// ==================== 查询与导出 ====================

// 重置按钮操作：在 useCrud 重置基础上额外清空日期范围
const baseResetQuery = user.resetQuery;
const resetQuery = () => {
  dateRange.value = [];
  baseResetQuery();
};

// ==================== 页面特有操作 ====================

// 点击状态标签处理：停用需填原因（展示在被停用用户的登录拦截提示中），启用直接确认
const handleStatusClick = async (row) => {
  const newStatus = row.status === '0' ? '1' : '0';
  const text = newStatus === '0' ? '启用' : '停用';

  try {
    let stopReason = '';
    if (newStatus === '1') {
      const { value } = await ElMessageBox.prompt(`确认停用「${row.userName}」并填写原因（将展示在该用户的登录提示中）`, '停用用户', {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning',
        inputPlaceholder: '如：发布违规内容',
        inputValue: '',
        inputValidator: (val) => !val || val.length <= 255 || '原因不能超过 255 字'
      });
      stopReason = (value || '').trim();
    } else {
      await ElMessageBox.confirm(`确认要启用「${row.userName}」用户吗？`, '提示', {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning'
      });
    }
    // 设置列表 loading 状态
    user.loading = true;
    // 调用接口更新状态
    await changeUserStatus(row.userId, newStatus, stopReason);
    // 更新本地数据
    row.status = newStatus;
    ElMessage.success(`${text}成功`);
  } catch (e) {
    if (e !== 'cancel') {
      console.error('状态修改失败:', e);
    }
    // 如果用户取消或失败，保持原状态不变
  } finally {
    // 恢复 loading 状态
    user.loading = false;
  }
};

// 跳转角色分配
const handleAuthRole = async (row) => {
  const userId = row.userId;
  try {
    const response = await getAuthRole(userId);
    authRoleForm.userId = userId;
    authRoleForm.roleIds = response.data.roleIds;
    roleOptions.value = response.data.roles;
    authRoleOpen.value = true;
  } catch (e) {
    console.error('获取授权角色失败:', e);
  }
};

// 提交授权角色
const submitAuthRoleForm = async () => {
  try {
    await updateAuthRole({
      userId: authRoleForm.userId,
      roleIds: authRoleForm.roleIds.join(',')
    });
    ElMessage.success('分配成功');
    authRoleOpen.value = false;
    user.getList();
  } catch (e) {
    console.error('分配角色失败:', e);
  }
};

// 取消授权角色
const cancelAuthRole = () => {
  authRoleOpen.value = false;
  authRoleForm.userId = undefined;
  authRoleForm.roleIds = [];
};

// 重置密码按钮操作
const handleResetPwd = async (row) => {
  try {
    const { value } = await ElMessageBox.prompt(`请输入"${row.userName}"的新密码`, '提示', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      closeOnClickModal: false,
      inputPattern: /^.{5,20}$/,
      inputErrorMessage: '用户密码长度必须介于 5 和 20 之间'
    });
    await resetUserPwd(row.userId, value);
    ElMessage.success(`修改成功，新密码是：${value}`);
  } catch (e) {
    if (e !== 'cancel') {
      console.error('重置密码失败:', e);
    }
  }
};

// ==================== 用户导入 ====================

// 导入按钮操作
const handleImport = () => {
  upload.title = '用户导入';
  upload.open = true;
};

// 下载模板操作
const downloadTemplate = () => {
  download('system/user/downloadTemplate', {}, `user_template_${new Date().getTime()}.xlsx`);
};

// 文件选择变化处理
const handleFileChange = (file, fileList) => {
  // 获取文件扩展名
  const fileExtension = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();

  // 允许的 Excel 文件扩展名
  const allowedExtensions = ['.xlsx', '.xls'];

  // 检查扩展名
  if (!allowedExtensions.includes(fileExtension)) {
    ElMessage.error('仅支持上传 Excel 文件 (.xlsx 或 .xls 格式)');
    // 清空已上传的文件列表
    uploadRef.value?.clearFiles();
    upload.file = null;
    return;
  }

  // 可选：进一步通过 MIME 类型验证
  const validMimeTypes = ['application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/excel'];

  if (file.raw && file.raw.type && !validMimeTypes.includes(file.raw.type)) {
    // 注意：某些浏览器可能无法正确识别 MIME 类型，所以这里只做警告不做强制拦截
    console.warn('文件 MIME 类型不推荐:', file.raw.type);
  }

  upload.file = file.raw;
};

// 文件上传成功处理
const handleFileSuccess = (response) => {
  upload.open = false;
  upload.isUploading = false;
  uploadRef.value.clearFiles();

  // 尝试从不同路径获取数据
  const importResultData = response.data || response.result || response;

  // 新接口格式：直接返回统计信息和行号
  if (importResultData && typeof importResultData === 'object') {
    // 适配实际的后端返回字段
    const { success, error, total, successRowNums, errorRowNums, details } = importResultData;

    // 设置统计信息
    importResult.success = success || 0;
    importResult.error = error || 0;
    importResult.total = total || 0;

    // 处理错误行号
    if (error > 0 && Array.isArray(errorRowNums) && errorRowNums.length > 0) {
      const uniqueErrorRows = [...new Set(errorRowNums)].sort((a, b) => a - b);
      importResult.hasErrorRows = true;
      importResult.errorCount = uniqueErrorRows.length;

      if (uniqueErrorRows.length > 5) {
        const startRow = uniqueErrorRows[0];
        const endRow = uniqueErrorRows[uniqueErrorRows.length - 1];
        importResult.isErrorRange = true;
        importResult.errorRangeText = `${startRow} ~ ${endRow}`;
      } else {
        importResult.isErrorRange = false;
        importResult.errorRowsText = uniqueErrorRows.join(', ');
      }

      // 处理详细错误信息
      if (details && details.errorData && details.errorData.length > 0) {
        importResult.hasErrorDetails = true;
        importResult.errorDetails = details.errorData;
      } else {
        importResult.hasErrorDetails = false;
        importResult.errorDetails = [];
      }
    } else {
      importResult.hasErrorRows = false;
      importResult.hasErrorDetails = false;
    }

    // 处理成功行号
    if (success > 0 && Array.isArray(successRowNums) && successRowNums.length > 0) {
      const uniqueSuccessRows = [...new Set(successRowNums)].sort((a, b) => a - b);
      if (uniqueSuccessRows.length <= 10) {
        importResult.hasSuccessRows = true;
        importResult.successRowsText = uniqueSuccessRows.join(', ');
        importResult.hasMoreSuccessRows = false;
      } else {
        importResult.hasSuccessRows = true;
        importResult.successRowsText = uniqueSuccessRows.slice(0, 10).join(', ');
        importResult.hasMoreSuccessRows = true;
      }
    } else {
      importResult.hasSuccessRows = false;
    }

    // 导入成功提示：全部成功或部分成功
    if (success > 0 && error === 0) {
      // 全部成功 - 隐藏错误详情和表单，直接刷新列表
      ElMessage.success(`导入成功，共导入 ${success} 条数据`);
      importResultVisible.value = false;
      user.getList();
      return;
    } else if (success > 0 && error > 0) {
      // 部分成功 - 显示详细结果
      ElMessage.warning(`导入完成，成功 ${success} 条，失败 ${error} 条`);
    }
  } else if (Array.isArray(importResultData)) {
    // 兼容旧接口格式：数组形式
    const failedRows = importResultData.filter((item) => item.fail === true || item.status === 'fail');
    if (failedRows.length > 0) {
      const rowNumbers = failedRows.map((item) => item.rowNum || item.row || item.index).filter((n) => n != null);
      if (rowNumbers.length > 0) {
        const uniqueRows = [...new Set(rowNumbers)].sort((a, b) => a - b);
        importResult.hasErrorRows = true;
        importResult.errorCount = uniqueRows.length;

        if (uniqueRows.length > 5) {
          const startRow = uniqueRows[0];
          const endRow = uniqueRows[uniqueRows.length - 1];
          importResult.isErrorRange = true;
          importResult.errorRangeText = `${startRow} ~ ${endRow}`;
        } else {
          importResult.isErrorRange = false;
          importResult.errorRowsText = uniqueRows.join(', ');
        }
      }
    }
  }

  // 显示导入结果对话框
  importResultVisible.value = true;
  user.getList();
};

// 提交上传文件
const submitFileForm = async () => {
  if (!upload.file) {
    ElMessage.warning('请选择文件');
    return;
  }

  const formData = new FormData();
  formData.append('file', upload.file);

  try {
    upload.isUploading = true;
    // 使用 URL 查询参数形式传递 updateSupport 参数
    const response = await importData(formData, {
      params: {
        updateSupport: upload.updateSupport ? 1 : 0
      }
    });
    handleFileSuccess(response);
  } catch (e) {
    upload.isUploading = false;
    if (e !== 'cancel') {
      console.error('导入失败:', e);
      // 即使报错也显示错误信息
      ElMessageBox.alert(`<div style='overflow: auto;overflow-x: hidden;max-height: 70vh;padding: 10px 20px 0;'>${e.message || '导入失败，请重试'}</div>`, '导入结果', {
        dangerouslyUseHTMLString: true
      });
    }
  }
};

// ==================== 新增/修改（需先取岗位/角色选项） ====================

// 新增按钮操作
const handleAdd = async () => {
  user.reset();
  try {
    const response = await getUser();
    roleOptions.value = response.data.roles;
    user.open = true;
    user.title = '添加用户';
    user.form.password = initPassword.value;
  } catch (e) {
    console.error('获取用户信息失败:', e);
  }
};

// 修改按钮操作
const handleUpdate = async (row) => {
  const userId = row.userId || user.ids;
  try {
    // 获取用户详情（包含 roles）
    const userResponse = await getUser(userId);

    // 适配后端返回的数据结构（多包了一层 data）
    const res = userResponse.data?.data;

    // 从 res 中提取用户信息、角色列表
    const userData = res.data || res; // 用户信息可能在 data 字段或直接在根节点
    const rolesData = userResponse.data.roles || []; // 角色列表
    const roleIds = userResponse.data.roleIds || []; // 已选角色 ID

    // 使用 JSON 序列化进行深拷贝，避免引用问题
    user.form = {
      userId: userData.userId,
      userName: userData.userName,
      nickName: userData.nickName,
      password: '',
      phonenumber: userData.phonenumber,
      email: userData.email,
      sex: userData.sex,
      status: userData.status,
      remark: userData.remark,
      roleIds: roleIds.length > 0 ? structuredClone(roleIds) : []
    };

    // 更新角色下拉选项
    roleOptions.value = rolesData.length > 0 ? rolesData : [];

    user.open = true;
    user.title = '修改用户';
    // 等待 DOM 更新后清除验证信息
    nextTick(() => {
      userRef.value?.clearValidate();
    });
  } catch (e) {
    console.error('获取用户信息失败:', e);
  }
};

// ==================== 初始化加载 ====================
user.getList();
</script>

<style lang="scss" scoped>
.user-account-trigger {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: middle;
  cursor: help;
  border-bottom: 1px dashed var(--el-border-color);

  &:hover {
    color: var(--el-color-primary);
    border-bottom-color: currentColor;
  }

  &.is-restricted {
    color: var(--el-color-danger);
    font-weight: 600;
    border-bottom-color: currentColor;
  }
}

// 用户账号悬浮资料卡：头像 / 昵称 / 邮箱 / 签名 + 私密资料汇总（弹层 teleport 到 body，样式随插槽内容走 scoped）
.user-card {
  color: var(--el-text-color-primary);
  font-size: 13px;
  line-height: 1.6;
  text-align: left;
}

.user-card__head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.user-card__ident {
  flex: 1;
  min-width: 0;
}

.user-card__name-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.user-card__nick {
  min-width: 0;
  overflow: hidden;
  color: var(--el-text-color-primary);
  font-size: 15px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-card__sex {
  flex-shrink: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  font-weight: 400;
}

.user-card__email-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  margin-top: 2px;
  min-width: 0;
}

.user-card__email {
  min-width: 0;
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-card__nick.is-restricted,
.user-card__email.is-restricted {
  color: var(--el-color-danger);
}

.user-card__tag {
  flex-shrink: 0;
}

.user-card__signature {
  margin: 10px 0 0;
  padding: 7px 10px;
  border-left: 2px solid var(--el-color-primary-light-5);
  border-radius: 0 4px 4px 0;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.user-card__grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px 14px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.user-card__item {
  display: flex;
  gap: 8px;
  min-width: 0;
  font-size: 12px;
  line-height: 1.55;

  span:first-child {
    flex: 0 0 4em;
    white-space: nowrap;
    color: var(--el-text-color-secondary);
  }

  span:last-child {
    min-width: 0;
    color: var(--el-text-color-regular);
    overflow-wrap: anywhere;
  }

  &--wide {
    grid-column: 1 / -1;
  }

  &.is-danger span:last-child {
    color: var(--el-color-danger);
  }
}

// 生效中的发言处罚行：整行标红提示，账号名已在上方单独强调
:deep(.el-table__body tr.el-table__row.is-restricted-user > td.el-table__cell) {
  background-color: var(--el-color-danger-light-9);
  color: var(--el-color-danger-dark-2);
}

:deep(.el-table__body tr.el-table__row.is-restricted-user:hover > td.el-table__cell) {
  background-color: var(--el-color-danger-light-8);
}

.user-status-cell {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px 6px;
}

.import-result {
  .result-summary {
    padding-bottom: 15px;
    border-bottom: 2px solid #eee;
    margin-bottom: 15px;
  }

  .result-section {
    padding: 12px 0;
    border-bottom: 1px solid #eee;

    &:last-child {
      border-bottom: none;
    }
  }
}
</style>
