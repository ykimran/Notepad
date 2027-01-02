# Notepad — Free offline notes for Android & Windows

Notepad by Imran Yakub ([ykimran](https://github.com/ykimran)) is a free, open-source, offline-first note-taking app. Write, organize and protect your notes on Android and Windows, with optional Google Drive synchronization using your own account. No separate Notepad account is required.

**[Download Notepad](https://github.com/ykimran/Notepad/releases/latest) · [Official website](https://ykimran.github.io/notepad/) · [Report an issue](https://github.com/ykimran/Notepad/issues)**

## Features

| | |
| --- | --- |
| **Offline first** | Create and edit notes locally without an internet connection. |
| **Rich-text editing** | Headings, bold, italics, underline, strikethrough, highlights, lists, checklists, editable tables, callouts, links, images and file attachments. |
| **Writing tools** | Markdown shortcuts, customizable formatting toolbar, word and character count, and Windows keyboard shortcuts. |
| **Organization** | Folders, pinned notes, search, sorting, drag-and-drop on Windows and a recycle bin. |
| **Privacy and access** | Individually encrypted notes; folder protection on supported devices; optional app lock and locally enrolled note unlock with fingerprint or shared Notepad PIN on Android; Windows Hello for supported protected notes and folders. |
| **Sync** | Optional Google Drive synchronization, manual sync and automatic sync while the app is open. Dropbox is not currently available for new account connections. |
| **Backup and transfer** | Local snapshots with configurable schedules and retention, Google Drive backups (daily when enabled and changes exist, retaining the latest seven), manual backups, restore and merge, JSON and Markdown ZIP exports. |
| **Appearance** | System, light and dark modes, supported AMOLED and dynamic color options, accent palettes, Expressive colors, fonts, global zoom and compact layout. |
| **Updates** | In-app update checks, downloads and changelog. |

## Download and install

Get current builds, checksums and release notes from [GitHub Releases](https://github.com/ykimran/Notepad/releases/latest).

| Platform | Package |
| --- | --- |
| Android 8.0+ | Signed APK |
| Windows x64 (preview) | Setup installer or portable executable (WebView2 required) |

Install updates over the existing version to retain your data. On Windows, the unsigned packages may trigger a SmartScreen warning; verify the published SHA-256 checksums. Keep the portable executable and its `Notepad-data` directory together. Back up important notes before upgrading.

## Privacy, sync and backups

- Offline use does not require a cloud account. Optional sync communicates directly with your selected cloud provider, rather than a developer-hosted notebook server. Google Drive sync uses Notepad's own application-data folder, not your general Drive files.
- Ordinary notes are not encrypted by Notepad. Individual note protection encrypts note content and attachments, but not all metadata (including titles). App and folder locks restrict access; they do not encrypt the entire notebook.
- The Android PIN stays device-local and is shared with locally enrolled notes that have a cached recovery key. First-time protected-note enrollment and cloud recovery still require strong biometric authentication; the PIN is not a replacement for encryption.
- Account-based protected-note recovery can use keys stored in the connected cloud account. This is not end-to-end encryption against the cloud provider or account holder. Keep device and cloud credentials secure.
- Scheduled backup snapshots preserve individually encrypted notes; ordinary note contents remain readable. Manual full JSON and Markdown ZIP exports can contain decrypted protected notes after authentication and explicit consent. Keep exported files private.
- Earlier backups, revision snapshots and disconnected devices may retain previous copies. Sync is not a replacement for independent backups.

Read the [Privacy Policy](https://ykimran.github.io/notepad/privacy.html) and [Terms of Service](https://ykimran.github.io/notepad/terms.html) for more information.

## Source and development

Current Android and Windows release source is on the [biometric-pin-motion branch](https://github.com/ykimran/Notepad/tree/biometric-pin-motion). The default branch contains older source; use the active branch or a specific [release tag](https://github.com/ykimran/Notepad/tags) when building or reviewing the latest implementation.

- **Android:** Kotlin, Jetpack Compose and Java; Android SDK 35, JDK 17 and Gradle 8.9.
- **Windows:** Rust and Tauri 2, with WebView2; build from the active branch's `desktop/` directory using `npm install` and `npm run build` with the required Windows build tools.
- **Shared editor and settings:** HTML, CSS and JavaScript in `dist/`; serve over HTTPS or localhost for a web development preview.

See [build, signing and cloud setup](https://github.com/ykimran/Notepad/blob/biometric-pin-motion/docs/SETUP.md), [Windows build prerequisites](https://github.com/ykimran/Notepad/blob/biometric-pin-motion/docs/WINDOWS_DESKTOP.md) and [automatic releases](https://github.com/ykimran/Notepad/blob/biometric-pin-motion/docs/AUTOMATIC_RELEASES.md). Some setup and migration notes describe earlier versions; refer to current source and release notes for supported features and limitations.

## Support and license

Developed by [Imran Yakub](https://ykimran.github.io/). For support and feedback, email [notepad.support@gmail.com](mailto:notepad.support@gmail.com) or open a [GitHub issue](https://github.com/ykimran/Notepad/issues). Please do not include private notes, backup files or credentials in public issues.

Source code is available under the [MIT License](https://github.com/ykimran/Notepad/blob/main/LICENSE).
