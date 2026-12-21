# Development and sync setup

## Run

Open the deployed HTTPS app on a supported Chromium browser and use Settings > Install app, or the browser's Install app / Add to Home screen menu. A first online launch is required. The offline service worker caches the app shell. Notes use IndexedDB; export a backup periodically.

To host yourself, serve the contents of dist/ over HTTPS (or localhost for development). Do not open index.html directly as a file, because modules, OAuth, and service workers need an origin. No npm packages are needed. Test the merge model with `node tests/model-test.mjs` on a current Node.js version.

## Cloud setup

The app implements direct browser-to-provider API requests. In Settings, pick a provider and follow One-time account setup. Google Drive uses the appDataFolder scope and Google Identity Services token client. Dropbox uses app-folder access, PKCE with state and approved scopes. Use the same OAuth app and cloud account on each device. Enter only the public app ID/key, never a client secret.

Google Cloud: create a web application OAuth client, enable Drive API, configure the consent screen, add your email as a test user if necessary and register the exact deployed origin as an authorized JavaScript origin. Dropbox: create a scoped App Folder app; enable files.content.read, files.content.write and files.metadata.read; add the exact callback URL displayed in Settings. Access tokens expire and may require reconnecting. Sync runs while the app is open, not while the OS has closed it. Sync authorizations and live provider storage operations require real user credentials, and were not tested here.

Each device stores a merged snapshot in its own named cloud file. Revision vector clocks preserve concurrent edits as separate visible note versions, and tombstones prevent old versions from automatically reappearing. Ordinary notes are not encrypted by the app. Password-protected notes encrypt the body and attachments with AES-256-GCM and a key derived from a password using PBKDF2-SHA256 (600,000 iterations). The title, timestamps, folder and other organizing metadata remain visible. Passwords cannot be recovered. Earlier backups and unsynchronized device snapshots can retain plaintext. Upgrade every sync client to v0.4 before locking notes; v0.3 cannot read schema 2 snapshots. Concurrent unprotected versions may continue to exist until addressed. A snapshot is limited to 60 MB, individual attachments to 8 MB. Old snapshots on disconnected devices can retain deleted material until those devices synchronize.

## Current scope

Folders, pinned notes, search, sorting, rich formatting, headings, checklists, tables, image/PDF file attachments, recycle bin, backup/restore, offline storage, and configurable sync. Import supports the preceding Notes.html prototype exports. Per-note password protection is included. Biometric locks, nested folders, a native Windows executable and unattended background sync are not included.

## Validation

Model unit tests cover concurrent edits, causal replacement, merge idempotence, validated snapshots, and trash preservation. Lock tests check authentication, wrong passwords, tampering, new IVs, ciphertext-only persistence and ZIP backup/restore. The v0.4 browser preview also verified the All Notes landing page, editor date, long-press pin/delete, locking, unlocking and encrypted edits. Browser preview checked creating/editing, persistence after reload, checklist insertion and checked-text strikethrough, table insertion and row/column/table editing, pinning, and changing color/provider settings including AMOLED. Native installation, offline behavior on actual Android/Windows devices and live cloud authorization have not been verified.

## Android APK (v0.4)

The Android project in `android/` wraps the bundled, offline-capable notes interface in a single restricted Android WebView, with real Android file selection and document exports, system navigation, and device color theming on Android 12+. Build with Android SDK 35, JDK 17, Gradle 8.9 and AGP 8.7.3. From the `android/` directory, run `gradle :app:assembleRelease` with the signing environment configured for a signed APK. Set the Android SDK location using Android Studio or `android/local.properties`. The APK uses application ID `com.memento.notes` and requires Android 8+.

For a signed release, configure `MEMENTO_KEYSTORE`, `MEMENTO_STORE_PASSWORD`, and `MEMENTO_KEY_PASSWORD` in the build environment. Keep the keystore and credentials private. Use the same signing certificate for updates.

### Provider setup (one-time developer registration)

- Google Android: enable Google Drive API in Google Cloud, configure consent and your test account, and register an Android OAuth client with application ID `com.memento.notes` and the **actual release signing certificate SHA-1**. The Android AuthorizationClient obtains Drive permission and tokens directly from Google Play services, with no OAuth secret in the APK and no separate server. To sync the web app too, register a Web OAuth client for the installed Site origin in the same Google Cloud project. Google accounts with no Play services may need the web version.
- Dropbox Android: create a scoped App Folder Dropbox app, enable `files.content.read`, `files.content.write`, and `files.metadata.read`, and build with `-PdropboxAppKey=YOUR_PUBLIC_APP_KEY`. The native Dropbox SDK then uses PKCE and returns short-lived tokens; refresh credentials are encrypted using Android Keystore. The currently unconfigured build supports a fallback browser authorization-code flow with a pasted public key and code. No client secret is required. Register the Site redirect URL if the web app also uses Dropbox. Use the same Dropbox app and account on both clients.
- Local account: offline profile, no online account registration.

### Portable backups

Settings → Export Markdown ZIP saves a standard UTF-8 ZIP containing one Markdown file per note, folder paths, separate attachments, and an exact JSON restore file. For password-protected notes, the Markdown file contains a locked-note placeholder and the JSON contains encrypted content and attachments; the password is needed to read them after import. The Markdown export translates common headings, bold, italics, lists, checklists and tables; it is a portable representation, not a perfect copy of all formatting. Use Import ZIP or JSON backup for lossless Notepad re-import. Android uses the native document picker to save the backup wherever the user chooses, without requesting broad storage permissions.

### Verification limits

The web data and backup unit tests are automated. The APK is compiled and signature-verified when delivered. No physical Android device or emulator is connected; actual device launch and live Google/Dropbox OAuth still need testing after the user's developer registration.
