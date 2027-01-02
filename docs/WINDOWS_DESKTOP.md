# Notepad for Windows

The Windows desktop app uses Rust and Tauri 2 with the original editor and theme palette.
It generates its own frontend from `dist/`; the Android package, identity, signing and data format are unchanged.

## Getting started

- **Installer:** download the Windows x64 setup EXE from the desktop release. It installs per user and installs the WebView2 runtime when necessary.
- **Portable:** download the Windows x64 portable EXE into a writable directory and run it. Its `Notepad-data` directory contains the SQLite database and WebView profile. Keep both the EXE and the data directory when moving the app. WebView2 is required (normally installed on Windows 10/11). Alternatively use `--portable`.
- Windows builds are not Authenticode-signed in this preview. Windows may show a publisher/SmartScreen warning. Verify the supplied SHA-256 checksum against the GitHub release if downloading elsewhere.

## Local and cloud storage

SQLite holds the existing versioned notebook state in an atomic database transaction. Only one instance may open a given data directory. Installed mode uses the application's local data directory; portable mode uses the folder beside the executable. Neither requires internet for local notes. Backups retain the same JSON/Markdown ZIP format as Android.

To sync with Android, configure the identical cloud application and account under Settings > Account & sync > Advanced settings:

- Google Drive: create a **Desktop app OAuth client in the same Google Cloud project** used by the Android OAuth client, with Drive API enabled. Enter the desktop client ID and client secret; the app opens the system browser and receives the authorization through a loopback-only callback protected by PKCE and state.
- Dropbox: enter the same app key, with App folder access and files.content.read, files.content.write, and files.metadata.read scopes. Authorize in the system browser and enter the returned code. PKCE is used.
- Installed mode stores refresh credentials in Windows Credential Manager. Portable mode keeps them in memory, so reconnection is required after a restart. Notes are always saved offline; choose Sync now or enable sync while open.

**Preview limitation:** fingerprint-protected notes created on Android remain encrypted and cannot be opened on Windows until local Windows authentication is implemented. Windows does not yet offer app/folder locking or new note locking. Older password-protected notes can still be opened with their original password. The Android lock behavior is unchanged.

## Build

On Windows 10/11 x64, install Rust (stable, MSVC toolchain), Microsoft C++ Build Tools, Node.js, Python, and WebView2.
From the repository root:

```powershell
cd desktop
npm install
npm run build
```

The EXE and NSIS installer are under `desktop/src-tauri/target/release`.
The GitHub Actions workflow builds on Windows, validates SQLite storage and publishes separate desktop prereleases. Android releases remain separate and retain their latest-release status.

## Keyboard shortcuts

Ctrl+N creates a note, Ctrl+F searches notes, Ctrl+S saves changes, Ctrl+, opens Settings.
