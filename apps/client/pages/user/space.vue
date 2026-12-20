<!-- 个人空间页：带 ?id= 看他人空间（公开资料接口取昵称/头像+文章统计+点赞栏，零文章用户同样能解析出资料），否则自己的空间（完整账号信息+编辑资料+访客视角预览入口）；各 tab 按空间主人的服务端隐私设置过滤（文章/专栏始终公开，收藏集/关注/粉丝/点赞可设为仅自己可见），隐藏的 tab 不渲染也不请求；本人空间正常视图保留全部 tab 并给隐藏项加「仅自己可见」标记，访客视角预览下按访客规则隐藏 tab 并显示提示条；文章 tab 标题搜索+时间正/倒序（400ms 防抖），专栏 tab 我创建的/我订阅的子栏复用 ColumnCard，点赞 tab 展示空间主人点赞过的文章（公开），关注/粉丝 tab 展示空间主人的关注与粉丝列表（公开，条目带访问者视角三态关注按钮）；各列表接口失败显示失败态与重试，不伪装成「还没有」 -->
<template>
  <div class="space-page">
    <!-- 无效 ?id= 或公开资料查无此人：游客与登录用户统一显示占位态，不静默回落自己空间也不展示「用户 null」 -->
    <div v-if="userNotFound" class="feed-panel">
      <CommonEmptyState text="用户不存在" />
    </div>

    <template v-else>
    <!-- 资料卡：自己的空间展示完整字段，他人空间只展示公开信息 -->
    <div class="feed-panel profile-panel">
      <div class="profile-head">
        <span class="avatar-static">
          <img v-if="avatarUrl" class="avatar" :src="avatarUrl" alt="头像" />
          <span v-else class="avatar avatar-fallback">{{ avatarFallback }}</span>
        </span>

        <div class="profile-info">
          <h2 class="profile-name">
            {{ profileName }}
            <span v-if="sexTag" class="sex-suffix">（{{ sexTag }}）</span>
            <!-- 账号被举报处置停用：昵称右侧对外可见的状态标识，内容仍可浏览 -->
            <span v-if="spaceStopped" class="profile-stopped">该用户已被停用</span>
          </h2>
          <!-- 公开资料视图（他人空间或本人访客视角预览）：个性签名有内容时只展示签名 -->
          <p v-if="!ownerView && publicSignature" class="profile-signature">{{ publicSignature }}</p>
          <!-- 没设置个性签名时才用公开统计兜底；首次成功加载前不渲染，加载失败时不显示误导性的 0 -->
          <div v-else-if="showPublicStats" class="profile-stats">
            <span class="stat"><b>{{ spaceStats?.total ?? 0 }}</b> 文章</span>
            <span class="stat"><b>{{ spaceStats?.reads ?? 0 }}</b> 阅读</span>
            <span class="stat"><b>{{ spaceStats?.likes ?? 0 }}</b> 获赞</span>
          </div>
          <!-- 仅自己可见的账号信息（访客视角预览时隐藏）；性别并入昵称行，昵称与名称重复不再展示；自己的文章数据未来走专门的个人数据入口 -->
          <dl v-if="ownerView" class="profile-fields">
            <div class="field-row"><dt>账号</dt><dd>{{ user?.userName }}</dd></div>
            <div class="field-row"><dt>注册时间</dt><dd>{{ registerTime }}</dd></div>
            <div class="field-row field-row--full"><dt>签名</dt><dd>{{ signature }}</dd></div>
          </dl>
        </div>

        <div v-if="isSelf" class="profile-actions">
          <button v-if="!previewVisitor" class="btn ghost" type="button" @click="goSettings">编辑资料</button>
          <button class="btn ghost preview-btn" type="button" @click="toggleVisitorPreview">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            {{ previewVisitor ? '退出访客视角' : '访客视角' }}
          </button>
        </div>
        <!-- 他人空间（且已登录）：关注按钮三态 + 举报入口（存在待处理举报时置灰）；未登录不渲染，关注动作入口由文章页作者卡承接游客 -->
        <div v-else-if="isLoggedIn" class="profile-actions">
          <FollowButton :target-user-id="targetUserId!" @change="onProfileFollowChange" />
          <button class="btn ghost" :disabled="userReported" type="button" @click="openReport">{{ userReported ? '已举报' : '举报' }}</button>
        </div>
      </div>
    </div>

    <!-- 内容卡：文章 / 专栏 / 关注 / 粉丝 / 点赞 tab 统一（按隐私设置过滤，隐藏项不渲染不请求），通知入口统一收归头部铃铛 -->
    <div class="feed-panel content-panel">
      <!-- 访客视角预览提示：本人空间按访客规则隐藏私密 tab 与本人专属操作，可随时退出 -->
      <div v-if="previewVisitor" class="visitor-preview-banner">
        <span class="preview-text">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          当前为访客视角预览，访客看不到的模块已隐藏
        </span>
        <button class="preview-exit" type="button" @click="previewVisitor = false">退出预览</button>
      </div>
      <!-- 访客视角/他人空间：隐私设置读取失败时保守隐藏受控模块，并给出重试入口 -->
      <div v-if="!ownerView && privacyError" class="privacy-load-error">
        <span>隐私设置读取失败，部分模块暂未展示</span>
        <button class="privacy-retry" type="button" @click="retrySpacePrivacy">重试</button>
      </div>
      <div class="tab-bar">
        <div class="tab-items">
          <button
            v-for="t in visibleTabs"
            :key="t.key"
            class="tab-item"
            :class="{ active: activeTab === t.key }"
            type="button"
            @click="switchTab(t.key)"
          >
            {{ t.label }}
            <!-- 仅用锁图标标识私密模块：悬浮 title 与 aria-label 说明「仅自己可见」，不在 tab 上重复展示文字 -->
            <span v-if="isTabPrivate(t.key)" class="tab-private" role="img" aria-label="仅自己可见" title="仅自己可见">
              <svg viewBox="0 0 24 24" width="10" height="10" fill="currentColor" aria-hidden="true">
                <path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z" />
              </svg>
            </span>
          </button>
        </div>
        <!-- 文章/点赞 tab 的搜索与时间排序；关注/粉丝栏不提供搜索（同掘金）；收藏集 tab 显示新建入口（排序内嵌搜索框前置位） -->
        <div class="tab-tools">
          <template v-if="activeTab === 'article' || activeTab === 'like'">
            <div class="article-search">
              <button class="time-toggle" type="button" @click="toggleTimeOrder">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" :class="{ flip: timeOrder === 'asc' }" aria-hidden="true">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <polyline points="19 12 12 19 5 12" />
                </svg>
                {{ timeOrder === 'desc' ? '时间倒序' : '时间正序' }}
              </button>
              <input
                v-model="keyword"
                class="search-input"
                type="search"
                placeholder="搜索文章标题"
                maxlength="64"
                @input="onKeywordInput"
              />
            </div>
          </template>
          <!-- 新建收藏集入口（仅收藏集 tab + 本人正常视图，访客视角预览下隐藏） -->
          <button v-else-if="activeTab === 'collect' && ownerView" class="create-collect-btn" type="button" @click="openCollectEdit(null)">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            新建收藏集
          </button>
        </div>
      </div>

      <!-- 文章 tab -->
      <template v-if="activeTab === 'article'">
        <template v-if="articles.length">
          <article-card
            v-for="item in articles"
            :key="item.id || item.title"
            :card-info="item"
            :show-author="false"
            @click="goArticle(item)"
          />
        </template>
        <CommonEmptyState v-else-if="articlesLoading" text="加载中…" />
        <CommonEmptyState v-else-if="articlesError">
          文章加载失败
          <button class="btn primary empty-action" type="button" @click="loadMyArticles()">重试</button>
        </CommonEmptyState>
        <CommonEmptyState v-else-if="keyword">
          未找到与“{{ keyword }}”相关的文章
        </CommonEmptyState>
        <CommonEmptyState v-else>
          {{ ownerView ? '还没有发布过文章' : 'TA 还没有发布过文章' }}
        </CommonEmptyState>
      </template>

      <!-- 专栏 tab：我创建的/我订阅的子栏，复用 ColumnCard 行列表 -->
      <template v-else-if="activeTab === 'subject'">
        <div class="collect-bar">
          <button
            class="pill"
            :class="{ active: subjectBox === 'created' }"
            type="button"
            @click="switchSubjectBox('created')"
          >
            {{ ownerView ? '我创建的' : 'TA 创建的' }} {{ createdSubjectTotal }}
          </button>
          <button
            v-if="canViewSubscribed"
            class="pill"
            :class="{ active: subjectBox === 'subscribed' }"
            type="button"
            @click="switchSubjectBox('subscribed')"
          >
            {{ ownerView ? '我订阅的' : 'TA 订阅的' }} {{ subscribedSubjectTotal }}
          </button>
        </div>

        <div v-if="currentSubjects.length" class="column-list">
          <column-card
            v-for="item in currentSubjects"
            :key="item.id || item.title"
            :column-info="item"
            @click="goColumn(item)"
            @change="onSubjectChange"
          />
        </div>
        <CommonEmptyState v-else-if="subjectLoading" text="加载中…" />
        <CommonEmptyState v-else-if="currentSubjectsError">
          专栏加载失败
          <button class="btn primary empty-action" type="button" @click="retryCurrentSubjects">重试</button>
        </CommonEmptyState>
        <CommonEmptyState v-else-if="subjectBox === 'created' || !canViewSubscribed">
          {{ ownerView ? '还没有创建专栏' : 'TA 还没有创建专栏' }}
        </CommonEmptyState>
        <CommonEmptyState v-else>
          {{ ownerView ? '还没有订阅专栏，去专栏频道发现感兴趣的内容吧' : 'TA 还没有订阅专栏' }}
        </CommonEmptyState>
      </template>

      <!-- 点赞 tab：本人点赞过的文章（复用文章行卡），数据按登录态拉取本人记录 -->
      <template v-else-if="activeTab === 'like'">
        <template v-if="likedArticles.length">
          <article-card
            v-for="item in likedArticles"
            :key="item.id || item.title"
            :card-info="item"
            @click="goArticle(item)"
          />
          <CommonPagination
            :page="likedPage"
            :total="likedTotal"
            :page-size="LIKED_PAGE_SIZE"
            @update:page="onLikedPageChange"
          />
        </template>
        <CommonEmptyState v-else-if="likedLoading" text="加载中…" />
        <CommonEmptyState v-else-if="likedError">
          文章加载失败
          <button class="btn primary empty-action" type="button" @click="loadLikedArticles()">重试</button>
        </CommonEmptyState>
        <CommonEmptyState v-else-if="keyword">
          未找到与“{{ keyword }}”相关的文章
        </CommonEmptyState>
        <CommonEmptyState v-else>
          {{ ownerView ? '还没有点赞过文章，去信息流给好内容点个赞吧' : 'TA 还没有点赞过文章' }}
        </CommonEmptyState>
      </template>

      <!-- 关注 tab：空间主人关注的人（公开，guest 接口本人/访客共用），条目按钮为访问者视角三态 -->
      <template v-else-if="activeTab === 'follow'">
        <div v-if="followUsers.length" class="follow-list">
          <FollowUserRow
            v-for="item in followUsers"
            :key="item.userId"
            :user-info="item"
            @click="goSpace(item)"
            @change="onFollowRowChange"
          />
          <CommonPagination
            :page="followPage"
            :total="followTotal"
            :page-size="FOLLOW_PAGE_SIZE"
            @update:page="onFollowPageChange"
          />
        </div>
        <CommonEmptyState v-else-if="followList.loading.value" text="加载中…" />
        <CommonEmptyState v-else-if="followError">
          关注列表加载失败
          <button class="btn primary empty-action" type="button" @click="loadFollowUsers()">重试</button>
        </CommonEmptyState>
        <CommonEmptyState v-else>
          {{ ownerView ? '还没有关注任何人，去文章页发现感兴趣的作者吧' : 'TA 还没有关注任何人' }}
        </CommonEmptyState>
      </template>

      <!-- 粉丝 tab：关注空间主人的人（公开，同掘金），未回关的条目按钮即「回关」 -->
      <template v-else-if="activeTab === 'fans'">
        <div v-if="fansUsers.length" class="follow-list">
          <FollowUserRow
            v-for="item in fansUsers"
            :key="item.userId"
            :user-info="item"
            @click="goSpace(item)"
            @change="onFansRowChange"
          />
          <CommonPagination
            :page="fansPage"
            :total="fansTotal"
            :page-size="FOLLOW_PAGE_SIZE"
            @update:page="onFansPageChange"
          />
        </div>
        <CommonEmptyState v-else-if="fansLoading" text="加载中…" />
        <CommonEmptyState v-else-if="fansError">
          粉丝列表加载失败
          <button class="btn primary empty-action" type="button" @click="loadFansUsers()">重试</button>
        </CommonEmptyState>
        <CommonEmptyState v-else>
          {{ ownerView ? '还没有粉丝，持续输出优质内容就会有人关注你' : 'TA 还没有粉丝' }}
        </CommonEmptyState>
      </template>

      <!-- 收藏集 tab：我创建的/我订阅的子栏（我订阅的含订阅的专栏与收藏集），最近更新在前 -->
      <template v-else-if="activeTab === 'collect'">
        <div class="collect-bar">
          <button
            class="pill"
            :class="{ active: collectBox === 'created' }"
            type="button"
            @click="switchCollectBox('created')"
          >
            {{ ownerView ? '我创建的' : 'TA 创建的' }} {{ createdTotal }}
          </button>
          <button
            class="pill"
            :class="{ active: collectBox === 'subscribed' }"
            type="button"
            @click="switchCollectBox('subscribed')"
          >
            {{ ownerView ? '我订阅的' : 'TA 订阅的' }} {{ subscribedTotal + subscribedSubjectTotal }}
          </button>
        </div>

        <template v-if="collectBox === 'created'">
          <div v-if="createdCollections.length" class="collection-list">
            <collect-collection-row
              v-for="item in createdCollections"
              :key="item.id || item.name"
              :collection-info="item"
              :mine="ownerView"
              @click="goCollection(item)"
              @edit="openCollectEdit(item)"
              @remove="onCollectionRemove(item)"
            />
          </div>
          <CommonEmptyState v-else-if="collectLoading" text="加载中…" />
          <CommonEmptyState v-else-if="createdCollectionsError">
            收藏集加载失败
            <button class="btn primary empty-action" type="button" @click="loadCreatedCollections()">重试</button>
          </CommonEmptyState>
          <CommonEmptyState v-else>
            {{ ownerView ? '还没有收藏集，点击右上角新建一个吧' : 'TA 还没有创建收藏集' }}
          </CommonEmptyState>
          <CommonPagination
            :page="createdPage"
            :total="createdTotal"
            :page-size="COLLECT_PAGE_SIZE"
            @update:page="onCreatedPageChange"
          />
        </template>

        <template v-else>
          <!-- 订阅内容两段：订阅的专栏在前（复用专栏卡），订阅的收藏集在后 -->
          <div v-if="subscribedSubjects.length" class="column-list">
            <column-card
              v-for="item in subscribedSubjects"
              :key="item.id || item.title"
              :column-info="item"
              @click="goColumn(item)"
              @change="onSubjectChange"
            />
          </div>
          <div v-if="subscribedCollections.length" class="collection-list">
            <collect-collection-row
              v-for="item in subscribedCollections"
              :key="item.id || item.name"
              :collection-info="item"
              @click="goCollection(item)"
            />
          </div>
          <CommonEmptyState
            v-if="!subscribedSubjects.length && !subscribedCollections.length && (collectLoading || subjectLoading)"
            text="加载中…"
          />
          <!-- 两段来源都为空且任一段失败：给失败态与重试（重试只重拉失败的那段） -->
          <CommonEmptyState
            v-else-if="!subscribedSubjects.length && !subscribedCollections.length && (subscribedCollectionsError || subscribedSubjectsError)"
          >
            订阅内容加载失败
            <button class="btn primary empty-action" type="button" @click="retrySubscribed">重试</button>
          </CommonEmptyState>
          <CommonEmptyState v-else-if="!subscribedSubjects.length && !subscribedCollections.length">
            {{ ownerView ? '还没有订阅内容，去专栏或收藏集页订阅吧' : 'TA 还没有订阅内容' }}
          </CommonEmptyState>
          <CommonPagination
            :page="subscribedPage"
            :total="subscribedTotal"
            :page-size="COLLECT_PAGE_SIZE"
            @update:page="onSubscribedPageChange"
          />
        </template>
      </template>
    </div>

    <!-- 新建/编辑收藏集弹窗（父条件渲染，同创作者中心专栏弹窗模式） -->
    <CollectCollectionEditModal v-if="collectEditOpen" :collection="editingCollection" @close="collectEditOpen = false" @saved="onCollectSaved" />
    <!-- 举报用户弹窗（文章/用户共用组件，user 口径）：理由选项走字典；提交成功回写已举报置灰态 -->
    <ReportDialog
      v-if="reportOpen"
      target-type="user"
      :target-id="targetUserId!"
      :target-label="spaceProfile.nickName || `用户 ${targetUserId}`"
      @close="reportOpen = false"
      @done="onReportDone"
    />
    </template>
  </div>
</template>

<script setup lang="ts">
import dayjs from 'dayjs'
import type { Article, Collection, FollowUserItem, LikedArticleItem, Subject, ViewerFollowState } from '@nest-article/shared'
import { isSpacePrivacyModule, useSpacePrivacy } from '~/composables/user/useSpacePrivacy'

// 登录守卫走 auth middleware：未登录/恢复失败回首页；带 ?id= 看他人空间时走 guest 旁路公开可看（authGuestQuery）
definePageMeta({
  middleware: 'auth',
  authGuestQuery: 'id'
})

const config = useRuntimeConfig()
const route = useRoute()
const { user, isLoggedIn, fetchGuestProfile } = useUser()
const { fetchUserLikedArticles } = useLike()
const { fetchUserFollows } = useFollow()
const { fetchGuestArticles } = useArticleManage()
const { fetchGuestSubjects, fetchSubscribedSubjects } = useSubject()
const { fetchGuestCollections, fetchGuestSubscribed } = useCollect()

// 签名：本人资料卡展示（未设置给占位文案）；访客视图仅在用户设置过签名时展示
const signature = computed(() => user.value?.signature?.trim() || '暂未设置签名')

// ---------- 空间归属：带 ?id= 看指定用户空间（guest 公开数据），不带 ?id= 才是自己的空间 ----------
const hasQueryId = computed(() => route.query.id !== undefined && route.query.id !== null && String(route.query.id).trim() !== '')
const parsedQueryId = computed(() => {
  if (!hasQueryId.value) {
    return null
  }
  const raw = String(route.query.id).trim()
  if (!/^\d+$/.test(raw)) {
    return null
  }
  const num = Number(raw)
  return Number.isSafeInteger(num) && num > 0 ? num : null
})
// 明确带了 ?id= 但不是正整数（如 ?id=abc、?id=0）：游客与登录用户一致判为无效，不静默回落自己空间
const invalidQueryId = computed(() => hasQueryId.value && parsedQueryId.value === null)
const targetUserId = computed(() => {
  if (hasQueryId.value) {
    return parsedQueryId.value
  }
  return user.value?.userId ?? null
})
const isSelf = computed(() => !invalidQueryId.value && !!user.value?.userId && user.value.userId === targetUserId.value)

// ---------- 隐私设置：按空间主人服务端配置控制访客可见 tab；本人正常视图保留全部 tab，访客视角按访客规则隐藏 ----------
const spacePrivacy = useSpacePrivacy(targetUserId, { source: 'guest' })
const {
  settings: privacySettings,
  loaded: privacyLoaded,
  error: privacyError,
  load: loadSpacePrivacy,
  reset: resetSpacePrivacy,
  isVisible: isPrivacyVisible
} = spacePrivacy
const previewVisitor = ref(false)
const ownerView = computed(() => isSelf.value && !previewVisitor.value)
// 访客视角（他人空间或本人访客视角预览）只有确认配置后才露出可配置模块：加载中/失败保守隐藏，
// 避免隐藏的 tab 先闪出来，也避免提前请求隐藏模块的数据
const isTabVisible = (key: string) => {
  if (ownerView.value || !isSpacePrivacyModule(key)) {
    return true
  }
  return privacyLoaded.value && isPrivacyVisible(key)
}
// 本人正常视图里被设为仅自己可见的 tab 带标记；访客视角与他人空间直接不渲染该 tab
const isTabPrivate = (key: string) => ownerView.value && isSpacePrivacyModule(key) && !isPrivacyVisible(key)
// 专栏 tab 的「订阅的」属于隐私设置里「订阅的专栏与收藏集」，跟随收藏集同受 collect 开关控制
const canViewSubscribed = computed(() => ownerView.value || (privacyLoaded.value && isPrivacyVisible('collect')))
const toggleVisitorPreview = () => {
  previewVisitor.value = !previewVisitor.value
}

// 他人资料：公开资料接口取昵称头像（不依赖文章行捎带——零文章用户的空间此前
// 只能显示占位名）；接口返回空时标记 guestNotFound，渲染「用户不存在」占位态
const spaceProfile = ref<{ nickName?: string; avatar?: string; signature?: string; status?: string }>({})
// 公开资料请求是否已结束（成功或失败）：决定无签名时是否可以用统计兜底，避免资料未回来前先闪统计行
const spaceProfileLoaded = ref(false)
// 访客可见的个性签名：本人访客视角取当前资料，他人/游客空间取公开资料；未设置则为空不渲染
const publicSignature = computed(() => {
  const raw = isSelf.value ? user.value?.signature : spaceProfile.value.signature
  return raw?.trim() || ''
})
// 文章 / 阅读 / 获赞统计：首次成功加载前为 null（资料卡不渲染统计行）。
// 复用 usePreviewStats：匿名 guest 口径与预览作者卡一致，阅读/获赞取满全部页再求和（页数上限 10）；
// 切换空间时 initSpace 先清空，usePreviewStats 的请求序号会作废上一位空间在飞的翻页
const { stats: spaceStats, load: loadSpaceStats } = usePreviewStats()
// 统计仅在公开视图且用户没有个性签名时兜底展示
const showPublicStats = computed(
  () => !ownerView.value && !publicSignature.value && (isSelf.value || spaceProfileLoaded.value) && !!spaceStats.value
)
const guestNotFound = ref(false)
const userNotFound = computed(() => invalidQueryId.value || (!isSelf.value && guestNotFound.value))
let profileSeq = 0

const loadGuestProfile = async (userId: number) => {
  const seq = ++profileSeq
  try {
    const profile = await fetchGuestProfile(userId)
    // 请求期间切到别人的空间：上一位的资料不落地
    if (seq !== profileSeq || userId !== targetUserId.value) {
      return
    }
    if (profile) {
      guestNotFound.value = false
      spaceProfile.value = {
        nickName: profile.nickName,
        avatar: profile.avatar ?? undefined,
        signature: profile.signature ?? undefined,
        status: profile.status
      }
    } else {
      guestNotFound.value = true
    }
  } catch {
    /* 静默：网络波动不误判为用户不存在，保留占位名 */
  } finally {
    if (seq === profileSeq && userId === targetUserId.value) {
      spaceProfileLoaded.value = true
    }
  }
}

// 当前 tab 对应的数据加载（文章列表在初始化时始终加载，不在此列）
const loadActiveTabData = (tab: string) => {
  if (tab === 'like') {
    loadLikedArticles()
  } else if (tab === 'subject') {
    enterSubjectTab()
  } else if (tab === 'collect') {
    enterCollectTab()
  } else if (tab === 'follow') {
    loadFollowUsers()
  } else if (tab === 'fans') {
    loadFansUsers()
  }
}

let spaceInitSeq = 0
// ---------- 页面初始化：自己的空间要求登录，他人空间公开可看（两种情形都由 auth middleware 判定先行） ----------
const initSpace = async () => {
  const seq = ++spaceInitSeq
  // 切换空间时清掉搜索词/排序/点赞列表/收藏集/关注粉丝列表/上一位的资料，避免带到下一位
  // （列表 reset 同时作废上一位空间在飞的请求，迟到的旧结果不会写回）
  if (keywordTimer) {
    clearTimeout(keywordTimer)
    keywordTimer = null
  }
  keyword.value = ''
  timeOrder.value = 'desc'
  // 切换空间退出访客视角并复位隐私态（未加载前可配置 tab 先收起，不请求隐藏 tab 的数据）
  previewVisitor.value = false
  resetSpacePrivacy()
  const desiredTab = activeTab.value
  if (!isTabVisible(activeTab.value)) {
    activeTab.value = 'article'
  }
  if (!isSelf.value && subjectBox.value === 'subscribed') {
    subjectBox.value = 'created'
  }
  profileSeq++
  guestNotFound.value = false
  spaceProfile.value = {}
  spaceProfileLoaded.value = false
  spaceStats.value = null
  articleList.reset()
  likedList.reset()
  createdSubjectList.reset()
  createdSubjectsLoaded.value = false
  subscribedSubjectList.reset()
  subscribedSubjectsLoaded.value = false
  createdList.reset()
  createdLoaded.value = false
  subscribedList.reset()
  subscribedLoaded.value = false
  followList.reset()
  followLoaded.value = false
  fansList.reset()
  fansLoaded.value = false
  const userId = targetUserId.value
  if (invalidQueryId.value || !userId) {
    return
  }
  if (!isSelf.value) {
    loadGuestProfile(userId)
  }
  loadMyArticles()
  const privacyPromise = loadSpacePrivacy()
  // 本人正常视图全部 tab 立即可见，不等隐私请求；访客视角要等隐私配置到位后再决定是否加载受控 tab
  if (ownerView.value) {
    loadActiveTabData(activeTab.value)
    return
  }
  await privacyPromise
  if (seq !== spaceInitSeq) {
    return
  }
  if (privacyLoaded.value && isTabVisible(desiredTab)) {
    activeTab.value = desiredTab
  } else if (!isTabVisible(activeTab.value)) {
    activeTab.value = 'article'
  }
  loadActiveTabData(activeTab.value)
}

const retrySpacePrivacy = async () => {
  const seq = spaceInitSeq
  await loadSpacePrivacy()
  if (seq !== spaceInitSeq) {
    return
  }
  if (!isTabVisible(activeTab.value)) {
    activeTab.value = 'article'
  }
}

onMounted(() => {
  // middleware 已保证：登录态就绪（自己的空间）或 guest 旁路放行（他人空间）
  void initSpace()
  syncUserReportStatus()
})

// SPA 内切换不同用户空间（含切往无效 ?id= 或从无效 ?id= 切回有效用户）时重载
watch([targetUserId, invalidQueryId], ([val, inv], [oldVal, oldInv]) => {
  if (val !== oldVal || inv !== oldInv) {
    void initSpace()
    syncUserReportStatus()
  }
})

// ---------- 举报用户（仅他人空间渲染入口）：登录态下查询已举报态，已举报置灰；提交成功回写并提示 ----------
const { fetchReportStatus } = useReport()
const userReported = ref(false)
const reportOpen = ref(false)

const syncUserReportStatus = () => {
  const userId = targetUserId.value
  if (!isLoggedIn.value || !userId || isSelf.value) {
    userReported.value = false
    return
  }
  fetchReportStatus('user', userId)
    .then((value) => {
      // 切换空间时旧请求可能后到，只回写当前空间的结果
      if (value && userId === targetUserId.value) {
        userReported.value = value.reported
      }
    })
    .catch(() => {})
}

const openReport = () => {
  if (!userReported.value) {
    reportOpen.value = true
  }
}

const onReportDone = () => {
  reportOpen.value = false
  userReported.value = true
  showToast('举报已提交，感谢你帮助维护社区环境', 'success')
}

// ---------- 资料展示 ----------
const profileName = computed(() =>
  isSelf.value ? user.value?.nickName || user.value?.userName || '用户' : spaceProfile.value.nickName || `用户 ${targetUserId.value}`
)
const avatarUrl = computed(() => {
  const raw = isSelf.value ? user.value?.avatar : spaceProfile.value.avatar
  return toCoverUrl(config.public.apiBase, raw)
})
const avatarFallback = computed(() => profileName.value.slice(0, 1))
// 账号状态（StatusEnum：0 正常 / 1 停用）：停用来自举报处置，他人空间对外标示
const spaceStopped = computed(() => !isSelf.value && spaceProfile.value.status === '1')
// 性别标签走数据字典（0男 1女 2未知），字典未加载或未设置时不在昵称后展示；
// 字典接口只要求登录态，挂在 isSelf 上按需拉取——游客/过期会话不发这条请求（401 会弹登录框）
const sexOptions = useDict('sys_user_sex', { enabled: isSelf })
const sexTag = computed(() => {
  // 他人空间与访客视角预览均按公开资料展示，性别仅本人在自己的正常空间展示
  if (!ownerView.value) {
    return ''
  }
  const sex = user.value?.sex ?? ''
  if (!sex) {
    return ''
  }
  return sexOptions.value.find((item) => item.dictValue === sex)?.dictLabel || ''
})
const registerTime = computed(() => {
  const value = user.value?.createTime
  if (!value) {
    return '未知'
  }
  const formatted = dayjs(value).format('YYYY-MM-DD')
  return formatted === 'Invalid Date' ? '未知' : formatted
})

const goSettings = () => {
  return navigateTo('/user/settings')
}

// ---------- 内容 tab：文章/专栏/收藏集/关注/粉丝/点赞（关注粉丝栏与收藏集栏公开可见，同掘金） ----------
const tabs = [
  { key: 'article', label: '文章' },
  { key: 'subject', label: '专栏' },
  { key: 'collect', label: '收藏集' },
  { key: 'follow', label: '关注' },
  { key: 'fans', label: '粉丝' },
  { key: 'like', label: '点赞' }
]
// 访客视角（他人空间或本人预览）只渲染公开 tab；本人正常视图保留全部（隐藏项带「仅自己可见」标记）
const visibleTabs = computed(() => tabs.filter((t) => isTabVisible(t.key)))
const activeTab = ref('article')

// 进入/退出访客视角预览或隐私配置到位/变化时：隐藏 tab 回落到文章；「订阅的」子栏被 collect 隐藏时回落到「我创建的」
watch([previewVisitor, privacySettings, privacyLoaded], () => {
  if (!isTabVisible(activeTab.value)) {
    activeTab.value = 'article'
  }
  if (!canViewSubscribed.value && subjectBox.value === 'subscribed') {
    subjectBox.value = 'created'
    if (activeTab.value === 'subject' && !createdSubjectsLoaded.value) {
      loadCreatedSubjects()
    }
  }
})

// ---------- 文章列表：标题搜索（后端 LIKE）+ 时间正/倒序（后端排序参数），输入 400ms 防抖 ----------
const keyword = ref('')
const timeOrder = ref<'desc' | 'asc'>('desc')
let keywordTimer: ReturnType<typeof setTimeout> | null = null

// ---------- 五个列表共用 usePagedList（页码/总数/加载态/请求序号都在里面）：文章与专栏一次性拉满 50 条不分页，
// 点赞与收藏集双子栏真分页。fetchPage 在调用时才读 userId/搜索词/排序，搜索、排序、切换空间重新 load 即可；
// 请求序号保证先发后到的过期响应（连改搜索词、快速切空间）不会覆盖当前结果 ----------
// 空间尚未解析出 userId（登录态未恢复）时各 loader 直接返回不发请求，这里只是收窄类型
const userIdForList = () => targetUserId.value as number

// 加载态初值为 true：首屏等 onMounted（登录态就绪后）才首次加载，避免水合前闪一下空态
const articleList = usePagedList<Article>(
  (params) =>
    fetchGuestArticles({
      userId: userIdForList(),
      ...params,
      orderByColumn: 'createTime',
      isAsc: timeOrder.value === 'desc' ? 'descending' : 'ascending',
      ...(keyword.value.trim() ? { title: keyword.value.trim() } : {})
    }),
  { pageSize: 50, initialLoading: true }
)
const { list: articles, loading: articlesLoading, error: articlesError } = articleList

const loadMyArticles = async () => {
  const userId = targetUserId.value
  if (!userId) {
    return
  }
  // 资料卡统计只取「无搜索词 + 默认时间倒序」的那一次列表：搜索命中的子集、以及超过一页时正序取到的
  // 另一部分，都不是空间主人的整体数据。发请求前记下这次算不算，避免回包前搜索词已变导致误判
  const forStats = !keyword.value.trim() && timeOrder.value === 'desc'
  // 过期（已被更晚的搜索/排序/空间切换取代）或失败：不落任何副作用
  const data = await articleList.load()
  if (!data || !forStats) {
    return
  }
  // 统计独立于列表展示：列表只为展示拉当前页，阅读/获赞在 usePreviewStats 里取满全部页再求和
  await loadSpaceStats(userId)
}

const onKeywordInput = () => {
  if (keywordTimer) {
    clearTimeout(keywordTimer)
  }
  // 搜索与排序控件为文章/点赞两个列表共用，按当前 tab 分发
  keywordTimer = setTimeout(() => (activeTab.value === 'like' ? loadLikedArticles() : loadMyArticles()), 400)
}

const toggleTimeOrder = () => {
  timeOrder.value = timeOrder.value === 'desc' ? 'asc' : 'desc'
  if (activeTab.value === 'like') {
    loadLikedArticles()
  } else {
    loadMyArticles()
  }
}

// ---------- 专栏 tab：我创建的/我订阅的子栏，guest 接口按 userId 过滤，均为一次性拉 50 条；订阅侧进入 tab 即拉（pill 计数要准），我创建的首次进入才拉取 ----------
const SUBJECT_PAGE_SIZE = 50
const subjectBox = ref<'created' | 'subscribed'>('created')

const createdSubjectList = usePagedList<Subject>((params) => fetchGuestSubjects({ userId: userIdForList(), ...params }), {
  pageSize: SUBJECT_PAGE_SIZE
})
const { total: createdSubjectTotal, list: createdSubjects, error: createdSubjectsError } = createdSubjectList
const createdSubjectsLoaded = ref(false)

const subscribedSubjectList = usePagedList<Subject>((params) => fetchSubscribedSubjects({ userId: userIdForList(), ...params }), {
  pageSize: SUBJECT_PAGE_SIZE
})
const { total: subscribedSubjectTotal, list: subscribedSubjects, error: subscribedSubjectsError } = subscribedSubjectList
const subscribedSubjectsLoaded = ref(false)

const currentSubjects = computed(() =>
  subjectBox.value === 'created' || !canViewSubscribed.value ? createdSubjects.value : subscribedSubjects.value
)
const subjectLoading = computed(() => createdSubjectList.loading.value || subscribedSubjectList.loading.value)

// 当前子栏的失败态与重试（各子栏各看各的）：失败后「已加载过」标记已置位，重试直接调加载函数
const currentSubjectsError = computed(() =>
  subjectBox.value === 'created' || !canViewSubscribed.value ? createdSubjectsError.value : subscribedSubjectsError.value
)

const retryCurrentSubjects = () => {
  if (subjectBox.value === 'created') {
    loadCreatedSubjects()
  } else {
    loadSubscribedSubjects()
  }
}

// 无论成败都标记「已加载过」（切走再切回不重拉）
const loadCreatedSubjects = () => {
  if (!targetUserId.value) {
    return
  }
  return createdSubjectList.load().finally(() => {
    createdSubjectsLoaded.value = true
  })
}

const loadSubscribedSubjects = () => {
  if (!targetUserId.value) {
    return
  }
  return subscribedSubjectList.load().finally(() => {
    subscribedSubjectsLoaded.value = true
  })
}

const switchSubjectBox = (box: 'created' | 'subscribed') => {
  if (box === 'subscribed' && !canViewSubscribed.value) {
    return
  }
  if (subjectBox.value === box) {
    return
  }
  subjectBox.value = box
  // 各子栏首次进入才拉取；已加载过的结果保留
  if (box === 'created' && !createdSubjectsLoaded.value) {
    loadCreatedSubjects()
  } else if (box === 'subscribed' && !subscribedSubjectsLoaded.value) {
    loadSubscribedSubjects()
  }
}

// 收藏集 tab 的「我订阅的」也要展示订阅的专栏：进入该 tab 时确保订阅专栏已拉取（pill 计数含两者）
const ensureSubscribedSubjects = () => {
  if (!canViewSubscribed.value) {
    return
  }
  if (!subscribedSubjectsLoaded.value) {
    loadSubscribedSubjects()
  }
}

// 进入专栏 tab（tab 切换/空间切换共用入口）：订阅的专栏进入 tab 即确保已拉（pill 计数要准），「我创建的」首次进入才拉。
// 访客视角下收藏集模块被隐藏时「订阅的」不展示也不请求；
// 两侧各看各的标记——订阅侧可能已在收藏集 tab 拉过，若拿「订阅未加载」当加载「我创建的」的前提，
// 先进收藏集再首次进专栏时它会被整段跳过：pill 显示 0、列表误报「还没有创建专栏」，再点当前子栏也不触发
const enterSubjectTab = () => {
  ensureSubscribedSubjects()
  if (!createdSubjectsLoaded.value) {
    loadCreatedSubjects()
  }
}

// 卡内订阅/退订后回写（专栏 tab 与收藏集 tab 的合并展示共用这份订阅列表）。
// 订阅态（访问者视角）与订阅人数是卡面数据，两份列表里命中的行都回写；
// 行移除与计数扣减只属于本人的订阅列表——订阅按钮是访问者视角，访客在他人空间退订的是自己的订阅关系，
// 空间主人的「TA 订阅的」列表与计数不该动；且该行须确实在订阅列表里，移除一行才扣一次计数
const onSubjectChange = (payload: { subjectId?: number; subscribed: boolean; subscriberCount: number }) => {
  for (const list of [createdSubjects.value, subscribedSubjects.value]) {
    const item = list.find((subject) => subject.id === payload.subjectId)
    if (item) {
      item.isSubscribed = payload.subscribed
      item.subscriberCount = payload.subscriberCount
    }
  }
  const inSubscribedList = subscribedSubjects.value.some((subject) => subject.id === payload.subjectId)
  if (!payload.subscribed && isSelf.value && inSubscribedList) {
    subscribedSubjectList.list.value = subscribedSubjects.value.filter((subject) => subject.id !== payload.subjectId)
    if (subscribedSubjectList.total.value > 0) {
      subscribedSubjectList.total.value -= 1
    }
  }
}

// ---------- 点赞 tab：空间主人点赞过的已发布文章（公开接口，guest/list 按 userId 查询） ----------
const LIKED_PAGE_SIZE = 10
const likedList = usePagedList<LikedArticleItem>(
  (params) =>
    fetchUserLikedArticles(userIdForList(), {
      ...params,
      isAsc: timeOrder.value === 'desc' ? 'descending' : 'ascending',
      ...(keyword.value.trim() ? { title: keyword.value.trim() } : {})
    }),
  { pageSize: LIKED_PAGE_SIZE }
)
const { page: likedPage, total: likedTotal, list: likedArticles, loading: likedLoading, error: likedError } = likedList

// 不传页码 = 回第一页重拉（搜索/排序变化、切 tab、切空间）；分页器翻页传目标页
const loadLikedArticles = (page = 1) => {
  if (!targetUserId.value) {
    return
  }
  return likedList.load(page)
}

const onLikedPageChange = (page: number) => {
  loadLikedArticles(page)
}

// ---------- 关注/粉丝 tab：空间主人的关注/粉丝列表（公开接口，guest/list 按 userId+type 查询），
// 关注时间倒序；条目 followState 为访问者视角三态（登录态由服务端解析，未登录一律 none） ----------
const FOLLOW_PAGE_SIZE = 10

const followList = usePagedList<FollowUserItem>((params) => fetchUserFollows(userIdForList(), 'following', params), {
  pageSize: FOLLOW_PAGE_SIZE
})
const { page: followPage, total: followTotal, list: followUsers, loading: followLoading, error: followError } = followList
const followLoaded = ref(false)

const loadFollowUsers = (page = 1) => {
  if (!targetUserId.value) {
    return
  }
  return followList.load(page).finally(() => {
    followLoaded.value = true
  })
}

const onFollowPageChange = (page: number) => {
  loadFollowUsers(page)
}

const fansList = usePagedList<FollowUserItem>((params) => fetchUserFollows(userIdForList(), 'fans', params), {
  pageSize: FOLLOW_PAGE_SIZE
})
const { page: fansPage, total: fansTotal, list: fansUsers, loading: fansLoading, error: fansError } = fansList
const fansLoaded = ref(false)

const loadFansUsers = (page = 1) => {
  if (!targetUserId.value) {
    return
  }
  return fansList.load(page).finally(() => {
    fansLoaded.value = true
  })
}

const onFansPageChange = (page: number) => {
  loadFansUsers(page)
}

// 条目关注按钮动作后回写行数据（UserRow 不直改 props，页面按 userId 找到行回写状态与粉丝数）
const applyRowChange = (list: FollowUserItem[], payload: { userId: number; state: ViewerFollowState; fanNum: number }) => {
  const row = list.find((item) => item.userId === payload.userId)
  if (row) {
    row.fanNum = payload.fanNum
    row.followState = payload.state
  }
}

const onFollowRowChange = (payload: { userId: number; state: ViewerFollowState; fanNum: number }) => {
  applyRowChange(followUsers.value, payload)
}

const onFansRowChange = (payload: { userId: number; state: ViewerFollowState; fanNum: number }) => {
  applyRowChange(fansUsers.value, payload)
}

// 资料卡关注按钮动作后：已加载过的两列表当场重拉（当前 tab 立即反映；未加载过的标记待切 tab 时拉）
const onProfileFollowChange = () => {
  if (followLoaded.value) {
    loadFollowUsers()
  } else {
    followLoaded.value = false
  }
  if (fansLoaded.value) {
    loadFansUsers()
  } else {
    fansLoaded.value = false
  }
}

// ---------- 收藏集 tab：我创建的/我订阅的子栏，各自独立分页；订阅侧进入 tab 即拉（pill 计数含两者），我创建的首次进入才拉取 ----------
const COLLECT_PAGE_SIZE = 10
const collectBox = ref<'created' | 'subscribed'>('created')

const createdList = usePagedList<Collection>((params) => fetchGuestCollections(userIdForList(), params), {
  pageSize: COLLECT_PAGE_SIZE
})
const { page: createdPage, total: createdTotal, list: createdCollections, error: createdCollectionsError } = createdList
const createdLoaded = ref(false)

const subscribedList = usePagedList<Collection>((params) => fetchGuestSubscribed(userIdForList(), params), {
  pageSize: COLLECT_PAGE_SIZE
})
const { page: subscribedPage, total: subscribedTotal, list: subscribedCollections, error: subscribedCollectionsError } = subscribedList
const subscribedLoaded = ref(false)

// 两子栏共用一个加载态：任一子栏在拉，当前子栏没数据时显示「加载中」
const collectLoading = computed(() => createdList.loading.value || subscribedList.loading.value)

// 不传页码 = 回第一页重拉（保存/删除收藏集后刷新计数）；无论成败都标记「已加载过」
const loadCreatedCollections = (page = 1) => {
  if (!targetUserId.value) {
    return
  }
  return createdList.load(page).finally(() => {
    createdLoaded.value = true
  })
}

const loadSubscribedCollections = (page = 1) => {
  if (!targetUserId.value) {
    return
  }
  return subscribedList.load(page).finally(() => {
    subscribedLoaded.value = true
  })
}

// 「我订阅的」子栏失败重试：订阅的收藏集 / 订阅的专栏两段来源，哪段失败就重拉哪段
const retrySubscribed = () => {
  if (subscribedCollectionsError.value) {
    loadSubscribedCollections()
  }
  if (canViewSubscribed.value && subscribedSubjectsError.value) {
    loadSubscribedSubjects()
  }
}

// 收藏集 tab 的「我订阅的」pill 计数含订阅的收藏集：进入该 tab 时确保订阅收藏集已拉取（计数随首页一起到位）
const ensureSubscribedCollections = () => {
  if (!subscribedLoaded.value) {
    loadSubscribedCollections()
  }
}

// 进入收藏集 tab（tab 切换/空间切换共用入口）：「我订阅的」= 订阅的收藏集 + 订阅的专栏，两侧进入 tab 即确保已拉，
// pill 首屏就是最终值（不等点开子栏才跳数）；「我创建的」首次进入才拉
const enterCollectTab = () => {
  ensureSubscribedCollections()
  ensureSubscribedSubjects()
  if (!createdLoaded.value) {
    loadCreatedCollections()
  }
}

const switchCollectBox = (box: 'created' | 'subscribed') => {
  if (collectBox.value === box) {
    return
  }
  collectBox.value = box
  // 各子栏首次进入才拉取；已加载过的翻页态保留
  if (box === 'created' && !createdLoaded.value) {
    loadCreatedCollections()
  } else if (box === 'subscribed' && !subscribedLoaded.value) {
    loadSubscribedCollections()
  }
}

const onCreatedPageChange = (page: number) => {
  loadCreatedCollections(page)
}

const onSubscribedPageChange = (page: number) => {
  loadSubscribedCollections(page)
}

// ---------- 新建/编辑/删除收藏集（仅本人空间入口） ----------
const collectEditOpen = ref(false)
const editingCollection = ref<Collection | null>(null)

const openCollectEdit = (collection: Collection | null) => {
  editingCollection.value = collection
  collectEditOpen.value = true
}

const onCollectSaved = () => {
  collectEditOpen.value = false
  showToast('收藏集已保存', 'success')
  loadCreatedCollections()
}

// 行内删除：默认夹后端同样拦截（前端入口已隐藏），非默认夹二次确认后软删
const { deleteCollection } = useCollect()

const onCollectionRemove = async (item: Collection) => {
  if (!item.id) {
    return
  }
  const ok = await confirmAction({
    title: '删除收藏集',
    message: `确定删除收藏集「${item.name}」吗？收藏与订阅关系会一并清理。`,
    confirmText: '删除',
    danger: true
  })
  if (!ok) {
    return
  }
  try {
    await deleteCollection(item.id)
    showToast('收藏集已删除', 'success')
    loadCreatedCollections()
  } catch (error: any) {
    showToast(error?.message || '删除失败，请稍后重试', 'error')
  }
}

const goCollection = (item: Collection) => {
  return navigateTo({
    path: '/collect/detail',
    query: { id: item.id }
  })
}

const switchTab = (key: string) => {
  if (activeTab.value === key) {
    return
  }
  activeTab.value = key
  // 文章/点赞两 tab 共用搜索与排序控件，切入时按当前控件状态重载；专栏/收藏集/关注/粉丝首次进入才拉取
  if (key === 'like') {
    loadLikedArticles()
  } else if (key === 'article') {
    loadMyArticles()
  } else if (key === 'subject') {
    enterSubjectTab()
  } else if (key === 'collect') {
    enterCollectTab()
  } else if (key === 'follow' && !followLoaded.value) {
    loadFollowUsers()
  } else if (key === 'fans' && !fansLoaded.value) {
    loadFansUsers()
  }
}

const goArticle = (item: any) => {
  return navigateTo({
    path: '/article/detail',
    query: { id: item.id }
  })
}

const goSpace = (item: { userId: number }) => {
  return navigateTo({
    path: '/user/space',
    query: { id: String(item.userId) }
  })
}

const goColumn = (item: any) => {
  return navigateTo({
    path: '/column/detail',
    query: { id: item.id }
  })
}
</script>

<style lang="less" scoped>
.space-page {
  padding: 4px 0 8px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.profile-panel {
  padding: 18px 24px;

  @media (max-width: 640px) {
    padding: 14px 16px;
  }
}

.profile-head {
  display: flex;
  gap: 16px;
  align-items: flex-start;

  .avatar-static {
    flex-shrink: 0;
    line-height: 0;
  }

  // 资料区只保留昵称+签名后更紧凑，头像略收紧
  .avatar {
    width: 56px;
    height: 56px;
    border-radius: var(--radius-full);
    object-fit: cover;
    background-color: var(--color-bg);
    display: flex;
    align-items: center;
    justify-content: center;

    &.avatar-fallback {
      background-image: var(--gradient-brand);
      color: #fff;
      line-height: 56px;
      text-align: center;
    }
  }

  .profile-info {
    flex: 1;
    min-width: 0;

    .profile-name {
      font-size: 18px;
      font-weight: 600;
      line-height: 1.4;
      color: var(--color-text-1);
      margin-bottom: 8px;

      .sex-suffix {
        font-size: 14px;
        font-weight: 400;
        color: var(--color-text-3);
      }
    }

    // 停用标识：昵称右侧灰底小胶囊，与昵称同排、弱于正文
    .profile-stopped {
      display: inline-block;
      vertical-align: middle;
      margin-left: 8px;
      padding: 0 8px;
      border-radius: var(--radius-full);
      background-color: var(--color-bg);
      color: var(--color-text-3);
      font-size: 12px;
      font-weight: 400;
      line-height: 20px;
    }

    .profile-fields {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px 24px;
      margin: 0;

      .field-row {
        display: flex;
        gap: 8px;
        font-size: 13px;
        line-height: 22px;

        dt {
          flex-shrink: 0;
          color: var(--color-text-3);

          &::after {
            content: '：';
          }
        }

        dd {
          margin: 0;
          color: var(--color-text-1);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        // 个性签名整行展示：跨满两列并允许换行，长签名不被半宽单行截断
        &.field-row--full {
          grid-column: 1 / -1;

          dd {
            white-space: normal;
            overflow-wrap: anywhere;
            text-overflow: clip;
          }
        }
      }
    }

    // 公开个性签名：访客视图下用户设置过才展示，长签名允许换行；此时下方不再展示统计
    .profile-signature {
      margin: -4px 0 0;
      font-size: 13px;
      line-height: 20px;
      color: var(--color-text-2);
      overflow-wrap: anywhere;
    }

    // 无签名时的兜底统计
    .profile-stats {
      display: flex;
      gap: 20px;
      font-size: 13px;
      color: var(--color-text-2);

      .stat b {
        font-size: 15px;
        color: var(--color-text-1);
        margin-right: 4px;
      }
    }
  }

  .profile-actions {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 10px;

    // 与 FollowButton 默认尺寸对齐（padding/字号/行高/最小宽一致），两钮等高同宽、间距由 gap 统一
    .btn.ghost {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      min-width: 84px;
      padding: 7px 18px;
      border-radius: var(--radius-sm);
      font-size: 13px;
      line-height: 18px;
      border: 1px solid var(--color-border);
      background-color: var(--color-surface);
      color: var(--color-text-2);
      cursor: pointer;
      transition:
        border-color 0.2s ease,
        color 0.2s ease;

      &:hover {
        border-color: var(--color-primary);
        color: var(--color-primary);
      }
    }
  }

  // 窄屏：资料头允许换行——放不下时操作按钮整体换到下一行，而不是把昵称挤成竖排；账号信息改单列
  @media (max-width: 640px) {
    flex-wrap: wrap;
    gap: 12px 16px;

    .profile-info {
      flex: 1 1 200px;
    }

    .profile-info .profile-fields {
      grid-template-columns: minmax(0, 1fr);
    }
  }
}

// 专栏行列表容器（ColumnCard 自带行分隔线）
.column-list {
  overflow: hidden;
}

// 收藏集行列表容器（CollectionRow 自带行分隔线）
.collection-list {
  overflow: hidden;
}

// 关注/粉丝行列表容器（FollowUserRow 自带行分隔线）
.follow-list {
  overflow: hidden;
}

// 收藏集 tab 的子栏切换（我创建的/我订阅的，掘金同款胶囊）
.collect-bar {
  display: flex;
  gap: 8px;
  padding: 16px 20px 4px;

  .pill {
    padding: 6px 16px;
    border: 0;
    border-radius: var(--radius-full);
    background-color: var(--color-bg);
    font-size: 13px;
    color: var(--color-text-2);
    cursor: pointer;
    transition:
      background-color 0.2s ease,
      color 0.2s ease;

    &:hover {
      color: var(--color-text-1);
    }

    &.active {
      background-color: var(--color-primary-light);
      color: var(--color-primary);
      font-weight: 500;
    }
  }
}

// 新建收藏集入口（tab 工具区右端，仅本人空间）
.create-collect-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 14px;
  border: 0;
  border-radius: var(--radius-sm);
  background-color: var(--color-primary);
  font-size: 13px;
  color: #fff;
  cursor: pointer;
  transition: background-color 0.2s ease;

  &:hover {
    background-color: var(--color-primary-hover);
  }
}

// 内容卡
.content-panel {
  min-height: 320px;

  // 访客视角预览提示条：置于 tab 栏上方，说明当前看到的是访客可见内容
  .visitor-preview-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 20px;
    border-bottom: 1px solid var(--color-border-light);
    background-color: var(--color-primary-light);
    font-size: 13px;
    line-height: 20px;
    color: var(--color-primary);

    .preview-text {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;

      svg {
        flex-shrink: 0;
      }
    }

    .preview-exit {
      flex-shrink: 0;
      padding: 0;
      border: 0;
      background-color: transparent;
      font-size: 13px;
      font-weight: 500;
      color: var(--color-primary);
      white-space: nowrap;
      cursor: pointer;

      &:hover {
        text-decoration: underline;
      }
    }

    @media (max-width: 640px) {
      padding: 10px 12px;
    }
  }

  // 隐私设置读取失败提示（访客视角/他人空间）：与访客预览条同位置，弱化为错误色条
  .privacy-load-error {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 20px;
    border-bottom: 1px solid var(--color-border-light);
    background-color: #fef2f2;
    font-size: 13px;
    line-height: 20px;
    color: #d1242f;

    .privacy-retry {
      flex-shrink: 0;
      padding: 0;
      border: 0;
      background-color: transparent;
      font-size: 13px;
      font-weight: 500;
      color: #d1242f;
      white-space: nowrap;
      cursor: pointer;

      &:hover {
        text-decoration: underline;
      }
    }

    @media (max-width: 640px) {
      padding: 10px 12px;
    }
  }

  .tab-bar {
    display: flex;
    align-items: center;
    padding: 8px 20px 0;
    border-bottom: 1px solid var(--color-border-light);

    .tab-items {
      display: flex;
      gap: 4px;
    }

    .tab-item {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 10px 16px 12px;
      border: 0;
      background-color: transparent;
      font-size: 14px;
      color: var(--color-text-2);
      cursor: pointer;
      transition: color 0.2s ease;

      &:hover {
        color: var(--color-text-1);
      }

      &.active {
        color: var(--color-primary);
        font-weight: 500;
      }

      // 本人正常视图里隐藏 tab 的锁图标标记（说明放 title / aria-label，不占文字宽度）
      .tab-private {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background-color: var(--color-bg);
        color: var(--color-text-3);

        svg {
          flex-shrink: 0;
        }
      }

      // 短圆条下划线：底部越界 2px，正好压在 tab 行边框上
      &::after {
        content: '';
        position: absolute;
        left: 50%;
        bottom: -2px;
        transform: translateX(-50%);
        width: 26px;
        height: 3px;
        border-radius: 2px;
        background-color: transparent;
        transition: background-color 0.2s ease;
      }

      &.active::after {
        background-color: var(--color-primary);
      }
    }

    // 文章 tab 的搜索组：时间排序内嵌为前置按钮
    .tab-tools {
      margin-left: auto;
      display: flex;
      align-items: center;
    }

    .article-search {
      display: flex;
      align-items: center;
      width: 240px;
      border: 1px solid var(--color-border-light);
      border-radius: var(--radius-sm);
      background-color: var(--color-bg);
      transition: border-color 0.2s ease;

      &:focus-within {
        border-color: var(--color-primary);
      }

      .time-toggle {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 6px 10px;
        border: 0;
        border-right: 1px solid var(--color-border-light);
        background-color: transparent;
        font-size: 13px;
        color: var(--color-text-2);
        cursor: pointer;
        transition: color 0.2s ease;

        &:hover {
          color: var(--color-primary);
        }

        svg {
          transition: transform 0.2s ease;

          &.flip {
            transform: rotate(180deg);
          }
        }
      }

      .search-input {
        flex: 1;
        min-width: 0;
        padding: 6px 10px;
        border: 0;
        background-color: transparent;
        font-size: 13px;
        color: var(--color-text-1);
        outline: none;

        &::placeholder {
          color: var(--color-text-3);
        }
      }
    }
  }

  // 窄屏：tab 单行不折字（仍放不下时横向滚动），搜索/排序与新建按钮另起一行铺满。
  // 此前 390px 下六个 tab 的文字被挤成竖排，搜索框与时间排序溢出后被卡片裁掉
  @media (max-width: 640px) {
    .tab-bar {
      flex-wrap: wrap;
      padding: 8px 12px 0;

      .tab-items {
        flex: 1 0 100%;
        gap: 2px;
        // 选中态下划线越界 2px 压在 tab 行边框上：滚动容器会裁掉越界部分，
        // 留等量内边距承接、再用负外边距抵消，下划线位置与宽屏一致
        padding-bottom: 2px;
        margin-bottom: -2px;
        overflow-x: auto;
        scrollbar-width: none;

        &::-webkit-scrollbar {
          display: none;
        }
      }

      .tab-item {
        flex-shrink: 0;
        padding: 10px 8px 12px;
        white-space: nowrap;
      }

      .tab-tools {
        flex: 1 0 100%;
        justify-content: flex-end;
        margin-left: 0;
        padding: 8px 0 12px;
      }

      .tab-tools .article-search {
        width: 100%;
      }
    }
  }

  .feed-empty {
    min-height: 240px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  // 失败态里的重试按钮：与首页 / 专栏列表页的空态动作钮同一形态（全局 .btn.primary，居中）
  .empty-action {
    display: block;
    margin: 12px auto 0;
  }
}
</style>
