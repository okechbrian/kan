# Kan Android preview

This Expo client opens the production HTTPS till in a dedicated Android WebView. It shares Kan’s deployed Dexie ledger, PIN rules, service worker, backup and sync code. It has no second database or injected credential bridge. Android Back follows in-app history. External top-level links and new windows are blocked. Use a browser for external sites. Android app storage is separate from Chrome. A paired browser is not automatically a paired app.

## Build and install

Use Node 22, JDK 17 and the Android SDK. In this directory run `npm ci`, `npm test` and `npm run generate`. The Android preview workflow removes template debug signing before building the unsigned release and checks target SDK 36. It uploads only the unsigned preview. Its temporary emulator key never signs the distributed APK.

Download the unsigned artifact matching the intended commit. On the designated Windows test PC, run `./sign-preview.ps1 -UnsignedApk ./kan-unsigned.apk -OutputApk ./kan-test.apk` using the existing Android debug key. Verify the signature and signer fingerprint before installing. For upgrades use `adb install -r kan-test.apk` on the selected test device with the same package and signing key. Never uninstall to resolve a key mismatch. Back up and sync before an update. The preview identity and test key are unsuitable for release.

## Device acceptance still required

1. Install on the test phone. Open online and choose Join existing shop. Sign in as a test owner and connect the synthetic branch. Unlock it, sync and check More → Install Kan for offline readiness. Use a dedicated test branch. Preview transactions sync to the real server.
2. Verify opening float, stock and sales baseline. Disconnect mobile data and Wi-Fi, force-stop and reopen, unlock by PIN, record a cash sale and check the receipt, stock and queued records. Reopen offline and check that no sale is duplicated.
3. While offline, install a higher version with the same signing key. Recheck the books and pending sale. Reconnect, unlock, sync twice and verify the sale and stock exactly once on a second device. Confirm a different business cannot see this ledger.
4. Verify backup export and restore on an empty profile. Do not clear app storage with unsynced records. Test interruptions and low storage. Keep phone acceptance open until these results are recorded.

## Store gates

Before publication, confirm the business’s Play Console identity, final package ID and upload key. Increase versionCode, build a production AAB, enroll in Play App Signing, review permissions and 16 KB compatibility and test actual supported devices. Verify privacy policy, account deletion inside and outside the app, Data safety, content rating, support, screenshots and reviewer access. Check testing requirements for the actual account. Publication is a separate decision.

- [Target API requirements](https://support.google.com/googleplay/android-developer/answer/11926878)
- [Android signing](https://developer.android.com/studio/publish/app-signing)
- [App review](https://support.google.com/googleplay/android-developer/answer/9859455)
- [Account deletion](https://support.google.com/googleplay/android-developer/answer/13327111)
- [Personal account testing](https://support.google.com/googleplay/android-developer/answer/14151465)

## Step 48 — iPhone simulator only

The existing directory now hosts both Expo targets. On an Apple Silicon Mac with Xcode, CocoaPods and an iPhone simulator, run `npm ci`, `npm test`, then `npx expo run:ios --configuration Release` from this directory. Alternatively, download Kan-iOS-simulator from a successful iOS simulator preview workflow, unzip Kan-simulator.zip and drag the .app onto a booted iPhone simulator.

Open Kan Test while online. The shared /pos entry should show Join existing shop on a clean install. The workflow checks this screen before and after reinstall using Vision on the runner. It never signs in. The preview points at production. Do not enter real shop details. If the web process closes, reopen the till and check Sales before retrying checkout. Keep the app installed to preserve unsynced work.

Simulator builds cannot be installed on an iPhone. Before release, verify a signed build on a real iPhone with a dedicated synthetic branch, including offline PIN, cold launch, sale, queued upgrade and exactly-once reconciliation as above. Check WebKit data retention, backups, restore, privacy disclosures, account deletion, App Store functionality requirements and reviewer access. Apple enrollment, device testing and distribution remain pending.
