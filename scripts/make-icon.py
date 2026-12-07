# 앱 아이콘 생성 (build/icon.png, build/icon.ico)
from PIL import Image, ImageDraw
S = 1024
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
# 그라데이션 배경
grad = Image.new('RGBA', (S, S))
gd = ImageDraw.Draw(grad)
for y in range(S):
    t = y / S
    r = int(37 + (16 - 37) * t); g = int(99 + (185 - 99) * t); b = int(235 + (180 - 235) * t)
    gd.line([(0, y), (S, y)], fill=(r, g, b, 255))
mask = Image.new('L', (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([40, 40, S - 40, S - 40], radius=220, fill=255)
img.paste(grad, (0, 0), mask)
d = ImageDraw.Draw(img)
# 문서 한 장
x0, y0, x1, y1, fold = 270, 190, 754, 834, 150
d.polygon([(x0, y0), (x1 - fold, y0), (x1, y0 + fold), (x1, y1), (x0, y1)], fill=(255, 255, 255, 255))
d.polygon([(x1 - fold, y0), (x1 - fold, y0 + fold), (x1, y0 + fold)], fill=(200, 216, 245, 255))
# 글줄
for i, w in enumerate([330, 380, 260]):
    yy = 400 + i * 80
    d.rounded_rectangle([x0 + 70, yy, x0 + 70 + w, yy + 34], radius=17, fill=(37, 99, 235, 255))
# 눈(돋보기 대신 '다 본다')
cx, cy = 512, 700
d.ellipse([cx - 150, cy - 70, cx + 150, cy + 70], fill=(16, 185, 160, 255))
d.ellipse([cx - 56, cy - 56, cx + 56, cy + 56], fill=(255, 255, 255, 255))
d.ellipse([cx - 28, cy - 28, cx + 28, cy + 28], fill=(17, 24, 39, 255))
img256 = img.resize((256, 256), Image.LANCZOS)
img256.save('build/icon.png')
img.resize((512, 512), Image.LANCZOS).save('build/icon-512.png')
img.save('build/icon.ico', sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print('ok')

# 설치 마법사 왼쪽 그림 (164x314, 24bit BMP)
W, H = 164, 314
side = Image.new('RGB', (W, H))
sd = ImageDraw.Draw(side)
for y in range(H):
    t = y / H
    sd.line([(0, y), (W, y)], fill=(int(37 + (16 - 37) * t), int(99 + (185 - 99) * t), int(235 + (180 - 235) * t)))
logo = img.resize((96, 96), Image.LANCZOS)
side.paste(logo, ((W - 96) // 2, 70), logo)
side.save('build/installer-side.bmp')
head = Image.new('RGB', (150, 57), (255, 255, 255))
hl = img.resize((44, 44), Image.LANCZOS)
head.paste(hl, (150 - 52, 6), hl)
head.save('build/installer-header.bmp')
print('bmp ok')
