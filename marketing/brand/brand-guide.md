# Word Tree — brand guide

## Name and tagline
- Name: **Word Tree** (two words, title case). In the wordmark, "Word" is ink (or cream on dark) and "Tree" is leaf green.
- Tagline: **Change one letter. Grow the tree. Reach the Crown.**
- Short tagline: **The word game that grows.**

## Logo — "Sapling Tile"
**Idea:** a classic ivory letter tile carrying a deep-green **W**, with a fresh sapling growing from behind its top edge: *one letter, growing into a tree of words*. On the app icon it sits on a warm sunrise gradient, which no other word game uses (most are blue or purple).

Chosen in round 4 of the logo exploration, made with the logo-design skill (`oshal7/Brand-Design-Skill`). Rounds 1–3 were rejected as too abstract or too childish for an all-ages audience. They're kept in `logo/concepts/` and `logo/round2–4/` for reference.

| File (`marketing/brand/logo/final/`) | Use |
|---|---|
| `wordtree-icon.svg` | App icon master (full bleed; launchers apply their own mask) |
| `wordtree-icon-foreground.svg` + `-background.svg` | Android adaptive icon layers (art inside the 66% safe zone) |
| `wordtree-symbol.svg` | Symbol alone, flat full colour, any light background |
| `wordtree-symbol-mono-black.svg` / `-mono-white.svg` | One-colour (W is a real cut-out): stamps, embossing, single-colour print |
| `wordtree-favicon.svg` | Small-size cut for 16–48 px (flat, enlarged symbol) |
| `wordtree-lockup-horizontal-ink.svg` / `-cream.svg` | Symbol + wordmark: ink on light/sunrise, cream on dark |
| `wordtree-lockup-stacked-ink.svg` / `-cream.svg` | Square spaces: splash, posters, profile banners |
| `wordtree-wordmark-ink.svg` / `-cream.svg` | Wordmark alone ("Word" ink or cream + "Tree" green) |

The wordmark is Fredoka SemiBold converted to outlines, so no font is needed to use it. Rebuild everything with `python3 scripts/brand/build-logo.py`, then `npm run build:icons` for the app's PNGs. Web icons live in `icons/`.

- **Clear space:** at least the height of the sapling's top leaf on every side.
- **Minimum size:** symbol 24 px (use the favicon cut below 48 px); horizontal lockup 120 px wide.
- **Don't:** recolour the W, remove the sapling, straighten the −5° tilt, add outlines or effects, or put the ink lockup on dark backgrounds (use the cream one).

## Colour
| Token | Hex | Use |
|---|---|---|
| Sunrise | `#FFB25B` → `#FF6F5B` | App icon, splash, store art, banners, ad end cards |
| Tile ivory | `#FFFBF2` → `#F0DDB9` | The letter tile |
| Letter green | `#1B6B47` | The W; CTA buttons in marketing |
| Leaf | `#7FDA63` → `#2FA65A` | Sapling; "Tree" in the wordmark |
| Ink | `#173B2E` | Wordmark "Word" on light backgrounds |
| Night | `#0D1F1B` | Backgrounds |
| Deep green | `#15332D` | Panels |
| Mint | `#5EE6A8` | "You", primary buttons, "Tree" |
| Gold | `#FFD76A` | Crown, score, highlights in headlines |
| Card | `#F6EFE2` | Word tiles |
| Bark | `#C9A27E` | Root word |
| Pink | `#FF8FAB` | Rival 1 |
| Sky | `#7CC8FF` | Rival 2 |
| Amber | `#FFB84D` | Rival 3, warnings |
| Coral | `#FF6B6B` | Danger, low time |

The **brand** (icon, store, ads) is sunrise + ivory + green. The **game UI** keeps the night-garden theme below so the colourful tree stands out. Gold is reserved for the Crown and for reward moments. Use it for at most one phrase per headline.

## Typography
- **Fredoka** (700/600) for headlines, word tiles and numbers.
- **Nunito** (800/700) for body text and labels.
- Both are bundled in `css/fonts/` (SIL Open Font License).

## Voice
- Short, playful, concrete: "Steal the win!", "So close!", "Grow your tree."
- Speak to "you". Use verbs first. No jargon.
- Honest: rivals are bots; "free" means free with no ads.
- Friendly to learners: use simple words in UI copy (the game is played by non-native speakers).

## Do and don't
| ✅ Do | ❌ Don't |
|---|---|
| Show real gameplay (the tree growing) | Use stock photos or fake UI |
| One idea per screenshot or ad beat | Stack features in one frame |
| Gold for Crown and score moments | Gold body text |
| "Race clever rivals" | "Play your friends online" (not true yet) |
