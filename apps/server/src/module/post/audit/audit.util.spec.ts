import { countContentImages } from './audit.util';

/**
 * 正文图片计数（审核通过前「已人工查看图片」的判定依据）：
 * 行内式 / 引用式 / 折叠引用式 / 快捷式与 <img> 都算，引用式须能解析到定义行；AI 不审图片，漏计会让审核人跳过人工看图
 */
describe('countContentImages', () => {
  it('空正文：0', () => {
    expect(countContentImages('')).toBe(0);
    expect(countContentImages(null)).toBe(0);
    expect(countContentImages(undefined)).toBe(0);
  });

  it('没有图片的正文：0', () => {
    expect(countContentImages('# 标题\n\n一段文字，[链接](https://example.com) 不算图片。')).toBe(0);
  });

  it('行内式图片：每张算一张（含空 alt）', () => {
    expect(countContentImages('![配图](/profile/upload/a.png) 文字 ![](/b.jpg "标题")')).toBe(2);
  });

  it('<img> 标签：大小写不敏感', () => {
    expect(countContentImages('<img src="/a.png"><IMG SRC="/b.png" />')).toBe(2);
  });

  it('引用式图片 ![alt][ref]：有定义行才算图片', () => {
    const markdown = ['正文', '', '![配图][shot]', '', '[shot]: /profile/upload/a.png'].join('\n');

    expect(countContentImages(markdown)).toBe(1);
  });

  it('折叠引用式图片 ![alt][]：标签就是 alt 本身，按定义行解析；空标签 ![][] 解析不到定义，不计', () => {
    expect(countContentImages('![][]\n\n[]: /profile/upload/a.png')).toBe(0);
    expect(countContentImages('![封面][]\n\n[封面]: /profile/upload/cover.png "题注"')).toBe(1);
  });

  it('快捷式图片 ![alt]：同样要有定义行', () => {
    expect(countContentImages('![封面]')).toBe(0);
    expect(countContentImages('![封面]\n\n[封面]: /profile/upload/cover.png')).toBe(1);
  });

  it('引用没有定义行：按普通文字渲染，不计', () => {
    expect(countContentImages('![配图][shot]')).toBe(0);
    expect(countContentImages('![配图][shot]\n\n[other]: /profile/upload/a.png')).toBe(0);
  });

  it('引用标签不区分大小写、连续空白压成一个（CommonMark 链接标签口径）', () => {
    expect(countContentImages('![a][SHOT]\n\n[shot]: /a.png')).toBe(1);
    expect(countContentImages('![a][my  shot]\n\n[My Shot]: /a.png')).toBe(1);
  });

  it('行内式与引用式混排：各算各的，行内式不被引用式重复计', () => {
    const markdown = ['![a](/a.png) ![b][ref] ![c](/c.png)', '', '[ref]: /b.png'].join('\n');

    expect(countContentImages(markdown)).toBe(3);
  });

  it('同一引用用几次算几张（渲染出几张）', () => {
    expect(countContentImages('![a][shot]\n\n![b][shot]\n\n[shot]: /a.png')).toBe(2);
  });

  it('定义行本身不算图片；缩进 4 个空格的定义是代码块、不生效', () => {
    expect(countContentImages('[shot]: /a.png')).toBe(0);
    expect(countContentImages('![a][shot]\n\n    [shot]: /a.png')).toBe(0);
    expect(countContentImages('![a][shot]\n\n   [shot]: /a.png')).toBe(1);
  });

  it('四种写法合计', () => {
    const markdown = [
      '开头一张 ![行内](/a.png)，下面是引用式 ![引用][shot] 与折叠式 ![折叠][]，最后是 <img src="/d.png" />。',
      '',
      '[shot]: /b.png',
      '[折叠]: /c.png',
    ].join('\n');

    expect(countContentImages(markdown)).toBe(4);
  });
});
