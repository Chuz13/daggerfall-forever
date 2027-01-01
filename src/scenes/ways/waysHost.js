// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — UNIFIED WORLD HOST FACADE (W1 + W2 + W3)
//
// Single facade wired into src/scenes/world.js via thin hooks:
//   1. Lazy createWaysHost(deps) — ZERO eager boot-getter TDZ reads!
//   2. waysHost.tick(dt, frameCtx) — pause-safe tracking, traps, flares,
//      Druid forms/rituals, Wildcraft timers, Botanical Sight, Nature Defense
//   3. wildBondBodies()/wildBondCapsules()/tickWildBond()/clearWildBond()
//      (strictly OUTSIDE COMPANION_SLOTS = 3)
//   4. waysHost.filterOverworldMarks(marks) + waysHost.isBandRevealed(...)
//      + waysHost.drawDruid2dBody(...) + waysHost.drawDecals() (BEFORE setFlatWind)
//      + waysHost.drawSenseGlow() + waysHost.compassTrackPoints/compassSensePoints
//   5. waysHost.offsetAll(offset) + waysHost.onSceneReset() + onAutoRevertEvent()
//
// Co-op readiness classification (online === true):
//   - client-local: progression, folds, UI Growth -> Ways, HUD chips, primers, arrows
//   - Co-op Ready (0 traffic): deterministic wanderTrail & Overworld Tracks & Fog
//   - disabled in co-op (!online) until Co-op v0.1 relay sync: W2 3D traps &
//     unalerted stalked band spawns; W3 shapeshift, wildBondAshore, Nature Defense.
// ═══════════════════════════════════════════════════════════════════

import { watersIn } from '../../world/tamriel/tamrielWaters.js';
import { mapPixelToWorldCoords } from '../../world/streamingWorld.js';
import { wanderTrail } from '../../systems/travel/travelBands.js';
import { computeEntityMods } from '../../systems/entityMods.js';
import { registerItemUseHandler } from '../../systems/item/itemTemplates.js';
import { registerPlayerRestoreHook } from '../../systems/save/save.js';
import { t } from '../../systems/textManager.js';
import { trackCompassPoints } from '../../ui/nodeMarks.js';
import {
  waysMasterOn,
  waysOverworldTrackingMode,
  handleWaysOffCleanup,
  initWaysStore,
  addWaysChangeListener,
  registerWaysCleanupHandler,
} from '../../systems/ways/waysStore.js';
import {
  setWaysLogSink,
  setWaysRefreshSink,
  setWaysUiActions,
  registerWayHudChipProvider,
  isWayActive,
  recordWayDeed,
  shiftWayHarmony,
  noteDiscoverySignal,
} from '../../systems/ways/waysCore.js';
import { registerEnemyDeathHandler } from '../corpseMarker.js';
import { registerBeastPeaceCheck } from '../../characters/enemy/enemyMotor.js';
import '../../systems/ways/waysFolds.js';
import '../../systems/ways/wayPrimers.js';
import {
  filterOverworldMarks as filterOwMarks,
  isBandSpriteRevealed,
  getActiveQuarry,
  setActiveQuarry,
  ensureRangerInnateAbilities,
  WAY_RANGER_BLAZE_TAG,
} from '../../systems/ways/rangerTracking.js';
import {
  cycleSelectedArrow,
  tickAetherFlares,
  activeAetherFlareLights,
  offsetAetherFlares,
  clearAetherFlares,
  ensureWaysItemArchiveTextures,
  arrowDisplayName,
  getSelectedArrowTemplate,
} from '../../systems/ways/rangerArrows.js';
import {
  hotbarEntryForSpell,
  hotbarEntryAt,
  setHotbarSlotAt,
  hotbarSlotLocationOf,
  HOTBAR_SIZE,
} from '../../systems/quickslots.js';
import { resetBowCadence } from '../../systems/ways/rangerBow.js';
import {
  RANGER_TRAP_TEMPLATES,
  RANGER_TRAP_DEFS,
  rangerTrapsEnabled,
  beginTrapArming,
  stepTrapArming,
  cancelTrapArming,
  isTrapArming,
  craftRangerTrap,
} from '../../systems/ways/rangerTraps.js';
import {
  DRUID_INNATE_TAGS,
  activeDruidFormId,
  isDruidWildForm,
  isPeacefulToBeasts,
  ensureDruidInnateAbilities,
  setWildBondTargetChecker,
} from '../../systems/ways/druidForms.js';
import {
  WAY_WILDBOND_WHISTLE_TAG,
  ensureWildBondInnateAbilities,
  triggerBeastWhistle,
  getWildBondBeasts,
} from '../../systems/ways/wildBond.js';
import {
  DRUID_WILDCRAFT_TEMPLATES,
  druidHerbalismOn,
  activeSacredGroveLight,
  activeSacredGrovePos,
  stepWildcraftRuntime,
  offsetSacredGroveLight,
  clearSacredGroveLight,
  useWildcraftItem,
  craftWildcraftItem,
  countBotanicalFamily,
  forageFloraStandalone,
  initDruidWildcraftHooks,
  disposeDruidWildcraftHooks,
} from '../../systems/ways/druidWildcraft.js';
import {
  ELUSIVE_PREY_HP_MULT,
  getActiveElusivePrey,
  getRegionalElusivePrey,
  acceptElusivePrey,
  completeElusivePreyKill,
  buildElusivePreyNoticeCard,
} from '../../systems/ways/elusivePrey.js';
import { createBotanicalSightSampler } from '../herbHost.js';
import { createTrackingHost } from './trackingHost.js';
import { createRangerTrapHost } from './rangerTrapHost.js';
import { createDruidHost } from './druidHost.js';
import { createWildBondHost } from './wildBondHost.js';
import { createDruidNatureHost } from './druidNatureHost.js';

let _restoreHookRegistered = false;

/**
 * Creates the unified Ways of Tamriel world host facade.
 * IMPORTANT: Never read any `deps` getter synchronously here (avoids HOST-SPLIT TDZ!).
 * @param {{
 *   renderer?: () => any,
 *   collider?: () => any,
 *   mode?: () => string,
 *   player?: () => any,
 *   playerSpawned?: () => boolean,
 *   playerEntity?: () => any,
 *   playerPos?: () => ArrayLike<number>|null,
 *   playerEye?: () => ArrayLike<number>|null,
 *   playerFwd?: () => ArrayLike<number>|null,
 *   playerYaw?: () => number,
 *   playerGrounded?: () => boolean,
 *   playerPixel?: () => { px: number, py: number, region?: number }|null,
 *   cameraPos?: () => ArrayLike<number>|null,
 *   isAirborne?: () => boolean,
 *   isNight?: () => boolean,
 *   isOutdoors?: () => boolean,
 *   isSunlit?: () => boolean,
 *   weatherKind?: () => string|number|null,
 *   setWeatherKind?: (kind: string) => void,
 *   nowMinutes?: () => number,
 *   isCrouching?: () => boolean,
 *   isInfoMode?: () => boolean,
 *   foes?: () => Iterable<any>,
 *   removeFoe?: (foe: any) => void,
 *   herbs?: () => Iterable<any>,
 *   profBook?: () => any,
 *   standingCamps?: () => any[],
 *   spoorTargets?: () => Iterable<{ key: string, kind?: string, pos: ArrayLike<number>, mobileType?: number, label?: string }>,
 *   waterSummary?: () => { rivers?: any[], lakes?: any[] }|null,
 *   bandOk?: (x: number, z: number) => boolean,
 *   bandNowMs?: () => number,
 *   travelViewBands?: () => Iterable<any>,
 *   tvScenePos?: (band: any, x: number, z: number, lift?: number) => number[]|null,
 *   bandMake?: (band: any) => any,
 *   alertedCampKeys?: () => Set<string>|null,
 *   builtPixels?: () => Map<string, any>|null,
 *   pixelTranslation?: (px: number, py: number, out?: number[]) => ArrayLike<number>,
 *   hitEffects?: () => any,
 *   impactFx?: () => any,
 *   isShotMode?: () => boolean,
 *   inTown?: () => boolean,
 *   inCombat?: () => boolean,
 *   onWater?: () => boolean,
 *   inKynarethOrCoven?: () => boolean,
 *   inCityDefense?: () => boolean,
 *   climateAt?: (px: number, py: number) => number,
 *   isOceanAt?: (px: number, py: number) => boolean,
 *   witnesses?: () => Iterable<any>,
 *   automapRec?: () => any,
 *   companionPlace?: () => any,
 *   isHostileTarget?: (target: any, rec: any) => boolean,
 *   fpArm?: () => any,
 *   unsheatheWeapon?: () => void,
 *   getTexture?: (archive: number) => Promise<any>,
 *   uploadRecordFrame?: (archive: number, record: number, frame: number) => void,
 *   getGpuMesh?: (id: number) => Promise<any>|any,
 *   playSound?: (clip: number, opts?: any) => void,
 *   onTownAlarm?: (info: { formId: string, pos: number[]|null }) => void,
 *   onBandStalked?: (band: any, pos: number[]) => boolean,
 *   spawnFoe?: (mobileType: number, pos: number[], opts?: any) => any,
 *   heightAt?: (wx: number, wz: number) => number,
 *   dealDamage?: (foe: any, dmg: number, opts?: any) => void,
 *   onTrapCrime?: (victim: any, trap: any) => void,
 *   addLight?: (lightObj: any) => void,
 *   removeLight?: (lightObj: any) => void,
 *   say?: (msg: string, seconds?: number) => void,
 *   openRest?: () => void,
 *   openChoice?: (spec: any) => void,
 *   showNotice?: (rows: string[], opts?: any) => any,
 *   surfacePlayer?: () => void,
 *   isOnline?: () => boolean,
 * }} [deps]
 */
export function createWaysHost(deps = {}) {
  initWaysStore();
  if (!_restoreHookRegistered) {
    _restoreHookRegistered = true;
    registerPlayerRestoreHook(() => {
      handleWaysOffCleanup('restore');
    });
  }

  // Zero-GC scratch pools for Overworld wanderTrail projection
  /** @type {Array<{ x: number, z: number, heading: number, age01: number }>} */
  const _nativeTrailBuf = [];
  /** @type {Map<string, Array<{ at: number[], age01: number, heading: number }>>} */
  const _sceneTrailCache = new Map();
  let _cachedTrailMsBucket = -1;
  /** @type {Map<string, any>} */
  const _bandById = new Map();
  /** @type {Map<string, any>} */
  const _campByKey = new Map();
  /** @type {Map<string, any>} */
  const _natureTvHold = new Map();
  /** @type {Map<string, any>} */
  const _preyTvHold = new Map();

  function collectSpoorTargets() {
    const out = [];
    const ext = deps.spoorTargets?.();
    if (ext) {
      for (const item of ext) if (item) out.push(item);
    }
    const ep = getActiveElusivePrey();
    if (ep) {
      const livePos = getActiveElusivePreyPos();
      if (livePos) {
        out.push({ key: `elusive:${ep.id}`, kind: 'elusive', pos: livePos, mobileType: ep.mobileType, label: ep.name });
      } else if (typeof deps.pixelTranslation === 'function') {
        const tPos = deps.pixelTranslation(ep.px, ep.py);
        if (tPos && tPos.length >= 3 && Number.isFinite(tPos[0]) && Number.isFinite(tPos[2])) {
          const wx = tPos[0] + 409.6;
          const wz = tPos[2] + 409.6;
          const gy = typeof deps.heightAt === 'function' ? deps.heightAt(wx, wz) : NaN;
          out.push({ key: `elusive:${ep.id}`, kind: 'elusive', pos: [wx, Number.isFinite(gy) ? gy : (tPos[1] || 0), wz], mobileType: ep.mobileType, label: ep.name });
        }
      }
    }
    return out;
  }

  function groundedMarkAt(key, holderMap, livePos, px, py) {
    if (livePos && livePos.length >= 3 && Number.isFinite(livePos[0]) && Number.isFinite(livePos[2])) {
      const gy = typeof deps.heightAt === 'function' ? deps.heightAt(livePos[0], livePos[2]) : NaN;
      return [livePos[0], (Number.isFinite(gy) ? gy : (livePos[1] || 0)) + 4, livePos[2]];
    }
    if (typeof deps.tvScenePos === 'function') {
      let h = holderMap.get(key);
      if (!h) { h = {}; holderMap.set(key, h); }
      const o = mapPixelToWorldCoords(px, py);
      const at = deps.tvScenePos(h, o.x + 16384, o.z + 16384, 4);
      if (at && Number.isFinite(at[0]) && Number.isFinite(at[2])) return at;
    }
    if (typeof deps.pixelTranslation === 'function') {
      const origin = deps.pixelTranslation(px, py);
      if (origin && Number.isFinite(origin[0]) && Number.isFinite(origin[2])) {
        const wx = origin[0] + 409.6;
        const wz = origin[2] + 409.6;
        const gy = typeof deps.heightAt === 'function' ? deps.heightAt(wx, wz) : NaN;
        return [wx, (Number.isFinite(gy) ? gy : (origin[1] || 0)) + 4, wz];
      }
    }
    return null;
  }

  function approachBearingForKey(key) {
    let h = 2166136261;
    const s = String(key);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (((h >>> 0) % 3600) / 3600) * Math.PI * 2;
  }

  // Sub-hosts (strictly lazy — zero synchronous deps getter reads at creation!)
  const trackingHost = createTrackingHost({
    renderer: deps.renderer,
    collider: deps.collider,
    mode: deps.mode,
    playerEntity: deps.playerEntity,
    playerPos: deps.playerPos,
    playerEye: deps.playerEye,
    playerFwd: deps.playerFwd,
    isNight: deps.isNight,
    weatherKind: deps.weatherKind,
    isCrouching: deps.isCrouching,
    isInfoMode: deps.isInfoMode,
    foes: deps.foes,
    travelViewBands: deps.travelViewBands,
    bandOk: deps.bandOk,
    bandNowMs: deps.bandNowMs,
    tvScenePos: deps.tvScenePos,
    bandMake: deps.bandMake,
    standingCamps: deps.standingCamps,
    alertedCampKeys: deps.alertedCampKeys,
    spoorTargets: collectSpoorTargets,
    builtPixels: deps.builtPixels,
    pixelTranslation: deps.pixelTranslation,
    automapRec: deps.automapRec,
    say: deps.say,
    onBandStalked: (band, pos) => {
      if (deps.isOnline?.()) return false;
      return Boolean(deps.onBandStalked?.(band, pos));
    },
  });

  const trapHost = createRangerTrapHost({
    hitEffects: deps.hitEffects,
    impactFx: deps.impactFx,
    playerEntity: deps.playerEntity,
    playerPos: deps.playerPos,
    isOnline: deps.isOnline,
    isShotMode: deps.isShotMode,
    inTown: deps.inTown,
    witnesses: deps.witnesses,
    say: deps.say,
    dealDamage: deps.dealDamage,
    onTrapCrime: deps.onTrapCrime,
    onDeed: (bucket, amount) => {
      const ent = deps.playerEntity?.();
      recordWayDeed('ranger', { bucket, amount, entity: ent });
      shiftWayHarmony('ranger', 2, { entity: ent });
    },
  });

  const wildBondHost = createWildBondHost({
    playerSpawned: deps.playerSpawned,
    playerEntity: deps.playerEntity,
    playerPos: deps.playerPos,
    camYaw: deps.playerYaw,
    playerGrounded: deps.playerGrounded,
    companionPlace: deps.companionPlace,
    nowMinutes: deps.nowMinutes,
    inTown: deps.inTown,
    mode: deps.mode,
    activeFoes: deps.foes,
    isHostileTarget: deps.isHostileTarget,
    isOnline: deps.isOnline,
    say: deps.say,
  });

  const druidNatureHost = createDruidNatureHost({
    builtPixels: deps.builtPixels,
    playerPixel: deps.playerPixel,
    playerPos: deps.playerPos,
    playerYaw: deps.playerYaw,
    playerEntity: deps.playerEntity,
    mode: deps.mode,
    pixelTranslation: deps.pixelTranslation,
    heightAt: deps.heightAt,
    spawnFoe: deps.spawnFoe,
    removeFoe: deps.removeFoe,
    addLight: (lightObj) => addDynamicLight(lightObj),
    removeLight: (lightObj) => removeDynamicLight(lightObj),
    openChoice: deps.openChoice,
    showNotice: deps.showNotice,
    playSound: deps.playSound,
    isOnline: deps.isOnline,
    isOceanAt: deps.isOceanAt,
    say: deps.say,
  });

  const druidHost = createDruidHost({
    renderer: deps.renderer,
    player: deps.player,
    playerEntity: deps.playerEntity,
    playerPos: deps.playerPos,
    playerYaw: deps.playerYaw,
    cameraPos: deps.cameraPos ?? deps.playerEye,
    isAirborne: deps.isAirborne,
    isNight: deps.isNight,
    isOutdoors: deps.isOutdoors,
    isSunlit: deps.isSunlit,
    weatherKind: deps.weatherKind,
    setWeatherKind: deps.setWeatherKind,
    nowMinutes: deps.nowMinutes,
    inTown: deps.inTown,
    inKynarethOrCoven: deps.inKynarethOrCoven,
    inCityDefense: deps.inCityDefense,
    foes: deps.foes,
    herbs: deps.herbs,
    natureDisturbances: () => druidNatureHost.activeSites().filter((s) => !s.resolved && s.pos),
    waterSummary: () => {
      if (typeof deps.waterSummary === 'function') return deps.waterSummary();
      const pp = deps.playerPixel?.();
      if (!pp || !Number.isFinite(pp.px) || !Number.isFinite(pp.py)) return null;
      return watersIn(pp.px, pp.py, pp.px, pp.py);
    },
    trackingHost: () => trackingHost,
    impactFx: deps.impactFx,
    playSound: deps.playSound,
    say: deps.say,
    onTownAlarm: deps.onTownAlarm,
    onHowlHealBeasts: ({ pct }) => wildBondHost.healActiveBeasts(pct),
    surfacePlayer: deps.surfacePlayer,
    isOnline: deps.isOnline,
    fpArm: deps.fpArm,
    unsheatheWeapon: deps.unsheatheWeapon,
    getTexture: deps.getTexture,
    uploadRecordFrame: deps.uploadRecordFrame,
    getGpuMesh: deps.getGpuMesh,
  });

  const sampleBotanicalSight = createBotanicalSightSampler();
  setWildBondTargetChecker((target) => wildBondHost.isTargetEngaged(target));
  registerBeastPeaceCheck((entity) => isPeacefulToBeasts(entity ?? deps.playerEntity?.() ?? null));
  initDruidWildcraftHooks();

  // Wire live combat kill deeds & organic discovery signals (threat-gated via recordWayDeed)
  registerEnemyDeathHandler('ways:deeds', (deadEntity, opts = {}) => {
    if (!waysMasterOn() || !deadEntity || deadEntity.isPlayer) return;
    const ent = opts?.playerEntity ?? deps.playerEntity?.() ?? null;
    if (!ent) return;
    const foeLv = Number.isFinite(deadEntity.level) ? Number(deadEntity.level) : null;
    const day = Math.floor((Number(deps.nowMinutes?.()) || 0) / 1440);
    // Druid: kill in Wild Form or with active Wild-Bond companion
    const inWildForm = Boolean(activeDruidFormId(ent));
    const hasWildBuddy = wildBondHost.bodies().some((b) => b && !b.dead);
    if (inWildForm || hasWildBuddy) {
      noteDiscoverySignal('druid', 1);
      if (isWayActive('druid')) {
        recordWayDeed('druid', { bucket: 'field', amount: 6, day, entity: ent, foeLevel: foeLv });
      }
    }
    if (opts?.foe?.ai?._druidPacified || (opts?.foe?.ai && !opts.foe.ai.isHostile && opts.foe.entity?._druidPacified)) {
      if (isWayActive('druid')) shiftWayHarmony('druid', -6, { entity: ent });
      if (isWayActive('ranger')) shiftWayHarmony('ranger', -6, { entity: ent });
    }
    // Ranger: kill with bow or marked quarry
    const q = getActiveQuarry();
    const isQuarryKill = Boolean(
      q &&
      (q.targetRef === opts?.foe ||
        q.targetRef?.entity === deadEntity ||
        (opts?.mobileType != null && q.mobileType === opts.mobileType) ||
        (deadEntity.mobileType != null && q.mobileType === deadEntity.mobileType)),
    );
    const usedBow = Boolean(
      opts?.kind === 'arrow' ||
      opts?.weapon?.templateIndex === 129 ||
      opts?.weapon?.templateIndex === 130 ||
      (Number.isFinite(deadEntity._waysLastArrowAt) && Date.now() - deadEntity._waysLastArrowAt <= 3000),
    );
    if (isQuarryKill || usedBow) {
      noteDiscoverySignal('ranger', 1);
      if (isWayActive('ranger')) {
        recordWayDeed('ranger', { bucket: 'field', amount: isQuarryKill ? 10 : 6, day, entity: ent, foeLevel: foeLv });
        if (isQuarryKill) shiftWayHarmony('ranger', 3, { entity: ent });
        if (usedBow && opts?.foe && (opts.foe.isCivilian || opts.foe.skirmishSide === 'guards' || opts.foe.allied)) {
          shiftWayHarmony('ranger', -6, { entity: ent });
        }
      }
    }
  });

  // Wire live Elusive Prey kill handler (isolated from regular deeds)
  registerEnemyDeathHandler('ways:elusivePrey', (deadEntity, opts = {}) => {
    if (!waysMasterOn() || !deadEntity || deadEntity.isPlayer) return;
    const matchId = opts?.foe?._elusivePreyId ?? deadEntity._elusivePreyId ?? null;
    if (!matchId) return;
    const ent = opts?.playerEntity ?? deps.playerEntity?.() ?? null;
    const res = completeElusivePreyKill({
      entity: ent,
      foe: opts?.foe ?? { entity: deadEntity },
      nowMinutes: Number(deps.nowMinutes?.()) || 0,
      say: deps.say,
    });
    if (res?.ok) {
      _elusiveFoe = null;
      deps.surfacePlayer?.();
    }
  });

  const _autoSlottedTags = new Set();
  let _bootSynced = false;
  /** @type {string|null} */
  let _elusiveSpawnedId = null;
  let _elusiveSpawning = false;
  /** @type {any} */
  let _elusiveFoe = null;
  let _elusiveCheckMs = 0;

  function tickElusivePrey(nowMs) {
    if (deps.isOnline?.() || deps.mode?.() !== 'exterior') return;
    if (nowMs - _elusiveCheckMs < 1500) return;
    _elusiveCheckMs = nowMs;
    const active = getActiveElusivePrey();
    if (!active) {
      _elusiveFoe = null;
      _elusiveSpawnedId = null;
      _elusiveSpawning = false;
      return;
    }
    if (_elusiveSpawnedId === active.id || _elusiveSpawning) return;
    if (typeof deps.spawnFoe !== 'function') return;
    const pp = deps.playerPixel?.();
    const pPos = deps.playerPos?.();
    if (!pp || !Number.isFinite(pp.px) || !Number.isFinite(pp.py) || !pPos || pPos.length < 3) return;
    if (Math.hypot(pp.px - active.px, pp.py - active.py) > 1.5) return;

    const yaw = Number(deps.playerYaw?.()) || 0;
    const dist = 42;
    const sx = pPos[0] + Math.sin(yaw) * dist;
    const sz = pPos[2] + Math.cos(yaw) * dist;
    const gy = typeof deps.heightAt === 'function' ? deps.heightAt(sx, sz) : NaN;
    const sy = Number.isFinite(gy) ? gy : pPos[1];
    _elusiveSpawning = true;
    const applySpawned = (rec) => {
      _elusiveSpawning = false;
      if (!rec || !rec.ai || !rec.entity) return;
      const baseHp = Math.max(1, Number(rec.entity.maxHealth) || Number(rec.entity.health) || 60);
      rec.entity.maxHealth = Math.round(baseHp * ELUSIVE_PREY_HP_MULT);
      rec.entity.health = rec.entity.maxHealth;
      rec.entity.name = active.name;
      rec._elusivePreyId = active.id;
      rec.entity._elusivePreyId = active.id;
      _elusiveSpawnedId = active.id;
      _elusiveFoe = rec;
      deps.say?.(t('ways.prey.spotted', 'Fresh tracks ahead — {name} prowls nearby!', { name: active.name }), 5);
    };
    Promise.resolve(deps.spawnFoe(active.mobileType, [sx, sy, sz], { from: 'ways:elusivePrey' }))
      .then(applySpawned)
      .catch(() => { _elusiveSpawning = false; });
  }

  function buildElusivePreyCard(town, region) {
    if (deps.isOnline?.() || !waysMasterOn()) return null;
    if (!Number.isInteger(region) || region < 0) return null;
    return buildElusivePreyNoticeCard({
      town,
      region,
      nowMinutes: Number(deps.nowMinutes?.()) || 0,
      builtPixels: deps.builtPixels?.() ?? null,
      isOceanAt: deps.isOceanAt ?? null,
      climateAt: deps.climateAt ?? null,
      say: deps.say,
      onChanged: () => deps.surfacePlayer?.(),
    });
  }

  function getActiveElusivePreyPos() {
    if (!_elusiveFoe || _elusiveFoe.dead || _elusiveFoe._gone) return null;
    const fp = _elusiveFoe.ai?.feet ?? _elusiveFoe.pos ?? _elusiveFoe.feet ?? null;
    if (!fp || fp.length < 3 || !Number.isFinite(fp[0]) || !Number.isFinite(fp[2])) return null;
    return [fp[0], fp[1], fp[2]];
  }

  /** Option 1: places newly unlocked Way innate spells onto the first free Hotbar slot (never overwrites occupied slots). */
  function autoSlotWaySpells(ent, { announce = true } = {}) {
    if (!ent || !Array.isArray(ent.spells) || !waysMasterOn()) return 0;
    let slotted = 0;
    for (const sp of ent.spells) {
      const tag = typeof sp?.tag === 'string' ? sp.tag : '';
      if (!tag.startsWith('way_') || !Number.isFinite(sp?.index)) continue;
      if (_autoSlottedTags.has(tag)) continue;
      try {
        if (hotbarSlotLocationOf(sp, { spell: true, maxBars: 2 })) {
          _autoSlottedTags.add(tag);
          continue;
        }
        const entry = hotbarEntryForSpell(sp);
        if (!entry) continue;
        let placed = false;
        for (let page = 0; page < 2 && !placed; page++) {
          for (let i = 0; i < HOTBAR_SIZE; i++) {
            if (hotbarEntryAt(page, i)) continue;
            if (setHotbarSlotAt(page, i, entry)) {
              _autoSlottedTags.add(tag);
              slotted++;
              placed = true;
              if (announce) {
                const slotLabel = page === 0 ? (i === 9 ? '0' : String(i + 1)) : (i === 9 ? 'S0' : `S${i + 1}`);
                deps.say?.(t('ways.ui.hotbarSlotted', '{ability} placed on Hotbar slot {slot}.', { ability: sp.name, slot: slotLabel }), 4);
              }
              break;
            }
          }
        }
      } catch {
        /* ignore hotbar errors in headless/frozen states */
      }
    }
    if (slotted > 0) deps.surfacePlayer?.();
    return slotted;
  }

  function ensureAllInnateAbilities(ent, opts = {}) {
    if (!ent) return;
    ensureRangerInnateAbilities(ent);
    ensureDruidInnateAbilities(ent);
    ensureWildBondInnateAbilities(ent);
    autoSlotWaySpells(ent, { announce: opts.announce !== false });
  }

  // Hook Chronicle/HUD log sink and entity mod refresh sink lazily
  setWaysLogSink((msg) => {
    if (msg) deps.say?.(msg);
  });
  setWaysRefreshSink((entity) => {
    const ent = entity ?? deps.playerEntity?.();
    if (ent) {
      ensureAllInnateAbilities(ent);
      computeEntityMods(ent);
    }
    deps.surfacePlayer?.();
  });

  const _unsubStore = addWaysChangeListener(() => {
    const ent = deps.playerEntity?.();
    if (ent) ensureAllInnateAbilities(ent);
  });
  registerWaysCleanupHandler('waysHost:transient', (scope) => {
    if (scope === 'restore' || scope === 'all') {
      _autoSlottedTags.clear();
      _bootSynced = false;
      _elusiveFoe = null;
      _elusiveSpawnedId = null;
      _elusiveSpawning = false;
    }
  });

  // Register active-only Quarry HUD chip (returns [] when no quarry is active -> 0 idle chips)
  registerWayHudChipProvider('ways:quarry', (_entity, _nowMin) => {
    const q = getActiveQuarry();
    if (!q) return [];
    const secsLeft = Math.max(0, Math.ceil((q.expiresAtMs - Date.now()) / 1000));
    return [
      {
        key: 'ways:quarry',
        id: 'ways:quarry',
        kind: 'buff',
        name: q.label || t('ways.hud.quarry', 'Quarry'),
        glyph: 'way_quarry',
        foot: secsLeft > 0 ? `${secsLeft}s` : null,
        blink: secsLeft > 0 && secsLeft <= 10,
        meta: t('ways.hud.quarry', 'Quarry'),
        lines: [q.label || t('ways.hud.quarry', 'Quarry')],
      },
    ];
  });

  /**
   * Projects deterministic `wanderTrail` breadcrumbs for a roaming band into scene space.
   * Re-evaluated at ~2s buckets so Overworld frames stay zero-GC.
   * @param {string} bandId
   */
  function bandTrailPoints(bandId) {
    const band = _bandById.get(bandId);
    if (!band || typeof deps.bandOk !== 'function' || typeof deps.tvScenePos !== 'function') {
      return null;
    }
    const nowMs = deps.bandNowMs?.() ?? Date.now();
    const bucket = Math.floor(nowMs / 2000);
    if (bucket !== _cachedTrailMsBucket) {
      _sceneTrailCache.clear();
      _cachedTrailMsBucket = bucket;
    }
    if (_sceneTrailCache.has(bandId)) {
      return _sceneTrailCache.get(bandId) ?? null;
    }

    wanderTrail(band, nowMs, deps.bandOk, _nativeTrailBuf, 300_000);
    if (_nativeTrailBuf.length === 0) {
      _sceneTrailCache.set(bandId, []);
      return null;
    }
    const pts = [];
    for (let i = 0; i < _nativeTrailBuf.length; i++) {
      const s = _nativeTrailBuf[i];
      const at = deps.tvScenePos(band, s.x, s.z, 2);
      if (at && Number.isFinite(at[0]) && Number.isFinite(at[2])) {
        pts.push({ at: [at[0], at[1], at[2]], age01: s.age01, heading: s.heading });
      }
    }
    _sceneTrailCache.set(bandId, pts);
    return pts;
  }

  /** Cycles active carried arrow type (`CycleArrow` action / HUD arrow click). */
  function cycleArrow(dir = 1) {
    const ent = deps.playerEntity?.();
    if (!ent) return null;
    ensureWaysItemArchiveTextures();
    const res = cycleSelectedArrow(ent, dir);
    if (res?.message) deps.say?.(res.message, 4);
    deps.surfacePlayer?.();
    return res;
  }

  /** @type {Set<any>} */
  const _dynamicLights = new Set();

  function addDynamicLight(lightObj) {
    if (!lightObj || typeof lightObj !== 'object') return;
    if (!Number.isFinite(lightObj.x) || !Number.isFinite(lightObj.y) || !Number.isFinite(lightObj.z)) return;
    _dynamicLights.add(lightObj);
    deps.addLight?.(lightObj);
  }

  function removeDynamicLight(lightObj) {
    if (!lightObj) return;
    _dynamicLights.delete(lightObj);
    deps.removeLight?.(lightObj);
  }

  const EMPTY_LIGHTS = Object.freeze([]);
  /** All live Ways dynamic lights (Aether Flares + Sacred Grove + any registered dynamic lights). */
  function lights() {
    const flares = activeAetherFlareLights();
    const grove = activeSacredGroveLight();
    if (flares.length === 0 && !grove && _dynamicLights.size === 0) return EMPTY_LIGHTS;
    const out = [];
    const seen = new Set();
    const pushIfValid = (l) => {
      if (!l || typeof l !== 'object' || seen.has(l)) return;
      if (!Number.isFinite(l.x) || !Number.isFinite(l.y) || !Number.isFinite(l.z) || !Number.isFinite(l.range)) return;
      seen.add(l);
      out.push(l);
    };
    for (const l of flares) pushIfValid(l);
    pushIfValid(grove);
    for (const l of _dynamicLights) pushIfValid(l);
    return out;
  }

  function liveWildcraftCtx(extra = {}) {
    const pp = deps.playerPixel?.();
    const px = Number.isFinite(pp?.px) ? pp.px : 0;
    const py = Number.isFinite(pp?.py) ? pp.py : 0;
    const region = Number.isFinite(pp?.region) ? pp.region : 0;
    const m = deps.mode?.() ?? 'exterior';
    const bp = deps.builtPixels?.();
    const pixel = bp?.get?.(`${px},${py}`) ?? null;
    const origin = deps.pixelTranslation?.(px, py) ?? null;
    const isOcean = Boolean(deps.isOceanAt?.(px, py));
    return {
      pos: deps.playerPos?.() ?? null,
      origin,
      px,
      py,
      region,
      pixel,
      nowMin: Number(deps.nowMinutes?.()) || 0,
      inCombat: Boolean(deps.inCombat?.()),
      insideBuilding: m === 'interior',
      insideDungeon: m === 'dungeon',
      inTown: Boolean(deps.inTown?.()),
      onWater: Boolean(deps.onWater?.()),
      isOcean,
      foes: deps.foes?.() ?? [],
      addLight: addDynamicLight,
      removeLight: removeDynamicLight,
      say: deps.say,
      ...extra,
    };
  }

  function useWildcraft(item, ctx = {}) {
    const ent = deps.playerEntity?.() ?? null;
    const res = useWildcraftItem(item, ent, liveWildcraftCtx(ctx));
    if (res?.ok) {
      noteDiscoverySignal('druid', 1);
      deps.surfacePlayer?.();
    }
    return res;
  }

  function craftWildcraft(templateIndex, opts = {}) {
    const ent = deps.playerEntity?.() ?? null;
    const profBook = deps.profBook?.() ?? null;
    const res = craftWildcraftItem(templateIndex, ent, { profBook, ...opts });
    if (res?.ok) {
      noteDiscoverySignal('druid', 1);
      deps.surfacePlayer?.();
    }
    return res;
  }

  function forageFlora(ctx = {}) {
    const pp = deps.playerPixel?.();
    const px = pp?.px ?? 0;
    const py = pp?.py ?? 0;
    const m = deps.mode?.() ?? 'exterior';
    if (m === 'interior' || m === 'dungeon' || deps.onWater?.() || deps.isOceanAt?.(px, py)) {
      const msg = t('ways.wildcraft.forageOutdoorsOnly', 'You must be on dry wild ground outdoors to forage.');
      deps.say?.(msg, 3);
      return { ok: false, reason: 'indoors_or_water', message: msg };
    }
    const day = Math.floor((Number(deps.nowMinutes?.()) || 0) / 1440);
    const climate = Number.isFinite(ctx.climate)
      ? ctx.climate
      : (typeof deps.climateAt === 'function' ? deps.climateAt(px, py) : 231);
    const res = forageFloraStandalone(deps.playerEntity?.() ?? null, {
      px,
      py,
      day,
      climate,
      say: deps.say,
      ...ctx,
    });
    if (res?.ok) {
      noteDiscoverySignal('druid', 1);
      deps.surfacePlayer?.();
    }
    return res;
  }

  // Register live inventory/hotbar Use handlers for Ranger Traps (#785..#789) and Druid Wildcraft (#760..#764)
  for (const tpl of Object.values(RANGER_TRAP_TEMPLATES)) {
    const trapHandler = (item, _collection, ctx = {}) => {
      if (!rangerTrapsEnabled()) {
        return { kind: 'text', text: t('ways.trap.disabled', 'Ranger Traps are currently disabled.') };
      }
      const ent = ctx?.entity ?? deps.playerEntity?.() ?? null;
      const pPos = deps.playerPos?.();
      const fwd = deps.playerFwd?.();
      const throwDist = Number(RANGER_TRAP_DEFS[tpl]?.throwRangeM) || 1.5;
      let targetPos;
      if (pPos && pPos.length >= 3) {
        let tx = pPos[0];
        let tz = pPos[2];
        const col = deps.collider?.();
        if (fwd && fwd.length >= 3 && Number.isFinite(fwd[0]) && Number.isFinite(fwd[2])) {
          const hLen = Math.hypot(fwd[0], fwd[2]);
          if (hLen > 1e-4) {
            const dx = fwd[0] / hLen;
            const dz = fwd[2] / hLen;
            let dist = throwDist;
            const wallHit = col?.raycastHit?.([pPos[0], pPos[1] + 0.9, pPos[2]], [dx, 0, dz], throwDist);
            if (wallHit && Number.isFinite(wallHit.dist) && wallHit.dist < dist) {
              dist = Math.max(0.4, wallHit.dist - 0.35);
            }
            tx += dx * dist;
            tz += dz * dist;
          }
        }
        let ty = NaN;
        if (typeof col?.surfaceHit === 'function') {
          const probeY = pPos[1] + 1.8;
          const hit = col.surfaceHit([tx, probeY, tz], [0, -1, 0], 5.0);
          if (hit && Number.isFinite(hit.dist) && hit.dist >= 0 && hit.dist <= 5.0) {
            ty = probeY - hit.dist;
          }
        }
        if (!Number.isFinite(ty) && deps.mode?.() === 'exterior' && typeof deps.heightAt === 'function') {
          ty = deps.heightAt(tx, tz);
        }
        targetPos = [tx, Number.isFinite(ty) ? ty : pPos[1], tz];
      }
      const res = beginTrapArming(item, ent, {
        inCombat: Boolean(deps.inCombat?.()),
        targetPos,
        isOnline: Boolean(deps.isOnline?.()),
        say: deps.say,
      });
      if (res?.ok) {
        noteDiscoverySignal('ranger', 1);
        return { kind: 'text', text: res.message || '', popToHUD: true, closesWindow: true };
      }
      return { kind: 'text', text: res?.message || t('ways.trap.blocked', 'Cannot arm trap right now.') };
    };
    trapHandler.usable = () => rangerTrapsEnabled();
    registerItemUseHandler(tpl, trapHandler);
  }

  for (const tpl of Object.values(DRUID_WILDCRAFT_TEMPLATES)) {
    const wcHandler = (item, _collection, ctx = {}) => {
      if (!druidHerbalismOn()) {
        return { kind: 'text', text: t('ways.wildcraft.disabled', 'Druid Wildcraft is currently disabled.') };
      }
      const res = useWildcraft(item, ctx);
      return {
        kind: 'text',
        text: res?.message || '',
        popToHUD: Boolean(res?.kind === 'channeling'),
        closesWindow: Boolean(res?.ok && (tpl === DRUID_WILDCRAFT_TEMPLATES.sacredGroveSeed || res?.kind === 'channeling' || res?.closesWindow)),
      };
    };
    wcHandler.usable = () => druidHerbalismOn();
    registerItemUseHandler(tpl, wcHandler);
  }

  setWaysUiActions({
    forageFlora,
    craftWildcraft,
    countBotanicalFamily: (fam) =>
      countBotanicalFamily(deps.playerEntity?.() ?? null, fam, { profBook: deps.profBook?.() ?? null }),
    activeForm: () => activeDruidFormId(deps.playerEntity?.() ?? null),
    shiftForm: (formId) => {
      const r = druidHost.shiftForm(formId);
      deps.surfacePlayer?.();
      return r;
    },
    revertForm: () => {
      const r = druidHost.revertForm();
      deps.surfacePlayer?.();
      return r;
    },
    triggerFormAbility: () => druidHost.triggerFormAbility({}),
    communeWithLand: () => druidHost.communeWithLand({ inCombat: Boolean(deps.inCombat?.()) }),
    weatherHarmony: () => druidHost.weatherHarmony(),
    triggerBeastWhistle: () => {
      const ent = deps.playerEntity?.();
      const r = triggerBeastWhistle(ent, {
        nowMin: Number(deps.nowMinutes?.()) || 0,
        onRecallBodies: () => wildBondHost.frame(),
        say: deps.say,
      });
      deps.surfacePlayer?.();
      return r;
    },
    selectedArrowLabel: () => arrowDisplayName(getSelectedArrowTemplate()),
    cycleArrow: () => cycleArrow(1),
    craftTrap: (tpl) => {
      const res = craftRangerTrap(tpl, deps.playerEntity?.() ?? null);
      if (res?.message) deps.say?.(res.message, 4);
      deps.surfacePlayer?.();
      return res;
    },
    blazeTrail: () => trackingHost.blazeTrail({}),
    lockQuarry: () => {
      const res = trackingHost.examineOrLock({ allowDirectSight: true });
      if (res?.locked && res.quarry) {
        const msg = t('ways.quarry.lockedMsg', 'Quarry locked: {name} (120s) — tracked on compass with Ranger/Wolf combat bonuses.', { name: res.quarry.label });
        deps.say?.(msg, 4);
        deps.surfacePlayer?.();
        return { ok: true, locked: true, quarry: res.quarry, message: msg };
      }
      const pPos = deps.playerPos?.();
      const foes = deps.foes?.() ?? [];
      let best = null;
      let bestD = 45;
      for (const f of foes) {
        if (!f || f.dead || f.allied || f.hostile === false) continue;
        const fp = f.ai?.feet ?? f.pos;
        if (!pPos || !fp || fp.length < 3 || pPos.length < 3) continue;
        const d = Math.hypot(fp[0] - pPos[0], fp[2] - pPos[2]);
        if (d <= bestD) { bestD = d; best = f; }
      }
      if (best) {
        const q = setActiveQuarry(best);
        const name = q?.label || best.entity?.name || 'Quarry';
        const msg = t('ways.quarry.lockedMsg', 'Quarry locked: {name} (120s) — tracked on compass with Ranger/Wolf combat bonuses.', { name });
        deps.say?.(msg, 4);
        deps.surfacePlayer?.();
        return { ok: true, locked: true, quarry: q, message: msg };
      }
      const msg = t('ways.quarry.noneNearby', 'No hostile enemy or fresh track within 45m to mark as Quarry.');
      deps.say?.(msg, 3);
      return { ok: false, locked: false, message: msg };
    },
    wildBondCount: () => getWildBondBeasts().length,
  });

  /** Tries interacting with the Sacred Grove shrine (opens Rest), reclaiming an owned trap, or 1-tap examining/locking a track/quarry. */
  function tryReclaimOrExamine(eye = deps.playerEye?.() ?? deps.playerPos?.(), fwd = deps.playerFwd?.(), opts = {}) {
    if (!waysMasterOn() || !eye || !fwd) return false;
    if (deps.mode?.() === 'exterior') {
      const gp = activeSacredGrovePos();
      if (gp && gp.length >= 3 && Number.isFinite(gp[0]) && Number.isFinite(gp[1]) && Number.isFinite(gp[2])) {
        const hDist = Math.hypot(gp[0] - eye[0], gp[2] - eye[2]);
        const vDelta = Math.abs(gp[1] - eye[1]);
        const vx = gp[0] - eye[0];
        const vy = (gp[1] + 1.0) - eye[1];
        const vz = gp[2] - eye[2];
        const vLen = Math.hypot(vx, vy, vz);
        const dot = vLen > 1e-4 ? (vx * fwd[0] + vy * fwd[1] + vz * fwd[2]) / vLen : 1;
        if (vDelta <= 4.0 && (hDist <= 3.5 || (hDist <= 6.5 && dot >= 0.72))) {
          deps.say?.(t('ways.rest.sacredGrove', 'Sacred Grove sanctuary active: camp warmth, -75% ambush risk, and Reflect on Your Ways unlocked.'), 5);
          deps.openRest?.();
          return true;
        }
      }
    }
    const ent = deps.playerEntity?.();
    const trap = trapHost.nearestOwnedTrap(eye, fwd);
    if (trap && ent) {
      const reclaimed = trapHost.reclaimTrap(trap, ent);
      if (reclaimed) {
        deps.surfacePlayer?.();
        return true;
      }
    }
    const lock = trackingHost.examineOrLock({
      eye,
      fwd,
      allowDirectSight: opts.allowDirectSight ?? Boolean(deps.isInfoMode?.()),
    });
    if (lock?.locked) noteDiscoverySignal('ranger', 1);
    return Boolean(lock?.locked);
  }

  let _lastSenseSampleMs = -Infinity;
  let _druidSenseCleared = true;

  /** Pause-safe per-frame tick (tracking, field traps, arming progress, flares, Druid forms/rituals, Wildcraft, Nature Defense). */
  function tick(dt, frameCtx = {}) {
    if (!waysMasterOn() || frameCtx.paused || !(dt > 0)) return;
    getActiveQuarry();
    const foes = deps.foes?.() ?? [];
    const pPos = deps.playerPos?.() ?? null;
    const ent = deps.playerEntity?.() ?? null;
    const curMode = deps.mode?.() ?? 'exterior';

    if (!_bootSynced && ent) {
      _bootSynced = true;
      ensureAllInnateAbilities(ent, { announce: false });
    }
    trackingHost.tick(dt, frameCtx);

    if (curMode !== 'dungeon') {
      if (isTrapArming()) {
        const armRes = stepTrapArming(dt, {
          paused: Boolean(frameCtx.paused),
          staggered: Boolean(frameCtx.interrupted),
          say: deps.say,
        });
        if (armRes?.completed && armRes.def && (armRes.targetPos || pPos)) {
          const dropPos = armRes.targetPos ?? [pPos[0], pPos[1], pPos[2]];
          trapHost.deployTrap(armRes.def, dropPos, {
            entity: ent,
            item: armRes.trapItem,
            wildheartBoosted: Boolean(armRes.wildheartBoosted),
          });
          deps.surfacePlayer?.();
        }
      }

      trapHost.tick(dt, { foes, playerPos: pPos, paused: frameCtx.paused });
      tickAetherFlares(dt, {
        paused: Boolean(frameCtx.paused),
        foes,
        removeLight: removeDynamicLight,
        dealDamage: deps.dealDamage,
      });
    }

    const needCombat = Boolean(isDruidWildForm(ent));
    druidHost.tick(dt, {
      ...frameCtx,
      inCombat: frameCtx.inCombat !== undefined
        ? Boolean(frameCtx.inCombat)
        : (needCombat ? Boolean(deps.inCombat?.()) : false),
    });
    druidNatureHost.tick(dt, frameCtx);
    tickElusivePrey(Number.isFinite(frameCtx.nowMs) ? Number(frameCtx.nowMs) : Date.now());
    stepWildcraftRuntime(dt, {
      paused: Boolean(frameCtx.paused),
      entity: ent,
      nowMin: Number(deps.nowMinutes?.()) || 0,
      say: deps.say,
    });

    // Feed throttled (250ms) Botanical Sight + Nature Defense beacons into isolated `_druidSensePool`
    if (isWayActive('druid') && curMode === 'exterior' && pPos && pPos.length >= 3) {
      const nowMs = Number.isFinite(frameCtx.nowMs) ? Number(frameCtx.nowMs) : Date.now();
      if (nowMs - _lastSenseSampleMs >= 250) {
        _lastSenseSampleMs = nowMs;
        _druidSenseCleared = false;
        const herbMarks = sampleBotanicalSight(deps.herbs?.(), pPos);
        druidHost.setExternalSenseMarks('ways:herbs', herbMarks);
        druidHost.setExternalSenseMarks('ways:nature', druidNatureHost.senseMarks(pPos));
      }
    } else if (!_druidSenseCleared) {
      _druidSenseCleared = true;
      druidHost.setExternalSenseMarks('ways:herbs', []);
      druidHost.setExternalSenseMarks('ways:nature', []);
    }
  }

  /**
   * Dispatches Hotbar-assignable Ways innate powers (`0` new keybinds):
   * - `way_ranger_blaze` -> `trackingHost.blazeTrail()`
   * - `way_wildbond_whistle` -> `triggerBeastWhistle()`
   * - `way_druid_form_{wolf,bear,bat,spriggan}` -> `druidHost.shiftForm(...)`
   * - `way_druid_form_ability` -> `druidHost.triggerFormAbility()`
   * - `way_druid_commune` -> `druidHost.communeWithLand()`
   * - `way_druid_weather` -> `druidHost.weatherHarmony()`
   * Returns `true` if handled, `false` for normal spells.
   * @param {any} sp
   */
  function tryTriggerInnateSpell(sp) {
    const tag = sp?.tag;
    if (typeof tag !== 'string' || !tag.startsWith('way_')) return false;
    const ent = deps.playerEntity?.() ?? null;
    if (tag === WAY_RANGER_BLAZE_TAG) {
      trackingHost.blazeTrail({});
      return true;
    }
    if (tag === WAY_WILDBOND_WHISTLE_TAG) {
      triggerBeastWhistle(ent, {
        nowMin: Number(deps.nowMinutes?.()) || 0,
        onRecallBodies: () => wildBondHost.frame(),
        say: deps.say,
      });
      return true;
    }
    if (tag === DRUID_INNATE_TAGS.wolf) { druidHost.shiftForm('wolf'); return true; }
    if (tag === DRUID_INNATE_TAGS.bear) { druidHost.shiftForm('bear'); return true; }
    if (tag === DRUID_INNATE_TAGS.bat) { druidHost.shiftForm('bat'); return true; }
    if (tag === DRUID_INNATE_TAGS.spriggan) { druidHost.shiftForm('spriggan'); return true; }
    if (tag === DRUID_INNATE_TAGS.ability) { druidHost.triggerFormAbility(); return true; }
    if (tag === DRUID_INNATE_TAGS.commune) { druidHost.communeWithLand({ inCombat: Boolean(deps.inCombat?.()) }); return true; }
    if (tag === DRUID_INNATE_TAGS.weather) { druidHost.weatherHarmony(); return true; }
    return false;
  }

  /**
   * Wraps `travelViewMarks()` output for Overworld Tracks & Fog.
   * Preserves Frontier v2 peaceful roadside posts & spotted strongholds unconditionally.
   * @param {Array<any>} marks
   */
  function filterOverworldMarks(marks) {
    const baseMarks = Array.isArray(marks) ? marks : [];
    _bandById.clear();
    const bands = deps.travelViewBands?.();
    if (bands) {
      for (const b of bands) {
        if (b?.id) _bandById.set(b.id, b);
      }
    }
    _campByKey.clear();
    const camps = deps.standingCamps?.();
    if (camps) {
      for (const c of camps) {
        const ck = String(c?.camp ?? c?.key ?? '');
        if (ck) _campByKey.set(ck, c);
      }
    }
    const wk = String(deps.weatherKind?.() ?? '');
    const storm = wk === 'rain' || wk === 'thunder' || wk === 'snow';
    const filtered = baseMarks.length > 0
      ? filterOwMarks(baseMarks, {
      playerPos: deps.playerPos?.() ?? null,
      playerEntity: deps.playerEntity?.() ?? null,
      night: Boolean(deps.isNight?.()),
      storm,
      bandTrailPoints,
      bandInfo: (bandId) => {
        const b = _bandById.get(bandId);
        const mk = b ? deps.bandMake?.(b) : null;
        if (!mk) return null;
        return {
          mobileType: mk.mobileTypes?.[0],
          name: mk.name ?? mk.label ?? '',
          count: mk.mobileTypes?.length ?? 0,
        };
      },
      campInfo: (campKey) => {
        const c = _campByKey.get(campKey);
        if (!c) return null;
        const clean = String(c.label || '').replace(/^!\s*/, '').replace(/\s+(camp|pack|band),\s*\d+$/i, '').trim();
        return {
          mobileType: c.type ?? c.mobileType ?? null,
          name: clean,
          count: Number(c.n) || 0,
          kind: c.kind,
        };
      },
      alertedCamps: deps.alertedCampKeys?.() ?? null,
    })
      : [];
    // Append grounded Druid Nature Defense marks (<= 3 px), Elusive Prey (<= 12 px),
    // and deterministic 3-cluster Overworld approach trails toward bounties/hotspots/mini-dungeons.
    const pp = deps.playerPixel?.();
    const pPos = deps.playerPos?.();
    const nMarks = (pp && Number.isFinite(pp.px) && Number.isFinite(pp.py))
      ? druidNatureHost.overworldMarks(pp.px, pp.py)
      : [];
    const ep = getActiveElusivePrey();
    const showPrey = Boolean(pp && Number.isFinite(pp.px) && Number.isFinite(pp.py) && ep && Math.hypot(ep.px - pp.px, ep.py - pp.py) <= 12);
    const showApproach = waysOverworldTrackingMode() === 'tracks' && pPos && pPos.length >= 3 && Number.isFinite(pPos[0]) && Number.isFinite(pPos[2]);
    const approachTargets = showApproach ? collectSpoorTargets() : [];

    if (nMarks.length > 0 || showPrey || approachTargets.length > 0) {
      const out = Array.isArray(filtered) ? [...filtered] : [];
      for (const nm of nMarks) {
        const at = groundedMarkAt(nm.key, _natureTvHold, nm.pos, nm.px, nm.py);
        if (at && Number.isFinite(at[0]) && Number.isFinite(at[2])) {
          out.push({
            key: nm.key,
            kind: 'way_druid',
            label: nm.label,
            edge: true,
            at,
          });
        }
      }
      if (showPrey && ep) {
        const livePos = getActiveElusivePreyPos();
        const at = groundedMarkAt(`way_prey:${ep.id}`, _preyTvHold, livePos, ep.px, ep.py);
        if (at && Number.isFinite(at[0]) && Number.isFinite(at[2])) {
          out.push({
            key: `way_prey:${ep.id}`,
            kind: 'way_prey',
            label: ep.name,
            edge: true,
            at,
          });
        }
      }
      if (showApproach && pPos) {
        const dists = [135, 80, 28];
        let count = 0;
        for (const target of approachTargets) {
          if (count >= 8) break;
          if (!target || !target.key || !target.pos || target.pos.length < 3) continue;
          if (!Number.isFinite(target.pos[0]) || !Number.isFinite(target.pos[2])) continue;
          if (Math.hypot(target.pos[0] - pPos[0], target.pos[2] - pPos[2]) > 1800) continue;
          const theta = approachBearingForKey(target.key);
          const s = Math.sin(theta);
          const c = Math.cos(theta);
          const grp = `approach:${target.key}`;
          for (let i = 0; i < 3; i++) {
            const bx = target.pos[0] - s * dists[i];
            const bz = target.pos[2] - c * dists[i];
            const gy = typeof deps.heightAt === 'function' ? deps.heightAt(bx, bz) : NaN;
            const by = (Number.isFinite(gy) ? gy : (target.pos[1] || 0)) + 2.5;
            out.push({
              key: `track:${grp}:${i}`,
              kind: i === 2 ? 'track tip' : 'track',
              label: '',
              at: [bx, by, bz],
              trackGroup: grp,
              trackIdx: i,
              age01: 0.45 + i * 0.275,
              tipPoint: i === 2,
              heading: theta,
            });
          }
          count++;
        }
      }
      return out;
    }
    return filtered;
  }

  /** Reveal gate for Overworld 3D band sprites (`tvBandSpritesStep`). */
  function isBandRevealed(distM, chasing = false) {
    return isBandSpriteRevealed(distM, {
      chasing,
      night: Boolean(deps.isNight?.()),
    });
  }

  /** Zero-GC Ranger tracking compass points (`trackCompassPoints`, cap 6). */
  function compassTrackPoints(feet = deps.playerPos?.()) {
    return trackCompassPoints(trackingHost.compassMarks(feet));
  }

  /** Zero-GC Druid sense compass points (`druidSenseCompassPoints`, cap 6). */
  function compassSensePoints(feet = deps.playerPos?.()) {
    return druidHost.compassSensePoints(feet);
  }

  /** Zero-GC merged compass points for Dungeon/Interior `extraNodes`. */
  const _extraCompassOut = [];
  function compassExtraNodes(feet = deps.playerPos?.()) {
    _extraCompassOut.length = 0;
    const trk = compassTrackPoints(feet);
    if (trk) for (let i = 0; i < trk.length; i++) _extraCompassOut.push(trk[i]);
    const drd = compassSensePoints(feet);
    if (drd) for (let i = 0; i < drd.length; i++) _extraCompassOut.push(drd[i]);
    return _extraCompassOut.length ? _extraCompassOut : null;
  }

  /** Draws 8-angle animated 2D mob billboard for Druid 3P wild forms (when 3D MW OFF / Bat / no Bloodmoon). */
  function drawDruid2dBody(rendererArg, ctx) {
    return druidHost.draw2dBody(rendererArg, ctx);
  }

  /** Draws the planted 3D Sacred Grove shrine pedestal + Kynareth flat (0 draws when none). */
  function drawSacredGrove(rendererArg, ctx) {
    return druidHost.drawSacredGrove(rendererArg, ctx);
  }

  /** Draws 3D track & blaze decals (strictly BEFORE `setFlatWind()` — WIND3 pin!). */
  function drawDecals() {
    return trackingHost.drawDecals();
  }

  /** Draws the single shared lazy `waySenseGlow` pass (W2 Ranger + W3 Druid; `0` draws when idle). */
  function drawSenseGlow() {
    return trackingHost.drawSenseGlow();
  }

  /** Floating-origin shift (called beside `bloodMarks.shift(r.offset)` in `world.js`). */
  function offsetAll(offset) {
    if (!offset) return;
    _sceneTrailCache.clear();
    _cachedTrailMsBucket = -1;
    for (const l of _dynamicLights) {
      if (l && Number.isFinite(l.x) && Number.isFinite(l.y) && Number.isFinite(l.z)) {
        l.x += offset[0] || 0;
        l.y += offset[1] || 0;
        l.z += offset[2] || 0;
      }
    }
    trackingHost.offsetAll(offset);
    trapHost.offsetAll(offset);
    offsetAetherFlares(offset);
    druidHost.offsetAll(offset);
    druidNatureHost.offsetAll(offset);
    offsetSacredGroveLight(offset);
  }

  /** Clears transient traps/flares/arming on interior/dungeon door transitions while keeping Way progress & Wild Form. */
  function onModeTransition() {
    trapHost.clear();
    clearAetherFlares();
    cancelTrapArming();
  }

  /** Clears transient Ways runtime state on scene change / QuickLoad / teleport (Frontier v2 safe). */
  function onSceneReset(opts = {}) {
    _sceneTrailCache.clear();
    _bandById.clear();
    _campByKey.clear();
    _natureTvHold.clear();
    _preyTvHold.clear();
    _dynamicLights.clear();
    _cachedTrailMsBucket = -1;
    _elusiveFoe = null;
    _elusiveSpawnedId = null;
    _elusiveSpawning = false;
    _elusiveCheckMs = 0;
    if (opts?.scope === 'restore' || opts?.scope === 'all') {
      _autoSlottedTags.clear();
      _bootSynced = false;
    }
    trackingHost.onSceneReset();
    trapHost.clear();
    clearAetherFlares();
    resetBowCadence();
    cancelTrapArming();
    druidHost.onSceneReset(opts);
    wildBondHost.onSceneReset();
    druidNatureHost.onSceneReset();
    clearSacredGroveLight();
    handleWaysOffCleanup('scene');
  }

  function dispose() {
    onSceneReset();
    _unsubStore();
    registerWaysCleanupHandler('waysHost:transient', null);
    registerEnemyDeathHandler('ways:deeds', null);
    registerEnemyDeathHandler('ways:elusivePrey', null);
    registerBeastPeaceCheck(null);
    disposeDruidWildcraftHooks();
    setWildBondTargetChecker(null);
    setWaysUiActions(null);
    trackingHost.dispose();
    trapHost.dispose();
    druidHost.dispose();
    wildBondHost.dispose();
    druidNatureHost.dispose();
    registerWayHudChipProvider('ways:quarry', null);
    setWaysLogSink(null);
    setWaysRefreshSink(null);
  }

  function getSceneInfo() {
    const pp = deps.playerPixel?.();
    const px = Number.isFinite(pp?.px) ? pp.px : 0;
    const py = Number.isFinite(pp?.py) ? pp.py : 0;
    const regionIndex = Number.isFinite(pp?.region) ? pp.region : 0;
    const pos = deps.playerPos?.();
    const foesRaw = deps.foes?.();
    return {
      px,
      py,
      regionIndex,
      climate: typeof deps.climateAt === 'function' ? deps.climateAt(px, py) : 231,
      playerPos: pos && pos.length >= 3 ? [pos[0], pos[1], pos[2]] : [0, 0, 0],
      foes: foesRaw ? [...foesRaw] : [],
      nowMin: Number(deps.nowMinutes?.()) || 0,
    };
  }

  return {
    trackingHost,
    trapHost,
    druidHost,
    wildBondHost,
    druidNatureHost,
    tick,
    cycleArrow,
    tryReclaimOrExamine,
    tryTriggerInnateSpell,
    addDynamicLight,
    removeDynamicLight,
    lights,
    flareLights: () => activeAetherFlareLights(),
    getSceneInfo,
    blazeTrail: (opts) => trackingHost.blazeTrail(opts),
    examineOrLock: (opts) => trackingHost.examineOrLock(opts),
    listenAtDoor: (opts) => trackingHost.listenAtDoor(opts),
    checkColdDraft: (opts) => trackingHost.checkColdDraft(opts),
    onAerialSonarPulse: (pos, rangeM, opts) => trackingHost.onAerialSonarPulse(pos, rangeM, opts),
    checkArrowHitsTrap: (a, b, opts) => trapHost.checkArrowHitsTrap(a, b, opts),
    getWaySenseGlow: () => trackingHost.getWaySenseGlow(),
    setSenseCards: (k, c) => trackingHost.setSenseCards(k, c),
    clearSenseCards: (k) => trackingHost.clearSenseCards(k),
    wildBondBodies: () => wildBondHost.bodies(),
    wildBondCapsules: () => wildBondHost.capsules(),
    tickWildBond: () => wildBondHost.frame(),
    clearWildBond: () => wildBondHost.clear(),
    shiftForm: (formId, opts) => druidHost.shiftForm(formId, opts),
    revertForm: (opts) => druidHost.revertForm(opts),
    triggerSonar: (opts) => druidHost.triggerSonar(opts),
    triggerPackHowl: (opts) => druidHost.triggerPackHowl(opts),
    triggerBearRoar: (opts) => druidHost.triggerBearRoar(opts),
    triggerFormAbility: (opts) => druidHost.triggerFormAbility(opts),
    communeWithLand: (opts) => druidHost.communeWithLand(opts),
    weatherHarmony: (opts) => druidHost.weatherHarmony(opts),
    onAutoRevertEvent: (reason) => druidHost.onAutoRevertEvent(reason),
    checkAirborneLoadSafety: (ctx) => {
      if (ctx && typeof ctx === 'object' && ('heightAboveGround' in ctx || 'grounded' in ctx)) {
        return druidHost.checkAirborneLoadSafety(ctx);
      }
      const pl = deps.player?.();
      const pos = pl?.pos ?? deps.playerPos?.();
      const col = deps.collider?.();
      let clearance = 0;
      if (pos && pos.length >= 3 && Number.isFinite(pos[0]) && Number.isFinite(pos[1]) && Number.isFinite(pos[2])) {
        const hit = col?.raycast?.([pos[0], pos[1] + 0.2, pos[2]], [0, -1, 0], 60);
        if (Number.isFinite(hit)) clearance = hit - 0.2;
        else if (typeof col?.heightAt === 'function') {
          const gy = col.heightAt(pos[0], pos[2]);
          if (Number.isFinite(gy)) clearance = pos[1] - gy;
        } else if (typeof col?.raycast === 'function' && hit === Infinity) {
          clearance = 60;
        }
      }
      return druidHost.checkAirborneLoadSafety({
        grounded: Boolean(pl?.grounded),
        heightAboveGround: clearance,
        inWater: Boolean(pl?.swimming),
      });
    },
    triggerBeastWhistle: (opts = {}) =>
      triggerBeastWhistle(deps.playerEntity?.() ?? null, {
        nowMin: Number(deps.nowMinutes?.()) || 0,
        onRecallBodies: () => wildBondHost.frame(),
        say: deps.say,
        ...opts,
      }),
    useWildcraft,
    craftWildcraft,
    forageFlora,
    buildElusivePreyCard,
    getActiveElusivePreyPos,
    acceptElusivePreyHere: () => {
      const pp = deps.playerPixel?.();
      if (!pp || !Number.isFinite(pp.region)) return null;
      const hunt = getRegionalElusivePrey({
        regionIndex: pp.region,
        townPx: pp.px,
        townPy: pp.py,
        nowMinutes: Number(deps.nowMinutes?.()) || 0,
        builtPixels: deps.builtPixels?.() ?? null,
        isOceanAt: deps.isOceanAt ?? null,
        climateAt: deps.climateAt ?? null,
      });
      if (!hunt) return null;
      acceptElusivePrey(hunt);
      deps.surfacePlayer?.();
      return hunt;
    },
    filterOverworldMarks,
    isBandRevealed,
    compassTrackPoints,
    compassSensePoints,
    compassExtraNodes,
    drawDruid2dBody,
    drawSacredGrove,
    drawDecals,
    drawSenseGlow,
    offsetAll,
    removeFoe: (foe) => deps.removeFoe?.(foe),
    onModeTransition,
    onSceneReset,
    dispose,
  };
}
