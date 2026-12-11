// @ts-check
import { BUILDING_TYPES } from '../../world/buildingNames.js';
import { quarterOfType } from '../../ui/town/townQuarters.js';
import { shownBuildingName } from '../discovery.js';
import { t } from '../textManager.js';

export const OW_BUILDING_MAX_HEIGHT_M = 600; // hide building labels above this Overworld camera altitude
export const OW_BUILDING_MAX_DIST_M = 900; // horizontal reach from camera focus (metres)
export const OW_BUILDING_ROOF_LIFT_M = 11; // roof label vertical lift above ground/origin
export const OW_GATE_LIFT_M = 9; // city gate label vertical lift

export const OW_BUILDING_COLORS = Object.freeze({
  quest: '#ff7b5c', // high-contrast vermilion (matches DFF town quest markers)
  home: '#6ef0d0', // bright hearth-teal (player-owned home)
  civic: '#f2c46b', // warm amber-gold (Palace, GuildHall, Temple)
  shop: '#8fd0ff', // soft sky-azure (Shops, Bank, Library, Bookseller, FurnitureStore)
  tavern: '#8ce6a8', // warm mint-sage (Tavern)
  gate: '#d8d2c5', // muted warm parchment (City Gates & Arena landmark)
});

export const OW_BUILDING_PRIORITY = Object.freeze({
  quest: 5,
  home: 4,
  civic: 3,
  tavern: 2,
  shop: 2,
  gate: 1,
});

/**
 * Classify a building into its Overworld color/priority category using canonical
 * `BUILDING_TYPES` and `quarterOfType`.
 * @param {number|null|undefined} buildingType
 * @param {{ quest?: boolean, ownHome?: boolean }} [opts]
 * @returns {'quest'|'home'|'civic'|'tavern'|'shop'|'gate'}
 */
export function buildingCategory(buildingType, { quest = false, ownHome = false } = {}) {
  if (quest) return 'quest';
  if (ownHome) return 'home';
  if (
    buildingType === BUILDING_TYPES.Palace ||
    buildingType === BUILDING_TYPES.GuildHall ||
    buildingType === BUILDING_TYPES.Temple
  ) {
    return 'civic';
  }
  const q = quarterOfType(buildingType);
  if (buildingType === BUILDING_TYPES.Tavern || q === 'tavern') return 'tavern';
  if (q === 'shop') return 'shop';
  if (q === 'temple') return 'civic';
  return 'gate';
}

/**
 * Resolve Overworld building labels for a town from canonical discovery, quest,
 * player-housing, city-gate, and landmark sources.
 * @param {{
 *   summaries?: ReadonlyArray<any>|null,
 *   discovered?: ReadonlyArray<any>|null,
 *   revealAll?: boolean,
 *   questKeys?: ReadonlySet<number>|null,
 *   ownHomes?: ReadonlyArray<any>|null,
 *   gates?: ReadonlyArray<any>|null,
 *   landmarks?: ReadonlyArray<any>|null,
 * }} o
 */
export function resolveTownBuildingLabels({
  summaries = [],
  discovered = [],
  revealAll = false,
  questKeys = null,
  ownHomes = null,
  gates = null,
  landmarks = null,
} = {}) {
  /** @type {Map<number, any>} */
  const discMap = new Map();
  for (const d of discovered ?? []) {
    if (d?.buildingKey != null) discMap.set(d.buildingKey, d);
  }
  /** @type {Map<number, any>} */
  const ownHomeMap = new Map();
  for (const h of ownHomes ?? []) {
    if (h?.own === true && h.buildingKey != null) ownHomeMap.set(h.buildingKey, h);
  }

  const out = [];
  for (const b of summaries ?? []) {
    if (!b || b.buildingKey == null) continue;
    const rec = discMap.get(b.buildingKey) ?? null;
    const isQuest = !!questKeys?.has(b.buildingKey);
    const homeRow = ownHomeMap.get(b.buildingKey) ?? null;

    let text = '';
    if (rec) {
      if (!b.isResidence || rec.isOverrideName) {
        text = rec.customUserDisplayName || shownBuildingName(rec, b.name) || b.name || '';
      } else if (b.questName) {
        text = b.questName;
      }
    } else if (homeRow) {
      text = homeRow.label || '';
    } else if (isQuest) {
      text = b.questName || b.name || '';
    } else if (revealAll) {
      text = b.name || '';
    }
    if (!text) continue;

    const quest = isQuest || !!b.questMarked || (!!b.questName && !!b.isResidence);
    const cat = buildingCategory(b.buildingType, { quest, ownHome: !!homeRow });
    out.push({
      id: b.buildingKey,
      buildingKey: b.buildingKey,
      label: text,
      category: cat,
      color: OW_BUILDING_COLORS[cat],
      prio: OW_BUILDING_PRIORITY[cat],
      isGate: false,
    });
  }

  for (const g of gates ?? []) {
    if (!g?.local) continue;
    const label = t('travelView.building.cityGate', 'City Gate');
    out.push({
      id: `gate:${g.id}`,
      buildingKey: null,
      label,
      category: 'gate',
      color: OW_BUILDING_COLORS.gate,
      prio: OW_BUILDING_PRIORITY.gate,
      isGate: true,
      local: g.local,
      walkLocal: g.walkLocal ?? g.local,
    });
  }

  for (const lm of landmarks ?? []) {
    if (!lm?.local || !lm?.name) continue;
    out.push({
      id: `lm:${lm.id}`,
      buildingKey: null,
      label: lm.name,
      category: 'civic',
      color: OW_BUILDING_COLORS.civic,
      prio: OW_BUILDING_PRIORITY.civic,
      isGate: false,
      local: lm.local,
      walkLocal: lm.walkLocal ?? lm.local,
    });
  }

  return out;
}

/**
 * Greedy 2D AABB overlap filter for building marks.
 * Returns a Set of kept building placement objects (`q` where `q.look === 'building'`),
 * preserving higher-priority labels and deterministic tie-breaking so labels never flicker.
 * @param {ReadonlyArray<any>} placed
 * @param {ReadonlyArray<{ x0: number, x1: number, y0: number, y1: number }>} [occupiedBoxes]
 * @param {number} [padX]
 * @param {number} [padY]
 * @returns {Set<any>}
 */
export function declutterBuildingMarks(placed, occupiedBoxes = [], padX = 3, padY = 1) {
  const buildings = [];
  for (const q of placed ?? []) {
    if (q?.look === 'building') buildings.push(q);
  }
  buildings.sort((a, b) => {
    const dp = (b.m?.prio ?? 0) - (a.m?.prio ?? 0);
    if (dp !== 0) return dp;
    const ak = String(a.m?.key ?? '');
    const bk = String(b.m?.key ?? '');
    return ak < bk ? -1 : ak > bk ? 1 : 0;
  });

  /** @type {Array<{ x0: number, x1: number, y0: number, y1: number }>} */
  const taken = occupiedBoxes ? [...occupiedBoxes] : [];
  const kept = new Set();
  for (const q of buildings) {
    const x0 = q.bx0 - padX;
    const x1 = q.bx1 + padX;
    const y0 = q.by0 - padY;
    const y1 = q.by1 + padY;
    let hits = false;
    for (let i = 0; i < taken.length; i++) {
      const tbox = taken[i];
      if (x0 < tbox.x1 && x1 > tbox.x0 && y0 < tbox.y1 && y1 > tbox.y0) {
        hits = true;
        break;
      }
    }
    if (!hits) {
      kept.add(q);
      taken.push({ x0, x1, y0, y1 });
    }
  }
  return kept;
}
