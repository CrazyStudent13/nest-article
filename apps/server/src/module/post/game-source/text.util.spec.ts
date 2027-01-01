import { cleanSourceText, decodeHtmlEntities } from './text.util';

describe('cleanSourceText', () => {
  it('去除脚本样式与标签并保留段落换行、解码实体', () => {
    const html =
      '<style>.x{color:red}</style><script>alert(1)</script><p>第一段 &amp; &quot;引号&quot;</p><br><ul><li>条目一</li><li>条目二</li></ul><p>最后&nbsp;一段</p>';
    const text = cleanSourceText(html);
    expect(text).not.toContain('<p>');
    expect(text).not.toContain('alert');
    expect(text).not.toContain('color:red');
    expect(text).toContain('第一段 & "引号"');
    expect(text).toContain('• 条目一');
    expect(text).toContain('• 条目二');
    expect(text).toContain('最后 一段');
    expect(text).not.toContain('\u00a0');
  });

  it('空值返回空串，超长按字符截断', () => {
    expect(cleanSourceText('')).toBe('');
    expect(cleanSourceText(null)).toBe('');
    expect(cleanSourceText('a'.repeat(20), 5)).toBe('aaaaa');
  });
});

describe('decodeHtmlEntities', () => {
  it('解码常见命名与数字实体且不二次解码', () => {
    expect(decodeHtmlEntities('&lt;b&gt; &#39; &#x4e2d; &amp;nbsp;')).toBe('<b> \' 中 &nbsp;');
  });
});
