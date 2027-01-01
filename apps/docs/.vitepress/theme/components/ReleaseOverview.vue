<template>
  <div class="release-table" role="table" aria-label="版本一览">
    <div class="rt-head" role="row">
      <span class="rt-arrow-col"></span>
      <span class="rt-version">版本</span>
      <span class="rt-date">发布日期</span>
      <span class="rt-subject">版本主题</span>
      <span class="rt-tags">Git 标签</span>
    </div>

    <template v-for="r in releases" :key="r.version">
      <!-- 中版本行：有 patch 才可展开（Element 展开行） -->
      <div
        class="rt-row"
        :class="{ 'is-expandable': r.patches.length > 0, 'is-open': isOpen(r.version) }"
        :role="r.patches.length > 0 ? 'button' : undefined"
        :aria-expanded="r.patches.length > 0 ? isOpen(r.version) : undefined"
        :tabindex="r.patches.length > 0 ? 0 : undefined"
        @click="toggle(r)"
        @keydown.enter="toggle(r)"
      >
        <span class="rt-arrow-col">
          <i v-if="r.patches.length > 0" class="rt-chevron" :class="{ open: isOpen(r.version) }"></i>
        </span>
        <span class="rt-version"><a :href="'#' + r.anchor" @click.stop>{{ r.version }}</a></span>
        <span class="rt-date">{{ r.date }}</span>
        <span class="rt-subject">{{ r.subject }}</span>
        <span class="rt-tags"><code>{{ latestTag(r) }}</code></span>
      </div>

      <!-- 展开面板：小版本行 -->
      <div v-if="r.patches.length > 0 && isOpen(r.version)" class="rt-panel">
        <div v-for="p in r.patches" :key="p.version" class="rt-row rt-patch">
          <span class="rt-arrow-col"></span>
          <span class="rt-version"><a :href="'#' + p.anchor" @click.stop>{{ p.version }}</a></span>
          <span class="rt-date">{{ p.date }}</span>
          <span class="rt-subject">{{ p.subject }}</span>
          <span class="rt-tags"><code>{{ p.version }}</code></span>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { reactive } from 'vue'

// 版本一览数据源（发版时在数组顶部维护：minor 加条目、patch 塞进所属 minor 的 patches，
// 操作清单见 /development-tips/release-notes）。anchor 为「版本详情」折叠组的锚点（. → -），
// 点版本号直达详情并自动展开分组（Layout.vue hashchange 监听）
interface Patch {
  version: string
  date: string
  subject: string
  anchor: string
}
interface Release {
  version: string
  date: string
  subject: string
  anchor: string
  patches: Patch[]
}

const releases: Release[] = [
  {
    version: 'v1.26.0',
    date: '2027-01-02',
    subject: '游戏资料同步按月轮转与 DLsite 来源：自动同步改为按月窗口每月校对一轮，统一按游戏分发 Steam / DLsite 资料源；游戏新增 DLsite 编号字段并支持管理端从商店链接自动识别，资料同步界面与任务文案同步更新',
    anchor: 'v1-26-0',
    patches: []
  },
  {
    version: 'v1.25.0',
    date: '2027-01-01',
    subject: 'Steam 游戏资料同步与定时任务体验：支持按 Steam AppID 抓取五语言资料、空值自动补齐与字段冲突采用/忽略，游戏管理接入单条同步与资料同步抽屉，默认启用每 10 分钟轮转同步任务；定时任务页重做列表与右侧日志抽屉，补充最近执行与调度状态说明',
    anchor: 'v1-25-0',
    patches: [
      {
        version: 'v1.25.1',
        date: '2027-01-01',
        subject: '游戏资料同步抽屉视觉打磨：统一白底与详情抽屉风格，移除顶部统计概览卡、数量提示改为页签数字角标，刷新按钮移至底部主操作位，同步策略卡片精简为一行说明',
        anchor: 'v1-25-1'
      },
      {
        version: 'v1.25.2',
        date: '2027-01-01',
        subject: '游戏模块代码精简重构：抽出冲突长文本单元格子组件、收敛图标样式与列表角标状态，去重服务端游戏资料补齐与冲突处理逻辑，行为不变',
        anchor: 'v1-25-2'
      }
    ]
  },
  {
    version: 'v1.24.0',
    date: '2026-12-31',
    subject: '游戏多平台商店链接与表单体验：商店链接改为多平台列表维护并同步前台详情与悬浮资料卡；游戏别名五语言拆列、容量单位字典化（新增「游戏管理」字典分类）；游戏编辑抽屉分组重排、图标仅展示本体与悬停更换、修复编辑回填与清空保存',
    anchor: 'v1-24-0',
    patches: []
  },
  {
    version: 'v1.23.0',
    date: '2026-12-30',
    subject: '游戏资料协作与多语言简介：游戏库新增图标、Steam AppID 与资料推送比对接口（按 Steam AppID 或名称对齐并补齐空字段，未收录 Steam 游戏自动入库）；管理端游戏列表多条件筛选、悬浮资料卡与图标展示；游戏简介拆分为简中/繁中/英/日/韩五语言列，推送自动识别主语言，游客接口支持 lang 解析回退',
    anchor: 'v1-23-0',
    patches: []
  },
  {
    version: 'v1.22.0',
    date: '2026-12-29',
    subject: '游戏库模块：管理端维护全局游戏目录（封面/别名/平台/发售日期/商店链接），文章可关联游戏；管理端游戏管理页与编辑器/列表/抽屉关联筛选，前台游戏详情页与文章详情游戏徽标、发布弹窗关联入口；同批移除管理端编辑器无效定时选择器',
    anchor: 'v1-22-0',
    patches: [
      {
        version: 'v1.22.1',
        date: '2026-12-29',
        subject: '游戏资料卡扩充与字典化：post_game 补齐译名/类型/年龄判定/语言/容量/版本号等列，类型/发售平台/年龄/语言接入 4 组公开字典；管理端表单分组字典选择；前台详情信息卡紧凑网格、彩色年龄文字、标题旁版本小标与平台官网跳转',
        anchor: 'v1-22-1'
      }
    ]
  },
  {
    version: 'v1.21.0',
    date: '2026-12-21',
    subject: '文章定时发布（先审后时）：会员首发文章提交审核可选 8 小时后至 7 天内定时发布，过审未到点由后台任务到点公开；同批完成站内日期时间选择器、创作者中心「待发布」管理与提示、管理端定时时间展示 / 审核语义 / 发布时间范围搜索，并修复到期积压饥饿、定时中来源锁定与时区校验',
    anchor: 'v1-21-0',
    patches: [
      {
        version: 'v1.21.1',
        date: '2026-12-21',
        subject: '体验打磨与系统通知修复：个人空间私密标签仅锁图标；系统通知标题改由服务端保留完整文章名、前端14px自然换行与窄屏消息时间换行、每页10→20条；含 sys_notice.notice_title 扩至 varchar(128) 及历史标题回填',
        anchor: 'v1-21-1'
      },
      {
        version: 'v1.21.2',
        date: '2026-12-23',
        subject: '右下角辅助按钮列收束与本地工程化：明暗切换、回顶部统一迁入右下角悬浮列（意见反馈 → 明暗切换 → 回顶部）；pnpm dev 自动加载根 .env 并固定端口，新增 local-dev / commit skill 与提交信息 Git hook 校验',
        anchor: 'v1-21-2'
      },
      {
        version: 'v1.21.3',
        date: '2026-12-23',
        subject: '构建兼容修复：根 prepare 改为 Node 容错执行，无 git 的 Docker 镜像构建环境不再失败（本地 clone 仍自动启用 commit-msg hook）',
        anchor: 'v1-21-3'
      }
    ]
  },
  {
    version: 'v1.20.0',
    date: '2026-12-19',
    subject: '个人空间隐私设置与访客视角预览：收藏集/关注/粉丝/点赞可按模块设为仅自己可见，服务端全链路可见性校验与通知/收藏投影过滤；同批文章删除仅限草稿、封面上传与反馈截图支持拖拽、个人空间资料卡签名优先与紧凑化',
    anchor: 'v1-20-0',
    patches: [
      {
        version: 'v1.20.1',
        date: '2026-12-20',
        subject: '插眼审查问题集中修复：因举报下架文章不再借审核重新上线、并发授予处罚与 AI 配置切换加锁、AI 测试连接密钥与地址同源、文章更新与审核通过带状态条件、引用式图片计数；双端提交类按钮统一接入提交锁、编辑页审核中锁定',
        anchor: 'v1-20-1'
      },
      {
        version: 'v1.20.2',
        date: '2026-12-20',
        subject: '管理端弹窗统一整理：移除用户管理显隐列开关与 RightToolbar、弹窗关闭按钮与标题对齐、处罚 / 审核确认弹窗收回标准外壳、全部弹窗统一走 AppDialog 入口并禁用点遮罩关闭、底部按钮统一为「取消、确定」',
        anchor: 'v1-20-2'
      }
    ]
  },
  {
    version: 'v1.19.0',
    date: '2026-12-16',
    subject: '用户禁评 / 禁言处罚系统：独立处罚入口、两档发言处罚、举报处理联动、服务端强制校验与原因必达通知；同批统一文章预览体验、审核中支持预览提交快照，并精简客户端预览逻辑',
    anchor: 'v1-19-0',
    patches: [
      {
        version: 'v1.19.1',
        date: '2026-12-17',
        subject: '用户管理与处罚列表体验补充：精简处罚弹窗并展示目标账号、用户列表关键数据/行内解除处罚/通用 UserHoverCard 资料卡、处罚列表资料卡接入与行高对齐',
        anchor: 'v1-19-1'
      },
      {
        version: 'v1.19.2',
        date: '2026-12-18',
        subject: '用户处罚与列表筛选体验打磨：重设计处罚弹窗与结构化二次确认、处罚入口收敛到用户管理、公共 FilterBar 筛选外壳落地用户处罚列表（keyword 合并搜索、去刷新工具条）',
        anchor: 'v1-19-2'
      },
      {
        version: 'v1.19.3',
        date: '2026-12-18',
        subject: '管理端列表筛选区统一 FilterBar 外壳：全量管理端列表页接入主筛选 + 更多筛选折叠与生效条件计数，移除列表下方刷新/搜索开关（用户管理保留显隐列），修复参数配置创建时间筛选',
        anchor: 'v1-19-3'
      },
      {
        version: 'v1.19.4',
        date: '2026-12-18',
        subject: '文章审核抽屉体验打磨与批注定位高亮：AI 审核意见面板与流程条展示优化、右栏重构为审核处理 + 只读审核记录时间线、记录卡片窄栏错位修正；编辑器预览定位批注时对应批注卡片闪烁两下高亮',
        anchor: 'v1-19-4'
      }
    ]
  },
  {
    version: 'v1.18.0',
    date: '2026-12-16',
    subject: '审核批注与审核界面升级：AI 审核意见居中工作台、逐条批注处理/落库与驳回后作者只读查看、确认弹窗与审核记录卡片重设计、审核流程图原生 SVG 去 G6；含 post_article_audit.review_annotations 增量列',
    anchor: 'v1-18-0',
    patches: [
      {
        version: 'v1.18.1',
        date: '2026-12-16',
        subject: '工程化清理：admin 移除重复的 Vue 运行时导入，时间格式化统一复用共享 formatDateTime（删除本地 formatTime 等 helper）',
        anchor: 'v1-18-1'
      }
    ]
  },
  {
    version: 'v1.17.0',
    date: '2026-12-13',
    subject: '文章审核：会员发文改人工审核（提交/撤回/审核状态与通知）、admin 审核队列与流程图抽屉、可选的 AI 文本辅助审核、审核规则版本页与批测试跑、含图片记录人工确认兜底；含两张新表、三组字典与七项 AI_AUDIT_* 配置',
    anchor: 'v1-17-0',
    patches: [
      {
        version: 'v1.17.1',
        date: '2026-12-13',
        subject: '接口文档静态页烤进 admin 镜像，修复发布镜像 /docs 与 /swagger-ui/ 404',
        anchor: 'v1-17-1'
      },
      {
        version: 'v1.17.2',
        date: '2026-12-13',
        subject: 'AI 接入改为管理端多 key 配置表格（行内启用/停用、掩码展示、每行独立高级设置，同一时间一行使用中）；审核规则页面板撑满视口高度',
        anchor: 'v1-17-2'
      }
    ]
  },
  {
    version: 'v1.16.0',
    date: '2026-12-13',
    subject: '评论点赞：评论区点赞按钮与「收到的评论赞」通知子栏；管理端点赞管理并入评论赞（类型列与筛选、关键字搜索、按类型分流删除，去掉独立评论点赞页）；点赞数读时 COUNT（新表 post_comment_like），无菜单/权限变更',
    anchor: 'v1-16-0',
    patches: []
  },
  {
    version: 'v1.15.0',
    date: '2026-12-12',
    subject: 'client 收尾：真实站务邮箱、登录弹窗与重置页交互、编辑器草稿/发布弹窗与会话过期处理、窄屏顶栏/设置页/空间页适配、不存在页面按 404 响应、SEO 元信息补全（canonical/og:url/og:image）；server 通知按最新在前、文章列表翻页补 id 次级排序键；博客入口 nginx 透传外层协议头',
    anchor: 'v1-15-0',
    patches: []
  },
  {
    version: 'v1.14.0',
    date: '2026-12-09',
    subject: '密码重置改为邮箱一次性链接：server 三个免登录接口 + Redis 一次性令牌（30 分钟）+ 防枚举/限流/重置即下线全部会话；client 设置页发送重置邮件并新增 /reset-password 页面',
    anchor: 'v1-14-0',
    patches: [
      { version: 'v1.14.1', date: '2026-12-09', subject: '密码重置安全加固：链接改 #token + POST verify、异常/操作/nginx 日志脱敏、忘记密码/注册验证码防枚举、令牌按用户索引、发信 3 次退避重试', anchor: 'v1-14-1' },
      { version: 'v1.14.2', date: '2026-12-09', subject: '邮箱归一化与唯一约束：注册/发码/忘记密码/后台创建编辑/Excel 导入统一 trim+lowercase 查重，email 可空存 NULL + 全新库内置 uniq_user_email 唯一索引（删档内测，无存量迁移）', anchor: 'v1-14-2' },
      { version: 'v1.14.3', date: '2026-12-09', subject: 'Redis 凭证加固：重置令牌/邮箱验证码只存 SHA-256、撤销索引同步哈希；Redis requirepass + compose 必填 REDIS_PASSWORD（本地默认 redis123）', anchor: 'v1-14-3' },
      { version: 'v1.14.4', date: '2026-12-09', subject: '项目文档菜单地址修复：种子改为相对路径 /manual/，由 CLIENT_BASE_URL 补全站点地址，不再指向 localhost 或打开空白页', anchor: 'v1-14-4' },
      { version: 'v1.14.5', date: '2026-12-09', subject: '部署脚本自动初始化 REDIS_PASSWORD：缺失/空值生成随机密码写入 .env（幂等、不覆盖已有值、日志不打印），compose fail-fast 不变', anchor: 'v1-14-5' },
      { version: 'v1.14.6', date: '2026-12-09', subject: '账号邮箱闭环：删除用户释放邮箱、图形验证码注册补存邮箱、移除公开的 register/check 枚举接口；旧项目卷迁移脚本随本版正式发布', anchor: 'v1-14-6' },
      { version: 'v1.14.7', date: '2026-12-09', subject: '部署脚本加固：先拉镜像再迁移、迁移前确保辅助镜像、项目名对齐 COMPOSE_PROJECT_NAME、示例 redis123 轮换随机密码；后台创建用户校验邮箱格式、设置页邮箱不再回显用户名', anchor: 'v1-14-7' },
      { version: 'v1.14.8', date: '2026-12-09', subject: '账号身份收尾：登录名与邮箱绑定的账号拒绝改名、已注册邮箱申请注册验证码改发「账号已存在」提醒（防枚举不变）；发布说明补两条存量数据可选 SQL', anchor: 'v1-14-8' },
      { version: 'v1.14.9', date: '2026-12-09', subject: '密码重置与审计收尾：verify 加 IP 频控、发信重试失败不误删新请求冷却、操作日志响应体脱敏', anchor: 'v1-14-9' },
      { version: 'v1.14.10', date: '2026-12-09', subject: '部署脚本瘦身：移除 v1.12 旧项目卷迁移与 .env 旧值更正，只保留补 Redis 密码 → 拉镜像 → 起栈（测试阶段数据可重置）', anchor: 'v1-14-10' },
      { version: 'v1.14.11', date: '2026-12-09', subject: '部署与本地工具收尾：博客 Referrer-Policy 放宽为浏览器默认、update.sh 更新后 reload nginx 让挂载配置生效、e2e 冒烟从 .env 读 Redis 密码', anchor: 'v1-14-11' },
      { version: 'v1.14.12', date: '2026-12-12', subject: '删除账号后同邮箱可重新注册：软删除同时释放 user_name 与 email 唯一索引（前台账号即邮箱），发布说明补存量清理 SQL', anchor: 'v1-14-12' },
      { version: 'v1.14.13', date: '2026-12-12', subject: '重置页交互打磨：密码规则拆两行；登录弹窗「忘记密码」把已填邮箱带到重置页并预填，未填/格式不对先就地提示', anchor: 'v1-14-13' }
    ]
  },
  {
    version: 'v1.13.0',
    date: '2026-12-09',
    subject: '邮箱创建后不可修改：server 三条更新路径剥离 email（个人资料/管理端/Excel 导入）+ admin/client 表单只读展示',
    anchor: 'v1-13-0',
    patches: []
  },
  {
    version: 'v1.12.0',
    date: '2026-12-06',
    subject: '通知模块整体打磨：三列表行骨架统一、系统通知标题搜索、评论点击直达评论区定位、CommonPanelCard 公共卡片、滚动条槽位常驻',
    anchor: 'v1-12-0',
    patches: [
      { version: 'v1.12.1', date: '2026-12-06', subject: '拼写对齐：nest-acticle → nest-article 全仓更名（包名/镜像前缀/compose 项目名/文档），存量部署需迁移数据卷', anchor: 'v1-12-1' },
      { version: 'v1.12.2', date: '2026-12-06', subject: '阅读去重改登录身份双维度（uid/IP）+ server 归属地迁移原生 fetch 摘除 axios（含 3s 超时）+ docs 新增计数口径约定', anchor: 'v1-12-2' },
      { version: 'v1.12.3', date: '2026-12-06', subject: 'admin HTTP 层 axios → ofetch 与 client 同底层（retry:0/导出面不变）+ CI 自动导入声明漂移修复', anchor: 'v1-12-3' },
      { version: 'v1.12.4', date: '2026-12-07', subject: '双端 HTTP 契约统一（ApiError/classifyHttpError/超时下沉 shared）+ 修复 ofetch 迁移遗留两个线上回归（非 GET params 丢失、防重复提交去重键失效）', anchor: 'v1-12-4' },
      { version: 'v1.12.5', date: '2026-12-07', subject: 'client composables 按领域分五组（common/auth/content/social/user）+ nuxt.config 补 imports.dirs + admin auto-import 补子目录 glob', anchor: 'v1-12-5' }
    ]
  },
  {
    version: 'v1.11.0',
    date: '2026-12-04',
    subject: '更新通知合并订阅与关注：按文章去重、标题/作者搜索、行内简介与吸底分页',
    anchor: 'v1-11-0',
    patches: [
      { version: 'v1.11.1', date: '2026-12-04', subject: '订阅回显修复：空间页我订阅的合并展示订阅专栏、订阅态按登录者计算、下拉与搜索框等高', anchor: 'v1-11-1' },
      { version: 'v1.11.2', date: '2026-12-05', subject: '订阅列表修复与专栏「本人」标：访客退订不再误改主人列表、收藏集/专栏 tab 计数与加载、小标签收口通用组件', anchor: 'v1-11-2' },
      { version: 'v1.11.3', date: '2026-12-05', subject: '登录提交反馈：后台登录点击即 loading 并保持到跳转结束、前台提交显示「登录中…/注册中…」、失败后可立即重试、提交锁收口共享 composable', anchor: 'v1-11-3' },
      { version: 'v1.11.4', date: '2026-12-06', subject: '编辑角色与监控越权修复：audit-bot 审核机器人账号顶替 ry、编辑可改/上下架他人内容（删除与举报仍仅管理员）、监控模块 11 个接口补权限校验', anchor: 'v1-11-4' },
      { version: 'v1.11.5', date: '2026-12-06', subject: '正文表格自适应：列宽由内容决定不压缩换行、放得下撑满正文、放不下容器内横向滚动，表头与内容左对齐', anchor: 'v1-11-5' },
      { version: 'v1.11.6', date: '2026-12-06', subject: '文档站打磨：版本一览标签列只显系列最新 tag、版本详情列表符号与标题左边线对齐', anchor: 'v1-11-6' }
    ]
  },
  {
    version: 'v1.10.0',
    date: '2026-12-02',
    subject: '专栏订阅与浏览优化：订阅/更新通知、管理文章、文章搜索排序与最新/订阅双 tab',
    anchor: 'v1-10-0',
    patches: [
      { version: 'v1.10.1', date: '2026-12-02', subject: '客户端体验：下拉交互统一、6px 圆角与阅读页目录优化', anchor: 'v1-10-1' },
      { version: 'v1.10.2', date: '2026-12-02', subject: '新建专栏必填校验：红色星标与 toast 提示统一', anchor: 'v1-10-2' },
      { version: 'v1.10.3', date: '2026-12-03', subject: '客户端闭环复审修复：裁剪取消 P0、换号串数据隔离、移动端互动底栏化与边界清理', anchor: 'v1-10-3' }
    ]
  },
  {
    version: 'v1.9.0',
    date: '2026-12-01',
    subject: '创作中心关注与粉丝管理：粉丝/关注双 tab、互关统计与行内回关',
    anchor: 'v1-9-0',
    patches: []
  },
  {
    version: 'v1.8.0',
    date: '2026-11-30',
    subject: '1.8 对齐版：文档与代码对齐、死资产清理、站点信息收敛',
    anchor: 'v1-8-0',
    patches: [
      { version: 'v1.8.1', date: '2026-11-30', subject: '安全与正确性修复包：专栏权限收回、管理端草稿、窄屏站点入口', anchor: 'v1-8-1' },
      { version: 'v1.8.2', date: '2026-11-30', subject: 'CI 收尾：声明入库、漂移守卫与鉴权 api TS 化', anchor: 'v1-8-2' },
      { version: 'v1.8.3', date: '2026-11-30', subject: '上传存储统一：compose 改 bind mount', anchor: 'v1-8-3' }
    ]
  },
  {
    version: 'v1.7.0',
    date: '2026-11-29',
    subject: 'API 文档链路修复、「项目文档」菜单与文档站改版',
    anchor: 'v1-7-0',
    patches: [
      { version: 'v1.7.1', date: '2026-11-29', subject: '页脚移除与反馈链路打磨', anchor: 'v1-7-1' },
      { version: 'v1.7.2', date: '2026-11-29', subject: '图片上传链路收敛与两端对齐', anchor: 'v1-7-2' },
      { version: 'v1.7.3', date: '2026-11-29', subject: '校验工具收敛与死代码清理', anchor: 'v1-7-3' },
      { version: 'v1.7.4', date: '2026-11-30', subject: '权限修复与 admin 类型清欠', anchor: 'v1-7-4' }
    ]
  },
  {
    version: 'v1.6.0',
    date: '2026-11-28',
    subject: '管理端首页改工作区：统一待办收件箱 + 逐条已读/未读',
    anchor: 'v1-6-0',
    patches: [{ version: 'v1.6.1', date: '2026-11-29', subject: '管理列表未读接入', anchor: 'v1-6-1' }]
  },
  { version: 'v1.5.0', date: '2026-11-28', subject: '用户反馈模块 v1：提交/截图附件/详情抽屉/定向通知', anchor: 'v1-5-0', patches: [] },
  {
    version: 'v1.4.0',
    date: '2026-11-27',
    subject: '用户举报模块全链路、停用原因与登录拦截',
    anchor: 'v1-4-0',
    patches: [
      { version: 'v1.4.1', date: '2026-11-28', subject: '关注 feed 与字典模块化', anchor: 'v1-4-1' },
      { version: 'v1.4.2', date: '2026-11-28', subject: '安全修复包', anchor: 'v1-4-2' },
      { version: 'v1.4.3', date: '2026-11-28', subject: '发版 skill', anchor: 'v1-4-3' }
    ]
  },
  { version: 'v1.3.0', date: '2026-11-25', subject: '关注模块全链路、文档站进容器栈、水位毫秒化', anchor: 'v1-3-0', patches: [] },
  {
    version: 'v1.2.0',
    date: '2026-11-17',
    subject: '文件管理功能、上传与安全加固、CI 质检门禁',
    anchor: 'v1-2-0',
    patches: [{ version: 'v1.2.1', date: '2026-11-23', subject: '收藏集标签字典化', anchor: 'v1-2-1' }]
  },
  { version: 'v1.1.0', date: '2026-11-15', subject: '注册体系、安全加固与前端工程化', anchor: 'v1-1-0', patches: [] },
  {
    version: 'v1.0.0',
    date: '2026-10-25',
    subject: '首个部署版本：字典本地缓存与版本校验',
    anchor: 'v1-0-0',
    patches: [{ version: 'v1.0.1', date: '2026-10-25', subject: '文档站接入前端', anchor: 'v1-0-1' }]
  }
]

const expanded = reactive(new Set<string>())

const isOpen = (version: string) => expanded.has(version)

const toggle = (r: Release) => {
  if (r.patches.length === 0) return
  if (expanded.has(r.version)) {
    expanded.delete(r.version)
  } else {
    expanded.add(r.version)
  }
}

// Git 标签格：只显示系列内最新一个 tag（有 patch 取末个 patch 的 tag，无 patch 即 minor 自身）——
// 发版是严格流程，看最新 tag 即知系列改到哪，也不占列宽；不再铺 vX.Y.0~vX.Y.n 区间（2026-12-06 用户要求）
const latestTag = (r: Release) => (r.patches.length > 0 ? r.patches[r.patches.length - 1].version : r.version)
</script>

<style lang="scss" scoped>
/* Element 表格风格：表头浅底、行 hover、展开面板缩进浅底；颜色全走 VP 变量随明暗主题 */
.release-table {
  margin: 16px 0;
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  overflow-x: auto;
}

.rt-head,
.rt-row {
  display: grid;
  /* 标签列 minmax(96px, auto)：只显系列最新一个 tag（2026-12-06 起），窄屏也不折行 */
  grid-template-columns: 32px 84px 104px minmax(0, 1fr) minmax(96px, auto);
  align-items: center;
  gap: 8px;
  padding: 10px 16px 10px 6px;
  /* 极窄屏兜底：再窄就横向滚动 */
  min-width: 520px;
}

.rt-head {
  background-color: var(--vp-c-bg-soft);
  border-bottom: 1px solid var(--vp-c-divider);
  font-size: 13px;
  font-weight: 600;
  color: var(--vp-c-text-2);
}

.rt-row {
  border-bottom: 1px solid var(--vp-c-divider);
  font-size: 14px;
  color: var(--vp-c-text-1);
  transition: background-color 0.2s;
}

/* 中版本行整体是展开触发器 */
.rt-row.is-expandable {
  cursor: pointer;
  user-select: none;

  &:hover {
    background-color: var(--vp-c-bg-soft);
  }
}

.rt-row.is-open {
  border-bottom-color: transparent;
}

.rt-arrow-col {
  display: flex;
  justify-content: center;
}

/* 行首角标：与「版本详情」折叠组同款（右→下） */
.rt-chevron {
  width: 6px;
  height: 6px;
  border-right: 1.5px solid var(--vp-c-text-3);
  border-bottom: 1.5px solid var(--vp-c-text-3);
  transform: rotate(-45deg);
  transition: transform 0.2s;
}

.rt-chevron.open {
  transform: rotate(45deg);
}

.rt-version {
  font-weight: 600;
  white-space: nowrap;

  a {
    color: var(--vp-c-brand-1);
    text-decoration: none;
  }
}

.rt-date {
  white-space: nowrap;
  color: var(--vp-c-text-2);
}

.rt-subject {
  line-height: 1.6;
}

.rt-tags {
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: 6px;

  code {
    font-size: 12px;
    padding: 1px 6px;
    border-radius: 4px;
    background-color: var(--vp-c-bg-soft);
    border: 1px solid var(--vp-c-divider);
    color: var(--vp-c-text-2);
  }
}

/* 展开面板：浅底缩进，小版本行复用同款网格对齐列 */
.rt-panel {
  background-color: var(--vp-c-bg-soft);
  border-bottom: 1px solid var(--vp-c-divider);
  padding: 4px 0;
}

.rt-row.rt-patch {
  border-bottom: none;
  font-size: 13px;
  color: var(--vp-c-text-2);
  padding-top: 6px;
  padding-bottom: 6px;
}
</style>
