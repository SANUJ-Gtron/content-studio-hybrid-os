/* ============================================================================
   Content Studio — Autonomous 3D Liquid-Flow & Bokeh Particle Engine
   - 100% self-generated in code (zero external images, videos, or CDN scripts)
   - Real 3D perspective projection for flowing liquid-metal/glass ribbons,
     luminous 3D bokeh particles, and reflective lake horizon shimmer
   - Smooth live RGB palette interpolation across Amber, Obsidian, Graphite,
     Aurora, and Night Mode ON/OFF (Light Glass)
   - Mobile-scaled & prefers-reduced-motion aware for silky 60fps performance
   ============================================================================ */

const LIQUID_PALETTES = {
  amber: {
    dark: {
      ribbonA: [30, 58, 108],     // Obsidian Indigo
      ribbonB: [236, 208, 111],   // Liquid Champagne-Gold
      ribbonC: [26, 102, 118],    // Deep Dusk Teal
      specular: [255, 238, 174],  // Gold Specular Rim
      bokehA: [245, 208, 97],     // Warm Champagne Bokeh
      bokehB: [94, 176, 214],     // Lake Mist Blue Bokeh
      shimmer: [245, 210, 104],
      alphaScale: 1
    },
    light: {
      ribbonA: [125, 168, 224],
      ribbonB: [212, 166, 72],
      ribbonC: [98, 166, 182],
      specular: [255, 250, 235],
      bokehA: [194, 138, 36],
      bokehB: [96, 152, 220],
      shimmer: [212, 168, 76],
      alphaScale: 0.56
    }
  },
  obsidian: {
    dark: {
      ribbonA: [24, 48, 112],     // Midnight Cobalt
      ribbonB: [96, 165, 250],    // Electric Sapphire
      ribbonC: [79, 70, 229],     // Deep Indigo Prism
      specular: [191, 219, 254],
      bokehA: [96, 165, 250],
      bokehB: [129, 140, 248],
      shimmer: [125, 190, 255],
      alphaScale: 1
    },
    light: {
      ribbonA: [110, 158, 238],
      ribbonB: [59, 130, 246],
      ribbonC: [129, 140, 248],
      specular: [240, 248, 255],
      bokehA: [37, 99, 235],
      bokehB: [99, 102, 241],
      shimmer: [96, 165, 250],
      alphaScale: 0.54
    }
  },
  graphite: {
    dark: {
      ribbonA: [54, 62, 78],      // Smoked Titanium
      ribbonB: [228, 228, 234],   // Liquid Platinum
      ribbonC: [100, 116, 139],   // Slate Mist
      specular: [255, 255, 255],
      bokehA: [228, 228, 234],
      bokehB: [148, 163, 184],
      shimmer: [226, 232, 240],
      alphaScale: 0.94
    },
    light: {
      ribbonA: [148, 163, 184],
      ribbonB: [100, 116, 139],
      ribbonC: [186, 198, 214],
      specular: [255, 255, 255],
      bokehA: [71, 85, 105],
      bokehB: [148, 163, 184],
      shimmer: [148, 163, 184],
      alphaScale: 0.52
    }
  },
  aurora: {
    dark: {
      ribbonA: [14, 72, 76],      // Abyssal Teal
      ribbonB: [45, 212, 191],    // Luminous Aurora Mint
      ribbonC: [16, 142, 114],    // Deep Emerald Lake
      specular: [167, 243, 208],
      bokehA: [45, 212, 191],
      bokehB: [52, 211, 153],
      shimmer: [94, 234, 212],
      alphaScale: 1
    },
    light: {
      ribbonA: [94, 192, 188],
      ribbonB: [15, 148, 136],
      ribbonC: [52, 186, 152],
      specular: [236, 253, 245],
      bokehA: [13, 148, 136],
      bokehB: [16, 185, 129],
      shimmer: [45, 212, 191],
      alphaScale: 0.54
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
  curArr[0] = lerpChannel(curArr[0], tgtArr[0], rate);
  curArr[1] = lerpChannel(curArr[1], tgtArr[1], rate);
  curArr[2] = lerpChannel(curArr[2], tgtArr[2], rate);
}

function rgbaStr(rgb, a) {
  return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

let liquidEngineState = null;

export function setLiquid3DTheme(accent = 'amber', isNight = true) {
  if (!liquidEngineState) return;
  liquidEngineState.targetPalette = getPaletteTarget(accent, isNight);
  liquidEngineState.isNight = Boolean(isNight);
  if (liquidEngineState.reducedMotion && typeof liquidEngineState.renderSingleFrame === 'function') {
    liquidEngineState.curPalette = clonePalette(liquidEngineState.targetPalette);
    liquidEngineState.renderSingleFrame(0);
  }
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
    mouseNx: 0,
    mouseNy: 0,
    smoothMx: 0,
    smoothMy: 0,
    scrollNorm: 0,
    particles: [],
    rafId: 0,
    running: false,
    t: 0,
    lastTs: 0,
    renderSingleFrame: null
  };

  function seedParticles() {
    const count = state.isMobile ? 22 : 52;
    const list = [];
    for (let i = 0; i < count; i += 1) {
      const depth = 0.18 + Math.random() * 0.92; // 0.18 (far) .. 1.1 (near)
      list.push({
        x: (Math.random() - 0.5) * 1.9,
        y: (Math.random() - 0.5) * 1.4,
        z: depth,
        vx: (Math.random() - 0.5) * 0.00028,
        vy: -(0.00018 + Math.random() * 0.00038) * depth,
        vz: (Math.random() - 0.5) * 0.00015,
        size: (1.6 + Math.random() * 4.4) * (state.isMobile ? 0.85 : 1),
        phase: Math.random() * Math.PI * 2,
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
    if (state.reducedMotion) {
      renderFrame(0);
    }
  }

  /**
   * Project 3D coordinates (nx in [-1.4, 1.4], ny in [-1, 1], z in [0.6, 3.0])
   * into screen coordinates with gentle camera sway & mouse depth tilt.
   */
  function project3D(nx, ny, nz) {
    const fov = 1.68;
    const camX = state.smoothMx * 0.14;
    const camY = state.smoothMy * 0.09 + state.scrollNorm * 0.12;
    const depth = Math.max(0.45, nz);
    const scale = fov / depth;
    return {
      x: state.width * 0.5 + (nx - camX) * state.width * 0.44 * scale,
      y: state.height * 0.54 + (ny - camY) * state.height * 0.36 * scale,
      scale
    };
  }

  function drawLiquidRibbon(time, config, colorRgb, specRgb, alphaScale) {
    const segments = state.isMobile ? 24 : 44;
    const topPts = [];
    const botPts = [];

    for (let i = 0; i <= segments; i += 1) {
      const u = i / segments;
      const nx = (u - 0.5) * 2.85;
      const zCenter = config.baseZ + Math.sin(u * Math.PI * 2.0 + time * config.speed + config.phase) * 0.28;
      const wave1 = Math.sin(nx * config.freq + time * config.speed + config.phase) * config.amp;
      const wave2 = Math.cos(nx * (config.freq * 0.58) - time * (config.speed * 0.72) + config.phase * 1.4) * (config.amp * 0.55);
      const nyCenter = config.baseY + wave1 + wave2;
      const thickness = config.thickness * (0.72 + 0.35 * Math.sin(u * Math.PI * 3 + time * 0.8 + config.phase));

      const pTop = project3D(nx, nyCenter - thickness, zCenter - 0.08);
      const pBot = project3D(nx, nyCenter + thickness, zCenter + 0.12);
      topPts.push(pTop);
      botPts.push(pBot);
    }

    // Translucent volumetric liquid ribbon body
    ctx.beginPath();
    ctx.moveTo(topPts[0].x, topPts[0].y);
    for (let i = 1; i < topPts.length; i += 1) {
      const prev = topPts[i - 1];
      const cur = topPts[i];
      ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + cur.x) * 0.5, (prev.y + cur.y) * 0.5);
    }
    const lastTop = topPts[topPts.length - 1];
    ctx.lineTo(lastTop.x, lastTop.y);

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

    const grad = ctx.createLinearGradient(0, state.height * 0.18, state.width, state.height * 0.86);
    const aPeak = config.opacity * alphaScale;
    grad.addColorStop(0, rgbaStr(colorRgb, aPeak * 0.12));
    grad.addColorStop(0.28, rgbaStr(colorRgb, aPeak * 0.92));
    grad.addColorStop(0.55, rgbaStr(specRgb, aPeak * 0.48));
    grad.addColorStop(0.80, rgbaStr(colorRgb, aPeak * 0.84));
    grad.addColorStop(1, rgbaStr(colorRgb, aPeak * 0.10));

    ctx.fillStyle = grad;
    ctx.fill();

    // Specular metallic-glass top edge filament
    ctx.beginPath();
    ctx.moveTo(topPts[0].x, topPts[0].y);
    for (let i = 1; i < topPts.length; i += 1) {
      const prev = topPts[i - 1];
      const cur = topPts[i];
      ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + cur.x) * 0.5, (prev.y + cur.y) * 0.5);
    }
    const strokeGrad = ctx.createLinearGradient(0, 0, state.width, 0);
    strokeGrad.addColorStop(0, rgbaStr(specRgb, 0));
    strokeGrad.addColorStop(0.32, rgbaStr(specRgb, 0.34 * alphaScale));
    strokeGrad.addColorStop(0.58, rgbaStr(specRgb, 0.54 * alphaScale));
    strokeGrad.addColorStop(1, rgbaStr(specRgb, 0));
    ctx.strokeStyle = strokeGrad;
    ctx.lineWidth = config.rimWidth;
    ctx.stroke();
  }

  function drawLakeHorizonShimmer(time, pal) {
    const horizonY = state.height * 0.68;
    const count = state.isMobile ? 9 : 16;
    const cx = state.width * (0.52 + state.smoothMx * 0.06);

    for (let i = 0; i < count; i += 1) {
      const frac = i / Math.max(1, count - 1);
      const y = horizonY + frac * (state.height * 0.30);
      const drift = Math.sin(time * (0.8 + frac * 0.6) + i * 1.35) * (18 + frac * 34);
      const halfW = (28 + frac * 110) * (0.78 + 0.25 * Math.cos(time * 1.1 + i));
      const alpha = (0.14 - frac * 0.09) * pal.alphaScale * (0.65 + 0.35 * Math.sin(time * 1.4 + i * 0.9));
      if (alpha <= 0.008) continue;

      const g = ctx.createLinearGradient(cx + drift - halfW, y, cx + drift + halfW, y);
      g.addColorStop(0, rgbaStr(pal.shimmer, 0));
      g.addColorStop(0.5, rgbaStr(pal.shimmer, alpha));
      g.addColorStop(1, rgbaStr(pal.shimmer, 0));

      ctx.fillStyle = g;
      ctx.fillRect(cx + drift - halfW, y, halfW * 2, 1.35 + frac * 1.1);
    }
  }

  function drawBokehParticles(time, dt, pal) {
    const particles = state.particles;
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      if (!state.reducedMotion) {
        p.x += p.vx * dt + Math.sin(time * 0.45 + p.phase) * 0.00018;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y < -0.95) {
          p.y = 0.92;
          p.x = (Math.random() - 0.5) * 1.9;
        }
        if (p.x < -1.15) p.x = 1.15;
        if (p.x > 1.15) p.x = -1.15;
        if (p.z < 0.22) { p.z = 0.22; p.vz = Math.abs(p.vz); }
        if (p.z > 1.08) { p.z = 1.08; p.vz = -Math.abs(p.vz); }
      }

      const sx = state.width * 0.5 + (p.x - state.smoothMx * 0.10 * p.z) * state.width * 0.52;
      const sy = state.height * 0.5 + (p.y - state.smoothMy * 0.08 * p.z - state.scrollNorm * 0.14 * p.z) * state.height * 0.54;
      const twinkle = 0.55 + 0.45 * Math.sin(time * 1.45 + p.phase);
      const r = p.size * (0.65 + p.z * 0.95);
      const rgb = p.warm ? pal.bokehA : pal.bokehB;
      const alpha = (0.14 + p.z * 0.34) * twinkle * pal.alphaScale;

      const glowR = r * 4.2;
      const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, glowR);
      grad.addColorStop(0, rgbaStr(pal.specular, Math.min(0.85, alpha * 1.35)));
      grad.addColorStop(0.28, rgbaStr(rgb, alpha));
      grad.addColorStop(1, rgbaStr(rgb, 0));

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const RIBBONS = [
    { baseY: -0.34, baseZ: 2.05, amp: 0.16, freq: 1.85, speed: 0.32, phase: 0.2, thickness: 0.17, opacity: 0.24, rimWidth: 1.1, key: 'ribbonA' },
    { baseY: -0.02, baseZ: 1.65, amp: 0.20, freq: 2.25, speed: 0.44, phase: 2.1, thickness: 0.13, opacity: 0.19, rimWidth: 1.25, key: 'ribbonC' },
    { baseY: 0.16,  baseZ: 1.38, amp: 0.17, freq: 2.55, speed: 0.38, phase: 4.0, thickness: 0.10, opacity: 0.21, rimWidth: 1.35, key: 'ribbonB' },
    { baseY: 0.44,  baseZ: 1.82, amp: 0.12, freq: 1.65, speed: 0.26, phase: 5.2, thickness: 0.16, opacity: 0.16, rimWidth: 0.95, key: 'ribbonA' }
  ];

  function renderFrame(dtMs) {
    const dt = Math.min(48, Math.max(8, dtMs || 16));
    if (!state.reducedMotion) {
      state.t += dt * 0.001;
    }

    // Smoothly interpolate theme colors & parallax camera
    const pal = state.curPalette;
    const tgt = state.targetPalette;
    const colorRate = state.reducedMotion ? 1 : 0.055;
    lerpRgb(pal.ribbonA, tgt.ribbonA, colorRate);
    lerpRgb(pal.ribbonB, tgt.ribbonB, colorRate);
    lerpRgb(pal.ribbonC, tgt.ribbonC, colorRate);
    lerpRgb(pal.specular, tgt.specular, colorRate);
    lerpRgb(pal.bokehA, tgt.bokehA, colorRate);
    lerpRgb(pal.bokehB, tgt.bokehB, colorRate);
    lerpRgb(pal.shimmer, tgt.shimmer, colorRate);
    pal.alphaScale = lerpChannel(pal.alphaScale, tgt.alphaScale, colorRate);

    state.smoothMx += (state.mouseNx - state.smoothMx) * 0.06;
    state.smoothMy += (state.mouseNy - state.smoothMy) * 0.06;

    // Gentle parallax shift on Layer 1 procedural dusk mountain SVG
    if (mountainLayer && !state.reducedMotion) {
      const mx = (-state.smoothMx * 14).toFixed(1);
      const my = (-state.smoothMy * 9 - state.scrollNorm * 18).toFixed(1);
      mountainLayer.style.transform = `translate3d(${mx}px, ${my}px, 0) scale(1.045)`;
    }

    ctx.clearRect(0, 0, state.width, state.height);

    // Draw Layer 2A: 3D Perspective Liquid-Metal & Glass Ribbons
    ctx.save();
    ctx.globalCompositeOperation = state.isNight ? 'lighter' : 'source-over';
    for (let i = 0; i < RIBBONS.length; i += 1) {
      const cfg = RIBBONS[i];
      drawLiquidRibbon(state.t, cfg, pal[cfg.key], pal.specular, pal.alphaScale);
    }
    ctx.restore();

    // Draw Layer 2B: Reflective Lake Horizon Shimmer
    drawLakeHorizonShimmer(state.t, pal);

    // Draw Layer 2C: Luminous 3D Bokeh Particle Field
    ctx.save();
    ctx.globalCompositeOperation = state.isNight ? 'lighter' : 'source-over';
    drawBokehParticles(state.t, dt, pal);
    ctx.restore();
  }

  function loop(ts) {
    if (!state.running) return;
    const dt = state.lastTs ? (ts - state.lastTs) : 16;
    state.lastTs = ts;
    renderFrame(dt);
    state.rafId = requestAnimationFrame(loop);
  }

  function start() {
    if (state.reducedMotion) {
      renderFrame(0);
      return;
    }
    if (state.running) return;
    state.running = true;
    state.lastTs = 0;
    state.rafId = requestAnimationFrame(loop);
  }

  function stop() {
    state.running = false;
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
  }

  state.renderSingleFrame = renderFrame;
  liquidEngineState = state;

  resize();
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('scroll', () => {
    const maxS = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    state.scrollNorm = Math.min(1, Math.max(0, window.scrollY / maxS));
  }, { passive: true });

  if (finePointer) {
    document.addEventListener('pointermove', (e) => {
      state.mouseNx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      state.mouseNy = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    }, { passive: true });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else start();
  });

  start();
  return { setTheme: setLiquid3DTheme, stop, start };
}
