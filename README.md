<div align="center">

<img src="./docs/logo-mark.svg" width="110" height="110" alt="MCSOA Logo" />

<h1>MCSOA</h1>

<p>Free, self-hosted Minecraft server management on anything you own</p>

<p>
  <strong>Official Website:</strong> <a href="https://www.mcsoa.party/">mcsoa.party</a> ·
  <a href="https://www.mcsoa.party/how-to-host-minecraft-server-on-android">How to Host a Minecraft Server on Android</a>
</p>

<p>
  <img src="https://img.shields.io/github/stars/samanbeer/MCSOA?style=flat&label=Stars&color=26b832&labelColor=1a1a1a" alt="GitHub Stars" />
  <img src="https://img.shields.io/github/forks/samanbeer/MCSOA?style=flat&label=Forks&color=26b832&labelColor=1a1a1a" alt="GitHub Forks" />
  <a href="https://github.com/samanbeer/MCSOA/releases"><img src="https://img.shields.io/github/v/release/samanbeer/MCSOA?include_prereleases&style=flat&label=Release&color=26b832&labelColor=1a1a1a" alt="Latest Release" /></a>
  <a href="https://github.com/samanbeer/MCSOA/releases/download/latest/MCSOA.exe"><img src="https://img.shields.io/badge/Windows-MCSOA.exe-26b832?style=flat&labelColor=1a1a1a" alt="Windows EXE" /></a>
  <a href="https://github.com/samanbeer/MCSOA/releases/download/latest/MCSOA-macOS-universal.dmg"><img src="https://img.shields.io/badge/macOS-Intel%20%2B%20Apple%20Silicon-26b832?style=flat&labelColor=1a1a1a" alt="macOS DMG" /></a>
  <a href="https://github.com/samanbeer/MCSOA/releases/download/latest/mcsoa-universal.apk"><img src="https://img.shields.io/badge/Android-Universal%20APK-26b832?style=flat&labelColor=1a1a1a" alt="Android APK" /></a>
  <a href="#iphone-and-ipad-ios--beta"><img src="https://img.shields.io/badge/iOS-AltStore%20%7C%20TrollStore-26b832?style=flat&labelColor=1a1a1a" alt="iOS Beta" /></a>
</p>

<p>
  <a href="https://ko-fi.com/K2V722WMAB"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Support MCSOA on Ko-fi" /></a>
</p>

<img src="./docs/screenshots/dashboard.png" width="720" alt="MCSOA Server Dashboard" />

</div>

<br />

## Overview

MCSOA (Minecraft Server On Anything) is a free, open-source, self-hosted Minecraft server manager with a clean web interface. It lets you host Vanilla, Paper, Fabric, Forge, NeoForge, and modded servers directly on Windows, macOS (Intel & Apple Silicon), Android, Linux PC, VPS, Raspberry Pi, or iPhone/iPad (Beta).

> [!TIP]
> **Play From Anywhere — Free Built-In Public IP (`*.mcsoa.party`):** MCSOA includes a 100% free universal tunnel out of the box. Your friends can join your server from anywhere in the world with **no router port forwarding, no VPN, and no paid hosting** — works for both **Java Edition** and **Bedrock Crossplay**.

Think of it as a free, self-hosted exaroton running on your own hardware.

<br />

## Supported Platforms

| Platform | Install Method | Status | Notes |
| --- | --- | --- | --- |
| Windows 10 / 11 (x64) | Single portable `MCSOA.exe` | Beta | Zero-install desktop manager, System Tray, auto-setup, and OTA updates. |
| macOS (Intel & Apple Silicon) | Universal `MCSOA-macOS-universal.dmg` | Beta | Native Universal binary (M1–M4 & Intel), auto-setup, caffeinate sleep lock, and OTA updates. |
| Android (Non-Root & Root) | Universal APK (`mcsoa-universal.apk`) | Supported (Primary) | Recommended. Automatic setup, background daemon, and OTA updates. Also runs on old 32-bit phones (Android 7 or newer). |
| iPhone & iPad (iOS 15+) | AltStore / SideStore (`.ipa`) & TrollStore (`.tipa`) | Beta (Untested) | iPhone variants were not tested properly — please report any issues. |
| Linux PC / VPS (x64 & ARM64) | Single install command | Supported | Optional auto-start service on boot. |
| Raspberry Pi (ARM64) | Single install command | Supported | Lightweight footprint, zero Docker required. |
| Android (CLI) | Termux (`--termux` / `--termux-root`) | Supported (Optional) | Alternative command-line setup for non-rooted and rooted devices. |

<br />

## Supported Minecraft Software

| Software | Support | Details |
| --- | --- | --- |
| Vanilla | Full | Official Minecraft server releases. |
| Paper | Full | High-performance server with plugin support and 1-click chunk optimization. |
| Fabric | Full | Lightweight modded server loader. |
| Forge | Full | Classic and modern Forge server versions. |
| NeoForge | Full | Successor of Forge for Minecraft 1.20.2 and newer. |
| Modpacks | Auto-Setup | Search Modrinth or CurseForge, or upload `.zip` / `.mrpack` archives with automatic loader matching. |
| Java + Bedrock Crossplay | 1-Click | Lets PC (Java) and phone, console, and Windows (Bedrock) players join the same server locally or over the public tunnel. |

<br />

## Features

- Free Global Tunnel: Share a public address so friends anywhere in the world can connect to Java or Bedrock servers with no port forwarding and no VPN.
- Java and Bedrock Crossplay: Enable crossplay with a single toggle when creating a server.
- Automatic Java Management: Downloads the exact Java version required for any Minecraft release automatically.
- Speed Boost: New Fabric and NeoForge servers get Lithium, FerriteCore and ServerCore already set up. In our test with 4 players and 400 mobs, ticks took 43% less time. Can be turned off in Options.
- Crash Protection: Automatically detects and disables client-only mods that would crash the server and provides 1-click crash fixes on the Dashboard.
- Content Manager: Search and install plugins and mods from Modrinth and CurseForge, upload `.jar` files, or toggle individual files on and off without deleting them.
- Task Manager: Live charts for CPU, memory, disk, temperature, and Minecraft server TPS.
- Full Server Operations: Live console, searchable logs, player management (Whitelist, OPs, Bans), world upload/download/reset, built-in file editor, 1-click backups, and optional password protection.

<br />

## Screenshots

| Server Dashboard | Free Public IP (`*.mcsoa.party`) |
| :---: | :---: |
| ![MCSOA Server Dashboard](docs/screenshots/dashboard.png) | ![MCSOA Public IP](docs/screenshots/publicip.png) |

| Software and Modpacks | Task Manager |
| :---: | :---: |
| ![MCSOA Software and Modpacks](docs/screenshots/software.png) | ![MCSOA Task Manager](docs/screenshots/taskmanager.png) |

<br />

## Installation

### Android (Recommended)

1. Download [`mcsoa-universal.apk`](https://github.com/samanbeer/MCSOA/releases/download/latest/mcsoa-universal.apk).
2. Install and open MCSOA. One tap completes the setup automatically.
   - Works on any Android phone without root (optional isolated root mode available for maximum speed).
   - Keeps your Minecraft server running in the background even when you close the app.
   - Updates automatically inside the app.

<br />

### Windows 10 / 11

1. Download portable [`MCSOA.exe`](https://github.com/samanbeer/MCSOA/releases/download/latest/MCSOA.exe).
2. Launch it — the built-in setup checklist installs everything automatically, runs in the system tray, and updates itself automatically.

<br />

### macOS (Intel & Apple Silicon)

1. Download [`MCSOA-macOS-universal.dmg`](https://github.com/samanbeer/MCSOA/releases/download/latest/MCSOA-macOS-universal.dmg).
2. Open the DMG, drag **MCSOA** to **Applications**, and launch it. Includes LaunchAgent auto-start on login, sleep prevention (`caffeinate`), and automatic OTA updates.

<br />

### iPhone and iPad (iOS — Beta)

> [!WARNING]
> **iPhone variants were not tested properly. If you find any issue or bug, please let me know by opening an issue on [GitHub Issues](https://github.com/samanbeer/MCSOA/issues).**

- **AltStore / SideStore (iOS 15+):** Tap **Add to AltStore** or **Add to SideStore** on the website (or add `/altstore-source.json` in *Sources -> +*) and install MCSOA. Enable JIT via StikDebug (1-tap button inside MCSOA) for full speed.
- **TrollStore (iOS 14–17.0, Best Performance):** Download `mcsoa-trollstore.tipa` from [GitHub Releases](https://github.com/samanbeer/MCSOA/releases) and open it in TrollStore for native JIT, higher memory limits, and 1-tap in-app updates.
- Core updates (new Minecraft versions, modpack fixes, UI) arrive automatically OTA inside the app without re-signing.

<br />

### Linux PC, VPS, and Raspberry Pi

Run this single command in your terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/samanbeer/MCSOA/main/install.sh | bash -s -- --linux
```

Once finished, open `http://<your-ip>:3000/server` in your browser. The first visit from another device asks for a setup code, which is on the server in `~/mcsoa/data/setup-code.txt`.

<br />

### Android via Termux (Optional)

<details>
<summary>Expand Termux CLI installation instructions</summary>

1. Install Termux from [F-Droid](https://f-droid.org/en/packages/com.termux/) or [GitHub Releases](https://github.com/termux/termux-app/releases) (do not use the Google Play Store version).
2. Install `curl`:
   ```bash
   pkg update -y && pkg install -y curl
   ```
3. Run the installer:
   - Standard Android (Non-Root):
     ```bash
     curl -fsSL https://raw.githubusercontent.com/samanbeer/MCSOA/main/install.sh | bash -s -- --termux
     ```
   - Rooted Android (Best Speed):
     ```bash
     curl -fsSL https://raw.githubusercontent.com/samanbeer/MCSOA/main/install.sh | bash -s -- --termux-root
     ```
4. Start anytime with `~/start-mcsoa.sh` and open `http://<phone-ip>:3000/server`.

</details>

<br />

## Updating

- **Android APK and iOS:** Core updates are downloaded and applied automatically inside the app.
- **Linux and Termux:** Re-run the same installation command. Your worlds, settings, and backups are always preserved.

Note: Every player joining through the public address gets their own local address (`127.x.x.x`) on your server, so IP bans affect only that player. Direct bans of real IP addresses do not apply to them.

Note: Behind a reverse proxy on the same device, the proxy has to send `X-Forwarded-For`. Without it, every visitor looks like someone sitting at that device.

Note: Opening the panel from another device always requires signing in. Users and their roles are managed in the **Access** tab.

## Anonymous usage statistics

MCSOA sends a small message to the MCSOA relay every 15 minutes. It is **on by default** and contains only a random installation ID, the platform and processor type, the MCSOA version, and the number of servers, running servers and online players. It contains no names, addresses, chat or worlds, and the relay does not store IP addresses with it. Records are deleted after 30 days.

Turn it off in the panel under **Access → Anonymous Usage Statistics**, or start MCSOA with `MCSOA_TELEMETRY=0`.

---

## Support

Thank you for using MCSOA! If you like it, you can help me keep the free public addresses running. **€1 is more than enough**, and it is perfectly fine if you would rather not.

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/K2V722WMAB)

---

## Contributing

Want to help? You do not need to be a programmer. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to report a bug, suggest an idea or send a change.

---

## Development

- Tests: `npm ci` in `relay` and `backend`, then `npm test` in `backend`. They run on every branch and before each release.
- Every change on `main` is published to the **beta** channel. To release it to everyone, run the **Promote MCSOA Core** workflow; it passes on the exact same file.
- Bun and the Debian image are pinned with checksums in `.github/release-pins.json`.
- The relay (`relay/`) is deployed by hand. Deploy it before a client that depends on its changes.

---

## License

MCSOA is licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see the [LICENSE](LICENSE) file for details.

[Pumpkin](https://github.com/Pumpkin-MC/Pumpkin) (GPL v3) is a Minecraft server that needs neither Java nor much memory. MCSOA recommends it on old phones with 32-bit Android and offers it as an experimental choice everywhere else except on iOS. **Big thanks to the Pumpkin-MC team!** For Android and Linux, MCSOA builds it from their source with small changes, see [pumpkin.yml](.github/workflows/pumpkin.yml); please report problems with these builds here, not to them.

The optional waiting lobby runs on [PicoLimbo](https://github.com/Quozul/PicoLimbo) (MIT), which MCSOA downloads when the lobby is used.

Copyright © 2026 **Tomáš Pachomov** (`samanbeer`).
