# Notepad - Free offline notes for Android & Windows

Notepad by Imran Yakub ([ykimran](https://github.com/ykimran)) is a free, open-source, offline-first note-taking app for Android and Windows. Write and organize personal notes, checklists and ideas with rich-text editing, folders, note locking and optional Google Drive or Dropbox synchronization. No separate Notepad account is required.

**[Download Notepad](https://github.com/ykimran/Notepad/releases/latest) · [Official website](https://ykimran.github.io/notepad/) · [Report an issue](https://github.com/ykimran/Notepad/issues)**

## Features

- **Offline-first:** create and edit notes without an internet connection; your notebook is stored locally.
- **Rich-text editor:** formatting, checklists, editable tables, images and file attachments.
- **Organization:** folders, pinned notes, search, sorting and a recycle bin.
- **Protected notes:** encrypt note content and attachments, with biometric or PIN unlock on supported Android devices and Windows Hello on supported Windows devices.
- **Optional cloud sync:** use your own Google Drive or Dropbox account rather than a separate Notepad cloud server.
- **Portable notes:** export individual notes as Markdown and export or restore full notebook backups.
- **Appearance:** system, light, dark and AMOLED themes.

## Download and install

Get the latest Android and Windows builds from [GitHub Releases](https://github.com/ykimran/Notepad/releases/latest).

| Platform | Download |
| --- | --- |
| Android (8.0+) | Signed APK |
| Windows (x64, preview) | Setup installer or portable executable |

Windows packages are currently unsigned and may show a Windows SmartScreen warning. Install updates over the existing version to retain your data. For the portable Windows build, keep the `Notepad-data` directory alongside the executable. Back up important notes before upgrading.

## Privacy and sync

Notepad works without a cloud account. Cloud sync is optional and uses your selected Google Drive or Dropbox account. Ordinary notes are not encrypted by the app; note protection encrypts content and attachments, not all metadata. Account-based recovery uses keys stored in the selected cloud account.

Read the [Privacy Policy](https://ykimran.github.io/notepad/privacy.html) and [Terms of Service](https://ykimran.github.io/notepad/terms.html) for more information.

## Development

- Android: SDK 35, JDK 17 and Gradle 8.9.
- Web preview: serve `dist/` over HTTPS or localhost.
- Windows desktop preview: Tauri 2; the [active development branch](https://github.com/ykimran/Notepad/tree/biometric-pin-motion) contains the desktop source and newer Android implementation pending merge into the default branch.

See [build, signing and cloud sync setup](docs/SETUP.md) and [native migration notes](docs/NATIVE_MIGRATION.md) for development details and testing limitations. For current release features and known limitations, consult the [release notes](https://github.com/ykimran/Notepad/releases).

## Support and license

Developed by Imran Yakub (ykimran). For support or feedback, open a [GitHub issue](https://github.com/ykimran/Notepad/issues).

Source code is available under the [MIT License](LICENSE).
