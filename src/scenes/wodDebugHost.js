// @ts-check
// Thin runtime helper for wod_info / wod_tp / wod_audit console commands.
// Extracted from world.js to keep bootWorld thin.

import { inBay } from '../world/tamriel/tamrielFrame.js';
import { wodSiteClear } from '../world/road/roadClearance.js';
import { pickExpandedWod } from '../world/worldOfDaggerfall/wodExpanded.js';
import { regionRiskTierOf } from '../systems/regionRisk.js';
import { ghostfenceBeside } from '../world/tamriel/ghostfence.js';
import { redMountainLavaIn } from '../world/tamriel/redMountain.js';

/**
 * Creates the runtime adapter consumed by `registerWodDebugRuntime`.
 * Fast path searches loaded pixels (±20 px local corridor preferred).
 * Fallback scans Chebyshev rings up to `±maxRadius` (default 40 px) using the
 * real stock/expanded WoD pickers, teleports, verifies `wodPickInfo` stood,
 * and retries up to `maxTeleports` (default 5) if slope/water rejects a candidate.
 *
 * @param {{
 *   built: () => Map<string, any>,
 *   playerTravelPixel: () => { x: number, y: number },
 *   pixelTranslation: (px: number, py: number) => ArrayLike<number>,
 *   heightAt: (wx: number, wz: number) => number | undefined,
 *   placePlayer: (wx: number, wy: number, wz: number) => void,
 *   wodExpanded: () => boolean,
 *   wodExpandedMode?: () => string,
 *   tele2pixel?: (px: number, py: number) => Promise<boolean>,
 *   hasLocation?: (px: number, py: number) => boolean,
 *   readTile?: (px: number, py: number) => { worldHeight: number, regionIndex: number, climateIndex: number, provinceKey?: string | null },
 *   roads?: () => any,
 *   wod?: () => any,
 *   wodPathsPoint?: (x: number, y: number) => number,
 *   stockPicksFor?: (px: number, py: number) => any[],
 *   maxRadius?: number,
 *   maxTeleports?: number,
 * }} deps
 */
export function createWodDebugRuntime(deps) {
  const maxRadius = Number.isFinite(deps.maxRadius) ? Math.max(0, deps.maxRadius) : 40;
  const maxTeleports = Number.isFinite(deps.maxTeleports) ? Math.max(1, deps.maxTeleports) : 5;

  const getMode = () => deps.wodExpandedMode?.() ?? (deps.wodExpanded() ? 'standard' : 'off');

  const placeInFront = (best) => {
    const w = best.wodPickInfo;
    const t = deps.pixelTranslation(best.px, best.py);
    const wx = t[0] + (w.rect.x + w.rect.width * 0.5) * 6.4;
    const wz = t[2] + (w.rect.y + w.rect.height + 1.5) * 6.4;
    const gy = deps.heightAt(wx, wz) ?? (best.centerHeight ?? 0);
    deps.placePlayer(wx, gy + 0.5, wz);
    return w;
  };

  const stockPicksAt = (px, py, tile, roads) => {
    if (deps.stockPicksFor) return deps.stockPicksFor(px, py) ?? [];
    const wod = deps.wod?.();
    if (!wod || wod.isExpandedStub || !tile) return [];
    try {
      return wod.picksFor(
        {
          mapPixelX: px,
          mapPixelY: py,
          hasLocation: false,
          worldHeight: tile.worldHeight,
          regionIndex: tile.regionIndex,
        },
        deps.wodPathsPoint ?? null,
        (name, prefab, rect) => wodSiteClear(roads, px, py, name, prefab, rect),
      ) ?? [];
    } catch {
      return [];
    }
  };

  const matchCandidate = (px, py, needle, mode, roads) => {
    const inBayNow = inBay(px, py);
    const tile = deps.readTile ? deps.readTile(px, py) : null;
    if (inBayNow && (deps.stockPicksFor || deps.wod)) {
      const stock = stockPicksAt(px, py, tile, roads);
      if (stock.length > 0) {
        return stock.some((p) => {
          const name = String(p?.prefabName ?? p?.name ?? '').toLowerCase();
          return !needle || name.includes(needle);
        });
      }
    }
    if (mode !== 'off' && tile) {
      const expPicks = pickExpandedWod(
        {
          mapPixelX: px,
          mapPixelY: py,
          hasLocation: false,
          worldHeight: tile.worldHeight,
          regionIndex: tile.regionIndex,
          climateIndex: tile.climateIndex,
        },
        {
          mode,
          roads,
          provinceKey: tile.provinceKey ?? null,
          riskTier: regionRiskTierOf(tile.regionIndex),
          hasCarvedWater: false,
          bridges: null,
          inGhostfence: !inBayNow && ghostfenceBeside(px, py),
          inLava: !inBayNow && redMountainLavaIn(px, py),
          hasStockPick: false,
          hasLair: false,
        },
      );
      if (!expPicks.length) return false;
      const name = String(expPicks[0]?.prefabName ?? expPicks[0]?.name ?? '').toLowerCase();
      return !needle || name.includes(needle);
    }
    return false;
  };

  return {
    info: () => {
      const { x, y } = deps.playerTravelPixel();
      const p = deps.built().get(`${x},${y}`);
      if (!p) return `Pixel ${x},${y} not built.`;
      const w = p.wodPickInfo;
      return w
        ? `Pixel ${x},${y}: ${w.name} (${w.expanded ? 'expanded' : 'stock'}) rect=${w.rect.x},${w.rect.y} ${w.rect.width}x${w.rect.height} hearths=${p.hearths?.length ?? 0}`
        : `Pixel ${x},${y}: no WoD site (hearths=${p.hearths?.length ?? 0}, wodExpanded=${deps.wodExpanded()}, mode=${getMode()})`;
    },
    audit: () => {
      const rows = [];
      for (const p of deps.built().values()) {
        if (!p.wodPickInfo) continue;
        rows.push(`${p.px},${p.py} ${p.wodPickInfo.name} (${p.wodPickInfo.expanded ? 'exp' : 'stock'}) h=${p.hearths?.length ?? 0}`);
      }
      return rows.length ? `WoD sites loaded (${rows.length}):\n${rows.join('\n')}` : 'No WoD sites in loaded pixels.';
    },
    tp: async (query) => {
      const needle = String(query ?? '').toLowerCase();
      const here = deps.playerTravelPixel();
      let best = null;
      let bestDist = Infinity;
      for (const p of deps.built().values()) {
        const w = p.wodPickInfo;
        if (!w || (needle && !w.name.toLowerCase().includes(needle))) continue;
        const dx = p.px - here.x;
        const dy = p.py - here.y;
        // Prefer nearest match within the ±20 px local travel corridor (40×40)
        const d = Math.hypot(dx, dy);
        if (Math.abs(dx) <= 20 && Math.abs(dy) <= 20 && d < bestDist) {
          best = p;
          bestDist = d;
        } else if (!best) {
          best = p;
        }
      }
      if (best) {
        const w = placeInFront(best);
        return `Teleported to ${w.name} (${w.expanded ? 'expanded' : 'stock'}) at pixel ${best.px},${best.py}.`;
      }

      if (!deps.tele2pixel || (!deps.readTile && !deps.stockPicksFor && !deps.wod)) {
        return `No loaded WoD site matching "${query || '*'}".`;
      }

      const mode = getMode();
      const roads = deps.roads?.() ?? null;
      const built = deps.built();
      let tried = 0;

      for (let r = 0; r <= maxRadius; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const px = here.x + dx;
            const py = here.y + dy;
            const key = `${px},${py}`;
            if (built.has(key)) continue;
            if (deps.hasLocation?.(px, py)) continue;
            if (!matchCandidate(px, py, needle, mode, roads)) continue;

            tried++;
            const ok = await deps.tele2pixel(px, py);
            if (ok) {
              const landed = deps.built().get(key);
              const w = landed?.wodPickInfo;
              if (w && (!needle || w.name.toLowerCase().includes(needle))) {
                placeInFront(landed);
                return `Teleported to ${w.name} (${w.expanded ? 'expanded' : 'stock'}) at pixel ${landed.px},${landed.py} (scanned r=${r}).`;
              }
            }
            if (tried >= maxTeleports) {
              return `Found ${tried} candidate pixel(s) for "${query || '*'}", but terrain/water rejected placement at all of them.`;
            }
          }
        }
      }

      return `No WoD site matching "${query || '*'}" found within ±${maxRadius} pixels of (${here.x},${here.y}) (mode=${mode}).`;
    },
  };
}
