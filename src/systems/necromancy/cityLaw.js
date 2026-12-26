// CITY-LAW: Settlement vigilance, social reactions, and anti-necromantic criminal infractions.
//
// Key principles:
// 1. Openly commanding undead or walking as a Lich inside a settlement is a serious crime.
// 2. Disguise: Ordering minions to FEIGN_DEATH outside the city or drawing a hood avoids alarm.
// 3. Regional Law: Redguards of Hammerfell enforce shoot-on-sight capital punishment
//    for disturbing the honored dead.

import { CRIMES } from '../crimes.js';
import { setCrimeCommitted, REPUTATION_LOSS_PER_CRIME } from '../court.js';
import { racialSuppressCrime } from '../lycanthropy.js';
import { t } from '../textManager.js';
import { isLich, isAnyLich, isPlayerDisguised } from './lichdomStatus.js';
import { allSpawnedMinions, MINION_STANCES } from './minionController.js';
import { NecroConfig, SOCIAL_LAW_MODES, isNecroActive } from './necroConfig.js';

export const HAMMERFELL_REGIONS = Object.freeze(new Set([
  'Hammerfell',
  'Sentinel',
  'Alik\'r Desert',
  'Dragontail Mountains',
  'Dak\'fron',
  'Tigonus',
  'Kozanset',
  'Lainlyn',
  'Santaki',
  'Totambu',
  'Ephesus',
  'Rihad',
  'Taneth',
]));

/**
 * Pure read-only check whether the player currently has an open necromancy/lichdom violation
 * in a settlement (without mutating crimeCommitted or firing alert sinks).
 * @param {object} playerEntity
 * @param {object} [options]
 * @param {boolean} [options.isInsideSettlement=true]
 * @param {boolean} [options.isDisguised=false]
 * @returns {boolean}
 */
export function hasOpenNecroViolation(
  playerEntity,
  { isInsideSettlement = true, isDisguised = false } = {},
) {
  if (!isNecroActive() || !isInsideSettlement || !playerEntity) {
    return false;
  }
  if (NecroConfig.socialLaw === SOCIAL_LAW_MODES.OFF) {
    return false;
  }
  const effectiveDisguised = isDisguised || isPlayerDisguised(playerEntity);
  if (isAnyLich(playerEntity) && !effectiveDisguised) {
    return true;
  }
  return allSpawnedMinions().some(
    (m) => m && !m.dead && !m.rebelled && m.stance !== MINION_STANCES.FEIGN_DEATH,
  );
}

/**
 * Checks whether the player or their minions commit an open crime against settlement law.
 * @param {object} playerEntity
 * @param {object} [options]
 * @param {boolean} [options.isInsideSettlement=true]
 * @param {string} [options.regionName='Daggerfall']
 * @param {boolean} [options.isDisguised=false] Whether player has cloak hood drawn
 * @returns {{ infraction: boolean, crime: number, alertText: string|null, isHostile: boolean }}
 */
export function checkSettlementInfraction(
  playerEntity,
  {
    isInsideSettlement = true,
    regionName = 'Daggerfall',
    isDisguised = false,
    crimeAlertSink = null,
    crimeSeveritySink = null,
  } = {},
) {
  if (!isNecroActive() || !isInsideSettlement || !playerEntity) {
    return { infraction: false, crime: CRIMES.None, alertText: null, isHostile: false };
  }

  const lawMode = NecroConfig.socialLaw;
  if (lawMode === SOCIAL_LAW_MODES.OFF) {
    return { infraction: false, crime: CRIMES.None, alertText: null, isHostile: false };
  }

  const isMild = lawMode === SOCIAL_LAW_MODES.MILD;
  const isHammerfell = HAMMERFELL_REGIONS.has(regionName);
  const effectiveDisguised = isDisguised || isPlayerDisguised(playerEntity);

  // 1. Check Lich status (suppressed while Mortal Disguise spell/enchantment or hood is active)
  if (isAnyLich(playerEntity) && !effectiveDisguised) {
    const crime = isMild ? CRIMES.Vagrancy : (isHammerfell ? CRIMES.High_Treason : CRIMES.Treason);
    const curCrime = Number(playerEntity.crimeCommitted) || 0;
    if (!curCrime || (REPUTATION_LOSS_PER_CRIME[crime] ?? 0) > (REPUTATION_LOSS_PER_CRIME[curCrime] ?? 0)) {
      setCrimeCommitted(playerEntity, crime);
    }
    const alertText = isMild
      ? t('necro.law.mildLich', 'Citizens recoil in fear at your unnatural visage and whisper for the watch.')
      : (isHammerfell
        ? t('necro.law.lichHammerfell', "Defiler of ancestors! By Tu'whacca, strike the unholy fiend down!")
        : t('necro.law.lichStreet', 'A foul Lich walks our streets! Guards, sound the alarm!'));
    if (typeof crimeAlertSink === 'function') crimeAlertSink(alertText);
    if (typeof crimeSeveritySink === 'function') crimeSeveritySink(crime);
    return {
      infraction: true,
      crime,
      alertText,
      isHostile: !isMild,
    };
  }

  // 2. Check active undead minions
  const visibleMinions = allSpawnedMinions().filter(
    (m) => m && !m.dead && !m.rebelled && m.stance !== MINION_STANCES.FEIGN_DEATH,
  );

  if (visibleMinions.length > 0) {
    const crime = isMild ? CRIMES.Vagrancy : (isHammerfell ? CRIMES.High_Treason : CRIMES.Criminal_Conspiracy);
    const curCrime = Number(playerEntity.crimeCommitted) || 0;
    if (!curCrime || (REPUTATION_LOSS_PER_CRIME[crime] ?? 0) > (REPUTATION_LOSS_PER_CRIME[curCrime] ?? 0)) {
      setCrimeCommitted(playerEntity, crime);
    }
    const alertText = isMild
      ? t('necro.law.mildMinions', 'Townsfolk bar their doors at your walking dead and warn you to move on.')
      : (isHammerfell
        ? t('necro.law.minionsHammerfell', 'Desecration! A necromancer and their walking corpses defile our city!')
        : t('necro.law.minionsStreet', 'Guards! Necromancy in the city square! Slay the abominations!'));
    if (typeof crimeAlertSink === 'function') crimeAlertSink(alertText);
    if (typeof crimeSeveritySink === 'function') crimeSeveritySink(crime);
    return {
      infraction: true,
      crime,
      alertText,
      isHostile: !isMild,
    };
  }

  return { infraction: false, crime: CRIMES.None, alertText: null, isHostile: false };
}

export const checkCityLawViolation = (opts) => checkSettlementInfraction(opts.playerEntity, opts);

/**
 * Evaluates and commits a vanilla Assault crime when harvesting corpse remains
 * in a settlement or inhabited building in view of a witness.
 * Never downgrades a heavier active crime (e.g. Murder or Treason).
 * @param {object} playerEntity
 * @param {object} [options]
 * @returns {{ crimeCommitted: boolean, crime: number }}
 */
export function reportCorpseHarvestCrime(
  playerEntity,
  {
    isInsideSettlement = false,
    isInsideBuilding = false,
    isInsideDungeon = false,
    hasWitness = false,
    spawnWitnessGuards = null,
    say = null,
  } = {},
) {
  if (!isNecroActive() || !playerEntity) {
    return { crimeCommitted: false, crime: CRIMES.None };
  }
  const lawMode = NecroConfig.socialLaw;
  if (lawMode === SOCIAL_LAW_MODES.OFF) {
    return { crimeCommitted: false, crime: CRIMES.None };
  }
  if (isInsideDungeon || (!isInsideSettlement && !isInsideBuilding)) {
    return { crimeCommitted: false, crime: CRIMES.None };
  }
  if (!hasWitness || racialSuppressCrime(playerEntity)) {
    return { crimeCommitted: false, crime: CRIMES.None };
  }

  const harvestCrime = lawMode === SOCIAL_LAW_MODES.MILD ? CRIMES.Vagrancy : CRIMES.Assault;
  const currentCrime = Number(playerEntity.crimeCommitted) || 0;
  const currentWeight = REPUTATION_LOSS_PER_CRIME[currentCrime] ?? 0;
  const newWeight = REPUTATION_LOSS_PER_CRIME[harvestCrime] ?? 0;

  if (!currentCrime || newWeight > currentWeight) {
    setCrimeCommitted(playerEntity, harvestCrime);
  }

  if (lawMode !== SOCIAL_LAW_MODES.MILD && typeof spawnWitnessGuards === 'function') {
    spawnWitnessGuards();
  }
  if (typeof say === 'function') {
    say(t('necro.harvest.crimeWitnessed', 'Someone witnessed your desecration of the dead! The watch has been alerted!'));
  }

  return { crimeCommitted: true, crime: playerEntity.crimeCommitted || harvestCrime };
}
