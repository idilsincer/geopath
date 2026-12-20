// Lightweight numeric helpers over typed arrays (no native deps required).

export type Gray = { w: number; h: number; data: Float32Array };
export type RGB = { w: number; h: number; data: Uint8Array }; // interleaved

export function f32(n: number): Float32Array {
  return new Float32Array(n);
}

export function clamp(v: number, lo = 0, hi = 1): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Piecewise linear map of v from [inLo,inHi] to [outLo,outHi], clamped. */
export function mapRange(v: number, inLo: number, inHi: number, outLo: number, outHi: number): number {
  if (inHi === inLo) return outLo;
  const t = clamp((v - inLo) / (inHi - inLo), 0, 1);
  return outLo + (outHi - outLo) * t;
}

/** Box blur with separable running sums. Radius in pixels. */
export function boxBlur(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  if (radius <= 0) return src.slice();
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let x = -radius; x <= radius; x++) sum += src[row + Math.min(w - 1, Math.max(0, x))];
    const norm = 1 / (2 * radius + 1);
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum * norm;
      const add = src[row + Math.min(w - 1, x + radius + 1)];
      const sub = src[row + Math.max(0, x - radius)];
      sum += add - sub;
    }
  }

  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = -radius; y <= radius; y++) sum += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    const norm = 1 / (2 * radius + 1);
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum * norm;
      const add = tmp[Math.min(h - 1, y + radius + 1) * w + x];
      const sub = tmp[Math.max(0, y - radius) * w + x];
      sum += add - sub;
    }
  }
  return out;
}

/** Local mean and variance via integral images (O(n)). */
export function localStats(
  src: Float32Array,
  w: number,
  h: number,
  radius: number
): { mean: Float32Array; variance: Float32Array } {
  const integral = new Float64Array((w + 1) * (h + 1));
  const integralSq = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    let rowSq = 0;
    for (let x = 0; x < w; x++) {
      const v = src[y * w + x];
      rowSum += v;
      rowSq += v * v;
      integral[(y + 1) * (w + 1) + (x + 1)] = integral[y * (w + 1) + (x + 1)] + rowSum;
      integralSq[(y + 1) * (w + 1) + (x + 1)] = integralSq[y * (w + 1) + (x + 1)] + rowSq;
    }
  }
  const mean = new Float32Array(w * h);
  const variance = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const s =
        integral[(y1 + 1) * (w + 1) + (x1 + 1)] -
        integral[y0 * (w + 1) + (x1 + 1)] -
        integral[(y1 + 1) * (w + 1) + x0] +
        integral[y0 * (w + 1) + x0];
      const sq =
        integralSq[(y1 + 1) * (w + 1) + (x1 + 1)] -
        integralSq[y0 * (w + 1) + (x1 + 1)] -
        integralSq[(y1 + 1) * (w + 1) + x0] +
        integralSq[y0 * (w + 1) + x0];
      const m = s / area;
      mean[y * w + x] = m;
      variance[y * w + x] = Math.max(0, sq / area - m * m);
    }
  }
  return { mean, variance };
}

/** Sobel gradient magnitude, optionally on a blurred copy. */
export function gradientMagnitude(src: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const a = src[i - w - 1], b = src[i - w], c = src[i - w + 1];
      const d = src[i - 1], f = src[i + 1];
      const g = src[i + w - 1], hh = src[i + w], k = src[i + w + 1];
      const gx = -a + c - 2 * d + 2 * f - g + k;
      const gy = -a - 2 * b - c + g + 2 * hh + k;
      out[i] = Math.sqrt(gx * gx + gy * gy) / 8;
    }
  }
  return out;
}

/** Fill masked cells with the nearest valid neighbour (multi-pass sweep). */
export function fillFromNeighbours(src: Float32Array, mask: Uint8Array, w: number, h: number, passes = 4): Float32Array {
  const out = src.slice();
  let curMask = mask.slice();
  for (let p = 0; p < passes; p++) {
    const nextMask = curMask.slice();
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (!curMask[i]) continue;
        let sum = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const j = (y + dy) * w + (x + dx);
            if (!curMask[j]) {
              sum += out[j];
              n++;
            }
          }
        }
        if (n > 0) {
          out[i] = sum / n;
          nextMask[i] = 0;
        }
      }
    }
    curMask = nextMask;
  }
  return out;
}

export function percentile(sortedOrUnsorted: Float32Array, p: number): number {
  const arr = Array.from(sortedOrUnsorted).sort((a, b) => a - b);
  if (arr.length === 0) return 0;
  const idx = clamp(p, 0, 1) * (arr.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return lerp(arr[lo], arr[hi], idx - lo);
}

export function normalizeInPlace(src: Float32Array, lo?: number, hi?: number): Float32Array {
  let min = lo ?? Infinity;
  let max = hi ?? -Infinity;
  if (lo === undefined || hi === undefined) {
    for (let i = 0; i < src.length; i++) {
      const v = src[i];
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  const span = max - min || 1;
  for (let i = 0; i < src.length; i++) src[i] = (src[i] - min) / span;
  return src;
}
