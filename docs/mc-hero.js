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
        'Watch the quick setup tour!',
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

  // Scroll travel & 90-degree look-up-at-page state (no walking)
  let lastScrollY = window.scrollY || 0;
  let scrollSpeed = 0; // smoothed px/s magnitude
  let scrollHoldTimer = 0; // holds 90° look-up pose for 0.7s after scrolling stops
  let scrollFocusBlend = 0; // 0 = waving at user, 1 = turned 90° looking up toward page center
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
  const initW = Math.max(180, Math.round(rect.width || 270));
  const initH = Math.max(220, Math.round(rect.height || 310));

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
      zoom: 0.7,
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

  // Generous framing so Santa hat, raised waving hand & cape never clip against canvas edges
  viewer.camera.position.set(-10, 8, 62);
  viewer.controls.target.set(0, 3.6, 0);
  viewer.controls.enableRotate = true;
  viewer.controls.enableZoom = false;
  viewer.controls.enablePan = false;
  viewer.controls.enableDamping = true;
  viewer.controls.dampingFactor = 0.08;
  viewer.controls.minPolarAngle = Math.PI * 0.25;
  viewer.controls.maxPolarAngle = Math.PI * 0.68;
  viewer.controls.update();

  // Attach a 3D voxel Minecraft Santa hat directly onto the character's head
  let santaTipGroup = null;
  try {
    const head = viewer.playerObject && viewer.playerObject.skin && viewer.playerObject.skin.head;
    const innerMesh = head && head.innerLayer;
    if (head && innerMesh && innerMesh.geometry && innerMesh.material) {
      const GroupCtor = viewer.playerWrapper ? viewer.playerWrapper.constructor : head.parent.constructor;
      const MeshCtor = innerMesh.constructor;
      const BoxGeomCtor = innerMesh.geometry.constructor;
      const MatCtor = innerMesh.material.constructor;

      const hatGroup = new GroupCtor();
      hatGroup.name = 'mcsoa_santa_hat';
      // Slight festive tilt so it looks cozy and natural on the Minecraft head
      hatGroup.rotation.z = -0.06;
      hatGroup.rotation.x = -0.04;

      const whiteMat = new MatCtor({ color: 0xf8fafc, roughness: 0.9, metalness: 0.0 });
      const snowMat = new MatCtor({ color: 0xe9eef5, roughness: 0.95, metalness: 0.0 });
      const redMat = new MatCtor({ color: 0xdc2626, roughness: 0.78, metalness: 0.0 });
      const redDarkMat = new MatCtor({ color: 0xb91c1c, roughness: 0.82, metalness: 0.0 });

      const addBox = (parent, w, h, d, x, y, z, mat) => {
        const mesh = new MeshCtor(new BoxGeomCtor(w, h, d), mat);
        mesh.position.set(x, y, z);
        parent.add(mesh);
        return mesh;
      };

      // Fluffy white brim sitting right over the top edge of the head/outerLayer (y=8.5)
      addBox(hatGroup, 10.2, 2.1, 10.2, 0, 8.6, 0, whiteMat);
      addBox(hatGroup, 10.6, 1.3, 9.6, 0, 8.45, 0, snowMat);
      addBox(hatGroup, 9.6, 1.3, 10.6, 0, 8.45, 0, snowMat);

      // Stepped voxel red crown tapering upward & curving gently back-right
      addBox(hatGroup, 8.6, 2.2, 8.6, 0.0, 10.55, -0.15, redMat);
      addBox(hatGroup, 6.8, 2.2, 6.8, 0.4, 12.45, -0.65, redMat);
      addBox(hatGroup, 5.0, 2.0, 5.0, 1.05, 14.15, -1.35, redDarkMat);

      // Pivoted drooping tip + fluffy white pom-pom so it bobs playfully when hopping/waving
      santaTipGroup = new GroupCtor();
      santaTipGroup.position.set(1.65, 14.8, -1.95);
      addBox(santaTipGroup, 3.3, 1.8, 3.3, 0.45, 0.45, -0.35, redMat);
      addBox(santaTipGroup, 2.3, 2.1, 2.3, 1.35, -0.45, -1.05, redDarkMat);
      addBox(santaTipGroup, 2.7, 2.7, 2.7, 1.75, -1.75, -1.45, whiteMat);
      addBox(santaTipGroup, 2.1, 3.0, 2.1, 1.75, -1.75, -1.45, snowMat);
      hatGroup.add(santaTipGroup);

      head.add(hatGroup);
    }
  } catch (err) {
    console.warn('Could not attach 3D Santa hat:', err);
  }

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
        scrollSpeed = Math.min(2000, scrollSpeed + Math.abs(dy) * 16);
      }
      detectActiveSection();
    },
    { passive: true }
  );

  // Expressive animation loop:
  // - Idle or slow scroll: faces user, tracks cursor with head, waves happily
  // - Faster scroll: stops waving, turns 90° left toward the page and looks up above page center
  viewer.animation = new window.skinview3d.FunctionAnimation((player, progress, delta) => {
    const dt = Math.min(Math.max(delta || 0.016, 0.001), 0.1);
    const smooth = 1 - Math.exp(-8.5 * dt);
    const moveSmooth = 1 - Math.exp(-6.5 * dt);

    // Smoothly track cursor with head
    lookX += (targetLookX - lookX) * smooth;
    lookY += (targetLookY - lookY) * smooth;

    // Hold 90° look-up pose while scrolling faster AND for 0.7s after stopping
    scrollSpeed *= Math.exp(-6.5 * dt);
    if (scrollSpeed > 140) {
      scrollHoldTimer = 0.7;
    } else if (scrollHoldTimer > 0) {
      scrollHoldTimer = Math.max(0, scrollHoldTimer - dt);
    }
    const targetFocus = scrollHoldTimer > 0 ? 1 : 0;
    scrollFocusBlend += (targetFocus - scrollFocusBlend) * (1 - Math.exp(-7.5 * dt));

    // Smooth vertical travel of the floating companion wrapper
    currentOffsetY += (targetOffsetY - currentOffsetY) * moveSmooth;
    const idleYaw = SECTIONS[activeSectionIdx].turnYaw + lookX * 0.12;
    const scrollTurnYaw = -Math.PI * 0.5; // full 90° turn left toward page content
    const targetYaw = idleYaw * (1 - scrollFocusBlend) + scrollTurnYaw * scrollFocusBlend;
    currentTurnYaw += (targetYaw - currentTurnYaw) * moveSmooth;

    if (!isHiddenByUser) {
      companion.style.transform = `translate3d(0, ${currentOffsetY.toFixed(1)}px, 0)`;
    }

    // Decay wave boost & integrate phase cleanly
    waveBoost = Math.max(0, waveBoost - dt * 0.52);
    const waveFreq = 5.2 + waveBoost * 3.0;
    const waveAmp = 0.24 + waveBoost * 0.1;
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
    const waveWeight = 1 - scrollFocusBlend;

    // Gentle breathing + joyful click hop (no walking bob)
    const breathe = Math.sin(t * 2.4) * 0.2;
    player.position.y = breathe + hopOffset;

    // Ground shadow reacts to hop
    if (groundShadow) {
      const lift = Math.max(0, hopOffset);
      const scale = Math.max(0.72, 1 - lift * 0.13);
      const opacity = Math.max(0.45, 0.92 - lift * 0.2);
      groundShadow.style.transform = `translateX(-50%) scale(${scale.toFixed(3)})`;
      groundShadow.style.opacity = opacity.toFixed(3);
    }

    // Body rotates smoothly between facing user and 90° left toward page content
    player.rotation.y = currentTurnYaw;
    skin.body.rotation.x = 0;
    skin.body.rotation.y = Math.sin(t * 1.4) * 0.04 * waveWeight;

    // Head: tracks cursor when idle/slow, looks UP toward above page center when turned 90°
    const idleHeadY = lookX * 0.54 + Math.sin(t * 1.3) * 0.05;
    const idleHeadX = lookY * 0.32 - 0.03 + Math.sin(t * 2.4) * 0.025;
    const idleHeadZ = -0.05 + Math.sin(t * 3.1) * 0.04;
    const scrollHeadY = 0.12; // gently angled toward page center
    const scrollHeadX = -0.36; // tilted upward to look above page center
    const scrollHeadZ = 0;
    skin.head.rotation.y = idleHeadY * waveWeight + scrollHeadY * scrollFocusBlend;
    skin.head.rotation.x = idleHeadX * waveWeight + scrollHeadX * scrollFocusBlend;
    skin.head.rotation.z = idleHeadZ * waveWeight + scrollHeadZ * scrollFocusBlend;

    // Right arm: waves happily when idle/slow, relaxes cleanly at side when watching page
    const waveArmX = -Math.PI * 0.84 + Math.sin(t * 2.4) * 0.04;
    const waveArmZ = -0.44 + Math.sin(wavePhase) * waveAmp;
    const relaxedArmX = 0.06;
    const relaxedArmZ = -0.09;
    skin.rightArm.rotation.x = waveArmX * waveWeight + relaxedArmX * scrollFocusBlend;
    skin.rightArm.rotation.z = waveArmZ * waveWeight + relaxedArmZ * scrollFocusBlend;
    skin.rightArm.rotation.y = 0.06 * waveWeight;

    // Left arm: relaxed natural counter-sway
    skin.leftArm.rotation.x = 0.08 + Math.sin(t * 2.4 + 0.8) * 0.05 * waveWeight;
    skin.leftArm.rotation.z = 0.1 + Math.cos(t * 2.4) * 0.03 * waveWeight;

    // Legs: steady natural stance (no walking animation)
    skin.rightLeg.rotation.x = -0.06 - hopOffset * 0.06;
    skin.leftLeg.rotation.x = 0.07 + hopOffset * 0.06;
    skin.rightLeg.rotation.z = -0.03;
    skin.leftLeg.rotation.z = 0.03;

    // Emerald cape: gentle breeze
    if (player.cape) {
      player.cape.rotation.x =
        0.18 +
        Math.sin(t * 2.2) * 0.06 +
        scrollFocusBlend * 0.12 +
        Math.max(0, hopOffset) * 0.09;
    }

    // Santa hat pom-pom: playful springy bob when breathing, waving, or hopping
    if (santaTipGroup) {
      santaTipGroup.rotation.z =
        Math.sin(t * 3.2) * 0.05 + Math.max(0, hopOffset) * 0.18 - hopVel * 0.22;
      santaTipGroup.rotation.x =
        Math.cos(t * 2.6) * 0.04 + scrollFocusBlend * 0.08;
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
