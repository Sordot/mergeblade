import { useEffect, useRef } from 'react';

interface TitleBackdropCanvasProps {
  reducedMotion: boolean;
}

interface GoldEmber {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  phase: number;
}

function createEmbers(count: number): GoldEmber[] {
  const embers: GoldEmber[] = [];
  for (let i = 0; i < count; i++) {
    // Deterministic seeded distribution for crisp initial frame
    const s1 = Math.sin((i + 1) * 12.9898) * 43758.5453;
    const s2 = Math.sin((i + 1) * 78.233) * 43758.5453;
    const s3 = Math.sin((i + 1) * 39.425) * 43758.5453;
    const r1 = s1 - Math.floor(s1);
    const r2 = s2 - Math.floor(s2);
    const r3 = s3 - Math.floor(s3);
    embers.push({
      x: r1,
      y: r2,
      vx: (r3 - 0.5) * 0.014,
      vy: -(0.012 + r3 * 0.024),
      radius: 1.1 + r3 * 2.2,
      alpha: 0.25 + r2 * 0.55,
      phase: r1 * Math.PI * 2,
    });
  }
  return embers;
}

export function TitleBackdropCanvas({ reducedMotion }: TitleBackdropCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const embers = createEmbers(reducedMotion ? 16 : 38);
    let width = 1;
    let height = 1;
    let rafId: number | null = null;
    let lastTime = performance.now();

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, window.innerWidth);
      height = Math.max(1, window.innerHeight);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawScene = (elapsedSec: number) => {
      const horizonY = height * 0.56;
      const cx = width * 0.5;

      // 1. Deep purplish-black obsidian sky gradient
      const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
      skyGrad.addColorStop(0, '#07040d');
      skyGrad.addColorStop(0.45, '#130b22');
      skyGrad.addColorStop(0.62, '#1d1133');
      skyGrad.addColorStop(1, '#08050e');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Subtle violet-gold horizon radiance (zero shadowBlur)
      const horizonGlow = ctx.createRadialGradient(
        cx,
        horizonY,
        12,
        cx,
        horizonY,
        Math.max(width, height) * 0.58,
      );
      horizonGlow.addColorStop(0, 'rgba(245, 200, 76, 0.14)');
      horizonGlow.addColorStop(0.32, 'rgba(147, 94, 232, 0.14)');
      horizonGlow.addColorStop(1, 'rgba(8, 5, 14, 0)');
      ctx.fillStyle = horizonGlow;
      ctx.fillRect(0, 0, width, height);

      // 3. Distant violet-black jagged obsidian spires along the horizon
      ctx.fillStyle = '#0c0716';
      ctx.beginPath();
      ctx.moveTo(0, horizonY + 8);
      const peaks = [
        [0.05, 0.22],
        [0.11, 0.08],
        [0.16, 0.28],
        [0.24, 0.12],
        [0.31, 0.05],
        [0.39, 0.16],
        [0.45, 0.06],
        [0.55, 0.06],
        [0.62, 0.18],
        [0.69, 0.09],
        [0.76, 0.26],
        [0.83, 0.11],
        [0.9, 0.24],
        [0.96, 0.12],
      ];
      for (const [px, ph] of peaks) {
        ctx.lineTo(width * px, horizonY - height * ph * 0.45);
      }
      ctx.lineTo(width, horizonY + 8);
      ctx.lineTo(width, height);
      ctx.lineTo(0, height);
      ctx.closePath();
      ctx.fill();

      // 4. Converging obsidian road plane
      const roadTopW = Math.max(40, width * 0.07);
      const roadBotW = Math.max(240, width * 0.52);
      const roadGrad = ctx.createLinearGradient(0, horizonY, 0, height);
      roadGrad.addColorStop(0, '#160e26');
      roadGrad.addColorStop(1, '#090610');
      ctx.fillStyle = roadGrad;
      ctx.beginPath();
      ctx.moveTo(cx - roadTopW, horizonY);
      ctx.lineTo(cx + roadTopW, horizonY);
      ctx.lineTo(cx + roadBotW, height);
      ctx.lineTo(cx - roadBotW, height);
      ctx.closePath();
      ctx.fill();

      // 5. Hairline shining gold veins framing & fracturing the obsidian road
      ctx.strokeStyle = 'rgba(245, 200, 76, 0.24)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - roadTopW, horizonY);
      ctx.lineTo(cx - roadBotW, height);
      ctx.moveTo(cx + roadTopW, horizonY);
      ctx.lineTo(cx + roadBotW, height);
      ctx.stroke();

      // Subtle glowing fracture veins across the road stone
      const veinPulse = reducedMotion ? 0.22 : 0.16 + 0.08 * Math.sin(elapsedSec * 1.1);
      ctx.strokeStyle = `rgba(255, 231, 147, ${veinPulse.toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - roadTopW * 0.4, horizonY + 20);
      ctx.lineTo(cx - roadBotW * 0.24, horizonY + (height - horizonY) * 0.45);
      ctx.lineTo(cx - roadBotW * 0.12, horizonY + (height - horizonY) * 0.72);
      ctx.lineTo(cx - roadBotW * 0.34, height);
      ctx.moveTo(cx + roadTopW * 0.3, horizonY + 34);
      ctx.lineTo(cx + roadBotW * 0.18, horizonY + (height - horizonY) * 0.56);
      ctx.lineTo(cx + roadBotW * 0.36, height);
      ctx.stroke();

      // 6. Slow-drifting shining gold embers/sparks
      for (const ember of embers) {
        const twinkle = reducedMotion
          ? 0.8
          : 0.55 + 0.45 * Math.sin(elapsedSec * 2.1 + ember.phase);
        const ex = ember.x * width;
        const ey = ember.y * height;
        const alpha = ember.alpha * twinkle;

        // Soft outer gold halo (lightweight radial alpha circle, no shadowBlur)
        ctx.fillStyle = `rgba(245, 200, 76, ${(alpha * 0.24).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(ex, ey, ember.radius * 3.1, 0, Math.PI * 2);
        ctx.fill();

        // Bright specular gold core
        ctx.fillStyle = `rgba(255, 231, 147, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(ex, ey, ember.radius, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    resize();
    window.addEventListener('resize', resize);

    if (reducedMotion) {
      drawScene(0);
      return () => {
        window.removeEventListener('resize', resize);
      };
    }

    const startTime = lastTime;
    let lastDrawMs = 0;
    const FRAME_INTERVAL_MS = 1000 / 30; // Throttle idle title backdrop cleanly to 30fps

    const tick = (now: number) => {
      if (document.hidden) {
        lastTime = now;
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      if (now - lastDrawMs >= FRAME_INTERVAL_MS) {
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;
        lastDrawMs = now;
        const elapsedSec = (now - startTime) / 1000;

        for (let i = 0; i < embers.length; i++) {
          const ember = embers[i];
          ember.x += (ember.vx + Math.sin(elapsedSec * 0.7 + ember.phase) * 0.004) * dt;
          ember.y += ember.vy * dt;
          if (ember.y < -0.04) {
            ember.y = 1.04;
          }
          if (ember.x < -0.03) ember.x = 1.03;
          if (ember.x > 1.03) ember.x = -0.03;
        }

        drawScene(elapsedSec);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [reducedMotion]);

  return <canvas ref={canvasRef} className="title-bg-canvas" aria-hidden="true" />;
}
