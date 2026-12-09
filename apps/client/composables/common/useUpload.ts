// 上传通用：文件走 common/upload，按 path 归档到对应目录，返回相对地址
// （原先在 editor/new.vue 与 Creator/ColumnEditModal.vue 各抄一份，收敛于此）
// 统一压缩：非 WebP 原图先走共享 compressImage（WebP q0.9 + 1600px 上限，与 admin 同口径）——
// 裁剪产物已是该参数编码的 WebP，按类型跳过防二次有损；编码失败回落原图不阻塞上传
// （反馈截图等无裁剪直传链路由此自动补上压缩）
import { UPLOAD_TIMEOUT_MS } from '@nest-article/shared'
import { compressImage } from '@nest-article/utils'

/** 按实际编码类型落扩展名（client 裁剪导出同口径） */
const extOf = (type: string) => (type === 'image/webp' ? 'webp' : type === 'image/jpeg' ? 'jpg' : 'png')

export const useUpload = () => {
  const uploadImage = async (file: File, path: string) => {
    let payload: Blob = file
    if (file.type !== 'image/webp') {
      try {
        payload = await compressImage(file)
      } catch {
        // 编码失败回落原图，上传仍按原文件进行
      }
    }

    // 回落时 payload 即原 File（保持原名原类型）；编码成功则按实际类型重命名
    const uploadFile = payload === file ? file : new File([payload], `${file.name.replace(/\.[^.]+$/, '')}.${extOf(payload.type)}`, { type: payload.type || file.type })

    const form = new FormData()
    form.append('file', uploadFile)
    form.append('path', path)
    // 上传放宽超时（大图编码产物体积可观，10s 默认偏紧），对齐 admin 的 60s 口径
    const res = await apiFetch<{ url: string }>('/api/common/upload', { method: 'POST', body: form, timeout: UPLOAD_TIMEOUT_MS })
    return res.data?.url || ''
  }

  return { uploadImage }
}
