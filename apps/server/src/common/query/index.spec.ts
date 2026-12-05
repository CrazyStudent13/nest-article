import { EDITOR_ROLE_KEY } from 'src/common/constant';
import { assertContentOwnership, assertOwnership, isContentManager } from './index';

/**
 * 归属校验两套口径的边界：
 * - assertContentOwnership（文章/专栏的修改与上下架）：超管、编辑放行
 * - assertOwnership（删除类动作、收藏集等个人数据）：仅超管放行，编辑不因内容管理身份获得放行
 */
describe('归属校验（超管 / 编辑 / 普通）', () => {
  const resource = { userId: 7 };
  const admin = { user: { userId: 1 }, roles: ['admin'] };
  const editor = { user: { userId: 3 }, roles: [EDITOR_ROLE_KEY] };
  const member = { user: { userId: 8 }, roles: ['member'] };
  const owner = { user: { userId: 7 }, roles: ['member'] };

  it('isContentManager：超管与编辑为 true，其余角色或无角色为 false', () => {
    expect(isContentManager(admin)).toBe(true);
    expect(isContentManager(editor)).toBe(true);
    expect(isContentManager(member)).toBe(false);
    expect(isContentManager({ roles: [] })).toBe(false);
    expect(isContentManager({})).toBe(false);
  });

  it('内容管理归属：超管与编辑可管他人资源，普通用户仅限本人', () => {
    expect(assertContentOwnership(admin, resource)).toBe(true);
    expect(assertContentOwnership(editor, resource)).toBe(true);
    expect(assertContentOwnership(member, resource)).toBe(false);
    expect(assertContentOwnership(owner, resource)).toBe(true);
  });

  it('通用归属：编辑不能管他人资源（删除类动作与个人数据不随编辑放行）', () => {
    expect(assertOwnership(admin, resource)).toBe(true);
    expect(assertOwnership(editor, resource)).toBe(false);
    expect(assertOwnership(owner, resource)).toBe(true);
  });
});
