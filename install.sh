#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${MCSOA_REPO:-https://github.com/samanbeer/MCSOA.git}"
MODE=""

for arg in "$@"; do
  case "$arg" in
    --linux) MODE="linux" ;;
    --termux) MODE="termux" ;;
    --termux-root) MODE="termux-root" ;;
    --help|-h)
      echo "MCSOA (Minecraft Server On Anything) Interactive Installer & Updater"
      echo "Usage: curl -fsSL https://raw.githubusercontent.com/samanbeer/MCSOA/main/install.sh | bash [-s -- --linux|--termux|--termux-root]"
      exit 0
      ;;
  esac
done

GREEN='\033[0;32m'
CYAN='\033[0;36m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
BOLD='\033[1m'
NC='\033[0m'

info()  { echo -e "${CYAN}[MCSOA]${NC} $*"; }
ok()    { echo -e "${GREEN}[MCSOA]${NC} $*"; }
warn()  { echo -e "${YELLOW}[MCSOA]${NC} $*"; }
err()   { echo -e "${RED}[MCSOA]${NC} $*" >&2; }

prompt() {
  local question="$1"
  local default_val="$2"
  local reply=""
  if [ -t 0 ]; then
    read -r -p "$question [$default_val]: " reply || true
  elif [ -r /dev/tty ]; then
    read -r -p "$question [$default_val]: " reply </dev/tty || true
  fi
  echo "${reply:-$default_val}"
}

echo -e "${GREEN}${BOLD}"
echo "  __  __  ____ ____   ___    _    "
echo " |  \/  |/ ___/ ___| / _ \  / \   "
echo " | |\/| | |   \___ \| | | |/ _ \  "
echo " | |  | | |___ ___) | |_| / ___ \ "
echo " |_|  |_|\____|____/ \___/_/   \_\\"
echo -e "${NC}${BOLD}  Minecraft Server On Anything — Installer & Updater${NC}\n"

# Auto-detect environment if no flag provided
if [ -z "$MODE" ]; then
  if [ -n "${TERMUX_VERSION:-}" ] || [ -d "/data/data/com.termux" ]; then
    if command -v su >/dev/null 2>&1 && su -c "id" >/dev/null 2>&1; then
      info "Detected Termux on a ROOTED Android device."
      ans=$(prompt "Install using Rooted Chroot (1) or Non-Rooted proot-distro (2)?" "1")
      if [ "$ans" = "1" ]; then MODE="termux-root"; else MODE="termux"; fi
    else
      info "Detected Termux on a Non-Rooted Android device."
      MODE="termux"
    fi
  else
    MODE="linux"
  fi
fi

ensure_bun_or_node() {
  export PATH="$HOME/.bun/bin:$PATH"
  if ! command -v bun >/dev/null 2>&1; then
    info "Installing Bun runtime..."
    curl -fsSL https://bun.sh/install | bash || warn "Bun install failed, will fall back to Node.js"
    export PATH="$HOME/.bun/bin:$PATH"
  fi
  if ! command -v bun >/dev/null 2>&1 && ! command -v node >/dev/null 2>&1; then
    err "Neither Bun nor Node.js could be installed. Please install Node.js 20+ or Bun and retry."
    exit 1
  fi
}

install_or_update_repo() {
  local target_dir="$1"
  if [ -d "$target_dir/.git" ]; then
    info "Existing MCSOA installation found in $target_dir — updating (preserving data/)..."
    git -C "$target_dir" fetch --all --prune
    git -C "$target_dir" pull --ff-only
  else
    info "Cloning MCSOA into $target_dir..."
    mkdir -p "$(dirname "$target_dir")"
    git clone --depth 1 "$REPO_URL" "$target_dir"
  fi

  cd "$target_dir"
  export PATH="$HOME/.bun/bin:$PATH"

  if command -v bun >/dev/null 2>&1 && bun --version >/dev/null 2>&1; then
    info "Installing dependencies & building with Bun ($(bun --version))..."
    (cd backend && bun install && bun run build)
    (cd frontend && bun install && bun run build)
  else
    info "Installing dependencies & building with npm ($(node -v))..."
    npm --prefix backend install
    npm --prefix backend run build
    npm --prefix frontend install
    npm --prefix frontend run build
  fi

  chmod +x "$target_dir/start.sh"
}

# ==============================================================================
# MODE 1: LINUX PC / SERVER / RASPBERRY PI
# ==============================================================================
if [ "$MODE" = "linux" ]; then
  INSTALL_DIR=$(prompt "Installation directory" "${MCSOA_DIR:-$HOME/mcsoa}")
  PORT_NUM=$(prompt "Web panel port" "${PORT:-3000}")

  # Install base packages if missing
  for pkg in git curl unzip tar; do
    if ! command -v "$pkg" >/dev/null 2>&1; then
      warn "Missing '$pkg'. Attempting to install via system package manager..."
      if command -v apt-get >/dev/null 2>&1; then
        sudo apt-get update -qq && sudo apt-get install -y -qq git curl unzip tar
      elif command -v dnf >/dev/null 2>&1; then
        sudo dnf install -y git curl unzip tar
      elif command -v pacman >/dev/null 2>&1; then
        sudo pacman -Sy --noconfirm git curl unzip tar
      elif command -v apk >/dev/null 2>&1; then
        sudo apk add git curl unzip tar bash
      fi
      break
    fi
  done

  ensure_bun_or_node
  install_or_update_repo "$INSTALL_DIR"

  # Offer systemd service setup on systemd-based Linux
  if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
    setup_svc=$(prompt "Install & enable systemd background service (auto-start on boot)? (y/n)" "y")
    if [[ "$setup_svc" =~ ^[Yy]$ ]]; then
      SERVICE_FILE="/etc/systemd/system/mcsoa.service"
      info "Creating $SERVICE_FILE..."
      sudo tee "$SERVICE_FILE" >/dev/null <<EOF
[Unit]
Description=MCSOA — Minecraft Server On Anything
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$USER
WorkingDirectory=$INSTALL_DIR
Environment=PORT=$PORT_NUM
Environment=PATH=$HOME/.bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
ExecStart=/usr/bin/env bash $INSTALL_DIR/start.sh
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
      sudo systemctl daemon-reload
      sudo systemctl enable --now mcsoa
      ok "MCSOA systemd service is enabled and running!"
    fi
  fi

  LAN_IP=$(hostname -I 2>/dev/null | awk '{print $1}' || echo "localhost")
  echo ""
  ok "MCSOA is ready!"
  echo -e "  ${BOLD}Start manually:${NC} PORT=$PORT_NUM $INSTALL_DIR/start.sh"
  echo -e "  ${BOLD}Open in browser:${NC} http://${LAN_IP}:${PORT_NUM}/server"
  echo -e "  ${BOLD}Setup code (first visit from another device):${NC} cat $INSTALL_DIR/data/setup-code.txt"
  exit 0
fi

# ==============================================================================
# MODE 2: ANDROID TERMUX (NON-ROOTED — proot-distro Debian)
# ==============================================================================
if [ "$MODE" = "termux" ]; then
  PORT_NUM=$(prompt "Web panel port" "${PORT:-3000}")

  info "Updating Termux packages and installing proot-distro..."
  pkg update -y && pkg install -y proot-distro git curl

  if ! proot-distro list 2>/dev/null | grep -qE "debian.*installed"; then
    info "Installing Debian inside Termux (proot-distro)..."
    proot-distro install debian
  fi

  info "Installing/Updating MCSOA inside Debian (proot)..."
  proot-distro login debian -- bash -lc "
    set -euo pipefail
    apt-get update -qq && apt-get install -y -qq git curl unzip tar ca-certificates openjdk-21-jre-headless || apt-get install -y -qq git curl unzip tar ca-certificates
    export PATH=\"\$HOME/.bun/bin:\$PATH\"
    if ! command -v bun >/dev/null 2>&1; then
      curl -fsSL https://bun.sh/install | bash || apt-get install -y -qq nodejs npm
      export PATH=\"\$HOME/.bun/bin:\$PATH\"
    fi
    if [ -d /opt/mcsoa/.git ]; then
      git -C /opt/mcsoa pull --ff-only
    else
      git clone --depth 1 '$REPO_URL' /opt/mcsoa
    fi
    cd /opt/mcsoa
    if command -v bun >/dev/null 2>&1; then
      (cd backend && bun install && bun run build)
      (cd frontend && bun install && bun run build)
    else
      npm --prefix backend install && npm --prefix backend run build
      npm --prefix frontend install && npm --prefix frontend run build
    fi
    chmod +x /opt/mcsoa/start.sh
  "

  cat > "$HOME/start-mcsoa.sh" <<EOF
#!/data/data/com.termux/files/usr/bin/bash
termux-wake-lock
exec proot-distro login debian -- env PORT=$PORT_NUM PATH=/root/.bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin /bin/bash /opt/mcsoa/start.sh
EOF
  chmod +x "$HOME/start-mcsoa.sh"

  echo ""
  ok "MCSOA installed in Termux (Non-Rooted)!"
  echo -e "  ${BOLD}Start MCSOA:${NC} ~/start-mcsoa.sh"
  echo -e "  ${BOLD}Then open:${NC}  http://<phone-wifi-ip>:${PORT_NUM}/server"
  exit 0
fi

# ==============================================================================
# MODE 3: ANDROID TERMUX (ROOTED — Native Debian Chroot)
# ==============================================================================
if [ "$MODE" = "termux-root" ]; then
  DEBIAN_DIR=$(prompt "Debian chroot path" "${DEBIAN:-/data/local/tmp/debian}")
  PORT_NUM=$(prompt "Web panel port" "${PORT:-3000}")

  if [ ! -d "$DEBIAN_DIR/usr" ]; then
    err "Debian chroot not found at $DEBIAN_DIR."
    err "Create a Debian ARM64 rootfs first (e.g. via debootstrap or proot-distro) or run with --termux for automatic non-root setup."
    exit 1
  fi

  info "Mounting chroot filesystems and installing/updating MCSOA..."
  su -c "
    mountpoint -q '$DEBIAN_DIR/proc' || mount -t proc proc '$DEBIAN_DIR/proc'
    mountpoint -q '$DEBIAN_DIR/sys'  || mount -t sysfs sysfs '$DEBIAN_DIR/sys'
    mountpoint -q '$DEBIAN_DIR/dev'  || mount --bind /dev '$DEBIAN_DIR/dev'
    mountpoint -q '$DEBIAN_DIR/dev/pts' || mount --bind /dev/pts '$DEBIAN_DIR/dev/pts'
    chroot '$DEBIAN_DIR' /usr/bin/env -i HOME=/root PATH=/root/.bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin /bin/bash -lc '
      set -euo pipefail
      apt-get update -qq && apt-get install -y -qq git curl unzip tar ca-certificates
      if ! command -v bun >/dev/null 2>&1; then
        curl -fsSL https://bun.sh/install | bash || apt-get install -y -qq nodejs npm
      fi
      export PATH=/root/.bun/bin:\$PATH
      if [ -d /opt/mcsoa/.git ]; then
        git -C /opt/mcsoa pull --ff-only
      else
        git clone --depth 1 \"$REPO_URL\" /opt/mcsoa
      fi
      cd /opt/mcsoa
      if command -v bun >/dev/null 2>&1; then
        (cd backend && bun install && bun run build)
        (cd frontend && bun install && bun run build)
      else
        npm --prefix backend install && npm --prefix backend run build
        npm --prefix frontend install && npm --prefix frontend run build
      fi
      chmod +x /opt/mcsoa/start.sh
    '
  "

  cat > "$HOME/start-mcsoa.sh" <<EOF
#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
DEBIAN="$DEBIAN_DIR"
PORT="$PORT_NUM"
command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock || true
su -c "dumpsys deviceidle disable" >/dev/null 2>&1 || true
su -c "dumpsys deviceidle whitelist +com.termux" >/dev/null 2>&1 || true
su -c "echo mcsoa > /sys/power/wake_lock" 2>/dev/null || true
su -c "settings put global wifi_sleep_policy 2" >/dev/null 2>&1 || true
su -c "cmd wifi force-low-latency-mode enabled" >/dev/null 2>&1 || true
su -c "
  mountpoint -q \$DEBIAN || mount --bind \$DEBIAN \$DEBIAN
  mountpoint -q \$DEBIAN/proc || mount -t proc proc \$DEBIAN/proc
  mountpoint -q \$DEBIAN/sys  || mount -t sysfs sysfs \$DEBIAN/sys
  mountpoint -q \$DEBIAN/dev  || mount --bind /dev \$DEBIAN/dev
  mountpoint -q \$DEBIAN/dev/pts || mount --bind /dev/pts \$DEBIAN/dev/pts
  chroot \$DEBIAN /usr/bin/env -i HOME=/root TERM=xterm-256color PORT=\$PORT PATH=/root/.bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin /bin/bash /opt/mcsoa/start.sh
"
EOF
  chmod +x "$HOME/start-mcsoa.sh"

  echo ""
  ok "MCSOA installed in Rooted Android Chroot!"
  echo -e "  ${BOLD}Start MCSOA:${NC} ~/start-mcsoa.sh"
  echo -e "  ${BOLD}Then open:${NC}  http://<phone-wifi-ip>:${PORT_NUM}/server"
fi
