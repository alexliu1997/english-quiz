"""把 images/ 裡的 PNG 另存一份較小的 WebP，並產生 image-manifest.js（尺寸＋有沒有 WebP）。

用法：python3 tools/build-images.py（需要 Pillow）。
試算表照樣填 .png 網址；沒跑這支程式的新圖也能正常顯示，只是沒有加速。
"""
import hashlib
import json
import re
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent


def digest(path):
    return hashlib.sha1(path.read_bytes()).hexdigest()[:10]


def known():
    """上次產生時每張 PNG 的指紋；沒變的圖就不重做。"""
    manifest = ROOT / 'image-manifest.js'
    if not manifest.exists():
        return {}
    return dict(re.findall(r'"(images/[^"]+)": \[\d+, \d+, 1, "(\w+)"\]', manifest.read_text(encoding='utf-8')))


def build(path, old=''):
    out = path.with_suffix('.webp')
    with Image.open(path) as image:
        size = image.size
        image = image.convert('RGBA' if 'A' in image.getbands() or 'transparency' in image.info else 'RGB')
        if not out.exists() or old != digest(path):
            image.save(out, 'WEBP', quality=88, method=6)
            lossy = out.read_bytes()
            image.save(out, 'WEBP', lossless=True, method=4)
            if len(lossy) < out.stat().st_size:
                out.write_bytes(lossy)
    # 省不到兩成就不用 WebP，直接用原圖
    if out.stat().st_size > path.stat().st_size * 0.8:
        out.unlink()
        return path, size, 0
    return path, size, 1


if __name__ == '__main__':
    files = sorted((ROOT / 'images').rglob('*.png'))
    old = known()
    with ProcessPoolExecutor() as pool:
        rows = list(pool.map(build, files, [old.get(str(p.relative_to(ROOT)), '') for p in files]))
    table = {str(p.relative_to(ROOT)): [s[0], s[1], w, digest(p)] for p, s, w in rows}
    lines = ',\n'.join('  %s: %s' % (json.dumps(k), json.dumps(v)) for k, v in table.items())
    (ROOT / 'image-manifest.js').write_text(
        "'use strict';\n// 由 tools/build-images.py 產生：圖片路徑 -> [寬, 高, 有沒有同名 .webp, PNG 指紋]\n"
        'window.QuizImages = {\n' + lines + '\n};\n', encoding='utf-8')
    before = sum(p.stat().st_size for p, _, _ in rows)
    after = sum((p.with_suffix('.webp') if w else p).stat().st_size for p, _, w in rows)
    print(f'{len(rows)} images: {before // 1024} KB -> {after // 1024} KB')
