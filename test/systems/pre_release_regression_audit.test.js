import test from 'node:test';
import assert from 'node:assert/strict';

import { snapshotPlayer, restorePlayer } from '../../src/systems/save/save.js';
import { playerEntity } from '../../src/characters/playerEntity.js';
import { WEAPON_MATERIALS, WEAPONS } from '../../src/characters/weapons.js';
import { MW_BESTIARY_ENTRIES } from '../../src/systems/mwBestiary/mwBestiaryData.js';
import { validateSpellPurchase } from '../../src/systems/spell/spellMaker.js';
import { createBankAccounts, createHouses, purchaseHouse, depositGold, TRANSACTION_RESULT } from '../../src/systems/banking.js';
import { setPref, getPref } from '../../src/systems/uiPrefs.js';
import {
  conjureBoundWeapon,
  conjurationState,
  summonConjurationAlly,
  dismissAllConjurationSummons,
} from '../../src/systems/skills/builtinConjuration.js';
import { equipItem, equipTableOf, swapHands, EQUIP_SLOTS } from '../../src/systems/equip.js';
import { setItemFields } from '../../src/systems/item/itemTemplates.js';
import { stepActiveBlock, resolveIncomingBlock, resetActiveBlock } from '../../src/combat/activeBlock.js';
import { applySpell } from '../../src/systems/effects.js';
import { endBundle } from '../../src/systems/mysticism.js';
import { builtinExpandedSpells } from '../../src/systems/spell/builtinExpandedSpells.js';
import { resolveNemesisConfrontation, createNemesisHunter, NEMESIS_ARCHETYPES, NEMESIS_RESOLUTION } from '../../src/systems/living/nemesisHost.js';
import { stockTravelingMerchantTrunk } from '../../src/systems/living/travelingMerchant.js';
import { undeadParty, addUndeadMinion, _resetUndeadCapacityForTests } from '../../src/systems/necromancy/undeadCapacity.js';
import { checkSettlementInfraction } from '../../src/systems/necromancy/cityLaw.js';
import { CRIMES, setCrimeCommitted } from '../../src/systems/court.js';
import { donate } from '../../src/systems/guild/guildServiceActions.js';
import { getReputation, GENERIC_TEMPLE } from '../../src/systems/faction/factionRep.js';
import { spendSkillPoolLowest } from '../../src/systems/chargen.js';
import { handleLichMortalFall } from '../../src/systems/necromancy/lichdomRitual.js';
import { applyLichdom, cureLichdom } from '../../src/systems/necromancy/lichdomStatus.js';
import { reconstituteAscendedGod } from '../../src/systems/apotheosis/apotheosisLive.js';
import { registerVirtualMod, clearVirtualMods, discoverMods, _resetModRegistry } from '../../src/systems/mods/modRegistry.js';
import { syncModData } from '../../src/systems/mods/modDataSync.js';
import { setModApiContext, _resetModPluginApi } from '../../src/systems/mods/modPluginApi.js';
import { loadActiveModPlugins, unloadModPlugins, _resetModPluginLoader } from '../../src/systems/mods/modPluginLoader.js';
import { resolveCastPayment, _resetCastPaymentMods } from '../../src/systems/spell/castPayment.js';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

function resetMinimalPlayer() {
  playerEntity.isPlayer = true;
  playerEntity.name = 'AuditHero';
  playerEntity.level = 10;
  playerEntity.health = 100;
  playerEntity.maxHealth = 100;
  playerEntity.magicka = 100;
  playerEntity.maxMagicka = 100;
  playerEntity.fatigue = 1000;
  playerEntity.maxFatigue = 1000;
  playerEntity.goldPieces = 500;
  playerEntity.items = [];
  playerEntity.spells = [];
  playerEntity.activeEffects = [];
  playerEntity.customSkills = {};
  playerEntity.skills = new Array(35).fill(50);
  playerEntity.stats = {
    strength: 50,
    intelligence: 80,
    willpower: 80,
    agility: 50,
    endurance: 50,
    personality: 50,
    speed: 50,
    luck: 50,
  };
  playerEntity.maxHealthLimiter = null;
  playerEntity.unlockedPerks = [];
  playerEntity.isDisguised = false;
  playerEntity.isHooded = false;
  playerEntity.phylacteryAnchor = null;
  playerEntity.conjuration = null;
  playerEntity.crimeCommitted = CRIMES.None;
  equipTableOf(playerEntity);
}

test('#1 & #14: snapshotPlayer preserves entity.conjuration and restorePlayer resets cross-save fields', () => {
  resetMinimalPlayer();
  playerEntity.conjuration = { boundWeaponUid: 'bw_1', boundSubType: 1, prevRightUid: 'rw_1', prevLeftUid: null, summons: [] };
  playerEntity.maxHealthLimiter = 42;
  playerEntity.unlockedPerks = ['perk:test'];
  playerEntity.isDisguised = true;
  playerEntity.isHooded = true;
  playerEntity.phylacteryAnchor = { x: 1, y: 2, z: 3 };

  const snap = snapshotPlayer(playerEntity);
  assert.ok(playerEntity.conjuration !== null, 'snapshotPlayer must not null entity.conjuration');
  assert.equal(snap.conjuration?.boundWeaponUid, 'bw_1');
  assert.deepEqual(snap.unlockedPerks, ['perk:test']);
  assert.equal(snap.maxHealthLimiter, 42);

  // Simulate loading a clean save B onto the same singleton playerEntity
  const cleanSnap = snapshotPlayer({ ...playerEntity, maxHealthLimiter: null, unlockedPerks: [], conjuration: null });
  restorePlayer(playerEntity, cleanSnap, null, { dryRun: true });
  assert.equal(playerEntity.maxHealthLimiter, null);
  assert.deepEqual(playerEntity.unlockedPerks, []);
  assert.equal(playerEntity.isDisguised, false);
  assert.equal(playerEntity.isHooded, false);
  assert.equal(playerEntity.phylacteryAnchor, null);
  assert.equal(playerEntity.conjuration, null);
});

test('#4 & #22: Spell Maker accepts string-keyed effects and hybrid Blood Ritual does not zero SP cost', async () => {
  const spellbook = setItemFields({ group: 'MiscItems', templateIndex: 132, value: 10 }, () => 0.5);
  const ent = { items: [spellbook], goldPieces: 9999 };
  const check = validateSpellPurchase({
    entity: ent,
    slots: [{ type: -1, subType: -1, key: 'dff:mage_armor', settings: {} }],
    goldCost: 100,
    name: 'Test Ward',
  });
  assert.equal(check.ok, true, 'validateSpellPurchase must accept string-keyed custom effects');

  // Verify Blood Magic castPayment does NOT override hybrid spells containing Blood Ritual + another effect
  unloadModPlugins();
  _resetModPluginLoader();
  _resetModPluginApi();
  _resetCastPaymentMods();
  clearVirtualMods();
  _resetModRegistry();
  const dir = join(process.cwd(), 'mods', 'examples', 'blood-magic');
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const files = {};
  for (const f of readdirSync(dir)) {
    if (f === 'manifest.json') continue;
    if (f.endsWith('.js') || f.endsWith('.json')) files[f] = readFileSync(join(dir, f), 'utf8');
  }
  setModApiContext({ player: playerEntity });
  registerVirtualMod({ ...manifest, enabled: true }, files);
  discoverMods();
  syncModData();
  await loadActiveModPlugins();

  const hybridSpell = {
    effects: [
      { type: 10, subType: 0 }, // classic Heal
      { type: -1, subType: -1, key: 'blood-magic:blood_ritual' },
    ],
  };
  const payment = resolveCastPayment(playerEntity, hybridSpell, 250);
  assert.ok(payment.magicka > 0, 'Hybrid spell with Blood Ritual must NOT bypass Magicka cost');
  unloadModPlugins();
  _resetModPluginLoader();
  _resetModPluginApi();
  _resetCastPaymentMods();
  clearVirtualMods();
  _resetModRegistry();
});

test('#5: Morrowind Bestiary minMetalToHit matches 0-indexed WEAPON_MATERIALS', () => {
  const byKey = new Map(MW_BESTIARY_ENTRIES.map((c) => [c.key, c.basics?.minMetalToHit]));
  assert.equal(byKey.get('centurionSpider'), WEAPON_MATERIALS.Iron);
  assert.equal(byKey.get('goblinWarchief'), WEAPON_MATERIALS.Steel);
  assert.equal(byKey.get('clannfear'), WEAPON_MATERIALS.Silver);
  assert.equal(byKey.get('bonelord'), WEAPON_MATERIALS.Silver);
  assert.equal(byKey.get('dwarvenSpectre'), WEAPON_MATERIALS.Silver);
  assert.equal(byKey.get('draugrLord'), WEAPON_MATERIALS.Silver);
  assert.equal(byKey.get('hunger'), WEAPON_MATERIALS.Dwarven);
  assert.equal(byKey.get('goldenSaint'), WEAPON_MATERIALS.Mithril);
  assert.equal(byKey.get('imperfect'), WEAPON_MATERIALS.Adamantium);
});

test('#8: purchaseHouse with Unified Bank ON draws from Empire Region 17 account', () => {
  const prev = getPref('unifiedBank');
  try {
    setPref('unifiedBank', true);
    const accounts = createBankAccounts(71);
    const houses = createHouses(71);
    depositGold(accounts, 17, 500000, { gold: () => 500000, deductGold: () => 500000 });
    const player = { totalGold: () => 0, gold: () => 0, deductGold: () => 0 };
    const res = purchaseHouse(accounts, houses, 23, { buildingKey: 12345 }, player, { meshRadius: 10, mapId: 100, location: 'Wayrest' });
    assert.equal(res.result, TRANSACTION_RESULT.PURCHASED_HOUSE);
  } finally {
    setPref('unifiedBank', prev);
  }
});

test('#15: Bound Weapon Swap Hands preserves bound item in items and boundWeaponUid', () => {
  resetMinimalPlayer();
  const res = conjureBoundWeapon(playerEntity, 1, { nowMinutes: 100, rounds: 10 });
  assert.ok(res?.item);
  swapHands(playerEntity);
  const st = conjurationState(playerEntity);
  assert.equal(st.boundWeaponUid, res.item.uid);
  assert.ok(playerEntity.items.includes(res.item));
  assert.equal(equipTableOf(playerEntity)[EQUIP_SLOTS.LeftHand], res.item);
});

test('#16: Active Block enforces parry re-arm cooldown on spam drops', () => {
  resetActiveBlock();
  const ent = { fatigue: 1000, maxFatigue: 1000 };
  const s1 = stepActiveBlock(0.016, { inputHeld: true, entity: ent, shield: { isShield: true, templateIndex: 110 } });
  assert.equal(s1.parryActive, true);
  assert.ok(ent.fatigue < 1000, 'Raising block should charge small fatigue cost');
  // Drop block without parrying
  stepActiveBlock(0.016, { inputHeld: false, entity: ent, shield: { isShield: true, templateIndex: 110 } });
  // Immediate re-tap on next frame should NOT arm parry during 0.5s re-arm cooldown
  const s2 = stepActiveBlock(0.016, { inputHeld: true, entity: ent, shield: { isShield: true, templateIndex: 110 } });
  assert.equal(s2.parryActive, false);
  resetActiveBlock();
});

test('#17A & #17B: Fortify Magicka cancel and Sever the Pact refund do not print free SP', () => {
  resetMinimalPlayer();
  playerEntity.magicka = 50;
  playerEntity.maxMagicka = 100;
  const font = builtinExpandedSpells().find((s) => s.index === -47114);
  applySpell(font, 10, playerEntity, {}, () => 0.5, { entity: playerEntity }, {});
  const entry = playerEntity.activeEffects.find((a) => a.kind === 'dffFortifyMagicka');
  assert.ok(entry);
  endBundle(playerEntity, entry.bundleId);
  assert.equal(playerEntity.magicka, 50, 'Canceling Fortify Magicka must not leave net free SP');

  const sm = summonConjurationAlly(playerEntity, 0, { nowMinutes: 100, rounds: 15, castCost: 14 });
  assert.ok(sm?.summon);
  const { manaRefund } = dismissAllConjurationSummons(playerEntity, 100);
  assert.ok(manaRefund <= 7, 'Sever refund must be capped <= 50% of actual castCost');
});

test('#20: Nemesis refuses bribe when player has insufficient gold', () => {
  const nem = createNemesisHunter(10, { archetype: NEMESIS_ARCHETYPES.BOUNTY_HUNTER });
  const poor = { level: 10, goldPieces: 0, skills: { [10]: 90, [14]: 90 }, stats: { personality: 80, luck: 50 } };
  const res = resolveNemesisConfrontation(poor, nem, 'streetwise', () => 0.1);
  assert.notEqual(res.resolution, NEMESIS_RESOLUTION.BRIBED);
});

test('#21: Traveling Merchant stocks General Store wares (buildingType 9)', () => {
  const trunk = stockTravelingMerchantTrunk({ regionIndex: 17, climateIndex: 230, playerEntity });
  assert.ok(Array.isArray(trunk.items) && trunk.items.length > 8);
});

test('#24: Necromancy undeadParty resolves by unique ID and prunes dead minions', () => {
  _resetUndeadCapacityForTests();
  addUndeadMinion({ id: 'sk_1', type: 'skeleton', name: 'Skeletal Minion', health: 50, maxHealth: 50 });
  addUndeadMinion({ id: 'sk_2', type: 'skeleton', name: 'Skeletal Minion', health: 50, maxHealth: 50 });
  const party = undeadParty.party;
  assert.equal(party.length, 2);
  assert.notEqual(party[0].name, party[1].name);
  undeadParty.knock('undead', 'sk_2');
  assert.equal(undeadParty.party.length, 1);
  assert.equal(undeadParty.party[0].id, 'sk_1');
  _resetUndeadCapacityForTests();
});

test('#26: Necro cityLaw does not downgrade Murder to Criminal Conspiracy', () => {
  resetMinimalPlayer();
  _resetUndeadCapacityForTests();
  addUndeadMinion({ id: 'sk_law', type: 'skeleton', name: 'Skeletal Minion', health: 50, maxHealth: 50 });
  setCrimeCommitted(playerEntity, CRIMES.Murder);
  checkSettlementInfraction(playerEntity, { isInsideSettlement: true, regionName: 'Daggerfall' });
  assert.equal(playerEntity.crimeCommitted, CRIMES.Murder);
  _resetUndeadCapacityForTests();
});

test('#27: Temple donate raises GENERIC_TEMPLE (450) when negative', () => {
  assert.equal(GENERIC_TEMPLE, 450);
  const store = { dict: new Map([[GENERIC_TEMPLE, { rep: -25 }], [36, { rep: 0 }]]) };
  const ent = { goldPieces: 1000, items: [], deductGold: (n) => { ent.goldPieces -= n; return n; }, totalGold: () => ent.goldPieces };
  const res = donate(ent, store, 36, 500, () => 0.01);
  assert.equal(res.raised, true);
  assert.equal(getReputation(store, GENERIC_TEMPLE), -24);
});

test('#30: spendSkillPoolLowest handles CSF string keys without NaN', () => {
  const skills = new Array(35).fill(10);
  const customSkills = { 'dff:conjuration': 12 };
  spendSkillPoolLowest(skills, customSkills, ['dff:conjuration', 0, 1], 6);
  assert.equal(Number.isFinite(customSkills['dff:conjuration']), true);
  assert.ok(customSkills['dff:conjuration'] >= 12);
});

test('#12: Lich reconstitution clears silenced/continuousDamage and Apotheosis rebirth fixes silenced/zeroed stats', () => {
  resetMinimalPlayer();
  applyLichdom(playerEntity);
  playerEntity.activeEffects = [
    { kind: 'silenced', ended: false },
    { kind: 'continuousDamage', ended: false },
    { kind: 'transferHealth', ended: false },
  ];
  const r1 = handleLichMortalFall(playerEntity);
  assert.equal(r1.reconstituted, true);
  assert.ok(playerEntity.activeEffects.every((a) => a.ended === true));
  cureLichdom(playerEntity);

  playerEntity.apotheosis = { ascended: true, faith: 500, rebirthCount: 0 };
  playerEntity.stats.strength = 0;
  playerEntity.activeEffects = [{ kind: 'silenced', ended: false }, { kind: 'transferHealth', ended: false }];
  const r2 = reconstituteAscendedGod(playerEntity);
  assert.equal(r2.reconstituted, true);
  assert.ok(playerEntity.activeEffects.every((a) => a.ended === true));
  assert.equal(playerEntity.stats.strength, 1);
});
