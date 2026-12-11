# 🌳 Word Tree

A fast, real-time word-connection game. Grow a **tree** of words from a **Root** word to a **Crown** word, one letter at a time. Unlike a classic word ladder, nobody waits in line: every word on the tree can sprout new branches, and everyone plays at once.

```
HARM ─┬─ HARD ── HERD ── HEED ── FEED ── FLED ── FLEE ── ♛ FREE
      ├─ HARE
      └─ FARM ── FIRM
```

## Play

Open `index.html` through any static web server (ES modules don't load from `file://`):

```bash
npm start          # zero-dependency server → http://localhost:8080
```

### Web: GitHub Pages
The workflow `.github/workflows/pages.yml` tests every push and deploys the repository's **default branch** to GitHub Pages.
One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**, then re-run the workflow (or push).
The game will be live at `https://<user>.github.io/<repo>/`.

### Android app
**Download:** https://github.com/oshal7/Word-tree/releases/latest/download/WordTree.apk. Open it on your phone and allow "install unknown apps" when asked. No Android Studio needed: GitHub builds the app.

### Android TV (Google TV, Fire TV, Sony / TCL / Mi TVs…)
The same APK is also a TV app: it shows up on the TV's home screen with its own banner, and the whole game works with the remote's arrows + OK (`scripts/android-tv.sh` adds the TV launcher entry and banner during the build; the banner comes from `scripts/make-tv-banner.mjs`).

Install it on a TV (no Play Store needed):
1. **Allow installs** — Google TV / Android TV: *Settings → System → About → click "Android TV OS build" 7 times* (turns on developer mode), then *Settings → Apps → Security & restrictions → Unknown sources* and allow the app you'll install from (e.g. Downloader). Fire TV: *Settings → My Fire TV → About → click your TV's name 7 times*, then *Developer options → Install unknown apps*.
2. **Get the APK onto the TV**, any one of:
   - **Downloader app** (free, in the TV's app store): type `oshal7.github.io/Word-tree/tv` → the download starts → *Install*.
   - **Send Files to TV** (free app on phone + TV): download `WordTree.apk` on your phone and send it over Wi-Fi.
   - **USB stick**: copy `WordTree.apk` onto it, plug it into the TV and open it with a file manager (e.g. *File Commander* / *X-plore*).
   - **ADB over Wi-Fi** (computer): turn on *Developer options → USB/Network debugging*, then `adb connect <tv-ip>` and `adb install -r WordTree.apk`.
3. Open **Word Tree** from the Apps row. Updates install the same way, over the old version (progress is kept).

On the TV: arrows move, **OK** presses, **Back** steps back (clears a picked letter → closes the meaning card → pauses). In a round: pick a letter tile → the keyboard opens on that letter → pick the new letter; **←** from the letters jumps to the tree, where OK picks the word to grow from. 💡 Hint twice puts the focus right on the answer key.

Playing together on a TV:
- **🎉 Party** (menu → Party, or More modes): 2–6 teams take turns on one screen, passing the remote. Each team gets its own puzzle with the same shortest-path length; time + 10 s per hint counts, and the lowest total wins.
- **👥 Friends**: create a room on the TV and everyone scans the QR code with their phone to play on their own device while the tree grows on the big screen.

The web version switches to the TV layout automatically on TV browsers; *Settings → 📺 TV & remote layout* (or `?tv=1`) turns it on or off by hand.

To publish a new version: bump `version` in `package.json`, then on GitHub go to **Actions → Android app → Run workflow** (keep "Publish a GitHub Release" ticked), or push a tag such as `v1.2.0`. The workflow builds the APK and creates a Release with `WordTree.apk` attached.

`.github/workflows/android.yml` wraps the same game in a native Android app with [Capacitor](https://capacitorjs.com) on every push:

| What | Where |
|---|---|
| Debug APK (sideload on any phone) | *Actions → Android app → latest run → Artifacts* |
| Signed release APK + `.aab` for Google Play | same, once signing secrets are added (below) |
| A GitHub Release with the files attached | push a version tag: `git tag v1.0.0 && git push origin v1.0.0` |

To get signed release builds, create a keystore once:
```bash
keytool -genkey -v -keystore wordtree.jks -alias wordtree -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 wordtree.jks   # → paste as ANDROID_KEYSTORE_BASE64
```
Then add the repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` (*Settings → Secrets and variables → Actions*). Keep the `.jks` file safe: Play Store updates must be signed with the same key.

Build locally (needs Android Studio / SDK + JDK 21): `npm ci && npm run android:add && npx cap open android`.
The Android project is generated from `capacitor.config.json` + `assets/` (icon & splash, regenerate with `npm run build:icons`), so `android/` isn't committed.

## Play Store & marketing kit
Everything needed to publish and advertise is in the repo, generated from real gameplay:
- `fastlane/metadata/android/en-US/`: store texts, 512 icon, feature graphic, 8 phone screenshots, 7" and 10" tablet screenshots
- `marketing/video/`: 9 ad videos with an original soundtrack (vertical, square and landscape at 30/15/6s)
- `marketing/`: strategy and ASO, ad copy, social posts, brand guide, Play Console answers, release checklist
- `privacy.html`: privacy policy · `.github/workflows/play-release.yml` and `play-listing.yml` upload to Google Play

See **[marketing/README.md](marketing/README.md)**.

## Rules

- Type a word that changes **exactly one letter, in the same position**, of **any** word on the tree (`HARM → HARD`, `HARM → FARM`).
- It must be a real English word of the same length. No anagrams and no repeated words.
- Any word can have many children, so the tree branches in parallel. Jump to another word whenever a branch stalls.
- The round ends the moment someone attaches the Crown word. The winning path lights up from Root to Crown and is compared with the shortest possible path.

### Modes
| Mode | Goal |
|---|---|
| 🤝 **Team up** | Everyone shares one tree and beats the countdown together. |
| 🏁 **Race** | Same canvas, colour-coded words. First to the Crown wins. You can hijack a rival's warm branch. If time runs out, the closest branch wins. |
| ⚔️ **Bot Duel** | 1-on-1 against a bot you choose (Pip · Juno · Ravi · Odile, Sprout → Expert) on one tree with a round timer. Single round, best of 3 or best of 5; every round is a fresh puzzle and your win/loss record is kept per opponent. |
| 🧘 **Solo** | Just you and the words (the timer is off unless you switch it on). |

### Feedback on the board
- **Warmth**: dots above each word count letters already in the Crown's position; warmer words glow orange. Matching letters are underlined.
- **Dead ends**: a word with no unused one-letter neighbours dims automatically.
- **Live cursors**: each player's cursor sits on the word they're working from, so every action is visible before it happens.
- **Activity feed**: every word, steal and hint is logged. Click an entry to fly the camera to that word.
- **Auto camera**: the board follows the tree as it grows and only re-zooms when it has to. It picks upward or sideways growth, whichever shows words bigger, and new words glow for a moment. As the tree gets bushy, sibling words are packed into compact columns. On tall phone screens the tree grows sideways (Root on the left, Crown on the right) to use the long axis.

### Play with Friends (online rooms)
Menu → **👥 Friends**. Create a room (Race or Co-op · **Easy / Moderate / Very difficult** · word level · timer · 2–5 players) and share the 5-character code, the invite link (`…/Word-tree/?room=CODE`) or the QR code shown in the room on bigger screens. Friends join from the website or the Android app. The host starts each round, and everyone follows into the next one automatically.

How it works: rooms are **peer-to-peer** (WebRTC via [PeerJS](https://peerjs.com)), so there's no game server to run. The host's device runs the real game engine (`js/engine.js`) and is the referee. Guests send moves and receive compact state snapshots (`js/netgame.js`), so the tree and the winner are identical on every screen. The free PeerJS matchmaking service only introduces the devices. To self-host it, run `npx peerjs --port 9000` and open the game with `?peer=yourhost:9000`.

Limits: everyone needs an internet connection. Some strict networks (certain mobile carriers or office firewalls) block direct peer-to-peer connections; adding a TURN relay server would fix that. If the host leaves, the room closes.

### Timer on or off
Every round is timed by default. On the "Ready?" screen before a round, switch the **Timer** off to play at your own pace (press `T` on a keyboard). In Bot Duel, choose **No timer**. The round then lasts until someone reaches the Crown, and the choice is remembered. Forest Run and the Blitz twist are always timed because they're built around the clock.

### Results
Kept to what matters: your **time**, your **steps** next to the best possible, and how many **hints** you used, then **your path** (Root → Crown) and the **shortest path**. Tap any word for its meaning. Results wait for you (no auto-advance, except in Forest Run), and the finished tree gets a couple of seconds to celebrate before the card appears; tap to skip. (There are no points, combos or fruit: the game is about the words.)

### More modes
- **🌲 Forest Run**: endless; every Crown adds time to your bank, and trees get harder; skip for −15s.
- **🌀 Weekly Twist**: Fog (words fade), Blitz (60s) or Locked Letter. Same puzzle for everyone that week.
- **Bot personalities**: Juno steals branches, Odile is sharp, Ravi is fast, Pip is sleepy. They taunt you in the ticker.

### Hints (unlimited)
There are no special powers, just **💡 Hint**, always available (key `1`). Results count how many you used, and a Campaign level's third star needs a hint-free solve:
1. First tap: selects the best word to grow from and lights up **the letter to change**.
2. Second tap: also lights up **the new letter** on the keyboard.

### Dictionary
Tap any word on the tree (or 📖) to see what it means, with an example and a 🔊 button. It works during the round and on the results screen. Definitions come from WordNet and are downloaded the first time you ask.

### Music and sound
An original, adaptive soundtrack, **"Curious Fox"**: a tiptoeing detective theme in D dorian at 104 BPM, played on pizzicato strings, harp, clarinet, flute and upright bass. It has five layers that loop seamlessly and are mixed live (`js/music.js`):
- **Menus:** the menu layer, with pizzicato, harp and the clarinet theme.
- **In a round:** a bass-and-pizzicato bed plus a woodblock groove. The flute melody fades in as the tree gets closer to the Crown, and a rush layer (fast pizzicato, snare and glockenspiel) comes in for the last 30 seconds or when a word is one letter away.

Paused games duck the music, and it steps back for the win or loss sting.

The sound effects use the same instruments and key (`audio/sfx-*.mp3`):
- Placing a word plays a note that climbs as you get closer.
- A mistake gets a soft woodblock "uh-uh".
- Hints twinkle, with a brighter twinkle when the letter is shown.
- One letter away plays a glockenspiel shimmer.
- Reaching the Crown plays a full flourish.

On the board, your words get a quick cheer ("Warmer!", "One away! 🔥"), and the winning word bursts into leaves. Music and sound effects switch off separately in ⚙ Settings.

Everything is synthesized from code. `python3 scripts/music/make-music.py audio` rebuilds the music and `python3 scripts/music/make-sfx.py audio` rebuilds the effects (both need numpy, scipy and ffmpeg).

### Word level (vocabulary)
Not everyone playing is a native English speaker, so vocabulary is a separate setting from puzzle difficulty. It's chosen in ⚙ Settings, in Custom game or in Bot Duel:

| Level | Words used |
|---|---|
| 🌱 **Simple** | Only the most common, basic English words (~1,000 per length; puzzle endpoints from the ~500 most basic, avoiding plurals). |
| 📘 **Everyday** | Common words most readers know (default). |
| 🎓 **Advanced** | Rich vocabulary, so rarer words appear. |

The word level picks the Root/Crown words, the words bots play, what Hint suggests, and the solution shown at the end. Players may always type any real word they know. Each level has its own Daily Tree. You can combine levels freely, e.g. a Hard 5-letter puzzle with Simple words.

### Difficulty
- **Easy**: 4-letter words with many routes. Warmth on.
- **Medium**: 4-letter bridge puzzles with narrow bottlenecks.
- **Hard**: 5-letter words with warmth hidden.

### Controls
Designed phone-first: during a round the system keyboard never opens, so the tree keeps the screen.
- **Swap (2 taps):** the word you're building from is shown as big tiles. Tap a letter, then a new letter on the built-in game keyboard; if that makes a real word it grows instantly.
- **Type:** type any whole word. It grows as soon as it's valid, attached to the selected word or the best matching word on the tree.
- Tap a word on the tree to build from it. After you place a word you keep building from it.
- Keyboard: type freely, `←`/`→` + a letter swaps, `Tab` picks another word, `Esc` clears, `1` hint. Menus and dialogs: arrow keys move, `Enter` presses.
- TV remote: see *Android TV* above.
- No zoom buttons: the camera follows the tree on its own and only re-zooms when it really has to. Pinch or drag to look around; it resumes following after 5s.
- Time is a thin bar at the top. A one-line ticker reports what other players did, including "⚠ Mira is one letter from the Crown!" alerts. There are no pop-up toasts.

## Content

- **Campaign**: 30 handcrafted levels in 3 chapters (Seedling → Sapling → Ancient Grove). Each level teaches one idea (warmth, hints, co-op, racing) and has 3 stars: reach the Crown, finish within the best path + a little slack, and solve it without a hint.
- **Daily Tree**: the same seeded puzzle for everyone each day, with a shareable emoji result.
- **Quick Play**: pick a mode, difficulty, 1–8 players, bot skill and time limit, or enter your own Root/Crown pair.

Bots (Sprout / Rookie / Skilled / Expert) stand in for other players. They know only everyday words, see a limited slice of the options each turn, take human-like thinking time, and telegraph their move with a cursor.

## Project layout

```
index.html            app shell
capacitor.config.json Android app config (Capacitor)
assets/               app icon & splash sources
css/style.css         theme, board and HUD styles (responsive)
js/dict.js            dictionary, word graph, BFS (pure, Node-compatible)
js/engine.js          game rules & state machine (pure, event-driven)
js/bots.js            AI players
js/board.js           SVG board: layout, camera, animations, cursors
js/levels.js          campaign, puzzle generator, daily puzzle
js/main.js            screens, HUD, input, results
data/words.js         generated word lists (SCOWL-derived)
scripts/build-words.mjs  regenerates data/words.js (npm run build:words)
scripts/build-web.mjs    copies the game into www/ (Pages + app)
scripts/make-icons.cjs   renders assets/*.png
.github/workflows/       pages.yml (web) · android.yml (APK/AAB)
tests/                node:test suite (npm test)
```

`engine.js` has no DOM dependencies and takes an injectable clock and RNG, so the same rules can run on an authoritative server. That is the path to real online multiplayer (WebSocket rooms broadcasting engine events).

## Word list

`data/words.js` is generated from [SCOWL](http://wordlist.aspell.net/) via the `wordlist-english` package. It has three tiers: *core* (puzzle endpoints), *common* (bots, hints and par paths) and *extra* (rarer words players may still play). Offensive words are filtered. See `data/WORDLIST-LICENSE.txt`.
Fonts (Fredoka, Nunito) are bundled under the SIL Open Font License (`css/fonts/OFL.txt`), so the game works offline.
