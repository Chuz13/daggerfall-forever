// @ts-check
// Thin runtime helper for wod_info / wod_tp / wod_audit console commands.
// Extracted from world.js to keep bootWorld thin.

import { inBay } from '../world/tamriel/tamrielFrame.js';
import { wodSiteClear } from '../world/road/roadClearance.js';
import { pickFrontierSite } from '../world/frontier/frontierPicker.js';
import { regionRiskTierOf } from '../systems/regionRisk.js';
import { ghostfenceBeside } from '../world/tamriel/ghostfence.js';
import { redMountainLavaIn } from '../world/tamriel/redMountain.js';

/**
 * Creates the runtime adapter consumed by `registerWodDebugRuntime`.
 * Fast path searches loaded pixels (±20 px local corridor preferred).
 * Fallback scans Chebyshev rings up to `±maxRadius` (default 60 px) using the
 * real stock/expanded WoD pickers, teleports, verifies `wodPickInfo` stood,
 * and retries up to `maxTeleports` (default 5) if slope/water rejects a candidate.
 *
 * @param {{
 *   built: () => Map<string, any>,
 *   playerTravelPixel: () => { x: number, y: number },
 *   pixelTranslation: (px: number, py: number) => ArrayLike<number>,
 *   heightAt: (wx: number, wz: number) => number | undefined,
 *   placePlayer: (wx: number, wy: number, wz: number, yaw?: number) => void,
 *   wodExpanded: () => boolean,
 *   wodExpandedMode?: () => string,
 *   roadsidePostsMode?: () => string,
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
  const maxRadius = Number.isFinite(deps.maxRadius) ? Math.max(0, deps.maxRadius) : 60;
  const maxTeleports = Number.isFinite(deps.maxTeleports) ? Math.max(1, deps.maxTeleports) : 5;

  const getMode = () => deps.wodExpandedMode?.() ?? (deps.wodExpanded() ? 'standard' : 'off');
  const getRoadsideMode = () => deps.roadsidePostsMode?.() ?? 'populated';

  const siteInfoOf = (p) => p?.frontierSite ?? p?.wodPickInfo ?? null;

  const matchesNeedle = (entry, needle) => {
    if (!entry) return false;
    if (!needle) return true;
    const fields = [
      entry.id,
      entry.prefabName,
      entry.blockName,
      entry.name,
      entry.displayName,
      entry.family,
      entry.tier,
      entry.role,
      entry.backend,
    ];
    for (let i = 0; i < fields.length; i++) {
      if (fields[i] != null && String(fields[i]).toLowerCase().includes(needle)) return true;
    }
    return false;
  };

  const placeInFront = (best) => {
    const w = siteInfoOf(best);
    const sh = best.frontierStronghold ?? null;
    const t = deps.pixelTranslation(best.px, best.py);
    if (sh || w?.backend === 'rmb' || w?.backend === 'centerpiece' || w?.tier === 'stronghold') {
      const cx = sh?.center ? t[0] + sh.center[0] : t[0] + (w.rect.x + w.rect.width * 0.5) * 6.4;
      const cz = sh?.center ? t[2] + sh.center[2] : t[2] + (w.rect.y + w.rect.height * 0.5) * 6.4;
      const halfSpan = Math.max(w.rect.width, w.rect.height) * 3.2;
      const standOff = halfSpan + (w?.backend === 'centerpiece' || sh?.backend === 'centerpiece' ? 14 : 16);
      let dirX = 0;
      let dirZ = 1;
      if (sh?.primaryDoor?.normal) {
        const nx = sh.primaryDoor.normal[0];
        const nz = sh.primaryDoor.normal[2];
        const len = Math.hypot(nx, nz);
        if (len > 0.1) {
          dirX = nx / len;
          dirZ = nz / len;
        }
      }
      const wx = cx + dirX * standOff;
      const wz = cz + dirZ * standOff;
      const gy = deps.heightAt(wx, wz) ?? (best.centerHeight ?? 0);
      const faceYaw = Math.atan2(cx - wx, cz - wz);
      deps.placePlayer(wx, gy + 0.5, wz, faceYaw);
      return w;
    }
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
      const fPicks = pickFrontierSite(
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
          roadsideMode: getRoadsideMode(),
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
      if (!fPicks.length) return false;
      return matchesNeedle(fPicks[0], needle);
    }
    return false;
  };

  return {
    info: () => {
      const { x, y } = deps.playerTravelPixel();
      const p = deps.built().get(`${x},${y}`);
      if (!p) return `Pixel ${x},${y} not built.`;
      const w = siteInfoOf(p);
      return w
        ? `Pixel ${x},${y}: ${w.name} (${w.expanded ? 'expanded' : 'stock'}) rect=${w.rect.x},${w.rect.y} ${w.rect.width}x${w.rect.height} hearths=${p.hearths?.length ?? 0} pop=${p.frontierPopulation?.length ?? 0}`
        : `Pixel ${x},${y}: no WoD/Frontier site (hearths=${p.hearths?.length ?? 0}, wodExpanded=${deps.wodExpanded()}, mode=${getMode()}, roadside=${getRoadsideMode()})`;
    },
    audit: () => {
      const rows = [];
      for (const p of deps.built().values()) {
        const w = siteInfoOf(p);
        if (!w) continue;
        rows.push(`${p.px},${p.py} ${w.name} (${w.expanded ? 'exp' : 'stock'}) h=${p.hearths?.length ?? 0} pop=${p.frontierPopulation?.length ?? 0}`);
      }
      return rows.length ? `WoD/Frontier sites loaded (${rows.length}):\n${rows.join('\n')}` : 'No WoD/Frontier sites in loaded pixels.';
    },
    tp: async (query) => {
      const needle = String(query ?? '').toLowerCase();
      const here = deps.playerTravelPixel();
      let best = null;
      let bestDist = Infinity;
      let fallback = null;
      let fallbackDist = Infinity;
      for (const p of deps.built().values()) {
        const w = siteInfoOf(p);
        const matches = matchesNeedle(w, needle) || matchesNeedle(p.frontierStronghold, needle);
        if (!matches) continue;
        const dx = p.px - here.x;
        const dy = p.py - here.y;
        // Prefer nearest match within the ±20 px local travel corridor (40×40), else closest loaded match
        const d = Math.hypot(dx, dy);
        if (Math.abs(dx) <= 20 && Math.abs(dy) <= 20) {
          if (d < bestDist) {
            best = p;
            bestDist = d;
          }
        } else if (d < fallbackDist) {
          fallback = p;
          fallbackDist = d;
        }
      }
      if (!best) best = fallback;
      if (best) {
        if ((best._stride ?? 1) > 1 && deps.tele2pixel) {
          const ok = await deps.tele2pixel(best.px, best.py);
          if (ok) best = deps.built().get(`${best.px},${best.py}`) ?? best;
        }
        const w = placeInFront(best);
        return `Teleported to ${w.name} (${w.expanded ? 'expanded' : 'stock'}) at pixel ${best.px},${best.py}.`;
      }

      if (!deps.tele2pixel || (!deps.readTile && !deps.stockPicksFor && !deps.wod)) {
        return `No loaded WoD/Frontier site matching "${query || '*'}".`;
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
              const w = siteInfoOf(landed);
              if (matchesNeedle(w, needle) || matchesNeedle(landed?.frontierStronghold, needle)) {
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

      const hereTile = deps.readTile ? deps.readTile(here.x, here.y) : null;
      const oceanHint = hereTile?.climateIndex === 223 ? ' (current pixel is ocean)' : '';
      return `No WoD/Frontier site matching "${query || '*'}" found within ±${maxRadius} pixels of (${here.x},${here.y}) (mode=${mode}, roadside=${getRoadsideMode()})${oceanHint}.`;
    },
  };
}
