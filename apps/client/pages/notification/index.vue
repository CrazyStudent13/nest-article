<!-- 通知中心页：左侧五分类竖栏（评论/赞和收藏/新增粉丝/更新通知/系统通知，均带未读数红标）+ 右侧列表；系统通知接 /api/system/notice/list（scope=mine 只回全员公告+发给我的定向通知，行级 unread 区分已读未读——未读标题深色带红点/已读变淡不加粗；支持按标题搜索：noticeTitle 模糊过滤是服务端既有能力，前端传参即用，搜索框与更新通知栏统一在左上防切 tab 跳边；严格逐条已读：进列表不标，点进详情页才标那一条（notice/detail.vue 调 /post/notify/read-notices）；举报反馈是 type=3 定向私密通知，红色「举报反馈」徽标区分；反馈回复是 type=4 定向私密通知（用户反馈的处理结果），绿色「反馈回复」徽标区分，不单开 tab；审核结果是 type=5 定向私密通知（文章审核通过/驳回），紫色「审核结果」徽标，行点击直达对应文章并补标已读）；评论栏双子栏——「收到的评论」接 /api/post/comment/received/list（他人评论我的文章/回复我的评论，掘金式接收流行骨架与更新通知统一（notify-head-row：动作短句 + 文章标题蓝色链接同行 + 时间压行尾；评论内容仍独立成段支持展开）），「我发表的」接 /api/post/comment/my/list（行骨架与收到的评论行统一：回复行动作句后带被回复原评论摘要、内容单行省略可展开、点击带 commentId 直达评论区定位，支持删除）；赞和收藏栏三子栏——「收到的赞」接 /api/post/like/received/list、「收到的评论赞」接 /api/post/commentLike/received/list（他人点赞我发表的评论：首行骨架与收到的赞一致，引用行放被点赞的评论内容并带 commentId 直达该评论；未读并入「赞」水位，进栏一并清）、「收到的收藏」接 /api/post/collection/received/list（他人把我的文章收进 ta 的公开收藏集，同款结构）；新增粉丝接 /api/post/follow/received/list（谁关注了我，行尾回关按钮三态）；更新通知栏接 /api/post/notify/update/list（订阅的专栏 + 关注的作者在订阅/关注后发布的新文章，按文章合并去重，行文案区分来源，支持按文章标题/作者昵称搜索）；右侧五 tab 各一张 Common/PanelCard 卡片（壳与头部栏规格收口在组件：#head-left 放筛选/子栏切换、#head-right 放操作，常驻不随空态隐藏；新增粉丝栏无可放控件放空头部插槽保节奏，2026-12-06 拍板封装）；互动四分类进入即逐栏清红标（赞和收藏栏一次推平 like+collect 两水位），系统通知不清；tab 状态同步 ?query，全站唯一通知入口（头部铃铛同款分类） -->
<template>
  <div class="notification-page">
    <div class="notice-panel">
      <!-- 左侧分类菜单 -->
      <aside class="notice-menu">
        <button
          v-for="cat in noticeCats"
          :key="cat.key"
          class="menu-item"
          :class="{ active: activeTab === cat.key }"
          type="button"
          @click="switchCat(cat.key)"
        >
          <span class="menu-icon" v-html="cat.icon" />
          {{ cat.label }}
          <!-- 未读数：与铃铛同源，进入对应分类栏即清（当前栏会先亮后清，掘金同款） -->
          <i v-if="catUnread(cat.key) > 0" class="menu-count">{{ catUnread(cat.key) > 99 ? '99+' : catUnread(cat.key) }}</i>
        </button>
      </aside>

      <!-- 右侧内容区：五 tab 各一张 CommonPanelCard（壳 + 头部栏规格统一收口在组件里） -->
      <!-- 系统通知：真实列表 -->
      <CommonPanelCard v-if="activeTab === 'system'" class="notice-panel-card">
        <template #head-left>
          <CommonSearchBox v-model="noticeKeyword" placeholder="搜索通知标题" :maxlength="50" />
        </template>
        <template #head-right>
          <!-- 全部已读：严格逐条模型的补充动作，一键清掉所有可见通知的未读（含搜索未命中的，计数为全局未读数） -->
          <button class="read-all-btn" type="button" :disabled="markingAll || !unread.system" @click="markAllRead">
            {{ markingAll ? '标记中…' : unread.system > 0 ? `全部已读（${unread.system}）` : '全部已读' }}
          </button>
        </template>
        <template v-if="notices.length">
            <NuxtLink
              v-for="item in notices"
              :key="item.noticeId"
              class="notice-item notice-item--compact notice-item--clickable"
              :to="noticeTarget(item)"
              @click="onNoticeClick(item)"
            >
              <div class="notice-head">
                <span class="notice-badge" :class="badgeClass(item.noticeType)">
                  {{ badgeLabel(item.noticeType) }}
                </span>
                <!-- 已读/未读行级区分：未读=标题深色+行尾红点（服务端按逐条已读标记回传 unread），本次访问可见、下次进入转已读 -->
                <h3 class="notice-title" :class="{ 'is-unread': item.unread }" :title="item.noticeTitle || '系统消息'">{{ item.noticeTitle || '系统消息' }}</h3>
                <i v-if="item.unread" class="notice-dot" />
                <time class="notice-time">{{ formatDateTime(item.createTime, 'YYYY-MM-DD HH:mm') }}</time>
                <svg class="notice-arrow" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </div>
            </NuxtLink>
          </template>
          <CommonEmptyState v-else-if="loading" text="加载中…" />
          <CommonEmptyState v-else-if="errorMsg">{{ errorMsg }}</CommonEmptyState>
          <CommonEmptyState v-else>{{ noticeSearchKeyword ? '没有匹配的通知，换个关键词试试' : '暂无系统通知' }}</CommonEmptyState>
        <template #foot>
          <CommonPagination :page="page" :total="total" :page-size="SYSTEM_NOTICE_PAGE_SIZE" @update:page="loadNotices" />
        </template>
      </CommonPanelCard>

      <!-- 评论：子栏切换（收到的评论默认 / 我发表的），铃铛红标数由「收到的评论」承接 -->
      <CommonPanelCard v-else-if="activeTab === 'comment'" class="notice-panel-card">
        <template #head-left>
          <button class="box-tab" :class="{ active: commentBox === 'received' }" type="button" @click="switchCommentBox('received')">收到的评论</button>
          <button class="box-tab" :class="{ active: commentBox === 'mine' }" type="button" @click="switchCommentBox('mine')">我发表的</button>
        </template>

          <!-- 收到的评论：掘金式接收流（头像+动作短句 / 评论内容 / 文章引用行 / 时间） -->
          <template v-if="commentBox === 'received'">
            <template v-if="receivedComments.length">
              <article v-for="row in receivedComments" :key="row.id" class="notice-item notify-item">
                <div class="notify-main">
                  <div class="notify-head-row">
                    <!-- 回复行：动作句后接被回复的原评论（整句随行宽单行省略，悬浮 title 看全文），不接文章名（文章入口走右侧封面） -->
                    <p v-if="row.parentId" class="notify-head notify-head--fluid">
                      <NuxtLink class="notify-user" :to="{ path: '/user/space', query: { id: String(row.userId) } }">
                        {{ row.nickName || '用户' }}
                      </NuxtLink>
                      <template v-if="row.replyUserId === currentUserId">回复了你的评论</template>
                      <template v-else>
                        回复了
                        <NuxtLink
                          v-if="row.replyUserId"
                          class="notify-user"
                          :to="{ path: '/user/space', query: { id: String(row.replyUserId) } }"
                        >
                          @{{ row.replyNickName || '未知用户' }}
                        </NuxtLink>
                        <span v-else class="notify-user is-missing">@{{ row.replyNickName || '未知用户' }}</span>
                        的评论
                      </template>
                      「<span class="head-quote" :title="row.parentContent || undefined">{{ row.parentContent || '原评论已删除' }}</span>」
                    </p>
                    <!-- 直接评论行：动作句后紧跟文章标题（蓝色链接，超长省略，已删文章不可点） -->
                    <template v-else>
                      <p class="notify-head">
                        <NuxtLink class="notify-user" :to="{ path: '/user/space', query: { id: String(row.userId) } }">
                          {{ row.nickName || '用户' }}
                        </NuxtLink>
                        评论了你的文章
                      </p>
                      <NuxtLink
                        v-if="row.articleTitle && row.articleId"
                        class="row-title"
                        :to="{ path: '/article/detail', query: { id: String(row.articleId) } }"
                      >
                        《{{ row.articleTitle }}》
                      </NuxtLink>
                      <span v-else class="row-title is-deleted">《文章已删除》</span>
                    </template>
                    <time class="row-time">{{ formatRelativeTime(row.createTime) }}</time>
                  </div>
                  <!-- 评论内容：引用行槽位单行省略，溢出才出右侧「展开」按钮（展开后多行全文）；点击跳转文章评论区并定位到本条评论 -->
                  <div class="quote-line">
                    <NuxtLink
                      class="notify-desc"
                      :to="{ path: '/article/detail', query: { id: String(row.articleId), commentId: String(row.id) } }"
                      :class="{ 'is-expanded': rowExpandMap[row.id] }"
                      :data-rid="row.id"
                      >{{ row.content }}</NuxtLink
                    >
                    <button
                      v-if="rowOverflowMap[row.id]"
                      class="notice-toggle"
                      type="button"
                      @click="toggleRowExpand(row.id)"
                    >
                      {{ rowExpandMap[row.id] ? '收起' : '展开' }}
                      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" :class="{ flip: rowExpandMap[row.id] }" aria-hidden="true">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </button>
                  </div>
                </div>
                <NuxtLink
                  v-if="row.articleCover && row.articleTitle && row.articleId"
                  class="notify-thumb"
                  :to="{ path: '/article/detail', query: { id: String(row.articleId) } }"
                >
                  <img :src="coverUrl(row.articleCover)" :alt="row.articleTitle" loading="lazy" />
                </NuxtLink>
              </article>
            </template>
            <CommonEmptyState v-else-if="receivedLoading" text="加载中…" />
            <CommonEmptyState v-else-if="receivedError">{{ receivedError }}</CommonEmptyState>
            <CommonEmptyState v-else>还没有收到评论，文章写得越多人气越旺</CommonEmptyState>
          </template>

          <!-- 我发表的评论与回复（服务端按当前登录人过滤）：行骨架与收到的评论行完全统一 -->
          <template v-else>
            <template v-if="myComments.length">
              <article v-for="row in myComments" :key="row.id" class="notice-item notify-item">
                <div class="notify-main">
                  <div class="notify-head-row">
                    <!-- 动作词用 CommonTag 标签强调（纯文字不起眼，2026-12-06 拍板）：评论=蓝 / 回复=橙 -->
                    <!-- 回复行：被回复的原评论随句内嵌（整句随行宽单行省略，悬浮 title 看全文） -->
                    <template v-if="row.parentId">
                      <CommonTag tone="warning" class="row-tag">回复</CommonTag>
                    <p class="notify-head notify-head--fluid">
                      <NuxtLink
                        v-if="row.replyUserId"
                        class="notify-user"
                        :to="{ path: '/user/space', query: { id: String(row.replyUserId) } }"
                      >
                        @{{ row.replyNickName || '未知用户' }}
                      </NuxtLink>
                      <span v-else class="notify-user is-missing">@{{ row.replyNickName || '未知用户' }}</span>
                      的评论「<span class="head-quote" :title="row.parentContent || undefined">{{ row.parentContent || '原评论已删除' }}</span>」
                    </p>
                    </template>
                    <!-- 直接评论行：文章标题蓝色链接同行（超长省略，已删文章不可点） -->
                    <template v-else>
                      <CommonTag tone="primary" class="row-tag">评论</CommonTag>
                      <NuxtLink
                        v-if="row.articleTitle && row.articleId"
                        class="row-title"
                        :to="{ path: '/article/detail', query: { id: String(row.articleId) } }"
                        target="_blank"
                      >
                        《{{ row.articleTitle }}》
                      </NuxtLink>
                      <span v-else class="row-title is-deleted">《文章已删除》</span>
                    </template>
                    <time class="row-time">{{ formatRelativeTime(row.createTime) }}</time>
                    <button class="comment-del" type="button" :disabled="deletingId === row.id" @click="removeMyComment(row)">
                      {{ deletingId === row.id ? '删除中…' : '删除' }}
                    </button>
                  </div>
                  <!-- 评论内容：引用行槽位单行省略 + 溢出展开；点击带 commentId 跳转评论区定位本条 -->
                  <div class="quote-line">
                    <NuxtLink
                      class="notify-desc"
                      :class="{ 'is-expanded': rowExpandMap[row.id] }"
                      :data-rid="row.id"
                      :to="{ path: '/article/detail', query: { id: String(row.articleId), commentId: String(row.id) } }"
                      >{{ row.content }}</NuxtLink
                    >
                    <button
                      v-if="rowOverflowMap[row.id]"
                      class="notice-toggle"
                      type="button"
                      @click="toggleRowExpand(row.id)"
                    >
                      {{ rowExpandMap[row.id] ? '收起' : '展开' }}
                      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" :class="{ flip: rowExpandMap[row.id] }" aria-hidden="true">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </button>
                  </div>
                </div>
              </article>
            </template>
            <CommonEmptyState v-else-if="commentLoading" text="加载中…" />
            <CommonEmptyState v-else-if="commentError">{{ commentError }}</CommonEmptyState>
            <CommonEmptyState v-else>暂无评论或回复，去文章页说两句吧</CommonEmptyState>
          </template>
        <!-- 双子栏分页互斥：foot 统一收口，随子栏切换各显各的 -->
        <template #foot>
          <CommonPagination v-if="commentBox === 'received'" :page="receivedPage" :total="receivedTotal" :page-size="PAGE_SIZE" @update:page="loadReceivedComments" />
          <CommonPagination v-else :page="commentPage" :total="commentTotal" :page-size="PAGE_SIZE" @update:page="loadMyComments" />
        </template>
      </CommonPanelCard>

      <!-- 赞和收藏：三子栏（收到的赞 / 收到的评论赞 / 收到的收藏），掘金式接收流：头像+动作短句 / 文章引用行 / 时间 -->
      <CommonPanelCard v-else-if="activeTab === 'like'" class="notice-panel-card notice-panel-card--like">
        <template #head-left>
          <button class="box-tab" :class="{ active: likeBox === 'like' }" type="button" @click="switchLikeBox('like')">收到的赞</button>
          <button class="box-tab" :class="{ active: likeBox === 'commentLike' }" type="button" @click="switchLikeBox('commentLike')">收到的评论赞</button>
          <button class="box-tab" :class="{ active: likeBox === 'collect' }" type="button" @click="switchLikeBox('collect')">收到的收藏</button>
        </template>

          <!-- 收到的赞 -->
          <template v-if="likeBox === 'like'">
            <template v-if="receivedLikes.length">
              <article v-for="row in receivedLikes" :key="row.id" class="notice-item notify-item">
                <div class="notify-main">
                  <!-- 行骨架与更新通知统一：动作句后紧跟文章标题（蓝色链接），时间压行尾；无头像（同更新行） -->
                  <div class="notify-head-row">
                    <p class="notify-head">
                      <NuxtLink class="notify-user" :to="{ path: '/user/space', query: { id: String(row.userId) } }">
                        {{ row.nickName || '用户' }}
                      </NuxtLink>
                      赞了你的文章
                    </p>
                    <NuxtLink
                      v-if="row.articleTitle && row.articleId"
                      class="row-title"
                      :to="{ path: '/article/detail', query: { id: String(row.articleId) } }"
                    >
                      《{{ row.articleTitle }}》
                    </NuxtLink>
                    <span v-else class="row-title is-deleted">《文章已删除》</span>
                    <time class="row-time">{{ formatRelativeTime(row.createTime) }}</time>
                  </div>
                  <!-- 文章简介：与更新通知行同款（单行省略），文章存活才展示 -->
                  <p v-if="row.articleDesc && row.articleTitle && row.articleId" class="notify-desc">{{ row.articleDesc }}</p>
                </div>
                <NuxtLink
                  v-if="row.articleCover && row.articleTitle && row.articleId"
                  class="notify-thumb"
                  :to="{ path: '/article/detail', query: { id: String(row.articleId) } }"
                >
                  <img :src="coverUrl(row.articleCover)" :alt="row.articleTitle" loading="lazy" />
                </NuxtLink>
              </article>
            </template>
            <CommonEmptyState v-else-if="likeLoading" text="加载中…" />
            <CommonEmptyState v-else-if="likeError">{{ likeError }}</CommonEmptyState>
            <CommonEmptyState v-else>还没有收到点赞，发布优质文章就会有互动了</CommonEmptyState>
          </template>

          <!-- 收到的评论赞：他人点赞我发表的评论。首行骨架与收到的赞一致（昵称 赞了你的评论 + 文章标题 + 时间），
               引用行放被点赞的评论内容（同收到的评论行：单行省略、溢出才出「展开」），点击带 commentId 直达该评论 -->
          <template v-else-if="likeBox === 'commentLike'">
            <template v-if="receivedCommentLikes.length">
              <article v-for="row in receivedCommentLikes" :key="row.id" class="notice-item notify-item">
                <div class="notify-main">
                  <div class="notify-head-row">
                    <p class="notify-head">
                      <NuxtLink class="notify-user" :to="{ path: '/user/space', query: { id: String(row.userId) } }">
                        {{ row.nickName || '用户' }}
                      </NuxtLink>
                      赞了你的评论
                    </p>
                    <NuxtLink
                      v-if="row.articleTitle && row.articleId"
                      class="row-title"
                      :to="{ path: '/article/detail', query: { id: String(row.articleId) } }"
                    >
                      《{{ row.articleTitle }}》
                    </NuxtLink>
                    <span v-else class="row-title is-deleted">《文章已删除》</span>
                    <time class="row-time">{{ formatRelativeTime(row.createTime) }}</time>
                  </div>
                  <!-- 被点赞的评论：引用行槽位单行省略；点击跳转文章评论区并定位到该评论 -->
                  <div class="quote-line">
                    <NuxtLink
                      class="notify-desc"
                      :to="{ path: '/article/detail', query: { id: String(row.articleId), commentId: String(row.commentId) } }"
                      :class="{ 'is-expanded': rowExpandMap[commentLikeRowKey(row.id)] }"
                      :data-rid="commentLikeRowKey(row.id)"
                      >{{ row.commentContent }}</NuxtLink
                    >
                    <button
                      v-if="rowOverflowMap[commentLikeRowKey(row.id)]"
                      class="notice-toggle"
                      type="button"
                      @click="toggleRowExpand(commentLikeRowKey(row.id))"
                    >
                      {{ rowExpandMap[commentLikeRowKey(row.id)] ? '收起' : '展开' }}
                      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" :class="{ flip: rowExpandMap[commentLikeRowKey(row.id)] }" aria-hidden="true">
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </button>
                  </div>
                </div>
                <NuxtLink
                  v-if="row.articleCover && row.articleTitle && row.articleId"
                  class="notify-thumb"
                  :to="{ path: '/article/detail', query: { id: String(row.articleId) } }"
                >
                  <img :src="coverUrl(row.articleCover)" :alt="row.articleTitle" loading="lazy" />
                </NuxtLink>
              </article>
            </template>
            <CommonEmptyState v-else-if="commentLikeLoading" text="加载中…" />
            <CommonEmptyState v-else-if="commentLikeError">{{ commentLikeError }}</CommonEmptyState>
            <CommonEmptyState v-else>还没有收到评论点赞，多参与讨论就会有互动了</CommonEmptyState>
          </template>

          <!-- 收到的收藏：他人把我的文章收进 ta 的公开收藏集（私密集不产生通知行） -->
          <template v-else>
            <template v-if="receivedCollects.length">
              <article v-for="row in receivedCollects" :key="row.id" class="notice-item notify-item">
                <div class="notify-main">
                  <!-- 行骨架与更新通知统一；句子形态（2026-12-06 拍板）：将《文章标题》收进了《收藏集》——
                       标题替换「你的文章」字样融入动作句，蓝链接随句内嵌；无头像（同更新行） -->
                  <div class="notify-head-row">
                    <p class="notify-head notify-head--fluid">
                      <NuxtLink class="notify-user" :to="{ path: '/user/space', query: { id: String(row.userId) } }">
                        {{ row.nickName || '用户' }}
                      </NuxtLink>
                      将
                      <NuxtLink
                        v-if="row.articleTitle && row.articleId"
                        class="notify-quote-inline"
                        :to="{ path: '/article/detail', query: { id: String(row.articleId) } }"
                      >
                        《{{ row.articleTitle }}》
                      </NuxtLink>
                      <span v-else class="notify-quote-inline is-deleted">《文章已删除》</span>
                      收进了
                      <NuxtLink
                        v-if="row.collectionId"
                        class="notify-quote-inline"
                        :to="{ path: '/collect/detail', query: { id: String(row.collectionId) } }"
                      >
                        《{{ row.collectionName || '收藏集' }}》
                      </NuxtLink>
                    </p>
                    <time class="row-time">{{ formatRelativeTime(row.createTime) }}</time>
                  </div>
                  <!-- 文章简介：与更新通知行同款（单行省略），文章存活才展示 -->
                  <p v-if="row.articleDesc && row.articleTitle && row.articleId" class="notify-desc">{{ row.articleDesc }}</p>
                </div>
                <NuxtLink
                  v-if="row.articleCover && row.articleTitle && row.articleId"
                  class="notify-thumb"
                  :to="{ path: '/article/detail', query: { id: String(row.articleId) } }"
                >
                  <img :src="coverUrl(row.articleCover)" :alt="row.articleTitle" loading="lazy" />
                </NuxtLink>
              </article>
            </template>
            <CommonEmptyState v-else-if="collectLoading" text="加载中…" />
            <CommonEmptyState v-else-if="collectError">{{ collectError }}</CommonEmptyState>
            <CommonEmptyState v-else>还没有收到收藏，发布优质内容等着被收进别人的收藏集吧</CommonEmptyState>
          </template>
        <!-- 三子栏分页互斥：foot 统一收口，随子栏切换各显各的 -->
        <template #foot>
          <CommonPagination v-if="likeBox === 'like'" :page="likePage" :total="likeTotal" :page-size="PAGE_SIZE" @update:page="loadReceivedLikes" />
          <CommonPagination v-else-if="likeBox === 'commentLike'" :page="commentLikePage" :total="commentLikeTotal" :page-size="PAGE_SIZE" @update:page="loadReceivedCommentLikes" />
          <CommonPagination v-else :page="collectPage" :total="collectTotal" :page-size="PAGE_SIZE" @update:page="loadReceivedCollects" />
        </template>
      </CommonPanelCard>

      <!-- 新增粉丝：谁关注了我（掘金式接收流），未回关的条目行尾即「回关」按钮 -->
      <CommonPanelCard v-else-if="activeTab === 'follower'" class="notice-panel-card">
        <!-- 本栏无筛选无操作，仍放空头部插槽占出同款头部栏：五 tab 顶部节奏一致，列表起始高度统一 -->
        <template #head-left />
        <template v-if="receivedFollows.length">
            <article v-for="row in receivedFollows" :key="row.id" class="notice-item notify-item">
              <NuxtLink class="notify-avatar" :to="{ path: '/user/space', query: { id: String(row.userId) } }">
                <img v-if="row.avatar" :src="coverUrl(row.avatar)" :alt="row.nickName" loading="lazy" />
                <span v-else class="avatar-fallback">{{ (row.nickName || '用').slice(0, 1) }}</span>
              </NuxtLink>
              <div class="notify-main">
                <p class="notify-head">
                  <NuxtLink class="notify-user" :to="{ path: '/user/space', query: { id: String(row.userId) } }">
                    {{ row.nickName || '用户' }}
                  </NuxtLink>
                  关注了你
                </p>
                <time class="notify-time">{{ formatRelativeTime(row.followTime) }}</time>
              </div>
              <!-- 回关按钮：mutual=互相关注 none=回关（following 态在本栏行构造上不出现） -->
              <div class="row-follow" @click.stop>
                <FollowButton :target-user-id="row.userId" :state="row.followState" size="small" @change="(payload) => onFollowRowChange(row, payload)" />
              </div>
            </article>
          </template>
          <CommonEmptyState v-else-if="followLoading" text="加载中…" />
          <CommonEmptyState v-else-if="followError">{{ followError }}</CommonEmptyState>
          <CommonEmptyState v-else>还没有粉丝，发布优质内容就会有人关注你</CommonEmptyState>
        <template #foot>
          <CommonPagination :page="followPage" :total="followTotal" :page-size="PAGE_SIZE" @update:page="loadReceivedFollows" />
        </template>
      </CommonPanelCard>

      <!-- 更新通知：订阅的专栏 + 关注的作者在订阅/关注之后发布的新文章（老文章归入专栏不算更新） -->
      <CommonPanelCard v-else-if="activeTab === 'update'" class="notice-panel-card notice-panel-card--update">
        <template #head-left>
          <CommonSearchBox v-model="updateKeyword" placeholder="搜索文章标题或作者昵称" />
        </template>
        <template v-if="updates.length">
              <article v-for="row in updates" :key="row.articleId" class="notice-item notify-item">
              <div class="notify-main">
                <div class="notify-head-row">
                  <p class="notify-head">
                    <!-- 两类来源同一列表：专栏订阅命中优先展示专栏入口，否则展示关注作者 -->
                    <template v-if="row.viaSubject">
                      订阅的专栏
                      <NuxtLink class="notify-user" :to="{ path: '/column/detail', query: { id: String(row.subjectId) } }">
                        《{{ row.subjectTitle }}》
                      </NuxtLink>
                      发布了新文章
                    </template>
                    <template v-else>
                      <NuxtLink
                        v-if="row.authorId"
                        class="notify-user"
                        :to="{ path: '/user/space', query: { id: String(row.authorId) } }"
                      >
                        {{ row.author || '关注的作者' }}
                      </NuxtLink>
                      <span v-else class="notify-user is-missing">{{ row.author || '关注的作者' }}</span>
                      发布了新文章
                    </template>
                  </p>
                  <!-- 文章标题与动作短句同一行；超长省略，已删文章不可点 -->
                  <NuxtLink
                    v-if="row.articleTitle && row.articleId"
                    class="row-title"
                    :to="{ path: '/article/detail', query: { id: String(row.articleId) } }"
                  >
                    《{{ row.articleTitle }}》
                  </NuxtLink>
                  <span v-else class="row-title is-deleted">《文章已删除》</span>
                  <!-- 时间压到首行行尾，省掉独立时间行，一页 10 条尽量不出现滚动 -->
                  <time class="row-time">{{ formatRelativeTime(row.publishTime) }}</time>
                </div>
                <!-- 简介占原标题位置（左竖线引用块），口径同信息流卡片单行省略 -->
                <p v-if="row.articleDesc && row.articleTitle && row.articleId" class="notify-desc">{{ row.articleDesc }}</p>
              </div>
              <NuxtLink
                v-if="row.articleCover && row.articleTitle && row.articleId"
                class="notify-thumb"
                :to="{ path: '/article/detail', query: { id: String(row.articleId) } }"
              >
                <img :src="coverUrl(row.articleCover)" :alt="row.articleTitle" loading="lazy" />
              </NuxtLink>
            </article>
          </template>
          <CommonEmptyState v-else-if="updateLoading" text="加载中…" />
          <CommonEmptyState v-else-if="updateError">{{ updateError }}</CommonEmptyState>
          <CommonEmptyState v-else>
            {{ updateSearchKeyword ? '没有匹配的更新，换个关键词试试' : '还没有更新，订阅专栏或关注作者后新文章会在这里提醒你' }}
          </CommonEmptyState>
        <!-- pin：foot 区自身 margin-top:auto 吸底（卡片纵向 flex），短列表时分页不漂移 -->
        <template #foot>
          <CommonPagination pin align="right" :page="updatePage" :total="updateTotal" :page-size="PAGE_SIZE" @update:page="loadUpdates" />
        </template>
      </CommonPanelCard>
    </div>
  </div>
</template>

<script setup lang="ts">
import { formatDateTime, formatRelativeTime } from '@nest-article/utils'
import type { MyCommentItem, ReceivedCollectItem, ReceivedCommentItem, ReceivedCommentLikeItem, ReceivedFollowItem, ReceivedLikeItem, UpdateNoticeItem, ViewerFollowState } from '@nest-article/shared'
import type { NoticeItem, NoticeTab } from '~/composables/social/useNotice'

// 登录守卫走 auth middleware：未登录弹登录框并回首页，数据加载保持在组件内（守卫先行不发必 401 的请求）
definePageMeta({
  middleware: 'auth'
})

// ---------- 分类清单：与头部铃铛下拉同源（useNotice 的 NOTICE_CATS），这里带 icon 渲染左侧竖栏 ----------
const noticeCats = NOTICE_CATS

const route = useRoute()
const config = useRuntimeConfig()

// 头像/封面统一补全服务端前缀（相对路径直出会 404）
const coverUrl = (path?: string | null) => toCoverUrl(config.public.apiBase, path)

// ---------- tab 状态：?tab= 同步（非法值回落系统通知），铃铛下拉可带分类直达 ----------
const normalizeTab = (value: unknown): NoticeTab => {
  const key = String(value || 'system')
  return (noticeCats.find((cat) => cat.key === key)?.key || 'system') as NoticeTab
}

const activeTab = ref<NoticeTab>(normalizeTab(route.query.tab))
const activeCat = computed(() => noticeCats.find((cat) => cat.key === activeTab.value) || noticeCats[noticeCats.length - 1]!)

watch(
  () => route.query.tab,
  (value) => {
    activeTab.value = normalizeTab(value)
  }
)

const switchCat = (key: NoticeTab) => {
  if (key === activeTab.value) {
    return
  }
  return navigateTo({ path: '/notification', query: key === 'system' ? {} : { tab: key } })
}

// ---------- 系统通知列表：分页拉取，服务端按 status='0' 过滤已关闭公告；403 等业务错误降级为空态提示 ----------
const { fetchNotices, fetchMyComments } = useNotice()
// markNoticesRead 不在本页用于普通读取：系统通知严格逐条已读，仅详情页标单条（notice/detail.vue）；
// 审核结果行直达文章时在本页补标该条（见 onNoticeClick），本页「全部已读」走 markAllNoticesRead
const { unread, markRead, markAllNoticesRead, markNoticesRead, refreshBadge, fetchReceivedComments, fetchUpdates } = useNotify()
const { user } = useUser()

// 当前登录人 id：收到的评论行判定「回复了我的评论」用
const currentUserId = computed(() => user.value?.userId ?? null)

// 菜单未读数：与铃铛同源（赞和收藏栏合并展示赞+收藏未读，新增粉丝/系统通知栏各自单独计）
const catUnread = (key: NoticeTab) => {
  if (key === 'comment') {
    return unread.value.comment
  }
  if (key === 'like') {
    return unread.value.like + unread.value.collect
  }
  if (key === 'follower') {
    return unread.value.follow
  }
  if (key === 'update') {
    return unread.value.update
  }
  if (key === 'system') {
    return unread.value.system
  }
  return 0
}

// 分类栏进入即清该栏红标（水位推至当前）：评论/赞和收藏/新增粉丝/更新通知逐栏清；
// 系统通知是逐条已读模型——进栏不清，加载本页后按行标已读（见 loadSystemPage），角标随刷新回落
// 赞和收藏栏同时推平 like 与 collect 两个水位（红标为两者合计，进入即全清）
const onTabEnter = (tab: NoticeTab) => {
  if (tab === 'comment') {
    markRead('comment').catch(() => {})
  }
  if (tab === 'like') {
    markRead('like').catch(() => {})
    markRead('collect').catch(() => {})
  }
  if (tab === 'follower') {
    markRead('follow').catch(() => {})
  }
  if (tab === 'update') {
    markRead('update').catch(() => {})
  }
}

const PAGE_SIZE = 10
// 系统通知是单行紧凑列表，每页多放一些：14 条未读不再拆两页；其他互动通知栏仍维持 10 条
const SYSTEM_NOTICE_PAGE_SIZE = 20

// ---------- 六个列表共用 usePagedList：页码/总数/加载态/错误态/请求序号都在里面，页面只管「何时加载哪一页」----------
// 翻页走分页器的 update:page → load(页码)，切分类/子栏走 reload()（回第一页）；不再 watch 页码自动加载，
// 所以「重置页码 + 显式加载」每次切换只发一发请求。解构出的名字与模板一一对应

// 系统通知列表：服务端按 status='0' 过滤已关闭公告 + scope=mine 逐条回传 unread；403 等业务错误降级为空态提示。
// 严格逐条已读：进列表页不标已读，只有点进详情页才标那一条（见 notice/detail.vue）
// 搜索按通知标题：输入防抖 400ms 后生效（与更新通知一致），生效即回第一页；服务端 list 接口已有 noticeTitle
// 模糊过滤（管理端在用），前台叠加 scope=mine 直接传参，服务端零改动；DTO 限 50 字符，输入框同限防 400
const noticeKeyword = ref('')
const noticeSearchKeyword = ref('')
let noticeSearchTimer: ReturnType<typeof setTimeout> | null = null
watch(noticeKeyword, (value) => {
  if (noticeSearchTimer) {
    clearTimeout(noticeSearchTimer)
  }
  noticeSearchTimer = setTimeout(() => {
    noticeSearchKeyword.value = value.trim()
  }, 400)
})

const noticeList = usePagedList<NoticeItem>(
  (params) =>
    fetchNotices({
      ...params,
      status: '0',
      ...(noticeSearchKeyword.value ? { noticeTitle: noticeSearchKeyword.value } : {})
    }),
  { pageSize: SYSTEM_NOTICE_PAGE_SIZE, errorMsg: '通知加载失败' }
)
const { page, total, list: notices, loading, error: errorMsg } = noticeList
const loadNotices = noticeList.load

// 关键词生效（防抖落定）后回第一页重拉；退出/换号后不重拉，避免冒 401（与更新通知搜索同款）
watch(noticeSearchKeyword, () => {
  if (currentUserId.value !== null) {
    noticeList.reload()
  }
})

// 一键全部已读：清掉所有可见通知（全员公告 + 发给我的定向通知）的未读，成功后刷新角标并重拉列表
const markingAll = ref(false)
const markAllRead = async () => {
  if (markingAll.value) {
    return
  }
  markingAll.value = true
  try {
    await markAllNoticesRead()
    showToast('已全部标为已读', 'success')
    refreshBadge()
    noticeList.reload()
  } catch (error: any) {
    showToast(error?.message || '操作失败，请稍后再试', 'error')
  } finally {
    markingAll.value = false
  }
}

// ---------- 收到的评论（评论栏默认子页）：他人评论我的文章/回复我的评论，掘金式接收流 ----------
const commentBox = ref<'received' | 'mine'>('received')

const receivedList = usePagedList<ReceivedCommentItem>((params) => fetchReceivedComments(params), {
  pageSize: PAGE_SIZE,
  errorMsg: '评论加载失败'
})
const { page: receivedPage, total: receivedTotal, list: receivedComments, loading: receivedLoading, error: receivedError } = receivedList
const loadReceivedComments = receivedList.load

// 子栏切换：重置到第一页并按需加载（切走的子页在切回时再拉，保证数据新鲜）
const switchCommentBox = (box: 'received' | 'mine') => {
  if (commentBox.value === box) {
    return
  }
  commentBox.value = box
  if (box === 'received') {
    receivedList.reload()
  } else {
    loadMyComments(1)
  }
}

// ---------- 我的评论列表（评论 tab）：分页拉取当前登录人的评论与回复，删除后重拉保证计数准确 ----------
const { deleteComment } = useComment()

const myCommentList = usePagedList<MyCommentItem>((params) => fetchMyComments(params), {
  pageSize: PAGE_SIZE,
  errorMsg: '评论加载失败'
})
const { page: commentPage, total: commentTotal, list: myComments, loading: commentLoading, error: commentError } = myCommentList
const deletingId = ref<number | null>(null)

// 传页码即翻到该页；不传为重拉当前页，传 1 为回第一页（切子栏/切分类）
// 内容溢出量测由下方列表引用 watch 统一驱动（翻页/重拉/切子栏回切/删除后重拉都覆盖）
const loadMyComments = async (target?: number) => {
  await myCommentList.load(target)
}

// ---------- 通知行内容展开/收起（收到的评论行 / 我发表行 / 收到的评论赞行共用）：默认单行省略，渲染后量
// scrollWidth，「展开」按钮只在内容单行放不下时出现；展开状态按行 key 保留。
// 评论行与我发表行用评论 id，两子栏同源、可共用展开态；收到的评论赞是另一张表（post_comment_like）的主键，
// 与评论 id 会重号，所以加前缀区分——否则在一栏展开的行，切到另一栏遇到同号行会无故处于展开态
const rowExpandMap = ref<Record<string, boolean>>({})
const rowOverflowMap = ref<Record<string, boolean>>({})

const commentLikeRowKey = (likeId: number) => `cl-${likeId}`

const measureRowOverflow = () => {
  const map: Record<string, boolean> = {}
  document.querySelectorAll<HTMLElement>('.notify-desc[data-rid]').forEach((el) => {
    const rid = el.dataset.rid
    if (rid) {
      map[rid] = el.scrollWidth > el.clientWidth + 1
    }
  })
  rowOverflowMap.value = map
}

const toggleRowExpand = (key: string | number) => {
  rowExpandMap.value = { ...rowExpandMap.value, [key]: !rowExpandMap.value[key] }
}

// 列表引用变化（翻页/重拉/切子栏回切/删除后重拉）后等渲染完成再量
watch([receivedComments, myComments], () => {
  nextTick().then(measureRowOverflow)
})

const removeMyComment = async (row: MyCommentItem) => {
  if (deletingId.value) {
    return
  }
  const confirmed = await confirmAction({
    title: '删除评论',
    message: '确定删除这条评论吗？其下的回复也会一并删除。',
    confirmText: '删除',
    danger: true
  })
  if (!confirmed) {
    return
  }
  deletingId.value = row.id
  try {
    await deleteComment(row.id)
    showToast('评论已删除', 'success')
    // 服务端会级联删除其全部后代,行数与总数以重拉结果为准
    loadMyComments()
  } catch (error: any) {
    showToast(error?.message || '删除失败，请稍后再试', 'error')
  } finally {
    deletingId.value = null
  }
}

// ---------- 收到的赞 / 收到的评论赞 / 收到的收藏（赞和收藏 tab 三子栏）：服务端按登录态过滤，最新在前 ----------
type LikeBox = 'like' | 'commentLike' | 'collect'

const likeBox = ref<LikeBox>('like')

const { fetchReceivedLikes } = useLike()
const { fetchReceivedCommentLikes } = useCommentLike()
const { fetchReceivedCollects } = useCollect()

const likeList = usePagedList<ReceivedLikeItem>((params) => fetchReceivedLikes(params), {
  pageSize: PAGE_SIZE,
  errorMsg: '点赞列表加载失败'
})
const { page: likePage, total: likeTotal, list: receivedLikes, loading: likeLoading, error: likeError } = likeList
const loadReceivedLikes = likeList.load

// 收到的评论赞：他人点赞我发表的评论（与收到的赞并列的独立列表，未读角标同属「赞」水位）
const commentLikeList = usePagedList<ReceivedCommentLikeItem>((params) => fetchReceivedCommentLikes(params), {
  pageSize: PAGE_SIZE,
  errorMsg: '评论点赞列表加载失败'
})
const { page: commentLikePage, total: commentLikeTotal, list: receivedCommentLikes, loading: commentLikeLoading, error: commentLikeError } = commentLikeList
const loadReceivedCommentLikes = commentLikeList.load

// 收到的评论赞行的引用行与评论行同款（单行省略、溢出才出「展开」）：列表变化后等渲染完成再量
watch(receivedCommentLikes, () => {
  nextTick().then(measureRowOverflow)
})

const collectList = usePagedList<ReceivedCollectItem>((params) => fetchReceivedCollects(params), {
  pageSize: PAGE_SIZE,
  errorMsg: '收藏列表加载失败'
})
const { page: collectPage, total: collectTotal, list: receivedCollects, loading: collectLoading, error: collectError } = collectList
const loadReceivedCollects = collectList.load

// 子栏切换：重置到第一页并重拉（切走的子页在切回时再拉，保证数据新鲜）
const switchLikeBox = (box: LikeBox) => {
  if (likeBox.value === box) {
    return
  }
  likeBox.value = box
  reloadLikeBox()
}

// 重拉当前子栏（首屏进入 / 切回本栏共用）：三子栏各有独立分页，每次只发当前子栏的那一发
const reloadLikeBox = () => {
  if (likeBox.value === 'like') {
    likeList.reload()
  } else if (likeBox.value === 'commentLike') {
    commentLikeList.reload()
  } else {
    collectList.reload()
  }
}

// ---------- 收到的关注（新增粉丝 tab）：谁关注了我，服务端按登录态过滤，最新在前 ----------
const { fetchReceivedFollows } = useFollow()

const followNoticeList = usePagedList<ReceivedFollowItem>((params) => fetchReceivedFollows(params), {
  pageSize: PAGE_SIZE,
  errorMsg: '关注列表加载失败'
})
const { page: followPage, total: followTotal, list: receivedFollows, loading: followLoading, error: followError } = followNoticeList
const loadReceivedFollows = followNoticeList.load

// 回关按钮动作后回写行状态（不直改 props 由页面兜着，本页直接改行对象引用即可）
const onFollowRowChange = (row: ReceivedFollowItem, payload: { state: ViewerFollowState; fanNum: number }) => {
  row.followState = payload.state
}

// ---------- 更新通知（更新通知 tab）：订阅的专栏 + 关注的作者在订阅/关注后发布的新文章，按发布时间倒序 ----------
// 搜索按文章标题 / 作者昵称：输入防抖 400ms 后生效（与关注管理一致），生效即回第一页
const updateKeyword = ref('')
const updateSearchKeyword = ref('')
let updateSearchTimer: ReturnType<typeof setTimeout> | null = null
watch(updateKeyword, (value) => {
  if (updateSearchTimer) {
    clearTimeout(updateSearchTimer)
  }
  updateSearchTimer = setTimeout(() => {
    updateSearchKeyword.value = value.trim()
  }, 400)
})

const updateList = usePagedList<UpdateNoticeItem>(
  (params) => fetchUpdates({ ...params, ...(updateSearchKeyword.value ? { keyword: updateSearchKeyword.value } : {}) }),
  {
    pageSize: PAGE_SIZE,
    errorMsg: '更新通知加载失败'
  }
)
const {
  page: updatePage,
  total: updateTotal,
  list: updates,
  loading: updateLoading,
  error: updateError
} = updateList
const loadUpdates = updateList.load

// 关键词生效（防抖落定）后回第一页重拉；退出/换号后不重拉，避免冒 401
watch(updateSearchKeyword, () => {
  if (currentUserId.value !== null) {
    updateList.reload()
  }
})

// 加载当前分类栏（按子栏）：首屏（登录守卫之后）与切分类共用，每次只发当前栏的那一发
const reloadActiveTab = () => {
  if (activeTab.value === 'system') {
    noticeList.reload()
  } else if (activeTab.value === 'comment') {
    // 两子栏都有独立分页，只重拉当前子栏；切走的子栏在切回时经 switchCommentBox 重拉
    if (commentBox.value === 'received') {
      receivedList.reload()
    } else {
      loadMyComments(1)
    }
  } else if (activeTab.value === 'like') {
    // 三子栏独立分页，同上
    reloadLikeBox()
  } else if (activeTab.value === 'follower') {
    followNoticeList.reload()
  } else if (activeTab.value === 'update') {
    updateList.reload()
  }
}

// 清空所有分类栏列表并作废在飞请求（退出或换号时调用，防止旧账号通知残留串号）
const resetAllLists = () => {
  noticeList.reset()
  receivedList.reset()
  myCommentList.reset()
  likeList.reset()
  commentLikeList.reset()
  collectList.reset()
  followNoticeList.reset()
  updateList.reset()
  if (updateSearchTimer) {
    clearTimeout(updateSearchTimer)
    updateSearchTimer = null
  }
  updateKeyword.value = ''
  updateSearchKeyword.value = ''
  if (noticeSearchTimer) {
    clearTimeout(noticeSearchTimer)
    noticeSearchTimer = null
  }
  noticeKeyword.value = ''
  noticeSearchKeyword.value = ''
  rowExpandMap.value = {}
  rowOverflowMap.value = {}
}

// 切分类栏：进入即清红标，并回到第一页重拉
watch(activeTab, (tab) => {
  if (currentUserId.value === null) {
    return
  }
  onTabEnter(tab)
  reloadActiveTab()
})

// 登录态 / 账号切换：退出清空各 tab 列表与加载状态，换号后重新拉取当前 tab
watch(currentUserId, (newId, oldId) => {
  if (newId === oldId) {
    return
  }
  resetAllLists()
  if (newId !== null) {
    onTabEnter(activeTab.value)
    reloadActiveTab()
  }
})

// 系统通知徽标：6 账号处罚（警示红）/ 3 举报反馈（红）/ 4 反馈回复（绿）/ 5 审核结果（紫）/ 2 公告（橙）/ 其余=通知（蓝）
const badgeClass = (noticeType: string) =>
  noticeType === '6' ? 'is-restriction' : noticeType === '3' ? 'is-report' : noticeType === '4' ? 'is-feedback' : noticeType === '5' ? 'is-audit' : noticeType === '2' ? 'is-announce' : 'is-info'
const badgeLabel = (noticeType: string) =>
  noticeType === '6' ? '账号处罚' : noticeType === '3' ? '举报反馈' : noticeType === '4' ? '反馈回复' : noticeType === '5' ? '审核结果' : noticeType === '2' ? '公告' : '通知'

// 审核结果通知（type=5）：正文里带站内文章链接（服务端未回传结构化文章 id），行点击直达对应文章；
// 取不到链接（老通知/文章已删）时退回通知详情，不丢「未通过原因」等正文
const AUDIT_ARTICLE_ID_RE = /\/article\/detail\?id=(\d+)/
const auditArticleId = (item: NoticeItem) =>
  item.noticeType === '5' ? (item.noticeContent || '').match(AUDIT_ARTICLE_ID_RE)?.[1] || '' : ''
const noticeTarget = (item: NoticeItem) => {
  const articleId = auditArticleId(item)
  return articleId
    ? { path: '/article/detail', query: { id: articleId } }
    : { path: '/notice/detail', query: { id: String(item.noticeId) } }
}

// 直达文章时补标该条已读（普通路径进通知详情才标），避免列表红点残留
const onNoticeClick = (item: NoticeItem) => {
  if (auditArticleId(item)) {
    markNoticesRead([item.noticeId]).then(refreshBadge).catch(() => {})
  }
}

// ---------- 首屏加载：登录守卫已由 auth middleware 先行（未登录不会到达这里），避免发一轮必然 401 的请求 ----------
onMounted(() => {
  if (currentUserId.value === null) {
    return
  }
  // 直达分类栏（?tab=comment/like）时同样逐栏清红标
  onTabEnter(activeTab.value)
  reloadActiveTab()
})
</script>

<style lang="less" scoped>
// 宽度交给 default 布局的 app-main（1100px 容器，与头部 logo/退出同缘对齐），页面只做垂直微调
// 高度撑满视口剩余空间：100vh - 头部61 - app-main 上下padding 64 - 页面自身 padding 12
.notification-page {
  // 通知中心是高密度工具页：负外边距吃掉全局 app-main 的 24px 顶距大头，头部→面板只留 8px 呼吸
  // （2026-12-06 拍板「高度间距极度省」）；min-height 让页面底边贴合 app-main 内容底
  // （100vh - 头部下沿余量与全局底 padding 40px：实测 109px）
  margin-top: -16px;
  min-height: calc(100vh - 109px);
  display: flex;
  flex-direction: column;
  padding: 0 0 8px;
}

.notice-panel {
  flex: 1;
  // 左菜单与右列表两张独立卡片、中间 16px 间距——对齐站点「多卡片+间距」的模块语言；stretch 等高拉满
  display: flex;
  align-items: stretch;
  gap: 16px;
}

// 左侧分类竖栏（与设置页 200px 菜单同规格），高度贴合菜单内容
.notice-menu {
  flex-shrink: 0;
  width: 200px;
  padding: 12px 8px;
  background-color: var(--color-surface);
  border: 1px solid var(--color-border-light);
  border-radius: var(--radius-md);

  .menu-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 10px 14px;
    border: 0;
    border-radius: var(--radius-sm);
    background-color: transparent;
    font-size: 14px;
    color: var(--color-text-2);
    text-align: left;
    cursor: pointer;
    transition:
      color 0.2s ease,
      background-color 0.2s ease;

    .menu-icon {
      display: flex;
      align-items: center;
      color: var(--color-text-3);
      transition: color 0.2s ease;
    }

    &:hover {
      color: var(--color-text-1);
      background-color: var(--color-bg);
    }

    &.active {
      color: var(--color-primary);
      background-color: var(--color-primary-light);
      font-weight: 500;

      .menu-icon {
        color: var(--color-primary);
      }
    }

    // 未读数：右侧小圆角红标（与铃铛/头部面板同色系）
    .menu-count {
      margin-left: auto;
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      border-radius: var(--radius-full);
      background-color: #f04142;
      font-size: 11px;
      line-height: 18px;
      font-style: normal;
      font-weight: 500;
      color: #fff;
      text-align: center;
      box-sizing: border-box;
    }
  }
}

// 卡片宿主：壳与头部栏规格在 Common/PanelCard 组件内，这里只管页面布局位
// （原 .notice-main 卡片壳/.panel-head 头部栏已收编进组件；--system 的 14px padding-top 是
// 无头部栏时代「首行与左菜单对齐」的遗留，曾把头部栏从面板顶下推 14px 造成 tab 间距不一致，已根除）
.notice-panel-card {
  flex: 1;
  min-width: 0;

  // 更新通知：卡片内纵向布局，分页用 pin 吸在卡片右下角（见 Common/Pagination）
  &--update {
    display: flex;
    flex-direction: column;
  }

  // 赞和收藏栏：三个子栏 pill 在 320px 级宽度放不进一行，头部左区允许整组换行（pill 自身不折字，见 .box-tab）；
  // 只挂在本栏，不改共享卡片的头部容器
  &--like :deep(.panel-card-head-left) {
    flex-wrap: wrap;
    row-gap: 4px;
  }
}

// 评论/赞和收藏栏子切换 pill：页头胶囊组，同左菜单 active 视觉（插槽内容属父作用域，页面级样式直接命中）
// 标签不折行、pill 不压缩：窄屏放不下时整个 pill 换到下一行（否则「收到的评论赞」会被拆成「收到的评 / 论赞」）；
// 极窄屏收紧内边距，360px 及以上三个 pill 仍同行
.box-tab {
  flex-shrink: 0;
  padding: 4px 12px;
  white-space: nowrap;
  border: 0;
  border-radius: var(--radius-sm);
  background-color: transparent;
  font-size: 13px;
  color: var(--color-text-2);
  cursor: pointer;
  transition:
    color 0.2s ease,
    background-color 0.2s ease;

  @media (max-width: 400px) {
    padding: 4px 8px;
  }

  &:hover {
    color: var(--color-text-1);
    background-color: var(--color-bg);
  }

  &.active {
    color: var(--color-primary);
    background-color: var(--color-primary-light);
    font-weight: 500;
  }
}

// 系统通知栏「全部已读」：文字链接形态
.read-all-btn {
  padding: 0;
  border: 0;
  background-color: transparent;
  font-size: 13px;
  color: var(--color-primary);
  cursor: pointer;
  transition: color 0.2s ease;

  &:hover:not(:disabled) {
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  &:disabled {
    color: var(--color-text-3);
    cursor: not-allowed;
  }
}

.notice-item {
  // 上下 10px：更新/评论/赞和收藏行骨架统一后的公共压缩规格（单行约 72px，一页 10 条尽量少滚动）
  padding: 10px 20px;

  & + .notice-item {
    border-top: 1px solid var(--color-border-light);
  }

  // 系统通知只有单行标题，收紧上下留白让同屏容纳更多条目
  &--compact {
    padding: 8px 20px;
  }

  // 可点击行（NuxtLink）：悬浮/键盘聚焦给出反馈，跳转独立通知详情页
  &--clickable {
    display: block;
    cursor: pointer;
    transition: background-color 0.2s ease;

    &:hover,
    &:focus-visible {
      background-color: var(--color-bg);
      outline: none;
    }

    &:hover .notice-arrow,
    &:focus-visible .notice-arrow {
      color: var(--color-primary);
    }
  }
}

// 收到的评论/赞：掘金式接收流——头像+动作短句 / 评论内容 / 文章引用行 / 时间
.notify-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;

  .notify-avatar {
    flex-shrink: 0;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    overflow: hidden;

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }

    .avatar-fallback {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
      background-color: var(--color-primary-light);
      font-size: 14px;
      color: var(--color-primary);
    }
  }

  .notify-main {
    flex: 1;
    min-width: 0;
  }

  .notify-head {
    margin: 0;
    font-size: 15px;
    line-height: 22px;
    color: var(--color-text-1);

    // 昵称走主题蓝与动作文案/正文做颜色区分（链接语义），悬浮加下划线
    .notify-user {
      margin-right: 4px;
      color: var(--color-primary);
      transition: color 0.2s ease;

      // 目标用户已删除时无链接可跳，降级灰字且不展示悬浮下划线
      &.is-missing {
        color: var(--color-text-3);
        cursor: default;

        &:hover {
          text-decoration: none;
        }
      }

      &:hover {
        text-decoration: underline;
        text-underline-offset: 2px;
      }
    }
  }

  // 行首行下的引用行摘要（左竖线引用块）：更新行放文章简介、收到的评论行放评论内容（2026-12-06 拍板
  // 用评论替换简介，不另拉文章简介——标题链接已指明文章），口径同信息流卡片单行省略
  .notify-desc {
    margin: 6px 0 0;
    padding-left: 10px;
    border-left: 2px solid var(--color-border);
    font-size: 13px;
    line-height: 22px;
    color: var(--color-text-2);
    overflow: hidden;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 1;

    // 收到的评论行「展开」态：放开单行钳制，多行展示全文
    &.is-expanded {
      display: block;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
  }

  // 收到的评论行引用行容器：摘要占满一行 + 溢出时右侧「展开」按钮
  .quote-line {
    display: flex;
    align-items: flex-start;
    gap: 8px;

    .notify-desc {
      flex: 1;
      min-width: 0;
      // 内容可点：跳转文章评论区并定位本条评论，悬浮反馈与文章标题链接同款（变蓝 + 下划线）
      cursor: pointer;
      transition: color 0.2s ease;

      &:hover {
        color: var(--color-primary);
        text-decoration: underline;
        text-underline-offset: 2px;
      }
    }

    .notice-toggle {
      flex-shrink: 0;
      margin-top: 0;
    }
  }

  // 回复行首行内嵌的被回复评论摘要：随句内嵌弱化色，全文走 title tooltip
  .head-quote {
    color: var(--color-text-2);
  }

  // 我发表行首行的动作类型标签（Common/Tag）：不随行宽压缩
  .row-tag {
    flex-shrink: 0;
  }

  // 通知行统一首行骨架（2026-12-06 拍板，更新/评论/赞和收藏三列表同款）：
  // 动作短句后紧跟文章标题（同一行，超长省略），时间压到行尾
  .notify-head-row {
    display: flex;
    align-items: baseline;
    gap: 8px;

    .notify-head {
      flex-shrink: 0;
    }

    // 收藏行变体：动作句含标题/收藏集多个内嵌链接，句子整体 flex:1 随行宽单行省略（不再用独立 row-title 撑满）
    .notify-head--fluid {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .row-title {
      flex: 1;
      min-width: 0;
      font-size: 14px;
      line-height: 22px;
      // 常蓝（2026-12-06 拍板）：标题是本行进文章详情的主入口，与作者名同为链接色；
      // 下划线 hover 才出（同 notify-user 款式）——全站无常驻下划线先例，14px 长标题常驻线噪音偏大
      color: var(--color-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      transition: color 0.2s ease;

      &:hover {
        text-decoration: underline;
        text-underline-offset: 2px;
      }

      &.is-deleted {
        color: var(--color-text-3);
        cursor: default;

        &:hover {
          color: var(--color-text-3);
          text-decoration: none;
        }
      }
    }

    .row-time {
      flex-shrink: 0;
      margin-left: auto;
      font-size: 12px;
      color: var(--color-text-3);
    }
  }

  // 动作短句内嵌链接（收藏集入口「收进了《xx》」/ 收藏行的《文章标题》）：统一常蓝 + hover 下划线
  .notify-quote-inline {
    color: var(--color-primary);
    font-weight: 500;
    white-space: nowrap;
    transition: color 0.2s ease;

    &:hover {
      text-decoration: underline;
      text-underline-offset: 2px;
    }

    // 已删除文章：纯文本灰字不可点，hover 不出线
    &.is-deleted {
      color: var(--color-text-3);
      cursor: default;

      &:hover {
        color: var(--color-text-3);
        text-decoration: none;
      }
    }
  }

  .notify-time {
    display: block;
    margin-top: 8px;
    font-size: 12px;
    color: var(--color-text-3);
  }

  // 新增粉丝行尾的回关按钮（不冒泡到行点击）
  .row-follow {
    flex-shrink: 0;
    align-self: center;
  }

  // 右侧文章封面缩略图：52px 圆角小图（与更新通知行统一），垂直居中，链接到文章详情
  .notify-thumb {
    flex-shrink: 0;
    align-self: center;
    width: 52px;
    height: 52px;
    border-radius: var(--radius-sm);
    overflow: hidden;

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
  }
}

// 系统通知栏头：右侧「全部已读」文字钮（严格逐条模型的补充动作）
.notice-head {
  display: flex;
  align-items: center;
  gap: 8px;

  .notice-title {
    flex: 1;
    min-width: 0;
    // 系统通知标题必须完整可读：允许随行宽自然换行，长英文 / 文章名随时可断行，不再单行截断
    white-space: normal;
    overflow-wrap: anywhere;
    font-size: 14px;
    line-height: 22px;
    // 已读行标题变淡 + 不加粗；未读行深色加粗（行级已读区分，红点见 .notice-dot）
    font-weight: 400;
    color: var(--color-text-2);

    &.is-unread {
      font-weight: 600;
      color: var(--color-text-1);
    }
  }

  .notice-dot {
    flex-shrink: 0;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: #f04142;
  }

  .notice-time {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--color-text-3);
  }

  // 行尾箭头：提示整行可点击查看正文
  .notice-arrow {
    flex-shrink: 0;
    color: var(--color-text-3);
    transition: color 0.2s ease;
  }
}

// 徽标（列表行）：通知=品牌蓝浅底；公告=橙色浅底；举报成立=红色浅底；举报驳回=灰底
.notice-badge {
  flex-shrink: 0;
  padding: 1px 8px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  line-height: 18px;

  &.is-info {
    background-color: var(--color-primary-light);
    color: var(--color-primary);
  }

  &.is-announce {
    background-color: rgba(230, 132, 41, 0.12);
    color: #e68429;
  }

  // 举报反馈（noticeType=3 定向私密通知）：红色浅底，同举报成立徽标色系
  &.is-report {
    background-color: rgba(240, 65, 66, 0.1);
    color: #f04142;
  }

  // 反馈回复（noticeType=4 定向私密通知，用户反馈的处理结果）：绿色浅底，同成功态徽标色系
  &.is-feedback {
    background-color: rgba(82, 196, 26, 0.12);
    color: #52c41a;
  }

  // 审核结果（noticeType=5 定向私密通知，文章审核通过/驳回）：紫色浅底，与互动类通知区分
  &.is-audit {
    background-color: rgba(114, 46, 209, 0.12);
    color: #722ed1;
  }

  // 账号处罚（noticeType=6 定向私密通知，禁评/禁言授予与解除）：橙红警示浅底，与举报反馈的亮红区分
  &.is-restriction {
    background-color: rgba(209, 72, 54, 0.12);
    color: #c4462f;
  }
}

.comment-del {
  flex-shrink: 0;
  padding: 0;
  border: 0;
  background-color: transparent;
  font-size: 12px;
  color: var(--color-text-3);
  cursor: pointer;
  transition: color 0.2s ease;

  &:hover:not(:disabled) {
    color: #d1242f;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.notice-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 8px;
  padding: 0;
  border: 0;
  background-color: transparent;
  font-size: 13px;
  color: var(--color-primary);
  cursor: pointer;

  svg {
    transition: transform 0.2s ease;

    &.flip {
      transform: rotate(180deg);
    }
  }
}

// 窄屏：左菜单变横向滚动条
@media (max-width: 768px) {
  .notice-panel {
    flex-direction: column;
  }

  .notice-menu {
    width: 100%;
    display: flex;
    gap: 4px;
    overflow-x: auto;
    padding: 8px;

    .menu-item {
      width: auto;
      flex-shrink: 0;
      white-space: nowrap;
    }
  }

  // 系统通知窄屏：徽标与标题占第一行，未读点 / 时间 / 箭头换到第二行靠右，标题不再被挤成窄列
  .notice-item--compact {
    padding-right: 14px;
    padding-left: 14px;
  }

  .notice-head {
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 6px 8px;

    .notice-badge {
      order: 1;
      // 统一窄屏徽标宽度：保证「徽标 + 标题」正好占满首行，未读点 / 时间 / 箭头稳定换到第二行靠右
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      min-width: 64px;
    }

    .notice-title {
      order: 2;
      flex: 1 1 calc(100% - 72px);
    }

    .notice-dot {
      order: 3;
      align-self: center;
      margin-left: auto;
    }

    .notice-time {
      order: 4;
      align-self: center;
      font-size: 11px;
      line-height: 20px;
    }

    .notice-arrow {
      order: 5;
      align-self: center;
    }
  }
}
</style>
