# Native migration and performance

**Do not alter the established aesthetic.** This is an incremental migration of v0.4, not the independent native beta. The original theme, editor, folders, backup format, note locking, sync, icons and web UI are retained. The mobile text-only note list has a Kotlin/Jetpack Compose preview built with the existing color tokens, dimensions, labels, icon geometry, lazy rows and stable revision keys. Image-note lists, desktop layouts, dialogs, folders, settings and editor use the original renderer. Visual parity still needs physical-device review.

## Build
- Normal Android build: Compose renders the text-only mobile note list; the existing editor, folders, photo list and sync remain in the WebView.
- Compose list (now enabled by default): `gradle -p android :app:compileReleaseKotlin :app:compileReleaseJavaWithJavac -PnativeListPreview=true` (or `:app:assembleRelease`).
- Keep `applicationId=com.memento.notes`, the existing release certificate, existing Dropbox public app key if configured, same WebView origin and existing OAuth registration. An in-place signed update retains the existing database and keystore authorization entries. Do not uninstall. Export a backup before testing.
- Existing saved authorization is reused; silent refresh is attempted when needed. Expired/revoked provider consent or different OAuth configuration may still require sign-in. Dropbox fallback access-token sessions without refresh credentials cannot be silently renewed.

## Efficiency
- Cached text previews, one-pass folder counts, frame-coalesced search, lazy/async thumbnail decoding.
- Sync timer exists only in foreground with automatic sync enabled and an existing connection. Nothing starts a new cloud request after backgrounding except an already in-flight request. Local commits remain independent.
- Short list insertion, removal, placement and navigation animations respect system/reduced-motion settings; no animation library added.
- No new background service, worker, alarm or tracker.
- The Compose preview uses a lazy list; the existing WebView is still necessary, so this is not a full native rewrite or proof of reduced startup/RAM.

## Verification
Existing model, encrypted-lock and backup tests must pass. Optional integration test: install Playwright and its Chromium browser, then run `node tests/native-list-preview-test.cjs`. Compare the original and preview on-device: screenshots in all themes, search, long press, trash, note opening, locked notes, image fallback, keyboard and back behavior. Test in-place upgrade with existing cloud credentials and backup. Measure startup (`adb shell am start -W -n com.memento.notes/.MainActivity`), RAM (`adb shell dumpsys meminfo com.memento.notes`), frame timings (`adb shell dumpsys gfxinfo com.memento.notes framestats`) and battery on the same physical phone to quantify gains; the text-only list is now enabled by default after user preview testing.


## Android note unlock (v0.6)
- New Android locks use a random 192-bit recovery code, shown once before lock setup; the encrypted-note v1 format and cloud sync remain unchanged. The code works on other platforms with the existing password dialog. Old note passwords still work.
- Choose a per-note four-digit PIN; if supported, enroll strong biometrics using the system BiometricPrompt and authentication-bound Android Keystore encryption. Unlock attempts biometrics first, then PIN. A four-digit PIN does not serve as the cloud encryption password.
- Local PIN ciphertext uses a Keystore HMAC-derived AES-GCM key, bound to note ID and encryption salt. Five failures trigger increasing delays persisted across app restarts. PIN/biometric credentials are not synced. Use recovery if biometrics change, PIN is lost or the app is reinstalled; successful recovery can reset local credentials.
- Older Android versions below API 28 and devices without supported strong biometrics use PIN. Existing note titles and metadata remain visible. Previous unencrypted backups may still contain original contents.
- Manual device checklist: fresh lock, cancel recovery/PIN setup, wrong PIN and cooldown, app background during biometric prompt, biometric success/failure/cancel, PIN fallback, recovery unlock and reset, edit and reopen locked note, remove lock, reinstall, sync another device and open using recovery. Verify Google/Dropbox existing sign-in and note data survive same-signature update. No new permissions beyond biometric/fingerprint; no additional background tasks.
