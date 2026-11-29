"""ホーム画面用のアイコンを作る(app/icons/)。

使い方(tools フォルダで):
    .venv/Scripts/python make_icons.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / "app" / "icons"
FONT = "C:/Windows/Fonts/malgunbd.ttf"
SIZE = 1024  # 大きく描いてから縮める
TOP = (43, 45, 91)  # アプリ上部のカードと同じ紺
BOTTOM = (107, 58, 134)  # 同じ紫


def make() -> Image.Image:
    img = Image.new("RGB", (SIZE, SIZE), TOP)
    px = img.load()
    for y in range(SIZE):
        for x in range(SIZE):
            t = (x + y) / (2 * SIZE - 2)
            px[x, y] = tuple(round(TOP[i] + (BOTTOM[i] - TOP[i]) * t) for i in range(3))
    draw = ImageDraw.Draw(img, "RGBA")
    draw.ellipse((SIZE * 0.55, -SIZE * 0.25, SIZE * 1.25, SIZE * 0.45), fill=(255, 255, 255, 22))
    font = ImageFont.truetype(FONT, int(SIZE * 0.6))
    box = draw.textbbox((0, 0), "한", font=font)
    x = (SIZE - (box[2] - box[0])) / 2 - box[0]
    y = (SIZE - (box[3] - box[1])) / 2 - box[1]
    draw.text((x, y), "한", font=font, fill=(255, 255, 255, 255))
    draw.ellipse((SIZE * 0.72, SIZE * 0.14, SIZE * 0.86, SIZE * 0.28), fill=(255, 209, 102, 255))
    return img


OUT.mkdir(parents=True, exist_ok=True)
base = make()
for size in (512, 192, 180):
    base.resize((size, size), Image.LANCZOS).save(OUT / f"icon-{size}.png")
    print("wrote", OUT / f"icon-{size}.png")
