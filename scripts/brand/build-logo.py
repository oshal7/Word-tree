#!/usr/bin/env python3
"""Builds the Word Tree logo masters ("Sapling Tile") as clean SVG — letters outlined, no live text.

Concept: a classic ivory letter tile carrying a deep-green W, with a fresh three-leaf sapling growing
from behind its top edge — one letter, growing into a tree of words. Warm sunrise background.

Outputs to marketing/brand/logo/final/:
  wordtree-icon.svg                 full-bleed app icon (sunrise gradient + symbol)
  wordtree-icon-foreground.svg      Android adaptive icon foreground (symbol inside the 66% safe zone)
  wordtree-icon-background.svg      Android adaptive icon background
  wordtree-symbol.svg               symbol only, transparent (full colour, flat — no gradients/filters)
  wordtree-symbol-mono-black.svg    one-colour, black   ·  wordtree-symbol-mono-white.svg  one-colour, white
  wordtree-favicon.svg              simplified small-size cut (16–48 px)
  wordtree-wordmark-ink.svg / -cream.svg            "Word Tree" wordmark (outlined Fredoka)
  wordtree-lockup-horizontal-ink.svg / -cream.svg   symbol + wordmark side by side
  wordtree-lockup-stacked-ink.svg / -cream.svg      symbol above wordmark
Requires: pip install fonttools brotli   ·   run: python3 scripts/brand/build-logo.py
"""
import os
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
OUT = os.path.join(ROOT, 'marketing', 'brand', 'logo', 'final')
os.makedirs(OUT, exist_ok=True)

# ---- palette (see marketing/brand/brand-guide.md) ----
SUN_TOP, SUN_BOTTOM = '#FFB25B', '#FF6F5B'   # sunrise gradient
IVORY, IVORY_LO = '#FFFBF2', '#F0DDB9'       # tile
TILE_EDGE = '#D8B27E'                        # tile rim / depth
W_GREEN = '#1B6B47'                          # the letter
LEAF, LEAF_LO, STEM = '#7FDA63', '#2FA65A', '#2F8A4C'
INK, CREAM = '#173B2E', '#FFF7E8'


def font(weight):
    f = TTFont(os.path.join(ROOT, 'css', 'fonts', 'fredoka-latin.woff2'))
    if 'fvar' in f:
        f = instancer.instantiateVariableFont(f, {'wght': weight})
    return f


def text_path(text, size, x, y, weight=600, tracking=0, anchor='middle'):
    """Outline `text` at (x, baseline y). Returns (svg path d, advance width)."""
    f = font(weight)
    gs, cmap, hmtx = f.getGlyphSet(), f.getBestCmap(), f['hmtx']
    scale = size / f['head'].unitsPerEm
    names = [cmap[ord(c)] for c in text]
    width = sum(hmtx[n][0] for n in names) * scale + tracking * (len(text) - 1)
    cx = x - width / 2 if anchor == 'middle' else x
    pen = SVGPathPen(gs)
    for n in names:
        gs[n].draw(TransformPen(pen, (scale, 0, 0, -scale, cx, y)))
        cx += hmtx[n][0] * scale + tracking
    return pen.getCommands(), width


# ---- the symbol, on a 512 grid ----
# Tile: 300×300, r=62, centred at (246, 326), rotated −5°. Sapling: stem + three leaves behind the top edge.
TILE = dict(cx=246, cy=326, s=300, r=62, rot=-5)
W_PATH, _ = text_path('W', 214, TILE['cx'], TILE['cy'] + 76, weight=600)


def sapling(colour_leaf=f'url(#leaf)', colour_stem=STEM, flat_leaf=None):
    leaf = flat_leaf or colour_leaf
    return f'''<g transform="translate(36 52) scale(.86)">
    <path d="M262 196 C258 160 266 128 286 100" fill="none" stroke="{colour_stem}" stroke-width="18" stroke-linecap="round"/>
    <path d="M282 108 C292 60 336 36 388 44 C380 96 334 120 282 108 Z" fill="{leaf}"/>
    <path d="M270 150 C246 120 206 112 168 128 C192 164 236 172 270 150 Z" fill="{leaf}"/>
    <path d="M286 102 C276 72 284 40 310 18 C330 48 318 82 286 102 Z" fill="{leaf}"/></g>'''


def tile(fill_body, fill_depth, letter_fill, rim=TILE_EDGE, gloss=True, knockout=False):
    s, r, cx, cy = TILE['s'], TILE['r'], TILE['cx'], TILE['cy']
    x, y = cx - s / 2, cy - s / 2
    rect = f'M{x + r} {y}h{s - 2 * r}a{r} {r} 0 0 1 {r} {r}v{s - 2 * r}a{r} {r} 0 0 1 {-r} {r}h{-(s - 2 * r)}a{r} {r} 0 0 1 {-r} {-r}v{-(s - 2 * r)}a{r} {r} 0 0 1 {r} {-r}z'
    body = f'<g transform="rotate({TILE["rot"]} {cx} {cy})">'
    if fill_depth:
        body += f'<path d="{rect}" transform="translate(0 14)" fill="{fill_depth}"/>'
    if knockout:  # one-colour: the W is a real hole
        body += f'<path d="{rect} {W_PATH}" fill="{fill_body}" fill-rule="evenodd"/>'
    else:
        body += f'<path d="{rect}" fill="{fill_body}"/>'
        if rim:
            body += f'<path d="{rect}" fill="none" stroke="{rim}" stroke-opacity=".6" stroke-width="4"/>'
        if gloss:
            body += f'<rect x="{x + 8}" y="{y + 8}" width="{s - 16}" height="{s * .38}" rx="{r * .8}" fill="#FFFFFF" opacity=".38"/>'
        body += f'<path d="{W_PATH}" fill="{letter_fill}"/>'
    return body + '</g>'


GRADS = f'''<linearGradient id="sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{SUN_TOP}"/><stop offset="1" stop-color="{SUN_BOTTOM}"/></linearGradient>
<linearGradient id="ivory" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{IVORY}"/><stop offset="1" stop-color="{IVORY_LO}"/></linearGradient>
<linearGradient id="leaf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{LEAF}"/><stop offset="1" stop-color="{LEAF_LO}"/></linearGradient>'''


def write(name, w, h, body, defs='', title='Word Tree'):
    with open(os.path.join(OUT, name), 'w') as fh:
        fh.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}"><title>{title}</title>'
                 f'{"<defs>" + defs + "</defs>" if defs else ""}{body}</svg>\n')


SYMBOL_ICON = sapling() + tile('url(#ivory)', '#C9773F', W_GREEN)  # used on the sunrise background
SYMBOL_FLAT = sapling(flat_leaf=LEAF_LO) + tile(IVORY, TILE_EDGE, W_GREEN, gloss=False)

# App icon (full bleed, the launcher applies its own mask)
write('wordtree-icon.svg', 512, 512,
      '<rect width="512" height="512" fill="url(#sun)"/><circle cx="256" cy="220" r="210" fill="#FFFFFF" opacity=".12"/>' + SYMBOL_ICON,
      GRADS, 'Word Tree app icon')
# Adaptive icon: 108×108 dp canvas, keep art within the central 72 dp (66.7%) safe zone
write('wordtree-icon-background.svg', 512, 512, '<rect width="512" height="512" fill="url(#sun)"/><circle cx="256" cy="220" r="210" fill="#FFFFFF" opacity=".12"/>', GRADS)
write('wordtree-icon-foreground.svg', 512, 512, f'<g transform="translate(256 256) scale(.62) translate(-246 -270)">{SYMBOL_ICON}</g>', GRADS)
# Symbol masters
write('wordtree-symbol.svg', 512, 512, SYMBOL_FLAT)
write('wordtree-symbol-mono-black.svg', 512, 512, sapling(flat_leaf='#000', colour_stem='#000') + tile('#000', None, None, knockout=True))
write('wordtree-symbol-mono-white.svg', 512, 512, sapling(flat_leaf='#fff', colour_stem='#fff') + tile('#fff', None, None, knockout=True))
# Favicon cut: the app icon simplified for 16–48 px — flat coral, no gloss/gradients, symbol enlarged
write('wordtree-favicon.svg', 512, 512,
      f'<rect width="512" height="512" rx="112" fill="#FF7F5A"/>'
      f'<g transform="translate(256 262) scale(1.08) translate(-246 -270)">{sapling(flat_leaf=LEAF_LO)}{tile(IVORY, "#C9773F", W_GREEN, rim=None, gloss=False)}</g>')

# Wordmark + lockups (outlined Fredoka 600, slight negative tracking)
for tone, colour in (('ink', INK), ('cream', CREAM)):
    wm_word, w1 = text_path('Word', 150, 0, 150, weight=600, tracking=-2, anchor='start')
    wm_tree, w2 = text_path('Tree', 150, w1 + 34, 150, weight=600, tracking=-2, anchor='start')
    total = w1 + 34 + w2
    tree_colour = '#2FA65A' if tone == 'ink' else '#7FDA63'
    write(f'wordtree-wordmark-{tone}.svg', int(total + 8), 200, f'<path d="{wm_word}" fill="{colour}"/><path d="{wm_tree}" fill="{tree_colour}"/>')
    # horizontal: symbol (512 grid scaled to 200 high) + wordmark
    write(f'wordtree-lockup-horizontal-{tone}.svg', int(230 + total + 20), 230,
          f'<g transform="scale(.45) translate(0 -2)">{SYMBOL_FLAT}</g>'
          f'<g transform="translate(240 20)"><path d="{wm_word}" fill="{colour}"/><path d="{wm_tree}" fill="{tree_colour}"/></g>')
    # stacked
    W = int(max(total, 512 * .8) + 40)
    write(f'wordtree-lockup-stacked-{tone}.svg', W, 640,
          f'<g transform="translate({(W - 512 * .8) / 2} 0) scale(.8)">{SYMBOL_FLAT}</g>'
          f'<g transform="translate({(W - total) / 2} 430)"><path d="{wm_word}" fill="{colour}"/><path d="{wm_tree}" fill="{tree_colour}"/></g>')
# The game's home screen uses the cream lockup directly.
import shutil
shutil.copy(os.path.join(OUT, 'wordtree-lockup-horizontal-cream.svg'), os.path.join(ROOT, 'icons', 'wordtree-lockup-cream.svg'))
print('wrote', sorted(os.listdir(OUT)))
