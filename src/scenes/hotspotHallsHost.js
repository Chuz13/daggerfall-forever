// @ts-check
// ═══════════════════════════════════════════════════════════════════════════════
// HOTSPOT HALLS HOST (Wave 4C)
//
// Offline single-player Elite Halls placed at active Risk Hotspots that carry
// `hasHall === true`. Reuses `spawnTemplates` / `pickTemplate` /
// `synthesizeDungeonLocation` and `wildHallTemplateOk` (never a graveyard),
// with a strict eviction lock (`insideKey`) so rotating cycles or changing
// `feat:dff-hotspot-rotation` mid-dungeon never orphans the player's exit.
// ═══════════════════════════════════════════════════════════════════════════════

import { wildHallTemplateOk } from '../systems/wild/wildDungeons.js';
import { spawnTemplates, pickTemplate, synthesizeDungeonLocation } from '../world/spawnedDungeons.js';
import { inBay } from '../world/tamriel/tamrielFrame.js';
import { tamrielClimateAt } from '../world/tamriel/tamrielGround.js';
import { REGION_NAMES } from '../formats/mapsTables.js';
import { getWorldClimateSettings } from '../formats/mapsFile.js';
import { spawnedHallMapId } from '../net/wire.js';
import { riskHotspotsMode } from '../systems/riskHotspots.js';

const HOTSPOT_HALL_SALT = 0x484f5453; // 'HOTS'

/**
 * @param {{
 *   maps: any,
 *   locationIndex: Map<string, any>,
 *   isMainStory: (mapId?: number) => boolean,
 *   getActiveHotspots: (px: number, py: number) => any[],
 *   indexMoved: () => void,
 * }} deps
 */
export function createHotspotHalls({ maps, locationIndex, isMainStory, getActiveHotspots, indexMoved }) {
  /** @type {any[] | null} */
  let templates = null;
  /** Keys currently stood in `locationIndex` by this host. */
  const stood = new Set();

  /**
   * Stands an Elite Hotspot Hall on `(px, py)` if an active hotspot with `hasHall`
   * sits there and no non-hotspot place already owns the pixel.
   * @param {number} px
   * @param {number} py
   */
  const standAt = (px, py) => {
    if (riskHotspotsMode() === 'off') return null;
    const list = getActiveHotspots(px, py);
    const hs = list?.find((h) => h?.hasHall && h.x === px && h.y === py) ?? null;
    if (!hs) return null;

    const key = `${px},${py}`;
    const had = locationIndex.get(key);
    if (had && !had.hotspotHall) return null; // Never overwrite towns, capitals, quest dungeons, or superTier halls
    if (had?.hotspotHall?.id === hs.id) return had;

    templates ??= spawnTemplates(locationIndex.values(), isMainStory).filter(wildHallTemplateOk);
    const template = pickTemplate(templates, HOTSPOT_HALL_SALT, px, py);
    if (!template) return null;

    const climateIdx = inBay(px, py) ? maps.getClimateIndex(px, py) : tamrielClimateAt(px, py);
    const regionIndex = hs.regionIndex;
    const mapId = (spawnedHallMapId(px, py) ^ 0x04000000) >>> 0;
    const loc = synthesizeDungeonLocation(template, {
      salt: HOTSPOT_HALL_SALT,
      px,
      py,
      elite: true,
      mapId,
      where: {
        regionIndex,
        regionName: REGION_NAMES[regionIndex] ?? 'Tamriel',
        politic: inBay(px, py) ? maps.getPoliticIndex(px, py) : 128 + regionIndex,
        climate: getWorldClimateSettings(climateIdx),
      },
    });
    loc.hotspotHall = {
      id: hs.id,
      tier: hs.effectiveTier,
      effectiveTier: hs.effectiveTier,
      regionIndex,
      name: hs.name,
      isDynamic: Boolean(hs.isDynamic),
    };
    loc.name = hs.hallName;
    locationIndex.set(key, loc);
    stood.add(key);
    indexMoved();
    return loc;
  };

  /**
   * Evicts stale hotspot halls from `locationIndex`, strictly protecting
   * `insideKey` while the player is inside it.
   * @param {Set<string> | null} activeKeys
   * @param {string | null} [insideKey=null]
   */
  const evictStale = (activeKeys, insideKey = null) => {
    let removed = 0;
    for (const key of [...stood]) {
      if (key === insideKey) continue;
      if (activeKeys && activeKeys.has(key)) continue;
      const cur = locationIndex.get(key);
      if (cur?.hotspotHall) {
        locationIndex.delete(key);
        removed++;
      }
      stood.delete(key);
    }
    if (removed > 0) indexMoved();
    return removed;
  };

  return { standAt, evictStale, keys: stood };
}
