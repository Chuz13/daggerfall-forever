// @ts-check
// Runtime 2D sprite builder for Morrowind Bestiary (archives 38600..38628).
// Derives tinted & scaled billboard frames lazily on demand from ARENA2 TEXTURE.### or bundled DEX PNGs.

import { addVendorTextures, decodePng } from '../textureReplacement.js';
import { registerBillboardXml } from '../../world/billboardXml.js';
import { APP_ROOT } from '../appRoot.js';
import { DEX_ART } from '../enemyExpansion/dexArt.js';
import { DEX_OWN_ART } from '../enemyExpansion/dexSprites.js';
import { ARENA2_MONSTER_FRAMES, MW_BESTIARY_ENTRIES } from './mwBestiaryData.js';

const artUrl = (name) =>
  new URL(`${DEX_OWN_ART}${name}.png`, APP_ROOT ?? globalThis.document?.baseURI ?? 'http://localhost/').href;

async function fetchPng(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`[mwBestiary] ${url}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/** Luminance-preserving tint with optional desaturation & brightness boost. */
export function tintSpriteRgba(src, art) {
  const { width, height, data } = src;
  const out = new Uint8Array(data.length);
  const s = art.s ?? 0;
  const bright = art.bright ?? 1.0;
  const desat = art.desat ?? 0;
  const [tr, tg, tb] = art.tint ?? [255, 255, 255];
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 0) continue;
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (desat > 0) {
      const gray = lum * 255;
      r = r * (1 - desat) + gray * desat;
      g = g * (1 - desat) + gray * desat;
      b = b * (1 - desat) + gray * desat;
    }
    out[i] = clampByte((r * (1 - s) + tr * (0.35 + 0.85 * lum) * s) * bright);
    out[i + 1] = clampByte((g * (1 - s) + tg * (0.35 + 0.85 * lum) * s) * bright);
    out[i + 2] = clampByte((b * (1 - s) + tb * (0.35 + 0.85 * lum) * s) * bright);
    out[i + 3] = a;
  }
  return { width, height, data: out };
}

/** Build textureReplacement entries for all 29 bestiary creatures. */
export function mwBestiarySpriteEntries({ fetchBytes = fetchPng, decode = decodePng } = {}) {
  const out = [];
  for (const entry of MW_BESTIARY_ENTRIES) {
    const { art } = entry;
    if (art.srcType === 'arena2') {
      const frames = ARENA2_MONSTER_FRAMES[art.srcArchive] ?? [];
      frames.forEach((n, record) => {
        for (let frame = 0; frame < n; frame++) {
          out.push({
            archive: art.archive,
            record,
            frame,
            map: 'Albedo',
            standIn: true,
            readOnly: true,
            fileName: `mwbestiary_${entry.key}_${record}-${frame}`,
            build: async (ctx) => {
              const src = await ctx.classicRgba(art.srcArchive, record, frame);
              return src?.width ? tintSpriteRgba(src, art) : null;
            },
          });
        }
      });
    } else {
      const dexArt = DEX_ART[art.srcArchive];
      const frames = dexArt?.frames ?? [];
      frames.forEach((n, record) => {
        for (let frame = 0; frame < n; frame++) {
          const url = artUrl(`${art.srcArchive}_${record}-${frame}`);
          out.push({
            archive: art.archive,
            record,
            frame,
            map: 'Albedo',
            standIn: true,
            readOnly: true,
            fileName: `mwbestiary_${entry.key}_${record}-${frame}`,
            build: async () => {
              const bytes = await fetchBytes(url);
              const src = await decode(bytes);
              return src?.width ? tintSpriteRgba(src, art) : null;
            },
          });
        }
      });
    }
  }
  return out;
}

/** Per-archive billboard XML scales for scaled 2D sprites. */
export function mwBestiaryXmlScales() {
  const out = {};
  for (const entry of MW_BESTIARY_ENTRIES) {
    const { art } = entry;
    const mult = art.scale ?? 1;
    if (art.srcType === 'arena2') {
      if (mult === 1) continue;
      const frames = ARENA2_MONSTER_FRAMES[art.srcArchive] ?? [];
      const recScale = {};
      for (let r = 0; r < frames.length; r++) recScale[String(r)] = [mult, mult];
      out[art.archive] = recScale;
    } else {
      const dexArt = DEX_ART[art.srcArchive];
      const baseScales = dexArt?.scale;
      if (!baseScales && mult === 1) continue;
      const frames = dexArt?.frames ?? [];
      const recScale = {};
      for (let r = 0; r < frames.length; r++) {
        const b = baseScales?.[String(r)] ?? [1, 1];
        recScale[String(r)] = [b[0] * mult, b[1] * mult];
      }
      out[art.archive] = recScale;
    }
  }
  return out;
}

let _installed = false;
export function installMwBestiaryArt(opts = {}) {
  if (_installed) return 0;
  _installed = true;
  registerBillboardXml('dff-mw-bestiary', mwBestiaryXmlScales());
  return addVendorTextures(mwBestiarySpriteEntries(opts));
}

export function _resetMwBestiaryArt() {
  _installed = false;
}
