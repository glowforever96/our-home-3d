"""PWA 아이콘 생성: python3 scripts/make-icons.py"""
from PIL import Image, ImageDraw

BG, WALL, ROOF, DOOR = (31, 29, 26), (242, 239, 232), (232, 84, 48), (214, 194, 162)

def icon(size, pad):
    s = size * 4
    im = Image.new("RGB", (s, s), BG)
    d = ImageDraw.Draw(im)
    p = int(s * pad)
    w = s - 2 * p
    cx = s // 2
    top, eave, bottom = p + int(w * 0.08), p + int(w * 0.46), p + int(w * 0.92)
    d.polygon([(cx, top), (p + int(w * 0.02), eave), (s - p - int(w * 0.02), eave)], fill=ROOF)
    d.rectangle([p + int(w * 0.14), eave, s - p - int(w * 0.14), bottom], fill=WALL)
    d.rectangle([cx - int(w * 0.09), bottom - int(w * 0.28), cx + int(w * 0.09), bottom], fill=DOOR)
    return im.resize((size, size), Image.LANCZOS)

icon(192, 0.14).save("public/icon-192.png")
icon(512, 0.14).save("public/icon-512.png")
icon(512, 0.24).save("public/icon-maskable-512.png")
icon(180, 0.14).save("public/apple-touch-icon.png")
print("ok")
