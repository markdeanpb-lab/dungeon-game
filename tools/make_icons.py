"""Generate the app icons (web + Android launcher) from scratch with Pillow."""
import os
import sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), '..')


def font(size):
    for f in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf']:
        if os.path.exists(f):
            return ImageFont.truetype(f, size)
    return ImageFont.load_default()


def icon(size, pad=0.0):
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    p = int(size * pad)
    # red gradient rounded square
    grad = Image.new('RGBA', (size, size))
    gd = ImageDraw.Draw(grad)
    for y in range(size):
        t = y / size
        gd.line([(0, y), (size, y)], fill=(int(255 - 60 * t), int(90 - 70 * t), int(60 - 40 * t), 255))
    mask = Image.new('L', (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([p, p, size - p, size - p], radius=int((size - 2 * p) * 0.22), fill=255)
    img.paste(grad, (0, 0), mask)
    # ring ropes
    inner = size - 2 * p
    for i, yy in enumerate((0.70, 0.78, 0.86)):
        y = p + inner * yy
        d.line([(p + inner * 0.12, y), (p + inner * 0.88, y)], fill=(255, 255, 255, 110 - i * 25), width=max(1, inner // 60))
    f = font(int(inner * 0.36))
    txt = 'EWR'
    bb = d.textbbox((0, 0), txt, font=f)
    w, h = bb[2] - bb[0], bb[3] - bb[1]
    d.text((size / 2 - w / 2 - bb[0], p + inner * 0.40 - h / 2 - bb[1]), txt, font=f, fill=(255, 255, 255, 255), stroke_width=max(1, inner // 70), stroke_fill=(60, 0, 0, 255))
    return img


os.makedirs(os.path.join(ROOT, 'www/img'), exist_ok=True)
for s in (192, 512):
    icon(s).save(os.path.join(ROOT, f'www/img/icon-{s}.png'))
res = os.path.join(ROOT, 'android/app/src/main/res')
for name, s in {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}.items():
    d = os.path.join(res, f'mipmap-{name}')
    os.makedirs(d, exist_ok=True)
    icon(s, pad=0.04).save(os.path.join(d, 'ic_launcher.png'))
print('icons written')
