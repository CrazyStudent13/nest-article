// 当前用户发言处罚状态（禁评 / 禁言）
// 状态源：登录/刷新时 /api/getInfo 顶层 restriction 实时查询（不写 Redis 会话快照）；
// 写接口被服务端 604 拒绝时 api.ts 会用错误 data.restriction 刷新同一状态。
// 到期自动恢复：本地按 endTime 定时判断，服务端下一次请求校验同样自然放行，无需重新登录。
import { formatDateTime } from '@nest-article/utils'
import { USER_RESTRICTION_TYPE_LABELS, UserRestrictionTypeEnum } from '@nest-article/shared'

export const useRestriction = () => {
  const { user } = useUser()
  // 共享时钟：多个组件同时展示时共用一个 30s 心跳，到期后提示与按钮状态自动恢复
  const now = useState<number>('user-restriction-now', () => Date.now())
  let timer: ReturnType<typeof setInterval> | null = null

  onMounted(() => {
    now.value = Date.now()
    timer = setInterval(() => {
      now.value = Date.now()
    }, 30 * 1000)
  })

  onBeforeUnmount(() => {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  })

  const activeRestriction = computed(() => {
    const restriction = user.value?.restriction
    if (!restriction) {
      return null
    }
    if (restriction.endTime && new Date(restriction.endTime).getTime() <= now.value) {
      return null
    }
    return restriction
  })

  /** 禁言重档：同时限制评论/回复与发文/更新文章专栏/提交审核 */
  const isMuted = computed(() => activeRestriction.value?.type === UserRestrictionTypeEnum.MUTE)
  /** 禁评或禁言：都限制评论/回复 */
  const isCommentRestricted = computed(() => !!activeRestriction.value)
  const restrictionTypeLabel = computed(() => {
    const type = activeRestriction.value?.type
    return type ? USER_RESTRICTION_TYPE_LABELS[type as UserRestrictionTypeEnum] || type : ''
  })
  /** 面向用户的解除时间：永久处罚明确标出需管理员解除 */
  const restrictionEndText = computed(() => {
    const restriction = activeRestriction.value
    if (!restriction) {
      return ''
    }
    return restriction.endTime ? formatDateTime(restriction.endTime) : '永久有效（需管理员解除）'
  })
  /** 禁言提示的统一文案：禁言页展示原因、到期时间与可继续的操作 */
  const muteNotice = computed(() => {
    const restriction = activeRestriction.value
    if (!restriction || restriction.type !== UserRestrictionTypeEnum.MUTE) {
      return ''
    }
    return `你当前处于禁言期，暂不能发表评论或回复，也不能新建、编辑、发布文章或专栏及提交审核。处罚原因：${restriction.reason}；解除时间：${restrictionEndText.value}。点赞、关注、收藏等不受影响，仍可撤回审核、下架或删除自己的内容。`
  })

  return {
    activeRestriction,
    isMuted,
    isCommentRestricted,
    restrictionTypeLabel,
    restrictionEndText,
    muteNotice
  }
}
