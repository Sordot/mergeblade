const SAMPLE_WINDOW = 60;
const HITSTOP_RING_SIZE = 128;

const frameTimesMs = new Float64Array(SAMPLE_WINDOW);
let frameHead = 0;
let frameCount = 0;
let lastFrameStampMs = 0;

const drawTimesMs = new Float64Array(SAMPLE_WINDOW);
let drawHead = 0;
let drawCount = 0;

const hitstopStampsMs = new Float64Array(HITSTOP_RING_SIZE);
const hitstopValuesMs = new Float64Array(HITSTOP_RING_SIZE);
let hitstopHead = 0;
let hitstopCount = 0;

let activeParticles = 0;
let activeFloatingTexts = 0;
let rafMountCount = 0;

const sortScratch = new Float64Array(SAMPLE_WINDOW);

export interface RendererPerfSnapshot {
  fps: number;
  avgFrameMs: number;
  p95FrameMs: number;
  avgDrawMs: number;
  peakDrawMs: number;
  hitstopMsLastSec: number;
  activeParticles: number;
  activeFloatingTexts: number;
  rafMountCount: number;
}

export function recordRafMount(): void {
  rafMountCount += 1;
}

export function recordRafUnmount(): void {
  rafMountCount = Math.max(0, rafMountCount - 1);
}

function getNowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function recordFrameSample(nowMs: number = getNowMs()): void {
  if (lastFrameStampMs > 0) {
    const deltaMs = nowMs - lastFrameStampMs;
    // Ignore idle gaps (>250ms) and duplicate synchronous resize draws (<1ms)
    if (deltaMs >= 1 && deltaMs <= 250) {
      frameTimesMs[frameHead] = deltaMs;
      frameHead = (frameHead + 1) % SAMPLE_WINDOW;
      if (frameCount < SAMPLE_WINDOW) frameCount += 1;
    }
  }
  lastFrameStampMs = nowMs;
}

export function recordCanvasDrawSample(
  drawMs: number,
  particlesCount: number,
  floatingTextsCount: number,
): void {
  if (Number.isFinite(drawMs) && drawMs >= 0) {
    drawTimesMs[drawHead] = drawMs;
    drawHead = (drawHead + 1) % SAMPLE_WINDOW;
    if (drawCount < SAMPLE_WINDOW) drawCount += 1;
  }
  activeParticles = particlesCount;
  activeFloatingTexts = floatingTextsCount;
}

export function recordHitstopFrozenMs(frozenMs: number, nowMs: number = getNowMs()): void {
  if (!Number.isFinite(frozenMs) || frozenMs <= 0) return;
  hitstopStampsMs[hitstopHead] = nowMs;
  hitstopValuesMs[hitstopHead] = frozenMs;
  hitstopHead = (hitstopHead + 1) % HITSTOP_RING_SIZE;
  if (hitstopCount < HITSTOP_RING_SIZE) hitstopCount += 1;
}

export function getRendererPerfSnapshot(): RendererPerfSnapshot {
  const now = getNowMs();
  const isStale = lastFrameStampMs <= 0 || now - lastFrameStampMs > 1200;

  let avgFrameMs = 0;
  let p95FrameMs = 0;
  if (frameCount > 0 && !isStale) {
    let sum = 0;
    for (let i = 0; i < frameCount; i++) {
      const v = frameTimesMs[i];
      sum += v;
      sortScratch[i] = v;
    }
    avgFrameMs = sum / frameCount;
    // In-place insertion sort on tiny scratch buffer (zero heap allocations)
    for (let i = 1; i < frameCount; i++) {
      const key = sortScratch[i];
      let j = i - 1;
      while (j >= 0 && sortScratch[j] > key) {
        sortScratch[j + 1] = sortScratch[j];
        j -= 1;
      }
      sortScratch[j + 1] = key;
    }
    const p95Idx = Math.min(frameCount - 1, Math.floor(frameCount * 0.95));
    p95FrameMs = sortScratch[p95Idx];
  }

  let avgDrawMs = 0;
  let peakDrawMs = 0;
  if (drawCount > 0) {
    let sum = 0;
    for (let i = 0; i < drawCount; i++) {
      const d = drawTimesMs[i];
      sum += d;
      if (d > peakDrawMs) peakDrawMs = d;
    }
    avgDrawMs = sum / drawCount;
  }

  let hitstopMsLastSec = 0;
  if (hitstopCount > 0) {
    const cutoff = now - 1000;
    for (let i = 0; i < hitstopCount; i++) {
      const idx = (hitstopHead - 1 - i + HITSTOP_RING_SIZE) % HITSTOP_RING_SIZE;
      if (hitstopStampsMs[idx] >= cutoff) {
        hitstopMsLastSec += hitstopValuesMs[idx];
      } else {
        break;
      }
    }
  }

  return {
    fps: avgFrameMs > 0.01 ? Math.round(1000 / avgFrameMs) : 0,
    avgFrameMs: Math.round(avgFrameMs * 100) / 100,
    p95FrameMs: Math.round(p95FrameMs * 100) / 100,
    avgDrawMs: Math.round(avgDrawMs * 100) / 100,
    peakDrawMs: Math.round(peakDrawMs * 100) / 100,
    hitstopMsLastSec: Math.round(hitstopMsLastSec),
    activeParticles,
    activeFloatingTexts,
    rafMountCount,
  };
}
