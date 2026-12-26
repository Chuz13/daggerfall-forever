// SKILL-BOOKS: Comprehensive unit & contract test suite for Scholarly Study.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SKILLS, SKILL_COUNT, tallySkill, permanentSkillValue } from '../../src/systems/skills.js';
import { BOOK_ID_TITLES } from '../../src/systems/booksData.js';
import { PORT_BOOK_IDS } from '../../src/systems/portBooks.js';
import { bookTitle, bookValue, createBook, getBookFileName } from '../../src/systems/books.js';
import {
  SKILL_BOOK_TIERS,
  SKILL_BOOK_SERIES,
  SKILL_BOOK_BY_ID,
  SKILL_MANUAL_BOOKS,
  LANGUAGE_SKILL_IDS,
  skillBookMeta,
  skillBooksForSkill,
  openSkillManualBook,
  isValidClassicBookId,
  completedLoreSeriesCount,
} from '../../src/systems/skillBooksData.js';
import {
  SKILL_BOOKS_PREF,
  SKILL_BOOK_HINTS_PREF,
  skillBooksMode,
  bookSkillRateBonus,
  studyBookPreview,
  performBookStudy,
  applySmartBookshelf,
  formatBookshelfPickerTitles,
  rollShopSkillBookId,
  rollDungeonSkillBookId,
  skillBookCardLines,
} from '../../src/systems/skillBooks.js';
import { raiseSkills, SKILL_RAISE_CHECK_INTERVAL } from '../../src/systems/advancement.js';
import { snapshotPlayer, restorePlayer } from '../../src/systems/save/save.js';
import { setPref } from '../../src/systems/uiPrefs.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { BUILDING_TYPES } from '../../src/world/buildingNames.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function makePlayer(overrides = {}) {
  return {
    isPlayer: true,
    chargenDone: true,
    level: 5,
    reflexes: 2,
    health: 80,
    maxHealth: 80,
    fatigue: 6400,
    maxFatigue: 6400,
    stats: {
      strength: 50,
      intelligence: 55,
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
    activeEffects: [],
    booksRead: [],
    booksStudied: [],
    pendingBookInsight: {},
    startingLevelUpSkillSum: 100,
    currentLevelUpSkillSum: 100,
    lastSkillCheckTime: 0,
    ...overrides,
  };
}

test('Skill Books catalog: covers all 35 classic + 6 CSF skills x 3 tiers, zero 112/113, zero low-byte collisions', () => {
  const expectedSkills = [
    ...Array.from({ length: SKILL_COUNT }, (_, i) => i),
    'dff:conjuration',
    'dff:light_armor',
    'dff:medium_armor',
    'dff:heavy_armor',
    'dff:chronomancy',
    'dff:alchemy',
  ];
  assert.equal(Object.keys(SKILL_BOOK_SERIES).length, 41);
  assert.equal(SKILL_BOOK_BY_ID.size, 123);

  const seenIds = new Set();
  const classicLowBytes = new Set([...BOOK_ID_TITLES.keys()].map((id) => id & 0xff));
  const portLowBytes = new Set([...PORT_BOOK_IDS].map((id) => id & 0xff));

  for (const sk of expectedSkills) {
    const trio = skillBooksForSkill(sk);
    assert.equal(trio.length, 3, `skill ${String(sk)} must have 3 tiers`);
    assert.deepEqual(trio.map((m) => m.tier), [1, 2, 3]);
    for (const meta of trio) {
      assert.ok(!seenIds.has(meta.bookId), `duplicate bookId ${meta.bookId}`);
      seenIds.add(meta.bookId);
      assert.notEqual(meta.bookId, 112);
      assert.notEqual(meta.bookId, 113);
      if (SKILL_MANUAL_BOOKS.has(meta.bookId)) {
        const low = meta.bookId & 0xff;
        assert.ok(!classicLowBytes.has(low), `low byte collision with classic book for ${meta.bookId}`);
        assert.ok(!portLowBytes.has(low), `low byte collision with port book for ${meta.bookId}`);
        assert.ok(openSkillManualBook(meta.bookId)?.content?.length > 20);
      } else if (!PORT_BOOK_IDS.includes(meta.bookId)) {
        assert.ok(isValidClassicBookId(meta.bookId), `invalid classic id ${meta.bookId}`);
      }
      assert.ok(bookTitle(meta.bookId), `title resolves for ${meta.bookId}`);
      assert.ok(getBookFileName(meta.bookId), `filename resolves for ${meta.bookId}`);
    }
  }
});

test('Skill Books: classic ARENA2 files exist for all mapped classic IDs when ARENA2 is present', () => {
  const arenaBooksDir = 'D:/Games/DFO/DaggerfallGameFiles/arena2/BOOKS';
  if (!existsSync(arenaBooksDir)) return;
  for (const id of SKILL_BOOK_BY_ID.keys()) {
    if (SKILL_MANUAL_BOOKS.has(id) || PORT_BOOK_IDS.includes(id)) continue;
    const fname = getBookFileName(id);
    assert.ok(existsSync(join(arenaBooksDir, fname)), `Missing ARENA2 file ${fname} for ID ${id}`);
  }
});

test('Skill Books: balanced study grants insight + permanent rate bonus, enforces uniqueness & INT/skill gates', () => {
  setPref(SKILL_BOOKS_PREF, 'balanced');
  const p = makePlayer();
  const [t1Id, t2Id, t3Id] = SKILL_BOOK_SERIES[SKILLS.LongBlade];
  let advanced = 0;

  // Tier 1 requires no INT gate
  const res1 = performBookStudy(p, t1Id, {
    advanceMinutes: (m) => { advanced += m; },
    enemiesNearby: false,
    placeKind: 'home',
  });
  assert.equal(res1.ok, true);
  assert.equal(advanced, 60);
  assert.ok(p.booksStudied.includes(t1Id));
  assert.ok(p.booksRead.includes(t1Id));
  assert.ok(p.skillUses[SKILLS.LongBlade] > 0);
  assert.equal(bookSkillRateBonus(p, SKILLS.LongBlade, false), 1.05);

  // Re-studying the same ID is refused
  const dup = studyBookPreview(p, t1Id);
  assert.equal(dup.ok, false);
  assert.equal(dup.reason, 'alreadyStudied');

  // Tier 3 requires INT >= 60 or LongBlade >= 60
  p.stats.intelligence = 35;
  p.skills[SKILLS.LongBlade] = 25;
  assert.equal(studyBookPreview(p, t3Id).reason, 'requirements');

  // Raising skill to 60 unlocks Tier 3 even with low INT
  p.skills[SKILLS.LongBlade] = 60;
  assert.equal(studyBookPreview(p, t3Id).ok, true);

  // Enemies nearby / poison / low fatigue block study
  assert.equal(studyBookPreview(p, t2Id, { enemiesNearby: true }).reason, 'enemiesNearby');
  p.fatigue = 1;
  assert.equal(studyBookPreview(p, t2Id).reason, 'lowFatigue');
});

test('Skill Books: pendingBookInsight carries overflow across raiseSkills without loss', () => {
  setPref(SKILL_BOOKS_PREF, 'balanced');
  const p = makePlayer();
  const [t1Id] = SKILL_BOOK_SERIES[SKILLS.LongBlade];
  const prev = studyBookPreview(p, t1Id);
  // Pre-fill skillUses so skill is already ready to raise
  p.skillUses[SKILLS.LongBlade] = prev.rawNeeded;
  const res = performBookStudy(p, t1Id, { advanceMinutes: () => {}, enemiesNearby: false });
  assert.equal(res.ok, true);
  assert.ok((p.pendingBookInsight[String(SKILLS.LongBlade)] ?? 0) > 0, 'overflow buffered in pendingBookInsight');

  // Run rest advancement pass: skill rises by 1 and buffered insight drains into skillUses
  raiseSkills(p, SKILL_RAISE_CHECK_INTERVAL + 10);
  assert.equal(p.skills[SKILLS.LongBlade], 21);
  assert.ok(p.skillUses[SKILLS.LongBlade] > 0, 'drained buffered insight after skillUses reset');
  assert.equal(p.pendingBookInsight[String(SKILLS.LongBlade)], undefined);
});

test('Skill Books: permanent tallySkill rate bonus works below 100 and in Master Skills (100-200)', () => {
  setPref(SKILL_BOOKS_PREF, 'balanced');
  const p = makePlayer();
  p.booksStudied = [...SKILL_BOOK_SERIES[SKILLS.LongBlade]]; // all 3 tiers -> +15% below 100, +6% overcap
  assert.equal(bookSkillRateBonus(p, SKILLS.LongBlade, false), 1.15);
  assert.equal(bookSkillRateBonus(p, SKILLS.LongBlade, true), 1.06);

  tallySkill(p, SKILLS.LongBlade, 20);
  assert.equal(p.skillUses[SKILLS.LongBlade], 23); // 20 * 1.15 = 23

  // Passive-only mode gives +8% per book (+24%) and no direct insight
  setPref(SKILL_BOOKS_PREF, 'passive');
  assert.equal(bookSkillRateBonus(p, SKILLS.LongBlade, false), 1.24);
  setPref(SKILL_BOOKS_PREF, 'balanced');
});

test('Skill Books: Language lexicons grant direct points and +15%/book rate bonus', () => {
  setPref(SKILL_BOOKS_PREF, 'balanced');
  const p = makePlayer();
  const [orc1] = SKILL_BOOK_SERIES[SKILLS.Orcish];
  assert.ok(LANGUAGE_SKILL_IDS.has(SKILLS.Orcish));
  const res = performBookStudy(p, orc1, { advanceMinutes: () => {}, enemiesNearby: false });
  assert.equal(res.ok, true);
  assert.equal(res.gainedPoints, SKILL_BOOK_TIERS[1].langGain);
  assert.equal(p.skills[SKILLS.Orcish], 20 + SKILL_BOOK_TIERS[1].langGain);
  assert.equal(bookSkillRateBonus(p, SKILLS.Orcish, false), 1.15);
});

test('Skill Books: bookshelf enrichment, shop/dungeon rolls, save roundtrip, and settings contract', () => {
  setPref(SKILL_BOOKS_PREF, 'balanced');
  setPref(SKILL_BOOK_HINTS_PREF, 'show');

  // Bookshelf: Public Library never spawns Tier II/III; GuildHall can spawn Tier II, never Tier III
  const libShelf = { books: [28, 29, 30, 31, 43, 44, 45, 46, 47, 48], record: 1 };
  applySmartBookshelf(libShelf, { buildingType: BUILDING_TYPES.Library, buildingKey: 10 }, { locationKey: 'loc1', gameMinutes: 100 });
  for (const id of libShelf.books) {
    const m = skillBookMeta(id);
    if (m) assert.equal(m.tier, 1, 'public library only spawns Tier 1 skill books');
  }
  const titles = formatBookshelfPickerTitles(libShelf.books, makePlayer());
  assert.equal(titles.length, libShelf.books.length);

  // Shop never spawns Tier III; Dungeon Risk Tier IV can spawn Tier III
  for (let i = 0; i < 20; i++) {
    const sid = rollShopSkillBookId(20, () => i / 20);
    assert.ok(skillBookMeta(sid).tier <= 2);
  }
  const dngId = rollDungeonSkillBookId({ riskTier: 4, isBoss: true, entity: makePlayer(), rolls: () => 0.1 });
  assert.equal(skillBookMeta(dngId).tier, 3);

  // Price floor for Tier III
  const [, , t3Id] = SKILL_BOOK_SERIES[SKILLS.Destruction];
  assert.ok(bookValue(t3Id) >= SKILL_BOOK_TIERS[3].priceMin);
  assert.ok(createBook(t3Id)?.value >= SKILL_BOOK_TIERS[3].priceMin);

  // Lore series completion
  const p = makePlayer({ booksStudied: [430], pendingBookInsight: { '29': 42 }, booksRead: [28, 29, 30, 31] });
  assert.equal(completedLoreSeriesCount(p), 1);

  // Save snapshot & restore
  const snap = snapshotPlayer(p);
  const restored = makePlayer();
  restorePlayer(restored, snap);
  assert.deepEqual(restored.booksStudied, [430]);
  assert.deepEqual(restored.pendingBookInsight, { '29': 42 });

  // Settings contract
  assert.equal(skillBooksMode(), 'balanced');
  for (const id of ['dff-skill-books', 'dff-skill-book-hints']) {
    const feat = FEATURES.find((f) => f.id === id);
    assert.ok(feat, `feature ${id} exists`);
    assert.deepEqual(checkFeature(feat), []);
    const loc = whereIs(`feat:${id}`);
    assert.equal(loc?.tab.id, 'dff');
    assert.equal(loc?.section.id, 'customSkills');
  }

  setPref(SKILL_BOOKS_PREF, 'off');
  assert.equal(skillBooksMode(), 'off');
  setPref(SKILL_BOOKS_PREF, 'balanced');
});

test('Skill Books: Orcish=45 above Tier 1 cap (35) grants speed-only with clear notice, while Tier 2/3 raise Orcish directly', () => {
  setPref(SKILL_BOOKS_PREF, 'balanced');
  setPref(SKILL_BOOK_HINTS_PREF, 'show');
  const p = makePlayer();
  p.skills[SKILLS.Orcish] = 45;
  p.stats.intelligence = 65;

  const [t1Id, t2Id, t3Id] = SKILL_BOOK_SERIES[SKILLS.Orcish]; // [8, 472, 473]
  const t1Prev = studyBookPreview(p, t1Id, { placeKind: 'tavern' });
  assert.equal(t1Prev.ok, true);
  assert.equal(t1Prev.aboveCap, true);
  assert.equal(t1Prev.langGain, 0);

  const cardLines = skillBookCardLines(createBook(t1Id), p);
  assert.ok(cardLines.some((l) => l.includes('45') && l.includes('35')));

  const r1 = performBookStudy(p, t1Id, { placeKind: 'tavern' });
  assert.equal(r1.ok, true);
  assert.equal(r1.gainedPoints, 0);
  assert.equal(p.skills[SKILLS.Orcish], 45);
  assert.ok(r1.summary.includes('35'));

  const r2 = performBookStudy(p, t2Id, { placeKind: 'tavern' });
  assert.equal(r2.ok, true);
  assert.equal(r2.gainedPoints, 3);
  assert.equal(p.skills[SKILLS.Orcish], 48);

  const r3 = performBookStudy(p, t3Id, { placeKind: 'tavern' });
  assert.equal(r3.ok, true);
  assert.equal(r3.gainedPoints, 4);
  assert.equal(p.skills[SKILLS.Orcish], 52);
});

test('Skill Books: regular skill below cap reports insightPct > 0 and rest-to-advance summary', () => {
  setPref(SKILL_BOOKS_PREF, 'balanced');
  const p = makePlayer();
  p.skills[SKILLS.LongBlade] = 20;
  const [t1Id] = SKILL_BOOK_SERIES[SKILLS.LongBlade];

  const prev = studyBookPreview(p, t1Id, { placeKind: 'home' });
  assert.equal(prev.ok, true);
  assert.ok(prev.insightPct > 0);

  const res = performBookStudy(p, t1Id, { placeKind: 'home' });
  assert.equal(res.ok, true);
  assert.ok(res.summary.includes('%'));
  assert.ok(res.summary.toLowerCase().includes('rest'));
});

test('Interior Context: 41016/41017 shop/library shelves keep colliders and allowCultAltar gates cult altar swap', () => {
  const src = readFileSync(join(ROOT, 'src', 'scenes', 'interiorContext.js'), 'utf8');
  assert.match(src, /CULT_ALTAR_COLLISIONLESS_IDS\s*=\s*new\s+Set\(\[74091,\s*74082,\s*74086,\s*74237,\s*41020\]\)/);
  assert.match(src, /allowCultAltar\s*=\s*Boolean\(dfBlock\?\.isApotheosisSanctuary\s*\|\|\s*opts\.allowCultAltar\)/);
  assert.match(src, /isCultAltarModel\s*=\s*allowCultAltar\s*&&\s*CULT_ALTAR_MODEL_IDS\.has/);
  assert.match(src, /if\s*\(!isCollisionlessAltar\)\s*\{\s*collider\.addMesh/);
});
