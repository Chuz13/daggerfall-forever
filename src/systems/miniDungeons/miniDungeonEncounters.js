// @ts-check
// Stage 1: 2-stage encounter roller (safe vs hostile -> themed roster & count).

import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';

const MOBILE_ALIAS = Object.freeze({
  Rat: MOBILE_TYPES.Rat,
  Imp: MOBILE_TYPES.Imp,
  Spriggan: MOBILE_TYPES.Spriggan,
  GiantBat: MOBILE_TYPES.GiantBat,
  GrizzlyBear: MOBILE_TYPES.GrizzlyBear,
  SabertoothTiger: MOBILE_TYPES.SabertoothTiger,
  Spider: MOBILE_TYPES.Spider,
  Orc: MOBILE_TYPES.Orc,
  Centaur: MOBILE_TYPES.Centaur,
  Werewolf: MOBILE_TYPES.Werewolf,
  Nymph: MOBILE_TYPES.Nymph,
  Slaughterfish: MOBILE_TYPES.Slaughterfish,
  OrcSergeant: MOBILE_TYPES.OrcSergeant,
  Harpy: MOBILE_TYPES.Harpy,
  Wereboar: MOBILE_TYPES.Wereboar,
  SkeletalWarrior: MOBILE_TYPES.SkeletalWarrior,
  Skeleton: MOBILE_TYPES.SkeletalWarrior,
  Giant: MOBILE_TYPES.Giant,
  Zombie: MOBILE_TYPES.Zombie,
  Ghost: MOBILE_TYPES.Ghost,
  Mummy: MOBILE_TYPES.Mummy,
  GiantScorpion: MOBILE_TYPES.GiantScorpion,
  OrcShaman: MOBILE_TYPES.OrcShaman,
  Gargoyle: MOBILE_TYPES.Gargoyle,
  Wraith: MOBILE_TYPES.Wraith,
  OrcWarlord: MOBILE_TYPES.OrcWarlord,
  FrostDaedra: MOBILE_TYPES.FrostDaedra,
  FireDaedra: MOBILE_TYPES.FireDaedra,
  Daedroth: MOBILE_TYPES.Daedroth,
  Vampire: MOBILE_TYPES.Vampire,
  DaedraSeducer: MOBILE_TYPES.DaedraSeducer,
  VampireAncient: MOBILE_TYPES.VampireAncient,
  DaedraLord: MOBILE_TYPES.DaedraLord,
  Lich: MOBILE_TYPES.Lich,
  AncientLich: MOBILE_TYPES.AncientLich,
  Mage: MOBILE_TYPES.Mage,
  Spellsword: MOBILE_TYPES.Spellsword,
  Battlemage: MOBILE_TYPES.Battlemage,
  Sorcerer: MOBILE_TYPES.Sorcerer,
  Healer: MOBILE_TYPES.Healer,
  Nightblade: MOBILE_TYPES.Nightblade,
  Bard: MOBILE_TYPES.Bard,
  Burglar: MOBILE_TYPES.Burglar,
  Rogue: MOBILE_TYPES.Rogue,
  Acrobat: MOBILE_TYPES.Acrobat,
  Thief: MOBILE_TYPES.Thief,
  Assassin: MOBILE_TYPES.Assassin,
  Monk: MOBILE_TYPES.Monk,
  Archer: MOBILE_TYPES.Archer,
  Ranger: MOBILE_TYPES.Ranger,
  Barbarian: MOBILE_TYPES.Barbarian,
  Warrior: MOBILE_TYPES.Warrior,
  Knight: MOBILE_TYPES.Knight,
});

export function resolveMobileType(nameOrId) {
  if (Number.isInteger(nameOrId) && nameOrId >= 0) return nameOrId;
  if (typeof nameOrId === 'string' && MOBILE_ALIAS[nameOrId] !== undefined) {
    return MOBILE_ALIAS[nameOrId];
  }
  return MOBILE_TYPES.Rogue;
}

/**
 * Rolls whether a mini-location is hostile and builds its themed enemy roster.
 * @param {any} bp
 * @param {{ enemyChance?: number, playerLevel?: number, forcedHostile?: boolean | null, rng?: () => number }} [opts]
 * @returns {{ hostile: boolean, roster: Array<{ mobileType: number, name: string }> }}
 */
export function rollMiniDungeonEncounter(bp, {
  enemyChance = 0.7,
  playerLevel = 1,
  forcedHostile = null,
  rng = Math.random,
} = {}) {
  const poolRaw = Array.isArray(bp?.encounters?.pool) ? bp.encounters.pool : [];
  if (poolRaw.length === 0) {
    return { hostile: false, roster: [] };
  }

  const clampedChance = Math.max(0, Math.min(1, Number.isFinite(enemyChance) ? enemyChance : 0.7));
  const hostile = forcedHostile != null ? Boolean(forcedHostile) : (rng() < clampedChance);
  if (!hostile) {
    return { hostile: false, roster: [] };
  }

  const lvl = Math.max(1, Math.trunc(Number(playerLevel) || 1));
  const eligible = poolRaw.filter((e) => (Number(e?.minLevel) || 1) <= lvl);
  const pool = eligible.length > 0 ? eligible : poolRaw;

  const range = Array.isArray(bp?.encounters?.count) ? bp.encounters.count : [1, 3];
  const minCount = Math.max(1, Math.trunc(Number(range[0]) || 1));
  const maxCount = Math.max(minCount, Math.trunc(Number(range[1]) || minCount));
  const count = minCount + Math.floor(rng() * (maxCount - minCount + 1));

  let totalWeight = 0;
  for (const e of pool) totalWeight += Math.max(0.1, Number(e?.weight) || 1);

  const roster = [];
  for (let i = 0; i < count; i++) {
    let r = rng() * totalWeight;
    let picked = pool[pool.length - 1];
    for (const e of pool) {
      r -= Math.max(0.1, Number(e?.weight) || 1);
      if (r <= 0) {
        picked = e;
        break;
      }
    }
    const name = String(picked?.mobile ?? 'Rogue');
    roster.push({
      mobileType: resolveMobileType(picked?.mobile),
      name,
    });
  }

  return { hostile: true, roster };
}
