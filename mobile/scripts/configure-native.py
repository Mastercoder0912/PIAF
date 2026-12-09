#!/usr/bin/env python3
"""
Applies the project's own settings to freshly generated native projects. Run it right after `npx cap add ios` / `npx cap add android`
(Capacitor's generated files do not include these), from the mobile/ folder:  python3 scripts/configure-native.py
Safe to re-run: it changes nothing that is already set.
  iOS:     Info.plist  -> location usage text (shown in the permission prompt), export-compliance answer (standard HTTPS only)
  Android: manifest    -> approximate and precise location (used only by "Use my location"); GPS hardware not required
Then run  python3 scripts/generate-assets.py  for the icons and splash screens.
"""
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLIST = os.path.join(ROOT, "ios/App/App/Info.plist")
MANIFEST = os.path.join(ROOT, "android/app/src/main/AndroidManifest.xml")

PLIST_ADD = """	<key>ITSAppUsesNonExemptEncryption</key>
	<false/>
	<key>NSLocationWhenInUseUsageDescription</key>
	<string>PIAF uses your approximate location only when you tap "Use my location", to look up the weather where you are.</string>
"""
MANIFEST_ADD = """    <!-- Only used by the "Use my location" button, to look up the weather. Android asks the person when they tap it. -->
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-feature android:name="android.hardware.location.gps" android:required="false" />"""


def edit(path, marker, add, before):
    if not os.path.exists(path):
        print(f"skip (not generated yet): {os.path.relpath(path, ROOT)}")
        return
    text = open(path, encoding="utf-8").read()
    if marker in text:
        print(f"already set: {os.path.relpath(path, ROOT)}")
        return
    if before not in text:
        raise SystemExit(f"cannot find the place to edit in {path}")
    text = text.replace(before, add + before if before.startswith("\t<key>") else before + "\n" + add, 1)
    open(path, "w", encoding="utf-8").write(text)
    print(f"updated: {os.path.relpath(path, ROOT)}")


edit(PLIST, "NSLocationWhenInUseUsageDescription", PLIST_ADD, "\t<key>LSRequiresIPhoneOS</key>")
edit(MANIFEST, "ACCESS_COARSE_LOCATION", MANIFEST_ADD, '<uses-permission android:name="android.permission.INTERNET" />')
