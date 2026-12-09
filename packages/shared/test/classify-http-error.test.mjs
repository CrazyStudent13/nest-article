// classifyHttpError 四形态自动化测试：跑构建产物（dist），防 ofetch 升级或包装层调整时分类失真
// 错误对象形状对齐真实 ofetch FetchError（error.name='FetchError'，原始错误名在 cause.name）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyHttpError, NETWORK_ERROR_MSG, TIMEOUT_ERROR_MSG } from '../dist/index.mjs';

const fetchError = (overrides = {}, cause = undefined) => ({
  name: 'FetchError',
  message: overrides.message || '[GET] /api/x: 500 Internal Server Error',
  ...(cause !== undefined ? { cause } : {}),
  ...overrides
});

test('HTTP 非 2xx 信封体：code 取信封业务码（602 归 HTTP 500 场景）', () => {
  const c = classifyHttpError(
    fetchError({ status: 500, data: { code: 602, msg: '账号已存在', data: { dup: 'email' } }, response: {} })
  );
  assert.equal(c.kind, 'http');
  assert.equal(c.code, 602);
  assert.equal(c.msg, '账号已存在');
  assert.deepEqual(c.data, { dup: 'email' });
});

test('HTTP 非 2xx 非信封体：code 退 HTTP 状态码，data 为 null', () => {
  const c = classifyHttpError(fetchError({ status: 502, data: 'Bad Gateway', response: {} }));
  assert.equal(c.kind, 'http');
  assert.equal(c.code, 502);
  assert.equal(c.data, null);
});

test('http 分类：信封 code 优先于 status（双形态口径）', () => {
  const c = classifyHttpError(fetchError({ status: 200, statusCode: 200, data: { code: 403, msg: '无权限' }, response: {} }));
  assert.equal(c.kind, 'http');
  assert.equal(c.code, 403);
});

test('超时：ofetch 包装形态（name=FetchError，cause.name=TimeoutError）优先于 message 判定', () => {
  const c = classifyHttpError(fetchError({ message: '[GET] /api/x: The operation was aborted due to timeout' }, { name: 'TimeoutError' }));
  assert.equal(c.kind, 'timeout');
  assert.equal(c.msg, TIMEOUT_ERROR_MSG);
  assert.equal(c.code, 0);
});

test('超时：裸 TimeoutError（无包装）同样命中', () => {
  const c = classifyHttpError({ name: 'TimeoutError', message: 'The operation was aborted due to timeout' });
  assert.equal(c.kind, 'timeout');
});

test('主动取消：cause.name=AbortError（回归用例——修复前只查 error.name 被误判为 network）', () => {
  const c = classifyHttpError(fetchError({ message: 'This operation was aborted' }, { name: 'AbortError' }));
  assert.equal(c.kind, 'aborted');
  assert.equal(c.msg, '请求已取消');
  assert.equal(c.code, 0);
});

test('主动取消：裸 AbortError 同样命中；message 含 abort 不含 timeout 不得抢占 timeout 判定', () => {
  const c = classifyHttpError({ name: 'AbortError', message: 'This operation was aborted' });
  assert.equal(c.kind, 'aborted');
});

test('网络层失败：无响应无 cause 名 → network，统一文案出自 shared 常量', () => {
  const c = classifyHttpError(fetchError({ message: 'fetch failed' }));
  assert.equal(c.kind, 'network');
  assert.equal(c.msg, NETWORK_ERROR_MSG);
  assert.equal(c.code, 0);
});

test('非 Error 输入（undefined/null）不抛，落 network 兜底', () => {
  assert.equal(classifyHttpError(undefined).kind, 'network');
  assert.equal(classifyHttpError(null).kind, 'network');
});
