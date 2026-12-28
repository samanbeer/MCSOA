// Interactive 3D Minecraft Grass Block + XP Orb Burst in the Hero stage
(function initMinecraftHeroStage() {
  const canvas = document.getElementById('mc-hero-canvas');
  const xpFill = document.getElementById('mc-xp-fill');
  const xpLvl = document.getElementById('mc-xp-level');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let width = 320;
  let height = 220;
  let dpr = 1;
  let rafId = null;

  let hoverX = 0;
  let hoverY = 0;
  let targetHoverX = 0;
  let targetHoverY = 0;

  let bounceVel = 0;
  let bounceOffset = 0;
  let xpCount = 0;
  let xpLevel = 20;
  const particles = [];

  const ORB_COLORS = ['#4ADE80', '#A3E635', '#86EFAC', '#22C55E', '#BEF264', '#34D399'];

  function spawnXpBurst(cx, cy, count = 14) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 1.6 + Math.random() * 2.8;
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.6,
        size: 4 + Math.random() * 4.5,
        life: 1,
        decay: 0.02 + Math.random() * 0.015,
        color: ORB_COLORS[i % ORB_COLORS.length],
      });
    }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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
    const ux = rightX - topX, uy = rightY - topY;
    const vx = leftX - topX, vy = leftY - topY;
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
    const ux = trX - tlX, uy = trY - tlY;
    const vx = blX - tlX, vy = blY - tlY;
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

  function drawGrassBlock(cx, cy, s, tiltX, tiltY) {
    const dx = s * Math.cos(Math.PI / 6) * (1 - Math.abs(tiltX) * 0.08);
    const dy = s * (0.5 + tiltY * 0.06);

    const topX = cx + tiltX * 6, topY = cy - s;
    const leftX = cx - dx, leftY = cy - dy;
    const rightX = cx + dx, rightY = cy - dy;
    const midX = cx - tiltX * 3, midY = cy;
    const botLeftX = cx - dx, botLeftY = cy + dy;
    const botRightX = cx + dx, botRightY = cy + dy;
    const botX = cx - tiltX * 3, botY = cy + s;

    // Top grass
    drawQuad(topX, topY, rightX, rightY, midX, midY, leftX, leftY, '#4ADE80');
    drawTopPixel(topX, topY, rightX, rightY, leftX, leftY, 0.22, 0.28, 0.22, '#22C55E');
    drawTopPixel(topX, topY, rightX, rightY, leftX, leftY, 0.55, 0.18, 0.20, '#86EFAC');
    drawTopPixel(topX, topY, rightX, rightY, leftX, leftY, 0.45, 0.58, 0.22, '#16A34A');

    // Left dirt + grass overhang
    drawQuad(leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, '#8B5A2B');
    drawSidePixel(leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, 0.18, 0.48, 0.24, 0.20, '#6E441F');
    drawSidePixel(leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, 0.58, 0.62, 0.22, 0.20, '#A46D3B');
    drawSidePixel(leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, 0.00, 0.00, 1.00, 0.24, '#22C55E');
    drawSidePixel(leftX, leftY, midX, midY, botX, botY, botLeftX, botLeftY, 0.25, 0.24, 0.25, 0.12, '#22C55E');

    // Right shaded dirt + grass overhang
    drawQuad(midX, midY, rightX, rightY, botRightX, botRightY, botX, botY, '#6B421E');
    drawSidePixel(midX, midY, rightX, rightY, botRightX, botRightY, botX, botY, 0.22, 0.52, 0.22, 0.18, '#543316');
    drawSidePixel(midX, midY, rightX, rightY, botRightX, botRightY, botX, botY, 0.00, 0.00, 1.00, 0.24, '#16A34A');
    drawSidePixel(midX, midY, rightX, rightY, botRightX, botRightY, botX, botY, 0.55, 0.24, 0.24, 0.10, '#16A34A');
  }

  function render(now) {
    if (document.hidden) {
      rafId = null;
      return;
    }

    ctx.clearRect(0, 0, width, height);

    // Smooth hover & bounce spring
    hoverX += (targetHoverX - hoverX) * 0.1;
    hoverY += (targetHoverY - hoverY) * 0.1;
    bounceOffset += bounceVel;
    bounceVel += (0 - bounceOffset) * 0.18;
    bounceVel *= 0.78;

    const floatY = Math.sin(now * 0.0024) * 6;
    const cx = width * 0.5;
    const baseCy = height * 0.48;
    const cy = baseCy + floatY + bounceOffset;
    const s = Math.min(width, height) * 0.27;

    // Ground shadow scales inversely with height
    const lift = Math.max(-20, Math.min(20, -(floatY + bounceOffset)));
    const shadowScale = 1 - lift * 0.009;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, baseCy + s * 1.24, s * 1.05 * shadowScale, s * 0.26 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.fill();
    ctx.restore();

    // Update & draw pixel XP burst particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.08;
      p.life -= p.decay;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = p.life;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      ctx.restore();
    }

    drawGrassBlock(cx, cy, s, hoverX, hoverY);

    rafId = window.requestAnimationFrame(render);
  }

  function triggerBounce() {
    bounceVel = -7.5;
    spawnXpBurst(width * 0.5, height * 0.46, 14);
    xpCount = (xpCount + 25) % 100;
    if (xpCount === 0) xpLevel += 1;
    if (xpFill) xpFill.style.width = `${xpCount || 100}%`;
    if (xpLvl) xpLvl.textContent = String(xpLevel);
  }

  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    targetHoverX = ((e.clientX - r.left) / r.width - 0.5) * 2;
    targetHoverY = ((e.clientY - r.top) / r.height - 0.5) * 2;
  });

  canvas.addEventListener('pointerleave', () => {
    targetHoverX = 0;
    targetHoverY = 0;
  });

  canvas.addEventListener('click', triggerBounce);

  resize();
  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !rafId) {
      rafId = window.requestAnimationFrame(render);
    }
  });

  // Initial welcome XP pop
  setTimeout(() => spawnXpBurst(width * 0.5, height * 0.46, 10), 450);
  rafId = window.requestAnimationFrame(render);
})();
