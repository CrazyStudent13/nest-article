<!-- 评论点赞按钮（评论区操作行）：图标 + 数量（没有点赞时显示「赞」）。
     每个按钮实例各自持有 useSubmitLock（点击即上锁、进行中重入忽略），乐观更新后以服务端返回校准、失败回滚。
     状态由父组件持有（点赞数落在评论行对象上、已赞态在父组件的集合里），这里只通过 change 回抛
     乐观 / 校准 / 回滚三个阶段的结果，并在动作起止回抛 pending，都不在子组件里改父组件的数据。
     未登录点击弹登录框（比等 apiFetch 401 统一出口的静默处理体验明确） -->
<template>
  <button
    class="comment-like"
    :class="{ 'is-liked': liked }"
    type="button"
    :disabled="busy"
    :aria-pressed="liked"
    :title="liked ? '取消点赞' : '点赞'"
    @click="onToggle"
  >
    <AppIcon name="thumbs-up" :size="14" :filled="liked" />
    <span>{{ likeCount > 0 ? likeCount : '赞' }}</span>
  </button>
</template>

<script setup lang="ts">
import { useSubmitLock } from '@nest-article/ui'

const props = defineProps<{
  /** 评论 id */
  commentId: number
  /** 该评论当前点赞数（读时 COUNT，父组件按 change 回抛的结果维护） */
  likeCount: number
  /** 当前用户是否已赞 */
  liked: boolean
}>()

const emit = defineEmits<{
  (e: 'change', payload: { liked: boolean; likeCount: number }): void
  /** 点赞动作起止（true 开始 / false 结束）：父组件据此不让已赞态查询结果覆盖进行中的评论 */
  (e: 'pending', value: boolean): void
}>()

const { isLoggedIn } = useUser()
const { openLogin } = useAuthModal()
const { likeComment, unlikeComment } = useCommentLike()
const { busy, run } = useSubmitLock()

const onToggle = () => {
  // 未登录：明确弹登录框引导
  if (!isLoggedIn.value) {
    openLogin()
    return
  }
  void run(async () => {
    emit('pending', true)
    const wasLiked = props.liked
    const prevCount = props.likeCount
    // 乐观更新：先按预期翻转，失败再回滚
    emit('change', { liked: !wasLiked, likeCount: Math.max(0, prevCount + (wasLiked ? -1 : 1)) })
    try {
      const result = wasLiked ? await unlikeComment(props.commentId) : await likeComment(props.commentId)
      if (result) {
        emit('change', { liked: result.liked, likeCount: result.likeCount })
      }
    } catch (error: any) {
      emit('change', { liked: wasLiked, likeCount: prevCount })
      showToast(error?.message || '点赞失败，请稍后再试', 'error')
    } finally {
      emit('pending', false)
    }
  })
}
</script>

<style lang="less" scoped>
// 与评论区操作行的文字按钮同款（12px、透明底、随行 hover 变主色），尺寸与间距由操作行的 gap 统一
.comment-like {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background-color: transparent;
  font-size: 12px;
  color: var(--color-text-3);
  cursor: pointer;
  transition: color 0.2s ease;

  svg {
    flex-shrink: 0;
  }

  &:hover:not(:disabled) {
    color: var(--color-primary);
  }

  // 已赞：图标实心 + 主色，hover 保持主色（提示再点可取消）
  &.is-liked {
    color: var(--color-primary);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}
</style>
