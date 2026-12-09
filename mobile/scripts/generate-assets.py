#!/usr/bin/env python3
"""
Regenerates every app icon and splash screen from the stopwatch artwork, drawn in code so it is crisp at any size
(public/icons/icon-512.png is the same drawing at 512 px). Needs Pillow:  pip install pillow
Run from the mobile/ folder:  python3 scripts/generate-assets.py
Safe to re-run; it overwrites the icon and splash images inside ios/ and android/ and writes the 1024 px master to assets/.
"""
import os
import math
from PIL import Image, ImageDraw
BG=(10,12,13); GREEN=(34,197,94); WHITE=(255,255,255)

def render(size, L=110, deg=40, hw=13, scale_ss=4, bg=BG, content=1.0, transparent=False):
    """Stopwatch icon drawn in 512-unit coordinates, scaled to `size`. content<1 shrinks the artwork (for adaptive-icon safe zone)."""
    ss=scale_ss; S=size*ss; k=S/512*content; off=(S-512*k)/2
    P=lambda x,y:(off+x*k, off+y*k)
    im=Image.new("RGBA",(S,S),(0,0,0,0) if transparent else bg+(255,))
    d=ImageDraw.Draw(im)
    cx,cy=255.5,271
    d.ellipse([*P(cx-154,cy-154),*P(cx+154,cy+154)],fill=GREEN)
    d.ellipse([*P(cx-121.5,cy-121.5),*P(cx+121.5,cy+121.5)],fill=bg if not transparent else (0,0,0,0))
    d.rounded_rectangle([*P(210,62),*P(302,89)],radius=7*k,fill=GREEN)
    d.rectangle([*P(243,85),*P(269,121)],fill=GREEN)
    d.ellipse([*P(cx-25.5,cy-25.5),*P(cx+25.5,cy+25.5)],fill=WHITE)
    t=math.radians(deg); ux,uy=math.cos(t),-math.sin(t); px,py=-uy,ux
    ex,ey=cx+L*ux,cy+L*uy
    d.polygon([P(cx+hw*px,cy+hw*py),P(ex+hw*px,ey+hw*py),P(ex-hw*px,ey-hw*py),P(cx-hw*px,cy-hw*py)],fill=WHITE)
    return im.resize((size,size),Image.LANCZOS)



SPLASH_BG = (248, 250, 252)  # #f8fafc, the app's own background, so launch -> app is not a colour flash
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RES = os.path.join(ROOT, "android/app/src/main/res")
IOS = os.path.join(ROOT, "ios/App/App/Assets.xcassets")


def rounded(img, radius_ratio):
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, *img.size], radius=int(img.size[0] * radius_ratio), fill=255)
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img.convert("RGBA"), (0, 0), mask)
    return out


def splash(w, h, tile_ratio=0.28):
    im = Image.new("RGB", (w, h), SPLASH_BG)
    tile = int(min(w, h) * tile_ratio)
    t = rounded(render(tile), 0.22)
    im.paste(t, ((w - tile) // 2, (h - tile) // 2), t)
    return im


def circle(img):
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).ellipse([0, 0, *img.size], fill=255)
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img.convert("RGBA"), (0, 0), mask)
    return out


def main():
    master = render(1024).convert("RGB")  # no transparency: the App Store rejects icons with an alpha channel
    os.makedirs(os.path.join(ROOT, "assets"), exist_ok=True)
    master.save(os.path.join(ROOT, "assets/icon-1024.png"))
    master.save(os.path.join(IOS, "AppIcon.appiconset/AppIcon-512@2x.png"))

    for size in (2732,):
        s = splash(size, size)
        for name in ("splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"):
            s.save(os.path.join(IOS, "Splash.imageset", name))

    for density, px in (("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)):
        d = os.path.join(RES, f"mipmap-{density}")
        legacy = render(px, content=0.92)
        legacy.save(os.path.join(d, "ic_launcher.png"))
        circle(render(px, content=0.92)).save(os.path.join(d, "ic_launcher_round.png"))
        fg = int(px * 108 / 48)  # adaptive layers are 108 dp; the visible window is the middle 66 dp
        render(fg, transparent=True, content=0.72).save(os.path.join(d, "ic_launcher_foreground.png"))

    # Capacitor's template ships a white adaptive-icon background and unused logo vectors; use our dark tile instead.
    with open(os.path.join(RES, "values/ic_launcher_background.xml"), "w", encoding="utf-8") as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0A0C0D</color>\n</resources>\n')
    for leftover in ("drawable/ic_launcher_background.xml", "drawable-v24/ic_launcher_foreground.xml"):
        path = os.path.join(RES, leftover)
        if os.path.exists(path):
            os.remove(path)

    for folder in sorted(os.listdir(RES)):
        path = os.path.join(RES, folder, "splash.png")
        if os.path.isfile(path):
            w, h = Image.open(path).size
            splash(w, h, tile_ratio=0.28 if min(w, h) >= 320 else 0.3).save(path)


if __name__ == "__main__":
    main()
