# og.jpg の問題数だけ描き直す。usage: python3 tools/og/og.py 7,964 tools/og/base.jpg og.jpg
# base.jpg は数字が「388問」だったころの元画像。毎日の自動追加(.github/workflows/daily.yml)でも使う
import sys, os
FONT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'noto-serif-jp-latin-800-normal.woff')  # Noto Serif JP (SIL OFL 1.1, OFL-NotoSerifJP.txt)
from PIL import Image, ImageDraw, ImageFont
n = sys.argv[1]; im = Image.open(sys.argv[2]).convert('RGB'); px = im.load()
# 元の「388問」: 数字は x489-557, y342-366(朱)。「問」はその右
bg = px[470, 330]
red = (194, 57, 43)
# 朱の色を元画像から取る(いちばん赤い画素)
best = None
for x in range(489, 558):
    for y in range(342, 367):
        r, g, b = px[x, y]
        if best is None or (r - g) > (best[0] - best[1]): best = (r, g, b)
red = best
# 「問」の位置(暗い画素)
xs = [x for x in range(558, 640) for y in range(335, 375) if sum(px[x, y]) < 200]
qx0, qx1 = min(xs) - 1, max(xs) + 2
ys = [y for x in range(qx0, qx1) for y in range(325, 385) if sum(px[x, y]) < 200]
qy0, qy1 = min(ys) - 1, max(ys) + 2
mon = im.crop((qx0, qy0, qx1, qy1))
gap = qx0 - 558
d = ImageDraw.Draw(im)
im.paste(im.crop((480, 395, 634, 455)), (480, 325))
f = ImageFont.truetype(FONT, 34)
bb = f.getbbox('388'); h = bb[3] - bb[1]
# 元の数字の高さ 25px に合わせて大きさを決める
size = 36
f = ImageFont.truetype(FONT, size)
x0 = 489; t = n
bb = f.getbbox(t)
d.text((x0 - bb[0], 341 - f.getbbox('3')[1]), t, font=f, fill=red)
w = bb[2] - bb[0]
im.paste(mon, (x0 + w + gap, qy0))
im.save(sys.argv[3], quality=90)
print('size', size, 'width', w, 'mon at', x0 + w + gap, 'to', x0 + w + gap + (qx1 - qx0))
