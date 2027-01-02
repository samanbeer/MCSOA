#!/system/bin/sh
# Runs MCSOA as root inside its own Linux folder, and cleans up after it.
#
#   root.sh run <rootfs> <port> <package>     the secret comes in MCSOA_LOCAL_SECRET
#   root.sh clean <package>
#
# Android deletes the data of an uninstalled app straight through mounted folders. If the real
# /dev were mounted in there, it would be deleted too and the phone would freeze until a restart.
# So the Linux folder gets a small /dev of its own, its mounts stay invisible to the rest of the
# phone, and nothing stays mounted after a stop.

SH="${MCSOA_SH:-/system/bin/sh}"
PACKAGE=""

# Folders of our Linux that are mounted, the deepest first. The same folder can show up under
# several paths, such as /data/data, /data/user/0 and /data_mirror.
mounted() {
    while read -r _ target _; do
        case "$target" in
            */"$PACKAGE"/files/rootfs | */"$PACKAGE"/files/rootfs/*) echo "$target" ;;
        esac
    done < /proc/mounts | sort -r
}

# One "ls" for all: a phone has hundreds of processes, and a program for each takes many seconds.
inside_pids() {
    ls -l /proc/[0-9]*/root 2>/dev/null | while read -r line; do
        case "$line" in
            *"-> "*/"$PACKAGE"/files/rootfs*)
                line="${line#*/proc/}"
                echo "${line%%/*}"
                ;;
        esac
    done
}

# Returns 1 when nothing runs inside. The unquoted list is meant to be split.
signal_all() {
    pids="$(inside_pids)"
    [ -n "$pids" ] || return 1
    kill "-$1" $pids 2>/dev/null || true
}

stop_processes() {
    signal_all TERM || return 0
    for _ in 1 2 3; do
        sleep 1
        signal_all 0 || return 0
    done
    signal_all KILL
    sleep 1
}

unmount_all() {
    pass=0
    while [ -n "$(mounted)" ] && [ "$pass" -lt 40 ]; do
        mounted | while read -r target; do
            umount "$target" 2>/dev/null || umount -l "$target" 2>/dev/null
        done
        pass=$((pass + 1))
    done
    if [ -n "$(mounted)" ]; then
        echo "[WARN] Some folders are still mounted. Restart the phone before you uninstall MCSOA."
        return 1
    fi
}

clean() {
    stop_processes
    unmount_all
}

# A process and everything it started, without the watcher that asks.
family() {
    read -r self _ < /proc/self/stat
    parents="$(grep '^PPid:' /proc/[0-9]*/status 2>/dev/null || true)"
    found=" $1 " before=""
    while [ "$found" != "$before" ]; do
        before="$found"
        # Alternates between "/proc/12/status:PPid:" and the number of the parent
        for word in $parents; do
            case "$word" in
                /proc/*) pid="${word#/proc/}" pid="${pid%%/*}" ;;
                *)
                    case "$found" in *" $pid "*) continue ;; esac
                    [ "$pid" != "$self" ] || continue
                    case "$found" in *" $word "*) found="$found$pid " ;; esac
                    ;;
            esac
        done
    done
}

# A process of root survives the uninstall of the app. End it when the files are gone. By then
# inside_pids finds nothing, because the kernel has forgotten the path of the deleted folder.
watch_uninstall() {
    main="$1"
    while kill -0 "$main" 2>/dev/null; do
        sleep 3
        [ -e "$ROOTFS/usr/bin/env" ] && continue
        family "$main"
        kill -KILL $found 2>/dev/null || true
        return
    done
}

make_dev() {
    mount -t tmpfs -o mode=755 tmpfs "$ROOTFS/dev"
    mknod -m 666 "$ROOTFS/dev/null" c 1 3
    mknod -m 666 "$ROOTFS/dev/zero" c 1 5
    mknod -m 666 "$ROOTFS/dev/full" c 1 7
    mknod -m 666 "$ROOTFS/dev/random" c 1 8
    mknod -m 666 "$ROOTFS/dev/urandom" c 1 9
    mknod -m 666 "$ROOTFS/dev/tty" c 5 0
    ln -s /proc/self/fd "$ROOTFS/dev/fd"
    ln -s /proc/self/fd/0 "$ROOTFS/dev/stdin"
    ln -s /proc/self/fd/1 "$ROOTFS/dev/stdout"
    ln -s /proc/self/fd/2 "$ROOTFS/dev/stderr"
    mkdir "$ROOTFS/dev/pts" "$ROOTFS/dev/shm"
    chmod 1777 "$ROOTFS/dev/shm"
    # Only needed for terminals, which the server does not use
    mount -t devpts -o newinstance,ptmxmode=0666,mode=0620 devpts "$ROOTFS/dev/pts" 2>/dev/null &&
        ln -s pts/ptmx "$ROOTFS/dev/ptmx" || true
}

inside() {
    set -e
    # Android's mount knows "-o rslave", but not the usual "--make-rslave"
    mount -t none -o rslave none / 2>/dev/null || mount --make-rslave / 2>/dev/null || true
    if [ "$ISOLATED" = 1 ] && grep -q ' shared:' /proc/self/mountinfo; then
        echo "[WARN] The mounts could not be separated from the phone."
    fi
    # Java looks the folder up in the list of mounts
    mount --bind "$ROOTFS" "$ROOTFS"
    mount -t proc proc "$ROOTFS/proc"
    mount -t sysfs sysfs "$ROOTFS/sys"
    make_dev
    watch_uninstall $$ </dev/null >/dev/null 2>&1 &
    exec chroot "$ROOTFS" /usr/bin/env -i \
        HOME=/root \
        TERM=xterm-256color \
        PORT="$PORT" \
        MCSOA_MOBILE=1 \
        MCSOA_LOCAL_SECRET="$MCSOA_LOCAL_SECRET" \
        PATH=/root/.bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
        /bin/bash /opt/mcsoa/start.sh
}

run() {
    clean || true # Older versions left the real /dev mounted
    for dir in proc sys dev tmp etc; do mkdir -p "$ROOTFS/$dir"; done
    chmod 1777 "$ROOTFS/tmp" || true
    printf 'nameserver 1.1.1.1\nnameserver 8.8.8.8\n' > "$ROOTFS/etc/resolv.conf"
    chmod +x "$ROOTFS/opt/mcsoa/start.sh" 2>/dev/null || true
    for unshare in /system/bin/unshare /vendor/bin/unshare unshare; do
        command -v "$unshare" >/dev/null 2>&1 || continue
        exec "$unshare" -m "$SH" "$0" inside "$ROOTFS" "$PORT" "$PACKAGE"
    done
    # Without it the phone sees the mounts, which the small /dev makes harmless
    ISOLATED=0
    inside
}

command="$1"
[ $# -gt 0 ] && shift
case "$command" in
    run | inside)
        ROOTFS="$1" PORT="$2" PACKAGE="$3" ISOLATED=1
        "$command"
        ;;
    clean)
        PACKAGE="$1"
        clean
        ;;
    *)
        echo "Unknown command: $command"
        exit 2
        ;;
esac
