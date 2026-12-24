#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

DEBIAN="${DEBIAN:-/data/local/tmp/debian}"
APP_DIR="${APP_DIR:-/opt/mc_anything}"
PORT="${PORT:-3000}"

# Keep Android CPU and Wi-Fi awake while hosting Minecraft
command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock || true
su -c "dumpsys deviceidle disable" >/dev/null 2>&1 || true
su -c "dumpsys deviceidle whitelist +com.termux" >/dev/null 2>&1 || true
su -c "echo mc_anything > /sys/power/wake_lock" 2>/dev/null || true
su -c "settings put global wifi_sleep_policy 2" >/dev/null 2>&1 || true
su -c "cmd wifi force-low-latency-mode enabled" >/dev/null 2>&1 || true

su -c "
mountpoint -q $DEBIAN || mount --bind $DEBIAN $DEBIAN
mountpoint -q $DEBIAN/proc || mount -t proc proc $DEBIAN/proc
mountpoint -q $DEBIAN/sys || mount -t sysfs sysfs $DEBIAN/sys
mountpoint -q $DEBIAN/dev || mount --bind /dev $DEBIAN/dev
mountpoint -q $DEBIAN/dev/pts || mount --bind /dev/pts $DEBIAN/dev/pts
chroot $DEBIAN /usr/bin/env -i \
  HOME=/root \
  TERM=xterm-256color \
  PORT=$PORT \
  PATH=/root/.bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  /bin/bash $APP_DIR/start.sh
"
