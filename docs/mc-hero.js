// Interactive 3D Waving & Greeting Minecraft Character (powered by skinview3d / Three.js)
(function initMinecraftHeroCharacter() {
  const canvas = document.getElementById('mc-hero-canvas');
  const viewport = document.getElementById('mc-character-viewport');
  const bubble = document.getElementById('mc-greeting-bubble');
  const groundShadow = viewport ? viewport.querySelector('.mc-ground-shadow') : null;
  if (!canvas || !viewport) return;

  function showFallbackState() {
    viewport.classList.add('mc-fallback');
    if (bubble) bubble.textContent = 'Welcome to MCSOA!';
  }

  if (typeof window.skinview3d === 'undefined') {
    showFallbackState();
    return;
  }

  const GREETINGS = [
    'Hey! Ready to host?',
    'Free 24/7 servers!',
    'Java + Bedrock crossplay!',
    'Zero port forwarding!',
    'Runs on Android & PC!',
  ];
  let greetingIndex = 0;

  // Pointer look-at target (normalized -1..1)
  let targetLookX = 0;
  let targetLookY = 0;
  let lookX = 0;
  let lookY = 0;

  // Joyful click hop + wave boost state
  let hopOffset = 0;
  let hopVel = 0;
  let waveBoost = 1.0; // starts with a cheerful welcome wave boost
  let wavePhase = 0; // integrated phase so changing waveFreq never causes phase jumps

  // Track primary-button click vs drag-to-orbit
  let activePointerId = null;
  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerMoved = false;

  const rect = viewport.getBoundingClientRect();
  const initW = Math.max(240, Math.round(rect.width || 380));
  const initH = Math.max(240, Math.round(rect.height || 295));

  let viewer;
  try {
    viewer = new window.skinview3d.SkinViewer({
      canvas,
      width: initW,
      height: initH,
      skin: 'mc-skin.png',
      cape: 'mc-cape.png',
      model: 'default',
      fov: 38,
      zoom: 0.78,
      enableControls: true,
    });
  } catch (err) {
    console.warn('WebGL 3D character failed to initialize:', err);
    showFallbackState();
    return;
  }

  // OrbitControls sets inline touch-action: none in its constructor; restore pan-y
  // so mobile visitors can scroll vertically past the hero card without getting trapped.
  canvas.style.touchAction = 'pan-y';

  // Transparent background so the hero stage's obsidian/emerald glow shines behind the character
  viewer.background = null;

  // Studio-style balanced lighting (rich pixel shading without harsh blown highlights)
  viewer.globalLight.intensity = 2.65;
  viewer.cameraLight.intensity = 0.95;

  // Heroic 3/4 portrait camera angle with generous breathing room for the raised waving hand
  viewer.camera.position.set(14, 7, 52);
  viewer.controls.target.set(0, 1.8, 0);
  viewer.controls.enableRotate = true;
  viewer.controls.enableZoom = false; // never hijack page scrolling
  viewer.controls.enablePan = false;
  viewer.controls.enableDamping = true;
  viewer.controls.dampingFactor = 0.08;
  viewer.controls.minPolarAngle = Math.PI * 0.25;
  viewer.controls.maxPolarAngle = Math.PI * 0.68;
  viewer.controls.update();

  // Expressive custom waving & greeting animation
  viewer.animation = new window.skinview3d.FunctionAnimation((player, progress, delta) => {
    const dt = Math.min(Math.max(delta || 0.016, 0.001), 0.1);
    const smooth = 1 - Math.exp(-8 * dt);

    // Smoothly track cursor with head
    lookX += (targetLookX - lookX) * smooth;
    lookY += (targetLookY - lookY) * smooth;

    // Decay wave boost back to steady friendly wave
    waveBoost = Math.max(0, waveBoost - dt * 0.55);

    // Integrate wave phase smoothly (avoids phase-jump glitch when waveFreq changes)
    const waveFreq = 5.4 + waveBoost * 3.0;
    const waveAmp = 0.26 + waveBoost * 0.12;
    wavePhase = (wavePhase + dt * waveFreq) % (Math.PI * 200);

    // Spring physics for joyful click hop
    hopOffset += hopVel * dt * 60;
    hopVel += (0 - hopOffset) * 0.22 * dt * 60;
    hopVel *= Math.pow(0.76, dt * 60);
    if (Math.abs(hopOffset) < 0.005 && Math.abs(hopVel) < 0.005) {
      hopOffset = 0;
      hopVel = 0;
    }

    const skin = player.skin;
    const t = progress;

    // Subtle breathing & gentle vertical bob + joyful hop
    const breathe = Math.sin(t * 2.4);
    player.position.y = breathe * 0.22 + hopOffset;

    // Subtle ground shadow response during hop
    if (groundShadow) {
      const lift = Math.max(0, hopOffset);
      const scale = Math.max(0.72, 1 - lift * 0.12);
      const opacity = Math.max(0.55, 1 - lift * 0.18);
      groundShadow.style.transform = `translateX(-50%) scale(${scale.toFixed(3)})`;
      groundShadow.style.opacity = opacity.toFixed(3);
    }

    // Subtle friendly torso twist toward the viewer while waving
    skin.body.rotation.y = Math.sin(t * 1.4) * 0.045 - 0.06;

    // Head: friendly greeting tilt + smooth cursor look-at
    skin.head.rotation.y = lookX * 0.42 + Math.sin(t * 1.3) * 0.06;
    skin.head.rotation.x = lookY * 0.22 - 0.04 + Math.sin(t * 2.4) * 0.03;
    skin.head.rotation.z = -0.07 + Math.sin(t * 3.2) * 0.055;

    // Right arm: raised high & angled cleanly outward (negative Z in XYZ Euler keeps arm clear of face!)
    skin.rightArm.rotation.x = -Math.PI * 0.85 + Math.sin(t * 2.4) * 0.04;
    skin.rightArm.rotation.z = -0.58 + Math.sin(wavePhase) * waveAmp;
    skin.rightArm.rotation.y = 0.08;

    // Left arm: relaxed natural counter-sway
    skin.leftArm.rotation.x = 0.08 + Math.sin(t * 2.4 + 0.8) * 0.06;
    skin.leftArm.rotation.z = 0.11 + Math.cos(t * 2.4) * 0.04;

    // Legs: relaxed heroic stance (slight natural offset, subtle knee sway on hop)
    skin.rightLeg.rotation.x = -0.07 - hopOffset * 0.06;
    skin.leftLeg.rotation.x = 0.09 + hopOffset * 0.06;
    skin.rightLeg.rotation.z = -0.035;
    skin.leftLeg.rotation.z = 0.035;

    // Emerald cape: gentle breeze billow
    if (player.cape) {
      player.cape.rotation.x = 0.18 + Math.sin(t * 2.1) * 0.065 + Math.max(0, hopOffset) * 0.08;
    }
  });

  function showGreeting(text) {
    if (!bubble) return;
    bubble.textContent = text;
    bubble.classList.remove('mc-bubble-pop');
    // Force reflow so the pop animation replays cleanly
    void bubble.offsetWidth;
    bubble.classList.add('mc-bubble-pop');
  }

  function triggerHappyWave() {
    hopVel = 0.42;
    waveBoost = 1.0;
    greetingIndex = (greetingIndex + 1) % GREETINGS.length;
    showGreeting(GREETINGS[greetingIndex]);
  }

  // Smooth cursor head-tracking across the entire hero section
  const heroStage = document.querySelector('.hero-stage') || viewport;
  heroStage.addEventListener(
    'pointermove',
    (e) => {
      const r = viewport.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const nx = (e.clientX - (r.left + r.width * 0.5)) / (r.width * 0.85);
      const ny = (e.clientY - (r.top + r.height * 0.35)) / (r.height * 0.85);
      targetLookX = Math.max(-1, Math.min(1, nx));
      targetLookY = Math.max(-1, Math.min(1, ny));
    },
    { passive: true }
  );

  heroStage.addEventListener(
    'pointerleave',
    () => {
      targetLookX = 0;
      targetLookY = 0;
    },
    { passive: true }
  );

  // Distinguish primary click/tap from drag-to-orbit (ignore right-click / secondary buttons)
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
      triggerHappyWave();
    }
  });

  canvas.addEventListener('pointercancel', (e) => {
    if (activePointerId === e.pointerId) {
      activePointerId = null;
      pointerMoved = true;
    }
  });

  // Clicking or activating the greeting bubble button also triggers a wave
  if (bubble) {
    bubble.addEventListener('click', triggerHappyWave);
  }

  // Responsive resizing
  function handleResize() {
    const r = viewport.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      viewer.setSize(Math.round(r.width), Math.round(r.height));
    }
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(handleResize);
    ro.observe(viewport);
  } else {
    window.addEventListener('resize', handleResize, { passive: true });
  }

  // Pause WebGL rendering when browser tab is hidden to save battery
  document.addEventListener('visibilitychange', () => {
    viewer.renderPaused = document.hidden;
  });
})();
