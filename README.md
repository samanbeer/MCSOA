# MCSOA — Minecraft Server On Anything

Cross-Linux & Android (Termux / Debian chroot) self-hosted Minecraft server manager with a web UI inspired by **exaroton.com**.

## Features (v1)
- **Multi-server management**: Create, configure, start, stop, restart, and delete local Minecraft servers.
- **Software & Version installer**: Official **Vanilla** (Mojang), **Paper** (PaperMC), and **Fabric** with live download progress.
- **Automatic Java management**: Uses compatible system Java when available, or automatically downloads Adoptium Temurin JRE (`x64` / `aarch64`) per Minecraft version.
- **Exaroton-style Options**: Interactive editor for `server.properties`, RAM allocation (`-Xmx`), server port, and custom JVM flags.
- **Live Console & Logs**: Real-time WebSocket console with command history + `latest.log` and archived `.log.gz` viewer.
- **Single-process Bun / Node.js server**: Runs on any Linux (`x64` / `arm64`), Termux, or Android root Debian chroot.

## Quick Start

```bash
npm run install:all
npm run build
./start.sh
```

Then open `http://<your-ip>:3000` in your browser.
