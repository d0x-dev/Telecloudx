<div align="center">
  <img src="assets/icon.png" alt="Telecloudx Icon" width="112" height="112" />

  <h1>Telecloudx</h1>

  <p><strong>Mount Telegram as a real, unlimited virtual drive on Windows — with Auto Backup, two-way folder/channel sync, optional AES-256 encryption, and a monochrome Liquid Glass UI.</strong></p>

  <p>
    <a href="https://github.com/d0x-dev/Telecloudx/actions/workflows/build-exe.yml">
      <img src="https://github.com/d0x-dev/Telecloudx/actions/workflows/build-exe.yml/badge.svg" alt="Build Windows EXE" />
    </a>
    <img src="https://img.shields.io/badge/version-0.11.1-111111?style=flat" alt="Version 0.11.1" />
    <img src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011%20(x64)-111111?style=flat" alt="Windows x64" />
    <img src="https://img.shields.io/badge/Electron-45.5.0-111111?style=flat" alt="Electron 45.5.0" />
    <img src="https://img.shields.io/badge/rclone-v1.76.1-111111?style=flat" alt="rclone v1.76.1" />
  </p>

  <p>
    <a href="#features">Features</a> •
    <a href="#architecture">Architecture</a> •
    <a href="#installation">Installation</a> •
    <a href="#telegram-api-credentials">API Setup</a> •
    <a href="#local-development--building">Development</a> •
    <a href="#project-structure">Structure</a> •
    <a href="#troubleshooting">Troubleshooting</a> •
    <a href="#license--credits">License</a>
  </p>
</div>

---

## Overview

**Telecloudx** is a Windows desktop application built with **Electron**, **GramJS (MTProto)**, **rclone**, and **WinFsp** that exposes your private Telegram storage directly as a Windows drive letter (such as `T:`) inside **This PC** and **File Explorer**.

No files live on third-party servers — everything is stored in private channels on **your own Telegram account**. Files larger than Telegram's 2 GB message limit are automatically split into `1,900 MB` parts and stitched back together transparently on read.

---

## Features

### Virtual Windows Drive (`This PC`)
- Mounts as a real drive letter (default `T:`, automatically picks a free letter if occupied) visible across Windows Explorer and desktop apps.
- **Full Mode (`rclone` + `WinFsp`)**: no 50 MB file-size limit, random-access reads, smooth Explorer thumbnails, and seamless multi-GB chunk handling.
- **Native Fallback (`net use` / WebClient)**: automatically available if WinFsp is missing (limited to 50 MB per file). WinFsp ships bundled inside the installer for one-click installation.
- **Transparent Large-File Splitting**: files over `1,900 MB` are split across multiple Telegram messages and streamed seamlessly with HTTP `Range` support (`206 Partial Content`).

### Fast Copies, Live Progress & Big-File Resilience
- **Full VFS Cache Mode (default)**: `--vfs-cache-mode=full` with `--vfs-write-back=1s`, `--vfs-cache-max-age=24h`, `--vfs-cache-poll-interval=10s`, `--vfs-read-ahead=4M`, `--transfers=4`, and `--checkers=4`.
  - Drag-and-drop and move operations (including folders with **5,000+ small files**) finish at local SSD speed using the **native Windows copy/move progress dialog** without freezing Explorer (`Not Responding`).
  - Uploads begin 1 second later in the background with an exact `Content-Length` header for accurate percentage tracking and clean large-file splitting.
- **Low-Disk Direct Mode (optional)**: switches to `--vfs-cache-mode=minimal` to avoid `ReadAt` errors during Explorer copies without keeping a full local read cache.
- **Resilient Uploads**:
  - Disabled HTTP socket timeouts (`setTimeout(0)`) for multi-GB transfers.
  - `90 s` per-chunk MTProto stall timeout with automatic retry and `FLOOD_WAIT` handling.
  - Live **Transfers** panel displaying `%`, `done / total`, `MB/s` speed, ETA, animated indeterminate bars for queued/preparing/finalizing items, one-click cancellation (including rclone queue removal), and throttled `150 ms` state updates.
  - Queue cap showing active transfers + first 15 queued items with a `+ N more queued in background` summary so massive folder copies never slow down the UI.
- **Automatic Old-Cache Cleanup**: prunes stale rclone VFS folders on mount while preserving folders that still contain dirty (unfinished) uploads.

### Auto Backup (`/Backups`)
Automatic local-folder backup inspired by [Mahmud0808/TeleDrive](https://github.com/Mahmud0808/TeleDrive), ported directly onto Telecloudx's async MTProto streaming uploader:
- **Recursive Folder Watching**: pick any local folder to back up into `Telecloudx\Backups\<FolderName>`.
- **Smart Change Detection & Deduplication**: checks `size + mtime` first, hashes with SHA-256 only when `mtime` changed with the same size, and links identical file contents without re-uploading.
- **Flexible Exclusion Rules**:
  - Built-in defaults: `*.tmp`, `*.part`, `*.crdownload`, `Thumbs.db`, `desktop.ini`, `node_modules`, `.git`.
  - Supports extensions (`.log`), globs (`*`, `**`, `?`), folder segments, path prefixes, `mime:` prefixes (`mime:video/`), hidden dot-prefix toggle, and max file size limit (MB).
- **Version Policy**:
  - **Replace previous copy** — overwrites the latest entry and schedules cleanup of orphaned Telegram messages.
  - **Keep previous versions** — moves replaced files into `.versions/<name>_YYYY-MM-DD_HHmmss.<ext>` inside the drive without re-uploading.
- **Scheduling & Control**: interval mode (`15 min`–`24 hr`) or daily fixed time (`HH:MM`), manual **Back up now**, live counters (`scanned`, `uploaded`, `skipped`, `failed`), cancel support, and persistent `backup-state.json`.
- **Loop Prevention**: blocks adding the mounted Telecloudx drive letter or internal app data/cache directories.
- Respects optional AES-256 encryption automatically and handles 0-byte files cleanly.

### Telegram Sync & Folders = Private Channels
- **Folders = Private Channels**: every root folder created in the drive (outside `\Telegram`) automatically gets a private Telegram channel with the same name; private channels created on your phone appear as folders in the drive. Renaming stays synchronized, and deleting a folder removes it from the drive while keeping the channel safe on Telegram (restorable from **Sync**).
- **Chat Mirroring (`\Telegram`)**: pull existing photos, videos, music, documents, programs, and archives from **Saved Messages**, groups, and channels into organized subfolders without re-uploading.
- **Multi-PC Sync**: pinned `telecloudx-indice.json` index is merged automatically across computers (~1 minute polling) using a three-way merge with deletion tombstones so changes on another PC don't overwrite yours.

### Optional Client-Side Encryption (`AES-256`)
- Off by default; turn on under **Options → File encryption**.
- Encrypts **new** uploads locally on your PC using **AES-256-CTR** (random `.tdc` filenames and generic captions on Telegram — nobody can inspect or open them outside Telecloudx).
- Random-access decryption supports seeking inside encrypted videos and documents directly through the mounted drive.
- Key vault is encrypted with your password and synced inside the index so other PCs only need to unlock with the password once.
- **Important**: there is no password recovery — losing the encryption password permanently locks encrypted files.

### Icons, Thumbnails & Preview Cache
- Background PowerShell shell worker (`src/miniaturas.js`) requests Windows to pre-populate Explorer thumbnails/icons at below-normal priority (files in the currently open folder are prioritized).
- Read preview cache (`src/previas.js`) stores only the first `1 MB` chunk (plus the last chunk for MP4/PDF/Office/ZIP headers and PE icon sections for `.exe`/`.dll`) with configurable disk limits (`Off` to `10 GB`, default `1 GB`).

### Apple-Style Liquid Glass Interface
- **Frameless macOS-style titlebar**: draggable top bar with traffic-light **Close** (`#ff5f57`), **Minimize** (`#febc2e`), and **Maximize / Restore** (`#28c840`) controls with hover glyphs and double-click maximize.
- **Left frosted sidebar**: quick navigation across `Drive`, `Backup`, `Sync`, `Options`, and `Log` with a gliding active indicator, live transfer counter / drive status card, and signed-in account footer.
- **Dual Themes**:
  - **Dark Mode (strict 2-color monochrome)**: pure `#000000` canvas paired with `#111111` light-black frosted glass cards — zero yellow banners or noisy color tags.
  - **Light Mode**: crisp `#f4f4f5` canvas with frosted white liquid-glass surfaces and inverted `#0a0a0a` controls.
- **Smooth Motion**: GPU-only `transform`/`opacity` transitions, Apple/iOS easing curves, tactile `scale(0.97)` press feedback, animated theme crossfades, and full `prefers-reduced-motion` support.
- **Sign-In Options**: QR Code login (auto-starts) or Phone + code + 2FA cloud password.

### Security & Privacy
- Renderer process runs sandboxed (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`) with strict CSP and communicates strictly via `preload.js` (`window.api`).
- Sensitive config values (`apiHash`, `session`, `chaveCifra`) are encrypted with Windows **DPAPI** (`safeStorage`), with an AES-256-GCM local key fallback if DPAPI is unavailable.
- Backup copy (`config.json.bak`) protects against power-loss corruption.
- Built-in update check queries GitHub Releases at most once per hour and refuses to open links outside `https://github.com/d0x-dev/Telecloudx/releases/`.

---

## Architecture

```mermaid
flowchart LR
  Explorer["Windows Explorer / Apps (T:)"]
  WinFsp["WinFsp Kernel Driver"]
  Rclone["rclone mount (:webdav:) + VFS Cache"]
  WebDAV["Local WebDAV Server (127.0.0.1 + Bearer Token)"]
  Engine["Telecloudx Engine (Index, Sync, Auto Backup, AES-256)"]
  TG["Telegram Cloud (MTProto / GramJS)"]

  Explorer <--> WinFsp
  WinFsp <--> Rclone
  Rclone <--> WebDAV
  WebDAV <--> Engine
  Engine <--> TG
```

- All drive reads/writes from the main process use `fs.promises` (never `fs.*Sync` on drive letters, avoiding deadlocks against the embedded WebDAV server).
- The rclone remote-control endpoint (`--rc`) binds strictly to `127.0.0.1` with a random per-mount password in cache mode.

---

## Installation

### Prebuilt Binaries (Recommended)
Download the latest `Telecloudx-windows-exe` artifact from [GitHub Actions](https://github.com/d0x-dev/Telecloudx/actions/workflows/build-exe.yml):

| File | Description |
| --- | --- |
| `Telecloudx-0.11.1-setup.exe` | Standard per-user NSIS installer with Start Menu & Desktop shortcuts. Stores data in `%APPDATA%\Telecloudx\dados`. |
| `Telecloudx-0.11.1-portable.exe` | Portable single executable. Stores data alongside the EXE in `Telecloudx-dados\`. |

> **Note:** `runAfterFinish` is intentionally disabled in the NSIS installer so Setup never appears to hang while Windows Defender scans the newly installed unsigned executable. After Setup completes, launch **Telecloudx** from your Start Menu or Desktop shortcut.

Closing the window hides Telecloudx to the **system tray** so your mounted drive remains active. Right-click the tray icon to open the drive, unmount, or quit cleanly.

### System Requirements
- **Windows 10 / 11 (x64)**
- **WinFsp** (bundled inside the package and installed automatically on first mount; required for files >50 MB)
- A Telegram account

---

## Telegram API Credentials

Telecloudx connects directly to Telegram via MTProto and requires a Telegram app key (`api_id` and `api_hash`) from [my.telegram.org](https://my.telegram.org) → **API development tools**.

### Option 1: GitHub Actions Secrets (Recommended for CI Builds)
In your fork/repository, open **Settings → Secrets and variables → Actions** and add:

| Secret | Value |
| --- | --- |
| `TELEGRAM_API_ID` | Your numeric `api_id` (5–12 digits) |
| `TELEGRAM_API_HASH` | Your 32-character hexadecimal `api_hash` |

The workflow runs `node build/definir-chave.js` to embed them into `src/chave-api.dat` (gitignored) during packaging.

### Option 2: Local `.env` File
Copy `.env.example` to `.env` (never commit `.env`):

```env
TELEGRAM_API_ID=1234567
TELEGRAM_API_HASH=0123456789abcdef0123456789abcdef
```

Or generate the embedded key file manually before running `electron-builder`:

```powershell
node build/definir-chave.js <TELEGRAM_API_ID> <TELEGRAM_API_HASH>
```

### Option 3: Custom Key at Runtime
Even with a built-in key, users can supply their own key under **Options → Telegram app key** (validated live against Telegram via `auth.ExportLoginToken` before saving).

---

## Local Development & Building

### Prerequisites
- **Node.js 22+** and npm
- **PowerShell** (Windows)

### Setup

```powershell
git clone https://github.com/d0x-dev/Telecloudx.git
cd Telecloudx
npm ci
```

Place `rclone.exe` and `winfsp.msi` into `vendor\` (see `.github/workflows/build-exe.yml` for the pinned URLs: `rclone v1.76.1` and `winfsp 2.2.26323`), configure `.env` or run `node build/definir-chave.js`, and start the app:

```powershell
npm start
```

### Verification & Tests

```powershell
# Static wiring & security audit
node build/check-wiring.js

# Unit tests (requires npm ci for GramJS/Electron tests)
npm test
node test/test-backup.js

# Headless Electron UI probes (login flow + update banner)
npm run test:ui
```

### Build Windows Installers

```powershell
# Personal build (embeds src/chave-api.dat if present)
npx electron-builder --win nsis portable --publish never

# Verify packaged app.asar contents
node build/verify-asar.js
```

Output binaries are written to `dist\`:
- `dist\Telecloudx-0.11.1-setup.exe`
- `dist\Telecloudx-0.11.1-portable.exe`

---

## CI/CD Pipeline

[`.github/workflows/build-exe.yml`](.github/workflows/build-exe.yml) runs on every push/PR to `main` (ignoring `*.md` changes) and on manual `workflow_dispatch`:

| Step | Action |
| --- | --- |
| 1 | Checks out repo and installs dependencies (`npm ci`) on `windows-latest` with Node 22 |
| 2 | Ensures `node_modules\electron\dist\electron.exe` is present |
| 3 | Downloads pinned `rclone v1.76.1` and `winfsp 2.2.26323` into `vendor\` |
| 4 | Embeds `TELEGRAM_API_ID` & `TELEGRAM_API_HASH` from repository secrets |
| 5 | Runs `build/check-wiring.js`, all offline unit tests, `verify-login-flow.js`, and `verify-update-banner.js` |
| 6 | Builds NSIS installer and portable EXE (`--publish never`) |
| 7 | Runs `build/verify-asar.js` |
| 8 | Uploads `dist/*.exe` as artifact `Telecloudx-windows-exe` (30-day retention) |

---

## Project Structure

```text
Telecloudx/
├── main.js                       # Electron main process, tray, DPAPI config, IPC handlers
├── preload.js                    # Safe contextBridge API (window.api)
├── package.json                  # App metadata, scripts, electron-builder config
├── .env.example                  # Environment variable template (TELEGRAM_API_ID / HASH)
├── assets/
│   ├── icon.png                  # 512x512 app icon (also shown at top of this README)
│   └── icon.ico                  # Multi-resolution Windows icon (16–256px)
├── renderer/
│   ├── index.html                # Frameless macOS titlebar, sidebar, all 5 screens + login
│   ├── style.css                 # Monochrome Dark / Light Liquid Glass design system
│   └── app.js                    # Renderer controller (no Node access)
├── src/
│   ├── engine.js                 # Orchestrates Telegram, Index, WebDAV, Mount, Sync & Backup
│   ├── backup.js                 # Auto Backup engine (exclusions, SHA-256 dedup, versioning)
│   ├── mount.js                  # rclone/WinFsp + net use mounter, RC queue, cache cleanup
│   ├── webdav.js                 # Local WebDAV server with Range reads & chunked uploads
│   ├── telegram.js               # GramJS MTProto client, QR/phone auth, streaming upload/read
│   ├── index-store.js            # Tree index store (indice.json) with tombstones & ref counts
│   ├── pastas.js                 # Two-way root folder <-> private Telegram channel mapping
│   ├── sync.js                   # Chat media sync + three-way multi-PC index merge
│   ├── cifra.js                  # Optional AES-256-CTR encryption & password vault
│   ├── previas.js                # Disk-bounded first/last-chunk preview cache
│   ├── miniaturas.js             # Background Windows thumbnail/icon preloader
│   ├── chave-api.js              # Reads API key from env, .env, or src/chave-api.dat
│   └── atualizacao.js            # Hourly GitHub release check
├── build/
│   ├── check-wiring.js           # Static HTML/JS/IPC/security wiring verification
│   ├── definir-chave.js          # Encodes API key into src/chave-api.dat
│   ├── installer.nsh             # NSIS hook to install bundled WinFsp
│   ├── stub-preload.js           # Preload mock for Electron UI verification probes
│   ├── verify-login-flow.js      # Headless Electron login & sidebar state test
│   ├── verify-update-banner.js   # Headless Electron update banner test
│   └── verify-asar.js            # Packaged app.asar sanity check
├── test/                         # Offline unit tests (backup, cancel, sync, pastas, crypto, etc.)
└── vendor/                       # Bundled licenses (rclone.exe & winfsp.msi downloaded at build)
```

---

## Local Data Locations

| Item | Path (Installed) | Path (Portable) |
| --- | --- | --- |
| App data root | `%APPDATA%\Telecloudx\dados\` | `<exe-dir>\Telecloudx-dados\` |
| Encrypted config | `config.json` (+ `.bak`) | `config.json` (+ `.bak`) |
| Drive index cache | `indice.json` | `indice.json` |
| Auto Backup state | `backup-state.json` | `backup-state.json` |
| Runtime log | `registro.log` | `registro.log` |
| rclone VFS cache | `cache\` (configurable in Options) | `cache\` (configurable in Options) |
| Preview cache | `previas\` (configurable in Options) | `previas\` (configurable in Options) |

---

## Troubleshooting

- **Explorer freezes or copies show very low speed (`KB/s`):**
  Open **Options → Upload mode**, verify **With disk cache (recommended)** is selected, click **Save**, and allow the drive to remount (older builds defaulted to `direct / off` mode).
- **Files larger than 50 MB fail to copy:**
  **WinFsp** is not installed, so Telecloudx fell back to Windows' native WebDAV client. Install WinFsp from the banner on the **Drive** screen and remount.
- **Installer appears slow on the Finish screen:**
  Windows Defender scans newly created unsigned Electron executables. Telecloudx disables auto-launch after setup (`runAfterFinish: false`) to prevent Setup from freezing — start it manually after closing Setup.
- **`API_ID_INVALID` on login:**
  Confirm your `TELEGRAM_API_ID` (numeric) and `TELEGRAM_API_HASH` (32 lowercase hex characters) from [my.telegram.org](https://my.telegram.org), then update your `.env` / GitHub secrets or enter them under **Options → Telegram app key**.
- **Cannot open encrypted files on another PC:**
  Enter your encryption password under **Options → File encryption → Unlock**. If forgotten, encrypted files cannot be recovered.
- **Windows SmartScreen / Defender prompt:**
  Because builds are unsigned, Windows may display an unrecognized-app notice on first run.

---

## License & Credits

- Telecloudx is derived from the English fork [dimzfrantic/Tele2Drive](https://github.com/dimzfrantic/Tele2Drive) (based on Xerife TeleDisco), with Auto Backup rules adapted from [Mahmud0808/TeleDrive](https://github.com/Mahmud0808/TeleDrive) and frameless macOS titlebar styling inspired by [d0x-dev/itune-desktop](https://github.com/d0x-dev/itune-desktop).
- See [`LICENSE`](LICENSE) (English) and [`LICENCA.txt`](LICENCA.txt) (authoritative Portuguese text) for terms of use. In summary: free for personal use and study, no selling or presenting modified builds as the original program, and keep attribution intact.
- Third-party components:
  - **rclone** — MIT ([`vendor/LICENSE-rclone.txt`](vendor/LICENSE-rclone.txt))
  - **WinFsp** — GPLv3 with FLOSS exception ([`vendor/LICENSE-winfsp.txt`](vendor/LICENSE-winfsp.txt))
  - **GramJS** (`telegram`) — MIT
  - **Electron** — MIT
  - **qrcode** — MIT

> **Disclaimer:** Telecloudx is an independent tool and is not affiliated with Telegram. All files reside in your own Telegram account and are subject to Telegram's Terms of Service. Always keep independent copies of irreplaceable data.
