# Play Console — ready-to-paste answers

Package name: `io.github.oshal7.wordtree` (from `capacitor.config.json`). It can't be changed after the first upload.
Privacy policy URL: `https://oshal7.github.io/Word-tree/privacy.html` (deployed with the web build).

These answers are correct for the current build: offline solo modes plus optional **peer-to-peer online rooms** (Play with Friends), no ads, no analytics, no purchases.
**Re-check them before adding a game server, chat, ads, analytics or purchases.**

---

## Store settings
| Field | Value |
|---|---|
| App category | **Game → Word** |
| Tags (pick up to 5) | Word, Puzzle, Casual, Brain games, Offline |
| Contact email | *(your support email; required)* |
| Website | `https://oshal7.github.io/Word-tree/` |
| Privacy policy | `https://oshal7.github.io/Word-tree/privacy.html` |
| Free / paid | Free |
| Contains ads | **No** |
| In-app purchases | **No** |

## App content → Data safety
| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | **No** (see note) |
| Is all of the user data collected by your app encrypted in transit? | Not applicable (no data collected) |
| Do you provide a way for users to request that their data is deleted? | Not applicable. Progress is stored only on the device; uninstalling deletes it; room data disappears when the room closes. |

Result shown on the store: **"No data collected · No data shared with third parties."**

Why this is accurate: progress, settings and scores are stored in WebView `localStorage` on the device. In **Play with Friends**, the display name and moves go *directly* to the other players the user chose to play with (peer-to-peer WebRTC); the developer never receives or stores them. Google's Data safety guidance exempts data sent to other users at the user's direction. The PeerJS matchmaking service only handles the room code and connection metadata (IP) to connect the devices, and stores nothing.
**Review note:** if a reviewer disagrees, the conservative answer is "Data shared: App activity → Other user-generated content (display name, moves) · purpose: App functionality · not stored". The VIBRATE permission doesn't count as user data.

## App content → Content rating (IARC questionnaire)
- Category: **Game** (Puzzle/Word)
- Violence, fear, sexuality, gambling, drugs, crude humour: **No**
- Language: **No profanity.** The dictionary filters slurs and explicit vulgarities (`scripts/build-words.mjs`). Bots never play words from the soft-filter list.
- Users can interact or exchange information: **Yes**. Online rooms show other players' chosen display names and their moves. There is **no chat**, and rooms are private and invite-only (code).
- Shares user location: **No** · Digital purchases: **No** · Unrestricted internet: **No**
- IARC adds an **"Users Interact"** notice to the rating; the age rating itself stays Everyone / PEGI 3.

Expected rating: **Everyone / PEGI 3 / USK 0**

## App content → Target audience and content
- Recommended target age groups: **13–15, 16–17, 18+**
- Children under 13: the game is suitable for kids and the privacy policy covers them. But targeting under-13s opts into the Families Policy and "Teacher Approved" requirements. Start with 13+, then add younger groups once you've reviewed the [Families Policy](https://support.google.com/googleplay/android-developer/answer/9893335).
- Appeals to children? **No** (neutral, all-ages design)

## App content → other declarations
| Declaration | Answer |
|---|---|
| Ads | No ads |
| App access | All functionality is available without special access (no login) |
| News app | No |
| COVID-19 contact tracing | No |
| Government app | No |
| Financial features | None |
| Health | None |
| Data safety | See above |

## Main store listing
Text and images live in `fastlane/metadata/android/en-US/` (title, short and full description, icon, feature graphic, phone, 7" and 10" screenshots, release notes).
Upload them with the **Play listing sync** workflow, or with `fastlane supply`; see `marketing/README.md`.

**Promo video:** upload `marketing/video/wordtree-landscape-30s.mp4` to YouTube (public or unlisted, ads off), then paste the URL in *Main store listing → Video*.
Play only accepts YouTube links for the promo video.
