#!/usr/bin/env python3
"""build-pic-font.py — make fonts/afd-pictures.woff2, the one-colour picture font.

Word pictures are emoji. Left to the phone, they come out as glossy colour
cartoons (12-13: Hakli men found them childish). This cuts Google's Noto Emoji
(the one-colour line font, SIL OFL 1.1 — fonts/OFL-NotoEmoji.txt) down to the
emoji the app actually offers, at weight 400, so it is small and works offline.

Usage (needs: pip install fonttools brotli):
  curl -L -o /tmp/NotoEmoji.ttf \
    "https://raw.githubusercontent.com/google/fonts/main/ofl/notoemoji/NotoEmoji%5Bwght%5D.ttf"
  python3 scripts/build-pic-font.py /tmp/NotoEmoji.ttf

Run it again after adding emoji to afd-words.js, data/concept-emoji.json or
add.html's picker. An emoji outside the font still shows, in the phone's colour.
"""
import json, re, sys, pathlib
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

ROOT = pathlib.Path(__file__).resolve().parent.parent
src = sys.argv[1]

text = set()
def add(s):
    if s: text.update(s)
add((ROOT / "afd-words.js").read_text())
add((ROOT / "add.html").read_text())
d = json.loads((ROOT / "data/concept-emoji.json").read_text())
for c in d.get("concepts", {}).values(): add(c.get("emoji") or "")
for c in d.get("custom", []): add(c.get("emoji") or "")
add("🧍‍♂️🧍‍♀️🧍👤👥")
# keep only emoji-ish code points (plus the joiners and selectors sequences need)
keep = "".join(ch for ch in sorted(text) if ord(ch) >= 0x2000 or ch in "#*0123456789")

font = TTFont(src)
font = instancer.instantiateVariableFont(font, {"wght": 400})
opts = subset.Options(); opts.flavor = "woff2"; opts.layout_features = ["*"]; opts.name_IDs = ["*"]
s = subset.Subsetter(opts); s.populate(text=keep); s.subset(font)
out = ROOT / "fonts/afd-pictures.woff2"
subset.save_font(font, str(out), opts)
print(f"{out.relative_to(ROOT)}: {out.stat().st_size} bytes, {len(keep)} code points")
