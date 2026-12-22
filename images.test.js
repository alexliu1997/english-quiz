'use strict';
// 換過圖卻沒重跑 tools/build-images.py 時，網站會顯示舊的 WebP；這支測試會抓到。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
global.window = {};
require('./image-manifest.js');
const V = require('./view-utils.js');
for (const [file, [width, height, webp, hash]] of Object.entries(window.QuizImages)) {
  const now = crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 10);
  assert.equal(now, hash, file + ' 換過了，請重跑 python3 tools/build-images.py');
  assert(width > 0 && height > 0);
  assert.equal(fs.existsSync(file.replace(/png$/, 'webp')), !!webp, file);
}
const known = Object.keys(window.QuizImages).find(k => window.QuizImages[k][2]);
const url = 'https://alexliu1997.github.io/english-quiz/' + known;
assert(V.imageHtml(url, '圖').startsWith('<picture><source type="image/webp" srcset="' + url.replace('.png', '.webp')));
assert(V.imageHtml(url, '圖').includes('src="' + url + '"'));
// 沒登記的新圖、別的網站的圖：照原網址顯示
for (const other of ['https://alexliu1997.github.io/english-quiz/images/new.png', 'https://example.com/a.png', known + '?v=2']) {
  assert.equal(V.webpOf(other), '');
  assert(V.imageHtml(other, '<x>').startsWith('<img alt="&lt;x&gt;" src="' + other + '"'));
}
console.log('Images PASS');
