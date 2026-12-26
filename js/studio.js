/* ==========================================================================
   APPARITION STUDIOS — Spatial Engine & WCAG Accessible Interactions
   1. Volumetric 3D-Projected Anisotropic Gaussian Splatter Field (300 splats)
   2. Real-Time Head-Tracking Camera (YCbCr Skin Centroid + Z-Depth) + Opt-In Prompt
   3. Non-Apparel Fabrication Proof Lab (Full WAI-ARIA Keyboard + Screen Reader Support)
   ========================================================================== */

(() => {
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const announcer = document.getElementById('a11y-announcer');

  function announce(msg) {
    if (!announcer) return;
    announcer.textContent = '';
    requestAnimationFrame(() => {
      announcer.textContent = msg;
    });
  }

  const motion = {
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    energy: 0,
    headActive: false,
    scrollRatio: 0,
    uvAccent: 0
  };

  const readoutEl = document.getElementById('motion-readout');
  const emblemOrbit = document.getElementById('emblem-orbit');
  const heroCopy = document.querySelector('.hero-copy');
  const proofObject = document.getElementById('proof-object');
  const proofSpecular = document.getElementById('proof-specular');

  /* ========================================================================
     1. HEAD TRACKING (Local Webcam Centroid + Z-Scale) + OPT-IN PROMPT
     ======================================================================== */
  window.addEventListener('pointermove', (e) => {
    if (motion.headActive || prefersReducedMotion) return;
    const nx = (e.clientX / window.innerWidth) * 2 - 1;
    const ny = (e.clientY / window.innerHeight) * 2 - 1;
    motion.vx = (nx - motion.targetX) * 6;
    motion.vy = (ny - motion.targetY) * 6;
    motion.targetX = nx;
    motion.targetY = ny;
    motion.energy = Math.min(1, motion.energy + Math.hypot(motion.vx, motion.vy) * 0.25);
  }, { passive: true });

  window.addEventListener('deviceorientation', (e) => {
    if (motion.headActive || prefersReducedMotion || e.gamma == null || e.beta == null) return;
    motion.targetX = Math.max(-1, Math.min(1, e.gamma / 32));
    motion.targetY = Math.max(-1, Math.min(1, (e.beta - 45) / 32));
  }, { passive: true });

  window.addEventListener('scroll', () => {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    motion.scrollRatio = window.scrollY / maxScroll;
  }, { passive: true });

  const camBtn = document.getElementById('cam-track-btn');
  const camLabel = document.getElementById('cam-track-label');
  const camVideo = document.getElementById('cam-video');
  const flowCanvas = document.createElement('canvas');
  flowCanvas.width = 80;
  flowCanvas.height = 60;
  const flowCtx = flowCanvas.getContext('2d', { willReadFrequently: true });
  let prevFrame = null;
  let camStream = null;
  let baseHeadSpan = 0;

  async function startHeadTracking() {
    if (motion.headActive) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (camLabel) camLabel.textContent = 'HEAD TRACK N/A';
      announce('Webcam head tracking is not available on this browser.');
      return false;
    }
    try {
      if (camLabel) camLabel.textContent = 'CALIBRATING...';
      camStream = await navigator.mediaDevices.getUserMedia({
        video: { width: 160, height: 120, facingMode: 'user' },
        audio: false
      });
      camVideo.srcObject = camStream;
      await camVideo.play();
      motion.headActive = true;
      prevFrame = null;
      baseHeadSpan = 0;
      camBtn?.setAttribute('aria-pressed', 'true');
      if (camLabel) camLabel.textContent = 'HEAD TRACK: LIVE';
      announce('3D head tracking enabled locally. No video or data is collected.');
      return true;
    } catch {
      if (camLabel) camLabel.textContent = 'CAM DENIED';
      announce('Camera access was declined. Head tracking remains off.');
      setTimeout(() => {
        if (!motion.headActive && camLabel) camLabel.textContent = 'HEAD TRACK: OFF';
      }, 2200);
      return false;
    }
  }

  function stopHeadTracking() {
    motion.headActive = false;
    motion.targetZ = 0;
    prevFrame = null;
    baseHeadSpan = 0;
    if (camStream) {
      camStream.getTracks().forEach((t) => t.stop());
      camStream = null;
    }
    camVideo.srcObject = null;
    camBtn?.setAttribute('aria-pressed', 'false');
    if (camLabel) camLabel.textContent = 'HEAD TRACK: OFF';
    announce('3D head tracking turned off.');
  }

  async function toggleHeadTracking() {
    if (motion.headActive) {
      stopHeadTracking();
    } else {
      await startHeadTracking();
    }
  }

  camBtn?.addEventListener('click', toggleHeadTracking);

  // Opt-in 3D Experience Prompt (Privacy-first, WCAG dialog compliant)
  const htPrompt = document.getElementById('ht-prompt');
  const htEnableBtn = document.getElementById('ht-prompt-enable');
  const htDeclineBtn = document.getElementById('ht-prompt-decline');
  const htCloseBtn = document.getElementById('ht-prompt-close');
  const PROMPT_KEY = 'apparition_ht_prompt_dismissed';

  function dismissPrompt(returnFocus) {
    if (!htPrompt || htPrompt.hidden) return;
    htPrompt.hidden = true;
    try { sessionStorage.setItem(PROMPT_KEY, '1'); } catch {}
    if (returnFocus) camBtn?.focus();
  }

  if (htPrompt && !prefersReducedMotion) {
    let alreadyDismissed = false;
    try { alreadyDismissed = sessionStorage.getItem(PROMPT_KEY) === '1'; } catch {}
    if (!alreadyDismissed && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      setTimeout(() => {
        if (!motion.headActive) {
          htPrompt.hidden = false;
        }
      }, 950);
    }
  }

  htEnableBtn?.addEventListener('click', async () => {
    dismissPrompt(false);
    await startHeadTracking();
    camBtn?.focus();
  });

  htDeclineBtn?.addEventListener('click', () => dismissPrompt(false));
  htCloseBtn?.addEventListener('click', () => dismissPrompt(false));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && htPrompt && !htPrompt.hidden) {
      dismissPrompt(false);
    }
  });

  // Combines YCbCr skin-region centroid (works even when holding your head still)
  // with frame-difference motion energy for zero-dependency local head tracking.
  function sampleHeadTracking() {
    if (!motion.headActive || camVideo.readyState < 2) return;
    const w = flowCanvas.width;
    const h = flowCanvas.height;
    flowCtx.drawImage(camVideo, 0, 0, w, h);
    const curr = flowCtx.getImageData(0, 0, w, h).data;

    let skinX = 0, skinY = 0, skinCount = 0;
    let minX = w, maxX = 0;
    let diffEnergy = 0;

    for (let y = 4; y < h - 6; y += 2) {
      for (let x = 6; x < w - 6; x += 2) {
        const i = (y * w + x) * 4;
        const r = curr[i], g = curr[i + 1], b = curr[i + 2];

        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        const yLum = 0.299 * r + 0.587 * g + 0.114 * b;

        if (yLum > 42 && cb >= 77 && cb <= 129 && cr >= 131 && cr <= 176) {
          const mx = 1 - x / w;
          const my = y / h;
          skinX += mx;
          skinY += my;
          skinCount++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }

        if (prevFrame) {
          const d = Math.abs(r - prevFrame[i]) + Math.abs(g - prevFrame[i + 1]) + Math.abs(b - prevFrame[i + 2]);
          if (d > 50) diffEnergy += d;
        }
      }
    }

    if (skinCount > 18) {
      const cx = (skinX / skinCount) * 2 - 1;
      const cy = (skinY / skinCount) * 2 - 1;
      motion.targetX = motion.targetX * 0.62 + Math.max(-1, Math.min(1, cx * 1.65)) * 0.38;
      motion.targetY = motion.targetY * 0.62 + Math.max(-1, Math.min(1, cy * 1.55)) * 0.38;

      const span = Math.max(8, maxX - minX);
      if (!baseHeadSpan) baseHeadSpan = span;
      const zDelta = (span - baseHeadSpan) / baseHeadSpan;
      motion.targetZ = motion.targetZ * 0.8 + Math.max(-0.8, Math.min(0.8, zDelta * 1.8)) * 0.2;
    }

    if (diffEnergy > 2400) {
      motion.energy = Math.min(1, motion.energy + Math.min(0.42, diffEnergy / 70000));
    }
    prevFrame = new Uint8ClampedArray(curr);
  }

  /* ========================================================================
     2. VOLUMETRIC 3D-PROJECTED GAUSSIAN SPLATTER FIELD
     ======================================================================== */
  const splatCanvas = document.getElementById('splat-canvas');
  const sctx = splatCanvas.getContext('2d');
  const SPLAT_COUNT = prefersReducedMotion ? 80 : 300;

  const SPLAT_COLORS = [
    [229, 179, 99],
    [247, 220, 166],
    [180, 126, 55],
    [126, 80, 32],
    [244, 236, 224]
  ];

  function createGaussianSprite(r, g, b) {
    const size = 112;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, `rgba(${r},${g},${b},0.95)`);
    grad.addColorStop(0.18, `rgba(${r},${g},${b},0.64)`);
    grad.addColorStop(0.45, `rgba(${r},${g},${b},0.20)`);
    grad.addColorStop(0.76, `rgba(${r},${g},${b},0.035)`);
    grad.addColorStop(1.0, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return c;
  }

  const goldSprites = SPLAT_COLORS.map(([r, g, b]) => createGaussianSprite(r, g, b));
  const uvSprite = createGaussianSprite(161, 136, 255);

  const splats = [];
  for (let i = 0; i < SPLAT_COUNT; i++) {
    const tNorm = i / SPLAT_COUNT;
    const u = tNorm * Math.PI * 6 + (Math.random() - 0.5) * 0.65;
    const tube = 0.28 + Math.random() * 0.55;
    const v = Math.random() * Math.PI * 2;
    const R = 1.05 + Math.sin(u * 0.5) * 0.22;
    splats.push({
      x: (R + tube * Math.cos(v)) * Math.cos(u) * 1.18,
      y: (tube * Math.sin(v) + Math.cos(u * 0.5) * 0.35) * 1.05,
      z: (R + tube * Math.cos(v)) * Math.sin(u),
      rx: 16 + Math.random() * 74,
      ry: 5 + Math.random() * 24,
      angle: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.0045,
      alpha: 0.055 + Math.random() * 0.24,
      spriteIdx: i % goldSprites.length,
      isUvCandidate: i % 8 === 0,
      phase: Math.random() * Math.PI * 2
    });
  }

  let cw = 0;
  let ch = 0;
  function resizeSplatCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    cw = window.innerWidth;
    ch = window.innerHeight;
    splatCanvas.width = Math.floor(cw * dpr);
    splatCanvas.height = Math.floor(ch * dpr);
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (prefersReducedMotion) drawSplatFrame(0);
  }

  function drawSplatFrame(t) {
    sctx.globalCompositeOperation = 'source-over';
    sctx.fillStyle = '#070605';
    sctx.fillRect(0, 0, cw, ch);

    const yaw = (prefersReducedMotion ? 0.35 : t * 0.48) + motion.x * 0.68 + motion.scrollRatio * 1.5;
    const pitch = motion.y * 0.52 + (prefersReducedMotion ? 0 : Math.sin(t * 0.65) * 0.07);
    const camZ = 2.75 - motion.z * 0.55;
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch), sinP = Math.sin(pitch);

    const focal = Math.min(cw, ch) * 0.88;
    const projected = [];

    for (let i = 0; i < splats.length; i++) {
      const p = splats[i];
      const pulse = prefersReducedMotion ? 1 : (1 + Math.sin(t * 2.1 + p.phase) * 0.045 + motion.energy * 0.16);
      const px = p.x * pulse;
      const py = p.y * pulse;
      const pz = p.z * pulse;

      const x1 = px * cosY - pz * sinY;
      const z1 = px * sinY + pz * cosY;
      const y2 = py * cosP - z1 * sinP;
      const z2 = py * sinP + z1 * cosP + camZ;

      if (z2 < 0.35) continue;
      const scale = focal / (z2 * 330);
      const dof = 1 + Math.abs(z2 - 2.6) * 0.16;
      projected.push({
        sx: cw * 0.58 + (x1 * focal * 0.46) / z2,
        sy: ch * 0.48 + (y2 * focal * 0.46) / z2,
        z: z2,
        rx: p.rx * scale * dof,
        ry: p.ry * scale * dof,
        angle: p.angle + (prefersReducedMotion ? 0 : t * p.spin * 60 + motion.x * 0.35),
        alpha: p.alpha * Math.min(1, 2.0 / z2) * (1 + motion.energy * 0.55),
        sprite: (p.isUvCandidate && motion.uvAccent > 0.2) ? uvSprite : goldSprites[p.spriteIdx]
      });
    }

    projected.sort((a, b) => b.z - a.z);

    sctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < projected.length; i++) {
      const g = projected[i];
      sctx.save();
      sctx.translate(g.sx, g.sy);
      sctx.rotate(g.angle);
      sctx.globalAlpha = g.alpha;
      sctx.drawImage(g.sprite, -g.rx, -g.ry, g.rx * 2, g.ry * 2);
      sctx.restore();
    }
  }

  resizeSplatCanvas();
  window.addEventListener('resize', resizeSplatCanvas);

  let frame = 0;
  function renderLoop(now) {
    frame++;
    const t = now * 0.00042;

    if (motion.headActive && frame % 2 === 0) {
      sampleHeadTracking();
    }

    motion.x += (motion.targetX - motion.x) * 0.085;
    motion.y += (motion.targetY - motion.y) * 0.085;
    motion.z += (motion.targetZ - motion.z) * 0.07;
    motion.energy *= 0.935;

    if (readoutEl && frame % 5 === 0) {
      const modeTag = motion.headActive ? 'HEAD' : 'TRK';
      readoutEl.textContent = `${modeTag} X:${motion.x.toFixed(2)} Y:${motion.y.toFixed(2)} Z:${motion.z.toFixed(2)} · SPLAT:${SPLAT_COUNT}`;
    }

    if (!prefersReducedMotion) {
      if (emblemOrbit) {
        const rotY = motion.x * 16;
        const rotX = -motion.y * 14;
        const tz = motion.z * 28;
        emblemOrbit.style.transform = `translate3d(${(motion.x * -14).toFixed(1)}px, ${(motion.y * -10).toFixed(1)}px, ${tz.toFixed(1)}px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg)`;
        emblemOrbit.style.setProperty('--mx', `${(50 + motion.x * 38).toFixed(1)}%`);
        emblemOrbit.style.setProperty('--my', `${(50 + motion.y * 38).toFixed(1)}%`);
      }
      if (heroCopy) {
        heroCopy.style.transform = `translate3d(${(motion.x * 8).toFixed(1)}px, ${(motion.y * 6).toFixed(1)}px, 0)`;
      }
      if (proofObject) {
        const pRotY = motion.x * 11;
        const pRotX = -motion.y * 9;
        proofObject.style.transform = `rotateX(${pRotX.toFixed(2)}deg) rotateY(${pRotY.toFixed(2)}deg)`;
      }
      if (proofSpecular) {
        proofSpecular.style.setProperty('--sx', `${(50 + motion.x * 45).toFixed(1)}%`);
        proofSpecular.style.setProperty('--sy', `${(40 + motion.y * 45).toFixed(1)}%`);
      }
    }

    drawSplatFrame(t);
    requestAnimationFrame(renderLoop);
  }

  if (prefersReducedMotion) {
    drawSplatFrame(0);
  } else {
    requestAnimationFrame(renderLoop);
  }

  /* ========================================================================
     3. INTERACTIVE FABRICATION PROOF LAB (WCAG KEYBOARD + ARIA COMPLIANT)
     ======================================================================== */
  const proofCanvas = document.getElementById('proof-canvas');
  const proofPanel = document.getElementById('proof-panel');
  const pctx = proofCanvas.getContext('2d');
  const artUpload = document.getElementById('art-upload');
  const dropzone = document.getElementById('dropzone');
  const uploadStatus = document.getElementById('upload-status');
  const editionInput = document.getElementById('edition-text');
  const scaleInput = document.getElementById('art-scale');
  const scaleVal = document.getElementById('scale-val');
  const finishVal = document.getElementById('finish-val');
  const stageSpec = document.getElementById('stage-spec');
  const stageStatus = document.getElementById('stage-status');
  const proofBeam = document.getElementById('proof-beam');
  const runPassBtn = document.getElementById('run-pass-btn');
  const sendProofBtn = document.getElementById('send-proof-btn');

  const MEDIUM_META = {
    'fine-art': {
      label: 'FINE ART GICLÉE · 310GSM COTTON RAG',
      serviceOption: 'Fine Art Prints',
      substrateHint: '11×14 Framed Archival Cotton Rag'
    },
    'uv-print': {
      label: 'UV FLATBED PRINT · BEVELED ACRYLIC + SPOT GLOSS',
      serviceOption: 'UV Printing',
      substrateHint: 'Direct UV Print on Matte Acrylic / Metal Slab'
    },
    'laser': {
      label: 'PRECISION LASER ENGRAVING · ETCHED RELIEF',
      serviceOption: 'Laser Engraving',
      substrateHint: 'Laser-Engraved Dark Slate / Walnut / Brass'
    },
    'print-3d': {
      label: '3D PRINTED SCULPTURAL RELIEF · STUDIO FINISH',
      serviceOption: '3D Printing',
      substrateHint: 'High-Detail 3D Printed Relief Plaque'
    }
  };

  const FINISH_PALETTES = {
    obsidian:  { name: 'OBSIDIAN',  bg: '#13100d', bg2: '#090706', border: '#382a1b', ink: '#e5b363', mat: '#191511' },
    parchment: { name: 'COTTON',    bg: '#ece3d2', bg2: '#dcd0ba', border: '#8f7755', ink: '#2c2013', mat: '#f5efe3' },
    walnut:    { name: 'WALNUT',    bg: '#3a2517', bg2: '#22140c', border: '#754e2b', ink: '#f0c57e', mat: '#2d1c11' },
    brass:     { name: 'BRASS',     bg: '#7d5928', bg2: '#463014', border: '#f4d292', ink: '#140e07', mat: '#5c401b' }
  };

  const labState = {
    medium: 'fine-art',
    finish: 'obsidian',
    scale: 0.76,
    edition: editionInput ? editionInput.value : 'APPARITION EDITION · 01/50',
    img: null,
    artName: 'Apparition Crest'
  };

  const fxCanvas = document.createElement('canvas');
  const fxCtx = fxCanvas.getContext('2d', { willReadFrequently: true });

  function loadArtImage(src, label) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      labState.img = img;
      if (label) labState.artName = label;
      renderProof();
    };
    img.src = src;
  }

  function renderProof() {
    const W = proofCanvas.width;
    const H = proofCanvas.height;
    const pal = FINISH_PALETTES[labState.finish];

    pctx.clearRect(0, 0, W, H);

    const bgGrad = pctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, pal.bg);
    bgGrad.addColorStop(1, pal.bg2);
    pctx.fillStyle = bgGrad;
    pctx.fillRect(0, 0, W, H);

    if (labState.medium === 'fine-art') {
      pctx.fillStyle = '#0c0907';
      pctx.fillRect(0, 0, W, H);
      pctx.strokeStyle = 'rgba(229, 179, 99, 0.55)';
      pctx.lineWidth = 3;
      pctx.strokeRect(32, 32, W - 64, H - 64);
      pctx.fillStyle = labState.finish === 'obsidian' ? '#16120e' : pal.mat;
      pctx.fillRect(40, 40, W - 80, H - 80);
      pctx.fillStyle = pal.bg;
      pctx.fillRect(92, 92, W - 184, H - 220);
      pctx.strokeStyle = 'rgba(229, 179, 99, 0.25)';
      pctx.lineWidth = 2;
      pctx.strokeRect(92, 92, W - 184, H - 220);
    } else if (labState.medium === 'uv-print') {
      pctx.strokeStyle = 'rgba(161, 136, 255, 0.35)';
      pctx.lineWidth = 4;
      pctx.strokeRect(18, 18, W - 36, H - 36);
      const sheen = pctx.createLinearGradient(0, 0, W, H * 0.7);
      sheen.addColorStop(0, 'rgba(255,255,255,0.08)');
      sheen.addColorStop(0.35, 'rgba(161,136,255,0.04)');
      sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
      pctx.fillStyle = sheen;
      pctx.fillRect(18, 18, W - 36, H - 36);
    } else if (labState.medium === 'laser') {
      pctx.strokeStyle = 'rgba(255,255,255,0.025)';
      pctx.lineWidth = 1;
      for (let y = 14; y < H; y += 6) {
        pctx.beginPath();
        pctx.moveTo(0, y);
        pctx.lineTo(W, y + Math.sin(y * 0.05) * 3);
        pctx.stroke();
      }
      [[38, 38], [W - 38, 38], [38, H - 38], [W - 38, H - 38]].forEach(([px, py]) => {
        pctx.beginPath();
        pctx.arc(px, py, 7, 0, Math.PI * 2);
        pctx.fillStyle = 'rgba(229, 179, 99, 0.45)';
        pctx.fill();
      });
    } else if (labState.medium === 'print-3d') {
      pctx.strokeStyle = 'rgba(229, 179, 99, 0.05)';
      pctx.lineWidth = 1;
      for (let y = 0; y < H; y += 5) {
        pctx.beginPath();
        pctx.moveTo(0, y);
        pctx.lineTo(W, y);
        pctx.stroke();
      }
      pctx.strokeStyle = 'rgba(229, 179, 99, 0.35)';
      pctx.lineWidth = 6;
      pctx.strokeRect(24, 24, W - 48, H - 48);
    }

    if (labState.img) {
      const boxW = W - 210;
      const boxH = H - 270;
      const aspect = labState.img.width / labState.img.height;
      let drawW = boxW * labState.scale;
      let drawH = drawW / aspect;
      if (drawH > boxH * labState.scale) {
        drawH = boxH * labState.scale;
        drawW = drawH * aspect;
      }
      const dx = (W - drawW) / 2;
      const dy = (H - 110 - drawH) / 2;

      if (labState.medium === 'laser' || labState.medium === 'print-3d') {
        const pw = Math.max(40, Math.round(drawW));
        const ph = Math.max(40, Math.round(drawH));
        fxCanvas.width = pw;
        fxCanvas.height = ph;
        fxCtx.clearRect(0, 0, pw, ph);
        fxCtx.drawImage(labState.img, 0, 0, pw, ph);
        const imgData = fxCtx.getImageData(0, 0, pw, ph);
        const d = imgData.data;
        const isLightSubstrate = labState.finish === 'parchment' || labState.finish === 'brass';

        for (let i = 0; i < d.length; i += 4) {
          const a = d[i + 3];
          if (a < 15) continue;
          const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
          if (labState.medium === 'laser') {
            const etch = Math.pow(lum, 0.85);
            if (isLightSubstrate) {
              d[i] = 35 + etch * 35;
              d[i + 1] = 24 + etch * 22;
              d[i + 2] = 14 + etch * 14;
              d[i + 3] = Math.round((1 - etch * 0.72) * a);
            } else {
              d[i] = 195 + etch * 55;
              d[i + 1] = 145 + etch * 65;
              d[i + 2] = 72 + etch * 58;
              d[i + 3] = Math.round(Math.min(1, etch * 1.15) * a);
            }
          } else {
            const bands = Math.round(lum * 7) / 7;
            d[i] = 95 + bands * 155;
            d[i + 1] = 66 + bands * 135;
            d[i + 2] = 34 + bands * 90;
          }
        }
        fxCtx.putImageData(imgData, 0, 0);

        pctx.save();
        if (labState.medium === 'print-3d') {
          for (let step = 8; step >= 1; step--) {
            pctx.globalAlpha = 0.22;
            pctx.drawImage(fxCanvas, dx + step * 1.4, dy + step * 1.6, drawW, drawH);
          }
          pctx.globalAlpha = 1;
          pctx.shadowColor = 'rgba(0,0,0,0.75)';
          pctx.shadowBlur = 18;
          pctx.shadowOffsetX = 6;
          pctx.shadowOffsetY = 10;
        }
        pctx.drawImage(fxCanvas, dx, dy, drawW, drawH);
        pctx.restore();
      } else {
        pctx.save();
        if (labState.medium === 'uv-print') {
          pctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
          pctx.shadowBlur = 22;
          pctx.shadowOffsetY = 8;
        }
        pctx.drawImage(labState.img, dx, dy, drawW, drawH);
        if (labState.medium === 'uv-print') {
          pctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
          pctx.lineWidth = 1.5;
          pctx.strokeRect(dx, dy, drawW, drawH);
        }
        pctx.restore();
      }
    }

    pctx.save();
    pctx.fillStyle = pal.ink;
    pctx.globalAlpha = 0.85;
    pctx.font = '400 17px "SF Mono", "Menlo", monospace';
    pctx.textAlign = 'center';
    pctx.fillText((labState.edition || 'APPARITION STUDIOS').toUpperCase(), W / 2, H - 56);
    pctx.restore();
  }

  const mediumTabs = Array.from(document.querySelectorAll('.medium-tab'));

  function setMedium(mediumKey, focusTab = false) {
    if (!MEDIUM_META[mediumKey]) return;
    labState.medium = mediumKey;
    motion.uvAccent = mediumKey === 'uv-print' ? 1 : 0;

    mediumTabs.forEach((btn) => {
      const active = btn.dataset.medium === mediumKey;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
      btn.setAttribute('tabindex', active ? '0' : '-1');
      if (active) {
        if (proofPanel) proofPanel.setAttribute('aria-labelledby', btn.id);
        if (focusTab) btn.focus();
      }
    });
    if (stageSpec) stageSpec.textContent = `MEDIUM: ${MEDIUM_META[mediumKey].label}`;
    announce(`Selected ${MEDIUM_META[mediumKey].serviceOption} preview.`);
    renderProof();
  }

  mediumTabs.forEach((btn, idx) => {
    btn.addEventListener('click', () => setMedium(btn.dataset.medium));
    btn.addEventListener('keydown', (e) => {
      let next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % mediumTabs.length;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + mediumTabs.length) % mediumTabs.length;
      if (e.key === 'Home') next = 0;
      if (e.key === 'End') next = mediumTabs.length - 1;
      if (next !== null) {
        e.preventDefault();
        setMedium(mediumTabs[next].dataset.medium, true);
      }
    });
  });

  document.querySelectorAll('[data-select-medium]').forEach((link) => {
    link.addEventListener('click', () => setMedium(link.dataset.selectMedium));
  });

  const swatches = Array.from(document.querySelectorAll('.swatch'));

  function setFinish(finishKey, focusSwatch = false) {
    if (!FINISH_PALETTES[finishKey]) return;
    labState.finish = finishKey;
    swatches.forEach((s) => {
      const active = s.dataset.finish === finishKey;
      s.classList.toggle('is-active', active);
      s.setAttribute('aria-checked', String(active));
      s.setAttribute('tabindex', active ? '0' : '-1');
      if (active && focusSwatch) s.focus();
    });
    if (finishVal) finishVal.textContent = FINISH_PALETTES[finishKey].name;
    announce(`Surface finish changed to ${FINISH_PALETTES[finishKey].name}.`);
    renderProof();
  }

  swatches.forEach((sw, idx) => {
    sw.addEventListener('click', () => setFinish(sw.dataset.finish));
    sw.addEventListener('keydown', (e) => {
      let next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % swatches.length;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + swatches.length) % swatches.length;
      if (next !== null) {
        e.preventDefault();
        setFinish(swatches[next].dataset.finish, true);
      }
    });
  });

  const presetChips = Array.from(document.querySelectorAll('.preset-chip'));
  presetChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      presetChips.forEach((c) => {
        const active = c === chip;
        c.classList.toggle('is-active', active);
        c.setAttribute('aria-pressed', String(active));
      });
      uploadStatus.textContent = `Loaded studio sample: ${chip.textContent}`;
      loadArtImage(chip.dataset.preset, chip.textContent);
    });
  });

  function handleFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      presetChips.forEach((c) => {
        c.classList.remove('is-active');
        c.setAttribute('aria-pressed', 'false');
      });
      uploadStatus.textContent = `Loaded: ${file.name}`;
      loadArtImage(e.target.result, file.name);
      triggerFabricationPass();
    };
    reader.readAsDataURL(file);
  }

  artUpload?.addEventListener('change', (e) => handleFile(e.target.files?.[0]));

  if (dropzone) {
    ['dragenter', 'dragover'].forEach((ev) => {
      dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropzone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach((ev) => {
      dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropzone.classList.remove('is-dragover');
      });
    });
    dropzone.addEventListener('drop', (e) => handleFile(e.dataTransfer?.files?.[0]));
  }

  editionInput?.addEventListener('input', () => {
    labState.edition = editionInput.value;
    renderProof();
  });

  scaleInput?.addEventListener('input', () => {
    labState.scale = Number(scaleInput.value) / 100;
    scaleInput.setAttribute('aria-valuetext', `${scaleInput.value} percent`);
    if (scaleVal) scaleVal.textContent = `${scaleInput.value}%`;
    renderProof();
  });

  function triggerFabricationPass() {
    if (!proofBeam) return;
    proofBeam.classList.remove('is-running', 'is-uv');
    void proofBeam.offsetWidth;
    if (labState.medium === 'uv-print') proofBeam.classList.add('is-uv');
    if (!prefersReducedMotion) proofBeam.classList.add('is-running');

    const statusText = {
      'fine-art': 'LAYING ARCHIVAL PIGMENT...',
      'uv-print': 'UV LAMP CURING PASS...',
      'laser': 'LASER ENGRAVING VECTOR...',
      'print-3d': 'BUILDING 3D RELIEF LAYERS...'
    }[labState.medium];

    if (stageStatus) stageStatus.textContent = statusText;
    motion.energy = 0.85;

    setTimeout(() => {
      if (stageStatus) stageStatus.textContent = 'PROOF READY';
    }, prefersReducedMotion ? 200 : 1350);
  }

  runPassBtn?.addEventListener('click', triggerFabricationPass);

  sendProofBtn?.addEventListener('click', () => {
    const meta = MEDIUM_META[labState.medium];
    const svc = document.getElementById('q-service');
    const sub = document.getElementById('q-substrate');
    const idea = document.getElementById('q-idea');
    if (svc) svc.value = meta.serviceOption;
    if (sub) sub.value = `${meta.substrateHint} (${FINISH_PALETTES[labState.finish].name})`;
    if (idea && !idea.value.trim()) {
      idea.value = `Previewed "${labState.artName}" with edition stamp "${labState.edition}" in the Apparition Proof Lab. Interested in pricing and turnaround.`;
    }
    document.getElementById('commission')?.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' });
    svc?.focus({ preventScroll: true });
  });

  document.getElementById('quote-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const body = [
      `Discipline: ${f.service.value}`,
      `Quantity: ${f.qty.value || 'TBD'}`,
      `Substrate / Dimensions: ${f.substrate.value || 'TBD'}`,
      '',
      f.idea.value || '(No additional notes)'
    ].join('\n');
    window.location.href = `mailto:matt@matttruiano.com?subject=${encodeURIComponent(`Apparition Studios Quote — ${f.service.value}`)}&body=${encodeURIComponent(body)}`;
  });

  loadArtImage('images/crest.png', 'Apparition Crest');
})();
