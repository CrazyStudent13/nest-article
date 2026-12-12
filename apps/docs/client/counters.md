# 计数口径约定

互动计数（阅读/点赞/收藏/评论/粉丝/评论点赞）的存储与防刷口径（2026-12 定稿）。除粉丝数、评论点赞数（读时 COUNT）外均为 `post_article` 冗余列、**写时增减**：先落明细账（幂等）再动列，账目自洽靠对称路径，无定时校准任务。明细表是账本、冗余列是缓存——计数存疑时以明细为准可重算。

## 总表

| 计数 | 存储 | 写入时机 | 幂等/防刷 |
|---|---|---|---|
| `read_num` | 冗余列（无明细表） | 详情页打开上报，SQL 原子自增 | Redis NX 去重：登录按 uid、游客按 IP，24h 窗口 |
| `like_num` | 冗余列 | `post_like` 明细 INSERT IGNORE 命中才 +1 | 唯一索引 `uk_article_user`，一人一文一条 |
| `collect_num` | 冗余列 | 收藏关系 INSERT IGNORE 命中才 +1 | 唯一索引 `uk_collection_article`；口径为关系条数非去重人数 |
| `comment_num` | 冗余列 | 评论创建事务内 increment | 评论人人可发，无需去重 |
| `fanNum` | **读时 COUNT**（无列） | —（展示侧现查） | 天然精确，见[关注模块约定](./follow) |
| 评论点赞数 `likeCount` | **读时 COUNT**（无列） | —（展示侧现查） | 唯一索引 `uk_comment_user`，一人一评一条，见[评论点赞约定](./comment-like) |

## 共性原则（所有冗余计数通用）

- **SQL 端原子增减**：`read_num + 1` / TypeORM `increment` / `GREATEST(x, 0)`，绝不在应用层读-改-写（并发会丢计数）
- **回减带 0 下限保底**：`GREATEST(列 - n, 0)`，防计数漂移后减成负数
- **动作响应回读 fresh 值**：增减后 `findOne` 回读最新计数返回，不回传应用层计算值（并发下必过期）
- **INSERT IGNORE + 唯一索引做幂等**：并发重复动作静默忽略，`affectedRows` 命中才动计数列；不用 TypeORM `orIgnore`——0.3 版对被忽略的实体插入仍回写自增 id 会抛错
- **软删不清账**：文章删除是 `del_flag` 软删，计数列不动（隐藏不清零）；删集/删评是物理删明细 + 对称回减

## 阅读上报（read_num）

唯一没有明细表的计数（一次浏览不落账），防刷完全靠 Redis 去重闸门：

- **键形态** `read:dedup:{articleId}:uid:{userId}` 或 `read:dedup:{articleId}:ip:{ip}`，`SET NX EX 86400` 原子占键——占键成功才自增，占键失败即 24h 内重复，静默返回 `ok` 且 `data: null`（客户端无感，**前端依赖此静默语义**）
- **双维度**：登录按 uid、游客按 IP——同一出口 IP（NAT/公司网）下多账号互不吞计。已知语义：同一人先游客读、后登录再读同一篇，24h 内最多计 2 次（两键独立），属维度拆分的预期取舍
- **占键后落库异常**（DB 瞬断）：补偿释放键再抛错，客户端重试仍可计入；**文章不存在/未发布属确定性拒绝**——首次照常报错、键保留占住，重复请求静默返回不再查库，防随机 id 探测每次打库
- **双端联动**：`apiFetch` 对所有请求恒带 `Authorization`（有 token 即带），服务端 passport 对 `NotRequireAuth` 路由仍解析有效 token 填充 user——uid 维度由此生效（与 guest 接口可选鉴权同模式）；客户端只做**会话内存 Set** 去重（`utils/readReport.ts`，键含身份，SPA 切账号可按新身份重报），只省同会话重复请求，最终判决在服务端
- **不落 localStorage**：持久键会跨部署/重建库残留，文章 id 被复用时把上报永久拦住且无请求可查（计数停在 0）
- 作者预览未发布文章：上报被确定性拒绝（报错但不计数），客户端静默吞掉

## 点赞 / 收藏（like_num / collect_num）

- **点赞**：`post_like` 明细 + 唯一索引，INSERT IGNORE 命中才 `increment`；取消是 delete 明细、`affected` 命中才 `GREATEST(like_num - 1, 0)`；管理员批量删点赞按文章聚合 `GREATEST(like_num - count, 0)`
- **收藏口径**：`collect_num` = **收藏关系条数而非去重人数**——同一文章被收进 N 个收藏集即计 N（like 是一人一文一条天然去重，collect 不是）。展示语义是「被收藏次数」，跨收藏集重复收录按次累加属预期
- **收藏双计数**：收录命中时集内 `articleCount` 与文章 `collect_num` 同批 +1；移出/清集/删集（物理清关系）对称 `GREATEST` 回减
- 未登录点赞/收藏引导登录，登录态切换幂等（重复动作静默返回当前状态）

## 评论数（comment_num）

- 创建：评论插入与 `increment(commentNum)` 同事务
- 删除：先级联收集整棵子树 id（`collectCascade`），物理删后**按文章聚合** `GREATEST(comment_num - count, 0)`；响应回抛 `removed` 实删条数，前端据此精确回减显示

## 粉丝数（fanNum）

读时 COUNT（`post_follow` 明细 + 两方向索引，无冗余列），展示侧每次现查、天然精确、无回减维护——口径与挂点见[关注模块约定](./follow)。

## 评论点赞数（likeCount）

读时 COUNT（`post_comment_like` 明细 + `uk_comment_user` 唯一索引，无冗余列）：点赞 / 取消只动明细，管理端删记录、删评论级联清理都不需要回减；评论列表每页对当前页全部评论 id 做一次 IN + GROUP BY 聚合。改用读时 COUNT 而非冗余列模板，是因为展示面只有单篇文章的评论区、且不想为存量库改动 `post_comment` 表——口径与挂点见[评论点赞约定](./comment-like)。

## 改动红线（给后续维护者）

1. **别把原子增减改成应用层 read-modify-write**——并发丢计数，这是所有计数的第一红线
2. **别删 `GREATEST(x, 0)` 保底**——它不是可有可无的防御，是账目漂移时的最后防线
3. **别把「回读 fresh」改成回传计算值**——并发下计算值必过期
4. **改阅读去重维度/键形态必须双端同批**：服务端键 + 客户端会话键（`readReport.ts`）+ `article.service.spec.ts` 用例一起动；静默重复语义（`data: null`）是客户端契约，改了会弹错
5. **新增计数默认套模板**：明细表 + 唯一索引 + INSERT IGNORE + 冗余列 + GREATEST 回减；只有纯曝光型（如阅读）才免明细表走去重键。改用读时 COUNT 属例外（现有粉丝数、评论点赞数两例），前提是「明细表 + 唯一索引」齐备、展示面窄（索引聚合成本可忽略），并须先拍板
6. 动了计数逻辑必须同步跑对应 spec（article/like/collection/comment/comment-like 各自的 service.spec）
