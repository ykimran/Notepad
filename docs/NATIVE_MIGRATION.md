# Native migration and performance

**Do not alter the established aesthetic.** This is an incremental migration of v0.4, not the independent native beta. The original theme, editor, folders, backup format, note locking, sync, icons and web UI are retained. The mobile text-only note list has a Kotlin/Jetpack Compose preview built with the existing color tokens, dimensions, labels, icon geometry, lazy rows and stable revision keys. Image-note lists, desktop layouts, dialogs, folders, settings and editor use the original renderer. Visual parity still needs physical-device review.

## Build
- Normal Android build: the Kotlin entry point uses the existing WebView UI; Compose runtime is not included.
- Compose list preview: `gradle -p android :app:compileReleaseKotlin :app:compileReleaseJavaWithJavac -PnativeListPreview=true` (or `:app:assembleRelease`).
- Keep `applicationId=com.memento.notes`, the existing release certificate, existing Dropbox public app key if configured, same WebView origin and existing OAuth registration. An in-place signed update retains the existing database and keystore authorization entries. Do not uninstall. Export a backup before testing.
- Existing saved authorization is reused; silent refresh is attempted when needed. Expired/revoked provider consent or different OAuth configuration may still require sign-in. Dropbox fallback access-token sessions without refresh credentials cannot be silently renewed.

## Efficiency
- Cached text previews, one-pass folder counts, frame-coalesced search, lazy/async thumbnail decoding.
- Sync timer exists only in foreground with automatic sync enabled and an existing connection. Nothing starts a new cloud request after backgrounding except an already in-flight request. Local commits remain independent.
- Short color-only interaction transitions respect reduced-motion.
- No new background service, worker, alarm or tracker.
- The Compose preview uses a lazy list; the existing WebView is still necessary, so this is not a full native rewrite or proof of reduced startup/RAM.

## Verification
Existing model, encrypted-lock and backup tests must pass. Optional integration test: install Playwright and its Chromium browser, then run `node tests/native-list-preview-test.cjs`. Compare the original and preview on-device: screenshots in all themes, search, long press, trash, note opening, locked notes, image fallback, keyboard and back behavior. Test in-place upgrade with existing cloud credentials and backup. Measure startup (`adb shell am start -W -n com.memento.notes/.MainActivity`), RAM (`adb shell dumpsys meminfo com.memento.notes`), frame timings (`adb shell dumpsys gfxinfo com.memento.notes framestats`) and battery on the same physical phone before enabling native rendering by default.
