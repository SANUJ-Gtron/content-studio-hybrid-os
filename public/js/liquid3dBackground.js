/* ============================================================================
   Content Studio — Interaction-Driven 3D Liquid-Flow & Bokeh Engine (Zero Autoplay)
   - 100% self-generated in code (zero external images, videos, or CDN scripts)
   - STRICTLY INTERACTION-DRIVEN: Zero time-incrementing autoplay loops.
     Motion responds ONLY to real pointer movement, card hover, scroll/wheel,
     touch swipe, resize, or theme changes via damped linear interpolation (lerp 0.10).
   - AUTO-PAUSE ON IDLE (0% idle CPU/GPU): requestAnimationFrame stops completely
     as soon as all axes settle within < 0.001 of their target.
   - Mobile-scaled & prefers-reduced-motion aware for 60fps performance.
   ============================================================================ */

const LIQUID_PALETTES = {
  amber: {
    dark: {
      ribbonA: [34, 68, 128],     // Obsidian Indigo
      ribbonB: [242, 212, 114],   // Liquid Champagne-Gold
      ribbonC: [28, 118, 134],    // Deep Dusk Teal
      specular: [255, 240, 184],
      bokehA: [245, 208, 97],
      bokehB: [106, 190, 228],
      shimmer: [245, 210, 104],
      alphaScale: 1
    },
    light: {
      ribbonA: [118, 166, 228],
      ribbonB: [212, 164, 64],
      ribbonC: [86, 162, 180],
      specular: [255, 252, 240],
      bokehA: [194, 138, 36],
      bokehB: [88, 148, 224],
      shimmer: [212, 168, 76],
      alphaScale: 0.68
    }
  },
  obsidian: {
    dark: {
      ribbonA: [28, 56, 128],     // Midnight Cobalt
      ribbonB: [96, 165, 250],    // Electric Sapphire
      ribbonC: [79, 70, 229],     // Deep Indigo Prism
      specular: [198, 224, 255],
      bokehA: [96, 165, 250],
      bokehB: [129, 140, 248],
      shimmer: [125, 190, 255],
      alphaScale: 1
    },
    light: {
      ribbonA: [106, 156, 238],
      ribbonB: [59, 130, 246],
      ribbonC: [129, 140, 248],
      specular: [240, 248, 255],
      bokehA: [37, 99, 235],
      bokehB: [99, 102, 241],
      shimmer: [96, 165, 250],
      alphaScale: 0.64
    }
  },
  graphite: {
    dark: {
      ribbonA: [62, 72, 92],      // Smoked Titanium
      ribbonB: [228, 228, 236],   // Liquid Platinum
      ribbonC: [108, 124, 148],   // Cool Slate
      specular: [255, 255, 255],
      bokehA: [228, 228, 234],
      bokehB: [148, 163, 184],
      shimmer: [226, 232, 240],
      alphaScale: 0.96
    },
    light: {
      ribbonA: [148, 163, 184],
      ribbonB: [92, 108, 132],
      ribbonC: [182, 196, 214],
      specular: [255, 255, 255],
      bokehA: [71, 85, 105],
      bokehB: [148, 163, 184],
      shimmer: [148, 163, 184],
      alphaScale: 0.62
    }
  },
  aurora: {
    dark: {
      ribbonA: [16, 84, 90],      // Abyssal Teal
      ribbonB: [45, 212, 191],    // Luminous Aurora Mint
      ribbonC: [16, 152, 120],    // Deep Emerald Lake
      specular: [176, 246, 214],
      bokehA: [45, 212, 191],
      bokehB: [52, 211, 153],
      shimmer: [94, 234, 212],
      alphaScale: 1
    },
    light: {
      ribbonA: [88, 190, 188],
      ribbonB: [15, 148, 136],
      ribbonC: [48, 184, 150],
      specular: [236, 253, 245],
      bokehA: [13, 148, 136],
      bokehB: [16, 185, 129],
      shimmer: [45, 212, 191],
      alphaScale: 0.64
    }
  }
};

function clonePalette(p) {
  return {
    ribbonA: [...p.ribbonA],
    ribbonB: [...p.ribbonB],
    ribbonC: [...p.ribbonC],
    specular: [...p.specular],
    bokehA: [...p.bokehA],
    bokehB: [...p.bokehB],
    shimmer: [...p.shimmer],
    alphaScale: p.alphaScale
  };
}

function getPaletteTarget(accent, isNight) {
  const family = LIQUID_PALETTES[accent] || LIQUID_PALETTES.amber;
  return isNight === false ? family.light : family.dark;
}

function lerpChannel(cur, tgt, rate) {
  return cur + (tgt - cur) * rate;
}

function lerpRgb(curArr, tgtArr, rate) {
  let maxDelta = 0;
  for (let i = 0; i < 3; i += 1) {
    const next = lerpChannel(curArr[i], tgtArr[i], rate);
    maxDelta = Math.max(maxDelta, Math.abs(tgtArr[i] - next));
    curArr[i] = next;
  }
  return maxDelta;
}

function rgbaStr(rgb, a) {
  return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

let liquidEngineState = null;

export function setLiquid3DTheme(accent = 'amber', isNight = true) {
  if (!liquidEngineState) return;
  liquidEngineState.targetPalette = getPaletteTarget(accent, isNight);
  liquidEngineState.isNight = Boolean(isNight);
  if (liquidEngineState.reducedMotion) {
    liquidEngineState.curPalette = clonePalette(liquidEngineState.targetPalette);
    liquidEngineState.renderSingleFrame();
    return;
  }
  liquidEngineState.wake();
}

export function initLiquid3DBackground({ accent = 'amber', isNight = true } = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const canvas = document.getElementById('liquid-3d-canvas');
  if (!canvas) return null;
  const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
  if (!ctx) return null;

  const reducedMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const finePointer = Boolean(window.matchMedia && window.matchMedia('(pointer: fine)').matches);
  const mountainLayer = document.getElementById('dusk-mountain-panorama');
  const orb1 = document.querySelector('#glass-backdrop .orb-1');
  const orb2 = document.querySelector('#glass-backdrop .orb-2');
  const orb3 = document.querySelector('#glass-backdrop .orb-3');

  const IDLE_EPSILON = 0.001;
  const LERP_FACTOR = 0.10; // Damped smooth interpolation (0.08–0.12)

  const state = {
    canvas,
    ctx,
    width: window.innerWidth || 1280,
    height: window.innerHeight || 800,
    dpr: 1,
    isMobile: (window.innerWidth || 1280) < 768,
    reducedMotion,
    isNight: Boolean(isNight),
    curPalette: clonePalette(getPaletteTarget(accent, isNight)),
    targetPalette: getPaletteTarget(accent, isNight),

    // Strictly interaction-driven coordinates (zero time-based drift!)
    targetX: 0,
    currentX: 0,
    targetY: 0,
    currentY: 0,
    targetScroll: 0,
    currentScroll: 0,
    targetPhase: 0,
    currentPhase: 0,
    targetHoverBoost: 0,
    currentHoverBoost: 0,
    lastPointerClientX: null,
    lastPointerClientY: null,
    lastScrollY: window.scrollY || 0,

    particles: [],
    rafId: 0,
    running: false,
    frameCount: 0,
    lastTs: 0,
    renderSingleFrame: null,
    wake: null
  };

  // Deterministic pseudo-random bokeh layout so initial load is serene, balanced & never jitters
  function seedParticles() {
    const count = state.isMobile ? 20 : 48;
    const list = [];
    for (let i = 0; i < count; i += 1) {
      const s1 = Math.sin((i + 1) * 12.9898) * 43758.5453;
      const r1 = s1 - Math.floor(s1);
      const s2 = Math.sin((i + 1) * 78.233) * 24634.6345;
      const r2 = s2 - Math.floor(s2);
      const s3 = Math.sin((i + 1) * 39.425) * 19384.1234;
      const r3 = s3 - Math.floor(s3);
      const depth = 0.22 + r3 * 0.88; // 0.22 (far) .. 1.10 (near)
      list.push({
        baseX: (r1 - 0.5) * 1.92,
        baseY: (r2 - 0.5) * 1.45,
        z: depth,
        size: (1.8 + r3 * 4.6) * (state.isMobile ? 0.84 : 1),
        phase: (r1 + r2) * Math.PI * 2,
        warm: i % 3 !== 0
      });
    }
    state.particles = list;
  }

  function resize() {
    const w = Math.max(320, window.innerWidth || 1280);
    const h = Math.max(480, window.innerHeight || 800);
    const mobileNow = w < 768;
    const maxDpr = mobileNow ? 1.25 : 1.75;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);

    state.width = w;
    state.height = h;
    state.dpr = dpr;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (mobileNow !== state.isMobile || state.particles.length === 0) {
      state.isMobile = mobileNow;
      seedParticles();
    }
    renderFrame();
  }

  /**
   * 3D Perspective projection responding strictly to damped pointer (currentX, currentY)
   * and scroll depth (currentScroll).
   */
  function project3D(nx, ny, nz) {
    const fov = 1.68;
    const camX = state.currentX * 0.18;
    const camY = state.currentY * 0.12 + state.currentScroll * 0.22;
    const depth = Math.max(0.45, nz);
    const scale = fov / depth;
    return {
      x: state.width * 0.5 + (nx - camX) * state.width * 0.44 * scale,
      y: state.height * 0.54 + (ny - camY) * state.height * 0.36 * scale,
      scale
    };
  }

  function drawLiquidRibbon(phase, config, colorRgb, specRgb, alphaScale) {
    const segments = state.isMobile ? 22 : 42;
    const topPts = [];
    const botPts = [];
    const hoverAmpBoost = 1 + state.currentHoverBoost * 0.16;
    const bendBias = state.currentX * 0.18 + state.currentScroll * 0.45;

    for (let i = 0; i <= segments; i += 1) {
      const u = i / segments;
      const nx = (u - 0.5) * 2.85;
      const zCenter = config.baseZ + Math.sin(u * Math.PI * 2.0 + phase * config.speed + config.phase) * 0.26;
      const wave1 = Math.sin(nx * config.freq + phase * config.speed + config.phase + bendBias) * config.amp * hoverAmpBoost;
      const wave2 = Math.cos(nx * (config.freq * 0.62) - phase * (config.speed * 0.72) + config.phase * 1.35 + state.currentY * 0.28) * (config.amp * 0.52);
      const nyCenter = config.baseY + wave1 + wave2;
      const thickness = config.thickness * (0.76 + 0.28 * Math.sin(u * Math.PI * 2.6 + phase * 0.55 + config.phase));

      const pTop = project3D(nx, nyCenter - thickness, zCenter - 0.08);
      const pBot = project3D(nx, nyCenter + thickness, zCenter + 0.12);
      topPts.push(pTop);
      botPts.push(pBot);
    }

    ctx.beginPath();
    ctx.moveTo(topPts[0].x, topPts[0].y);
    for (let i = 1; i < topPts.length; i += 1) {
      const prev = topPts[i - 1];
      const cur = topPts[i];
      ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + cur.x) * 0.5, (prev.y + cur.y) * 0.5);
    }
    ctx.lineTo(topPts[topPts.length - 1].x, topPts[topPts.length - 1].y);

    for (let i = botPts.length - 1; i >= 0; i -= 1) {
      const cur = botPts[i];
      if (i === botPts.length - 1) {
        ctx.lineTo(cur.x, cur.y);
      } else {
        const next = botPts[i + 1];
        ctx.quadraticCurveTo(next.x, next.y, (next.x + cur.x) * 0.5, (next.y + cur.y) * 0.5);
      }
    }
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, state.height * 0.14, state.width, state.height * 0.88);
    const aPeak = config.opacity * alphaScale * (1 + state.currentHoverBoost * 0.18);
    grad.addColorStop(0, rgbaStr(colorRgb, aPeak * 0.14));
    grad.addColorStop(0.28, rgbaStr(colorRgb, aPeak * 0.94));
    grad.addColorStop(0.55, rgbaStr(specRgb, aPeak * 0.52));
    grad.addColorStop(0.80, rgbaStr(colorRgb, aPeak * 0.86));
    grad.addColorStop(1, rgbaStr(colorRgb, aPeak * 0.12));

    ctx.fillStyle = grad;
    ctx.fill();

    // Specular metallic-glass crest rim
    ctx.beginPath();
    ctx.moveTo(topPts[0].x, topPts[0].y);
    for (let i = 1; i < topPts.length; i += 1) {
      const prev = topPts[i - 1];
      const cur = topPts[i];
      ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + cur.x) * 0.5, (prev.y + cur.y) * 0.5);
    }
    const strokeGrad = ctx.createLinearGradient(0, 0, state.width, 0);
    const specBoost = 1 + state.currentHoverBoost * 0.35;
    strokeGrad.addColorStop(0, rgbaStr(specRgb, 0));
    strokeGrad.addColorStop(0.32, rgbaStr(specRgb, 0.36 * alphaScale * specBoost));
    strokeGrad.addColorStop(0.58, rgbaStr(specRgb, 0.58 * alphaScale * specBoost));
    strokeGrad.addColorStop(1, rgbaStr(specRgb, 0));
    ctx.strokeStyle = strokeGrad;
    ctx.lineWidth = config.rimWidth;
    ctx.stroke();
  }

  function drawLakeHorizonShimmer(phase, pal) {
    const horizonY = state.height * (0.68 - state.currentScroll * 0.04);
    const count = state.isMobile ? 8 : 14;
    const cx = state.width * (0.52 + state.currentX * 0.08);

    for (let i = 0; i < count; i += 1) {
      const frac = i / Math.max(1, count - 1);
      const y = horizonY + frac * (state.height * 0.28);
      const drift = Math.sin(phase * (0.65 + frac * 0.4) + i * 1.35) * (16 + frac * 30);
      const halfW = (30 + frac * 114) * (0.82 + 0.18 * Math.cos(phase * 0.8 + i));
      const alpha = (0.16 - frac * 0.095) * pal.alphaScale;
      if (alpha <= 0.008) continue;

      const g = ctx.createLinearGradient(cx + drift - halfW, y, cx + drift + halfW, y);
      g.addColorStop(0, rgbaStr(pal.shimmer, 0));
      g.addColorStop(0.5, rgbaStr(pal.shimmer, alpha));
      g.addColorStop(1, rgbaStr(pal.shimmer, 0));

      ctx.fillStyle = g;
      ctx.fillRect(cx + drift - halfW, y, halfW * 2, 1.4 + frac * 1.1);
    }
  }

  function drawBokehParticles(phase, pal) {
    const particles = state.particles;
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      // Strictly interaction-driven 3D parallax offset (no time drift)
      const px = p.baseX + Math.sin(phase * 0.45 + p.phase) * 0.045 * p.z - state.currentX * 0.16 * p.z;
      const py = p.baseY + Math.cos(phase * 0.35 + p.phase) * 0.035 * p.z - state.currentY * 0.12 * p.z - state.currentScroll * 0.32 * p.z;

      const sx = state.width * 0.5 + px * state.width * 0.52;
      const sy = state.height * 0.5 + py * state.height * 0.54;
      const r = p.size * (0.68 + p.z * 0.92);
      const rgb = p.warm ? pal.bokehA : pal.bokehB;
      const alpha = (0.16 + p.z * 0.34) * pal.alphaScale * (1 + state.currentHoverBoost * 0.15);

      const glowR = r * 4.2;
      const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, glowR);
      grad.addColorStop(0, rgbaStr(pal.specular, Math.min(0.88, alpha * 1.35)));
      grad.addColorStop(0.30, rgbaStr(rgb, alpha));
      grad.addColorStop(1, rgbaStr(rgb, 0));

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const RIBBONS = [
    { baseY: -0.32, baseZ: 2.02, amp: 0.16, freq: 1.85, speed: 0.65, phase: 0.3, thickness: 0.18, opacity: 0.27, rimWidth: 1.15, key: 'ribbonA' },
    { baseY: -0.02, baseZ: 1.62, amp: 0.19, freq: 2.20, speed: 0.85, phase: 2.1, thickness: 0.14, opacity: 0.22, rimWidth: 1.30, key: 'ribbonC' },
    { baseY: 0.18,  baseZ: 1.36, amp: 0.17, freq: 2.50, speed: 0.78, phase: 4.0, thickness: 0.11, opacity: 0.25, rimWidth: 1.45, key: 'ribbonB' },
    { baseY: 0.45,  baseZ: 1.80, amp: 0.12, freq: 1.62, speed: 0.52, phase: 5.2, thickness: 0.16, opacity: 0.18, rimWidth: 1.00, key: 'ribbonA' }
  ];

  function renderFrame() {
    state.frameCount += 1;

    // Gentle interaction-driven parallax on Layer A procedural dusk mountain SVG & ambient orbs
    if (mountainLayer && !state.reducedMotion) {
      const mx = (-state.currentX * 18).toFixed(2);
      const my = (-state.currentY * 12 - state.currentScroll * 26).toFixed(2);
      mountainLayer.style.transform = `translate3d(${mx}px, ${my}px, 0) scale(1.055)`;
    }
    if (!state.reducedMotion) {
      if (orb1) orb1.style.transform = `translate3d(${(state.currentX * 26).toFixed(1)}px, ${(state.currentY * 18 - state.currentScroll * 22).toFixed(1)}px, 0)`;
      if (orb2) orb2.style.transform = `translate3d(${(-state.currentX * 22).toFixed(1)}px, ${(-state.currentY * 16 + state.currentScroll * 18).toFixed(1)}px, 0)`;
      if (orb3) orb3.style.transform = `translate3d(${(state.currentX * 16).toFixed(1)}px, ${(-state.currentScroll * 28).toFixed(1)}px, 0)`;
    }

    const pal = state.curPalette;
    ctx.clearRect(0, 0, state.width, state.height);

    ctx.save();
    ctx.globalCompositeOperation = state.isNight ? 'lighter' : 'source-over';
    for (let i = 0; i < RIBBONS.length; i += 1) {
      const cfg = RIBBONS[i];
      drawLiquidRibbon(state.currentPhase, cfg, pal[cfg.key], pal.specular, pal.alphaScale);
    }
    ctx.restore();

    drawLakeHorizonShimmer(state.currentPhase, pal);

    ctx.save();
    ctx.globalCompositeOperation = state.isNight ? 'lighter' : 'source-over';
    drawBokehParticles(state.currentPhase, pal);
    ctx.restore();
  }

  function stepInterpolation(ts) {
    state.rafId = 0;
    const dt = state.lastTs ? Math.min(48, Math.max(8, ts - state.lastTs)) : 16.67;
    state.lastTs = ts;
    const alpha = 1 - Math.pow(1 - LERP_FACTOR, dt / 16.67);

    // Damped interpolation strictly toward real user interaction targets
    state.currentX = lerpChannel(state.currentX, state.targetX, alpha);
    state.currentY = lerpChannel(state.currentY, state.targetY, alpha);
    state.currentScroll = lerpChannel(state.currentScroll, state.targetScroll, alpha);
    state.currentPhase = lerpChannel(state.currentPhase, state.targetPhase, alpha);
    state.currentHoverBoost = lerpChannel(state.currentHoverBoost, state.targetHoverBoost, alpha);

    // Smooth palette transition when user clicks a theme chip / Night switch
    const pal = state.curPalette;
    const tgt = state.targetPalette;
    const maxRgbDelta = Math.max(
      lerpRgb(pal.ribbonA, tgt.ribbonA, alpha),
      lerpRgb(pal.ribbonB, tgt.ribbonB, alpha),
      lerpRgb(pal.ribbonC, tgt.ribbonC, alpha),
      lerpRgb(pal.specular, tgt.specular, alpha),
      lerpRgb(pal.bokehA, tgt.bokehA, alpha),
      lerpRgb(pal.bokehB, tgt.bokehB, alpha),
      lerpRgb(pal.shimmer, tgt.shimmer, alpha)
    );
    pal.alphaScale = lerpChannel(pal.alphaScale, tgt.alphaScale, alpha);

    const maxMotionDelta = Math.max(
      Math.abs(state.targetX - state.currentX),
      Math.abs(state.targetY - state.currentY),
      Math.abs(state.targetScroll - state.currentScroll),
      Math.abs(state.targetPhase - state.currentPhase),
      Math.abs(state.targetHoverBoost - state.currentHoverBoost),
      Math.abs(tgt.alphaScale - pal.alphaScale)
    );

    const settled = maxMotionDelta < IDLE_EPSILON && maxRgbDelta < 0.25;
    if (settled) {
      // Snap cleanly to exact target and PAUSE RAF COMPLETELY (0% idle CPU/GPU)
      state.currentX = state.targetX;
      state.currentY = state.targetY;
      state.currentScroll = state.targetScroll;
      state.currentPhase = state.targetPhase;
      state.currentHoverBoost = state.targetHoverBoost;
      state.curPalette = clonePalette(tgt);
      state.running = false;
      state.lastTs = 0;
      renderFrame();
      return;
    }

    renderFrame();
    state.rafId = requestAnimationFrame(stepInterpolation);
  }

  function wake() {
    if (state.reducedMotion || document.hidden) return;
    if (!state.running) {
      state.running = true;
      state.lastTs = 0;
      state.rafId = requestAnimationFrame(stepInterpolation);
    }
  }

  function stop() {
    state.running = false;
    state.lastTs = 0;
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
  }

  state.renderSingleFrame = renderFrame;
  state.wake = wake;
  liquidEngineState = state;

  // Expose read-only diagnostics so QA & dev tools can verify 0 idle RAF loops
  window.__liquid3DState = {
    get isRunning() { return state.running; },
    get frameCount() { return state.frameCount; },
    get currentX() { return Number(state.currentX.toFixed(4)); },
    get currentY() { return Number(state.currentY.toFixed(4)); },
    get currentScroll() { return Number(state.currentScroll.toFixed(4)); }
  };

  // Initial static sculptural render (ZERO autoplay loop started on boot!)
  resize();

  window.addEventListener('resize', resize, { passive: true });

  // Scroll & wheel interaction drives vertical parallax + liquid wave phase
  const onScrollChange = () => {
    const curY = window.scrollY || 0;
    const maxS = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const deltaY = curY - state.lastScrollY;
    state.lastScrollY = curY;
    state.targetScroll = Math.min(1, Math.max(0, curY / maxS));
    state.targetPhase += Math.max(-0.35, Math.min(0.35, deltaY * 0.0022));
    wake();
  };
  window.addEventListener('scroll', onScrollChange, { passive: true });
  window.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > 0.5) {
      state.targetPhase += Math.max(-0.22, Math.min(0.22, e.deltaY * 0.0014));
      wake();
    }
  }, { passive: true });

  // Mobile touch swipe gentle parallax
  let lastTouchY = null;
  window.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches[0]) lastTouchY = e.touches[0].clientY;
  }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (!e.touches || !e.touches[0]) return;
    const ty = e.touches[0].clientY;
    if (lastTouchY !== null) {
      const dy = lastTouchY - ty;
      state.targetPhase += Math.max(-0.20, Math.min(0.20, dy * 0.0025));
      wake();
    }
    lastTouchY = ty;
  }, { passive: true });

  if (finePointer) {
    document.addEventListener('pointermove', (e) => {
      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      state.targetX = nx;
      state.targetY = ny;

      if (state.lastPointerClientX !== null && state.lastPointerClientY !== null) {
        const dx = e.clientX - state.lastPointerClientX;
        const dy = e.clientY - state.lastPointerClientY;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.5) {
          state.targetPhase += Math.min(0.18, dist * 0.0016) * (dx >= 0 ? 1 : -1);
        }
      }
      state.lastPointerClientX = e.clientX;
      state.lastPointerClientY = e.clientY;

      const overCard = Boolean(e.target && e.target.closest && e.target.closest('.kpi-tile, .card, .lead-card, .plan-card, .crm-row-card, .health-monitor-card, .inspector-row'));
      state.targetHoverBoost = overCard ? 1 : 0;
      wake();
    }, { passive: true });

    document.addEventListener('pointerleave', () => {
      state.targetHoverBoost = 0;
      wake();
    }, { passive: true });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  });

  return { setTheme: setLiquid3DTheme, wake, stop };
}
