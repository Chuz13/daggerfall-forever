// @ts-check
// ═══════════════════════════════════════════════════════════════════
// SKYRIM-LIKE ALCHEMY — RUNTIME DERIVED TEXTURES (Daggerfall Forever)
//
// Virtual archive 38391 built lazily via addVendorTextures standIn
// over player's ARENA2 TEXTURE.205 (bottles, herbs, gems). Supports
// built-in custom potion/poison bottle tints and Mod API v2 iconTint.
// ═══════════════════════════════════════════════════════════════════

import { addVendorTextures } from '../textureReplacement.js';

export const ALCHEMY_ART_ARCHIVE = 38391;
export const APPARATUS_ART_BASE_RECORD = 40;

const APPARATUS_SOURCES = Object.freeze({
  mortar: { srcArchive: 218, srcRecord: 0 },     // Clay Jar (25x21)
  alembic: { srcArchive: 208, srcRecord: 2 },    // Flask on Burner (31x51)
  retort: { srcArchive: 253, srcRecord: 41 },    // Bent-Neck Flask (31x35)
  calcinator: { srcArchive: 205, srcRecord: 41 }, // Covered Pot (19x20)
});

const APPARATUS_TIER_TINTS = Object.freeze({
  apprentice: { tint: [198, 134, 92], strength: 0.36, bright: 1.0 },
  journeyman: { tint: [184, 198, 214], strength: 0.48, bright: 1.04 },
  master: { tint: [238, 196, 78], strength: 0.56, bright: 1.06 },
  grandmaster: { tint: [218, 66, 84], strength: 0.60, bright: 1.06 },
  secretMaster: { tint: [176, 108, 246], strength: 0.66, bright: 1.12 },
});

const APPARATUS_KIND_ORDER = Object.freeze(['mortar', 'alembic', 'retort', 'calcinator']);
const APPARATUS_TIER_ORDER = Object.freeze(['apprentice', 'journeyman', 'master', 'grandmaster', 'secretMaster']);

const BOTTLE_PRESETS = Object.freeze({
  health: { record: 0, srcRecord: 15, tint: [220, 48, 56], strength: 0.55, bright: 1.05 },
  magicka: { record: 1, srcRecord: 12, tint: [56, 128, 240], strength: 0.55, bright: 1.05 },
  stamina: { record: 2, srcRecord: 11, tint: [72, 200, 108], strength: 0.6, bright: 1.05 },
  cure: { record: 3, srcRecord: 35, tint: [96, 224, 168], strength: 0.55, bright: 1.08 },
  fortify: { record: 4, srcRecord: 13, tint: [236, 152, 48], strength: 0.6, bright: 1.05 },
  regen: { record: 5, srcRecord: 16, tint: [248, 88, 128], strength: 0.58, bright: 1.08 },
  resistFire: { record: 6, srcRecord: 34, tint: [245, 92, 36], strength: 0.65, bright: 1.05 },
  resistFrost: { record: 7, srcRecord: 34, tint: [96, 210, 255], strength: 0.65, bright: 1.08 },
  resistShock: { record: 8, srcRecord: 34, tint: [184, 132, 255], strength: 0.65, bright: 1.08 },
  water: { record: 9, srcRecord: 32, tint: [64, 188, 224], strength: 0.6, bright: 1.05 },
  illusion: { record: 10, srcRecord: 33, tint: [176, 120, 240], strength: 0.6, bright: 1.05 },
  arcane: { record: 11, srcRecord: 33, tint: [110, 148, 255], strength: 0.62, bright: 1.08 },
  gold: { record: 12, srcRecord: 11, tint: [248, 204, 64], strength: 0.68, bright: 1.1 },
  poison: { record: 13, srcRecord: 14, tint: [72, 216, 56], strength: 0.68, bright: 1.04 },
  poisonArcane: { record: 14, srcRecord: 14, tint: [164, 68, 224], strength: 0.68, bright: 1.04 },
  elixir: { record: 15, srcRecord: 35, tint: [255, 224, 120], strength: 0.55, bright: 1.12 },
});

const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

function tintRgba(src, art) {
  const { width, height, data } = src;
  const out = new Uint8Array(data.length);
  const s = art.strength ?? 0.6;
  const bright = art.bright ?? 1.0;
  const baseTint = art.tint ?? [255, 255, 255];
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 0) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    out[i] = clampByte((r * (1 - s) + baseTint[0] * (0.35 + 0.85 * lum) * s) * bright);
    out[i + 1] = clampByte((g * (1 - s) + baseTint[1] * (0.35 + 0.85 * lum) * s) * bright);
    out[i + 2] = clampByte((b * (1 - s) + baseTint[2] * (0.35 + 0.85 * lum) * s) * bright);
    out[i + 3] = a;
  }
  return { width, height, data: out };
}

let _registeredBase = false;

export function registerAlchemyArt() {
  if (_registeredBase) return;
  _registeredBase = true;
  const entries = Object.entries(BOTTLE_PRESETS).map(([key, cfg]) => ({
    archive: ALCHEMY_ART_ARCHIVE,
    record: cfg.record,
    frame: 0,
    map: 'Albedo',
    standIn: true,
    fileName: `alchemy_bottle_${key}`,
    build: async (ctx) => {
      const src = await ctx.classicRgba(205, cfg.srcRecord, 0);
      if (!src?.width) return null;
      return tintRgba(src, cfg);
    },
  }));
  for (let ki = 0; ki < APPARATUS_KIND_ORDER.length; ki++) {
    const kind = APPARATUS_KIND_ORDER[ki];
    const srcCfg = APPARATUS_SOURCES[kind];
    for (let ti = 0; ti < APPARATUS_TIER_ORDER.length; ti++) {
      const tier = APPARATUS_TIER_ORDER[ti];
      const tintCfg = APPARATUS_TIER_TINTS[tier];
      const record = APPARATUS_ART_BASE_RECORD + ki * APPARATUS_TIER_ORDER.length + ti;
      entries.push({
        archive: ALCHEMY_ART_ARCHIVE,
        record,
        frame: 0,
        map: 'Albedo',
        standIn: true,
        fileName: `alchemy_appa_${kind}_${tier}`,
        build: async (ctx) => {
          const src = await ctx.classicRgba(srcCfg.srcArchive, srcCfg.srcRecord, 0);
          if (!src?.width) return null;
          return tintRgba(src, tintCfg);
        },
      });
    }
  }
  addVendorTextures(entries);
}

/**
 * Return `{ archive, record }` for a built-in apparatus icon (records 40..59).
 * @param {'mortar'|'alembic'|'retort'|'calcinator'} kind
 * @param {'apprentice'|'journeyman'|'master'|'grandmaster'|'secretMaster'} tier
 * @returns {{ archive: number, record: number }}
 */
export function apparatusArtOf(kind, tier) {
  registerAlchemyArt();
  const ki = Math.max(0, APPARATUS_KIND_ORDER.indexOf(kind));
  const ti = Math.max(0, APPARATUS_TIER_ORDER.indexOf(tier));
  return { archive: ALCHEMY_ART_ARCHIVE, record: APPARATUS_ART_BASE_RECORD + ki * APPARATUS_TIER_ORDER.length + ti };
}

/**
 * Return `{ archive, record }` for a built-in bottle tint preset.
 * @param {string} tintKey
 * @returns {{ archive: number, record: number }}
 */
export function alchemyBottleArt(tintKey) {
  registerAlchemyArt();
  const cfg = BOTTLE_PRESETS[tintKey] ?? BOTTLE_PRESETS.health;
  return { archive: ALCHEMY_ART_ARCHIVE, record: cfg.record };
}

let _nextModRecord = 100;
/** @type {Map<string, number>} */
const _modArtRecords = new Map();

/**
 * Register a mod iconTint entry and return `{ archive: ALCHEMY_ART_ARCHIVE, record }`.
 * Reuses the same record slot if the same key is re-registered during live mod rescan.
 * @param {string} key
 * @param {{ srcArchive?: number, srcRecord: number, tint: number[], strength?: number, bright?: number }} art
 * @returns {{ archive: number, record: number } | null}
 */
export function registerModAlchemyTint(key, art) {
  if (!key || !art || !Number.isInteger(art.srcRecord) || !Array.isArray(art.tint) || art.tint.length < 3) {
    return null;
  }
  registerAlchemyArt();
  let rec = _modArtRecords.get(key);
  if (rec == null) {
    rec = _nextModRecord++;
    _modArtRecords.set(key, rec);
  }
  const srcArchive = Number.isInteger(art.srcArchive) ? art.srcArchive : 205;
  addVendorTextures([
    {
      archive: ALCHEMY_ART_ARCHIVE,
      record: rec,
      frame: 0,
      map: 'Albedo',
      standIn: true,
      fileName: `alchemy_mod_${key.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
      build: async (ctx) => {
        const src = await ctx.classicRgba(srcArchive, art.srcRecord, 0);
        if (!src?.width) return null;
        return tintRgba(src, art);
      },
    },
  ]);
  return { archive: ALCHEMY_ART_ARCHIVE, record: rec };
}

export function clearModAlchemyTints() {
  // Keep allocated record indices stable for texture cache safety; ModDataSync overwrites on rescan.
}
