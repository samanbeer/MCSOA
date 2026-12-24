<div align="center">

<img src="frontend/public/icon.svg" width="92" height="92" alt="MCSOA Logo" />

# MCSOA — Minecraft Server On Anything

**Host your own Minecraft servers for free — on an Android phone, iPhone/iPad, Linux PC, or Raspberry Pi.**  
Clean Exaroton-style panel, free global tunnel, and 1-click Java + Bedrock crossplay.

[![Download APK](https://img.shields.io/badge/Android-Download%20APK-26b832?style=for-the-badge&logo=android&logoColor=white)](https://github.com/samanbeer/MCSOA/releases)
[![Download iOS](https://img.shields.io/badge/iPhone%20%2F%20iPad-AltStore%20%7C%20TrollStore-1c1e21?style=for-the-badge&logo=apple&logoColor=white)](#installation)
[![Platforms](https://img.shields.io/badge/Platforms-Android%20%7C%20iPhone%20%7C%20Linux%20%7C%20Raspberry%20Pi-1c1e21?style=for-the-badge)](#installation)
[![Minecraft](https://img.shields.io/badge/Minecraft-Java%20%2B%20Bedrock%20Crossplay-198a22?style=for-the-badge)](https://www.minecraft.net)

</div>

---

## ✨ What is MCSOA?

**MCSOA** (*Minecraft Server On Anything*) lets you run your own Minecraft servers on hardware you already own — an Android phone, an iPhone or iPad, a Linux PC, or a Raspberry Pi — with a clean web dashboard inspired by **exaroton.com**.

No monthly fees, no port forwarding, and no complicated setup.

---

## 📸 Screenshots

| 🖥️ Server Dashboard | 📊 Task Manager (Live CPU/RAM/TPS) |
| :---: | :---: |
| ![MCSOA Server Dashboard](docs/screenshots/dashboard.png) | ![MCSOA Task Manager](docs/screenshots/taskmanager.png) |

| 🧩 Software & Modpacks | 📦 Plugins & Mods Manager |
| :---: | :---: |
| ![MCSOA Software & Modpacks](docs/screenshots/software.png) | ![MCSOA Content Manager](docs/screenshots/content.png) |

---

## 🚀 Key Features

- 🌍 **Play From Anywhere — Free Built-In Tunnel**
  - Share a public server address with friends anywhere in the world — **no router port forwarding**, no VPNs, and no paid tunneling services. Works for both **Java** and **Bedrock**.
- 🎮 **1-Click Java & Bedrock Crossplay**
  - Let **PC (Java)** and **Phone / Console / Windows (Bedrock)** players join the exact same server with a single toggle.
- 🧩 **Vanilla, Paper, Fabric, Forge & Auto-Setup Modpacks**
  - Switch server versions in seconds or install modpacks directly from **Modrinth**, **CurseForge**, or your own `.zip` / `.mrpack` file — MCSOA sets up the matching loader and Minecraft version automatically.
- ☕ **Automatic Java & Crash Protection**
  - Automatically downloads the right Java version for any Minecraft release, disables client-only mods that would crash the server, and offers 1-click crash fixes right on the Dashboard.
- 📦 **Easy Plugin & Mod Manager**
  - Search and install plugins/mods from **Modrinth** and **CurseForge**, upload your own `.jar` files, or toggle them on and off without deleting them.
- 📊 **Live Performance Monitor**
  - Watch live CPU, RAM, disk, temperature, and Minecraft **TPS** graphs in the built-in Task Manager.
- 🛠️ **Everything You Need to Run a Server**
  - Live console, logs, player management (Whitelist, OPs, Bans), world upload/download/reset, built-in file editor, 1-click backups, fast chunk loading optimization, and optional password protection.

---

## 📥 Installation

### 📱 1. Android Phone — Universal APK (Recommended)

1. Download **`mcsoa-universal.apk`** from **[GitHub Releases](https://github.com/samanbeer/MCSOA/releases)**.
2. Install and open **MCSOA** — one tap completes the setup automatically.
   - Works on **any Android phone** (no root required; optional root mode available for maximum speed).
   - Keeps your Minecraft server running smoothly in the background even when you close the app.
   - Automatically checks for updates so you don't have to reinstall the APK.

---

### 🍎 2. iPhone & iPad — AltStore / SideStore / TrollStore (Beta)

- **AltStore / SideStore (iOS 15+):** Tap **Add to AltStore** or **Add to SideStore** on our landing page (or add `altstore-source.json` in *Sources → +*) and install **MCSOA**. Optional 1-tap JIT via **StikDebug** gives full speed.
- **TrollStore (iOS 14–17.0, Best Performance):** Download **`mcsoa-trollstore.tipa`** from **[GitHub Releases](https://github.com/samanbeer/MCSOA/releases)** and open it in TrollStore for native JIT, higher RAM limits, and 1-tap in-app updates.
- Core updates (new Minecraft versions, modpack fixes, UI) arrive automatically **OTA** inside the app without re-signing.

---

### 🐧 3. Linux PC / VPS / Raspberry Pi

Run this single command in your terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/samanbeer/MCSOA/main/install.sh | bash -s -- --linux
```

Once finished, open `http://<your-ip>:3000/server` in your browser.

---

### 💻 4. Android via Termux (Optional)

<details>
<summary>Prefer installing from the terminal? Click to expand Termux instructions</summary>

1. Install **Termux** from **[F-Droid](https://f-droid.org/en/packages/com.termux/)** or **[GitHub Releases](https://github.com/termux/termux-app/releases)** *(do not use the Google Play Store version)*.
2. Install `curl`:
   ```bash
   pkg update -y && pkg install -y curl
   ```
3. Run the installer:
   - **Standard Android (No Root):**
     ```bash
     curl -fsSL https://raw.githubusercontent.com/samanbeer/MCSOA/main/install.sh | bash -s -- --termux
     ```
   - **Rooted Android (Best Speed):**
     ```bash
     curl -fsSL https://raw.githubusercontent.com/samanbeer/MCSOA/main/install.sh | bash -s -- --termux-root
     ```
4. Start anytime with `~/start-mcsoa.sh` and open `http://<phone-ip>:3000/server`.

</details>

---

## 🔄 Updating

- **Android APK:** Updates automatically inside the app.
- **Linux & Termux:** Re-run the same install command — your worlds, configs, and backups are always preserved.

> 💡 **Tip:** If you share your Wi-Fi or expose the web panel externally, you can enable login protection in the **Access** tab.
