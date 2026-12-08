#!/usr/bin/env bash
# Run after `npx cap add android`: colours the Android 12+ system splash with the brand coral,
# so the native splash (app icon on coral) flows straight into the in-app animated splash.
set -euo pipefail
STYLES=android/app/src/main/res/values/styles.xml
if grep -q 'windowSplashScreenBackground' "$STYLES"; then exit 0; fi
sed -i 's#<item name="android:background">@drawable/splash</item>#&\n        <item name="windowSplashScreenBackground">\#FF8F5B</item>#' "$STYLES"
grep -n 'windowSplashScreenBackground' "$STYLES"
