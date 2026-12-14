# QFlow 2.0 — Phase 4: Window-Specific Staff Access + Password Recovery

**Latest upgrade instructions:** See `README_PHASE4.md`. The Phase 3 feature details are preserved below.

This is an update to your EXISTING QFlow starter. **Do not start a new project or delete your old `qflow2` database.** It uses React for staff/public web, React Native Expo for the student/guardian mobile app, Node.js/Express for the API, and MySQL for the shared data. There is no AI, SMS, or Telegram.

## What this update implements

- Students and **parents/guardians** can join a queue.
- They select the student's **Elementary, Junior High, Senior High, or College** level.
- The server routes them to a fixed Registrar window:
  - **Window 1:** Elementary / Grade School and Junior High School (the two levels may have **different service lists**).
  - **Window 2:** College.
  - **Window 3:** Senior High School.
- The mobile app only shows service options configured for the chosen educational level.
- Staff can call and complete only tickets routed to **their window**.
- **Student/guardian cancellation:** the ticket holder can tap **Cancel My Queue** **while waiting**. They must confirm. A secret random cancellation token is required by the API, so knowing a public queue number is not sufficient to cancel someone else's ticket.
- **Staff No-show:** after calling a ticket, staff can tap **Mark No-show** if nobody arrives. The button requires confirmation and frees the window for the next ticket. There is **no automatic no-show timer**.
- Cancelled and No-show tickets remain in the database for history, but no longer appear in the waiting/serving queues.
- Separate **estimated waiting time per Registrar window**. The estimate uses the service average and active queue status, not AI.
- Android in-app turn alert when app is running; ticket number and cancellation token are stored locally with `expo-secure-store` so a closed/reopened Expo Go app can retrieve its active ticket.

The database includes **SAMPLE services** for each educational level until the Registrar supplies its official service list. The default service-time average is **5 minutes** (placeholder only).

## Update your EXISTING local project — follow these steps

1. **Stop** Node (`server`), Vite (`web`), and Expo (`mobile`) with `Ctrl+C`.
2. **Back up your current folder** `QFlow-2-Starter` and, if possible, export `qflow2` in phpMyAdmin first.
3. Extract **`QFlow-2-Phase3-Update-Only.zip`**. Copy **the contents** of the extracted folder to the root of the existing project—the folder that contains `server`, `web`, `mobile` and `database`. When Windows asks, choose **Replace** matching files. This update does not include `.env`, `node_modules`, or a database dump, so those remain yours.
4. Start MySQL in XAMPP. Open phpMyAdmin, select **qflow2**, choose **Import**, and import **`database/upgrade_phase3.sql`**, **NOT** `schema.sql` or `upgrade_phase2.sql`. Phase 3 includes the prior waiting-time column upgrade if needed. It is designed to be safely rerun and preserve existing tickets.
5. From a VS Code terminal located in your existing project's `mobile` folder, install the new Expo dependency:
   ```powershell
   npx expo install expo-secure-store
   ```
6. Restart the programs in separate terminals, each in the matching folder:
   ```powershell
   # Terminal 1 — inside server
   npm run dev
   ```
   ```powershell
   # Terminal 2 — inside web
   npm run dev
   ```
   ```powershell
   # Terminal 3 — inside mobile
   npx expo start -c
   ```
7. Continue using your current **`mobile/src/config.js`** API address (your computer's Wi-Fi IPv4); leave your existing **`server/.env`** untouched.

### Important: don't reimport the fresh schema

- `database/upgrade_phase3.sql`: **For your existing database, preserving tickets.**
- `database/schema.sql`: for a **brand-new blank database ONLY**. Never reimport it over your existing system.
- Old tickets from before education-level selection are preserved; if no original window is known, they are assigned to Window 3 for demo purposes. Existing staff-serving tickets keep their counter association. Old tickets did not have cancellation tokens and cannot be self-cancelled through the new mobile action.
- The migration assumes the original starter's counter IDs **1, 2 and 3** correspond to the three physical Registrar windows.

## Short new-feature test (not retesting the whole old system)

1. On the Android app, pick **Parent/Guardian → Junior High School**. Confirm it displays **Window 1** and only Junior High service choices. Create a ticket.
2. Check `/staff` to see the ticket under **Window 1**. Select **Cancel My Queue** from the phone and verify it disappears from the staff waiting list.
3. Create another ticket as **Student → College**. Confirm **Window 2** is assigned.
4. Call the College ticket from **Window 2**, then press **Mark No-show** instead of Complete. Confirm Window 2 returns to Available and `NO-SHOW TODAY` increases.
5. Optionally create a Senior High ticket to confirm Window 3.

**Cancellation rules:** A ticket holder can cancel only **while waiting**. Once called, the ticket must be completed or marked No-show by staff. This avoids an inconsistent status if student and staff act at the same time.

## Known limitations before final defense

- These are **developer-checked source files**, not a completed, end-to-end tested deployment. I could run Node syntax tests and waiting-time rule tests, but **not** test against your personal XAMPP MySQL or Android device.
- The Android app runs in **Expo Go**; an independently installable APK requires a separate build (for example Expo EAS). In-app alerts require the app to be active; background push alerts are not implemented.
- The default sample Registrar services and five-minute averages must be replaced with official data.
- Phase 4 now has administrator-issued one-time password recovery codes and optional CLI-created individual staff accounts. Account-to-window permissions are NOT fixed; staff select their own window at sign-in. Review privacy and access control before real student deployment.
- Only tickets created using this updated app have the private self-cancellation token.

## Backend test commands

From the `server` folder, run `npm test` to test window routing and waiting-time logic, and `npm run check` for Node syntax. These tests are not a replacement for an integration test on your PC.
