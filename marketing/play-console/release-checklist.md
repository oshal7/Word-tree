# Play Store release checklist

## One-time setup
1. **Developer account:** create one at <https://play.google.com/console> ($25 one-time). New *personal* accounts must run a **closed test with at least 12 testers for 14 days** before they can publish to production. Plan for it.
2. **Upload key (signing):** create a keystore once and keep it safe. Losing it means you can't update the app.
   ```bash
   keytool -genkey -v -keystore wordtree.jks -alias wordtree -keyalg RSA -keysize 2048 -validity 10000
   base64 -w0 wordtree.jks > wordtree.jks.b64
   ```
   Add the repository secrets *(Settings → Secrets and variables → Actions)*: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
   Keep **Play App Signing** on (the default). Google holds the app-signing key; your keystore is the upload key.
3. **Create the app** in Play Console: name *Word Tree*, Game, Free. Fill in **App content** using `play-console-answers.md`.
4. **First upload by hand:** Play requires the very first AAB to be uploaded in the Console.
   Push a tag (`git tag v1.0.0 && git push origin v1.0.0`). The *Android app* workflow builds `WordTree-1.0.0.aab` and attaches it to a GitHub Release. Upload that file to *Testing → Internal testing*.
5. **Automated uploads (optional, after step 4):** create a Google Cloud service account with Play Console access (*Users and permissions → invite the service-account email → Release manager*). Save its JSON key as the repository secret `PLAY_SERVICE_ACCOUNT_JSON`.

## Every release
- [ ] Bump `version` in `package.json` (shown as versionName). versionCode is the CI run number, so it always increases.
- [ ] Update `fastlane/metadata/android/en-US/changelogs/default.txt` (500 characters max).
- [ ] `npm test` passes; play one round on a phone (the debug APK from the *Android app* workflow).
- [ ] Tag `vX.Y.Z` and push → signed AAB and APK attached to a GitHub Release.
- [ ] *Actions → Play release → Run workflow*: pick the track (internal, alpha/closed, beta, production). It uploads the AAB as a **draft** release; review and roll out in the Console.
- [ ] If screenshots or text changed: *Actions → Play listing sync → Run workflow*.

## Launch week
- [ ] Closed test, 12+ testers for 14 days (ask friends, ESL classes, r/wordgames). Collect feedback in a form.
- [ ] Store listing experiment: test the first screenshot (hero vs. "Two taps per word") and the icon variants.
- [ ] Upload the promo video to YouTube and link it in the listing.
- [ ] Post the launch content from `marketing/copy/social-posts.md`.
- [ ] Start a small Google App Campaign (installs) using `marketing/copy/ad-copy.md` and the vertical, square and landscape videos.
