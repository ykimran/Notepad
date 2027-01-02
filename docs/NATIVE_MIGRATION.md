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

## v0.7 refinement
- Note action menus use compact accessible icon rows, a brief enter/exit animation, backdrop tap dismissal and long-press labels. Other menus keep their labels. Reduced-motion settings disable the animations.
- Existing and new image attachments display as full-width, aspect-ratio-preserving photos in the note, with preview, save and remove actions. PDFs retain the file card. Note and backup formats remain unchanged for attachments.
- Undo and redo are always in the bottom-right editor toolbar. History includes text, title, formatting, checklists, tables and attachments, with grouped typing and bounded in-memory snapshots; it is cleared when the note closes.
- New Android note locks use a random AES key and local 4-digit PIN/strong-biometric enrollment. No generated recovery code is displayed. Authentication-bound Keystore cipher AAD is supplied only after successful biometric authentication; existing PIN-only locks prompt for biometric setup after a successful PIN when available.
- Account recovery is an explicitly selected trust model: the selected Google Drive/Dropbox account stores a separate per-note AES recovery key, not the original password or PIN. Keys are uploaded with regular foreground sync and remain outside normal note snapshots and manual exports. Local recovery material is encrypted with Android Keystore before synchronization. This is not end-to-end encryption against the cloud account: access to that account can unlock backed-up notes. Sync before reinstalling; local-only locked notes without a synced recovery key cannot be recovered after losing local data.
- Existing password and v0.6 recovery-code locks remain compatible; after successful local unlock, their derived AES key is queued for account recovery. Existing local PIN enrollment is never bypassed by cloud recovery in the app. On a new installation, first recover using the same connected cloud account, then enroll a new local PIN/biometric. Browser clients with a connected account can recover account-backed notes.
- To avoid orphaning keys, locked-note duplication is disabled; unlock and remove protection before duplicating if needed. Old encrypted cloud snapshots/recovery files may remain until cleaned up from the account.
- Physical device testing remains required for biometric setup, native PIN UI, existing authorization, cloud recovery after reinstall, and menu interactions on mobile WebView.

## v0.8: checklist, contextual menu, manual updates
- Enter (including Android keyboard paragraph insertion) continues the current checklist with an unchecked item; Enter on an empty checkbox exits. Existing rich-text and Markdown export formats are unchanged. Shift+Enter remains a soft line break on physical keyboards.
- Note action menus align below or above the chosen note and raise a non-interactive preview of the selected note above the dimming layer. Editor actions anchor to the editor overflow button. Existing icon-only actions, touch dismissal, reduced-motion and long-press labels remain.
- Settings → Check for updates uses public GitHub Releases, without GitHub credentials or background polling. It accepts only numbered releases with an exact Notepad APK name, bounded HTTPS downloads, the correct package, a strictly newer version code, and the same signing certificate. A GitHub SHA-256 digest is checked when supplied. Android installation permission and the installer confirmation are required; app updates preserve the same application ID and release signing certificate. Downloads cancel if the app goes to the background, and verified packages are staged privately in app cache.
- Release convention: tag v0.8 (or subsequent numbered version), attach Notepad-v0.8.apk (or matching version), and keep the existing signing certificate. The version code must increase for every release. Numbered test prereleases are eligible for manual checks, so only publish builds intended for this app's users.
- Android build and automated data/history/crypto tests run before release; native keyboard, menu positioning, permission and actual install checks need on-device testing.

### v0.9 editor and app lock
- The keyboard editing strip uses local preferences and keeps Undo/Redo fixed. Android reports IME insets; older Android falls back to viewport resize.
- Lucide 1.8.0 icons are bundled under the ISC license, without adding a runtime dependency.
- App lock is an optional native screen gate using Android authentication. Lock immediately, after 1 minute, after 5 minutes, or on app restart; grace periods use elapsed time when resuming, never a background timer. It is device-local; it does not replace encrypted individual notes.
- File attachments under 8 MB are stored as opaque files unless supported image/PDF content.
