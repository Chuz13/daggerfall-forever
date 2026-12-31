// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — ENTITY FOLDS, BLOW & GUARD MODIFIERS (W1)
//
// - Registers `registerEntityFold('dffWays', waysEntityFold)`
// - Registers `registerWeaponBlowMod('dffWays', waysBlowMod)` via blowRoom(..., 'ways')
// - Registers `registerPlayerDamageMod('dffWays', waysDamageMod)` via guardRoom(..., 'ways')
// - All 6 Ways share ONE composite powerCeiling pool:
//     BLOW_TOPS.ways = 45 (<= 1.45x total across all 6 Ways at Rank V!)
//     GUARD_TOPS.ways = 20 (<= 20% mitigation / >= 0.80x across all 6 Ways!)
// - fatigueLess & fallLess are strictly integer percentages (0..100).
// ═══════════════════════════════════════════════════════════════════

import { registerEntityFold, registerWeaponBlowMod, newMods, EMPTY_MODS } from '../entityMods.js';
import { registerPlayerDamageMod } from '../../characters/playerEntity.js';
import { blowRoom, guardRoom } from '../powerCeiling.js';
import { SKILLS } from '../skills.js';
import { NUMBER_BODY_PARTS, itemArmorValue } from '../armorMaterials.js';
import { equipTableOf, slotForBodyPart } from '../equip.js';
import { waysMasterOn, getWayEntry } from './waysStore.js';
import { WAY_DEFS, isWayActive, activeWayIds, activeSynergyDef, harmonyTier } from './waysCore.js';
import {
  activeDruidFormId,
  druidFormDef,
  druidArmorRating,
  hasTideSkin,
} from './druidForms.js';
import { hearthbloomTonicSecondsLeft } from './druidWildcraft.js';

/** Maximum per-Way permanent blow contribution before shared BLOW_TOPS.ways (45%) clamp. */
export const WAYS_BLOW_CEILING_PCT = 45;
/** Maximum per-Way permanent guard contribution before shared GUARD_TOPS.ways (20%) clamp. */
export const WAYS_GUARD_CEILING_PCT = 20;

const BOON_ID_BY_SLUG = (() => {
  const map = new Map();
  for (const def of Object.values(WAY_DEFS)) {
    for (let r = 1; r <= 5; r++) {
      for (const b of def.boons[r] ?? []) {
        if (b.slug) map.set(`${def.id}:${b.slug}`, b.id);
      }
    }
  }
  return map;
})();

const hasBoon = (wayId, entry, slug) => {
  if (!entry?.boons?.length) return false;
  const compactId = BOON_ID_BY_SLUG.get(`${wayId}:${slug}`);
  return Boolean(
    (compactId && entry.boons.includes(compactId)) ||
    entry.boons.some((b) => b.endsWith(`_${slug}`)),
  );
};

/**
 * Passive entity fold for active Ways, chosen Boons, and active Synergy.
 * Pure over entity + canonical Ways store.
 * @param {any} entity
 */
export function waysEntityFold(entity) {
  if (!entity?.isPlayer || entity.peer || !waysMasterOn()) return EMPTY_MODS;
  const active = activeWayIds();
  const hasHearthbloomTonic = hearthbloomTonicSecondsLeft() > 0;
  if (active.length === 0 && !hasHearthbloomTonic) return EMPTY_MODS;

  const mods = /** @type {any} */ (newMods());
  const addSkill = (id, pts) => {
    mods.skills[id] = (mods.skills[id] ?? 0) + pts;
  };
  const addResist = (el, pts) => {
    mods.resist[el] = (mods.resist[el] ?? 0) + pts;
  };
  if (hasHearthbloomTonic) addResist('disease', 15);

  for (const id of active) {
    const entry = getWayEntry(id);
    if (!entry) continue;
    const rank = entry.rank;
    const discordant = harmonyTier(entry.harmony) === 'discordant';
    const scale = discordant ? 0.5 : 1.0;

    if (id === 'ranger') {
      addSkill(SKILLS.Archery, Math.round(rank * 2 * scale));
      addSkill(SKILLS.Stealth, Math.round(rank * 2 * scale));
      if (hasBoon('ranger', entry, 'keen_eye')) addSkill(SKILLS.Archery, Math.round(5 * scale));
      if (hasBoon('ranger', entry, 'light_tread')) {
        mods.fatigueLess += Math.round(6 * scale);
        addSkill(SKILLS.Stealth, Math.round(5 * scale));
      }
      if (hasBoon('ranger', entry, 'bivouac')) {
        mods.coldDegrees += Math.round(8 * scale);
        mods.dry += Math.round(15 * scale);
      }
      if (hasBoon('ranger', entry, 'wind_reader')) mods.coldDegrees += Math.round(4 * scale);
      if (hasBoon('ranger', entry, 'wild_lord')) {
        mods.fatigueLess += Math.round(6 * scale);
        addSkill(SKILLS.Stealth, Math.round(5 * scale));
      }
    } else if (id === 'druid') {
      addSkill(SKILLS.Alteration, Math.round(rank * 2 * scale));
      addSkill(SKILLS.Restoration, Math.round(rank * 1.5 * scale));
      if (hasBoon('druid', entry, 'wolf_stride')) {
        mods.fatigueLess += Math.round(6 * scale);
        addSkill(SKILLS.Running, Math.round(5 * scale));
      }
      if (hasBoon('druid', entry, 'green_thumb')) mods.dry += Math.round(15 * scale);
      if (hasBoon('druid', entry, 'grove_mender')) mods.fatigueLess += Math.round(4 * scale);
      if (hasBoon('druid', entry, 'spriggan_grace')) addResist('magic', Math.round(10 * scale));
      if (hasBoon('druid', entry, 'sky_echo')) mods.fallLess += Math.round(15 * scale);
      if (hasBoon('druid', entry, 'elder_wyrd')) {
        mods.coldDegrees += Math.round(8 * scale);
        mods.heatDegrees += Math.round(8 * scale);
        addResist('poison', Math.round(15 * scale));
      }
      if (hasTideSkin(entity)) {
        addSkill(SKILLS.Swimming, 20);
      }
      const dForm = activeDruidFormId(entity);
      const fDef = druidFormDef(dForm);
      if (fDef) {
        if (fDef.runningBonus) addSkill(SKILLS.Running, fDef.runningBonus);
        if (fDef.jumpingBonus) addSkill(SKILLS.Jumping, fDef.jumpingBonus);
        if (fDef.stealthBonus) addSkill(SKILLS.Stealth, fDef.stealthBonus);
        if (fDef.coldDegrees) mods.coldDegrees += fDef.coldDegrees;
        if (fDef.poisonResist) addResist('poison', fDef.poisonResist);
        if (fDef.diseaseResist) addResist('disease', fDef.diseaseResist);
        if (fDef.fireVuln > 1) addResist('fire', -Math.round((fDef.fireVuln - 1) * 100));
        // Primal Resonance per-part AR adjustment across all 7 body parts (guarantees Giant Bat AR <= 6 even with mixed armor!)
        const targetAR = druidArmorRating(entity, dForm);
        const eq = equipTableOf(entity);
        for (let part = 0; part < NUMBER_BODY_PARTS; part++) {
          const slot = slotForBodyPart(part);
          const wornItem = slot >= 0 ? eq?.[slot] ?? null : null;
          const wornPartAR = wornItem ? (Number(itemArmorValue(wornItem)) || 0) : 0;
          const deltaAR = targetAR - wornPartAR;
          if (deltaAR !== 0) {
            mods.armorParts[part] = (mods.armorParts[part] ?? 0) + deltaAR;
          }
        }
      }
    } else if (id === 'corsair') {
      addSkill(SKILLS.Swimming, Math.round(rank * 3 * scale));
      if (hasBoon('corsair', entry, 'sea_legs')) mods.fatigueLess += Math.round(6 * scale);
      if (hasBoon('corsair', entry, 'storm_cloak')) mods.dry += Math.round(20 * scale);
      if (hasBoon('corsair', entry, 'iron_nerve')) addResist('shock', Math.round(15 * scale));
      if (hasBoon('corsair', entry, 'salt_tongue')) mods.standing[1] += Math.round(6 * scale);
    } else if (id === 'artificer') {
      addSkill(SKILLS.Thaumaturgy, Math.round(rank * 2 * scale));
      if (hasBoon('artificer', entry, 'pack_frame')) mods.weightMult += 0.10 * scale;
      if (hasBoon('artificer', entry, 'spark_ward')) addResist('shock', Math.round(15 * scale));
      if (hasBoon('artificer', entry, 'arcane_conduit')) mods.magicka += Math.round(25 * scale);
      if (hasBoon('artificer', entry, 'aegis_forge')) mods.weightMult += 0.10 * scale;
    } else if (id === 'vigilant') {
      addSkill(SKILLS.Restoration, Math.round(rank * 2 * scale));
      if (hasBoon('vigilant', entry, 'steadfast_soul')) addResist('disease', Math.round(15 * scale));
      if (hasBoon('vigilant', entry, 'warden_lamp')) mods.coldDegrees += Math.round(6 * scale);
      if (hasBoon('vigilant', entry, 'unbroken_vigil')) {
        addResist('magic', Math.round(10 * scale));
        addResist('fire', Math.round(10 * scale));
      }
    } else if (id === 'ansei') {
      addSkill(SKILLS.LongBlade, Math.round(rank * 2 * scale));
      addSkill(SKILLS.Dodging, Math.round(rank * 2 * scale));
      if (hasBoon('ansei', entry, 'still_water')) mods.fatigueLess += Math.round(6 * scale);
      if (hasBoon('ansei', entry, 'desert_step')) mods.heatDegrees += Math.round(12 * scale);
      if (hasBoon('ansei', entry, 'circle_focus')) mods.fatigueLess += Math.round(6 * scale);
    }
  }

  // Single active mechanical synergy
  const syn = activeSynergyDef();
  if (syn && syn.fatigueLess > 0) {
    mods.fatigueLess += Math.round(syn.fatigueLess);
  }

  // Clamp integer percentage channels cleanly (0..100)
  mods.fatigueLess = Math.max(0, Math.min(40, Math.round(mods.fatigueLess)));
  mods.fallLess = Math.max(0, Math.min(40, Math.round(mods.fallLess)));

  return mods;
}

/**
 * Computes raw unclamped permanent blow bonus (%) across all active Ways before
 * clamping through `powerCeiling.js` `'ways'` (`BLOW_TOPS.ways = 45`).
 */
export function computeRawWaysBlowPct(weapon, attacker, _target, _info) {
  if (!attacker?.isPlayer || attacker.peer || !waysMasterOn()) return 0;
  let pct = 0;
  const tpl = weapon?.templateIndex ?? -1;
  const isBow = tpl === 129 || tpl === 130;
  const isUnarmed = !weapon;

  if (isWayActive('ranger')) {
    const e = getWayEntry('ranger');
    if (e) {
      // Arrow Mastery: +5%/rank with bows (+25% at V), +2%/rank general skirmish
      pct += isBow ? e.rank * 5 : Math.min(8, e.rank * 2);
      if (hasBoon('ranger', e, 'broadhead_edge') && isBow) pct += 4;
      if (hasBoon('ranger', e, 'true_draw') && isBow) pct += 6;
    }
  }
  if (isWayActive('druid')) {
    const e = getWayEntry('druid');
    if (e) {
      pct += isUnarmed ? e.rank * 4 : e.rank * 2;
      if (hasBoon('druid', e, 'lunar_hunt') && isUnarmed) pct += 5;
      if (hasBoon('druid', e, 'primal_apex')) pct += 6;
    }
  }
  if (isWayActive('corsair')) {
    const e = getWayEntry('corsair');
    if (e) {
      pct += e.rank * 2;
      if (hasBoon('corsair', e, 'broadside')) pct += 4;
      if (hasBoon('corsair', e, 'captain_fury')) pct += 6;
    }
  }
  if (isWayActive('artificer')) {
    const e = getWayEntry('artificer');
    if (e) {
      pct += e.rank * 2;
      if (hasBoon('artificer', e, 'field_hone')) pct += 4;
      if (hasBoon('artificer', e, 'dwemer_apex')) pct += 6;
    }
  }
  if (isWayActive('vigilant')) {
    const e = getWayEntry('vigilant');
    if (e) {
      pct += e.rank * 2;
      if (hasBoon('vigilant', e, 'silver_oath')) pct += 4;
      if (hasBoon('vigilant', e, 'dawn_judgment')) pct += 6;
    }
  }
  if (isWayActive('ansei')) {
    const e = getWayEntry('ansei');
    if (e) {
      pct += e.rank * 2;
      if (hasBoon('ansei', e, 'spirit_edge')) pct += 4;
      if (hasBoon('ansei', e, 'shehai_zenith')) pct += 6;
    }
  }

  const syn = activeSynergyDef();
  if (syn && syn.blowPct > 0) pct += syn.blowPct;

  return Math.max(0, pct);
}

/**
 * Computes raw unclamped incoming damage reduction (%) across all active Ways before
 * clamping through `powerCeiling.js` `'ways'` (`GUARD_TOPS.ways = 20`).
 */
export function computeRawWaysGuardPct(entity) {
  if (!entity?.isPlayer || entity.peer || !waysMasterOn()) return 0;
  let less = 0;

  if (isWayActive('druid')) {
    const e = getWayEntry('druid');
    if (e) {
      less += e.rank;
      if (hasBoon('druid', e, 'thick_pelt')) less += 4;
      if (hasBoon('druid', e, 'spriggan_grace')) less += 3;
    }
  }
  if (isWayActive('ranger')) {
    const e = getWayEntry('ranger');
    if (e && hasBoon('ranger', e, 'evasive_step')) less += 4;
  }
  if (isWayActive('corsair')) {
    const e = getWayEntry('corsair');
    if (e && hasBoon('corsair', e, 'duelist_feint')) less += 4;
  }
  if (isWayActive('artificer')) {
    const e = getWayEntry('artificer');
    if (e) {
      if (hasBoon('artificer', e, 'tempered_plate')) less += 4;
      if (hasBoon('artificer', e, 'steam_brace')) less += 4;
    }
  }
  if (isWayActive('vigilant')) {
    const e = getWayEntry('vigilant');
    if (e) {
      less += e.rank;
      if (hasBoon('vigilant', e, 'aegis_flare')) less += 4;
      if (hasBoon('vigilant', e, 'citadel_stance')) less += 4;
    }
  }
  if (isWayActive('ansei')) {
    const e = getWayEntry('ansei');
    if (e) {
      if (hasBoon('ansei', e, 'flowing_garb')) less += 4;
      if (hasBoon('ansei', e, 'sand_veil')) less += 4;
    }
  }

  const syn = activeSynergyDef();
  if (syn && syn.guardPct > 0) less += syn.guardPct;

  return Math.max(0, less);
}

/**
 * Named blow modifier registered in `entityMods.js` (`powerceiling.test.js` verified!).
 * Routes all 6 Ways through the single shared `'ways'` room (`BLOW_TOPS.ways = 45`).
 */
export function waysBlowMod(weapon, damage, attacker, target, info) {
  if (!Number.isFinite(damage) || damage <= 0) return damage;
  const rawPct = computeRawWaysBlowPct(weapon, attacker, target, info);
  if (!(rawPct > 0)) return damage;
  const pct = blowRoom(rawPct, 'ways');
  return pct > 0 ? damage + Math.floor((damage * pct + 1e-9) / 100) : damage;
}

/**
 * Named damage modifier registered in `playerEntity.js` (`powerceiling.test.js` verified!).
 * Routes all 6 Ways through the single shared `'ways'` room (`GUARD_TOPS.ways = 20`).
 */
export function waysDamageMod(entity, damage) {
  if (!Number.isFinite(damage) || damage <= 0) return damage;
  const rawLess = computeRawWaysGuardPct(entity);
  if (!(rawLess > 0)) return damage;
  const less = guardRoom(rawLess, 'ways');
  return less > 0 ? Math.max(1, Math.round(damage * (1 - less / 100))) : damage;
}

// Register canonical hooks once at module load
registerEntityFold('dffWays', waysEntityFold);
registerWeaponBlowMod('dffWays', waysBlowMod);
registerPlayerDamageMod('dffWays', waysDamageMod);
