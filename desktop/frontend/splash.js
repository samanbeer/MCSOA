// 1:1 port of Android's MinecraftSplashView ("Block Drop & XP Burst") for Windows & macOS desktop app
(function () {
  const CYCLE_MS = 1250;
  const MIN_SHOW_MS = 900;
  const STATUS_REVEAL_MS = 5000;
  const FADE_OUT_MS = 240;

  const BURST_PARTICLES = [
    { angle: -2.6, dist: 72, size: 7, color: '#4ADE80' },
    { angle: -2.0, dist: 60, size: 6, color: '#A3E635' },
    { angle: -1.1, dist: 68, size: 5.5, color: '#86EFAC' },
    { angle: -0.5, dist: 76, size: 7, color: '#22C55E' },
    { angle: 0.3, dist: 64, size: 6, color: '#BEF264' },
    { angle: 1.0, dist: 56, size: 5.5, color: '#4ADE80' },
    { angle: 2.2, dist: 62, size: 6, color: '#34D399' },
    { angle: 2.8, dist: 70, size: 5.5, color: '#A3E635' },
  ];

  let overlay = null;
  let canvas = null;
  let ctx = null;
  let rafId = null;
  let startedAt = 0;
  let dismissRequested = false;
  let fadeOutStartedAt = 0;
  let statusMessage = 'Starting MCSOA...';

  function easeOutBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function clamp01(v) {
    return Math.max(0, Math.min(1, v));
  }

  function drawQuad(x1, y1, x2, y2, x3, y3, x4, y4, color) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.lineTo(x4, y4);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function drawTopPixel(topX, topY, rightX, rightY, leftX, leftY, u, v, size, color) {
    const ux = rightX - topX;
    const uy = rightY - topY;
    const vx = leftX - topX;
    const vy = leftY - topY;
    const x1 = topX + ux * u + vx * v;
    const y1 = topY + uy * u + vy * v;
    drawQuad(
      x1, y1,
      x1 + ux * size, y1 + uy * size,
      x1 + ux * size + vx * size, y1 + uy * size + vy * size,
      x1 + vx * size, y1 + vy * size,
      color
    );
  }

  function drawSidePixel(tlX, tlY, trX, trY, brX, brY, blX, blY, u, v, du, dv, color) {
    const ux = trX - tlX;
    const uy = trY - tlY;
    const vx = blX - tlX;
    const vy = blY - tlY;
    const x1 = tlX + ux * u + vx * v;
    const y1 = tlY + uy * u + vy * v;
    drawQuad(
      x1, y1,
      x1 + ux * du, y1 + uy * du,
      x1 + ux * du + vx * dv, y1 + uy * du + vy * dv,
      x1 + vx * dv, y1 + vy * dv,
      color
    );
  }

  function drawGrassBlock(cx, cy, s) {
    const dx = s * Math.cos(Math.PI / 6);
    const dy = s * 0.5;

    const topX = cx, topY = cy - s;
    const leftX = cx - dx, leftY = cy - dy;
    const rightX = cx + dx, rightY = cy - dy;
    const midX = cx, midY = cy;
    const botLeftX = cx - dx, botLeftY = cy + dy;
    const botRightX = cx + dx, botRightY = cy + dy;
    const botX = cx, botY = cy + s;

    drawQuad(topX, topY, rightX, rightY, midX, midY, leftX, leftY, '#4ADE80');
    drawTopPixel(topX, topY, rightX, rightY, leftX, leftY, 0.22, 0.28, 0.22, '#22C55E');
    drawTopPixel(topX, topY, rightX, rightY, leftX, leftY, 0.55, 0.18, 0.20, '#86EFAC');
    drawTopPixel(topX, topY, rightX, rightY, leftX, leftY, 0.45, 0.58, 0.22, '#16A34A');

    drawQuad(leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, '#8B5A2B');
    drawSidePixel(leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, 0.18, 0.48, 0.24, 0.20, '#6E441F');
    drawSidePixel(leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, 0.58, 0.62, 0.22, 0.20, '#A46D3B');
    drawSidePixel(leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, 0.00, 0.00, 1.00, 0.24, '#22C55E');
    drawSidePixel(leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, 0.25, 0.24, 0.25, 0.12, '#22C55E');

    drawQuad(midX, midY, rightX, rightY, botRightX, botRightY, botX, botY, '#6B421E');
    drawSidePixel(midX, midY, rightX, rightY, botRightX, botRightY, botX, botY, 0.22, 0.52, 0.22, 0.18, '#543316');
    drawSidePixel(midX, midY, rightX, rightY, botRightX, botRightY, botX, botY, 0.00, 0.00, 1.00, 0.24, '#16A34A');
    drawSidePixel(midX, midY, rightX, rightY, botRightX, botRightY, botX, botY, 0.55, 0.24, 0.24, 0.10, '#16A34A');
  }

  function resize() {
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function render(now) {
    const totalElapsed = now - startedAt;
    const cycleElapsed = totalElapsed % CYCLE_MS;

    if (dismissRequested && fadeOutStartedAt === 0 && totalElapsed >= MIN_SHOW_MS) {
      fadeOutStartedAt = now;
    }

    if (fadeOutStartedAt > 0) {
      const fadeT = clamp01((now - fadeOutStartedAt) / FADE_OUT_MS);
      overlay.style.opacity = String(1 - fadeT);
      if (fadeT >= 1) {
        stopImmediately();
        return;
      }
    }

    const w = window.innerWidth;
    const h = window.innerHeight;

    // Radial dark background
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.44, 0, w * 0.5, h * 0.44, Math.max(w, h) * 0.65);
    grad.addColorStop(0, '#192228');
    grad.addColorStop(1, '#101318');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.43;
    const baseSize = Math.min(w, h) * 0.135;

    let blockY;
    let scale;
    let shadowAlpha;

    if (totalElapsed < CYCLE_MS) {
      const dropT = clamp01(cycleElapsed / 380);
      const easedDrop = easeOutBack(dropT);
      blockY = cy - (1 - easedDrop) * 95;
      scale = 0.55 + 0.45 * Math.min(1, easedDrop);
      shadowAlpha = 0.37 * dropT;
    } else {
      const hopT = clamp01(cycleElapsed / CYCLE_MS);
      const hop = hopT < 0.35 ? Math.sin((hopT / 0.35) * Math.PI) * 20 : 0;
      blockY = cy - hop;
      scale = 1 - hop / 180;
      shadowAlpha = Math.max(0.18, 0.37 - hop * 0.006);
    }

    const s = baseSize * scale;

    // Ground shadow
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy + baseSize * 1.38, s * 1.05, s * 0.30, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(0, 0, 0, ${shadowAlpha})`;
    ctx.fill();
    ctx.restore();

    // XP Burst particles
    if (cycleElapsed > 260 && cycleElapsed < 820) {
      const pT = clamp01((cycleElapsed - 260) / 560);
      const pE = easeOutCubic(pT);
      const pAlpha = 1 - pT;
      ctx.save();
      ctx.globalAlpha = pAlpha;
      for (const p of BURST_PARTICLES) {
        const dist = p.dist * pE;
        const px = cx + Math.cos(p.angle) * dist;
        const py = cy + Math.sin(p.angle) * dist - pT * 16;
        const half = p.size * 0.5;
        ctx.fillStyle = p.color;
        ctx.fillRect(px - half, py - half, p.size, p.size);
      }
      ctx.restore();
    }

    drawGrassBlock(cx, blockY, s);

    // Title & subtitle reveal
    const textT = clamp01((totalElapsed - 260) / 300);
    const textE = easeOutCubic(textT);
    const titleY = cy + baseSize * 2.25 - (1 - textE) * 12;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.globalAlpha = textE;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif';
    ctx.fillText('MCSOA', cx, titleY);

    ctx.fillStyle = '#9BA1A6';
    ctx.font = '500 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif';
    ctx.fillText('Minecraft Server On Anything', cx, titleY + 22);

    if (totalElapsed >= STATUS_REVEAL_MS) {
      const stT = clamp01((totalElapsed - STATUS_REVEAL_MS) / 350);
      ctx.globalAlpha = stT * 0.92;
      ctx.fillStyle = '#4ADE80';
      ctx.font = '700 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif';
      ctx.fillText(statusMessage, cx, titleY + 52);
    }
    ctx.restore();

    rafId = window.requestAnimationFrame(render);
  }

  function stopImmediately() {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    dismissRequested = false;
    fadeOutStartedAt = 0;
    if (overlay) {
      overlay.classList.add('hidden');
      overlay.style.opacity = '1';
    }
  }

  function ensureElements() {
    if (overlay) return true;
    overlay = document.getElementById('mcSplashOverlay');
    canvas = document.getElementById('mcSplashCanvas');
    if (!overlay || !canvas) return false;
    ctx = canvas.getContext('2d');
    window.addEventListener('resize', resize, { passive: true });
    return Boolean(ctx);
  }

  window.McsoaSplash = {
    startLoadingLoop(initialStatus = 'Starting MCSOA...') {
      if (!ensureElements()) return;
      statusMessage = initialStatus;
      dismissRequested = false;
      fadeOutStartedAt = 0;
      overlay.style.opacity = '1';
      overlay.classList.remove('hidden');
      resize();
      if (!rafId) {
        startedAt = performance.now();
        rafId = window.requestAnimationFrame(render);
      }
    },
    updateStatus(msg) {
      if (msg) statusMessage = msg;
    },
    finishAndDismiss() {
      if (!overlay || overlay.classList.contains('hidden')) return;
      dismissRequested = true;
      if (!rafId) stopImmediately();
    },
    hideImmediately: stopImmediately,
  };
})();
