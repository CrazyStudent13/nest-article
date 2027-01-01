// 全站回顶部按钮的显隐状态（滚动超过一屏）：由 Common/BackToTop 维护，
// CommentSection 的「查看更多评论」固定胶囊读取它来动态上移避让。
export const useBackToTop = () => {
  const visible = useState<boolean>('back-to-top-visible', () => false)

  const update = () => {
    if (!import.meta.client) {
      return
    }
    visible.value = window.scrollY > window.innerHeight
  }

  return { visible, update }
}
