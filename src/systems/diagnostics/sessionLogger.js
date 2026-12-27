// ═══════════════════════════════════════════════════════════════════
// GAME DIAGNOSTICS & SESSION LOGGER (Daggerfall Forever)
//
// Collects runtime errors, console warnings/errors, performance metrics,
// and a comprehensive snapshot across all DFF and offline subsystems.
// Dumps structured telemetry on exit, beforeunload, or via /dumplog.
// Supports both Browser (Vite dev) and Electron (Desktop / npm start).
// ═══════════════════════════════════════════════════════════════════

import { playerEntity } from '../../characters/playerEntity.js';
import { getActiveRecord as getActiveFirmRecord } from '../offlineFirmament.js';
import { allOfflineHomes } from '../offlineHomes.js';
import { getActiveOfflineRecord as getActiveProfRecord } from '../offlineProfessions.js';
import { bankedGold, isUnifiedBankActive } from '../banking.js';
import { currentOf, readFamily } from '../legacy/family.js';
import { getRegionState, getActiveCrises } from '../living/regionState.js';
import { getPref } from '../uiPrefs.js';
import { isLich, isAncientLich } from '../necromancy/lichdomStatus.js';
import { getPlayerTaint } from '../necromancy/necroTaint.js';
import { activeUndeadCount, usedUndeadPoints, calculateUndeadCapacity } from '../necromancy/undeadCapacity.js';
import { NecroConfig } from '../necromancy/necroConfig.js';
import { getRecentTimelineEvents, getTimelineAnomalies } from './eventTimeline.js';
import { auditRacialOverhaulState } from './racialAudit.js';
import { maxFatigue, FATIGUE_MULTIPLIER } from '../statMods.js';
import {
  getCombatStaminaHudState,
  armorRegenPenalty,
  encumbranceStaminaMods,
  survivalRegenModifier,
  activeHostileFatigueRegenMult,
} from '../../combat/combatStamina.js';
import { esRelicDebugSnapshot } from '../esRelics/esRelics.js';
import { isAscendedGod, isSupremeGod } from '../apotheosis/apotheosisLive.js';
import { getFaithMax } from '../apotheosis/apotheosisStage2.js';
import { FEATURES, resolveControl } from '../features.js';
import { difficultyPresetNow } from '../difficultyPresets.js';
import { combatFeelPresetNow } from '../combatFeelPresets.js';
import { getAllCustomSkills } from '../skills.js';
import { survivalOn } from '../survival/switch.js';
import {
  survivalOf,
  hungerMinutes,
  hungerStage,
  thirstStage,
  sleepStage,
  wetStage,
  survivalStatMods,
} from '../survival/needs.js';
import { worldMinutes } from '../worldTick.js';
import { isModsInitialized, getDiscoveredMods, getActiveMods } from '../mods/modRegistry.js';
import { registeredModSaveVendors, dormantModSaveVendors } from '../modSaveData.js';
import { companionsWithYou, companionRoster, COMPANION_SLOTS } from '../companionSlots.js';
import { alchemyDiscoveryStats, foundApparatusIds } from '../alchemy/alchemyStore.js';
import { isOfflineChaptersActive, getOfflineChaptersState } from '../offlineChapters.js';
import { getOfflineMarketSnapshot } from '../offlineMarket/offlineMarketStore.js';

const MAX_ERROR_ENTRIES = 50;
const sessionStartTime = Date.now();

/** @type {Array<{ time: number, type: 'error'|'warn'|'unhandledrejection', message: string, stack?: string }>} */
const runtimeLogs = [];

let isInitialized = false;
let _consoleHooked = false;

/**
 * Safely format console arguments into a concise string + optional Error stack.
 * @param {any[]} args
 * @returns {{ message: string, stack?: string }}
 */
function formatConsoleArgs(args) {
  let stack;
  const parts = [];
  for (const a of args) {
    if (a instanceof Error) {
      parts.push(a.message || String(a));
      if (!stack && a.stack) stack = a.stack;
    } else if (typeof a === 'string') {
      parts.push(a);
    } else if (a && typeof a === 'object') {
      if (typeof a.message === 'string') parts.push(a.message);
      else {
        try {
          parts.push(JSON.stringify(a));
        } catch {
          parts.push(String(a));
        }
      }
      if (!stack && typeof a.stack === 'string') stack = a.stack;
    } else {
      parts.push(String(a));
    }
  }
  return { message: parts.join(' ').slice(0, 600), stack };
}

/**
 * Capture error entry into ring buffer.
 * @param {'error'|'warn'|'unhandledrejection'} type
 * @param {string} message
 * @param {string} [stack]
 */
function recordDiagnosticLog(type, message, stack) {
  runtimeLogs.push({
    time: Date.now() - sessionStartTime,
    type,
    message: String(message ?? ''),
    stack: stack ? String(stack) : undefined,
  });
  if (runtimeLogs.length > MAX_ERROR_ENTRIES) {
    runtimeLogs.shift();
  }
}

/**
 * Wrap console.warn and console.error non-invasively once.
 */
function hookConsoleOnce() {
  if (_consoleHooked || typeof console === 'undefined') return;
  _consoleHooked = true;

  const origWarn = console.warn?.bind(console);
  const origError = console.error?.bind(console);

  if (origWarn) {
    console.warn = (...args) => {
      try {
        const { message, stack } = formatConsoleArgs(args);
        recordDiagnosticLog('warn', message, stack);
      } catch {
        /* never break caller */
      }
      return origWarn(...args);
    };
  }

  if (origError) {
    console.error = (...args) => {
      try {
        const { message, stack } = formatConsoleArgs(args);
        recordDiagnosticLog('error', message, stack);
      } catch {
        /* never break caller */
      }
      return origError(...args);
    };
  }
}

/**
 * Hook into window error events and console warnings/errors.
 */
export function initSessionDiagnostics() {
  hookConsoleOnce();
  if (isInitialized) return;
  isInitialized = true;

  if (typeof window !== 'undefined') {
    window.addEventListener('error', (event) => {
      recordDiagnosticLog('error', event.message, event.error?.stack);
    });

    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason;
      recordDiagnosticLog('unhandledrejection', reason?.message || String(reason), reason?.stack);
    });

    // Expose global door for console and probes
    globalThis.__dffDumpSessionLog = dumpSessionLog;
  }
}

/**
 * Compact snapshot of player's custom CSF skills.
 * @param {any} p
 */
function readCustomSkillsSnapshot(p) {
  const raw = p?.customSkills;
  const values = {};
  if (raw && typeof raw === 'object') {
    for (const [id, entry] of Object.entries(raw)) {
      if (typeof entry === 'number') {
        values[id] = { value: entry };
      } else if (entry && typeof entry === 'object') {
        values[id] = {
          value: entry.value ?? 0,
          uses: entry.uses ?? 0,
        };
      }
    }
  }
  let registeredCount = 0;
  try {
    registeredCount = getAllCustomSkills().length;
  } catch {
    /* ignore */
  }
  return {
    masterSkills: Boolean(getPref('masterSkills')),
    masteredSkills: Array.isArray(p?.masteredSkills) ? [...p.masteredSkills] : [],
    registeredCount,
    values,
  };
}

/**
 * Collects a complete health snapshot across the game and all DFF/offline systems.
 * @param {string} [triggerReason]
 * @returns {Record<string, any>}
 */
export function buildDiagnosticSnapshot(triggerReason = 'manual') {
  const p = playerEntity || {};
  const stats = p.stats || {};
  const sessionDurationSec = Math.round((Date.now() - sessionStartTime) / 1000);
  const rawMaxFat = maxFatigue(p) || p.maxFatigue || 0;
  const rawFat = p.fatigue || 0;

  let wMin = 0;
  try {
    wMin = Number(worldMinutes()) || 0;
  } catch {
    wMin = 0;
  }
  const worldDay = Math.floor(wMin / 1440);
  const worldHour = Math.floor((((wMin % 1440) + 1440) % 1440) / 60);
  const isNightNow = worldHour < 6 || worldHour >= 18;

  // 1. Firmament & Renown
  const firm = getActiveFirmRecord() || { xp: 0, renown: 1, tree: '' };

  // 2. Bank & 24/7
  const bankAccounts = p.bankAccounts || [];
  const totalBankGold = bankedGold(bankAccounts);
  const activeLoans = bankAccounts.filter((a) => (a?.loanTotal ?? 0) > 0).map((a) => ({ region: a.regionIndex, loan: a.loanTotal }));
  const is247 = Boolean(getPref('city247'));

  // 3. Housing
  const homes = allOfflineHomes() || [];
  let totalChestsCount = 0;
  let totalChestItemsCount = 0;
  for (const h of homes) {
    if (h.chests && typeof h.chests === 'object') {
      const chestKeys = Object.keys(h.chests);
      totalChestsCount += chestKeys.length;
      for (const k of chestKeys) {
        if (Array.isArray(h.chests[k])) {
          totalChestItemsCount += h.chests[k].length;
        }
      }
    }
  }

  // 4. Professions & Materials Bag
  const prof = getActiveProfRecord() || { tracks: {} };
  const bagItems = Array.isArray(p.bagItems) ? p.bagItems : [];
  const packItems = Array.isArray(p.items) ? p.items : [];
  const leakedMaterials = packItems.filter((i) => i?.templateIndex >= 601 && i?.templateIndex <= 690 && i?.group !== 'UselessItems2');

  // 5. Living Tamriel 71 regions (multi-crisis aware)
  const activeCrises = [];
  let regionsWithCrisesCount = 0;
  for (let r = 0; r < 71; r++) {
    const s = getRegionState(r);
    const list = getActiveCrises(r);
    if (Array.isArray(list) && list.length > 0) {
      regionsWithCrisesCount++;
      for (const c of list) {
        activeCrises.push({
          region: r,
          regionName: s?.regionName || `Region_${r}`,
          crisis: c.type,
          phase: c.phase,
          daysRemaining: c.phaseDaysRemaining,
          tension: s?.tension ?? 0,
        });
      }
    }
  }

  // 6. Dynasty
  let dynastyHead = null;
  let dynastyRenown = 0;
  try {
    const fam = readFamily();
    if (fam) {
      dynastyHead = currentOf(fam)?.name || null;
      dynastyRenown = fam.renown || 0;
    }
  } catch {
    /* fallback if family not founded */
  }

  // 7. ES Relics
  let esRelics = null;
  try {
    esRelics = p?.isPlayer ? esRelicDebugSnapshot(p) : null;
  } catch {
    /* fallback if esRelics not ready */
  }

  // 8. Active Effects & Afflictions
  const rawEffects = Array.isArray(p.activeEffects) ? p.activeEffects : [];
  const activeEffects = {
    count: rawEffects.length,
    items: rawEffects.slice(0, 40).map((e) => ({
      kind: e?.kind ?? null,
      type: e?.effect?.type ?? e?.type ?? null,
      subType: e?.effect?.subType ?? e?.subType ?? null,
      key: e?.key ?? e?.effectKey ?? null,
      roundsLeft: e?.roundsRemaining ?? e?.rounds ?? null,
      stat: e?.stat ?? null,
      magnitude: e?.magnitude ?? e?.amount ?? null,
    })),
  };
  const afflictions = {
    racialOverride: p.racialOverride ?? null,
    vampirism: p.vampirism && typeof p.vampirism === 'object' ? { clan: p.vampirism.clan ?? null, fedDay: p.vampirism.lastFedDay ?? null } : null,
    lycanthropy: p.lycanthropy && typeof p.lycanthropy === 'object' ? { kind: p.lycanthropy.kind ?? null } : null,
    diseasesCount: Array.isArray(p.diseases) ? p.diseases.length : 0,
  };

  // 9. Apotheosis
  let apotheosis = null;
  try {
    const apo = p.apotheosis;
    const cultSites = Array.isArray(apo?.cultSites) ? apo.cultSites : (apo?.cult?.sites && Array.isArray(apo.cult.sites) ? apo.cult.sites : []);
    const edicts = Array.isArray(apo?.edicts) ? apo.edicts : (Array.isArray(apo?.cult?.edicts) ? apo.cult.edicts : []);
    apotheosis = {
      ascended: Boolean(isAscendedGod(p)),
      supremeGod: Boolean(isSupremeGod(p)),
      stage: apo?.stage ?? 0,
      questStep: apo?.questStep ?? apo?.mainQuestStep ?? null,
      portfolio: apo?.portfolio ?? null,
      faith: apo?.faith ?? 0,
      maxFaith: getFaithMax(p),
      apostasy: apo?.apostasy ?? 0,
      edictsCount: edicts.length,
      cultSitesCount: cultSites.length,
      endgameCrisisStage: apo?.endgameCrisis?.stage ?? apo?.endgameCrisisStage ?? null,
      godWeaponForged: Boolean(apo?.godWeaponForged || packItems.some((it) => it?.apotheosisGodWeapon)),
      roadBlessingActive: Boolean(apo?.roadBlessing && (apo.roadBlessing.expiresAtMinutes ?? 0) > wMin),
      communionBuffActive: Boolean(apo?.communionBuff && (apo.communionBuff.expiresAtMinutes ?? 0) > wMin),
    };
  } catch {
    apotheosis = null;
  }

  // 10. Survival / Needs / Clock
  let survival = null;
  try {
    const enabled = Boolean(survivalOn());
    const s = p?.isPlayer ? survivalOf(p) : p?.survival;
    const hMin = s ? hungerMinutes(s, wMin) : 0;
    survival = {
      enabled,
      worldMinutes: wMin,
      worldDay,
      worldHour,
      isNight: isNightNow,
      hungerMinutes: hMin,
      hungerStage: s ? hungerStage(hMin) : 0,
      thirst: s?.thirst ?? 0,
      thirstStage: s ? thirstStage(s.thirst ?? 0) : 0,
      sleepDebt: s?.sleepDebt ?? 0,
      sleepStage: s ? sleepStage(s.sleepDebt ?? 0) : 0,
      wetness: s?.wet ?? 0,
      wetStage: s ? wetStage(s.wet ?? 0) : 0,
      borrowedFatigue: s?.borrowed ?? 0,
      statMods: s ? survivalStatMods(s, wMin) : null,
    };
  } catch {
    survival = { enabled: false, worldMinutes: wMin, worldDay, worldHour, isNight: isNightNow };
  }

  // 11. Mods Registry & Mod SaveData
  let mods = null;
  try {
    const discovered = getDiscoveredMods() || [];
    const active = getActiveMods() || [];
    const activeIds = new Set(active.map((m) => m.id));
    mods = {
      initialized: Boolean(isModsInitialized()),
      totalDiscovered: discovered.length,
      enabledCount: active.length,
      enabled: active.map((m) => m.id),
      disabled: discovered.filter((m) => !activeIds.has(m.id)).map((m) => m.id),
      registeredSaveVendors: registeredModSaveVendors(),
      dormantSaveKeys: dormantModSaveVendors(),
    };
  } catch {
    mods = null;
  }

  // 12. Companions & Allies
  let companions = null;
  try {
    const roster = companionRoster() || [];
    const revenants = roster.filter((r) => r?.kind === 'revenant' || r?.type === 'revenant');
    const crew = roster.filter((r) => r?.kind === 'crew' || r?.type === 'crew');
    companions = {
      slotCap: COMPANION_SLOTS,
      slotsUsed: companionsWithYou(),
      revenantsCount: revenants.length,
      navalCrewCount: crew.length,
      undeadMinions: activeUndeadCount(),
      undeadSlotsUsed: usedUndeadPoints(),
      undeadCapacity: calculateUndeadCapacity(p),
      roster: roster.map((r) => ({ kind: r?.kind ?? r?.type ?? 'ally', name: r?.name ?? null })),
    };
  } catch {
    companions = null;
  }

  // 13. Skill Books
  let skillBooks = null;
  try {
    const studied = p.studiedSkillBooks;
    const studiedCount = Array.isArray(studied)
      ? studied.length
      : (studied instanceof Set ? studied.size : (studied && typeof studied === 'object' ? Object.keys(studied).length : 0));
    skillBooks = {
      mode: getPref('skillBooksMode') ?? 'balanced',
      studiedCount,
      pendingInsightSkills: p.pendingBookInsight && typeof p.pendingBookInsight === 'object' ? Object.keys(p.pendingBookInsight) : [],
    };
  } catch {
    skillBooks = null;
  }

  // 14. Alchemy
  let alchemy = null;
  try {
    const statsAlch = alchemyDiscoveryStats();
    alchemy = {
      progressionMode: getPref('alchemyProgression') ?? 'professions',
      discovery: statsAlch,
      foundApparatuses: foundApparatusIds(),
    };
  } catch {
    alchemy = null;
  }

  // 15. Offline Chapters
  let offlineChapters = null;
  try {
    const st = getOfflineChaptersState();
    const activeOrders = Array.isArray(st?.orders) ? st.orders.length : (Array.isArray(st?.commissions) ? st.commissions.length : 0);
    const discoveredRegionsCount = st?.discovered && typeof st.discovered === 'object'
      ? Object.keys(st.discovered).length
      : (Array.isArray(st?.discoveredRegions) ? st.discoveredRegions.length : 0);
    offlineChapters = {
      active: Boolean(isOfflineChaptersActive()),
      rank: st?.rank ?? null,
      merit: st?.merit ?? null,
      activeOrdersCount: activeOrders,
      discoveredRegionsCount,
    };
  } catch {
    offlineChapters = null;
  }

  // 16. Offline Market
  let offlineMarket = null;
  try {
    const snap = getOfflineMarketSnapshot() || {};
    const listingsByRegion = snap.listingsByRegion && typeof snap.listingsByRegion === 'object' ? snap.listingsByRegion : {};
    let activeListingsCount = 0;
    for (const arr of Object.values(listingsByRegion)) {
      if (Array.isArray(arr)) activeListingsCount += arr.length;
    }
    const deliveries = Array.isArray(snap.deliveries) ? snap.deliveries : [];
    offlineMarket = {
      activeListingsCount,
      inTransitDeliveriesCount: deliveries.length,
    };
  } catch {
    offlineMarket = null;
  }

  const readFeatureValue = (id) => {
    try {
      const c = resolveControl(FEATURES.find((f) => f.id === id));
      return c?.read ? c.read() : getPref(c?.key);
    } catch {
      return undefined;
    }
  };
  let diffPreset = 'custom';
  let feelPreset = 'custom';
  try { diffPreset = difficultyPresetNow(readFeatureValue)?.id ?? 'custom'; } catch { /* ignore */ }
  try { feelPreset = combatFeelPresetNow(readFeatureValue)?.id ?? 'custom'; } catch { /* ignore */ }
  // 17. Key Gameplay / Render / Morrowind Settings Snapshot
  const settingsSnapshot = {
    difficultyPreset: diffPreset,
    combatFeelPreset: feelPreset,
    fatigueMode: getPref('fatigueMode') ?? 'combat',
    activeBlock: getPref('activeBlock') ?? null,
    tacticalSpellcasting: getPref('tacticalSpellcasting') ?? null,
    tacticalConsumables: Boolean(getPref('tacticalConsumables')),
    lootRarity: Boolean(getPref('lootRarity')),
    enhancedLighting: Boolean(getPref('enhancedLighting')),
    enhancedAI: Boolean(getPref('enhancedAI')),
    retroMode: Boolean(getPref('retroMode')),
    cityLaw: getPref('cityLaw') ?? null,
    livingEncounterScale: getPref('livingEncounterScale') ?? null,
    livingPolitical: getPref('livingPolitical') ?? null,
    livingBounties: getPref('livingBounties') ?? null,
    livingQuarantine: getPref('livingQuarantine') ?? null,
    morrowind: {
      fp: getPref('mwPlayerFp') ?? null,
      tp: getPref('mwPlayerTp') ?? null,
      foeBodies: getPref('mwFoeBodies') ?? null,
      npcBodies: getPref('mwNpcBodies') ?? null,
      itemIcons: getPref('mwItemIcons') ?? null,
      props3d: getPref('mwProps3d') ?? null,
      modelDetail: getPref('mwModelDetail') ?? null,
      audio: Boolean(getPref('mwAudio')),
      music: Boolean(getPref('mwMusic')),
    },
    gfxStage1to4: {
      coloredAo: Boolean(getPref('coloredAo')),
      characterShading: Boolean(getPref('characterShading')),
      playerLightShadows: getPref('playerLightShadows') ?? null,
      surfaceDetail: Boolean(getPref('surfaceDetail')),
      filmicGrading: Boolean(getPref('filmicGrading')),
      dualKawaseBloom: Boolean(getPref('dualKawaseBloom')),
      sunContactShadows: Boolean(getPref('sunContactShadows')),
      fxaa: Boolean(getPref('fxaa')),
      cas: Boolean(getPref('cas')),
      atmosphericFog: getPref('atmosphericFog') ?? null,
      waterCaustics: Boolean(getPref('waterCaustics')),
      foliageBacklight: Boolean(getPref('foliageBacklight')),
    },
  };

  // 18. Bounty / Crime
  const legalRep = p.legalRep || {};

  return {
    meta: {
      gameVersion: '0.9.1',
      timestamp: new Date().toISOString(),
      sessionDurationSeconds: sessionDurationSec,
      triggerReason,
      platform: typeof navigator !== 'undefined' ? navigator.platform : 'unknown',
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'node',
      isElectron: Boolean(globalThis.window?.daggerShell),
    },
    player: {
      name: p.name || 'Unknown',
      gender: p.gender || 'Unknown',
      race: p.race || 'Unknown',
      raceId: p.raceId ?? null,
      career: p.career?.name || 'Unknown',
      level: p.level || 1,
      health: p.health || 0,
      maxHealth: p.maxHealth || 0,
      fatigue: rawFat,
      maxFatigue: rawMaxFat,
      fatigueDisplay: Math.floor(rawFat / 64),
      maxFatigueDisplay: Math.floor(rawMaxFat / 64),
      magicka: p.magicka || 0,
      maxMagicka: p.maxMagicka || 0,
      goldPurse: p.goldPieces || 0,
      stats: { ...stats },
      afflictions,
      activeEffects,
    },
    systems: {
      racialOverhaul: auditRacialOverhaulState(p),
      firmament: {
        renown: firm.renown,
        xp: firm.xp,
        hasTreeAllocated: Boolean(firm.tree),
      },
      banking: {
        unifiedBank: isUnifiedBankActive(),
        city247: is247,
        totalBankedGold: totalBankGold,
        activeLoans,
      },
      housing: {
        ownedHomesCount: homes.length,
        totalChests: totalChestsCount,
        totalChestItems: totalChestItemsCount,
        homes: homes.map((h) => ({ mapId: h.mapId, key: h.buildingKey, region: h.region })),
      },
      professions: {
        tracks: prof.tracks || {},
        materialsBagCount: bagItems.length,
        leakedMaterialsCount: leakedMaterials.length,
      },
      livingTamriel: {
        totalRegions: 71,
        activeCrisesCount: activeCrises.length,
        regionsWithCrisesCount,
        crises: activeCrises,
      },
      dynasty: {
        head: dynastyHead,
        renown: dynastyRenown,
      },
      bounty: {
        records: { ...legalRep },
      },
      necromancy: {
        enabled: NecroConfig.enabled,
        isLich: isLich(p),
        isAncientLich: isAncientLich(p),
        taint: getPlayerTaint(p),
        minions: activeUndeadCount(),
        usedSlots: usedUndeadPoints(),
        capacity: calculateUndeadCapacity(p),
      },
      esRelics,
      apotheosis,
      customSkills: readCustomSkillsSnapshot(p),
      survival,
      combatStamina: (() => {
        try {
          const st = getCombatStaminaHudState(p);
          const enc = encumbranceStaminaMods(p);
          return {
            mode: st.mode,
            active: st.active,
            fatigueDisplay: Math.round((Number(p.fatigue) || 0) / FATIGUE_MULTIPLIER),
            effectiveMaxDisplay: Math.round(st.effectiveMax / FATIGUE_MULTIPLIER),
            maxDisplay: Math.round(st.max / FATIGUE_MULTIPLIER),
            reservePct: Number(st.reservePct.toFixed(3)),
            winded: st.winded,
            windedLeft: Number(st.windedLeft.toFixed(2)),
            delayLeft: Number(st.delayLeft.toFixed(2)),
            regenPctPerS: Number(st.regenPctPerS.toFixed(4)),
            armorRegenPenalty: Number(armorRegenPenalty(p).toFixed(3)),
            encumbranceRatio: Number(enc.ratio.toFixed(3)),
            encumbranceRegenPenalty: Number(enc.regenPenalty.toFixed(3)),
            survivalRegenMod: Number(survivalRegenModifier(p).toFixed(3)),
            hostileRegenMult: Number(activeHostileFatigueRegenMult(p).toFixed(3)),
          };
        } catch {
          return null;
        }
      })(),
      mods,
      companions,
      skillBooks,
      alchemy,
      offlineChapters,
      offlineMarket,
      settingsSnapshot,
    },
    runtimeIssues: {
      errorCount: runtimeLogs.filter((l) => l.type === 'error' || l.type === 'unhandledrejection').length,
      warningCount: runtimeLogs.filter((l) => l.type === 'warn').length,
      recentLogs: [...runtimeLogs],
    },
    timeline: {
      recentEvents: getRecentTimelineEvents(25),
      anomalies: getTimelineAnomalies(),
    },
  };
}

/**
 * Dumps session log to disk.
 * Uses Electron IPC if running in desktop app, or Vite dev endpoint via fetch/sendBeacon.
 * @param {string} [triggerReason]
 * @returns {Record<string, any>} Snapshot payload
 */
export function dumpSessionLog(triggerReason = 'manual') {
  const payload = buildDiagnosticSnapshot(triggerReason);

  // Path 1: Electron / Installed App (`window.daggerShell`)
  if (globalThis.window?.daggerShell?.writeSessionLog) {
    try {
      globalThis.window.daggerShell.writeSessionLog(payload);
      return payload;
    } catch (e) {
      console.warn('[SessionLogger] Electron dump error:', e);
    }
  }

  // Path 2: Browser (Vite dev server middleware /api/dev/session-log)
  if (typeof navigator !== 'undefined') {
    const jsonStr = JSON.stringify(payload);
    let sent = false;

    if (typeof navigator.sendBeacon === 'function') {
      try {
        const blob = new Blob([jsonStr], { type: 'application/json' });
        sent = navigator.sendBeacon('/api/dev/session-log', blob);
      } catch {
        /* fallback to fetch */
      }
    }

    if (!sent && typeof fetch === 'function') {
      fetch('/api/dev/session-log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: jsonStr,
        keepalive: true,
      }).catch(() => {
        /* best effort */
      });
    }
  }

  return payload;
}

// Auto-start diagnostics on module load if in browser
if (typeof window !== 'undefined') {
  initSessionDiagnostics();
}
