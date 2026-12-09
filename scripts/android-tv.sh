#!/usr/bin/env bash
# Run after `npx cap add android`: makes the same APK an Android TV app.
#  • LEANBACK_LAUNCHER puts Word Tree on the TV home screen / Apps row (needed even when sideloaded).
#  • touchscreen + leanback "not required" lets TVs (no touchscreen) install it.
#  • android:banner is the 320×180 tile TVs show instead of the round phone icon.
set -euo pipefail
MAN=android/app/src/main/AndroidManifest.xml
RES=android/app/src/main/res
mkdir -p "$RES/drawable-xhdpi"
cp resources/tv/banner.png "$RES/drawable-xhdpi/tv_banner.png"
if grep -q 'LEANBACK_LAUNCHER' "$MAN"; then exit 0; fi
sed -i 's#<category android:name="android.intent.category.LAUNCHER" />#&\n                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />#' "$MAN"
sed -i 's#<application#<application\n        android:banner="@drawable/tv_banner"#' "$MAN"
sed -i 's#<uses-permission android:name="android.permission.INTERNET" />#&\n    <uses-feature android:name="android.software.leanback" android:required="false" />\n    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />#' "$MAN"
grep -nE 'LEANBACK|banner|uses-feature' "$MAN"
test "$(grep -cE 'LEANBACK_LAUNCHER|tv_banner|android.software.leanback|android.hardware.touchscreen' "$MAN")" -eq 4
