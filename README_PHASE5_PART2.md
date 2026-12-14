# QFlow 2.0 — Phase 5 Part 2: Turn notifications + priority visibility

**Update-only package.** Builds on the previous **Phase 5 Part 1 Connection Update**.
No new APK is required **yet**; these are source changes for the eventual build.
This package includes the Part 1 `mobile/App.js` / `src/config.js` changes, so you do not need to reapply Part 1 separately.

## Changes in this patch

1. **Optional Android background turn alerts.** A student can explicitly press **Enable phone turn notifications** for their waiting ticket. The phone obtains an Expo push token, and the backend saves it **only when the request includes the ticket's private cancellation token**. When staff calls that ticket, QFlow attempts to send an Expo push alert. A push outage never blocks the queue operation.
2. **Existing foreground alerts remain.** While the app is open, it still polls for the current ticket and shows an in-app dialog when called.
3. **Staff priority visibility.** The staff window dashboard shows a written reason for **Other Priority Group**, including on the currently served ticket. Public queue screens still hide this reason.
4. **Clearer priority guidance.** The mobile app mentions that staff may verify priority eligibility.
5. The **Server settings** / connection diagnostics from Part 1 remain included.

## IMPORTANT: Expo credentials are required for real Android background push delivery

This update prepares the code; it **does not mean push notifications are already working on your phone**.
For Android Expo remote notifications you will need all of the following:

- A physical Android device, Android notification permission, and internet access.
- A linked **EAS project ID** in your Expo configuration (`extra.eas.projectId`). Do not invent a value.
- Firebase Cloud Messaging (FCM v1) configured for your Android package and the matching Firebase service account credentials uploaded/configured in EAS; consult Expo's documentation for your SDK/version.
- A suitable `google-services.json` for that Firebase project configured using `android.googleServicesFile` (do not reuse an unrelated Firebase file). The source ZIP already contains a `google-services.json`, but its suitability **has not been verified**.
- Expo push service accessible from your **Node.js server** (the phone additionally must reach your QFlow backend over Wi-Fi / network).
- Expo SDK 54-compatible dependencies in `mobile/`:

  ```powershell
  npx expo install expo-notifications expo-device expo-constants
  ```

Keep your existing `mobile/app.json` because it may contain your real EAS project ID and other settings. Edit its `expo.plugins` array **manually** to include `"expo-notifications"` without removing existing plugins. The package install is required before Expo can load the new mobile source.
If Firebase/EAS credentials are not yet configured, **keep using in-app alerts** and postpone notification testing. Do not claim background notifications work before a successful phone test.

## Safe installation into your existing QFlow folder

1. Back up the existing project folder and export `qflow2` from phpMyAdmin.
2. Extract this ZIP and copy the **contents of the `mobile/`, `server/`, `web/`, and `database/` folders** into your current project root, replacing only matching files. **Do not replace your `.env` or import `schema.sql` again.**
3. In phpMyAdmin, open the EXISTING `qflow2` database and import **`database/upgrade_phase5_notifications.sql`** once. The migration is non-destructive and rerunnable. It adds `tickets.push_token` if missing.
4. **Do not replace `mobile/app.json`**: open your existing copy and add `"expo-notifications"` to `expo.plugins` (if absent). For example, if your plugins array is empty: `"plugins": ["expo-notifications"]`. Preserve any existing plugins, Android package ID, and `extra.eas.projectId`.
5. In VS Code, `cd mobile` and run `npx expo install expo-notifications expo-device expo-constants` (internet needed). You do not need to build the APK yet.
6. In `server/`, restart the Node backend after the patch (`npm run dev`).
7. Use `npm test` in `server/` for the automated tests. All existing data should remain.

## What happens when you eventually build

- A waiting ticket displays **Enable phone turn notifications**. Tapping it requests Android notification permission and registers a token. It does not affect queue registration if you decline or cannot enable it.
- Staff selects the appropriate window and calls the ticket. The backend attempts to send a push alert to **that ticket only**.
- The Expo service accepting a notification does not guarantee device delivery; production systems should check Expo push receipts and handle dead tokens. This prototype does not implement receipt polling or resend queues.
- The APK that is **already installed** will not get these mobile-source changes until a new development build/APK is installed.

## Test checklist (later)

- Join queue, verify services appear via the saved Server settings address.
- Register phone notifications while the ticket is waiting.
- With app open, call ticket from the matching staff window; verify in-app alert.
- With app in background, call a **new** ticket with push enabled; verify Android push alert.
- Confirm unauthorized requests cannot register a token with only a guessed queue number.
- Verify priority users are ahead of regular users *within the same window*, without affecting other windows.
- Confirm staff displays "Other Priority Group" reason while public monitor does not.
- Validate staff Call / Complete / No-show and waiting-time recalculation.

## Scope boundaries

- No SMS or Telegram, no chatbot or AI prediction, no modification of official service catalogs.
- System remains a **local-network prototype**; the phone's access to API depends on being on the same reachable network.
- This patch does **not** add administrator-based service editing, built-in queue resets, or production-grade notification receipts.
