// Published GitHub release history, newest first. Add each new release at publication.
// Detailed release history is independent of the short What's New highlights.
export const releaseHistory=[
{
  "tag": "v0.37",
  "date": "2027-01-02",
  "notes": [
    "Android and Windows: a normal tap or click in a link places the cursor and shows Open and Edit without launching the browser. Ctrl+click on Windows still opens it.",
    "Android: the link popup stays anchored through keyboard and format bar movement.",
    "Android: PIN setup and confirmation dialogs measure the actual action row so Cancel and Continue are not clipped.",
    "Android: locally enrolled encrypted notes can use the shared Notepad PIN or fingerprint in a themed, morphing popup. The app lock remains full-screen; first-time enrollment and account recovery still require strong biometrics. Windows Hello is unchanged."
  ]
},
{
  "tag": "v0.36",
  "date": "2027-01-02",
  "notes": [
    "Android: update downloads keep running when you switch apps, with a transfer notification. Interrupted downloads retry when Notepad is reopened; verified APKs install only when the app is visible.",
    "Android: active cloud sync can finish in the background and resume an interrupted same-account sync on return. Protected-note and account checks remain in place.",
    "Android: PIN lock screen respects system insets and adapts to shorter screens. PIN verification and confirmation submit automatically, without the redundant tick button. The initial 4- or 6-digit setup still has Continue.",
    "Android: status bar and navigation bar appearance follow the WebView compositor rather than switching ahead of the theme.",
    "Android and Windows: provide a real editable line and caret after inline images, including existing notes, pasted images and undo/redo. Tapping the blank area below the image focuses the editor."
  ]
},
{
  "tag": "v0.35",
  "date": "2027-01-01",
  "notes": [
    "Appearance: the System / Light / Dark selector keeps its accent and readable labels while pressed and while the selection slides, across all palettes.",
    "Android: cleaner neutral circular PIN keys, larger optically centered digits, more spacing, flat surfaces and subtle accent ripple feedback.",
    "Android: synchronized 230 ms fingerprint / PIN morph with a shared moving fingerprint icon, in both directions when the in-app fingerprint screen is available.",
    "Android: dismiss the app lock immediately after successful PIN verification, avoid redundant preference writes and automatically verify a completed PIN in authentication dialogs. PIN derivation and lockout protections are unchanged.",
    "Android: PIN setup and confirmation dialogs keep their action buttons visible, with a scrollable keypad area on shorter screens."
  ]
},
{
  "tag": "v0.34",
  "date": "2027-01-01",
  "notes": [
    "Android: PIN setup and verification use themed circular keypads, masked digits and smooth confirmation. Screenshots and screen recordings are allowed in Notepad's own PIN dialogs; PIN verification and fingerprint security remain unchanged.",
    "Android: fix the duplicate update notice when the folder pane is opened. The original native notice keeps its width, position and dismissal timer.",
    "Appearance: full-width System, Light and Dark segmented theme selector, and Compact density now applies to folder and navigation rows.",
    "Privacy & security: align the experimental fingerprint preparation switch with App lock.",
    "About: Bug report opens your email app addressed to Notepad support, with the installed version and platform."
  ]
},
{
  "tag": "v0.33",
  "date": "2026-12-31",
  "notes": [
    "Android: use a Notepad PIN or fingerprint. The lock-screen PIN button expands into a keypad; existing users securely set a PIN after authentication.",
    "Editing: distinct callout colors and icons, preset icons in menus, change an existing callout by clicking its icon, preserve the body, and fix mixed-format Markdown highlights.",
    "Editing: insert images inline and continue writing below them. HTTPS URLs are recognized automatically. Links place the cursor and show Open and Edit; Ctrl+click opens a link on Windows.",
    "Security: dismiss note-specific popups immediately when a protected note locks. Fix the What's New outside-dismiss interaction regression.",
    "UI: even button heights and centered labels, square Settings back button, centered backup-tab hover, aligned export information, readable export descriptions, and hover tooltips on Windows.",
    "Motion: relaxed download progress and table toolbar, wheel scrolling in toolbar previews, consistent folder actions, and a slightly thicker static snow cap that follows the popup edge through January 31."
  ]
},
{
  "tag": "v0.32",
  "date": "2026-12-31",
  "notes": [
    "Google Sans is now the default font. Liberation Serif replaces Geist; System and the two mono choices remain.",
    "Editing: insert preset callouts directly from the customizable formatting toolbar.",
    "Android: Notepad fingerprint prompt is a regular Privacy & security option. App lock uses the integrated fingerprint screen and themed enable/disable prompts, with device credential fallback and red mismatch feedback. Preparation remains experimental.",
    "Local backup requires a chosen accessible folder; show the folder path and pause automatic backup if writing fails. Routine backup actions do not demand separate note authentication; individually encrypted notes remain encrypted.",
    "Manual JSON and Markdown exports include decrypted locked notes only after consent and successful authentication. Export info explains content, migration and plaintext risks. Corrected import/export icons and forward chevrons.",
    "About: Check for updates and What’s new buttons in the information card, with download status and animated progress. Latest changelog and New Year styling retained through January 31."
  ]
},
{
  "tag": "v0.31",
  "date": "2026-12-30",
  "notes": [
    "Android and Windows: consistent Settings back controls, tonal Account & sync and About cards, and action icons. The complete latest changelog is visible; expand to see older releases.",
    "Cloud backup: optional daily recovery snapshots only when notes change, retaining the latest seven; manual backups, restore and local backup settings remain available.",
    "Android: toolbar customization slides in and out like a Settings section, retaining the Editing page and its scroll position.",
    "Windows: Settings dialog smoothly morphs to the selected section’s height.",
    "Android experimental fingerprint: choose Notepad or Android system prompt from Privacy & security, faster dialog presentation and red retry feedback for 1.5 seconds. Hardware-backed authentication and automatic system fallback remain.",
    "New Year edition: retain the festive What's New appearance through January 31, 2027."
  ]
},
{
  "tag": "v0.30",
  "date": "2026-12-30",
  "notes": [
    "Android and Windows: Notepad-styled confirmation dialogs and an actual editing toolbar preview.",
    "Editing settings: Markdown shortcuts, automatic list continuation, count mode and cursor position.",
    "Cloud and local recovery snapshots: opt-in automatic backup, retention, backup manager, import preview, merge and replace.",
    "Android: experimental in-app fingerprint UI with secure native fallback, and optional post-launch biometric preparation.",
    "New Year edition: retain festive appearance through January 31, 2027."
  ]
},
{
  "tag": "v0.29",
  "date": "2026-12-29",
  "notes": [
    "Android and Windows: faster first unlock of newly synced locked notes by reusing sync recovery metadata and briefly preparing the recovery key in memory; authentication is still required.",
    "Android and Windows: cancelling fingerprint or Windows Hello authentication keeps the note locked without a misleading cloud account warning.",
    "Android and Windows: full-viewport image zoom and panning, retaining the origin-aware return animation.",
    "Android and Windows: remove Lora, Roboto and JetBrains Mono, use a compact zoom reset icon, highlight selected dropdown rows with theme colors and move the Accent preview beside the palette label.",
    "New Year edition: keep the special What's New appearance through January 31, 2027."
  ]
},
{
  "tag": "v0.28",
  "date": "2026-12-29",
  "notes": [
    "Android and Windows: Markdown callouts with semantic colors, titles, aliases and collapsible content; ==highlight== renders as highlighted text.",
    "Android and Windows: image previews close to the exact image bounds with the background tint synchronized throughout the transition.",
    "Android: double-tap an image preview to zoom; Windows: click to zoom, click again to fit, with zoom-in and zoom-out cursors.",
    "Android and Windows: return to the previous scroll position in All Notes or a folder when closing a note.",
    "New Year edition: a thicker static snow cap and the special What's New appearance through January 31, 2027."
  ]
},
{
  "tag": "v0.27",
  "date": "2026-12-28",
  "notes": [
    "Android: stabilize keyboard and table formatting-bar visibility through IME animations and selection changes.",
    "Android and Windows: origin-aware photo viewer opening and closing and frame-coalesced inline image resizing.",
    "Android and Windows: global zoom, live preview and reset; Geist, Google Sans, Google Sans Code and JetBrains Mono bundled offline.",
    "Android and Windows: anchored settings dropdowns with consistent chevron spacing.",
    "Android and Windows: eight palettes including website-inspired Ruby and Lilac, plus a color-only Material 3 Expressive toggle.",
    "Android and Windows: smoother, slower wavy update-download progress and a New Year What's New popup."
  ]
} ,
{
  "tag": "v0.26",
  "date": "2026-12-28",
  "notes": [
    "Android and Windows: retain only the typed Markdown shortcuts for bulleted lists, numbered lists and horizontal dividers; other formatting remains available through the toolbar.",
    "Android and Windows: reliably recognize these shortcuts on new lines, including after checklists, explicit line breaks and inherited text formatting.",
    "Android and Windows: Ctrl+B, Ctrl+I and Ctrl+U toggle bold, italic and underline; Ctrl+Z and Ctrl+Y undo and redo edits.",
    "Android: main and table formatting bars follow actual keyboard inset animation progress without the previous visibility delay, while retaining stable table selection.",
    "Android: clear the Settings gear's lingering touch highlight after returning from Settings."
  ]
},
{
  "tag": "v0.25",
  "date": "2026-12-27",
  "notes": [
    "Android: stabilize native IME animation visibility and table-selection transitions to reduce formatting toolbar flicker.",
    "Android and Windows: speed up refresh by fetching changed cloud snapshots in parallel, reusing validated unchanged snapshots during the session, and skipping identical uploads.",
    "Android and Windows: popup menus expand and collapse from their trigger, including when placed above it.",
    "Android and Windows: Markdown typing shortcuts for lists, headings, blockquotes, dividers, checklists, bold, italic, strikethrough and inline code.",
    "Android and Windows: checkbox toggles keep a fixed baseline with a new rounded asymmetric animated tick.",
    "Windows: note actions open on right-click rather than left-click hold; note context menus use labeled compact actions on both platforms."
  ]
},
{
  "tag": "v0.24",
  "date": "2026-12-26",
  "notes": [
    "Android and Windows: the wavy update progress bar shows the inactive track only beyond the active wave.",
    "Android: returning from Settings no longer leaves a sticky grey category highlight.",
    "Android and Windows: startup update notices fade after three seconds; Android also supports horizontal swipe dismissal.",
    "Windows: table actions are directly below the main formatting toolbar.",
    "Android: main and table formatting bars share settled keyboard visibility to reduce flicker.",
    "Android: pull-to-refresh immediately shows a short Syncing… toast.",
    "Android and Windows: safely merge identical and independent note changes using a known common synced revision. Ambiguous ordinary conflicts use a single entry and a version resolver, with original versions recoverable on the resolving device. Protected, moved, or deleted conflicts remain separate for safety."
  ]
},
{
  "tag": "v0.23",
  "date": "2026-12-26",
  "notes": [
    "Android and Windows: the folder sidebar uses a 400 ms horizontal, gradually decelerating soft-stop transition, including reverse motion and quick reversals.",
    "Android and Windows: dialogs, popups and context menus use responsive soft-stop animations; Android system-bar tint follows the actual drawer and menu fades.",
    "Android only: Settings and its subpages slide horizontally from the right and reverse on Back. Windows Settings navigation is unchanged.",
    "Android and Windows: coalesce intermediate editor selection events to reduce formatting toolbar stutter when switching table cells.",
    "Android and Windows: show the green checkmark before a known connected Google Drive email, including cached emails after restarting.",
    "Android and Windows: let an in-progress sync finish after switching apps or minimizing, while account-change checks remain enforced. New automatic syncs start only while open.",
    "Android and Windows: About links to the Notepad website, and Imran Yakub links to the developer portfolio."
  ]
},
{
  "tag": "v0.22",
  "date": "2026-12-24",
  "notes": [
    "Android and Windows: show note dates as Created 1 May 2024 and Modified 30 Aug 2024.",
    "Android: notes follow your finger during pull-to-refresh and spring back; reduce formatting-toolbar flashing and table-cell selection stutter.",
    "Android and Windows: table alignment icons (left, center, right) and four direct row/column insertion actions; Windows supports Ctrl+L, Ctrl+E and Ctrl+R, with hover labels.",
    "Android and Windows: zoom full-screen image previews with pinch gestures on Android or the mouse wheel on Windows.",
    "Android and Windows: use compact anchored folder and note menus, with tighter right-side spacing and existing vertical and left padding.",
    "Android and Windows: the connected account email has a green tick, Connected is capitalized, and all settings pages and related dialogs prevent accidental text selection while keeping text fields and the email selectable.",
    "Windows: replace the unwanted browser right-click options with native editing commands in editable text; keep Notepad’s own note actions and suppress browser menus elsewhere."
  ]
},
{
  "tag": "v0.21.2",
  "date": "2026-12-24",
  "notes": [
    "Android: defer the first notebook frame until saved theme, font and local notes are ready; prevent the brief default light-mode interface and false zero-note count on cold startup.",
    "Android: prepare the drawer before its first opening and keep photo dimensions stable as the keyboard opens or closes.",
    "Android: pull down at the top of the notes list to sync, with refresh feedback, duplicate-request prevention and offline messaging.",
    "Windows: add a Sync now button to the notes heading. Dropping a note onto All Notes removes its folder assignment without deleting or duplicating the note.",
    "Android and Windows: preserve the selection when applying bold and other formatting from the toolbar.",
    "Android and Windows: retry interrupted or corrupt update downloads up to three attempts, keep integrity verification, and display a themed animated wavy download progress bar."
  ]
},
{
  "tag": "v0.21.1",
  "date": "2026-12-24",
  "notes": [
    "Android and Windows: synchronized note protection closes a plaintext editor when a remote lock is received. Concurrent edits are retained and encrypted after authentication instead of being discarded. Update both devices.",
    "Android and Windows: formatting buttons show a fill only when active. Preserve pending typing styles and combined inline formatting when saving or reopening notes.",
    "Windows: compact icon-and-title drag preview for moving notes to folders; the note data and folder permissions are unchanged.",
    "Android: status and navigation bar tint follows the actual menu and drawer animation, including dismissal.",
    "Android and Windows: Dropbox is marked Coming soon for new accounts. Existing configured Dropbox connections are not removed; new Windows installations default to automatic sync.",
    "Android and Windows: updates use a signed-release asset manifest rather than the rate-limited GitHub API. Install this release manually once to migrate."
  ]
},
{
  "tag": "v0.21.0",
  "date": "2026-12-24",
  "notes": [
    "Android and Windows: Note preview in Appearance now offers First line or None. Existing Full excerpt preferences fall back to First line.",
    "Android and Windows: compact note-list actions include Pin, Move, Lock and Delete. Opened-note actions use a vertical menu with visible labels; Windows retains hover labels for icon-only actions.",
    "Android and Windows: save individual notes as Markdown. Text-only notes export as .md; notes with images or attachments export as a ZIP containing the Markdown file and linked assets. Internal rich-text storage and full backup/restore are unchanged.",
    "Windows: drag notes onto folders to move them, with destination highlighting and existing protected-folder verification.",
    "Windows: individual encrypted notes can be locked and unlocked with Windows Hello. Account-based recovery is compatible with Android locked notes after syncing; Windows Hello must be configured.",
    "Windows: word and character counts float in the editor corner without reserving a full-width footer, and folder/notes scrollbars sit closer to the pane edges.",
    "Android: status and navigation bars dim smoothly alongside drawers and popups and restore the active theme color on dismissal.",
    "Android: the pressed and long-pressed note row uses a single theme-colored highlight, without an extra dark ripple."
  ]
},
{
    "tag": "v0.20.4",
    "date": "2026-12-23",
    "notes": [
      "Windows: fixed the folder-pane collapse and reopening failure, including responsive layouts and saved pane widths; the reopen button appears in the notes header.",
      "Windows: recover cleanly from interrupted pane drags and rapid toggles; avoid replacing unchanged folder controls during note autosaves and sync.",
      "Android: swipe right on the notes list to open Folders, or left on Folders to close it. Vertical scrolling and editor gestures remain separate.",
      "Android: correct the missing sidebar icon, reduce the icon size and tighten spacing between notes. Keep the native notes list stationary underneath the animated drawer and dimming.",
      "Windows and Android: use small image indicators rather than note-list thumbnails. Photos in notes are unchanged.",
      "Windows and Android: wide tables scroll horizontally within the note instead of compressing their columns; compact tables fit normally. Saved table content remains compatible.",
      "Windows and Android: show word and character counts, with an Appearance option to hide them.",
      "Android: reveal note creation and modification dates by pulling down from the top of the note. Windows displays Modified in the editor header.",
      "Windows and Android: restore the concise, illustrated What’s new highlights, separate from the detailed version-by-version changelog.",
      "Google Drive: retrieve the connected email once, remember it locally across restarts, and clear it on disconnect, account changes or required reauthorization. Failed lookups can be retried; no extra Google permissions are requested."
    ]
  },
  {
    "tag": "v0.20.3",
    "date": "2026-12-23",
    "notes": [
      "Windows: reworked the folder sidebar collapse and sliding animation to address the disappearing-toggle regression, retaining pane widths and reduced-motion support.",
      "Windows: smaller contextual action buttons with hover labels instead of press-and-hold.",
      "Windows: removed the duplicate cloud status from the note editor; the folders header retains the sync indicator.",
      "Android: slightly tighter note and folder lists, retaining the comfortable and compact density options.",
      "Android: a small image icon replaces note-list thumbnails. Images remain unchanged inside notes, and notes with images stay in the native list.",
      "Android: background dimming fades in over 250 ms when opening the folder drawer or popups, preserving the existing slide animations and reduced-motion support.",
      "Android: the Folders header now has the sidebar toggle, cloud status and Settings in the same arrangement as Windows, with New Folder beside the heading. The notes-page sidebar toggle remains.",
      "Android and Windows: renamed Recently Deleted to Trash.",
      "Android and Windows: use the supplied directional sidebar icons for opening and closing Folders."
    ]
  },
  {
    "tag": "v0.20.2",
    "date": "2026-12-23",
    "notes": [
      "Android: the notes list is the main screen. Its sidebar button opens Folders; system Back dismisses the drawer or exits from the main list.",
      "Android: search keeps the same list renderer when filtering notes with images, and reopening a list restores the current search instead of stale input.",
      "Windows: folder sidebar slides open and closed, retaining the saved pane widths and honoring reduced-motion preferences.",
      "Windows: improved protected-folder unlocking by waiting for the native Windows Hello verification and foreground activation, without relying on WebView keyboard focus. Protection still requires device verification.",
      "Windows: new keyboard shortcuts for notes, folders, search, save, settings and sidebar visibility. Find the complete shortcut list in Settings → Keyboard shortcuts. Shift + N works outside text fields. Mouse Back navigates up through Settings.",
      "Windows: note titles and previews are one size step larger.",
      "Android and Windows: Account & sync displays the connected Google Drive email, using the existing Drive permission. The address is not stored in the notebook.",
      "Updates replaces App updates in Settings. About now includes the offline version-by-version changelog, and What's new shows only the installed release.",
      "Image previews no longer need a close button. Tap or click outside to dismiss, or use Android Back, Windows mouse Back or Escape.",
      "The confirmed cloud status is now simply Synced, with the existing green check."
    ]
  },
  {
    "tag": "v0.20.1",
    "date": "2026-12-23",
    "notes": [
      "Windows: hide or reveal the Folders pane with the new sidebar button. Settings moves to the right, with New Folder and New Note in their respective headers. Pane widths are preserved.",
      "Android and Windows: check for a new stable release on launch and show a dismissible Update notice. Downloads still require your action and retain the existing package verification.",
      "Appearance: slightly richer accent palettes, first-line note previews by default (with Full excerpt in Appearance), and no unnecessary divider at the end of settings pages.",
      "Photo previews fit the image rather than expanding to an oversized empty dialog.",
      "Cloud status labels are no longer selectable. Developer account setup is hidden for standard built-in sign-in; it is available where credentials are required.",
      "Updated the app icon from the supplied transparent artwork across Android, Windows and the web app."
    ]
  },
  {
    "tag": "v0.20.0",
    "date": "2026-12-23",
    "notes": [
      "One release for Android and Windows, now using the same version number.",
      "Five offline font options in Settings → Appearance: System Default, Inter, Roboto, Lora and DM Mono.",
      "On Android, the folders drawer now retracts while the notes page remains stationary. In-app popups dismiss when tapping outside.",
      "Windows: check for, download and install updates from Settings, including portable updates. The updater verifies the official GitHub asset SHA-256 and preserves the local notebook.",
      "Windows: unlock protected folders using Windows Hello (Windows 11 PIN, fingerprint or face authentication), without needing Android. Folder protection state syncs; the folder contents are not encrypted by this feature. Windows Hello must be configured.",
      "Windows: the mouse wheel scrolls the formatting toolbar horizontally without Shift.",
      "The compact Windows workspace, draggable pane dividers, themed scroll indicators and built-in Google Drive authorization are retained."
    ]
  },
  {
    "tag": "desktop-v0.1.4",
    "date": "2026-12-23",
    "notes": [
      "More compact, desktop-friendly spacing and controls while maintaining the existing Notepad design. Comfortable and Compact list density are both supported.",
      "Drag either pane divider to resize Folders and Notes independently. Preferred widths are remembered locally; double-click a divider to reset.",
      "Thin, theme-matched scrollbars appear only while scrolling and disappear shortly after.",
      "Click outside in-app popups to dismiss without confirming any pending actions.",
      "Built-in Google Drive sign-in from 0.1.3 is retained."
    ]
  },
  {
    "tag": "desktop-v0.1.3",
    "date": "2026-12-23",
    "notes": [
      "One-click Google Drive authorization using the built-in Notepad Desktop OAuth client. No per-computer client ID or client secret setup is needed.",
      "Existing Google connections and Windows Credential Manager storage are preserved. Custom OAuth clients remain available in Advanced settings.",
      "Google authorization still requires the user's own account and consent. The Drive app-data-only scope is unchanged."
    ]
  },
  {
    "tag": "desktop-v0.1.2",
    "date": "2026-12-23",
    "notes": [
      "New Notepad icon, cleaner note lists, categorized settings, and compact/comfortable list density.",
      "Formatting toolbar at the top of the editor. Folder actions and collapsible folder section.",
      "Google Drive/Dropbox synchronization: first sync resumes on return from authorization, expired credentials can be reconnected, and portable credentials persist securely in Windows Credential Manager for that notebook directory and Windows user.",
      "Synchronized folder lock status is respected. Protected folders and fingerprint-protected notes require Android to unlock; no additional folder encryption."
    ]
  },
  {
    "tag": "v0.19",
    "date": "2026-12-23",
    "notes": [
      "Removed dates and per-note three-dot buttons from note lists. Long-press a note for its existing actions.",
      "Slide-out folder drawer with a collapsible folder section and a separate All Notes entry. Long-press a folder for New Note, Rename, Lock or Unlock, and Delete.",
      "Lightweight categorized Settings, comfortable or compact list density, and consistent touch feedback.",
      "Folder lock status now synchronizes as access-protection metadata; fingerprint authentication stays device-local. Existing encrypted note protection remains unchanged. Update all devices to honor synced folder locks.",
      "Android Share to Notepad accepts plain text, links, and supported single images under 8 MB.",
      "Updated launcher and in-app icon using the supplied transparent design."
    ]
  },
  {
    "tag": "v0.18",
    "date": "2026-12-22",
    "notes": [
      "Removed the redundant cloud connection confirmation popup. Selecting a cloud provider proceeds directly to its authorization flow.",
      "Existing Google Drive and Dropbox authorization, notes, settings and Android update signature checks remain intact."
    ]
  },
  {
    "tag": "desktop-v0.1.1",
    "date": "2026-12-22",
    "notes": [
      "A compact themed title bar, integrated with Notepad's light, dark and AMOLED palettes.",
      "Minimize, maximize/restore, drag and close controls with safe note-saving on close.",
      "Existing Windows notes and settings remain in the same SQLite data directory."
    ]
  },
  {
    "tag": "v0.17",
    "date": "2026-12-22",
    "notes": [
      "Fixed APK signature verification on Android 9 and affected older/OEM Android frameworks by requesting both compatible signing certificate flags.",
      "Same-package, newer-version and exact signing-certificate checks remain mandatory; unsigned/wrongly signed packages are rejected."
    ]
  },
  {
    "tag": "v0.16",
    "date": "2026-12-22",
    "notes": [
      "Google Drive access now renews silently during sync. Expired access tokens are cleared and refreshed when a cloud request returns an authorization error, then retried once.",
      "Saved accounts no longer appear disconnected simply because the short-lived token expired. Temporary connection errors retain the authorization.",
      "Dropbox custom app accounts can obtain offline access and save their refresh credentials encrypted by Android Keystore. Existing short-lived Dropbox authorizations may require one reconnect.",
      "No new background polling or battery activity."
    ]
  },
  {
    "tag": "desktop-v0.1.0",
    "date": "2026-12-22",
    "notes": [
      "Rust + Tauri desktop build with Notepad's existing three-pane editor, themes, and Markdown tools.",
      "Installer and portable EXE for Windows x64. Portable notes live beside the executable in Notepad-data.",
      "Offline SQLite storage, JSON/Markdown ZIP backup and the existing Google Drive/Dropbox snapshot format. Configure the same cloud app and account in Settings.",
      "Google Drive requires a Desktop OAuth client from the Android app's Google Cloud project. Portable authorization lasts for the current session only."
    ]
  },
  {
    "tag": "v0.15",
    "date": "2026-12-22",
    "notes": [
      "Pull up at the bottom of a note to reveal creation and modification timestamps. The footer springs back out of sight when you release.",
      "AMOLED is now a toggle under Dark and System dark modes. Existing AMOLED preferences are preserved, and the toggle is remembered when switching themes."
    ]
  },
  {
    "tag": "v0.14",
    "date": "2026-12-22",
    "notes": [
      "Fixed System theme to follow Android light/dark changes.",
      "Cloud sync status in editor and Folders headers with a green check for confirmed uploaded revisions.",
      "Swipe up past the note to reveal timestamps. Creation date is recorded for new notes; older notes show modification date if creation is unknown."
    ]
  },
  {
    "tag": "v0.13",
    "date": "2026-12-21",
    "notes": [
      "Removed the Folders bottom bar and centered cloud sync status in its header.",
      "Matched Android system bars to the active screen and light, dark or AMOLED theme.",
      "Native Compose list menus now open without changing renderers. Simplified page and popup animations, coalesced list updates and removed redundant redraws.",
      "No new dependencies or background tasks."
    ]
  },
  {
    "tag": "v0.12",
    "date": "2026-12-21",
    "notes": [
      "Removed unwanted blue WebView tap highlights; keyboard focus remains visible.",
      "Centered the note count in the list header and removed the bottom footer bar.",
      "Circular floating plus button for creating notes; more space for scrolling. Hidden during multi-selection and in Recently Deleted."
    ]
  },
  {
    "tag": "v0.11",
    "date": "2026-12-21",
    "notes": [
      "Directional slide transitions between Folders, Notes, and the editor, respecting reduced motion.",
      "Multi-select notes, select all, bulk move/delete, and restore selected notes from Recently Deleted.",
      "Empty Trash icon with an app-styled permanent deletion confirmation. Locked-folder trash remains scoped to its authenticated folder.",
      "Resize photos and inline images by dragging a corner. Display widths are saved and undoable; original images are preserved.",
      "Folder menu icons with labels, no duplicated Settings, and direct Android fingerprint prompt for locking.",
      "Settings button text is no longer selectable.",
      "A one-time What's new popup after installing an update; reopen it from Settings → App updates."
    ]
  },
  {
    "tag": "v0.10",
    "date": "2026-12-21",
    "notes": [
      "Cleaner full-screen Settings, themed section icons, simplified connected account UI, and About with Imran Yakub's website and technology stack.",
      "Fingerprint-only note unlocking for new locks, with a safe migration path for older PIN-only notes.",
      "Fingerprint folder privacy on this device. Locked folders stay out of All Notes, search and note-link previews. Folder privacy is not encryption; individual note locks remain encrypted.",
      "Standard Markdown ZIP and Obsidian vault import: Markdown formatting, folders, local attachments and links. Existing Notepad backups remain supported. Nested paths are shown as named folders.",
      "Screenshots enabled throughout the app. App-lock recents thumbnail protection remains."
    ]
  },
  {
    "tag": "v0.9",
    "date": "2026-12-21",
    "notes": [
      "Keyboard-only, horizontally scrollable editing toolbar; customize order and tools, with fixed Undo and Redo.",
      "Compact checklists and bullet lists, static tinted note selection, and wider icon-only navigation.",
      "Consistent, bundled Lucide icons.",
      "Optional native app lock with device authentication and immediate, 1-minute, 5-minute or app-restart timing.",
      "Install over the previous Notepad app to preserve data and settings. Manual updates remain available in Settings."
    ]
  },
  {
    "tag": "v0.8",
    "date": "2026-12-21",
    "notes": [
      "Native Kotlin and Jetpack Compose interface improvements.",
      "Animated contextual note actions, embedded images, undo/redo and checklist continuation.",
      "Biometric-first note locking with PIN fallback.",
      "Manual GitHub updates in Settings, preserving existing app data with in-place installation."
    ]
  },
  {
    "tag": "v0.4",
    "date": "2026-12-21",
    "notes": []
  },
  {
    "tag": "v0.3",
    "date": "2026-12-21",
    "notes": []
  }
];
const normalized=version=>String(version).split('.').map(Number).concat(0,0,0).slice(0,3).join('.');
export function releaseForVersion(version){
 return releaseHistory.find(r=>!r.tag.startsWith('desktop-')&&normalized(r.tag.slice(1))===normalized(version));
}
export function releaseHistoryThrough(version){
 const current=releaseForVersion(version);
 return current?releaseHistory.slice(releaseHistory.indexOf(current)):[];
}
export const releaseHeading=release=>release.tag.replace(/^desktop-/,'Windows ');


// Curated, reader-friendly highlights. Keep these separate from the full changelog.
// Prepare the next version's highlights here; only the installed version is shown.
export const whatsNewHighlights={
 '0.37.0':[
  {icon:'link',title:'Links on your terms',description:'Tap to place the cursor and choose Open or Edit, even when the keyboard appears.'},
  {icon:'lock',title:'Fingerprint or PIN for notes',description:'Unlock locally enrolled encrypted notes with a morphing popup and your shared Notepad PIN.'},
  {icon:'lock',title:'PIN dialog fits properly',description:'Cancel and Continue keep their full shape.'}
 ],
 '0.36.0':[
  {icon:'cloud',title:'Keep transfers running',description:'Downloads and active cloud sync can finish when you switch to another app.'},
  {icon:'lock',title:'PIN keypad fits the screen',description:'No redundant confirmation button; enter the correct PIN to unlock.'},
  {icon:'palette',title:'Synchronized theme',description:'The status bar follows the theme frame.'},
  {icon:'image',title:'Keep writing after photos',description:'Tap below an inline photo and continue writing in a real paragraph.'}
 ],
 '0.35.0':[
  {icon:'lock',title:'Cleaner PIN keypad',description:'Neutral circular keys, bigger digits, more room and a faster fingerprint-to-PIN morph.'},
  {icon:'lock',title:'Faster unlock',description:'Unlock as soon as your PIN is verified, with existing security protections intact.'},
  {icon:'palette',title:'Better theme switching',description:'The theme selector keeps readable icons and text while you press or switch modes.'}
 ],
 '0.34.0':[
  {icon:'lock',title:'A PIN keypad that feels like Notepad',description:'Themed circular buttons and a masked confirmation screen. Screenshots work in Notepad PIN dialogs.'},
  {icon:'palette',title:'Theme at a glance',description:'Switch between System, Light and Dark with one tap.'},
  {icon:'folder',title:'Compact folders',description:'Compact density now includes the folder pane.'},
  {icon:'info',title:'Report a bug',description:'Open a support email right from About. Also fixes duplicate update notices and settings alignment.'}
 ],
 '0.33.0':[
  {icon:'lock',title:'Notepad PIN',description:'Use your fingerprint or your own PIN to unlock the Android app.'},
  {icon:'callout',title:'More expressive callouts',description:'Distinct styles, preset switching and more reliable Markdown highlights.'},
  {icon:'image',title:'Keep writing after an image',description:'Images sit in the note at the cursor, with space to continue typing.'},
  {icon:'link',title:'Links on your terms',description:'HTTPS links are recognized automatically. Use Open, Edit or Ctrl+click on Windows.'},
  {icon:'palette',title:'Polished controls',description:'Smoother motion, aligned settings and reliable popup dismissal.'}
 ],

 '0.32.0':[
  {icon:'palette',title:'A new default and a classic serif',description:'Google Sans is the default. Choose Liberation Serif, System or a mono font in Appearance.'},
  {icon:'callout',title:'Callouts at your fingertips',description:'Pick a preset callout from the formatting toolbar.'},
  {icon:'lock',title:'Integrated app lock',description:'Authenticate on the Notepad lock screen or use your device credential.'},
  {icon:'download',title:'Portable notes and simpler backups',description:'Choose a local backup folder, or export notes with encrypted content decrypted after authentication.'}
 ],
 '0.31.0':[
  {icon:'palette',title:'Refined settings',description:'Tonal account and About cards, a compact changelog and smoother page transitions.'},
  {icon:'cloud',title:'Simpler cloud backups',description:'Daily snapshots when notes change, with the latest seven retained.'},
  {icon:'lock',title:'More responsive fingerprint prompt',description:'Choose the experimental Notepad prompt or Android system prompt in Privacy & security. Failed attempts have red retry feedback.'}
 ],
 '0.30.0':[
  {icon:'clock',title:'Backups you can manage',description:'Create and restore separate local and Google Drive snapshots, with automatic schedules and retention.'},
  {icon:'edit',title:'Make editing yours',description:'Preview your actual toolbar, select count and cursor behaviour, and control Markdown shortcuts.'},
  {icon:'lock',title:'Experimental fingerprint experience',description:'Android can use a themed fingerprint dialog with the secure system prompt as fallback. Both experiments can be turned off.'}
 ],
 '0.29.0':[
  {icon:'lock',title:'Unlock with less waiting',description:'Newly synced protected notes prepare recovery during sync. Cancelling fingerprint or Windows Hello leaves the note locked without a cloud warning.'},
  {icon:'image',title:'More room to zoom',description:'Zoom and pan across the whole photo viewer instead of the original image box.'},
  {icon:'palette',title:'Cleaner appearance settings',description:'Tonal dropdown selections, a compact reset icon and a simpler accent preview. Five focused font choices.'}
 ],
 '0.28.0':[
  {icon:'highlight',title:'More expressive notes',description:'Type ==highlight== or use Obsidian-compatible callouts with colored titles and collapsible sections.'},
  {icon:'image',title:'A seamless photo preview',description:'Zoom with a double-tap on Android or a click on Windows. Images return to their exact position as the tint fades.'},
  {icon:'notes',title:'Pick up where you left off',description:'Return to the same place in your notes list after closing a note.'}
 ],
"0.27.0":[
  {
    "icon": "palette",
    "title": "Make it yours",
    "description": "Eight palettes, including Ruby, Lilac and Cobalt. Turn on Expressive colors without changing the layout."
  },
  {
    "icon": "heading",
    "title": "A fresh look",
    "description": "Geist and new offline fonts, global zoom, and refined dropdown menus."
  },
  {
    "icon": "image",
    "title": "Smoother editing",
    "description": "Photo previews open from their original position, with smoother image resizing and steadier Android formatting bars."
  },
  {
    "icon": "download",
    "title": "A smoother update",
    "description": "A slower, fluid wavy download progress indicator."
  }
],
 '0.26.0':[
  {icon:'bold',title:'Simple Markdown',description:'Type a hyphen and space, 1. and space, or three hyphens and Enter to format a new line.'},
  {icon:'check',title:'Reliable shortcuts',description:'Lists and dividers recognize new lines after existing formatting and checklists.'},
  {icon:'table',title:'Instant formatting bars',description:'Android formatting and table controls follow the keyboard animation without a fixed delay.'},
  {icon:'palette',title:'Rich text shortcuts',description:'Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+Z and Ctrl+Y for editing with a keyboard.'}
 ],
 '0.25.0':[
  {icon:'bold',title:'Markdown as you type',description:'Turn typed markup into lists, headings, checklists and more.'},
  {icon:'check',title:'Refined checkboxes',description:'A new rounded checkmark and steady text alignment.'},
  {icon:'refresh',title:'Faster sync',description:'Reuse unchanged cloud snapshots and avoid redundant uploads.'},
  {icon:'table',title:'Steadier editing',description:'Android toolbars follow the completed keyboard transition; context menus animate from their trigger.'}
 ],
 '0.24.0':[
  {icon:'cloud',title:'Smarter conflict resolution',description:'Independent changes merge safely; choose a version when edits overlap.'},
  {icon:'table',title:'Smoother formatting',description:'Windows table tools sit beneath formatting, and Android toolbar visibility follows the settled keyboard.'},
  {icon:'refresh',title:'Sync feedback',description:'Pull to refresh on Android for a brief Syncing notice.'},
  {icon:'download',title:'Less intrusive updates',description:'The startup notice fades automatically and can be swiped away on Android.'}
 ],
 '0.23.0':[
  {icon:'folder',title:'Softer transitions',description:'The folder sidebar and popups settle smoothly. Android Settings slides in from the right.'},
  {icon:'table',title:'Steadier editing',description:'Table selection no longer repeatedly refreshes the formatting toolbar.'},
  {icon:'cloud',title:'Sync continues',description:'An ongoing sync can finish when you switch apps, and your connected email shows its green checkmark.'},
  {icon:'info',title:'Find Notepad online',description:'The About page links to the app website and developer portfolio.'}
 ],
 '0.22.0':[
  {icon:'table',title:'Better table editing',description:'Align text and insert rows or columns directly from the table toolbar.'},
  {icon:'image',title:'Zoom image previews',description:'Pinch on Android or scroll the mouse wheel on Windows to inspect photos.'},
  {icon:'refresh',title:'Smoother gestures',description:'Notes follow your finger when pulling to refresh on Android.'},
  {icon:'palette',title:'Cleaner menus and settings',description:'Compact menus, cleaner timestamps, a connected account checkmark and only useful note editing actions on Windows.'}
 ],
 '0.21.2':[
  {icon:'palette',title:'Smoother Android startup',description:'Your saved theme and notes appear together. The sidebar and keyboard feel more consistent.'},
  {icon:'refresh',title:'Sync when you need it',description:'Pull down on Android or tap Sync now on Windows to refresh your notes.'},
  {icon:'move',title:'Move notes to the library',description:'Drop a note onto All Notes to remove its folder assignment on Windows.'},
  {icon:'download',title:'More reliable updates',description:'A wavy progress bar and bounded automatic download retries.'}
 ],
 '0.21.1':[
  {icon:'lock',title:'Lock protection sync',description:'Remote locks hide private note contents while preserving conflicting edits for recovery.'},
  {icon:'bold',title:'Clear formatting controls',description:'Only active tools are filled; combined styles and typing selections are preserved.'},
  {icon:'move',title:'Compact drag previews',description:'Move notes to folders using a small title and icon preview on Windows.'},
  {icon:'palette',title:'Smoother Android system bars',description:'Status and navigation bars follow the actual menu and drawer fades.'}
 ],
 '0.21.0':[
  {icon:'lock',title:'Private notes on Windows',description:'Use Windows Hello to lock individual notes and unlock synced encrypted notes from Android.'},
  {icon:'move',title:'Move notes naturally',description:'Drag a note straight into a folder on Windows.'},
  {icon:'download',title:'Take your notes anywhere',description:'Save as Markdown, with images and files bundled together in a ZIP when needed.'},
  {icon:'notes',title:'Cleaner note lists and actions',description:'Show only note titles if you prefer. Compact list actions and a labeled editor menu keep the essentials easy to find.'},
  {icon:'palette',title:'Small details, smoother feel',description:'Android system bars fade with popups and note highlights stay consistent. Windows has edge-aligned scrollbars and a floating word count.'}
 ],
 '0.20.4':[
  {icon:'folder',title:'More fluid navigation',description:'Swipe right to open Folders and left to close it on Android, with a steady notes list and a smaller sidebar icon.'},
  {icon:'image',title:'Cleaner note lists',description:'Less space between Android notes and a small image indicator on both Android and Windows.'},
  {icon:'table',title:'Wide tables, readable columns',description:'Scroll wide tables sideways without squashing their columns or shifting the rest of the note.'},
  {icon:'edit',title:'Useful note details',description:'See live word and character counts, or turn them off in Appearance. Pull down for dates on Android; Windows shows Modified in the header. Your connected Google email is remembered in Account & sync.'},
  {icon:'sidebar-show',title:'Your workspace, your way',description:'Fold the Windows folder pane away and reopen it from the notes list.'}
 ],
 '0.20.3':[
  {icon:'image',title:'Cleaner lists',description:'A small image indicator on Android, tighter spacing, and Trash in place of Recently Deleted.'},
  {icon:'folder',title:'Folder navigation',description:'New directional sidebar icons, a refreshed Android folder header, and smoother background dimming.'},
  {icon:'check',title:'Refined Windows controls',description:'Smaller menu buttons with hover labels and a single cloud sync indicator.'}
 ],
 '0.20.2':[
  {icon:'folder',title:'Notes come first',description:'Android opens straight to notes, with Folders available as a sidebar.'},
  {icon:'check',title:'More comfortable on Windows',description:'Larger list text, keyboard shortcuts, and improved Windows Hello verification.'},
  {icon:'info',title:'More useful settings',description:'See your connected Google account, current update highlights, and the full release history.'}
 ],
 '0.20.1':[
  {icon:'refresh',title:'Update available',description:'Notepad checks for updates on launch, without interrupting your work.'},
  {icon:'palette',title:'Appearance refinements',description:'Richer colors, first-line previews, a fitted photo viewer and your new icon.'},
  {icon:'check',title:'Cleaner settings',description:'Choose your preferred note preview in Appearance.'}
 ]
};
export const whatsNewForVersion=version=>whatsNewHighlights[normalized(version)]||[
 {icon:'refresh',title:'Notepad updated',description:'See the full changelog in About for details about this release.'}
];
