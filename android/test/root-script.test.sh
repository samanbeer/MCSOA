#!/bin/bash
# Tests assets/root.sh without a phone. Needs root on Linux. Everything happens in a mount
# namespace of its own, with the tools behaving like those of Android (toybox).
set -euo pipefail
SCRIPT="$(cd "$(dirname "$0")/.." && pwd)/app/src/main/assets/root.sh"
PACKAGE=com.mcsoa.app

if [ "${1:-}" != inside ]; then
    exec unshare -m --propagation private bash "$0" inside
fi

WORK="$(mktemp -d)"
DATA="$WORK/data/$PACKAGE"
ROOTFS="$DATA/files/rootfs"
TOOLS="$WORK/tools"
PID=""
DEV_BEFORE="$(ls -A /dev | wc -l)"

fail() { echo "FAIL: $1"; exit 1; }
pass() { echo "ok: $1"; }
leaked() { grep -F "/$PACKAGE/files/rootfs" /proc/self/mounts || true; }
finish() {
    [ -z "$PID" ] || kill -KILL "$PID" 2>/dev/null || true
    PATH="$TOOLS:$PATH" MCSOA_SH=/bin/sh sh "$SCRIPT" clean "$PACKAGE" >/dev/null 2>&1 || true
    # Never delete through something that is still mounted
    if [ -z "$(leaked)" ]; then rm -rf --one-file-system "$WORK"; fi
}
trap finish EXIT

# On Android everything is shared between namespaces
mount --make-rshared /

mkdir -p "$TOOLS" "$ROOTFS"/{bin,usr/bin,opt/mcsoa,tmp,dev}
if command -v toybox >/dev/null && [ "$(toybox | tr ' ' '\n' | grep -cxE 'mount|umount|unshare')" = 3 ]; then
    echo "Using $(toybox --version)"
    for tool in mount umount unshare; do ln -s "$(command -v toybox)" "$TOOLS/$tool"; done
else
    echo "toybox is missing, imitating it"
    # Its mount does not know --make-*, and its unshare leaves the mounts shared
    cat > "$TOOLS/mount" <<'SH'
#!/bin/sh
case "$*" in
    *--make-*) echo "mount: '/' not in fstab" >&2; exit 1 ;;
    "-t none -o rslave none /") exec /bin/mount --make-rslave / ;;
esac
exec /bin/mount "$@"
SH
    printf '#!/bin/sh\nshift\nexec /usr/bin/unshare -m --propagation unchanged "$@"\n' > "$TOOLS/unshare"
    chmod +x "$TOOLS"/*
fi

# A Linux folder with just a shell
for program in bash env sleep head ls cat; do
    path="$(readlink -f "$(command -v "$program")")"
    cp "$path" "$ROOTFS/usr/bin/$program"
    ldd "$path" | grep -oE '/[^ ]+' | while read -r library; do
        mkdir -p "$ROOTFS$(dirname "$library")"
        cp -Ln "$library" "$ROOTFS$library" 2>/dev/null || true
    done
done
cp "$ROOTFS/usr/bin/bash" "$ROOTFS/bin/bash"
cat > "$ROOTFS/opt/mcsoa/start.sh" <<'SH'
echo "$PORT $MCSOA_LOCAL_SECRET $MCSOA_MOBILE" > /result.tmp
echo quiet > /dev/null
head -c 4 /dev/urandom > /random
ls -A /dev > /devices
cat /proc/self/mounts > /mounts
echo done >> /result.tmp
cat /result.tmp > /result
# Stands for a Minecraft server
bash -c 'sleep 300; true' &
wait
SH

root_sh() { PATH="$TOOLS:$PATH" MCSOA_SH=/bin/sh MCSOA_LOCAL_SECRET=s3cret sh "$SCRIPT" "$@"; }
start() {
    rm -f "$ROOTFS/result"
    root_sh run "$ROOTFS" 3000 "$PACKAGE" > "$WORK/log" 2>&1 &
    PID=$!
    for _ in $(seq 50); do [ -s "$ROOTFS/result" ] && return; sleep 0.1; done
    cat "$WORK/log"
    fail "MCSOA did not start"
}
inside() { ls -l /proc/[0-9]*/root 2>/dev/null | grep -F "$ROOTFS" | sed -E 's|.*/proc/([0-9]+)/root.*|\1|'; }
# By number, because a deleted folder no longer shows up in the links of its processes
alive() { for pid in "$@"; do grep -sq '^State:[[:space:]]*[^ZX[:space:]]' "/proc/$pid/status" && echo "$pid"; done; true; }
running() { ls -l /proc/[0-9]*/root 2>/dev/null | grep -Fc "$ROOTFS" || true; }

# What versions up to 0.1.27 did
PATH="$TOOLS:$PATH" unshare -m sh -c '
    mount --make-rslave / 2>/dev/null || mount --make-rprivate / 2>/dev/null || true
    mount --bind "$1" "$1"
    mount --bind /dev "$1/dev"' - "$ROOTFS"
[ -n "$(leaked | grep '/rootfs/dev')" ] || fail "the old problem does not show, so this test proves nothing"
pass "the old way leaves the real /dev mounted in the app"

root_sh clean "$PACKAGE"
[ -z "$(leaked)" ] || fail "left mounted: $(leaked)"
[ -c /dev/null ] && [ "$(ls -A /dev | wc -l)" = "$DEV_BEFORE" ] || fail "the real /dev changed"
pass "cleaning removes what older versions left"

start
[ "$(cat "$ROOTFS/result")" = "3000 s3cret 1
done" ] || fail "wrong environment: $(cat "$ROOTFS/result")"
[ "$(wc -c < "$ROOTFS/random")" = 4 ] || fail "no random numbers"
[ -z "$(leaked)" ] || fail "visible outside: $(leaked)"
[ "$(wc -l < "$ROOTFS/devices")" -le 14 ] || fail "not its own /dev: $(cat "$ROOTFS/devices")"
grep -q "/proc proc" "$ROOTFS/mounts" || fail "no /proc"
pass "MCSOA runs with its own /dev and the phone sees no mounts"

root_sh clean "$PACKAGE"
wait "$PID" 2>/dev/null || true
PID=""
[ "$(running)" = 0 ] || fail "processes left after a stop"
[ -z "$(leaked)" ] || fail "mounts left after a stop"
pass "nothing is left after a stop"

start
[ -z "$(leaked)" ] || fail "not safe to delete: $(leaked)"
STARTED="$(inside)"
[ "$(echo "$STARTED" | wc -w)" -ge 3 ] || fail "expected the backend and a server, found: $STARTED"
rm -rf --one-file-system "$DATA" 2>/dev/null || true
for _ in $(seq 80); do [ -z "$(alive $STARTED)" ] && break; sleep 0.1; done
[ -z "$(alive $STARTED)" ] || fail "survived the uninstall: $(alive $STARTED)"
[ -c /dev/null ] && [ "$(ls -A /dev | wc -l)" = "$DEV_BEFORE" ] || fail "the real /dev changed"
PID=""
pass "uninstalling a running app ends it and leaves the phone alone"
