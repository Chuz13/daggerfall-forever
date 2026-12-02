// @ts-check
/**
 * Apotheosis Phase 4.3 — Cached offscreen Dominion / Your Cult heatmap overlay
 * for the Held Travel Map (both Iliac Bay 0..61 and Outer Tamriel 62..70).
 *
 * Designed after `witnessMapMark.js`:
 * - Default mode is `'off'` (0 overhead, 0 offscreen canvases allocated).
 * - Rebuilds offscreen `ImageData` layers ONLY when `(mode, snapshot.sig)` changes,
 *   never on pan/zoom frames, and blits with a single `drawImage` under roads & icons.
 */

import { BAY_W, BAY_H, pictureToBay, inBay } from '../world/tamriel/tamrielFrame.js';
import { PROVINCE_OF_ID, tamrielLandVersion } from '../world/tamriel/tamrielLand.js';
import { provinceRings } from '../world/tamriel/tamrielGeography.js';
import { THEATRE_KEYS } from '../world/worldWide/worldGrid.js';
import { regionOfTheatre } from '../formats/mapsTables.js';
import { t } from '../systems/textManager.js';
import {
  PANTHEON_DEITIES,
  TAMRIEL_REGION_COUNT,
  getPantheonDeity,
  getRegionInfluence,
  getGlobalInfluenceSummary,
} from '../systems/apotheosis/apotheosisStage3.js';

export const APOTHEOSIS_MAP_MODES = Object.freeze(['off', 'dominion', 'cult']);

/** Cycles map overlay mode: `'off' -> 'dominion' -> 'cult' -> 'off'`. */
export function nextApotheosisMapMode(mode) {
  const idx = APOTHEOSIS_MAP_MODES.indexOf(mode);
  return APOTHEOSIS_MAP_MODES[(idx + 1) % APOTHEOSIS_MAP_MODES.length];
}

export const PLAYER_CULT_MAP_COLOR = Object.freeze([232, 185, 58]);

export const DEITY_MAP_COLORS = Object.freeze({
  akatosh: Object.freeze([214, 152, 52]),
  arkay: Object.freeze([108, 158, 128]),
  dibella: Object.freeze([212, 102, 148]),
  julianos: Object.freeze([74, 134, 204]),
  kynareth: Object.freeze([84, 178, 168]),
  mara: Object.freeze([224, 148, 156]),
  stendarr: Object.freeze([164, 174, 198]),
  zenithar: Object.freeze([184, 138, 76]),
  mehrunes_dagon: Object.freeze([204, 58, 48]),
  molag_bal: Object.freeze([88, 92, 168]),
  boethiah: Object.freeze([152, 68, 122]),
  mephala: Object.freeze([118, 82, 156]),
  nocturnal: Object.freeze([72, 78, 112]),
  hermaeus_mora: Object.freeze([78, 138, 92]),
  azura: Object.freeze([132, 102, 198]),
  sheogorath: Object.freeze([216, 122, 54]),
});

const FALLBACK_RGB = Object.freeze([145, 132, 112]);

/** Returns RGB tuple `[r, g, b]` for `'player'` or any Pantheon deity ID. */
export function deityMapColorRgb(godId) {
  if (godId === 'player') return PLAYER_CULT_MAP_COLOR;
  return DEITY_MAP_COLORS[godId] ?? FALLBACK_RGB;
}

/** Returns CSS rgb string for UI swatches. */
export function deityMapColorCss(godId) {
  const [r, g, b] = deityMapColorRgb(godId);
  return `rgb(${r}, ${g}, ${b})`;
}

/** Computes `[r, g, b, a]` (0..255) for a region entry under `'dominion'` or `'cult'` mode. */
export function rgbaForRegionMode(regionEntry, mode) {
  if (!regionEntry || mode === 'off') return [0, 0, 0, 0];
  if (mode === 'cult') {
    const p = Math.max(0, Math.min(100, Number(regionEntry.playerShare) || 0));
    if (p < 1) return [0, 0, 0, 0];
    const k = Math.min(1, p / 65);
    const r = Math.round(216 + (244 - 216) * k);
    const g = Math.round(152 + (206 - 152) * k);
    const b = Math.round(62 + (72 - 62) * k);
    const baseA = 0.14 + 0.36 * k + (regionEntry.dominantId === 'player' ? 0.06 : 0);
    return [r, g, b, Math.min(255, Math.round(baseA * 255))];
  }
  const [r, g, b] = deityMapColorRgb(regionEntry.dominantId);
  const domShare = Math.max(0, Math.min(100, Number(regionEntry.dominantShare) || 0));
  const alpha = 0.24 + 0.18 * Math.min(1, domShare / 80);
  return [r, g, b, Math.min(255, Math.round(alpha * 255))];
}

/**
 * Builds a read-only 71-region snapshot from `entity` without mutating uninitialized saves.
 * Returns `null` when Pantheon influence has not been initialized yet.
 */
export function buildApotheosisMapSnapshot(entity) {
  const p = entity?.apotheosis?.pantheon;
  if (!p || !Array.isArray(p.regionInfluence)) return null;

  const regions = new Array(TAMRIEL_REGION_COUNT);
  const domCounts = new Map();
  const domNames = new Map();
  let playerDominatedCount = 0;
  let sigParts = '';

  for (let r = 0; r < TAMRIEL_REGION_COUNT; r++) {
    const info = getRegionInfluence(entity, r);
    const dominantId = info.leaderId || 'akatosh';
    const dominantName = dominantId === 'player'
      ? t('apotheosis.map.you', 'Your Cult')
      : (getPantheonDeity(dominantId)?.name ?? dominantId);
    const dominantShare = Number(info.leaderShare) || 0;
    const playerShare = Number(info.playerShare) || 0;

    regions[r] = {
      regionIndex: r,
      dominantId,
      dominantName,
      dominantShare,
      playerShare,
    };

    if (dominantId === 'player') {
      playerDominatedCount++;
    }
    domCounts.set(dominantId, (domCounts.get(dominantId) || 0) + 1);
    if (!domNames.has(dominantId)) domNames.set(dominantId, dominantName);
    sigParts += `${dominantId}:${Math.round(playerShare)};`;
  }

  const summary = getGlobalInfluenceSummary(entity);
  const sortEntries = (entries) => entries
    .map(([id, count]) => ({
      id,
      name: domNames.get(id) ?? (id === 'player' ? t('apotheosis.map.you', 'Your Cult') : (getPantheonDeity(id)?.name ?? id)),
      count,
      colorCss: deityMapColorCss(id),
    }))
    .sort((a, b) => (b.count - a.count) || a.name.localeCompare(b.name));

  const topDeities = sortEntries([...domCounts.entries()]).slice(0, 4);

  const ascended = Boolean(entity?.apotheosis?.ascended);
  const allEntries = [];
  if (ascended || playerDominatedCount > 0) {
    allEntries.push(['player', domCounts.get('player') || 0]);
  }
  for (const d of PANTHEON_DEITIES) {
    allEntries.push([d.id, domCounts.get(d.id) || 0]);
  }
  const allDeities = sortEntries(allEntries);
  if (ascended || playerDominatedCount > 0) {
    const pIdx = allDeities.findIndex((d) => d.id === 'player');
    if (pIdx > 0) {
      const [pEntry] = allDeities.splice(pIdx, 1);
      allDeities.unshift(pEntry);
    }
  }

  return {
    ascended,
    regions,
    playerDominatedCount,
    avgPlayerShare: Number(summary?.avgShares?.player ?? 0) || 0,
    topDeities,
    allDeities,
    sig: sigParts,
  };
}

/**
 * Cached 2x-downsampled Iliac Bay (500x250 covering 1000x500) influence wash.
 * Ocean pixels (`politic < 128 && politic !== 64`) remain transparent.
 */
export function syncBayInfluenceLayer(prev, snapshot, mode, maps, canvas) {
  if (!snapshot || mode === 'off' || !maps?.getPoliticIndex || !canvas) return null;
  const key = `${mode}|${snapshot.sig}`;
  if (prev && prev.key === key && prev.canvas === canvas) return prev;

  const lctx = canvas.getContext?.('2d');
  const w = Math.floor(BAY_W / 2); // 500
  const h = Math.floor(BAY_H / 2); // 250
  if (!lctx || !(w > 0) || !(h > 0)) return null;

  const img = prev?.canvas === canvas && prev.w === w && prev.h === h && prev.img
    ? prev.img
    : lctx.createImageData?.(w, h);
  if (!img?.data) return null;

  // BAY-OWN: Iliac Bay POLITIC.PAK LUT (0..61); Outer Tamriel (62..70) is rendered in syncContinentInfluenceLayer below
  const lut = new Array(62);
  // BAY-OWN: Iliac Bay region indices 0..61
  for (let r = 0; r < 62; r++) {
    lut[r] = rgbaForRegionMode(snapshot.regions[r], mode);
  }

  const d = img.data;
  d.fill(0);
  for (let gy = 0; gy < h; gy++) {
    const py = gy * 2;
    const rowOff = gy * w * 4;
    for (let gx = 0; gx < w; gx++) {
      const px = gx * 2;
      const politic = maps.getPoliticIndex(px, py) | 0;
      const reg = politic === 64 ? 31 : (politic >= 128 ? politic - 128 : -1);
      // BAY-OWN: clamp POLITIC.PAK lookup to Iliac Bay 0..61
      if (reg < 0 || reg >= 62) continue;
      const rgba = lut[reg];
      if (rgba[3] === 0) continue;
      const i = rowOff + gx * 4;
      d[i] = rgba[0];
      d[i + 1] = rgba[1];
      d[i + 2] = rgba[2];
      d[i + 3] = rgba[3];
    }
  }

  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  lctx.putImageData(img, 0, 0);
  return { canvas, img, key, w, h };
}

/** Single-drawImage blit of the cached Iliac Bay influence layer. */
export function blitBayInfluenceLayer(ctx, layer, view) {
  if (!ctx || !layer?.canvas || !view) return;
  const s = view.scale;
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(layer.canvas, (0 - view.ox) * s, (0 - view.oy) * s, BAY_W * s, BAY_H * s);
  ctx.imageSmoothingEnabled = smooth;
}

/**
 * Cached 320x200 Outer Tamriel Provinces (regions 62..70) influence wash from `tamrielTrace()`.
 * Skips ocean pixels and skips pixels inside `inBay()` to prevent double-shading over the Bay.
 */
export function syncContinentInfluenceLayer(prev, snapshot, mode, trace, canvas) {
  if (!snapshot || mode === 'off' || !trace?.province || !trace?.land || !trace?.w || !trace?.h || !canvas) {
    return null;
  }
  const w = trace.w;
  const h = trace.h;
  const key = `${mode}|${snapshot.sig}|${w}x${h}|${tamrielLandVersion()}`;
  if (prev && prev.key === key && prev.canvas === canvas) return prev;

  const lctx = canvas.getContext?.('2d');
  if (!lctx) return null;

  const img = prev?.canvas === canvas && prev.w === w && prev.h === h && prev.img
    ? prev.img
    : lctx.createImageData?.(w, h);
  if (!img?.data) return null;

  const idLut = new Array(10).fill(null);
  for (let pid = 1; pid <= 9; pid++) {
    const pkey = PROVINCE_OF_ID[/** @type {1} */ (pid)];
    if (!pkey) continue;
    const tIdx = THEATRE_KEYS.indexOf(pkey);
    const regIdx = regionOfTheatre(tIdx);
    if (regIdx >= 62 && regIdx < snapshot.regions.length) {
      idLut[pid] = rgbaForRegionMode(snapshot.regions[regIdx], mode);
    }
  }

  const d = img.data;
  d.fill(0);
  const prov = trace.province;
  const land = trace.land;

  for (let py = 0; py < h; py++) {
    const rowOff = py * w;
    for (let px = 0; px < w; px++) {
      const idx = rowOff + px;
      if (!land[idx]) continue;
      const pid = prov[idx];
      const rgba = idLut[pid];
      if (!rgba || rgba[3] === 0) continue;
      const [bx, by] = pictureToBay(px + 0.5, py + 0.5);
      if (inBay(bx, by)) continue;
      const di = idx * 4;
      d[di] = rgba[0];
      d[di + 1] = rgba[1];
      d[di + 2] = rgba[2];
      d[di + 3] = rgba[3];
    }
  }

  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  lctx.putImageData(img, 0, 0);
  return { canvas, img, key, w, h };
}

/** Single-drawImage blit of the cached Outer Tamriel influence layer in Bay coordinates. */
export function blitContinentInfluenceLayer(ctx, layer, view) {
  if (!ctx || !layer?.canvas || !view) return;
  const s = view.scale;
  const [x0, y0] = pictureToBay(0, 0);
  const [x1, y1] = pictureToBay(layer.w, layer.h);
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    layer.canvas,
    (x0 - view.ox) * s,
    (y0 - view.oy) * s,
    (x1 - x0) * s,
    (y1 - y0) * s,
  );
  ctx.imageSmoothingEnabled = smooth;
}

/** Fallback polygon wash for outer provinces when no `tamrielTrace` bitmap is loaded. */
export function paintContinentPolygonsFallback(ctx, view, snapshot, mode) {
  if (!ctx || !view || !snapshot || mode === 'off') return;
  const s = view.scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(-1e5, -1e5, 2e5, 2e5);
  ctx.rect((0 - view.ox) * s, (0 - view.oy) * s, BAY_W * s, BAY_H * s);
  ctx.clip('evenodd');

  for (const prov of provinceRings()) {
    const tIdx = THEATRE_KEYS.indexOf(prov.key);
    const regIdx = regionOfTheatre(tIdx);
    if (regIdx < 62 || regIdx >= snapshot.regions.length) continue;
    const [r, g, b, a] = rgbaForRegionMode(snapshot.regions[regIdx], mode);
    if (a <= 0 || !prov.rings?.length) continue;
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
    ctx.beginPath();
    for (const ring of prov.rings) {
      if (!ring?.length) continue;
      for (let i = 0; i < ring.length; i++) {
        const [bx, by] = pictureToBay(ring[i].x, ring[i].y);
        const sx = (bx - view.ox) * s;
        const sy = (by - view.oy) * s;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
    }
    ctx.fill();
  }
  ctx.restore();
}

export function apotheosisMapModeLabel(mode) {
  if (mode === 'dominion') return t('apotheosis.map.modeDominion', 'Dominion');
  if (mode === 'cult') return t('apotheosis.map.modeCult', 'Your Cult');
  return t('apotheosis.map.modeOff', 'Off');
}

export function apotheosisMapKeyTitle() {
  return t('apotheosis.map.keyTitle', 'Faith');
}

export function apotheosisMapButtonTip(mode) {
  return t('apotheosis.map.btnTip', 'Divine Influence map overlay: {mode} (Press G to cycle Off / Dominion / Your Cult)', {
    mode: apotheosisMapModeLabel(mode),
  });
}

export function apotheosisMapCultSummary(snapshot) {
  if (!snapshot) return '';
  return t('apotheosis.map.legendOwned', 'Your Cult: {n}/{total}', {
    n: snapshot.playerDominatedCount,
    total: TAMRIEL_REGION_COUNT,
  });
}

export function apotheosisMapCultLegend() {
  return [
    { colorCss: 'rgba(214, 152, 54, 0.72)', label: t('apotheosis.map.cultSwatchPresence', '1–49% Presence') },
    { colorCss: 'rgba(246, 214, 72, 0.88)', label: t('apotheosis.map.cultSwatchDominated', '50%+ Dominated') },
  ];
}

/** Formats the 1-line hover tooltip for `regionIndex` (`0..70`), or `null` when off/invalid. */
export function formatRegionInfluenceLine(snapshot, regionIndex, mode) {
  if (!snapshot || mode === 'off') return null;
  if (!Number.isInteger(regionIndex) || regionIndex < 0 || regionIndex >= snapshot.regions.length) return null;
  const reg = snapshot.regions[regionIndex];
  if (!reg) return null;
  const mine = Math.round(reg.playerShare);
  const domPct = Math.round(reg.dominantShare);
  if (mode === 'cult') {
    return t('apotheosis.map.hoverCult', 'Your Cult: {mine}% · Dominant: {god} ({pct}%)', {
      mine,
      god: reg.dominantName,
      pct: domPct,
    });
  }
  return t('apotheosis.map.hoverDominion', 'Dominant: {god} ({pct}%) · Your Cult: {mine}%', {
    god: reg.dominantName,
    pct: domPct,
    mine,
  });
}
