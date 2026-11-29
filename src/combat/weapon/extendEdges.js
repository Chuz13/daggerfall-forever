// Procedural edge extension for cut 2D first-person weapon frames.
// Extrapolates opaque pixels along the local silhouette slope at cut screen
// boundaries (left, right, bottom) using per-run connected-strip tracing
// and linear regression so sliding frames off an edge does not expose flat
// cutoffs or distort tips/hilts.

const ALPHA_THRESHOLD = 128;
const MAX_PAD_TEXELS = 64;
const MAX_SLOPE = 6.0;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const alphaOf = (px) => (px >>> 24) & 0xff;

function toUint32Colors(colors, w, h) {
  const n = w * h;
  if (colors instanceof Uint32Array) return colors.length >= n ? colors : null;
  if ((colors instanceof Uint8Array || colors instanceof Uint8ClampedArray) && colors.length >= n * 4) {
    const u32 = new Uint32Array(n);
    for (let i = 0, o = 0; i < n; i++, o += 4) {
      u32[i] = (colors[o] | (colors[o + 1] << 8) | (colors[o + 2] << 16) | (colors[o + 3] << 24)) >>> 0;
    }
    return u32;
  }
  return null;
}

/**
 * Find contiguous opaque runs along a 1D border line of length `len`,
 * bridging 1px transparent gaps.
 */
function findBorderRuns(len, isOpaqueAt) {
  const runs = [];
  let start = -1;
  let lastOpaque = -1;
  for (let i = 0; i < len; i++) {
    if (isOpaqueAt(i)) {
      if (start < 0) start = i;
      lastOpaque = i;
    } else if (start >= 0 && i - lastOpaque > 1) {
      runs.push({ start, end: lastOpaque });
      start = -1;
    }
  }
  if (start >= 0) runs.push({ start, end: lastOpaque });
  return runs;
}

/**
 * Trace a single border run inward, validate that it is a genuine cut
 * cross-section (not a grazing tip or irregular hilt/guard), and compute its
 * outward slope via least-squares linear regression.
 */
function traceRunAndFitSlope(run, axisLen, maxDepth, scale, spanAtDepth) {
  const w0 = run.end - run.start + 1;
  const minRun = axisLen <= 16 ? 2 : Math.max(3, Math.round(4 * scale));
  if (w0 < minRun) return null;

  const depth = Math.min(maxDepth, Math.max(4, Math.round(10 * scale)));
  const margin = Math.max(2, Math.round(3 * scale));
  const samples = [{ d: 0, mid: (run.start + run.end) * 0.5, w: w0 }];
  let prevStart = run.start;
  let prevEnd = run.end;
  let prevW = w0;
  let maxInwardW = w0;

  for (let d = 1; d < depth; d++) {
    const span = spanAtDepth(d, prevStart - margin, prevEnd + margin, prevStart, prevEnd);
    if (!span) break;
    const sw = span.end - span.start + 1;
    if (sw > prevW * 2.2 || sw < prevW * 0.4) break;
    if (sw > maxInwardW) maxInwardW = sw;
    samples.push({ d, mid: (span.start + span.end) * 0.5, w: sw });
    prevStart = span.start;
    prevEnd = span.end;
    prevW = sw;
  }

  if (samples.length < Math.min(4, maxDepth)) return null;
  if (w0 < 0.65 * maxInwardW) return null;

  const n = samples.length;
  let sumD = 0,
    sumM = 0;
  for (let i = 0; i < n; i++) {
    sumD += samples[i].d;
    sumM += samples[i].mid;
  }
  const meanD = sumD / n;
  const meanM = sumM / n;
  let num = 0,
    den = 0;
  for (let i = 0; i < n; i++) {
    const dd = samples[i].d - meanD;
    num += dd * (samples[i].mid - meanM);
    den += dd * dd;
  }
  if (!(den > 0)) return null;
  const b = num / den;
  const a = meanM - b * meanD;
  const slope = -b;
  if (!Number.isFinite(slope) || Math.abs(slope) > MAX_SLOPE) return null;

  let sse = 0;
  for (let i = 0; i < n; i++) {
    const err = samples[i].mid - (a + b * samples[i].d);
    sse += err * err;
  }
  const rmse = Math.sqrt(sse / n);
  if (rmse > Math.max(1.2, 0.22 * w0)) return null;

  return { start: run.start, end: run.end, slope };
}

/** Find the connected opaque span on a 1D slice overlapping [prevStart, prevEnd] within [lo, hi]. */
function findOverlappingSpan(limit, lo, hi, prevStart, prevEnd, isOpaqueAt) {
  const sLo = Math.max(0, lo);
  const sHi = Math.min(limit - 1, hi);
  const runs = [];
  let start = -1;
  let last = -1;
  for (let i = sLo; i <= sHi; i++) {
    if (isOpaqueAt(i)) {
      if (start < 0) start = i;
      last = i;
    } else if (start >= 0 && i - last > 1) {
      runs.push({ start, end: last });
      start = -1;
    }
  }
  if (start >= 0) runs.push({ start, end: last });
  if (!runs.length) return null;

  const prevMid = (prevStart + prevEnd) * 0.5;
  let best = null;
  let bestDist = Infinity;
  for (const r of runs) {
    if (r.end < prevStart - 1 || r.start > prevEnd + 1) continue;
    const dist = Math.abs((r.start + r.end) * 0.5 - prevMid);
    if (dist < bestDist) {
      bestDist = dist;
      best = r;
    }
  }
  return best;
}

function analyzeBorderRuns(colors, w, h, side, scale) {
  if (side === 'B') {
    const row = (h - 1) * w;
    const runs = findBorderRuns(w, (x) => alphaOf(colors[row + x]) >= ALPHA_THRESHOLD);
    const out = [];
    for (const r of runs) {
      if (r.end - r.start + 1 >= w - 2 && w > 8) continue;
      const traced = traceRunAndFitSlope(r, w, h, scale, (d, lo, hi, ps, pe) => {
        const ry = (h - 1 - d) * w;
        return findOverlappingSpan(w, lo, hi, ps, pe, (x) => alphaOf(colors[ry + x]) >= ALPHA_THRESHOLD);
      });
      if (traced) out.push(traced);
    }
    return out;
  }
  const xEdge = side === 'L' ? 0 : w - 1;
  const inward = side === 'L' ? 1 : -1;
  const runs = findBorderRuns(h, (y) => alphaOf(colors[y * w + xEdge]) >= ALPHA_THRESHOLD);
  const out = [];
  for (const r of runs) {
    if (r.end - r.start + 1 >= h - 2 && h > 8) continue;
    const traced = traceRunAndFitSlope(r, h, w, scale, (d, lo, hi, ps, pe) => {
      const col = xEdge + inward * d;
      return findOverlappingSpan(h, lo, hi, ps, pe, (y) => alphaOf(colors[y * w + col]) >= ALPHA_THRESHOLD);
    });
    if (traced) out.push(traced);
  }
  return out;
}

/**
 * Extend opaque edges on cut sides of a top-first RGBA Color32 frame.
 * Returns null if the frame has no safely extrapolable cut edges.
 */
export function extendFrameEdges(c32, meta, { padNative = 14, artWidth = c32?.width ?? 1, artHeight = c32?.height ?? 1 } = {}) {
  if (!c32?.colors || !meta) return null;
  const { width: w, height: h } = c32;
  if (!(w > 0) || !(h > 0)) return null;
  const colors = toUint32Colors(c32.colors, w, h);
  if (!colors) return null;
  const cutL = !!meta.cutL,
    cutR = !!meta.cutR,
    cutB = !!meta.cutB;
  if (!cutL && !cutR && !cutB) return null;

  const scaleX = w / Math.max(1, artWidth);
  const scaleY = h / Math.max(1, artHeight);
  const runsB = cutB ? analyzeBorderRuns(colors, w, h, 'B', scaleX) : [];
  const runsL = cutL ? analyzeBorderRuns(colors, w, h, 'L', scaleY) : [];
  const runsR = cutR ? analyzeBorderRuns(colors, w, h, 'R', scaleY) : [];

  if (!runsB.length && !runsL.length && !runsR.length) return null;

  const padX = clamp(Math.round(padNative * scaleX), 4, MAX_PAD_TEXELS);
  const padY = clamp(Math.round(padNative * scaleY), 4, MAX_PAD_TEXELS);
  const pad = {
    l: runsL.length ? padX : 0,
    t: 0,
    r: runsR.length ? padX : 0,
    b: runsB.length ? padY : 0,
  };

  const nw = w + pad.l + pad.r;
  const nh = h + pad.t + pad.b;
  const out = new Uint32Array(nw * nh);

  // Copy original pixels
  for (let y = 0; y < h; y++) {
    out.set(colors.subarray(y * w, (y + 1) * w), (y + pad.t) * nw + pad.l);
  }

  // Bottom extension (per accepted run, no out-of-bounds clamping)
  if (runsB.length && pad.b > 0) {
    const srcRow = (h - 1) * w;
    for (const run of runsB) {
      for (let dy = 1; dy <= pad.b; dy++) {
        const dstRow = (pad.t + h - 1 + dy) * nw;
        const shift = Math.round(run.slope * dy);
        for (let sx = run.start; sx <= run.end; sx++) {
          const dx = sx + shift;
          if (dx < 0 || dx >= w) continue;
          const px = colors[srcRow + sx];
          if (alphaOf(px) >= ALPHA_THRESHOLD) out[dstRow + pad.l + dx] = px;
        }
      }
    }
  }

  // Left extension (per accepted run, no out-of-bounds clamping)
  if (runsL.length && pad.l > 0) {
    for (const run of runsL) {
      for (let dx = 1; dx <= pad.l; dx++) {
        const dstX = pad.l - dx;
        const shift = Math.round(run.slope * dx);
        for (let sy = run.start; sy <= run.end; sy++) {
          const dy = sy + shift;
          if (dy < 0 || dy >= h) continue;
          const px = colors[sy * w];
          if (alphaOf(px) >= ALPHA_THRESHOLD) out[(pad.t + dy) * nw + dstX] = px;
        }
      }
    }
  }

  // Right extension (per accepted run, no out-of-bounds clamping)
  if (runsR.length && pad.r > 0) {
    for (const run of runsR) {
      for (let dx = 1; dx <= pad.r; dx++) {
        const dstX = pad.l + w - 1 + dx;
        const shift = Math.round(run.slope * dx);
        for (let sy = run.start; sy <= run.end; sy++) {
          const dy = sy + shift;
          if (dy < 0 || dy >= h) continue;
          const px = colors[sy * w + (w - 1)];
          if (alphaOf(px) >= ALPHA_THRESHOLD) out[(pad.t + dy) * nw + dstX] = px;
        }
      }
    }
  }

  return { width: nw, height: nh, colors: out, pad, origW: w, origH: h };
}

/**
 * Expand a screen-space rect to account for texture edge padding so the
 * original `[0..origW, 0..origH]` content lands on the exact same pixels.
 */
export function expandedRectForPad(rect, pad, origW, origH, mirrored = false) {
  if (!rect || !pad || !(origW > 0) || !(origH > 0)) return rect;
  const pl = mirrored ? pad.r : pad.l;
  const pr = mirrored ? pad.l : pad.r;
  const pt = pad.t;
  const pb = pad.b;
  const pxW = rect.w / origW;
  const pxH = rect.h / origH;
  return {
    x: rect.x - pl * pxW,
    y: rect.y - pt * pxH,
    w: rect.w + (pl + pr) * pxW,
    h: rect.h + (pt + pb) * pxH,
  };
}
