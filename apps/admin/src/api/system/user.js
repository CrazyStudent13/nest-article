import { UPLOAD_TIMEOUT_MS } from '@nest-article/shared';

import { parseStrEmpty } from '@/composables/common/useCommon';
import request from '@/composables/common/useRequest';

// 查询用户列表
export function listUser(query) {
  return request({
    url: '/system/user/list',
    method: 'get',
    params: query
  });
}

// 查询用户详细
export function getUser(userId) {
  return request({
    url: `/system/user/${parseStrEmpty(userId)}`,
    method: 'get'
  });
}

// 新增用户
export function addUser(data) {
  return request({
    url: '/system/user',
    method: 'post',
    data: data
  });
}

// 修改用户
export function updateUser(data) {
  return request({
    url: '/system/user',
    method: 'put',
    data: data
  });
}

// 删除用户
export function delUser(userId) {
  return request({
    url: `/system/user/${userId}`,
    method: 'delete'
  });
}

// 用户密码重置
export function resetUserPwd(userId, password) {
  const data = {
    userId,
    password
  };
  return request({
    url: '/system/user/resetPwd',
    method: 'put',
    data: data
  });
}

// 用户状态修改（停用原因会展示在被停用用户的登录拦截提示中）
export function changeUserStatus(userId, status, stopReason) {
  const data = {
    userId,
    status,
    ...(stopReason ? { stopReason } : {})
  };
  return request({
    url: '/system/user/changeStatus',
    method: 'put',
    data: data
  });
}

// 查询用户个人信息
export function getUserProfile() {
  return request({
    url: '/system/user/profile',
    method: 'get'
  });
}

// 修改用户个人信息
export function updateUserProfile(data) {
  return request({
    url: '/system/user/profile',
    method: 'put',
    data: data
  });
}

// 用户密码重置
export function updateUserPwd(oldPassword, newPassword) {
  const data = {
    oldPassword,
    newPassword
  };
  return request({
    url: '/system/user/profile/updatePwd',
    method: 'put',
    data: data
  });
}

// 用户头像上传（FormData 直传，大图/慢网走 60s 上传超时口径，与 useImageUpload 一致）
export function uploadAvatar(data) {
  return request({
    url: '/system/user/profile/avatar',
    method: 'post',
    data: data,
    timeout: UPLOAD_TIMEOUT_MS
  });
}

// 查询授权角色
export function getAuthRole(userId) {
  return request({
    url: `/system/user/authRole/${userId}`,
    method: 'get'
  });
}

// 保存授权角色
export function updateAuthRole(data) {
  return request({
    url: '/system/user/authRole',
    method: 'put',
    params: data
  });
}

// 用户导入（FormData 直传，导入属长任务走 60s 上传超时口径，与 uploadAvatar / useImageUpload 一致）
export function importData(data, config) {
  return request({
    url: '/system/user/importData',
    method: 'post',
    data: data,
    params: config?.params, // 支持 URL 查询参数
    timeout: UPLOAD_TIMEOUT_MS,
    showMsg: false // 不自动显示错误消息，由组件自行处理
  });
}
