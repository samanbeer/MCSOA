$ErrorActionPreference = 'Stop'

Write-Host "[1/5] Generating PWA PNG icons (192x192, 512x512)..."
python -c "
import struct, zlib, math
def make_png(size, path):
    rows = []
    cx = cy = size / 2.0
    r_outer = size * 0.34
    r_inner = size * 0.08
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            d = math.hypot(x - cx, y - cy)
            if d <= r_outer:
                if d <= r_inner or (abs(d - size * 0.21) < size * 0.032):
                    row.extend((11, 20, 13, 255))
                else:
                    row.extend((38, 184, 50, 255))
            else:
                row.extend((17, 19, 23, 255))
        rows.append(bytes(row))
    raw = b''.join(rows)
    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)
    ihdr = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(png)
make_png(192, 'frontend/public/icon-192.png')
make_png(512, 'frontend/public/icon-512.png')
"

Write-Host "[2/5] Building backend & frontend..."
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[3/5] Gracefully stopping any running Minecraft servers..."
try {
  $srvs = (Invoke-RestMethod 'http://192.168.0.30:3000/api/servers' -TimeoutSec 3).servers
  foreach ($s in $srvs) {
    if ($s.status -eq 'online' -or $s.status -eq 'starting') {
      Invoke-RestMethod -Method Post -Uri "http://192.168.0.30:3000/api/servers/$($s.id)/stop" | Out-Null
      for ($i = 0; $i -lt 25; $i++) {
        Start-Sleep -Seconds 1
        $cur = (Invoke-RestMethod "http://192.168.0.30:3000/api/servers/$($s.id)").server.status
        if ($cur -eq 'offline') { break }
      }
    }
  }
} catch {}

Write-Host "[4/5] Deploying to Android Debian chroot via ADB..."
$tmpTar = Join-Path $env:TEMP 'mc_deploy.tar.gz'
tar -czf $tmpTar backend/dist backend/src frontend/dist
adb push $tmpTar /data/local/tmp/mc_deploy.tar.gz
Remove-Item $tmpTar -Force
adb shell 'su -c "
tar -xzf /data/local/tmp/mc_deploy.tar.gz -C /data/local/tmp/debian/opt/mc_anything && rm -f /data/local/tmp/mc_deploy.tar.gz
DEBIAN=/data/local/tmp/debian
mountpoint -q \$DEBIAN || mount --bind \$DEBIAN \$DEBIAN
mountpoint -q \$DEBIAN/proc || mount -t proc proc \$DEBIAN/proc
mountpoint -q \$DEBIAN/sys || mount -t sysfs sysfs \$DEBIAN/sys
mountpoint -q \$DEBIAN/dev || mount --bind /dev \$DEBIAN/dev
mountpoint -q \$DEBIAN/dev/pts || mount --bind /dev/pts \$DEBIAN/dev/pts
chroot \$DEBIAN /usr/bin/env -i HOME=/root PORT=3000 PATH=/root/.bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin /bin/bash -c \"
  pkill -9 -x bun 2>/dev/null || true
  sleep 1
  nohup /opt/mc_anything/start.sh </dev/null >/opt/mc_anything/app.log 2>&1 &
  sleep 2
  cat /opt/mc_anything/app.log
\"
"'

Write-Host "[5/5] Done! Open http://192.168.0.30:3000/server"
