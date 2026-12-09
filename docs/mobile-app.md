# PIAF (Running Pacer) as an iOS and Android app

This is a beginner's guide. You do not need to know Swift or Kotlin. The apps are the **same React code as the website**, packaged inside a thin native shell by [Capacitor](https://capacitorjs.com).

## What exists, and what does not

| | Status |
|---|---|
| Website on Vercel | Unchanged. `npm run build` and the `api/` functions work exactly as before. |
| `mobile/` folder | Capacitor 9 project with an **iOS** project (`mobile/ios`) and an **Android** project (`mobile/android`), both generated and configured (icons, splash, location permissions). |
| Code changes for native | The weather calls can use an absolute address, the two `api/` functions allow cross-origin calls (CORS), and the page keeps clear of notches and status bars. |
| **Not done / not tested on a phone** | Nobody has opened these projects in Xcode or Android Studio yet. They were generated and checked for consistency on a Linux machine, which cannot build either app. Expect to fix small things on your first build. Section 9 lists the likeliest ones. |

## 1. How it works (the one idea to understand)

A phone app built this way is a small native program whose whole window is a **web view** (a browser with no address bar) showing your built website files, which are stored *inside* the app.

Consequences:

1. **The app does not load from Vercel.** The page is bundled into the app. A website change reaches phones only after you rebuild the app and release a new version (a few hours to a few days for store review). Only the `api/` functions update instantly.
2. **Weather still works through your server.** The app calls your Vercel functions over the internet. That is why the native build needs `API_BASE_URL`, the address of your deployed site, baked in. On the website, calls stay relative (`/api/weather`) and nothing changes.
3. **Old app versions keep calling your API forever.** If you ever change `/api/weather` or `/api/forecast`, keep the old response shape working, or old installs break.
4. **The WeatherAPI key is still never in the app.** Anything inside an app can be extracted, which is why the key stays on Vercel.

## 2. What you need (and what it costs)

| You need | For | Cost |
|---|---|---|
| A **Mac** with **Xcode** (free, from the Mac App Store) | Building anything for iPhone. There is no way around this; iOS apps can only be built on macOS. | Mac hardware |
| **Android Studio** (free; Windows, Mac or Linux) | Building for Android | Free |
| **Node 24 or newer** | The `mobile/` tools (the website itself still uses Node 22; use `nvm` to switch) | Free |
| An **Apple ID** | Running on your own iPhone | Free (builds expire after 7 days) |
| **Apple Developer Program** | TestFlight and the App Store | About $99 per year |
| **Google Play Console** account | Google Play | About $25 once |

Prices and rules change; confirm them on Apple's and Google's sign-up pages before paying.

If you have no Mac: you can still do Android now and ship iOS later, or install the website on iPhones as a home-screen app (see section 10).

**Check the version requirements for your machine.** Capacitor 9 asks for a recent Xcode (27.0 or newer, as of writing) and Android Studio. If your Mac cannot run that Xcode, use Capacitor 8 instead: change `^9.1.1` to `^8.0.0` in `mobile/package.json`, delete `mobile/ios` and `mobile/android`, run `npm install` and `npx cap add ios` / `npx cap add android` inside `mobile/`, then run `python3 scripts/configure-native.py` and `python3 scripts/generate-assets.py` from `mobile/`. Check the Capacitor docs for current requirements.

## 3. One-time setup

```bash
# from the repository root
npm install                 # the website (Node 22 is fine)
nvm use 24                  # or install Node 24 from nodejs.org
npm run mobile:install      # installs Capacitor into mobile/
```

## 4. Build the native bundle

Your deployed website is `https://running-pacer-prototype.vercel.app`; the examples below use it. It must be **https**, with no path and not `localhost` (on a phone, "localhost" is the phone). The build refuses to run otherwise, on purpose.

```bash
API_BASE_URL=https://running-pacer-prototype.vercel.app npm run mobile:sync
```

This type-checks, builds the website into `dist-native/` with that address baked in, and copies it into both native projects. **Run it again whenever you change the web code.**

## 5. Run it on Android

1. Install Android Studio and open it once so it downloads the Android SDK.
2. Run `API_BASE_URL=https://running-pacer-prototype.vercel.app npm run mobile:android`. This syncs and opens the Android project in Android Studio.
3. Wait for the Gradle sync (first time: several minutes).
4. Make a virtual phone: **Tools → Device Manager → Create device**, pick a Pixel and a recent system image.
5. Press the green **Run** button. The app opens in the emulator.
6. To use your real Android phone: enable **Developer options → USB debugging**, plug it in, and pick it in the device list.

## 6. Run it on iPhone

1. Install Xcode and open it once (accept the licence and let it install components).
2. Run `API_BASE_URL=https://running-pacer-prototype.vercel.app npm run mobile:ios`. This syncs and opens Xcode.
3. In Xcode, click **App** in the left list, then **Signing & Capabilities**. Tick **Automatically manage signing** and choose your **Team** (sign in with your Apple ID under *Xcode → Settings → Accounts*).
4. Pick a simulator (for example "iPhone 17") at the top and press **Run** (▶).
5. For your real iPhone: plug it in, trust the computer, enable **Settings → Privacy & Security → Developer Mode**, pick it at the top and press Run. With a free Apple ID the install lasts 7 days, then you re-run.

## 7. Before you ever upload to a store

- **App name and ID.** The app is called **PIAF** (set in `mobile/capacitor.config.json`, and so on the home screen and in both projects). Its ID is `com.mastercoder0912.piaf`. The ID is **permanent** once the app is in a store, so be sure before your first upload. To change either, edit `appId` / `appName` in `mobile/capacitor.config.json`, then regenerate the projects from `mobile/`: delete `ios` and `android`, run `npx cap add ios` and `npx cap add android`, then `python3 scripts/configure-native.py` (location permission text and encryption answer) and `python3 scripts/generate-assets.py` (icons and splash). The person or company name shown on the store page ("PIAF by mastercoder0912") is the **developer name on your Play Console / Apple Developer account**, not something the code sets; `package.json` records `mastercoder0912` as the author.
- **Version numbers.** iOS: `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` in Xcode. Android: `versionName` / `versionCode` in `mobile/android/app/build.gradle`. Every upload to a store needs a higher build number than the last.
- **Privacy policy page** at a public address. Both stores require one. Tell the truth about this: when someone taps "Use my location" (or types a place), the place or approximate coordinates (rounded to about 1 km) go to your server and on to WeatherAPI.com. The app has no accounts and stores nothing about the person.
- **Encryption question (Apple).** `ITSAppUsesNonExemptEncryption` is set to false because the app only uses standard HTTPS. Confirm that answer is right for you when you submit.
- **Map tiles.** The course map loads tiles from `tile.openstreetmap.org`. Its [usage policy](https://operations.osmfoundation.org/policies/tiles/) discourages heavy use and wants proper attribution, and a store app can look like heavy use. Before launch, use a tile provider with an API key or a plan for it (free tiers exist). That is a separate task.

## 8. Putting it in testers' hands, then the stores

1. **Android: Play Console → create the app → upload an *app bundle* (.aab).** In Android Studio: *Build → Generate Signed App Bundle*. It creates a **keystore** (your signing key). **Back it up somewhere safe and never commit it.** Use *Play App Signing*, which Google offers by default.
2. **iPhone: Xcode → Product → Archive → Distribute App → App Store Connect.** The build appears in **TestFlight**, where you invite testers by email.
3. **Google's testing rule.** As of writing, a *new personal* Play developer account must run a closed test with at least **12 testers for 14 days in a row** before it can publish to the public. Start that clock early. Confirm in the Play Console help, since the rules change.
4. Fill in the store listing: description, screenshots (the simulators can capture them), age rating, the privacy details (Apple "App Privacy", Google "Data safety": **location, collected, used for app functionality**).
5. Submit. Reviews usually take from hours to a few days.

**A fair warning about Apple review.** Apple rejects apps that are "just a website in a wrapper" (guideline 4.2, minimum functionality). Running Pacer has real offline calculations, a stopwatch and tools, so it is on the safe side, but it is a risk worth knowing about. If you get a rejection, read the message, reply and adjust.

## 9. Things to check on the first device test

These are the unknowns I could not verify without a phone:

- **Top and bottom spacing.** The header should clear the notch or status bar (`env(safe-area-inset-*)` in `src/styles.css`). On Android, Capacitor 9 handles insets natively on older WebViews and passes them through to CSS on newer ones; confirm on a real phone and an emulator.
- **Stopwatch with the screen off.** The Live Pacer measures elapsed time with a monotonic clock, so it should stay correct if the app is backgrounded, but the phone may sleep mid-race. A keep-awake option is a good next feature.
- **"Use my location".** Should show the system permission prompt, then fill in the weather. Denying it should show the existing friendly message.
- **Links** (the weather card's provider link) should open in the phone's browser, not replace the app.
- **Landscape and tablets.** Layouts were checked at 320 to 1280 px wide in a browser, not in the app shell.
- **Keyboard.** Number fields should pop the right keyboard and not hide behind it.

## 10. Alternatives to know about

- **Home-screen install (no store):** the website already has a manifest and icons. On iPhone: Safari → Share → Add to Home Screen. It costs nothing and has no review, though it is not in an app store and has weaker background behavior.
- **Android only first (no Mac):** the realistic route today. Everything in sections 3 to 5 and 8 works on Linux, Windows or Mac; skip section 6 and the iPhone parts of section 8. The generated iOS project simply waits in `mobile/ios` until you have a Mac.

## 11. Updating the app later

1. Change the web code, test with `npm test`, deploy to Vercel as usual.
2. Bump the version numbers (section 7).
3. `API_BASE_URL=https://running-pacer-prototype.vercel.app npm run mobile:sync`, then archive and upload again (section 8).

## 12. Command cheat sheet

| Command | What it does |
|---|---|
| `npm run build` | The website, into `dist/` (Vercel runs this) |
| `npm run build:native` | The in-app bundle, into `dist-native/` (needs `API_BASE_URL`) |
| `npm run mobile:sync` | Build the bundle and copy it into both native projects |
| `npm run mobile:android` / `mobile:ios` | Sync, then open Android Studio / Xcode |
| `python3 scripts/configure-native.py` (in `mobile/`) | Re-apply the location permissions to freshly generated projects |
| `python3 scripts/generate-assets.py` (in `mobile/`) | Re-draw icons and splash screens (needs `pip install pillow`) |
| `npx cap doctor` (in `mobile/`) | Capacitor's own environment check |

## 13. Troubleshooting

- **"API_BASE_URL is required…"**: you ran a native build without the address. Set it as in section 4.
- **App opens but weather says unavailable**: check the address is your *deployed production* site, that `WEATHERAPI_KEY` is set in Vercel, and that the deployed site includes the CORS change (`api/weather.ts` answers with `Access-Control-Allow-Origin`). Open `https://your-site/api/weather?q=lubbock` in a browser to test the function directly.
- **Blank white screen**: you forgot `npm run mobile:sync` after changing code, or the build failed. Re-run it and read the first error.
- **Xcode says "No such module" or signing errors**: choose your Team in Signing & Capabilities; run `npm run mobile:sync` again.
- **Gradle errors on first open**: let the sync finish, accept SDK licence prompts, and use the JDK that Android Studio bundles (Settings → Build Tools → Gradle).
