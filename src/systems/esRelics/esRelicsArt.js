// @ts-check
// ═══════════════════════════════════════════════════════════════════
// ELDER SCROLLS RELICS — DERIVED RUNTIME TEXTURES (Daggerfall Forever)
//
// Builds tinted 2D inventory icons at runtime directly from the player's
// own ARENA2 TEXTURE.### records via textureReplacement.js `standIn` + `build`.
// Zero new art shipped in repo.
// ═══════════════════════════════════════════════════════════════════

import { addVendorTextures } from '../textureReplacement.js';
import { ES_RELIC_RECORDS } from './esRelicsData.js';

export const ES_RELICS_ARCHIVE = 38390;

const _recordById = new Map(ES_RELIC_RECORDS.map((r, i) => [r.id, i]));

export function esRelicArtAddress(id) {
  const rec = _recordById.get(id);
  return rec == null ? null : { archive: ES_RELICS_ARCHIVE, record: rec };
}

const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

function tintRgba(src, art) {
  const { width, height, data } = src;
  const out = new Uint8Array(data.length);
  const s = art.strength ?? 0.6;
  const bright = art.bright ?? 1.0;
  const split = Array.isArray(art.splitTint) ? art.splitTint : null;
  const baseTint = art.tint ?? [255, 255, 255];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = data[i + 3];
      if (a === 0) continue;
      const [tr, tg, tb] = split ? (x / width + y / height < 1 ? split[0] : split[1]) : baseTint;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      out[i] = clampByte((r * (1 - s) + tr * (0.35 + 0.85 * lum) * s) * bright);
      out[i + 1] = clampByte((g * (1 - s) + tg * (0.35 + 0.85 * lum) * s) * bright);
      out[i + 2] = clampByte((b * (1 - s) + tb * (0.35 + 0.85 * lum) * s) * bright);
      out[i + 3] = a;
    }
  }
  return { width, height, data: out };
}

let _registered = false;

export function registerEsRelicsArt() {
  if (_registered) return;
  _registered = true;
  const entries = ES_RELIC_RECORDS.map((rec, index) => ({
    archive: ES_RELICS_ARCHIVE,
    record: index,
    frame: 0,
    map: 'Albedo',
    standIn: true,
    fileName: `esrelic_${rec.id}`,
    build: async (ctx) => {
      const src = await ctx.classicRgba(rec.art.srcArchive, rec.art.srcRecord, 0);
      if (!src?.width) return null;
      return tintRgba(src, rec.art);
    },
  }));
  addVendorTextures(entries);
}
