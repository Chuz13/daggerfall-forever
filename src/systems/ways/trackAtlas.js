// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — LAZY PROCEDURAL 3D TRACK DECAL ATLAS (W2)
//
// - Reserved pseudo-archive: TRACK_ATLAS_ARCHIVE = 38394 (0 collision
//   with ARENA2, BLOOD_ATLAS_ARCHIVE = 38001, ES_RELICS = 38390,
//   WAYS_ITEM_ARCHIVE = 38392).
// - Strictly LAZY 512x512 RGBA color32 ({ width, height, colors }):
//   generated ONLY on first 3D track draw -> +0ms boot / Continue!
// - 7 crisp archetypes in a 4x2 grid of 128x256 (square 128x128 art
//   centered inside 4x4 128x128 cells so ground quads stay 1:1):
//     boot, paw, claw, hoof, drag, blood_spoor, blaze
// - Pure JS pixel rasterizer (works identically in browser & Node tests,
//   zero Canvas/DOM dependency).
// ═══════════════════════════════════════════════════════════════════

import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';

export const TRACK_ATLAS_ARCHIVE = 38394;
export const TRACK_ATLAS_RECORD = 0;
export const TRACK_ATLAS_SIZE = 512;
export const TRACK_ATLAS_GRID = 4; // 4x4 cells of 128x128 px
export const TRACK_CELL_PX = TRACK_ATLAS_SIZE / TRACK_ATLAS_GRID;

export const TRACK_ARCHETYPES = Object.freeze([
  'boot',
  'paw',
  'claw',
  'hoof',
  'drag',
  'blood_spoor',
  'blaze',
]);

/** Cell index (col, row) and default vertex tint [r, g, b, a] per archetype. */
export const TRACK_ARCHETYPE_META = Object.freeze({
  boot: Object.freeze({ col: 0, row: 0, tint: Object.freeze([0.36, 0.28, 0.20, 0.82]), size: 0.48 }),
  paw: Object.freeze({ col: 1, row: 0, tint: Object.freeze([0.38, 0.30, 0.22, 0.82]), size: 0.46 }),
  claw: Object.freeze({ col: 2, row: 0, tint: Object.freeze([0.34, 0.26, 0.22, 0.85]), size: 0.52 }),
  hoof: Object.freeze({ col: 3, row: 0, tint: Object.freeze([0.36, 0.29, 0.22, 0.84]), size: 0.44 }),
  drag: Object.freeze({ col: 0, row: 1, tint: Object.freeze([0.32, 0.27, 0.22, 0.78]), size: 0.68 }),
  blood_spoor: Object.freeze({ col: 1, row: 1, tint: Object.freeze([0.56, 0.06, 0.05, 0.90]), size: 0.45 }),
  blaze: Object.freeze({ col: 2, row: 1, tint: Object.freeze([0.92, 0.88, 0.72, 0.92]), size: 0.55 }),
});

/** Precomputed UV rectangles `{ u0, v0, u1, v1 }` with 1-texel inset to prevent mip bleed. */
export const TRACK_ATLAS_UVS = Object.freeze(
  Object.fromEntries(
    TRACK_ARCHETYPES.map((arch) => {
      const { col, row } = TRACK_ARCHETYPE_META[arch];
      const pad = 1.5 / TRACK_ATLAS_SIZE;
      const u0 = col / TRACK_ATLAS_GRID + pad;
      const v0 = row / TRACK_ATLAS_GRID + pad;
      const u1 = (col + 1) / TRACK_ATLAS_GRID - pad;
      const v1 = (row + 1) / TRACK_ATLAS_GRID - pad;
      return [arch, Object.freeze({ u0, v0, u1, v1 })];
    }),
  ),
);

/** Returns UV rectangle for an archetype (falls back to `'boot'`). */
export function trackAtlasCellUv(archetype) {
  return TRACK_ATLAS_UVS[archetype] ?? TRACK_ATLAS_UVS.boot;
}

/** Returns default tint & size metadata for an archetype. */
export function trackArchetypeMeta(archetype) {
  return TRACK_ARCHETYPE_META[archetype] ?? TRACK_ARCHETYPE_META.boot;
}

// ── Procedural 512x512 Pixel Rasterizer (Strictly Lazy) ──────────────────────

function paintEllipse(buf, ox, oy, cx, cy, rx, ry, rotRad, shade, alphaScale = 1) {
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  const maxR = Math.ceil(Math.max(rx, ry)) + 2;
  const x0 = Math.max(2, Math.floor(cx - maxR));
  const x1 = Math.min(TRACK_CELL_PX - 3, Math.ceil(cx + maxR));
  const y0 = Math.max(2, Math.floor(cy - maxR));
  const y1 = Math.min(TRACK_CELL_PX - 3, Math.ceil(cy + maxR));
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const dx = px - cx;
      const dy = py - cy;
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;
      const d = Math.hypot(lx / Math.max(1, rx), ly / Math.max(1, ry));
      if (d >= 1) continue;
      // Soft feather near rim for natural soil/chalk edges
      const edge = d < 0.72 ? 1 : Math.max(0, (1 - d) / 0.28);
      const a = Math.round(255 * edge * alphaScale);
      const idx = ((oy + py) * TRACK_ATLAS_SIZE + (ox + px)) * 4;
      if (a > buf[idx + 3]) {
        const v = Math.round(255 * shade);
        buf[idx] = v;
        buf[idx + 1] = v;
        buf[idx + 2] = v;
        buf[idx + 3] = a;
      }
    }
  }
}

function paintSegment(buf, ox, oy, x0, y0, x1, y1, radius, shade, alphaScale = 1) {
  const vx = x1 - x0;
  const vy = y1 - y0;
  const len2 = Math.max(1e-4, vx * vx + vy * vy);
  const minX = Math.max(2, Math.floor(Math.min(x0, x1) - radius - 2));
  const maxX = Math.min(TRACK_CELL_PX - 3, Math.ceil(Math.max(x0, x1) + radius + 2));
  const minY = Math.max(2, Math.floor(Math.min(y0, y1) - radius - 2));
  const maxY = Math.min(TRACK_CELL_PX - 3, Math.ceil(Math.max(y0, y1) + radius + 2));
  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      const t = Math.max(0, Math.min(1, ((px - x0) * vx + (py - y0) * vy) / len2));
      const d = Math.hypot(px - (x0 + vx * t), py - (y0 + vy * t)) / Math.max(1, radius);
      if (d >= 1) continue;
      const edge = d < 0.65 ? 1 : Math.max(0, (1 - d) / 0.35);
      const a = Math.round(255 * edge * alphaScale);
      const idx = ((oy + py) * TRACK_ATLAS_SIZE + (ox + px)) * 4;
      if (a > buf[idx + 3]) {
        const v = Math.round(255 * shade);
        buf[idx] = v;
        buf[idx + 1] = v;
        buf[idx + 2] = v;
        buf[idx + 3] = a;
      }
    }
  }
}

function drawArchetypeCell(buf, arch) {
  const meta = TRACK_ARCHETYPE_META[arch];
  const ox = meta.col * TRACK_CELL_PX;
  const oy = meta.row * TRACK_CELL_PX;

  if (arch === 'boot') {
    // Paired staggered bootprints pointing toward +X (right = travel heading)
    // Left boot (upper)
    paintEllipse(buf, ox, oy, 40, 44, 15, 11, 0, 0.92, 0.92); // heel
    paintEllipse(buf, ox, oy, 74, 44, 24, 13, 0.05, 0.95, 0.95); // sole/toe
    // Right boot (lower, slightly ahead)
    paintEllipse(buf, ox, oy, 54, 84, 15, 11, 0, 0.90, 0.90);
    paintEllipse(buf, ox, oy, 88, 84, 24, 13, -0.05, 0.94, 0.94);
  } else if (arch === 'paw') {
    // Central metacarpal pad + 4 toe pads pointing +X
    paintEllipse(buf, ox, oy, 50, 64, 18, 22, 0, 0.95, 0.95);
    paintEllipse(buf, ox, oy, 82, 34, 11, 8, 0.25, 0.92, 0.92);
    paintEllipse(buf, ox, oy, 94, 52, 12, 8, 0.08, 0.94, 0.94);
    paintEllipse(buf, ox, oy, 94, 76, 12, 8, -0.08, 0.94, 0.94);
    paintEllipse(buf, ox, oy, 82, 94, 11, 8, -0.25, 0.92, 0.92);
  } else if (arch === 'claw') {
    // Three sharp talon gouges + heel spur pointing +X
    paintSegment(buf, ox, oy, 30, 64, 102, 64, 6.5, 0.96, 0.95);
    paintSegment(buf, ox, oy, 36, 56, 94, 30, 5.5, 0.94, 0.92);
    paintSegment(buf, ox, oy, 36, 72, 94, 98, 5.5, 0.94, 0.92);
    paintEllipse(buf, ox, oy, 32, 64, 11, 12, 0, 0.88, 0.88);
  } else if (arch === 'hoof') {
    // Cloven/horseshoe crescent opening toward -X, front arc toward +X
    paintEllipse(buf, ox, oy, 64, 48, 26, 12, 0.18, 0.95, 0.94);
    paintEllipse(buf, ox, oy, 64, 80, 26, 12, -0.18, 0.95, 0.94);
    paintEllipse(buf, ox, oy, 82, 64, 16, 22, 0, 0.96, 0.92);
    // Carve hollow frog in center-rear
    for (let py = 52; py <= 76; py++) {
      for (let px = 38; px <= 68; px++) {
        const d = Math.hypot((px - 50) / 18, (py - 64) / 12);
        if (d < 1) {
          const idx = ((oy + py) * TRACK_ATLAS_SIZE + (ox + px)) * 4;
          buf[idx + 3] = Math.round(buf[idx + 3] * d * 0.4);
        }
      }
    }
  } else if (arch === 'drag') {
    // Twin heavy furrow lines + disturbed grit
    paintSegment(buf, ox, oy, 18, 46, 110, 48, 9, 0.90, 0.85);
    paintSegment(buf, ox, oy, 18, 82, 110, 80, 9, 0.90, 0.85);
    paintSegment(buf, ox, oy, 26, 64, 102, 64, 5, 0.82, 0.55);
  } else if (arch === 'blood_spoor') {
    // Organic wounded blood trail: main droplet + satellite drops pointing +X
    paintEllipse(buf, ox, oy, 56, 62, 18, 14, 0.15, 0.96, 0.96);
    paintEllipse(buf, ox, oy, 88, 52, 9, 6, -0.2, 0.92, 0.90);
    paintEllipse(buf, ox, oy, 98, 72, 7, 5, 0.3, 0.90, 0.88);
    paintEllipse(buf, ox, oy, 36, 78, 8, 7, 0, 0.88, 0.85);
    paintEllipse(buf, ox, oy, 74, 86, 6, 5, 0.1, 0.85, 0.80);
  } else if (arch === 'blaze') {
    // Ranger chalk trail-blaze: crisp chevron pointing +X inside diamond ticks
    paintSegment(buf, ox, oy, 38, 28, 92, 64, 6.5, 0.98, 0.96);
    paintSegment(buf, ox, oy, 92, 64, 38, 100, 6.5, 0.98, 0.96);
    paintSegment(buf, ox, oy, 24, 64, 72, 64, 4.5, 0.92, 0.88);
    paintEllipse(buf, ox, oy, 102, 64, 6, 6, 0, 0.98, 0.92);
  }
}

/** @type {{ width: number, height: number, colors: Uint8Array } | null} */
let _atlasColor32 = null;
/** @type {WeakMap<object, any>} */
let _uploadedTexByRenderer = new WeakMap();

/** Whether the procedural 512x512 track atlas has been generated yet. */
export function hasTrackAtlas() {
  return _atlasColor32 !== null;
}

/**
 * Generates (once, lazily) and returns the 512x512 RGBA `color32` atlas
 * (`{ width: 512, height: 512, colors: Uint8Array }`) for `TRACK_ATLAS_ARCHIVE = 38394`.
 */
export function getTrackAtlas() {
  if (_atlasColor32) return _atlasColor32;
  const colors = new Uint8Array(TRACK_ATLAS_SIZE * TRACK_ATLAS_SIZE * 4);
  for (const arch of TRACK_ARCHETYPES) {
    drawArchetypeCell(colors, arch);
  }
  _atlasColor32 = {
    width: TRACK_ATLAS_SIZE,
    height: TRACK_ATLAS_SIZE,
    colors,
  };
  return _atlasColor32;
}

/**
 * Lazily uploads `TRACK_ATLAS_ARCHIVE = 38394` to `renderer` on first 3D track draw.
 * Returns cached GPU texture handle, or `null` if renderer lacks `uploadTexture`.
 * @param {any} renderer
 */
export function uploadTrackAtlas(renderer) {
  if (!renderer || typeof renderer.uploadTexture !== 'function') return null;
  if (_uploadedTexByRenderer.has(renderer)) {
    return _uploadedTexByRenderer.get(renderer);
  }
  const tex =
    renderer.uploadTexture(TRACK_ATLAS_ARCHIVE, TRACK_ATLAS_RECORD, getTrackAtlas(), {
      smooth: true,
      alpha: true,
    }) ?? null;
  _uploadedTexByRenderer.set(renderer, tex);
  return tex;
}

/** Test-only reset for verifying strict lazy generation & upload behavior. */
export function _resetTrackAtlasForTests() {
  _atlasColor32 = null;
  _uploadedTexByRenderer = new WeakMap();
}

// ── MobileType -> Track Archetype Classifier ─────────────────────────────────

/** @type {Set<number>} */
const PAW_TYPES = new Set([
  MOBILE_TYPES.Rat,
  MOBILE_TYPES.GrizzlyBear,
  MOBILE_TYPES.SabertoothTiger,
  MOBILE_TYPES.Spider,
  MOBILE_TYPES.Werewolf,
  MOBILE_TYPES.Wereboar,
]);

/** @type {Set<number>} */
const CLAW_TYPES = new Set([
  MOBILE_TYPES.Imp,
  MOBILE_TYPES.Spriggan,
  MOBILE_TYPES.Harpy,
  MOBILE_TYPES.Daedroth,
  MOBILE_TYPES.FireDaedra,
  MOBILE_TYPES.FrostDaedra,
  MOBILE_TYPES.DaedraSeducer,
  MOBILE_TYPES.DaedraLord,
  MOBILE_TYPES.Gargoyle,
  MOBILE_TYPES.Dragonling,
  MOBILE_TYPES.Dragonling_Alternate,
  MOBILE_TYPES.Dreugh,
  MOBILE_TYPES.GiantScorpion,
]);

/** @type {Set<number>} */
const HOOF_TYPES = new Set([
  MOBILE_TYPES.Centaur,
  MOBILE_TYPES.Horse_Invalid,
]);

/** @type {Set<number>} */
const DRAG_TYPES = new Set([
  MOBILE_TYPES.Zombie,
  MOBILE_TYPES.Mummy,
  MOBILE_TYPES.Giant,
  MOBILE_TYPES.FleshAtronach,
  MOBILE_TYPES.IronAtronach,
  MOBILE_TYPES.FireAtronach,
  MOBILE_TYPES.IceAtronach,
  MOBILE_TYPES.Slaughterfish,
  MOBILE_TYPES.Lamia,
  MOBILE_TYPES.Nymph,
]);

/**
 * Classifies a Daggerfall `MOBILE_TYPES` id into one of the 5 movement track
 * archetypes (`'boot' | 'paw' | 'claw' | 'hoof' | 'drag'`).
 * @param {number|null|undefined} mobileType
 * @returns {'boot'|'paw'|'claw'|'hoof'|'drag'}
 */
export function archetypeForMobileType(mobileType) {
  if (!Number.isFinite(mobileType)) return 'boot';
  const mt = Number(mobileType);
  if (PAW_TYPES.has(mt)) return 'paw';
  if (CLAW_TYPES.has(mt)) return 'claw';
  if (HOOF_TYPES.has(mt)) return 'hoof';
  if (DRAG_TYPES.has(mt)) return 'drag';
  return 'boot';
}
