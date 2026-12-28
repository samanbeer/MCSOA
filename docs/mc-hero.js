// Floating Frameless 3D Minecraft Guide (skinview3d / Three.js)
// Follows scroll across sections, walks while scrolling, tracks cursor with head,
// and speaks context-aware lines for whichever section is currently on screen.
(function initMinecraftCompanion() {
  const companion = document.getElementById('mc-companion');
  const canvas = document.getElementById('mc-hero-canvas');
  const viewport = document.getElementById('mc-character-viewport');
  const bubble = document.getElementById('mc-greeting-bubble');
  const hideBtn = document.getElementById('mc-companion-hide');
  const showBtn = document.getElementById('mc-companion-show');
  const groundShadow = viewport ? viewport.querySelector('.mc-ground-shadow') : null;
  if (!companion || !canvas || !viewport) return;

  if (typeof window.skinview3d === 'undefined') {
    companion.hidden = true;
    return;
  }

  // Context-aware commentary tied to each section on the page
  const SECTIONS = [
    {
      id: 'top',
      yBias: -28,
      turnYaw: -0.18,
      lines: [
        'Hey! Ready to host Minecraft?',
        'Turn any phone or PC into a server!',
      ],
    },
    {
      id: 'demo',
      yBias: -14,
      turnYaw: -0.22,
      lines: [
        'Watch the 28s setup tour!',
        'From download to online in 1 min!',
      ],
    },
    {
      id: 'compare',
      yBias: -36,
      turnYaw: -0.25,
      lines: [
        '$0 forever. Zero ads, zero queues!',
        'Full ownership — 100% open-source!',
      ],
    },
    {
      id: 'tour',
      yBias: -18,
      turnYaw: -0.2,
      lines: [
        'Click any tab to inspect the panel!',
        'Live 20.0 TPS stats & crash guard!',
      ],
    },
    {
      id: 'features',
      yBias: -42,
      turnYaw: -0.24,
      lines: [
        'Free *.mcsoa.party IP — no port forwarding!',
        '1-click Java + Bedrock crossplay!',
      ],
    },
    {
      id: 'install',
      yBias: -20,
      turnYaw: -0.2,
      lines: [
        'Pick your device to install now!',
        'Android, Windows, Mac, Linux or Pi!',
      ],
    },
    {
      id: 'faq',
      yBias: -10,
      turnYaw: -0.15,
      lines: [
        'No root needed on Android!',
        'Got questions? Answers right here!',
      ],
    },
  ];

  let activeSectionIdx = 0;
  let lineVariant = 0;

  // Cursor look-at state (normalized -1..1 relative to character's head on screen)
  let targetLookX = 0;
  let targetLookY = 0;
  let lookX = 0;
  let lookY = 0;

  // Scroll travel & walk animation state
  let lastScrollY = window.scrollY || 0;
  let scrollSpeed = 0; // smoothed px/s magnitude
  let scrollDir = 1; // 1 = down, -1 = up
  let walkBlend = 0; // 0 = waving idle, 1 = walking/traveling
  let walkPhase = 0;
  let currentOffsetY = SECTIONS[0].yBias;
  let targetOffsetY = SECTIONS[0].yBias;
  let currentTurnYaw = SECTIONS[0].turnYaw;

  // Click hop & wave boost state
  let hopOffset = 0;
  let hopVel = 0;
  let waveBoost = 1.0; // welcome wave on initial load
  let wavePhase = 0;

  // Primary-button click vs 360-degree drag-to-orbit
  let activePointerId = null;
  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerMoved = false;
  let isHiddenByUser = false;

  const rect = viewport.getBoundingClientRect();
  const initW = Math.max(140, Math.round(rect.width || 220));
  const initH = Math.max(180, Math.round(rect.height || 280));

  let viewer;
  try {
    viewer = new window.skinview3d.SkinViewer({
      canvas,
      width: initW,
      height: initH,
      skin: 'mc-skin.png',
      cape: 'mc-cape.png',
      model: 'default',
      fov: 36,
      zoom: 0.84,
      enableControls: true,
    });
  } catch (err) {
    console.warn('WebGL 3D companion failed to initialize:', err);
    companion.hidden = true;
    return;
  }

  // Crisp HiDPI rendering for sharp pixel-art edges & 3D outer layers
  if (viewer.renderer && typeof viewer.renderer.setPixelRatio === 'function') {
    viewer.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  }

  // Keep mobile vertical page scroll smooth
  canvas.style.touchAction = 'pan-y';
  viewer.background = null;

  // Studio-quality balanced lighting so 3D headset, hoodie, hair & emerald cape pop cleanly
  viewer.globalLight.intensity = 2.45;
  viewer.cameraLight.intensity = 1.15;
  if (viewer.cameraLight.position) {
    viewer.cameraLight.position.set(16, 22, 30);
  }

  // Framed 3/4 portrait facing gently left toward the page content
  viewer.camera.position.set(-14, 7, 50);
  viewer.controls.target.set(0, 1.5, 0);
  viewer.controls.enableRotate = true;
  viewer.controls.enableZoom = false;
  viewer.controls.enablePan = false;
  viewer.controls.enableDamping = true;
  viewer.controls.dampingFactor = 0.08;
  viewer.controls.minPolarAngle = Math.PI * 0.25;
  viewer.controls.maxPolarAngle = Math.PI * 0.68;
  viewer.controls.update();

  function showBubbleText(text) {
    if (!bubble) return;
    if (bubble.textContent === text) return;
    bubble.textContent = text;
    bubble.classList.remove('mc-bubble-pop');
    void bubble.offsetWidth;
    bubble.classList.add('mc-bubble-pop');
  }

  function triggerHappyWave(cycleLine) {
    hopVel = 0.44;
    waveBoost = 1.0;
    if (cycleLine) {
      const sec = SECTIONS[activeSectionIdx];
      lineVariant = (lineVariant + 1) % sec.lines.length;
      showBubbleText(sec.lines[lineVariant]);
    }
  }

  // Detect which section is currently centered in the viewport
  function detectActiveSection() {
    const viewMid = window.innerHeight * 0.44;
    let bestIdx = 0;

    for (let i = 0; i < SECTIONS.length; i++) {
      const el = document.getElementById(SECTIONS[i].id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.top <= viewMid) {
        bestIdx = i;
      }
    }

    if (bestIdx !== activeSectionIdx) {
      activeSectionIdx = bestIdx;
      lineVariant = 0;
      waveBoost = 0.85;
      showBubbleText(SECTIONS[bestIdx].lines[0]);
    }

    // Smooth vertical travel across the viewport as user scrolls down the page
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const progress = Math.max(0, Math.min(1, (window.scrollY || 0) / maxScroll));
    const isNarrow = window.innerWidth <= 720;
    const travelRange = isNarrow ? 18 : Math.min(130, window.innerHeight * 0.16);
    const waveFloat = Math.sin(progress * Math.PI * 2.5) * (isNarrow ? 6 : 22);
    targetOffsetY = SECTIONS[activeSectionIdx].yBias - progress * travelRange + waveFloat;
  }

  window.addEventListener(
    'scroll',
    () => {
      const nowY = window.scrollY || 0;
      const dy = nowY - lastScrollY;
      lastScrollY = nowY;
      if (Math.abs(dy) > 0.5) {
        scrollDir = dy > 0 ? 1 : -1;
        scrollSpeed = Math.min(1800, scrollSpeed + Math.abs(dy) * 14);
      }
      detectActiveSection();
    },
    { passive: true }
  );

  // Expressive animation loop: idle waving + cursor head tracking + scroll walking/traveling
  viewer.animation = new window.skinview3d.FunctionAnimation((player, progress, delta) => {
    const dt = Math.min(Math.max(delta || 0.016, 0.001), 0.1);
    const smooth = 1 - Math.exp(-8.5 * dt);
    const moveSmooth = 1 - Math.exp(-6.0 * dt);

    // Smoothly track cursor with head & subtle upper-body turn
    lookX += (targetLookX - lookX) * smooth;
    lookY += (targetLookY - lookY) * smooth;

    // Decay scroll speed & blend smoothly between waving and walking
    scrollSpeed *= Math.exp(-7.5 * dt);
    const targetWalk = Math.min(1, scrollSpeed / 260);
    walkBlend += (targetWalk - walkBlend) * (1 - Math.exp(-9 * dt));
    walkPhase = (walkPhase + dt * (6.8 + walkBlend * 5.2)) % (Math.PI * 200);

    // Smooth vertical travel of the floating companion wrapper
    currentOffsetY += (targetOffsetY - currentOffsetY) * moveSmooth;
    const targetYaw = SECTIONS[activeSectionIdx].turnYaw + lookX * 0.14;
    currentTurnYaw += (targetYaw - currentTurnYaw) * moveSmooth;

    if (!isHiddenByUser) {
      companion.style.transform = `translate3d(0, ${currentOffsetY.toFixed(1)}px, 0)`;
    }

    // Decay wave boost & integrate phase cleanly
    waveBoost = Math.max(0, waveBoost - dt * 0.52);
    const waveFreq = 5.2 + waveBoost * 3.0;
    const waveAmp = 0.27 + waveBoost * 0.12;
    wavePhase = (wavePhase + dt * waveFreq) % (Math.PI * 200);

    // Spring physics for click hop
    hopOffset += hopVel * dt * 60;
    hopVel += (0 - hopOffset) * 0.22 * dt * 60;
    hopVel *= Math.pow(0.76, dt * 60);
    if (Math.abs(hopOffset) < 0.005 && Math.abs(hopVel) < 0.005) {
      hopOffset = 0;
      hopVel = 0;
    }

    const skin = player.skin;
    const t = progress;
    const idleWeight = 1 - walkBlend;

    // Breathing + walking bounce + joyful hop
    const breathe = Math.sin(t * 2.4) * 0.2;
    const walkBob = Math.abs(Math.sin(walkPhase)) * 0.45 * walkBlend;
    player.position.y = breathe * idleWeight + walkBob + hopOffset;

    // Ground shadow reacts to hop & walk bob
    if (groundShadow) {
      const lift = Math.max(0, hopOffset + walkBob * 0.6);
      const scale = Math.max(0.7, 1 - lift * 0.13);
      const opacity = Math.max(0.45, 0.92 - lift * 0.2);
      groundShadow.style.transform = `translateX(-50%) scale(${scale.toFixed(3)})`;
      groundShadow.style.opacity = opacity.toFixed(3);
    }

    // Subtle body yaw toward page content / cursor + slight lean when scrolling
    player.rotation.y = currentTurnYaw;
    skin.body.rotation.x = walkBlend * 0.08 * scrollDir;
    skin.body.rotation.y = Math.sin(t * 1.4) * 0.04 * idleWeight;

    // Head tracks cursor smoothly anywhere on the page
    skin.head.rotation.y = lookX * 0.56 + Math.sin(t * 1.3) * 0.05 * idleWeight;
    skin.head.rotation.x = lookY * 0.34 - 0.03 + Math.sin(t * 2.4) * 0.025;
    skin.head.rotation.z = (-0.06 + Math.sin(t * 3.1) * 0.045) * idleWeight;

    // Right arm: blends between high friendly wave (idle) and energetic swing (scrolling)
    const waveArmX = -Math.PI * 0.85 + Math.sin(t * 2.4) * 0.04;
    const waveArmZ = -0.56 + Math.sin(wavePhase) * waveAmp;
    const walkArmX = Math.sin(walkPhase + Math.PI) * 0.65;
    const walkArmZ = -0.08;
    skin.rightArm.rotation.x = waveArmX * idleWeight + walkArmX * walkBlend;
    skin.rightArm.rotation.z = waveArmZ * idleWeight + walkArmZ * walkBlend;
    skin.rightArm.rotation.y = 0.06 * idleWeight;

    // Left arm: relaxed sway (idle) <-> opposite walk swing (scrolling)
    const idleLeftX = 0.08 + Math.sin(t * 2.4 + 0.8) * 0.06;
    const walkLeftX = Math.sin(walkPhase) * 0.65;
    skin.leftArm.rotation.x = idleLeftX * idleWeight + walkLeftX * walkBlend;
    skin.leftArm.rotation.z = 0.1 + Math.cos(t * 2.4) * 0.035 * idleWeight;

    // Legs: heroic relaxed stance (idle) <-> lively walk stride (scrolling)
    const stride = Math.sin(walkPhase) * 0.68 * walkBlend;
    skin.rightLeg.rotation.x = (-0.07 - hopOffset * 0.06) * idleWeight + stride;
    skin.leftLeg.rotation.x = (0.09 + hopOffset * 0.06) * idleWeight - stride;
    skin.rightLeg.rotation.z = -0.035 * idleWeight;
    skin.leftLeg.rotation.z = 0.035 * idleWeight;

    // Emerald cape: gentle breeze + extra billow when walking/hopping
    if (player.cape) {
      player.cape.rotation.x =
        0.18 +
        Math.sin(t * 2.2) * 0.06 +
        walkBlend * 0.34 +
        Math.max(0, hopOffset) * 0.09;
    }
  });

  // Track cursor across the entire viewport so head always turns toward the pointer
  window.addEventListener(
    'pointermove',
    (e) => {
      if (isHiddenByUser) return;
      const r = canvas.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const headCenterX = r.left + r.width * 0.5;
      const headCenterY = r.top + r.height * 0.32;
      const nx = (e.clientX - headCenterX) / Math.max(260, window.innerWidth * 0.45);
      const ny = (e.clientY - headCenterY) / Math.max(220, window.innerHeight * 0.45);
      targetLookX = Math.max(-1, Math.min(1, nx));
      targetLookY = Math.max(-1, Math.min(1, ny));
    },
    { passive: true }
  );

  document.addEventListener(
    'mouseleave',
    () => {
      targetLookX = 0;
      targetLookY = 0;
    },
    { passive: true }
  );

  // Primary click/tap hops & cycles section line; dragging spins character 360°
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    activePointerId = e.pointerId;
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
    pointerMoved = false;
  });

  canvas.addEventListener('pointermove', (e) => {
    if (activePointerId !== e.pointerId) return;
    if (Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) > 6) {
      pointerMoved = true;
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if (activePointerId !== e.pointerId) return;
    activePointerId = null;
    if (!pointerMoved) {
      triggerHappyWave(true);
    }
  });

  canvas.addEventListener('pointercancel', (e) => {
    if (activePointerId === e.pointerId) {
      activePointerId = null;
      pointerMoved = true;
    }
  });

  if (bubble) {
    bubble.addEventListener('click', () => triggerHappyWave(true));
  }

  // Optional hide / restore toggle
  if (hideBtn && showBtn) {
    hideBtn.addEventListener('click', () => {
      isHiddenByUser = true;
      companion.hidden = true;
      showBtn.hidden = false;
      viewer.renderPaused = true;
    });

    showBtn.addEventListener('click', () => {
      isHiddenByUser = false;
      companion.hidden = false;
      showBtn.hidden = true;
      viewer.renderPaused = document.hidden;
      handleResize();
      triggerHappyWave(false);
    });
  }

  function handleResize() {
    const r = viewport.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      viewer.setSize(Math.round(r.width), Math.round(r.height));
      if (viewer.renderer && typeof viewer.renderer.setPixelRatio === 'function') {
        viewer.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      }
    }
    detectActiveSection();
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(handleResize);
    ro.observe(viewport);
  } else {
    window.addEventListener('resize', handleResize, { passive: true });
  }

  document.addEventListener('visibilitychange', () => {
    viewer.renderPaused = document.hidden || isHiddenByUser;
  });

  detectActiveSection();
})();
