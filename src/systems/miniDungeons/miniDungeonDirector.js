// @ts-check
// Stage 1: Ephemeral Mini-Location Director (non-deterministic spawns, cooldowns, clear state, active-only Save/Load).

import { getPref } from '../uiPrefs.js';
import { getMiniLocationBlueprint, pickMiniLocationBlueprint } from './miniDungeonCatalog.js';
import { rollMiniDungeonEncounter } from './miniDungeonEncounters.js';
import { generateMiniDungeonContainerLoot } from './miniDungeonLoot.js';

export const MINI_DUNGEON_BASE_CHANCE = 0.14;
export const MINI_DUNGEON_COOLDOWN_MINUTES = 1440;
export const MINI_DUNGEON_LINGER_M = 280;

const pxKey = (px, py) => `${px},${py}`;

let _seq = 1;
function makeSiteId(px, py) {
  return `md_${px}_${py}_${Date.now().toString(36)}_${(_seq++).toString(36)}`;
}

/**
 * Checks whether a mini-location site satisfies the clear condition:
 * all enemies defeated AND main container opened.
 * @param {any} site
 * @returns {boolean}
 */
export function isMiniDungeonCleared(site) {
  if (!site) return false;
  if ((Number(site.foesAlive) || 0) > 0) return false;
  return Array.isArray(site.containers) && site.containers.some((c) => c.role === 'main' && c.opened);
}

/**
 * Creates the ephemeral Mini-Dungeon runtime director.
 */
export function createMiniDungeonDirector() {
  /** @type {Map<string, any>} */
  const active = new Map();
  /** @type {Map<string, any>} */
  const byPixel = new Map();
  /** @type {Map<string, number>} */
  const cooldowns = new Map();
  let _gen = 0;

  function getSiteByPixel(px, py) {
    return byPixel.get(pxKey(px, py)) ?? null;
  }

  function createSite({ px, py, bp, climateBase, playerLevel = 1, playerGender = 'male', forcedHostile = null, forcedGroupId = null, inRiskHotspot = false, regionIndex = null, rng = Math.random }) {
    const enemyChance = Number(getPref('miniDungeonEnemyChance') ?? 0.7);
    const lootAmountMult = Number(getPref('miniDungeonLootAmount') ?? 1);
    const lootQualityMult = Number(getPref('miniDungeonLootQuality') ?? 1);
    const enc = rollMiniDungeonEncounter(bp, {
      enemyChance,
      playerLevel,
      climateBase,
      forcedHostile,
      forcedGroupId,
      forcedLeader: Boolean(inRiskHotspot) && enemyChance > 0,
      rng,
    });

    const containers = (bp.containers ?? []).map((c) => {
      const isNaturalPile = bp.natural === true || c.visual === 'pile';
      const lockChance = isNaturalPile ? 0 : (c.lockChance != null ? Number(c.lockChance) : (c.role === 'main' ? 0.55 : 0));
      const isLocked = lockChance > 0 && rng() < lockChance;
      const lockValue = isLocked ? Math.min(18, Math.max(2, Math.round(2 + playerLevel * 0.8 + rng() * 4))) : 0;
      const bonus = (enc.hasLeader && c.role === 'main' ? 0.35 : 0) + (lockValue > 0 ? 0.2 : 0) + (inRiskHotspot && c.role === 'main' ? 0.25 : 0);
      const effectiveCont = bonus > 0 ? { ...c, lootBias: (Number(c.lootBias) || 1) + bonus } : c;
      return {
        id: String(c.id),
        role: c.role || 'side',
        where: c.where || 'exterior',
        opened: false,
        lockValue,
        unlocked: lockValue <= 0,
        items: generateMiniDungeonContainerLoot(effectiveCont, {
          playerLevel,
          gender: playerGender,
          lootAmountMult,
          lootQualityMult,
          lootProfile: bp.lootProfile ?? null,
          regionIndex,
          rng,
        }),
      };
    });

    const seed = (Math.floor(rng() * 0x7fffffff) ^ ((px * 73856093) ^ (py * 19349663))) >>> 0;
    const site = {
      id: makeSiteId(px, py),
      px,
      py,
      typeId: bp.id,
      seed,
      lx: null,
      ly: null,
      lz: null,
      yaw: (rng() * Math.PI * 2),
      climateBase,
      hostile: enc.hostile,
      encounterGroupId: enc.groupId ?? null,
      hasLeader: Boolean(enc.hasLeader),
      leaderName: enc.leaderName ?? null,
      roster: enc.roster,
      foesAlive: enc.roster.length,
      discovered: false,
      spottedHud: false,
      cleared: false,
      containers,
    };
    active.set(site.id, site);
    byPixel.set(pxKey(px, py), site);
    return site;
  }

  function considerPixel({ px, py, climateBase, hasLocation = false, isOcean = false, nowMinutes = 0, playerLevel = 1, playerGender = 'male', provinceKey = null, regionIndex = null, inRiskHotspot = false, rng = Math.random }) {
    if (getPref('miniDungeonsEnabled') === false) return null;
    if (hasLocation) return null;
    const existing = getSiteByPixel(px, py);
    if (existing) return existing;

    const k = pxKey(px, py);
    const until = cooldowns.get(k);
    if (until != null && nowMinutes < until) return null;

    cooldowns.set(k, nowMinutes + MINI_DUNGEON_COOLDOWN_MINUTES);
    const freq = Math.max(0, Number(getPref('miniDungeonFrequency') ?? 1));
    const chance = isOcean
      ? Math.min(0.65, MINI_DUNGEON_BASE_CHANCE * freq * 0.75)
      : Math.min(0.85, MINI_DUNGEON_BASE_CHANCE * freq);
    if (rng() >= chance) return null;

    const bp = pickMiniLocationBlueprint(climateBase, rng, isOcean ? ['sea_island'] : ['overworld', 'underground'], { provinceKey });
    if (!bp) return null;
    return createSite({ px, py, bp, climateBase, playerLevel, playerGender, inRiskHotspot, regionIndex, rng });
  }

  function forceSpawn({ px, py, typeId, climateBase = 300, nowMinutes = 0, playerLevel = 1, playerGender = 'male', regionIndex = null, inRiskHotspot = false, forcedHostile = null, forcedGroupId = null, rng = Math.random }) {
    const prev = getSiteByPixel(px, py);
    if (prev) {
      active.delete(prev.id);
      byPixel.delete(pxKey(px, py));
    }
    const bp = typeId ? getMiniLocationBlueprint(typeId) : pickMiniLocationBlueprint(climateBase, rng, ['overworld', 'underground']);
    if (!bp) return null;
    cooldowns.set(pxKey(px, py), nowMinutes + MINI_DUNGEON_COOLDOWN_MINUTES);
    return createSite({ px, py, bp, climateBase, playerLevel, playerGender, regionIndex, inRiskHotspot, forcedHostile, forcedGroupId, rng });
  }

  function markDiscovered(id) {
    const s = active.get(id);
    if (!s || s.discovered) return false;
    s.discovered = true;
    return true;
  }

  function markSpottedHud(id) {
    const s = active.get(id);
    if (!s || s.spottedHud) return false;
    s.spottedHud = true;
    return true;
  }

  function markContainerUnlocked(id, containerId) {
    const s = active.get(id);
    if (!s) return false;
    const cont = s.containers.find((c) => c.id === containerId);
    if (!cont) return false;
    cont.unlocked = true;
    return true;
  }

  function markContainerOpened(id, containerId) {
    const s = active.get(id);
    if (!s) return { justCleared: false, site: null };
    const cont = s.containers.find((c) => c.id === containerId);
    if (cont) cont.opened = true;
    const wasCleared = s.cleared;
    s.cleared = isMiniDungeonCleared(s);
    return { justCleared: !wasCleared && s.cleared, site: s };
  }

  function notifyFoeDead(id) {
    const s = active.get(id);
    if (!s) return { justCleared: false, site: null };
    s.foesAlive = Math.max(0, (Number(s.foesAlive) || 0) - 1);
    const wasCleared = s.cleared;
    s.cleared = isMiniDungeonCleared(s);
    return { justCleared: !wasCleared && s.cleared, site: s };
  }

  function setFoesAlive(id, aliveCount) {
    const s = active.get(id);
    if (!s) return { justCleared: false, site: null };
    s.foesAlive = Math.max(0, Math.trunc(Number(aliveCount) || 0));
    const wasCleared = s.cleared;
    s.cleared = isMiniDungeonCleared(s);
    return { justCleared: !wasCleared && s.cleared, site: s };
  }

  function pruneFar(playerPos, builtMap, pixelTranslationFn, protectId = null) {
    const removed = [];
    for (const [id, s] of active.entries()) {
      if (id === protectId) continue;
      if (builtMap?.has?.(pxKey(s.px, s.py))) continue;
      if (playerPos && typeof pixelTranslationFn === 'function') {
        const t = pixelTranslationFn(s.px, s.py);
        const sx = t[0] + (s.lx ?? 409.6);
        const sz = t[2] + (s.lz ?? 409.6);
        const d = Math.hypot(sx - playerPos[0], sz - playerPos[2]);
        if (d <= MINI_DUNGEON_LINGER_M) continue;
      }
      active.delete(id);
      const k = pxKey(s.px, s.py);
      if (byPixel.get(k) === s) byPixel.delete(k);
      removed.push(id);
    }
    return removed;
  }

  function snapshotActive() {
    if (active.size === 0) return null;
    const out = [];
    for (const s of active.values()) {
      out.push({
        id: s.id,
        px: s.px,
        py: s.py,
        typeId: s.typeId,
        seed: s.seed,
        lx: s.lx,
        ly: s.ly,
        lz: s.lz,
        yaw: s.yaw,
        climateBase: s.climateBase,
        hostile: s.hostile,
        encounterGroupId: s.encounterGroupId ?? null,
        hasLeader: Boolean(s.hasLeader),
        leaderName: s.leaderName ?? null,
        roster: s.roster.map((r) => ({ mobileType: r.mobileType, name: r.name, ...(r.isLeader ? { isLeader: true } : {}) })),
        foesAlive: s.foesAlive,
        discovered: s.discovered,
        spottedHud: s.spottedHud,
        cleared: s.cleared,
        containers: s.containers.map((c) => ({
          id: c.id,
          role: c.role,
          where: c.where,
          opened: c.opened,
          lockValue: Number(c.lockValue) || 0,
          unlocked: c.unlocked !== false,
          items: Array.isArray(c.items) ? c.items.map((it) => ({ ...it })) : [],
        })),
      });
    }
    return out;
  }

  function removeSite(id) {
    const s = active.get(id);
    if (!s) return false;
    active.delete(id);
    const k = pxKey(s.px, s.py);
    if (byPixel.get(k) === s) byPixel.delete(k);
    return true;
  }

  function restoreActive(list) {
    active.clear();
    byPixel.clear();
    cooldowns.clear();
    _gen++;
    if (!Array.isArray(list)) return;
    for (const s of list) {
      if (!s || !s.id || !s.typeId) continue;
      const copy = {
        ...s,
        roster: Array.isArray(s.roster) ? s.roster.map((r) => ({ ...r })) : [],
        containers: Array.isArray(s.containers)
          ? s.containers.map((c) => ({
              ...c,
              lockValue: Number(c.lockValue) || 0,
              unlocked: c.unlocked !== false,
              items: Array.isArray(c.items) ? c.items.map((it) => ({ ...it })) : [],
            }))
          : [],
      };
      active.set(s.id, copy);
      byPixel.set(pxKey(copy.px, copy.py), copy);
    }
  }

  function clearAll() {
    active.clear();
    byPixel.clear();
    cooldowns.clear();
    _gen++;
  }

  return {
    get gen() { return _gen; },
    active,
    cooldowns,
    getSiteByPixel,
    getSite: (id) => active.get(id) ?? null,
    removeSite,
    considerPixel,
    forceSpawn,
    markDiscovered,
    markSpottedHud,
    markContainerUnlocked,
    markContainerOpened,
    notifyFoeDead,
    setFoesAlive,
    pruneFar,
    snapshotActive,
    restoreActive,
    clearAll,
  };
}
