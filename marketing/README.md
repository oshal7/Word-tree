# Word Tree — Play Store and marketing kit

Everything needed to list, launch and advertise Word Tree. All visuals come from **real gameplay**: the director script stages the actual game. Everything can be regenerated with one command after the game changes.

## What's here

### Google Play listing — `fastlane/metadata/android/en-US/`
| File | Spec | Play Console field |
|---|---|---|
| `title.txt` | 27/30 chars | App name |
| `short_description.txt` | 76/80 chars | Short description |
| `full_description.txt` | 2,451/4,000 chars | Full description |
| `changelogs/default.txt` | ≤ 500 chars | Release notes |
| `images/icon.png` | 512×512 PNG | App icon |
| `images/featureGraphic.png` | 1024×500 PNG | Feature graphic |
| `images/phoneScreenshots/1–8.png` | 1080×1920 | Phone screenshots (captioned) |
| `images/sevenInchScreenshots/1–3.png` | 1920×1200 | 7-inch tablet screenshots |
| `images/tenInchScreenshots/1–3.png` | 2560×1600 | 10-inch tablet screenshots |

This is the standard fastlane *supply* layout. Upload it with the **Play listing sync** workflow or `fastlane listing` (see `fastlane/Fastfile`).

Phone screenshot story (one idea each, in order): **1** Change one letter → **2** Two taps per word → **3** Race clever rivals → **4** Combos and bridges → **5** Winning path → **6** Forest Run → **7** Simple-words mode → **8** 30 levels and daily puzzles.

### Videos with sound — `marketing/video/`
| File | Size | Use |
|---|---|---|
| `wordtree-landscape-30s.mp4` | 1920×1080 | **Play Store promo video** (upload to YouTube, link in listing) · YouTube ads |
| `wordtree-vertical-30s.mp4` | 1080×1920 | TikTok, Reels, Shorts · Google App Campaigns |
| `wordtree-vertical-15s.mp4` | 1080×1920 | Paid social (best length for in-feed ads) |
| `wordtree-vertical-6s.mp4` | 1080×1920 | Bumper ads · story teasers |
| `wordtree-square-30s/15s/6s.mp4` | 1080×1080 | Instagram and Facebook feed · App Campaigns |
| `wordtree-landscape-15s/6s.mp4` | 1920×1080 | YouTube pre-roll and bumpers |

All are H.264 + AAC at 30 fps with the moov atom at the front (fast start). The soundtrack is original and synthesized by `scripts/marketing/make-audio.py`: a music bed plus sound effects synced to every on-screen event. There's nothing to license. Storyboards are in `video/storyboard.md`.

### Banners — `marketing/graphics/banners/`
Google display ads (300×250, 336×280, 728×90, 320×50, 320×100, 160×600, 300×600, 1200×628, 1200×1200), X header (1500×500), YouTube channel art (2560×1440, safe-area aware), Facebook cover (1640×624), Instagram post (1080×1080) and story (1080×1920), and a profile avatar (800×800). Regenerate with `node scripts/marketing/make-banners.cjs`.

### Logo — `marketing/brand/logo/final/`
App icon, adaptive layers, symbol, one-colour, favicon, wordmark and lockups as clean SVG. See `brand/brand-guide.md`.

### Graphics — `marketing/graphics/`
- `social/post-1080x1350-*.png`: portrait feed posts
- `raw/phone-*.png`: uncaptioned 1200×2160 gameplay captures (for press, blog posts and new compositions)

### Strategy and copy
- `STRATEGY.md`: positioning, audiences, the Perception-First Design requirements behind the creatives, ASO, launch plan, KPIs
- `copy/ad-copy.md`: Google App Campaign headlines and descriptions, Meta/TikTok texts, hooks, YouTube copy
- `copy/social-posts.md`: Reddit, X, Instagram/TikTok, Product Hunt and press blurbs
- `brand/brand-guide.md`: logo, colours, type, voice, do's and don'ts
- `play-console/play-console-answers.md`: Data safety, content rating, target audience, store settings
- `play-console/release-checklist.md`: signing, first upload, every release, launch week
- `../privacy.html`: privacy policy (served at `https://oshal7.github.io/Word-tree/privacy.html`)

## Regenerating

Needs Node 22, Playwright + Chromium, ffmpeg, python3 + numpy.

```bash
npm start                                            # serve the game on :8080 (keep it running)
node scripts/marketing/capture-graphics.cjs          # icon screenshots, feature graphic, tablets, social
node scripts/marketing/capture-graphics.cjs phone    # …or just one group: phone | feature | tablet
node scripts/marketing/record-ads.cjs                # all 9 videos (≈ 8 min)
node scripts/marketing/record-ads.cjs vertical 15    # …or one format/cut
npm run build:icons                                  # app icon + splash sources in assets/
```

To change what the ads show, edit the storyboards in `marketing/tools/cuts.js`. Screenshot scenes live in `scripts/marketing/capture-graphics.cjs`. Both drive the real game through `marketing/tools/director.js`.

## Publishing

1. Follow `play-console/release-checklist.md`: keystore secrets, first manual upload, Data safety.
2. **Actions → Play listing sync** uploads the texts and images.
3. **Actions → Play release** uploads a signed AAB to internal, closed, beta or production as a draft.
4. Upload `wordtree-landscape-30s.mp4` to YouTube and paste the link as the listing's promo video.
