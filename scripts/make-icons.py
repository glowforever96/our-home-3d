"""도트 그래픽 아이콘 생성: python3 scripts/make-icons.py

빨간 지붕 집과 그 앞에 선 세 가족을 칸 단위로 찍고, 정수 배율로만 키워서 점이 뭉개지지 않게 한다.
집 좌표는 가로 0~23, 세로 -6(연기)~21(바닥) 칸. 가족은 로딩 화면(src/ui/Splash.tsx)과 같은 그림이다.
"""
from PIL import Image

LINE = (58, 40, 38)
ROOF, ROOF_L, ROOF_D = (232, 80, 58), (255, 128, 98), (184, 54, 44)
WALL, WALL_D, WALL_S = (255, 244, 216), (238, 220, 180), (226, 204, 160)
DOOR, DOOR_D, KNOB = (176, 108, 62), (140, 82, 46), (255, 214, 80)
GLASS, GLASS_L, SILL = (140, 208, 244), (224, 244, 255), (200, 134, 84)
BRICK, BRICK_D = (158, 120, 100), (120, 88, 74)
PINK, LEAF, LEAF_D = (255, 138, 170), (104, 190, 96), (62, 148, 78)
SMOKE = (255, 255, 255)
SKY, CLOUD = (168, 220, 247), (240, 250, 255)
GRASS, GRASS_D = (124, 198, 106), (92, 170, 88)


# 로딩 화면의 세 가족. 글자 뜻은 FAMILY_COLOR 참고
DAD = [
    "...HHHHHH...", "..HHHHHHHH..", ".HHHHHHHHHH.", ".HHhhHHHHHH.", ".HHSSSSSSHH.", ".HSSSSSSSSH.", ".SSESSSSESS.",
    ".SQSSSSSSQS.", "..SSSMMSSS..", "...BBBBBB...", "..SBBBBBBS..", "...BBBBBB...", "...NNNNNN...", "...ZZ..ZZ...",
]
MOM = [
    "...KKKKKK...", "..KKKKKKKK..", ".KKKKKKKTTK.", ".KKkkKKKKTK.", ".KKSSSSSSKK.", ".KSSSSSSSSK.", ".KSESSSSESK.",
    ".KQSSSSSSQK.", ".KKSSMMSSKK.", ".KKPPPPPPKK.", ".KSPPPPPPSK.", "..PPPPPPPP..", "..PPPPPPPP..", "...ZZ..ZZ...",
]
BABY = [
    "...HH...", "..HHHH..", ".SSSSSS.", "SSSSSSSS", "SESSSSES", "SQSSSSQS", ".SSMMSS.", ".SOOOOS.", "..OOOO..", "..O..O..",
]
FAMILY_COLOR = {
    "H": (90, 58, 40), "h": (125, 85, 57), "K": (59, 42, 37), "k": (92, 68, 60), "T": (255, 215, 106),
    "M": (217, 138, 106), "O": (255, 215, 106), "S": (246, 201, 160), "E": (43, 43, 46), "Q": (242, 160, 140),
    "B": (91, 141, 239), "N": (52, 65, 94), "P": (240, 138, 160), "Z": (74, 74, 80),
}
# (그림, 집 좌표계에서의 왼쪽 칸). 발은 모두 FEET 줄에 맞춘다
FAMILY = ((DAD, -6), (BABY, 8), (MOM, 18))
FEET = 32


def family():
    """집 앞에 나란히 선 세 가족. 윤곽선 포함"""
    px = {}
    for rows, x0 in FAMILY:
        y0 = FEET - len(rows) + 1
        for j, row in enumerate(rows):
            for i, ch in enumerate(row):
                if ch != ".":
                    px[(x0 + i, y0 + j)] = FAMILY_COLOR[ch]
    for (x, y) in list(px):
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            px.setdefault((x + dx, y + dy), LINE)
    return px


def house():
    """{(x, y): 색} 형태의 집 그림. 윤곽선 포함"""
    px = {}
    # 굴뚝 (지붕보다 먼저 그려 뒤에 놓는다)
    for y in range(1, 8):
        for x in range(16, 19):
            px[(x, y)] = BRICK_D if x == 18 else BRICK
    for x in range(15, 20):
        px[(x, 0)] = px[(x, 1)] = BRICK_D
    # 벽
    for y in range(11, 22):
        for x in range(3, 21):
            px[(x, y)] = WALL_S if y == 11 else (WALL_D if x >= 19 else WALL)
    # 지붕: 왼쪽 비탈은 밝게, 오른쪽은 어둡게, 사이사이 기와 점
    for r in range(10):
        x0, x1 = 10 - r, 13 + r
        for x in range(x0, x1 + 1):
            c = ROOF
            if x <= x0 + 1:
                c = ROOF_L
            elif x >= x1 - 1 or (r % 2 == 1 and (x + r) % 4 == 0):
                c = ROOF_D
            px[(x, r)] = c
    for x in range(0, 24):
        px[(x, 10)] = ROOF_D
    # 문 (윗모서리를 한 칸 깎아 둥글게)
    for y in range(14, 22):
        for x in range(10, 14):
            if y == 14 and x in (10, 13):
                continue
            px[(x, y)] = DOOR_D if x == 13 or y == 14 else DOOR
    px[(12, 18)] = KNOB
    # 창 두 개와 꽃 화분
    for wx in (5, 15):
        for y in range(14, 18):
            for x in range(wx, wx + 4):
                px[(x, y)] = GLASS_L if (x - wx, y - 14) in ((0, 0), (1, 0), (0, 1)) else GLASS
        for i, x in enumerate(range(wx, wx + 4)):
            px[(x, 18)] = SILL
            px[(x, 17)] = LEAF if i % 2 else PINK
    # 윤곽선
    for (x, y) in list(px):
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            px.setdefault((x + dx, y + dy), LINE)
    # 덤불 (윤곽선 없이 집 앞에 겹친다)
    for bx in (0, 20):
        for (dx, dy), c in {
            (1, 0): LEAF, (2, 0): LEAF, (0, 1): LEAF, (1, 1): LEAF, (2, 1): PINK, (3, 1): LEAF_D,
            (0, 2): LEAF, (1, 2): PINK, (2, 2): LEAF_D, (3, 2): LEAF_D,
        }.items():
            px[(bx + dx, 20 + dy)] = c
    # 굴뚝 연기
    for p in ((18, -2), (19, -3), (19, -4), (20, -5), (20, -6)):
        px[p] = SMOKE
    return px


HOUSE = house()
FAMILY_PX = family()
# 연기 끝(-6)부터 가족 발 아래 윤곽선(FEET + 1)까지가 그림 높이
TOP, TALL = -6, FEET + 1 - (-6) + 1


def scene(cells, bare=False):
    """cells×cells 칸 그림. bare면 바탕도 가족도 없이 집만"""
    im = Image.new("RGBA", (cells, cells), (0, 0, 0, 0) if bare else SKY + (255,))
    ox = (cells - 24) // 2
    oy = (cells - 28) // 2 + 6 if bare else (cells - TALL) // 2 - TOP
    if not bare:
        for y in range(oy + 21, cells):
            for x in range(cells):
                tuft = y == oy + 21 and x % 5 == 2 or y > oy + 21 and (x * 3 + y * 5) % 11 == 0
                im.putpixel((x, y), (GRASS_D if tuft else GRASS) + (255,))
        for x, y in ((2, 3), (3, 3), (4, 3), (1, 4), (2, 4), (3, 4), (4, 4), (5, 4)):
            im.putpixel((ox - 12 + x, oy - 7 + y), CLOUD + (255,))
    for (x, y), c in list(HOUSE.items()) + ([] if bare else list(FAMILY_PX.items())):
        if 0 <= ox + x < cells and 0 <= oy + y < cells:
            im.putpixel((ox + x, oy + y), c + (255,))
    return im


def icon(size, cells, scale):
    """칸을 scale배로 키우고, 넘치는 가장자리(바탕뿐)는 잘라 size에 맞춘다"""
    im = scene(cells).resize((cells * scale, cells * scale), Image.NEAREST)
    o = (cells * scale - size) // 2
    return im.crop((o, o, o + size, o + size)).convert("RGB")


icon(192, 48, 4).save("public/icon-192.png")
icon(512, 52, 10).save("public/icon-512.png")
icon(512, 64, 8).save("public/icon-maskable-512.png")  # 가장자리가 잘려도 그림이 남도록 작게
icon(180, 46, 4).save("public/apple-touch-icon.png")
# 브라우저 탭: 바탕 없이 집만
scene(32, bare=True).resize((64, 64), Image.NEAREST).save("app/favicon.ico", sizes=[(32, 32), (64, 64)])
print("ok")
