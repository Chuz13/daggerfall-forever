// COH-W6: Progression, CSF-aware softcap & Apotheosis, dff:alchemy Skill Books,
// Sovereign God Weapon Gilded rarity, and Mini-Dungeon Loot.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SKILLS, SKILL_COUNT } from '../../../src/systems/skills.js';
import {
  registerBuiltinConjuration,
} from '../../../src/systems/skills/builtinConjuration.js';
import { registerBuiltinArmorSkills } from '../../../src/systems/skills/builtinArmorSkills.js';
import { registerBuiltinAlchemy } from '../../../src/systems/skills/builtinAlchemy.js';
import {
  registerSkillRaisedListener,
  unregisterSkillRaisedListener,
} from '../../../src/systems/skills/skillRegistry.js';
import {
  skillCategory,
  SKILL_CATEGORY,
  combatEdge,
  veteranProgress,
} from '../../../src/systems/skillSoftcap.js';
import {
  SKILL_BOOK_BY_ID,
  skillBooksForSkill,
  skillBookCategory,
  openSkillManualBook,
} from '../../../src/systems/skillBooksData.js';
import { performBookStudy } from '../../../src/systems/skillBooks.js';
import {
  evaluateFateWeight,
  computeShadowResistProfile,
  isShadowResistedSkill,
  forgeSovereignGodWeapon,
  SOVEREIGN_WEAPON_TYPES,
  ensureEndgameState,
} from '../../../src/systems/apotheosis/apotheosisCore.js';
import { itemFindings } from '../../../src/systems/item/itemLaw.js';
import { rarityAttr, LOOT_RARITY_KEY } from '../../../src/systems/loot/lootRarity.js';
import { snapshotPlayer, restorePlayer } from '../../../src/systems/save/save.js';
import { generateMiniDungeonContainerLoot } from '../../../src/systems/miniDungeons/miniDungeonLoot.js';
import { isSigilStone } from '../../../src/systems/gate/gateSpoils.js';
import { isStarglass } from '../../../src/systems/starfall/starglass.js';
import { getPref, setPref } from '../../../src/systems/uiPrefs.js';

registerBuiltinConjuration();
registerBuiltinArmorSkills();
registerBuiltinAlchemy();

function makeHero(overrides = {}) {
  return {
    isPlayer: true,
    chargenDone: true,
    name: 'TestHero',
    level: 20,
    reflexes: 2,
    health: 300,
    maxHealth: 300,
    fatigue: 6400,
    maxFatigue: 6400,
    masterSkills: true,
    stats: {
      strength: 50,
      intelligence: 60,
      willpower: 50,
      agility: 50,
      endurance: 50,
      personality: 50,
      speed: 50,
      luck: 50,
    },
    career: {
      advancementMultiplier: 1,
      primarySkills: [SKILLS.LongBlade, SKILLS.Destruction, SKILLS.Restoration],
      majorSkills: [SKILLS.Stealth, SKILLS.Archery, SKILLS.Mercantile],
      minorSkills: [SKILLS.Climbing, SKILLS.Swimming, SKILLS.Lockpicking, SKILLS.Etiquette, SKILLS.Streetwise, SKILLS.Medical],
    },
    skills: new Array(SKILL_COUNT).fill(20),
    skillUses: new Array(SKILL_COUNT).fill(0),
    customSkills: {},
    items: [],
    wagonItems: [],
    equipTable: [],
    activeEffects: [],
    booksRead: [],
    booksStudied: [],
    pendingBookInsight: {},
    ...overrides,
  };
}

test('COH-W6: skillSoftcap categorizes CSF skills and reads customSkills in combatEdge/veteranProgress', () => {
  const prevConj = getPref('dffConjuration');
  const prevArmor = getPref('dffArmorSkills');
  const prevMaster = getPref('masterSkills');
  try {
    setPref('dffConjuration', true);
    setPref('dffArmorSkills', true);
    setPref('masterSkills', true);

    assert.equal(skillCategory('dff:conjuration'), SKILL_CATEGORY.magic);
    assert.equal(skillCategory('dff:heavy_armor'), SKILL_CATEGORY.combat);
    assert.equal(skillCategory('dff:alchemy'), SKILL_CATEGORY.utility);

    const hero = makeHero({
      masteredSkills: ['dff:conjuration'],
      customSkills: {
        'dff:conjuration': { value: 200, uses: 0, recentlyRaised: false },
        'dff:heavy_armor': { value: 100, uses: 0, recentlyRaised: false },
      },
    });
    assert.ok(veteranProgress(hero) > 0, 'veteranProgress must count active CSF combat/magic skills');
    assert.ok(combatEdge(hero) > 0, 'combatEdge must count active CSF skills above 100');
  } finally {
    setPref('dffConjuration', prevConj);
    setPref('dffArmorSkills', prevArmor);
    setPref('masterSkills', prevMaster);
  }
});

test('COH-W6: dff:alchemy has 3 magic skill manuals (506..508) and language study notifies listeners', () => {
  const trio = skillBooksForSkill('dff:alchemy');
  assert.equal(trio.length, 3);
  assert.deepEqual(trio.map((m) => m.bookId), [506, 507, 508]);
  assert.equal(skillBookCategory('dff:alchemy'), 'magic');
  for (const id of [506, 507, 508]) {
    assert.equal(SKILL_BOOK_BY_ID.get(id)?.skillId, 'dff:alchemy');
    assert.ok(openSkillManualBook(id)?.content?.length > 20);
  }

  const prevMode = getPref('skillBooks');
  const prevMw = getPref('mwBooks');
  const calls = [];
  registerSkillRaisedListener('coh-w6-lang-test', (_ent, sk, val) => calls.push({ sk, val }));
  try {
    setPref('skillBooks', 'balanced');
    setPref('mwBooks', 'off');
    const hero = makeHero();
    hero.skills[SKILLS.Orcish] = 10;
    const res = performBookStudy(hero, 8, { placeKind: 'library', enemiesNearby: false });
    assert.equal(res.ok, true);
    assert.ok(calls.some((c) => c.sk === SKILLS.Orcish && c.val > 10));
  } finally {
    unregisterSkillRaisedListener('coh-w6-lang-test');
    setPref('skillBooks', prevMode);
    setPref('mwBooks', prevMw);
  }
});

test('COH-W6: apotheosisCore and apotheosisLive recognize CSF skills', () => {
  const prevConj = getPref('dffConjuration');
  const prevArmor = getPref('dffArmorSkills');
  const prevAlch = getPref('alchemyProgression');
  const prevProf = getPref('offlineProfessions');
  try {
    setPref('dffConjuration', true);
    setPref('dffArmorSkills', true);
    setPref('alchemyProgression', 'csf');
    setPref('offlineProfessions', false);

    const hero = makeHero({
      customSkills: {
        'dff:conjuration': { value: 200, uses: 0, recentlyRaised: false },
        'dff:heavy_armor': { value: 100, uses: 0, recentlyRaised: false },
        'dff:alchemy': { value: 100, uses: 0, recentlyRaised: false },
      },
    });
    const fw = evaluateFateWeight(hero);
    const tr = (id) => fw.triggers.find((x) => x.id === id);
    assert.equal(tr('tr04_mystic_weave')?.natural, true);
    assert.equal(tr('tr10_peerless_warrior')?.natural, true);
    assert.equal(tr('tr23_skill_200')?.natural, true);
    assert.equal(tr('tr14_grand_artisan')?.natural, true);

    const profile = computeShadowResistProfile(hero);
    assert.ok(profile.magicSchools.includes('dff:conjuration'));
    const shadow = { shadowBoss: true, shadowResist: profile };
    assert.equal(isShadowResistedSkill(shadow, 'dff:conjuration'), true);
    assert.equal(isShadowResistedSkill(shadow, ['dff:conjuration']), true);
    assert.equal(isShadowResistedSkill(shadow, SKILLS.Destruction), false);
  } finally {
    setPref('dffConjuration', prevConj);
    setPref('dffArmorSkills', prevArmor);
    setPref('alchemyProgression', prevAlch);
    setPref('offlineProfessions', prevProf);
  }
});

test('COH-W6: forgeSovereignGodWeapon uses gilded/itemQuality 4, passes itemLaw, and migrates legacy saves', () => {
  const prevRarity = getPref(LOOT_RARITY_KEY);
  try {
    setPref(LOOT_RARITY_KEY, true);
    const god = makeHero();
    const eg = ensureEndgameState(god);
    eg.supremeGod = true;

    const forged = forgeSovereignGodWeapon(god, SOVEREIGN_WEAPON_TYPES[0].templateIndex, { force: true, nowMinutes: 1000 });
    assert.equal(forged.ok, true);
    const wpn = forged.item;
    assert.equal(wpn.rarity, 'gilded');
    assert.equal(wpn.itemQuality, 4);
    assert.equal(wpn.quality, undefined);
    assert.equal(rarityAttr(wpn), 'gilded');
    assert.deepEqual(itemFindings(wpn), []);

    // Simulate legacy pre-W6 Sovereign Weapon save item
    wpn.rarity = undefined;
    wpn.itemQuality = undefined;
    wpn.quality = 4;
    const snap = snapshotPlayer(god, { position: [0, 0, 0], yaw: 0 }, 0, { offline: true });
    const restored = makeHero();
    restorePlayer(restored, snap, []);
    const mig = restored.items.find((i) => i.apotheosisGodWeapon === true);
    assert.ok(mig);
    assert.equal(mig.rarity, 'gilded');
    assert.equal(mig.itemQuality, 4);
    assert.equal(mig.quality, undefined);
  } finally {
    setPref(LOOT_RARITY_KEY, prevRarity);
  }
});

test('COH-W6: miniDungeonLoot drops Embers/Starfall Glass with lootRarity=false and applies rarity when true', () => {
  const prevRarity = getPref(LOOT_RARITY_KEY);
  try {
    setPref(LOOT_RARITY_KEY, false);
    const lowRoll = () => 0.01;
    const itemsOff = generateMiniDungeonContainerLoot(
      { id: 'main', role: 'main', lootBias: 1.5 },
      { playerLevel: 8, lootAmountMult: 1, lootQualityMult: 1.5, rng: lowRoll },
    );
    assert.ok(itemsOff.some((it) => isSigilStone(it)), 'Embers (570) must drop even when lootRarity=false');
    assert.ok(itemsOff.some((it) => isStarglass(it)), 'Starfall Glass (576) must drop even when lootRarity=false');

    setPref(LOOT_RARITY_KEY, true);
    const itemsOn = generateMiniDungeonContainerLoot(
      { id: 'main', role: 'main', lootBias: 1.5 },
      { playerLevel: 12, lootAmountMult: 1.5, lootQualityMult: 2, rng: () => 0.001 },
    );
    assert.ok(itemsOn.some((it) => it.rarity && it.rarity !== 'common'), 'eligible gear should receive rarity when lootRarity=true');
  } finally {
    setPref(LOOT_RARITY_KEY, prevRarity);
  }
});
