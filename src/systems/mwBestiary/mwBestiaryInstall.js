// @ts-check
// Installer for DFF Morrowind Bestiary (29 creatures, IDs 300..328).
// Always registers enemy rows, careers, localized names, 2D derived sprites, and 3D Morrowind CREA matches
// so existing saves never break; actual spawning is gated by mwBestiaryOn() (feat:dff-mw-bestiary).

import { registerEnemyRows, ENEMY_BASICS } from '../../characters/enemy/enemyBasics.js';
import { registerCustomCareerTemplate, registerCustomEnemyName } from '../../characters/enemy/customEnemies.js';
import { registerCustomEnemyNameText, t } from '../textManager.js';
import { registerCreatureMatches } from '../../characters/creatureBodies.js';
import { registerFoeGhost } from '../../characters/enemy/foeLook.js';
import { registerEnemyGroup } from '../../combat/enemyGroups.js';
import {
  registerEnemyLanguage,
  unregisterEnemyLanguage,
  registerSkeletalTarget,
  registerFormulaOverride,
  formulaOverride,
} from '../../combat/formulas.js';
import { registerEnemySpellbook } from '../enemySpells.js';
import { registerEncounterTableModifier } from '../../characters/encounterTableDoor.js';
import { runMonsterHitArm, CLASSIC_HIT_ARM } from '../diseases.js';
import { newCareer, setTolerance, CAREER_SKILLS } from '../enemyExpansion/dexTables.js';
import { ENEMY_GROUPS } from '../../combat/enemyGroups.js';
import { getPref } from '../uiPrefs.js';
import { MW_BESTIARY_ENTRIES, MW_BESTIARY_BY_ID, bindBestiaryPrefReader } from './mwBestiaryData.js';
import { installMwBestiaryArt, _resetMwBestiaryArt } from './mwBestiaryArt.js';
import { mwBestiaryEncounterModifier } from './mwBestiarySpawns.js';

function buildCareer(entry) {
  const c = newCareer(entry.name);
  const st = entry.career;
  c.hitPointsPerLevel = 8;
  c.strength = st.strength;
  c.intelligence = st.intelligence;
  c.willpower = st.willpower;
  c.agility = st.agility;
  c.endurance = st.endurance;
  c.personality = st.personality;
  c.speed = st.speed;
  c.luck = st.luck;
  if (st.resists) {
    for (const [eff, tol] of Object.entries(st.resists)) {
      setTolerance(c, eff, tol);
    }
  }
  return c;
}

let _installed = false;
let _dropNameText = null;

/** Install the 29 Morrowind Bestiary creatures into all engine registries (idempotent). */
export function installMorrowindBestiary(artOpts = {}) {
  bindBestiaryPrefReader(getPref);
  if (_installed) return { count: MW_BESTIARY_ENTRIES.length };
  _installed = true;

  const rows = [];
  const creaMatches = [];
  for (const entry of MW_BESTIARY_ENTRIES) {
    rows.push([entry.id, { ...entry.basics }]);
    creaMatches.push([entry.id, entry.crea]);
    registerCustomCareerTemplate(entry.id, {
      name: entry.name,
      load: async () => buildCareer(entry),
    });
  }

  registerEnemyRows(rows);
  registerCustomEnemyName((id) => MW_BESTIARY_BY_ID.get(id)?.name ?? null);
  _dropNameText = registerCustomEnemyNameText((id) => {
    const e = MW_BESTIARY_BY_ID.get(id);
    return e ? t(e.localeKey, e.name) : null;
  });

  installMwBestiaryArt(artOpts);
  registerCreatureMatches(creaMatches);
  registerFoeGhost((id) => MW_BESTIARY_BY_ID.get(id)?.ghost === true);
  registerEnemyGroup((careerIndex) => {
    const e = MW_BESTIARY_BY_ID.get(careerIndex);
    return e ? (ENEMY_GROUPS[e.group] ?? ENEMY_GROUPS.None) : null;
  });
  registerEnemyLanguage('dff-mw-bestiary', (entity) => {
    const e = MW_BESTIARY_BY_ID.get(entity?.mobileType);
    return e?.language ? (CAREER_SKILLS[e.language] ?? null) : null;
  });
  registerSkeletalTarget((target) => {
    const e = MW_BESTIARY_BY_ID.get(target?.mobileType);
    return e ? e.isSkeletal : null;
  });
  registerEnemySpellbook((entity) => {
    const e = MW_BESTIARY_BY_ID.get(entity?.careerIndex ?? entity?.mobileType);
    return e?.spells?.length ? e.spells : null;
  });

  const prevOnHit = formulaOverride('onMonsterHit');
  registerFormulaOverride('onMonsterHit', (attacker, target, damage, deps = {}) => {
    const e = MW_BESTIARY_BY_ID.get(attacker?.mobileType);
    if (e) {
      if (e.onHitArm) runMonsterHitArm(e.onHitArm, attacker, target, damage, deps);
      return;
    }
    if (prevOnHit) {
      prevOnHit(attacker, target, damage, deps);
      return;
    }
    const classicArm = CLASSIC_HIT_ARM[attacker?.careerIndex] ?? 0;
    if (classicArm) runMonsterHitArm(classicArm, attacker, target, damage, deps);
  });

  registerEncounterTableModifier(mwBestiaryEncounterModifier);
  return { count: MW_BESTIARY_ENTRIES.length };
}

/** Test seam. */
export function _resetMorrowindBestiary() {
  for (const e of MW_BESTIARY_ENTRIES) delete ENEMY_BASICS[String(e.id)];
  _dropNameText?.();
  _dropNameText = null;
  unregisterEnemyLanguage('dff-mw-bestiary');
  _resetMwBestiaryArt();
  _installed = false;
}
