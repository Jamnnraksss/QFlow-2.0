# QFlow 2.0 — Phase 4: Staff Window Login + Forgot Password

**Update your CURRENT project**. No reinstall of the mobile app, no ticket reset, and no AI/SMS/Telegram.

## New staff workflow

1. Staff signs in with username and password.
2. Staff chooses **Window 1** (Elementary / Junior High), **Window 2** (College), or **Window 3** (Senior High).
3. The dashboard displays **only that window's** waiting list, Now Serving ticket, daily counts, estimated waits, and Call/Complete/No-show controls.
4. The backend prevents Call, Complete, or No-show actions for a window other than the one selected in the staff's signed session. The **public** queue monitor still displays all 3 windows.
5. Staff can deliberately choose **Switch window**, or **Log out**.

## Forgot Password — no SMS or email

A system administrator issues a private **one-time 128-bit recovery code**. Staff click **Forgot password?**, enter the username, recovery code, and a new password, then save the **next recovery code** shown on the success page. Each code can reset a password only once. Resetting invalidates all existing staff sessions.

**Security limitation:** This is administrator-issued recovery rather than email verification. The authorized Registrar administrator must privately hand the code to the correct staff member. Keep recovery codes private and do not publish them in screenshots or chat.

## Install on your existing computer

1. Press `Ctrl+C` in the backend and website VS Code terminals. Back up your existing QFlow folder. **Export `qflow2` from phpMyAdmin** as an extra database backup.
2. Extract `QFlow-2-Phase4-Update-Only.zip`; copy its **contents** over the existing folder that contains `server`, `web`, `mobile`, and `database`. Replace matching files. This ZIP does **not** contain `.env`, `node_modules`, mobile source changes, or your database.
3. Open XAMPP MySQL and phpMyAdmin. Select database **`qflow2`**, choose **Import**, and import **`database/upgrade_phase4.sql`**. Do not import `schema.sql` again. Your Phase 3 tables and all tickets are retained.
4. In VS Code backend terminal (`server` folder), run once:

   ```powershell
   npm run staff:setup
   ```

   This creates the **existing** `.env` staff username in the new account table, using the **existing password hash**, then prints a **private recovery code**. **Save it offline.** `staff:setup` does not change your current password. It uses your existing `server/.env` settings and MySQL connection.

   If it says the account already exists (for instance you logged in once after the upgrade), issue a code instead:

   ```powershell
   npm run staff:recovery -- staff
   ```

   Replace `staff` with your configured username if it differs. **This invalidates any previously issued recovery code.**
5. Start your existing backend and website in separate VS Code terminals:

   ```powershell
   # In server:
   npm run dev
   ```

   ```powershell
   # In web:
   npm run dev
   ```

6. Open `http://localhost:5173/staff`. **Log out first** if the old staff session is still active. Use your existing username and password. Select one of the three windows.
7. To verify the new recovery feature, use the private code **only in the staff Forgot Password form**, not in chat. A successful reset returns a fresh recovery code; save that one, since the old code is no longer valid.

### Create separate staff accounts (optional)

For real individual staff logins, create accounts locally with (for example):

```powershell
# While your VS Code terminal is in server/
npm run staff:add -- registrar1
npm run staff:add -- registrar2
npm run staff:add -- registrar3
```

Each command outputs a randomly generated **initial password** and **recovery code**. Record them privately and share each account only with its intended staff member. The command does not send email or SMS. The staff member can then log in and choose their current window.

To issue a replacement recovery code to an existing account:

```powershell
npm run staff:recovery -- registrar1
```

## Important caveats

- The UI limits staff actions to their selected window and server enforces the selected-window token. **This prototype lets staff select any of the 3 windows**, rather than permanently assigning particular staff accounts to one window. A deployment requiring fixed staff-to-window permissions needs additional account-level restrictions.
- QFlow currently does not send recovery codes over email/SMS; an administrator must provide them securely.
- Previous passwords stored as bcrypt hashes in `.env` are migrated into `staff_accounts`. After a password reset, the **database password** becomes authoritative and the old `.env` password will not work.
- This patch was validated by syntax/unit tests, but cannot be tested against your actual Windows XAMPP MySQL and Expo Go phone from here.
- Keep the official Registrar service lists and service duration data updated when supplied by the Registrar.
