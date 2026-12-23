import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  refusesInstantDeath,
  isChampionFoe,
  glowsYellow,
  glowsAfterDeath,
  specialFoeGlow,
  STAFF_BOSS_GLOW,
} from '../../src/systems/eliteFoes.js';
import { loreFoeName, regionPlaceName, LORE_TITLE_MOST } from '../../src/systems/foeLoreNames.js';
import { foeTitle } from '../../src/systems/foeTitle.js';
import { keepsOwnName } from '../../src/scenes/specialFoeLook.js';

test('refusesInstantDeath wards elites, champions, bossTraits, Greater Giants, and DFF bosses from whole-health spells only', () => {
  const spellKill = { kind: 'spell', whole: true };
  const weaponKill = { kind: 'melee', whole: true };
  const normalSpell = { kind: 'spell', whole: false };

  assert.equal(refusesInstantDeath({}, spellKill), false);
  assert.equal(refusesInstantDeath({ eliteFoe: true }, spellKill), true);
  assert.equal(refusesInstantDeath({ champion: 'mighty' }, spellKill), true);
  assert.equal(refusesInstantDeath({ bossTraits: ['warded'] }, spellKill), true);
  assert.equal(refusesInstantDeath({ wildGiant: true }, spellKill), true);
  assert.equal(refusesInstantDeath({ noInstakill: true }, spellKill), true);
  assert.equal(refusesInstantDeath({ apotheosisAvatar: { name: 'Avatar' } }, spellKill), true);
  assert.equal(refusesInstantDeath({ apotheosisAspectBoss: true }, spellKill), true);

  assert.equal(refusesInstantDeath({ eliteFoe: true }, weaponKill), false, 'Razor weapon strike still lands');
  assert.equal(refusesInstantDeath({ eliteFoe: true }, normalSpell), false, 'ordinary spells still land');
});

test('#1905 glow rules: elites and plain champions glow blue; staffBoss and Unquiet glow yellow', () => {
  assert.equal(isChampionFoe({ champion: 'swift' }), true);
  assert.equal(isChampionFoe({ champion: '' }), false);
  assert.equal(glowsYellow({ champion: 'swift' }), false);
  assert.equal(glowsYellow({ eliteFoe: true }), false);
  assert.equal(glowsYellow({ unquiet: true }), true);
  assert.equal(glowsYellow({ champion: 'swift', unquiet: true }), true);
  assert.equal(glowsYellow({ unquiet: true, wildGiant: true }), false);
  assert.equal(glowsYellow({ staffBoss: { size: 2 } }), true);

  assert.ok(specialFoeGlow({ champion: 'swift' }, 1) > 0 && specialFoeGlow({ champion: 'swift' }, 1) < STAFF_BOSS_GLOW);
  assert.ok(specialFoeGlow({ unquiet: true }, 1) > STAFF_BOSS_GLOW);
  assert.equal(glowsAfterDeath({ champion: 'swift' }), true);
  assert.equal(glowsAfterDeath({}), false);
});

test('loreFoeName is deterministic, bounded, and foeTitle uses loreName without doubling Elite', () => {
  const a = loreFoeName({ mobileType: 7, female: false, seed: 12345, region: 17, place: 'Wayrest', home: null, race: 'Orc', bloodline: 'Lyrezi' });
  const b = loreFoeName({ mobileType: 7, female: false, seed: 12345, region: 17, place: 'Wayrest', home: null, race: 'Orc', bloodline: 'Lyrezi' });
  assert.deepEqual(a, b);
  assert.ok(a?.given);
  assert.ok(a?.title && a.title.length <= LORE_TITLE_MOST);
  assert.equal(regionPlaceName(17), 'Daggerfall');
  assert.equal(regionPlaceName(16), 'the Wrothgarian Mountains');

  assert.equal(foeTitle({ eliteFoe: true, loreName: a.title }, 'Orc'), a.title);
  assert.equal(foeTitle({ champion: 'mighty', loreName: a.title }, 'Orc'), `Mighty ${a.title}`);
});

test('keepsOwnName protects all DFF named actors from lore-name overrides', () => {
  for (const entity of [
    { revenant: { name: 'Foo' } },
    { apotheosisAvatar: { name: 'Avatar' } },
    { apotheosisAspectBoss: true },
    { divineChampion: true },
    { nemesisId: 'nem1' },
    { livingAdventurerId: 'adv1' },
    { navalOfficer: true },
    { miniDungeonLeader: true },
    { team: 'PlayerAlly' },
  ]) {
    assert.equal(keepsOwnName(entity), true);
  }
  assert.equal(keepsOwnName({ champion: 'mighty' }), false);
});
