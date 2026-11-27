# Word Tree — brand guide

## Name and tagline
- Name: **Word Tree** (two words, title case). In the wordmark, "Tree" is mint.
- Tagline: **Change one letter. Grow the tree. Reach the Crown.**
- Short tagline: **The word game that grows.**

## Logo and icon
- App icon: `assets/icon-only.png` (1024px). The store icon is `fastlane/metadata/android/en-US/images/icon.png` (512px). Android adaptive layers are `assets/icon-foreground.png` and `assets/icon-background.png`.
- The mark is a Root tile with two branches (mint = you, pink = rival) and a gold Crown.
- Clear space: at least 25% of the icon width. Don't add outlines, drop shadows on light backgrounds, or text inside the icon.
- Regenerate with `npm run build:icons` (`scripts/make-icons.cjs`).

## Colour
| Token | Hex | Use |
|---|---|---|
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

Gold is reserved for the Crown and for reward moments. Use it for at most one phrase per headline.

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
