/* ==========================================================================
   APPARITION STUDIOS — Interactive Engine
   1. Real-Time 3D-Projected Gaussian Splatter Field (Anisotropic Elliptical Kernels)
   2. Dual Motion Tracking (Pointer + Gyroscope + Opt-In Local Webcam Optical Flow)
   3. Non-Apparel Fabrication Proof Lab (Fine Art, UV Print, Laser Engraving, 3D Relief)
   ========================================================================== */

(() => {
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Shared motion tracking state (normalized -1..1)
  const motion = {
    targetX: 0,
    targetY: 0,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    energy: 0,
    camActive: false,
    scrollRatio: 0,
    uvAccent: 0 // 0..1 shifts subtle UV-violet splats when UV Printing is active
  };

  const readoutEl = document.getElementById('motion-readout');
  const emblemOrbit = document.getElementById('emblem-orbit');
  const proofObject = document.getElementById('proof-object');
  const proofSpecular = document.getElementById('proof-specular');

  /* ========================================================================
     1. MOTION TRACKING (Pointer + DeviceOrientation + Optional Webcam Flow)
     ======================================================================== */
  window.addEventListener('pointermove', (e) => {
    if (motion.camActive) return;
    const nx = (e.clientX / window.innerWidth) * 2 - 1;
    const ny = (e.clientY / window.innerHeight) * 2 - 1;
    motion.vx = (nx - motion.targetX) * 6;
    motion.vy = (ny - motion.targetY) * 6;
    motion.targetX = nx;
    motion.targetY = ny;
    motion.energy = Math.min(1, motion.energy + Math.hypot(motion.vx, motion.vy) * 0.25);
  }, { passive: true });

  window.addEventListener('deviceorientation', (e) => {
    if (motion.camActive || e.gamma == null || e.beta == null) return;
    motion.targetX = Math.max(-1, Math.min(1, e.gamma / 35));
    motion.targetY = Math.max(-1, Math.min(1, (e.beta - 45) / 35));
  }, { passive: true });

  window.addEventListener('scroll', () => {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    motion.scrollRatio = window.scrollY / maxScroll;
  }, { passive: true });

  // Optional 100% local webcam optical-flow / centroid motion tracking
  const camBtn = document.getElementById('cam-track-btn');
  const camLabel = document.getElementById('cam-track-label');
  const camVideo = document.getElementById('cam-video');
  const flowCanvas = document.createElement('canvas');
  flowCanvas.width = 64;
  flowCanvas.height = 48;
  const flowCtx = flowCanvas.getContext('2d', { willReadFrequently: true });
  let prevFrame = null;
  let camStream = null;

  async function toggleCamTracking() {
    if (motion.camActive) {
      stopCamTracking();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      camLabel.textContent = 'CAM UNAVAILABLE';
      return;
    }
    try {
      camLabel.textContent = 'CAM STARTING...';
      camStream = await navigator.mediaDevices.getUserMedia({
        video: { width: 160, height: 120, facingMode: 'user' },
        audio: false
      });
      camVideo.srcObject = camStream;
      await camVideo.play();
      motion.camActive = true;
      prevFrame = null;
      camBtn.setAttribute('aria-pressed', 'true');
      camLabel.textContent = 'CAM TRACK: LIVE';
    } catch {
      camLabel.textContent = 'CAM DENIED';
      setTimeout(() => {
        if (!motion.camActive) camLabel.textContent = 'CAM TRACK: OFF';
      }, 2200);
    }
  }

  function stopCamTracking() {
    motion.camActive = false;
    prevFrame = null;
    if (camStream) {
      camStream.getTracks().forEach((t) => t.stop());
      camStream = null;
    }
    camVideo.srcObject = null;
    camBtn.setAttribute('aria-pressed', 'false');
    camLabel.textContent = 'CAM TRACK: OFF';
  }

  camBtn?.addEventListener('click', toggleCamTracking);

  function sampleWebcamMotion() {
    if (!motion.camActive || camVideo.readyState < 2) return;
    flowCtx.drawImage(camVideo, 0, 0, flowCanvas.width, flowCanvas.height);
    const curr = flowCtx.getImageData(0, 0, flowCanvas.width, flowCanvas.height).data;
    if (prevFrame) {
      let sumX = 0;
      let sumY = 0;
      let weight = 0;
      const w = flowCanvas.width;
      const h = flowCanvas.height;
      for (let y = 0; y < h; y += 2) {
        for (let x = 0; x < w; x += 2) {
          const i = (y * w + x) * 4;
          const diff =
            Math.abs(curr[i] - prevFrame[i]) +
            Math.abs(curr[i + 1] - prevFrame[i + 1]) +
            Math.abs(curr[i + 2] - prevFrame[i + 2]);
          if (diff > 55) {
            // Mirror X so moving right shifts camera right naturally
            const mx = 1 - x / w;
            const my = y / h;
            sumX += mx * diff;
            sumY += my * diff;
            weight += diff;
          }
        }
      }
      if (weight > 1200) {
        const cx = (sumX / weight) * 2 - 1;
        const cy = (sumY / weight) * 2 - 1;
        motion.targetX = motion.targetX * 0.65 + cx * 0.35;
        motion.targetY = motion.targetY * 0.65 + cy * 0.35;
        motion.energy = Math.min(1, motion.energy + Math.min(0.45, weight / 65000));
      }
    }
    prevFrame = new Uint8ClampedArray(curr);
  }

  /* ========================================================================
     2. 3D-PROJECTED GAUSSIAN SPLATTER ENGINE
     ======================================================================== */
  const splatCanvas = document.getElementById('splat-canvas');
  const sctx = splatCanvas.getContext('2d');
  const SPLAT_COUNT = prefersReducedMotion ? 70 : 220;

  // Palette derived from the Apparition Studios crest + subtle UV curing violet
  const SPLAT_COLORS = [
    [229, 179, 99],  // burnished gold
    [246, 216, 156], // champagne gold
    [184, 130, 59],  // antique brass
    [132, 86, 36],   // deep bronze
    [242, 233, 218]  // warm bone
  ];

  // Pre-generate an offscreen soft Gaussian kernel sprite for silky 60fps splatting
  function createGaussianSprite(r, g, b) {
    const size = 96;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    // True Gaussian-style falloff: exp(-r^2 / (2 * sigma^2))
    grad.addColorStop(0.0, `rgba(${r},${g},${b},0.92)`);
    grad.addColorStop(0.22, `rgba(${r},${g},${b},0.58)`);
    grad.addColorStop(0.5, `rgba(${r},${g},${b},0.18)`);
    grad.addColorStop(0.78, `rgba(${r},${g},${b},0.03)`);
    grad.addColorStop(1.0, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return c;
  }

  const goldSprites = SPLAT_COLORS.map(([r, g, b]) => createGaussianSprite(r, g, b));
  const uvSprite = createGaussianSprite(139, 107, 255);

  const splats = [];
  for (let i = 0; i < SPLAT_COUNT; i++) {
    // Cluster splats in an organic sculptural torus / filigree cloud
    const u = Math.random() * Math.PI * 2;
    const v = (Math.random() - 0.5) * Math.PI;
    const radius = 0.55 + Math.random() * 1.15;
    splats.push({
      x: Math.cos(u) * Math.cos(v) * radius * 1.35,
      y: Math.sin(v) * radius * 0.95,
      z: Math.sin(u) * Math.cos(v) * radius,
      rx: 18 + Math.random() * 68,       // major Gaussian axis
      ry: 7 + Math.random() * 26,        // minor Gaussian axis (anisotropic)
      angle: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.004,
      alpha: 0.06 + Math.random() * 0.24,
      spriteIdx: i % goldSprites.length,
      isUvCandidate: i % 9 === 0,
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
  }
  resizeSplatCanvas();
  window.addEventListener('resize', resizeSplatCanvas);

  let frame = 0;
  function renderLoop(now) {
    frame++;
    const t = now * 0.00045;

    if (motion.camActive && frame % 3 === 0) {
      sampleWebcamMotion();
    }

    // Smooth critically-damped tracking interpolation
    motion.x += (motion.targetX - motion.x) * 0.075;
    motion.y += (motion.targetY - motion.y) * 0.075;
    motion.energy *= 0.94;

    // Update HUD coordinate readout
    if (readoutEl && frame % 6 === 0) {
      const modeTag = motion.camActive ? 'CAM' : 'TRK';
      readoutEl.textContent = `${modeTag} X:${motion.x.toFixed(2)} Y:${motion.y.toFixed(2)} · SPLAT:${SPLAT_COUNT}`;
    }

    // Apply 3D spatial tracking to Hero Crest & Proof Bench
    if (!prefersReducedMotion) {
      if (emblemOrbit) {
        const rotY = motion.x * 14;
        const rotX = -motion.y * 12;
        emblemOrbit.style.transform = `rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg)`;
        emblemOrbit.style.setProperty('--mx', `${(50 + motion.x * 35).toFixed(1)}%`);
        emblemOrbit.style.setProperty('--my', `${(50 + motion.y * 35).toFixed(1)}%`);
      }
      if (proofObject) {
        const pRotY = motion.x * 9;
        const pRotX = -motion.y * 7;
        proofObject.style.transform = `rotateX(${pRotX.toFixed(2)}deg) rotateY(${pRotY.toFixed(2)}deg)`;
      }
      if (proofSpecular) {
        proofSpecular.style.setProperty('--sx', `${(50 + motion.x * 42).toFixed(1)}%`);
        proofSpecular.style.setProperty('--sy', `${(40 + motion.y * 42).toFixed(1)}%`);
      }
    }

    // Clear with deep obsidian
    sctx.globalCompositeOperation = 'source-over';
    sctx.fillStyle = '#070605';
    sctx.fillRect(0, 0, cw, ch);

    // Camera yaw/pitch driven by motion tracking + gentle drift + scroll
    const yaw = (prefersReducedMotion ? 0 : t * 0.55) + motion.x * 0.55 + motion.scrollRatio * 1.4;
    const pitch = motion.y * 0.42 + Math.sin(t * 0.7) * 0.08;
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch), sinP = Math.sin(pitch);

    const focal = Math.min(cw, ch) * 0.85;
    const projected = [];

    for (let i = 0; i < splats.length; i++) {
      const p = splats[i];
      // Subtle organic breathing & motion energy expansion
      const pulse = 1 + Math.sin(t * 2 + p.phase) * 0.04 + motion.energy * 0.14;
      const px = p.x * pulse;
      const py = p.y * pulse;
      const pz = p.z * pulse;

      // Rotate Y then X
      const x1 = px * cosY - pz * sinY;
      const z1 = px * sinY + pz * cosY;
      const y2 = py * cosP - z1 * sinP;
      const z2 = py * sinP + z1 * cosP + 2.65;

      if (z2 < 0.3) continue;
      const scale = focal / (z2 * 340);
      projected.push({
        sx: cw * 0.58 + x1 * focal * 0.45 / z2,
        sy: ch * 0.48 + y2 * focal * 0.45 / z2,
        z: z2,
        rx: p.rx * scale,
        ry: p.ry * scale,
        angle: p.angle + t * p.spin * 60 + motion.x * 0.3,
        alpha: p.alpha * Math.min(1, 1.9 / z2) * (1 + motion.energy * 0.55),
        sprite: (p.isUvCandidate && motion.uvAccent > 0.2) ? uvSprite : goldSprites[p.spriteIdx]
      });
    }

    // Back-to-front depth sort (authentic Gaussian Splatting compositing order)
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

    requestAnimationFrame(renderLoop);
  }
  requestAnimationFrame(renderLoop);

  /* ========================================================================
     3. INTERACTIVE FABRICATION PROOF LAB (NO T-SHIRTS!)
     ======================================================================== */
  const proofCanvas = document.getElementById('proof-canvas');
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

  // Offscreen canvas for Laser Engraving / 3D Relief pixel shader pass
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

    // 1. Substrate base gradient
    const bgGrad = pctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, pal.bg);
    bgGrad.addColorStop(1, pal.bg2);
    pctx.fillStyle = bgGrad;
    pctx.fillRect(0, 0, W, H);

    // 2. Medium-specific physical framing & texture
    if (labState.medium === 'fine-art') {
      // Gallery frame outer border
      pctx.fillStyle = '#0c0907';
      pctx.fillRect(0, 0, W, H);
      // Thin gold inner fillet
      pctx.strokeStyle = 'rgba(229, 179, 99, 0.55)';
      pctx.lineWidth = 3;
      pctx.strokeRect(32, 32, W - 64, H - 64);
      // Museum mat board
      pctx.fillStyle = labState.finish === 'obsidian' ? '#16120e' : pal.mat;
      pctx.fillRect(40, 40, W - 80, H - 80);
      // Recessed bevel window
      pctx.fillStyle = pal.bg;
      pctx.fillRect(92, 92, W - 184, H - 220);
      pctx.strokeStyle = 'rgba(229, 179, 99, 0.25)';
      pctx.lineWidth = 2;
      pctx.strokeRect(92, 92, W - 184, H - 220);
    } else if (labState.medium === 'uv-print') {
      // Glossy beveled acrylic block edge
      pctx.strokeStyle = 'rgba(139, 107, 255, 0.35)';
      pctx.lineWidth = 4;
      pctx.strokeRect(18, 18, W - 36, H - 36);
      // Subtle diagonal glass refraction stripe
      const sheen = pctx.createLinearGradient(0, 0, W, H * 0.7);
      sheen.addColorStop(0, 'rgba(255,255,255,0.08)');
      sheen.addColorStop(0.35, 'rgba(139,107,255,0.04)');
      sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
      pctx.fillStyle = sheen;
      pctx.fillRect(18, 18, W - 36, H - 36);
    } else if (labState.medium === 'laser') {
      // Subtle horizontal slate/wood grain striations
      pctx.strokeStyle = 'rgba(255,255,255,0.025)';
      pctx.lineWidth = 1;
      for (let y = 14; y < H; y += 6) {
        pctx.beginPath();
        pctx.moveTo(0, y);
        pctx.lineTo(W, y + Math.sin(y * 0.05) * 3);
        pctx.stroke();
      }
      // Corner registration brass pins
      [[38, 38], [W - 38, 38], [38, H - 38], [W - 38, H - 38]].forEach(([px, py]) => {
        pctx.beginPath();
        pctx.arc(px, py, 7, 0, Math.PI * 2);
        pctx.fillStyle = 'rgba(229, 179, 99, 0.45)';
        pctx.fill();
      });
    } else if (labState.medium === 'print-3d') {
      // Subtle additive layer lines (FDM/Resin studio build plate feel)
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

    // 3. Draw artwork with medium-specific optical treatment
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
        // Process pixels into etched burnished gold / sculpted metallic relief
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
            // High-contrast laser etch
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
            // 3D Sculpted metallic bronze relief with quantized contour bands
            const bands = Math.round(lum * 7) / 7;
            d[i] = 95 + bands * 155;
            d[i + 1] = 66 + bands * 135;
            d[i + 2] = 34 + bands * 90;
          }
        }
        fxCtx.putImageData(imgData, 0, 0);

        pctx.save();
        if (labState.medium === 'print-3d') {
          // Extruded 3D drop layers for physical relief depth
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
        // Fine Art or UV Print (full rich color)
        pctx.save();
        if (labState.medium === 'uv-print') {
          pctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
          pctx.shadowBlur = 22;
          pctx.shadowOffsetY = 8;
        }
        pctx.drawImage(labState.img, dx, dy, drawW, drawH);
        // UV spot-gloss highlight rim
        if (labState.medium === 'uv-print') {
          pctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
          pctx.lineWidth = 1.5;
          pctx.strokeRect(dx, dy, drawW, drawH);
        }
        pctx.restore();
      }
    }

    // 4. Edition Stamp / Brand Mark Footer
    pctx.save();
    pctx.fillStyle = pal.ink;
    pctx.globalAlpha = 0.85;
    pctx.font = '400 18px "Space Mono", monospace';
    pctx.textAlign = 'center';
    pctx.fillText((labState.edition || 'APPARITION STUDIOS').toUpperCase(), W / 2, H - 56);
    pctx.restore();
  }

  function setMedium(mediumKey) {
    if (!MEDIUM_META[mediumKey]) return;
    labState.medium = mediumKey;
    motion.uvAccent = mediumKey === 'uv-print' ? 1 : 0;

    document.querySelectorAll('.medium-tab').forEach((btn) => {
      const active = btn.dataset.medium === mediumKey;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    if (stageSpec) stageSpec.textContent = `MEDIUM: ${MEDIUM_META[mediumKey].label}`;
    renderProof();
  }

  document.querySelectorAll('.medium-tab').forEach((btn) => {
    btn.addEventListener('click', () => setMedium(btn.dataset.medium));
  });

  // Discipline card quick-preview links
  document.querySelectorAll('[data-select-medium]').forEach((link) => {
    link.addEventListener('click', () => setMedium(link.dataset.selectMedium));
  });

  // Substrate swatches
  document.querySelectorAll('.swatch').forEach((sw) => {
    sw.addEventListener('click', () => {
      labState.finish = sw.dataset.finish;
      document.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('is-active', s === sw));
      if (finishVal) finishVal.textContent = FINISH_PALETTES[labState.finish].name;
      renderProof();
    });
  });

  // Preset art chips
  document.querySelectorAll('.preset-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.preset-chip').forEach((c) => c.classList.toggle('is-active', c === chip));
      uploadStatus.textContent = `Loaded studio sample: ${chip.textContent}`;
      loadArtImage(chip.dataset.preset, chip.textContent);
    });
  });

  // File upload + drag & drop
  function handleFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      document.querySelectorAll('.preset-chip').forEach((c) => c.classList.remove('is-active'));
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
    if (scaleVal) scaleVal.textContent = `${scaleInput.value}%`;
    renderProof();
  });

  // Animated Fabrication Pass (UV Cure / Laser Etch / Archival Print Sweep)
  function triggerFabricationPass() {
    if (!proofBeam) return;
    proofBeam.classList.remove('is-running', 'is-uv');
    void proofBeam.offsetWidth; // restart animation
    if (labState.medium === 'uv-print') proofBeam.classList.add('is-uv');
    proofBeam.classList.add('is-running');

    const statusText = {
      'fine-art': 'LAYING ARCHIVAL PIGMENT...',
      'uv-print': 'UV LAMP CURING PASS...',
      'laser': 'LASER ENGRAVING VECTOR...',
      'print-3d': 'BUILDING 3D RELIEF LAYERS...'
    }[labState.medium];

    if (stageStatus) stageStatus.textContent = statusText;
    motion.energy = 0.85; // pulse the Gaussian splat field during pass

    setTimeout(() => {
      if (stageStatus) stageStatus.textContent = 'PROOF READY';
    }, 1350);
  }

  runPassBtn?.addEventListener('click', triggerFabricationPass);

  // Pipe current Proof Lab configuration straight into the Quote Form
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
    document.getElementById('commission')?.scrollIntoView({ behavior: 'smooth' });
  });

  // Quote Form mailto builder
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

  // Initialize Proof Lab with the official crest
  loadArtImage('images/crest.png', 'Apparition Crest');
})();
