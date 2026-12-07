"""Shrinks the PNG screenshots into the webp files the walkthrough embeds.

    python3 optimise.py <app-shots-dir> <admin-shots-dir> [out-dir]

App shots become m-<name>.webp at 420px wide (the phone figures); admin shots become
<name>.webp at 1000px. The names are what build_doc.py asks for.
"""
import pathlib
import sys

from PIL import Image

APP = pathlib.Path(sys.argv[1])
ADMIN = pathlib.Path(sys.argv[2])
OUT = pathlib.Path(sys.argv[3]) if len(sys.argv) > 3 else pathlib.Path(__file__).resolve().parent / "opt"


def conv(src: pathlib.Path, dst: pathlib.Path, width: int) -> None:
    im = Image.open(src).convert("RGB")
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im.save(dst, "WEBP", quality=78, method=6)


OUT.mkdir(parents=True, exist_ok=True)
for p in sorted(APP.glob("*.png")):
    conv(p, OUT / f"m-{p.stem}.webp", 420)
for p in sorted(ADMIN.glob("*.png")):
    conv(p, OUT / f"{p.stem}.webp", 1000)
print(f"{len(list(OUT.iterdir()))} files in {OUT}")
