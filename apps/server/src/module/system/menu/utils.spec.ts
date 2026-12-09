import { buildMenus, resolveExternalMenuPath } from './utils';

const baseMenu = {
  orderNum: 1,
  component: null,
  query: '',
  isCache: '0',
  visible: '0',
  status: '0',
  perms: '',
  createBy: 'admin',
  createTime: new Date(),
  updateBy: '',
  updateTime: null,
  remark: '',
  delFlag: '0',
};

const toolDir = {
  ...baseMenu,
  menuId: 3,
  menuName: '系统工具',
  parentId: 0,
  path: 'tool',
  isFrame: '1',
  menuType: 'M',
  icon: 'tool',
};

const docsMenu = {
  ...baseMenu,
  menuId: 2014,
  menuName: '项目文档',
  parentId: 3,
  orderNum: 4,
  path: '/manual/',
  isFrame: '0',
  menuType: 'C',
  icon: 'guide',
};

describe('resolveExternalMenuPath', () => {
  it('用站点地址补全相对路径（带或不带前导斜杠）', () => {
    expect(resolveExternalMenuPath('/manual/', 'https://savehub.cn')).toBe('https://savehub.cn/manual/');
    expect(resolveExternalMenuPath('manual/', 'https://savehub.cn/')).toBe('https://savehub.cn/manual/');
  });

  it('把遗留的 localhost / 127.0.0.1 地址归一到站点地址', () => {
    expect(resolveExternalMenuPath('http://localhost:8888/manual/', 'https://savehub.cn')).toBe('https://savehub.cn/manual/');
    expect(resolveExternalMenuPath('http://127.0.0.1:6173/manual/?a=1#b', 'https://savehub.cn')).toBe('https://savehub.cn/manual/?a=1#b');
  });

  it('其它合法外链与缺失站点地址时保持原值', () => {
    expect(resolveExternalMenuPath('https://docs.example.com/guide', 'https://savehub.cn')).toBe('https://docs.example.com/guide');
    expect(resolveExternalMenuPath('/manual/', '')).toBe('/manual/');
  });
});

describe('buildMenus 外链菜单地址', () => {
  it('按站点地址补全外链 path，内部菜单 path 不受影响', () => {
    const tree = buildMenus([structuredClone(toolDir), structuredClone(docsMenu)], 'https://savehub.cn');
    expect(tree[0].children[0].path).toBe('https://savehub.cn/manual/');
    expect(tree[0].path).toBe('/tool');
  });

  it('未配置站点地址时保留相对 path（由部署配置补齐）', () => {
    const tree = buildMenus([structuredClone(toolDir), structuredClone(docsMenu)]);
    expect(tree[0].children[0].path).toBe('/manual/');
  });
});
