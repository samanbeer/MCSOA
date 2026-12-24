<div align="center">

<img src="frontend/public/icon.svg" width="92" height="92" alt="MCSOA Logo" />

# MCSOA — Minecraft Server On Anything

**A free, lightweight, self-hosted Minecraft server manager with an Exaroton-inspired web UI.**  
Run on **Android (Universal APK or optional Termux), any Linux PC, VPS, or Raspberry Pi** — no Docker required.

[![Runtime](https://img.shields.io/badge/Runtime-Bun%20%7C%20Node.js%2022-26b832?style=for-the-badge&logo=bun&logoColor=white)](https://bun.sh)
[![Frontend](https://img.shields.io/badge/UI-React%20%2B%20Vite-1c1e21?style=for-the-badge&logo=react&logoColor=61dafb)](https://vitejs.dev)
[![Platforms](https://img.shields.io/badge/Platforms-Android%20APK%20%7C%20Linux%20x64%20%7C%20ARM64-26b832?style=for-the-badge&logo=android&logoColor=white)](#installation)
[![Minecraft](https://img.shields.io/badge/Minecraft-Java%20%2B%20Bedrock%20Crossplay-198a22?style=for-the-badge)](https://www.minecraft.net)

</div>

---

## ✨ Overview

**MCSOA** (*Minecraft Server On Anything*) brings the clean, intuitive workflow of **exaroton.com** to your own hardware — whether that's a Linux desktop, a home server, a Raspberry Pi, or an Android phone sitting on your desk.

It runs as a **single lightweight Bun / Node.js process** with built-in WebSockets, a **free universal tunnel** so friends can join from anywhere in the world without port forwarding, **1-click Java + Bedrock Crossplay**, automatic Java version management, 1-click Modpack auto-setup, real-time hardware & TPS telemetry, and a dedicated **Universal Android APK** (plus optional Termux and Linux installers).

---

## 📸 Screenshots

| 🖥️ Server Dashboard | 📊 Task Manager (Live CPU/RAM/GPU/TPS) |
| :---: | :---: |
| ![MCSOA Server Dashboard](docs/screenshots/dashboard.png) | ![MCSOA Task Manager](docs/screenshots/taskmanager.png) |

| 🧩 Software & Auto-Setup Modpacks | 📦 Content Manager (Plugins, Mods & Modpacks) |
| :---: | :---: |
| ![MCSOA Software & Modpacks](docs/screenshots/software.png) | ![MCSOA Content Manager](docs/screenshots/content.png) |

---

## 🚀 Key Features

- 🌍 **Play From Anywhere — Free Universal Tunnel**
  - Built-in free relay tunnel gives your server a public address with **zero router port forwarding**, no VPNs, and no paid third-party services. Supports both **Java Edition (TCP)** and **Bedrock Edition (UDP 19132)** so friends anywhere in the world can connect in seconds.
- 🎮 **1-Click Java & Bedrock Crossplay**
  - Enable crossplay when creating a server and MCSOA automatically installs and configures **GeyserMC + Floodgate + ViaVersion** — letting Java (PC) and Bedrock (Android, iOS, Xbox, PlayStation, Switch, Windows) players play together seamlessly, both on LAN and over the public tunnel.
- 🎨 **Exaroton-Inspired Web UI & Mobile-Ready Layout**
  - Clean dark sidebar + elevated light canvas, per-tab URL routing (`/server`, `/console`, `/options`, `/software`, `/content`, `/taskmanager`…), smooth View Transitions, and a dedicated **portrait mobile layout** with slide-out drawer and bottom navigation bar.
- ⚙️ **Multi-Software & Auto-Setup Modpacks**
  - **Vanilla** (Mojang), **Paper** (PaperMC Fill v3), **Fabric**, and **Forge** (full modern `@unix_args.txt` & legacy JAR support).
  - **Modpacks Tab in Software**: search & install modpacks from **Modrinth** or **CurseForge**, or upload any **`.zip` / `.mrpack`** — MCSOA automatically installs the matching Forge/Fabric loader + Minecraft version.
- 🛡️ **Production-Grade Crash Protection**
  - ☕ **Automatic Java Management**: detects system Java and automatically downloads the exact compatible **Adoptium Temurin JRE** (`Java 8 / 17 / 21 / 25`) for `x64` and `arm64`.
  - 🔍 **JAR Client-Mod Inspector**: inspects `fabric.mod.json` and `META-INF/mods.toml` inside every installed `.jar` to automatically disable client-only GUI/rendering mods before they crash the server.
  - 🩺 **Crash Analyzer + 1-Click Fix**: automatically parses crashes (`HeadlessException`, missing dependencies, `OutOfMemoryError`, port conflicts) and shows a 1-click **Disable Mod & Restart** card on the Dashboard.
- 📦 **Organized Content Manager (Plugins & Mods)**
  - Separate **Installed** view (search, **Active / Disabled** `.jar` toggle switches, `.jar` & modpack `.zip` upload) and **Browse & Install** catalog for **Modrinth** & **CurseForge** with category filters.
- 📊 **Task Manager & Live TPS Graphs**
  - Full host device specifications (CPU model/clock, GPU model, RAM, Storage, OS/Kernel, CPU temperature) + live real-time SVG charts for **CPU, RAM, Disk, GPU, and Minecraft Server TPS / MSPT**.
- ⚡ **Full Server Operations**
  - **Options**: Exaroton-style `server.properties` editor, RAM slider, custom JVM flags, and **1-Click Fast Chunk Loading Optimization** (Aikar's G1GC + Paper chunk threads + async writes).
  - **Live Console & Log Viewer**: real-time WebSocket console with command history + `latest.log` and `.log.gz` reader.
  - **Players**: Online players with Minecraft heads (`Kick / OP / Ban`), Whitelist, OPs, Banned Players, and Banned IPs.
  - **Files, Worlds & Backups**: built-in web file manager + text editor, world upload/download/regeneration, and 1-click `.tar.gz` backups & restores.
  - **Access Control**: optional login protection with `Admin`, `Operator`, and `Viewer` roles.

---

## 📥 Installation

On Android, the **Universal APK** is the primary, recommended way to install and run MCSOA. Linux / Raspberry Pi and optional Termux CLI installs use a single interactive command that works for both **fresh installs** and **updates** (your `data/` folder, worlds, and servers are always preserved).

---

### 📱 1. Android Phone — Universal APK (Primary & Recommended)

The easiest way to run MCSOA on Android is our **single Universal APK** (`arm64-v8a` & `x86_64`), built automatically via GitHub Actions:

1. Download the latest **`mcsoa-universal.apk`** from **[GitHub Releases](https://github.com/samanbeer/MCSOA/releases)**.
2. Install and open **MCSOA**:
   - Works out of the box on **Non-Rooted phones** (Debian `proot` by default) and also supports **Rooted phones** (native Debian `chroot` via `libsu` for advanced users).
   - Downloads and sets up Debian Linux, Bun, and MCSOA automatically in one tap.
   - Splits UI (`WebView`) and server (`:daemon` ForegroundService) into two isolated processes — closing the app frees all WebView RAM while keeping your Minecraft server alive with `PARTIAL_WAKE_LOCK` and `WIFI_MODE_FULL_LOW_LATENCY`.
   - Checks for **OTA updates** on every open (updates MCSOA Core without reinstalling the APK, shows *What's New*, and never kicks players mid-game).

---

### 🐧 2. Linux PC / Server / Raspberry Pi (x64 & ARM64)

Run this single command in your terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/samanbeer/MCSOA/main/install.sh | bash -s -- --linux
```

What it does:
1. Installs missing base tools (`git`, `curl`, `unzip`, `tar`) and **Bun** (with Node.js fallback).
2. Clones (or updates) MCSOA into your chosen folder (default: `~/mcsoa`) and builds backend + frontend.
3. Optionally creates and enables a `systemd` service (`mcsoa.service`) so MCSOA starts automatically on boot.
4. Opens the web panel at `http://<your-linux-ip>:3000/server`.

---

### 💻 3. Android Phone via Termux (Optional CLI Method)

Prefer running from the command line instead of the APK? You can optionally install MCSOA inside **Termux**.

#### Step 1: Install Termux (Required for both Non-Rooted & Rooted)

> [!IMPORTANT]
> **Do NOT install Termux from the Google Play Store** — the Play Store version is outdated and broken.

1. Download and install **Termux** from **[F-Droid](https://f-droid.org/en/packages/com.termux/)** or **[GitHub Releases](https://github.com/termux/termux-app/releases)** (choose `arm64-v8a` for modern phones).
2. Open Termux and grant storage/notification permissions if prompted.
3. Make sure `curl` is installed:
   ```bash
   pkg update -y && pkg install -y curl
   ```

---

#### 🟢 Option A: Standard Android Phone (Non-Rooted)

Works on **any** Android phone without root using `proot-distro` (Debian container inside Termux).

Run this single command inside Termux:

```bash
curl -fsSL https://raw.githubusercontent.com/samanbeer/MCSOA/main/install.sh | bash -s -- --termux
```

- ▶️ **Start MCSOA anytime:** `~/start-mcsoa.sh`
- 🌐 **Access from any device on your Wi-Fi:** `http://<phone-ip>:3000/server`
- 🔋 **Tip:** Disable Android battery optimization for Termux (*Settings → Apps → Termux → Battery → Unrestricted*) so Android doesn't put your server to sleep.

---

#### ⚡ Option B: Rooted Android Phone (Magisk / KernelSU — Best Performance)

Runs natively inside a **Debian ARM64 chroot** with full hardware speed (no `proot` overhead), kernel wake-locks, and Wi-Fi low-latency mode — ideal for heavy Paper, Fabric, and Forge modpack servers!

Run this single command inside Termux:

```bash
curl -fsSL https://raw.githubusercontent.com/samanbeer/MCSOA/main/install.sh | bash -s -- --termux-root
```

- ▶️ **Start MCSOA anytime:** `~/start-mcsoa.sh`
- 🌐 **Access from any device on your Wi-Fi:** `http://<phone-ip>:3000/server`
- 📊 Includes automatic **Qualcomm Adreno / Mali GPU** and **CPU temperature** telemetry in the Task Manager!

---

## 🔄 Updating MCSOA

- **Android APK:** MCSOA automatically checks for **OTA updates** when you open the app and updates the core without reinstalling the APK.
- **Linux & Termux:** Simply re-run the same installation command you used originally — `install.sh` automatically detects your existing installation, pulls the latest release from GitHub, rebuilds the app, and keeps all your worlds, configs, and backups intact.

---

## 🏗️ Architecture & Tech Stack

- **Backend**: TypeScript + [Hono](https://hono.dev) + native WebSockets (runs on **Bun** with zero-config **Node.js 22** fallback)
- **Frontend**: React 19 + TypeScript + Vite + Lucide Icons + custom SVG live charts
- **Storage**: Zero external database — clean file-based metadata in `data/servers.json`, managed Java runtimes in `data/runtimes/`, and isolated server directories in `data/servers/<id>/`.

## 🔒 Security Note

By default, MCSOA binds to `0.0.0.0:3000` with login disabled for frictionless home LAN usage. If you share your network or expose the panel over a VPN/reverse proxy, open the **Access** tab in MCSOA, create an **Admin** account, and toggle **Require Login for Web Panel** ON.
