// The skills MODEL (extracted from chargen in the 2026-07-06d audit
// - entity-layer concepts, not creation logic; formulas, advancement,
// chargen, and the scenes all consume it from here).

// AUDIT 18: the career SPECIAL-ABILITY bits, from the one home that
// already decodes them (specialAdvantages.js is a leaf - it imports
// nothing - so this cannot cycle; rest.js's copy imports skills.js
// and would).
import { SPECIAL_ABILITY_BITS } from './specialAdvantages.js';
import { localizedStrings, localizedText, getLocalizedTextWithReversion, TextCollections } from './textManager.js'; // L10N3d: GetSkillName's words
// SOFTCAP1: two more leaves (neither imports anything) - the softcap's law
// and mentor mode's overlay.
import {
  effectiveSkill,
  overcapTallyWeight,
  movementTallyWeight,
  SKILL_SOFT_CAP,
  SKILL_HARD_CAP,
  CHALLENGE_TTL_MS,
  UNCHALLENGED_MAGIC_WEIGHT,
  SPAM_HALF_LIFE_MS,
  SPAM_FREE_BURST,
  challengeQuality,
  SKILL_CATEGORY,
} from './skillSoftcap.js'; // MOVE-REAL: the movement skills' own weight
import { mentoredSkill, MENTOR_PUPIL_TALLY } from './mentorMode.js';
import { masterCappedSkill, skillCanPassCap, setMasterySkillGate } from './masterSkills.js'; // SOFTCAP3: Master Skills - past 100 only when on (and online)
import { bookSkillRateBonus } from './skillBookRate.js'; // SKILL-BOOKS: permanent passive rate bonus
import {
  registerSkill,
  unregisterSkill,
  unregisterModSkills,
  getSkillDef,
  isSkillRegistered,
  isSkillActive,
  getAllCustomSkills,
  getCustomSkillIds,
  getChargenCustomSkillIds,
  getTrainersFor,
  getGuildRankSkillsFor,
  getEnchantableCustomSkills,
  getLootPoolCustomSkillIds,
  normalizeCustomSkillEntry,
  sanitizeCustomSkills,
  sanitizeCustomSkillNumberMap,
  registerSkillRaisedListener,
  unregisterSkillRaisedListener,
  notifySkillRaised,
  PRIMARY_ATTR_TO_STAT,
  governingStatForCustomSkill,
} from './skills/skillRegistry.js';
export { SKILL_SOFT_CAP, SKILL_HARD_CAP, effectiveSkill } from './skillSoftcap.js';
export {
  registerSkill,
  unregisterSkill,
  unregisterModSkills,
  getSkillDef,
  isSkillRegistered,
  isSkillActive,
  getAllCustomSkills,
  getCustomSkillIds,
  getChargenCustomSkillIds,
  getTrainersFor,
  getGuildRankSkillsFor,
  getEnchantableCustomSkills,
  getLootPoolCustomSkillIds,
  normalizeCustomSkillEntry,
  sanitizeCustomSkills,
  sanitizeCustomSkillNumberMap,
  registerSkillRaisedListener,
  unregisterSkillRaisedListener,
  notifySkillRaised,
  PRIMARY_ATTR_TO_STAT,
  governingStatForCustomSkill,
} from './skills/skillRegistry.js';

setMasterySkillGate(isSkillActive);

export const SKILLS = Object.freeze({
  Medical: 0,
  Etiquette: 1,
  Streetwise: 2,
  Jumping: 3,
  Orcish: 4,
  Harpy: 5,
  Giantish: 6,
  Dragonish: 7,
  Nymph: 8,
  Daedric: 9,
  Spriggan: 10,
  Centaurian: 11,
  Impish: 12,
  Lockpicking: 13,
  Mercantile: 14,
  Pickpocket: 15,
  Stealth: 16,
  Swimming: 17,
  Climbing: 18,
  Backstabbing: 19,
  Dodging: 20,
  Running: 21,
  Destruction: 22,
  Restoration: 23,
  Illusion: 24,
  Alteration: 25,
  Thaumaturgy: 26,
  Mysticism: 27,
  ShortBlade: 28,
  LongBlade: 29,
  HandToHand: 30,
  Axe: 31,
  BluntWeapon: 32,
  Archery: 33,
  CriticalStrike: 34,
});
export const SKILL_COUNT = 35;

/** DFCareer.MagicSkills - the six schools. One home: the custom-class
 *  builder's Spellsword rule (U20a) and SetEnemyCareer's flat magic
 *  skill (enemySpells) had grown byte-identical private copies. */
export const MAGIC_SKILLS = Object.freeze([
  SKILLS.Destruction,
  SKILLS.Restoration,
  SKILLS.Illusion,
  SKILLS.Alteration,
  SKILLS.Thaumaturgy,
  SKILLS.Mysticism,
]);
/** The enum KEYS, index-ordered (the enum inverted once). Code
 *  identity - not what a window prints. */
export const SKILL_KEYS = Object.freeze(
  Object.entries(SKILLS).reduce((a, [k, v]) => {
    a[v] = k;
    return a;
  }, new Array(SKILL_COUNT)),
);

/** U10: what a window PRINTS - TextProvider.GetSkillName's strings
 *  (Internal_Strings.csv:380-400,498): the enum key with a space
 *  before each interior capital, and Hand-to-Hand hyphenated. The
 *  port printed the raw enum key, so the char sheet and the new
 *  chargen skills screen read "ShortBlade" and "BluntWeapon" where
 *  classic reads "Short Blade" and "Blunt Weapon".
 *  L10N3d: GetSkillName's keys (TextProvider.cs:415-483), each word read
 *  in the player's language when a window reads it - an element of the
 *  array is a getter. Orcish and Daedric read their skill rows and revert
 *  to the language's own name (GetLocalizedTextWithReversion) where a pack
 *  predates them. Pickpocket stays the port's English; DFU ships
 *  "Pickpocketing". */
const SKILL_TEXT = localizedStrings({
  medical: 'Medical',
  etiquette: 'Etiquette',
  streetwise: 'Streetwise',
  jumping: 'Jumping',
  orcishSkill: 'Orcish',
  harpy: 'Harpy',
  giantish: 'Giantish',
  dragonish: 'Dragonish',
  nymph: 'Nymph',
  daedricSkill: 'Daedric',
  spriggan: 'Spriggan',
  centaurian: 'Centaurian',
  impish: 'Impish',
  lockpicking: 'Lockpicking',
  mercantile: 'Mercantile',
  pickpocket: 'Pickpocket',
  stealth: 'Stealth',
  swimming: 'Swimming',
  climbing: 'Climbing',
  backstabbing: 'Backstabbing',
  dodging: 'Dodging',
  running: 'Running',
  destruction: 'Destruction',
  restoration: 'Restoration',
  illusion: 'Illusion',
  alteration: 'Alteration',
  thaumaturgy: 'Thaumaturgy',
  mysticism: 'Mysticism',
  shortBlade: 'Short Blade',
  longBlade: 'Long Blade',
  handToHand: 'Hand-to-Hand',
  axe: 'Axe',
  bluntWeapon: 'Blunt Weapon',
  archery: 'Archery',
  criticalStrike: 'Critical Strike',
});
const skillWord = (k) => {
  if (k === 'Orcish')
    return getLocalizedTextWithReversion(
      'orcishSkill',
      TextCollections.Internal,
      false,
      localizedText('orcish', 'Orcish'),
    );
  if (k === 'Daedric')
    return getLocalizedTextWithReversion(
      'daedricSkill',
      TextCollections.Internal,
      false,
      localizedText('daedric', 'Daedric'),
    );
  return SKILL_TEXT[k[0].toLowerCase() + k.slice(1)];
};
export const SKILL_NAMES = Object.freeze(
  SKILL_KEYS.reduce((a, k, id) => Object.defineProperty(a, id, { enumerable: true, get: () => skillWord(k) }), []),
);

/** DaggerfallUnityItem.GetWeaponSkillUsed -> skill id, by name. */
export const WEAPON_SKILL = Object.freeze({
  Dagger: SKILLS.ShortBlade,
  Tanto: SKILLS.ShortBlade,
  Wakazashi: SKILLS.ShortBlade,
  Shortsword: SKILLS.ShortBlade,
  Broadsword: SKILLS.LongBlade,
  Longsword: SKILLS.LongBlade,
  Saber: SKILLS.LongBlade,
  Katana: SKILLS.LongBlade,
  Claymore: SKILLS.LongBlade,
  'Dai-Katana': SKILLS.LongBlade,
  'Battle Axe': SKILLS.Axe,
  'War Axe': SKILLS.Axe,
  Staff: SKILLS.BluntWeapon,
  Mace: SKILLS.BluntWeapon,
  Flail: SKILLS.BluntWeapon,
  Warhammer: SKILLS.BluntWeapon,
  'Short Bow': SKILLS.Archery,
  'Long Bow': SKILLS.Archery,
});

/** DaggerfallSkills.GetPermanentSkillValue (:163-186) - the STORED
 *  value, and DFU's own comment on it is "does not include effect
 *  mods". Read across both entity shapes: enemies carry the
 *  SetEnemyCareer FLAT number (every skill equal, verbatim); the
 *  player carries the rolled 35-array after chargen (and the flat
 *  interim before it). Per-skill PINS (SetPermanentSkillValue on
 *  specific ids - S16 forces spellcasting enemies' six magic skills
 *  to 80) ride entity.skillOverrides over either base shape.
 *
 *  DFU keeps the two getters apart on purpose and the laws that read
 *  them CHOSE: guild rank (Guild.CalculateNumHighLowSkills :124) and
 *  the training cap (DaggerfallGuildServiceTraining.cs:101) read this
 *  one, so a worn Fortify/EnhancesSkill item cannot buy a promotion
 *  or move the 50-cap. */
export function ensureCustomSkillEntry(entity, skillId) {
  if (!entity || typeof skillId !== 'string' || !isSkillRegistered(skillId)) return null;
  const map = (entity.customSkills ??= {});
  if (!map[skillId] || typeof map[skillId] !== 'object') {
    const def = getSkillDef(skillId);
    map[skillId] = { value: def?.startingValue ?? 5, uses: 0, recentlyRaised: false };
  }
  return map[skillId];
}

export function permanentSkillValue(entity, skillId) {
  const o = entity.skillOverrides;
  if (o && o[skillId] != null) return o[skillId];
  const s = entity.skills;
  if (typeof skillId === 'string') {
    const customVal = entity.customSkills?.[skillId]?.value;
    if (typeof customVal === 'number') return customVal;
    return typeof s === 'number' ? s : 0;
  }
  if (typeof s === 'number') return s;
  return s?.[skillId] ?? 0;
}

/** DaggerfallSkills.GetLiveSkillValue (:135-143): the permanent value
 *  PLUS the effect mod. */
export function skillValue(entity, skillId) {
  const o = entity.skillOverrides;
  if (o && o[skillId] != null) return o[skillId];
  // E1: SetSkillMod's channel (EnhancesSkill +15) - DFU's
  // Skills.GetLiveSkillValue adds the mod to every read, cleared and
  // re-applied per round by the constant-effect pass. The fold is
  // entity._enchantMods; a host that never pumps reads +0.
  let mod = entity._enchantMods?.skillMods?.[skillId] ?? 0;
  // V2a: the racial override's own SetSkillMod producer - the curse
  // entry's map (lycanthropy +30 on its seven skills), the same
  // cleared-and-reapplied cadence through lycanthropyMagicRound
  const list = entity.activeEffects;
  if (list) {
    for (const a of list) {
      if ((a.kind === 'racialOverride' || a.kind === 'lichdom' || a.kind === 'ancient_lichdom') && !a.ended) {
        mod += a.skillMods?.[skillId] ?? 0;
      }
    }
  }
  mod += entity._mods?.skills?.[skillId] ?? 0; // RF1: the port's modifier channels (systems/entityMods.js), a field read - this leaf stays import-free
  // SOFTCAP1: what a FORMULA reads - the mentored permanent value (mentor
  // mode's overlay, a no-op outside it), past 100 at a quarter a point plus
  // the milestones (skillSoftcap.js effectiveSkill). Below 100 both are the
  // identity, so every DFU number there is unchanged.
  // SOFTCAP3: and Master Skills off (or offline) reads a player's skill above 100 as 100 - kept, not lost
  return (
    effectiveSkill(mentoredSkill(entity, masterCappedSkill(entity, permanentSkillValue(entity, skillId), skillId))) +
    mod
  ); // SOFTCAP4: only a MASTERED skill reads past 100
}

/** SOFTCAP1: the effect mods skillValue adds, alone (the display reads) - enchantments, Fortify, the vampire's and
 *  the werewolf's +30. They sit ON TOP of the softcap: a trained 200 reads 140 in a formula, a cursed one 170. */
export function skillModOf(entity, skillId) {
  let mod = entity._enchantMods?.skillMods?.[skillId] ?? 0;
  const list = entity.activeEffects;
  if (list) {
    for (const a of list) {
      if ((a.kind === 'racialOverride' || a.kind === 'lichdom' || a.kind === 'ancient_lichdom') && !a.ended) {
        mod += a.skillMods?.[skillId] ?? 0;
      }
    }
  }
  return mod + (entity._mods?.skills?.[skillId] ?? 0);
}

/** SOFTCAP1: what a SCREEN prints - the value on the 0..200 scale the
 *  player climbs (mentored while mentoring), plus the live mods, WITHOUT
 *  the softcap's quarter weighting. Every skill UI reads this, so a 150
 *  reads 150 and never the 112 a formula sees. */
export function displaySkillValue(entity, skillId) {
  const o = entity.skillOverrides;
  if (o && o[skillId] != null) return o[skillId];
  return (
    mentoredSkill(entity, masterCappedSkill(entity, permanentSkillValue(entity, skillId), skillId)) +
    skillModOf(entity, skillId)
  );
}

/** SOFTCAP1: the REAL value (no mentor cap), plus mods - the number in
 *  brackets beside a mentored one. */
export function realSkillValue(entity, skillId) {
  const o = entity.skillOverrides;
  if (o && o[skillId] != null) return o[skillId];
  return permanentSkillValue(entity, skillId) + skillModOf(entity, skillId);
}

/** SOFTCAP1: "85 (150)" while mentoring lowers it, "150" otherwise. */
export function skillValueText(entity, skillId) {
  const shown = displaySkillValue(entity, skillId);
  const real = realSkillValue(entity, skillId);
  return real !== shown ? `${shown} (${real})` : String(shown);
}

/** TallySkill (the E3c flag clears): count a use toward advancement.
 *  The 20000 clamp is VERBATIM (PlayerEntity.TallySkill) - and it is
 *  what keeps the source's (uses * reflexesMod) >> 16 inside int32:
 *  20000 * 0x14000 fits; an unclamped tally would overflow the shift
 *  in C# and JS alike (caught by S3b's own test). */
function customSkillCategory(skillId) {
  const def = getSkillDef(skillId);
  if (!def) return SKILL_CATEGORY.other;
  if (def.isMagic || def.category === 'magic') return SKILL_CATEGORY.magic;
  if (def.category === 'combat' || def.isArmor || def.category === 'armor') return SKILL_CATEGORY.combat;
  if (def.category === 'stealth') return SKILL_CATEGORY.stealth;
  return SKILL_CATEGORY.other;
}

function customOvercapTallyWeight(entity, skillId, amount, skill, now = Date.now()) {
  if (!(amount > 0) || skill >= SKILL_HARD_CAP) return 0;
  const cat = customSkillCategory(skillId);
  const c = entity?._skillChallenge;
  const ch = c && now - c.at <= CHALLENGE_TTL_MS ? c : null;
  let q;
  if (cat === SKILL_CATEGORY.combat) q = ch ? challengeQuality(ch.tier, skill) : 0;
  else if (cat === SKILL_CATEGORY.magic) q = Math.max(UNCHALLENGED_MAGIC_WEIGHT, ch ? challengeQuality(ch.tier, skill) : 0);
  else q = 1;
  if (q <= 0) return 0;
  const all = (entity._skillSpam ??= {});
  const s = all[skillId] ?? { v: 0, at: now };
  const dt = Math.max(0, now - s.at);
  s.v = s.v * Math.pow(0.5, dt / SPAM_HALF_LIFE_MS) + amount * q;
  s.at = now;
  all[skillId] = s;
  const free = SPAM_FREE_BURST[cat] ?? 6;
  const spam = s.v <= free ? 1 : free / s.v;
  return amount * q * spam;
}

function pupilUsesCustom(entity, skillId, amount) {
  const frac = (entity._pupilFracCustom ??= {});
  const total = (frac[skillId] ?? 0) + amount * MENTOR_PUPIL_TALLY;
  const whole = Math.floor(total + 1e-9);
  frac[skillId] = total - whole;
  return whole;
}

export function tallySkill(entity, skillId, amount = 1, movement = false) {
  if (typeof skillId === 'string') {
    if (!isSkillActive(skillId)) return;
    const entry = ensureCustomSkillEntry(entity, skillId);
    if (!entry) return;
    const real = entry.value ?? 0;
    if (real >= SKILL_SOFT_CAP && skillCanPassCap(entity, skillId)) {
      if (real >= SKILL_HARD_CAP) return;
      const w = customOvercapTallyWeight(entity, skillId, amount, mentoredSkill(entity, real)) * bookSkillRateBonus(entity, skillId, true);
      if (!(w > 0)) return;
      const frac = (entity.customSkillUseFrac ??= {});
      const total = (frac[skillId] ?? 0) + w;
      const whole = Math.floor(total);
      frac[skillId] = total - whole;
      if (!whole) return;
      entry.uses += whole;
      return;
    }
    const baseAmt = entity._pupil ? pupilUsesCustom(entity, skillId, amount) : amount;
    entry.uses += bookScaledUsesCustom(entity, skillId, baseAmt);
    if (entry.uses > 20000) entry.uses = 20000;
    return;
  }
  if (!entity.skillUses) return;
  // SOFTCAP1: a skill at 100+ counts only REAL use (skillSoftcap.js
  // overcapTallyWeight - a foe tough for the skill, no spam). The weight
  // is fractional, so the remainder rides entity.skillUseFrac and only
  // whole uses reach the int32 counter below. MENTOR2: the foe is weighed
  // against the skill the mentor FIGHTS with (mentoredSkill) - the fight
  // they had; the cost ladder still reads the real value.
  const real = Array.isArray(entity.skills) ? (entity.skills[skillId] ?? 0) : 0;
  // SOFTCAP3: only while Master Skills is in force - off, the use is tallied as Daggerfall always did (a skill at
  // 100 simply never spends it)
  if (real >= SKILL_SOFT_CAP && skillCanPassCap(entity, skillId)) {
    // SOFTCAP4: and only for a MASTERED skill
    if (real >= SKILL_HARD_CAP) return;
    const w = (movement
      ? movementTallyWeight(entity, skillId, amount, real)
      : overcapTallyWeight(entity, skillId, amount, mentoredSkill(entity, real))) * bookSkillRateBonus(entity, skillId, true); // MOVE-REAL; MENTOR2
    if (!(w > 0)) return;
    const frac = (entity.skillUseFrac ??= new Array(SKILL_COUNT).fill(0));
    const total = (frac[skillId] ?? 0) + w;
    const whole = Math.floor(total);
    frac[skillId] = total - whole;
    if (!whole) return;
    // MOVE-BANK (FIELD BUGS 2026-10-01 #7): past 100 the count is PROGRESS's - advancement.js raiseSkills spends it in
    // float, so DFU's 20000 clamp below (which keeps its int32 shift in range) has nothing to guard here. It threw away
    // everything a mastered runner ran past 83 minutes between two rests (four uses a second), and at level 30 a full
    // bucket was 0.68 of the first point however long the run.
    entity.skillUses[skillId] += whole;
    return;
  }
  const baseAmt = entity._pupil ? pupilUses(entity, skillId, amount) : amount;
  entity.skillUses[skillId] += bookScaledUses(entity, skillId, baseAmt);
  if (entity.skillUses[skillId] > 20000) entity.skillUses[skillId] = 20000;
}

/** SKILL-BOOKS: scale uses below 100 by the permanent studied-book rate bonus (no-op at 1.0). */
function bookScaledUses(entity, skillId, amount) {
  if (!(amount > 0) || !entity?.booksStudied?.length) return amount;
  const mult = bookSkillRateBonus(entity, skillId, false);
  if (mult === 1) return amount;
  const frac = (entity._bookFrac ??= new Array(SKILL_COUNT).fill(0));
  const total = (frac[skillId] ?? 0) + amount * mult;
  const whole = Math.floor(total + 1e-9);
  frac[skillId] = total - whole;
  return whole;
}

function bookScaledUsesCustom(entity, skillId, amount) {
  if (!(amount > 0) || !entity?.booksStudied?.length) return amount;
  const mult = bookSkillRateBonus(entity, skillId, false);
  if (mult === 1) return amount;
  const frac = (entity._bookCustomFrac ??= {});
  const total = (frac[skillId] ?? 0) + amount * mult;
  const whole = Math.floor(total + 1e-9);
  frac[skillId] = total - whole;
  return whole;
}

/** MENTOR2: a pupil beside a mentor (mentorMode.js refreshPupil) trains MENTOR_PUPIL_TALLY times as fast below 100 -
 *  whole uses, the fraction carried on `_pupilFrac` (never saved). */
function pupilUses(entity, skillId, amount) {
  const frac = (entity._pupilFrac ??= new Array(SKILL_COUNT).fill(0));
  const total = (frac[skillId] ?? 0) + amount * MENTOR_PUPIL_TALLY;
  const whole = Math.floor(total + 1e-9);
  frac[skillId] = total - whole;
  return whole;
}

/** MOVE-REAL: a movement skill's use FROM MOTION - the run's quarter second, the jump, the swim's minute, the climb's
 *  check. Below 100 it is TallySkill verbatim; past 100 it counts the ground the body covered (skillSoftcap.js
 *  movementTallyWeight), never a spam counter. Training and quests tally these skills through tallySkill. */
export function tallyMovementSkill(entity, skillId, amount = 1) {
  tallySkill(entity, skillId, amount, true);
}

// ---- PlayerEntity.skillsRecentlyRaised (:70, :218-231) -------------
//
// DFU keeps a uint[2] BITMASK of the skills that have gone up since
// the character sheet was last closed, and the sheet uses it for one
// thing: TextProvider.GetSkillSummary (:490-496) formats a raised
// skill's whole row as TextHighlight instead of Text, so the skills
// popup tells the player what the last rest bought them.
// CheckIfDoneLeveling (:433-455) clears the mask on any close that is
// NOT a level-up close, which is what "highlighted until viewed"
// means - a sheet opened to distribute level-up points leaves the
// marks standing for the next visit.
//
// TWO WORDS because DFU stores two, and the save field is spelled
// `skillsRecentlyRaised` (SerializableGameObject.cs:174,
// SerializablePlayer.cs:125,292) - the same name here so the
// save lane and this one meet on one field rather than two.
export const SKILLS_RECENTLY_RAISED_WORDS = 2;

/** Lazily minted, because an entity literal that predates this field
 *  (a loaded save, a test's hand-built player) must still raise a
 *  skill rather than throw. DFU's array is constructed with the
 *  entity; ours defaults on first touch to the same all-zero state. */
function raisedWords(entity) {
  if (!entity.skillsRecentlyRaised || entity.skillsRecentlyRaised.length < SKILLS_RECENTLY_RAISED_WORDS) {
    entity.skillsRecentlyRaised = new Array(SKILLS_RECENTLY_RAISED_WORDS).fill(0);
  }
  return entity.skillsRecentlyRaised;
}

/** PlayerEntity.GetSkillRecentlyIncreased (:218-221). */
export function getSkillRecentlyIncreased(entity, skillId) {
  if (typeof skillId === 'string') return Boolean(entity?.customSkills?.[skillId]?.recentlyRaised);
  const w = raisedWords(entity);
  return (w[Math.floor(skillId / 32)] & (1 << (skillId % 32))) !== 0;
}

/** PlayerEntity.SetSkillRecentlyIncreased (:223-226). The `>>> 0` is
 *  the C# uint: Axe is skill 31, and `1 << 31` is NEGATIVE in JS, so
 *  an unmasked store would leave the word as a negative int32 and any
 *  save writing it as unsigned would disagree with this one. */
export function setSkillRecentlyIncreased(entity, skillId) {
  if (typeof skillId === 'string') {
    const entry = ensureCustomSkillEntry(entity, skillId);
    if (entry) entry.recentlyRaised = true;
    return;
  }
  const w = raisedWords(entity);
  const i = Math.floor(skillId / 32);
  w[i] = (w[i] | (1 << (skillId % 32))) >>> 0;
}

/** PlayerEntity.ResetSkillsRecentlyRaised (:228-231) - Array.Clear
 *  over both words. */
export function resetSkillsRecentlyRaised(entity) {
  raisedWords(entity).fill(0);
  if (entity?.customSkills && typeof entity.customSkills === 'object') {
    for (const entry of Object.values(entity.customSkills)) {
      if (entry && typeof entry === 'object') entry.recentlyRaised = false;
    }
  }
}

/** PlayerEntity.SetCurrentLevelUpSkillSum's sum: sum(primary) +
 *  sum(major) - lowest major + highest minor. Its one home (AUDIT 68
 *  S24-levelup-sum-duplicate): chargen's anchor took an inline copy
 *  because chargen.js cannot import advancement.js, which re-exports
 *  it from this leaf both read. */
export function levelUpSkillSum(entity) {
  const c = entity.career;
  // SOFTCAP1: each skill enters the sum at its EFFECTIVE value - verbatim to
  // 100, a quarter a point past it - so the long grind above 100 still
  // moves the level, slowly, instead of turning every eight-times-dearer
  // point into a full point of level progress.
  // CSF: custom career skills whose mod is uninstalled/inactive stay out of the sum cleanly (read via permanentSkillValue; never NaN).
  const v = (id) => {
    const raw = typeof id === 'string' ? (isSkillActive(id) ? permanentSkillValue(entity, id) : 0) : entity.skills[id];
    return effectiveSkill(masterCappedSkill(entity, raw, id)); // SOFTCAP3: capped at 100 while Master Skills is off
  };
  let sum = 0;
  for (const id of c.primarySkills) sum += v(id);
  let lowestMajor = Infinity;
  for (const id of c.majorSkills) {
    const x = v(id);
    sum += x;
    if (x < lowestMajor) lowestMajor = x;
  }
  sum -= lowestMajor;
  let highestMinor = -Infinity;
  for (const id of c.minorSkills) {
    const x = v(id);
    if (x > highestMinor) highestMinor = x;
  }
  return sum + highestMinor;
}

/** Verbatim AcrobatMotor.jumpSpeedMultiplier (:88-105): 1 +
 *  JumpingSkill * 0.5 / 100 (skill adds up to +50% force), plus
 *  athleticismMultiplier 0.1 when the career carries Athleticism.
 *
 *  AUDIT 18: the +10% used to be a hard 0 behind a placeholder flag
 *  blaming a decode that had ALREADY SHIPPED in U20b
 *  (specialAdvantages.js parses the bitfield) - and CLASS09 (Acrobat)
 *  carries abilityFlagsAndSpellPointsBitfield 0x1406, so a VANILLA
 *  Acrobat, not just a custom class, jumped 10% short. (ROAD-F GS2
 *  reworded this sentence off the flag grep's marker: it is a
 *  RETIREMENT RECORD, and tools/flagSites.mjs deliberately does not
 *  try to read tense, so a past-tense mention of the token kept
 *  listing a closed departure on bible/Home.md's open list.)
 *
 *  D9: improvedAthleticism (+0.1, AcrobatMotor.cs:15) now ships too.
 *  It is an ImprovesTalents ENCHANTMENT (ImprovesTalents.cs:75-88 ->
 *  _enchantMods.improvedAthleticism, E1's fold) and DFU adds it
 *  NESTED INSIDE the career check (:96-101)
 *
 *      if (Career.Athleticism) {
 *          jumpSpeedMultiplier += athleticismMultiplier;
 *          if (ImprovedAthleticism) += improvedAthleticismMultiplier;
 *      }
 *
 *  - exactly the shape shared.js:"export function fatigueLossMultiplierFor" already uses for the same pair
 *  on the fatigue rate, so the item alone does nothing and the two
 *  together make +20%. X1 landed the Jump SPELL's term (+0.6,
 *  AcrobatMotor's own jumpSpellMultiplier :16, added when
 *  IsEnhancedJumping :104-105 - which the port reads as the live
 *  'jumping' effect). P14. */
export const JUMP_SPELL_MULTIPLIER = 0.6; // AcrobatMotor.cs:16
export const ATHLETICISM_MULTIPLIER = 0.1; // AcrobatMotor.cs:14
export const IMPROVED_ATHLETICISM_MULTIPLIER = 0.1; // AcrobatMotor.cs:15
/** DaggerfallEntity.IsEnhancedJumping (:85) - raised by the Jumping
 *  effect's Start and cleared by its End (Jumping.cs:84/:94). TWO
 *  AcrobatMotor members read it: the +0.6 liftoff term below (:104-105)
 *  and CheckAirControl's mid-air steering disjunct (:145, AUDIT 64 F2),
 *  so the one activeEffects read lives here beside the formula rather
 *  than being restated at each motor construction site. */
/** How much faster an Athleticism career runs on foot than another. DFU's Athleticism moves only the jump and fatigue. */
export const ATHLETICISM_RUN_SCALE = 1.1;
/** The scale of `entity`'s run on foot: Athleticism's, else 1. @param {any} entity */
export function runStrideOf(entity) {
  const bits = entity?.career?.abilityFlagsAndSpellPointsBitfield ?? 0;
  return (bits & SPECIAL_ABILITY_BITS.athleticism) === SPECIAL_ABILITY_BITS.athleticism ? ATHLETICISM_RUN_SCALE : 1;
}
export const isEnhancedJumping = (entity) => !!entity?.activeEffects?.some((a) => a.kind === 'jumping');
export function jumpSpeedMultiplier(entity) {
  let m = 1 + (skillValue(entity, SKILLS.Jumping) * 0.5) / 100;
  if (isEnhancedJumping(entity)) m += JUMP_SPELL_MULTIPLIER;
  // DFCareer.HasSpecialAbility: the flag masked against the
  // bitfield's LOW BYTE, verbatim (the C# (byte)flags cast).
  const bits = entity.career?.abilityFlagsAndSpellPointsBitfield ?? 0;
  if ((bits & SPECIAL_ABILITY_BITS.athleticism) === SPECIAL_ABILITY_BITS.athleticism) {
    m += ATHLETICISM_MULTIPLIER;
    // The same fold entityImprovedAthleticism (enchantments.js:"export const entityImprovedAthleticism")
    // answers, read in place: this leaf cannot import enchantments.js
    // without closing a cycle back through skills.js, which is why
    // the skillMods read above (:86) is spelled out the same way.
    if (entity._enchantMods?.improvedAthleticism) m += IMPROVED_ATHLETICISM_MULTIPLIER;
  }
  return m;
}

// ---- CSF: dual-key skill lookup & classification helpers ----

function formatUnregisteredSkillId(id) {
  const colon = id.indexOf(':');
  const slug = colon >= 0 ? id.slice(colon + 1) : id;
  const label = slug
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
  return label || id;
}

export function skillName(id) {
  if (typeof id === 'number') return SKILL_NAMES[id] ?? '';
  if (typeof id === 'string') {
    const def = getSkillDef(id);
    if (typeof def?.getName === 'function') {
      try {
        const dynamic = def.getName();
        if (typeof dynamic === 'string' && dynamic.trim()) return dynamic;
      } catch {
        // Fall back to canonical static name if custom getName throws.
      }
    }
    return def?.name ?? id;
  }
  return '';
}

export function displaySkillName(id) {
  if (typeof id === 'string' && !getSkillDef(id)) {
    return formatUnregisteredSkillId(id);
  }
  return skillName(id);
}

export function skillCustomDescription(id) {
  if (typeof id !== 'string') return '';
  const def = getSkillDef(id);
  if (!def?.description) return '';
  if (typeof def.description === 'function') {
    try {
      const dynamic = def.description();
      return typeof dynamic === 'string' ? dynamic : '';
    } catch {
      return '';
    }
  }
  return typeof def.description === 'string' ? def.description : '';
}

export function allActiveSkillIds() {
  const vanilla = [];
  for (let i = 0; i < SKILL_COUNT; i++) vanilla.push(i);
  return [...vanilla, ...getCustomSkillIds({ activeOnly: true })];
}

export function isMagicSkill(id) {
  if (typeof id === 'number') return MAGIC_SKILLS.includes(id);
  if (typeof id === 'string') return Boolean(isSkillActive(id) && getSkillDef(id)?.isMagic);
  return false;
}

export function isLanguageSkill(id) {
  if (typeof id === 'number') return id >= SKILLS.Orcish && id <= SKILLS.Impish;
  if (typeof id === 'string') return Boolean(isSkillActive(id) && getSkillDef(id)?.isLanguage);
  return false;
}

export function isArmorSkill(id) {
  if (typeof id === 'string') return Boolean(isSkillActive(id) && getSkillDef(id)?.isArmor);
  return false;
}

export function orphanedCareerSkills(entity) {
  const c = entity?.career;
  if (!c) return [];
  const all = [...(c.primarySkills ?? []), ...(c.majorSkills ?? []), ...(c.minorSkills ?? [])];
  return all.filter((id) => typeof id === 'string' && !isSkillActive(id));
}
