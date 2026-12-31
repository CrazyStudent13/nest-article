import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectStorePlatform, getGameStoreLinks } from '../dist/index.mjs';

test('detectStorePlatform 按域名识别平台，未知域名返回空串', () => {
  assert.equal(detectStorePlatform('https://store.steampowered.com/app/1/'), 'Steam');
  assert.equal(detectStorePlatform('https://www.dlsite.com/maniax/work/=/product_id/RJ1.html'), 'DLsite');
  assert.equal(detectStorePlatform('https://store.epicgames.com/p/foo'), 'Epic');
  assert.equal(detectStorePlatform('https://example.com/page'), '');
});

test('getGameStoreLinks 过滤非 http 链接并回退旧 storeUrl', () => {
  assert.deepEqual(
    getGameStoreLinks({
      storeLinks: [
        { platform: 'Steam', url: 'https://store.steampowered.com/app/1/' },
        { platform: 'bad', url: 'javascript:alert(1)' },
      ],
      storeUrl: 'https://store.steampowered.com/app/2/',
    }),
    [{ platform: 'Steam', url: 'https://store.steampowered.com/app/1/' }],
  );
  assert.deepEqual(getGameStoreLinks({ storeLinks: [], storeUrl: 'https://example.com' }), [
    { platform: '商店页面', url: 'https://example.com' },
  ]);
  assert.deepEqual(getGameStoreLinks({ storeLinks: null, storeUrl: 'javascript:1' }), []);
});
