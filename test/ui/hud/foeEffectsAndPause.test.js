import '../../modsOff.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectEnemyEffects, collectEnemyTraits } from '../../../src/ui/hud/enemyEffectsView.js';
import { foeEffectTip } from '../../../src/ui/hud/statusTips.js';
import { pinFoeTarget, foeTargetRecord, clearFoeTarget } from '../../../src/ui/hud/hudFoeTarget.js';
import {
  isTacticalPaused,
  enterTacticalPause,
  exitTacticalPause,
  toggleTacticalPause,
} from '../../../src/player/tacticalPause.js';

test('collectEnemyEffects gathers spell bundles, bleed, poison, stagger, pacified, wrathful, and aegis', () => {
  const entity = {
    mobileType: 7,
    health: 80,
    maxHealth: 100,
    bleed: { left: 3 },
    bossTraits: ['wrathful'],
    bossWrath: true,
    apotheosisAvatar: true,
    _avatarInvulnUntilMs: Date.now() + 5000,
    activeEffects: [
      {
        kind: 'paralyze',
        bundleId: 42,
        bundleName: 'Paralyze',
        bundleIcon: 12,
        bundleSelfCast: false,
        roundsRemaining: 1.5,
      },
      {
        kind: 'poison',
        roundsRemaining: 4,
      },
    ],
  };
  const foe = { entity, ai: { isHostile: false }, _bestiaryPacified: true };
  const chips = collectEnemyEffects(foe, { poise: { state: 'staggered' } });
  const keys = chips.map((c) => c.key);

  assert.ok(keys.includes('b:42'));
  assert.ok(keys.includes('bleed'));
  assert.ok(keys.some((k) => k.startsWith('raw:poison:')));
  assert.ok(keys.includes('staggered'));
  assert.ok(keys.includes('pacified'));
  assert.ok(keys.includes('wrathful'));
  assert.ok(keys.includes('aegis'));

  const paraChip = chips.find((c) => c.key === 'b:42');
  assert.equal(paraChip.kind, 'debuff');
  assert.equal(paraChip.expiring, true);
  const tip = foeEffectTip(paraChip, entity);
  assert.ok(tip.lines.some((l) => /Target cannot move/i.test(l)));

  const traits = collectEnemyTraits(entity);
  assert.equal(traits.length, 1);
  assert.equal(traits[0].id, 'wrathful');
});

test('pinFoeTarget pins unit on target bar and tacticalPause toggles cleanly', () => {
  clearFoeTarget();
  const foe = { entity: { name: 'Orc', health: 40, maxHealth: 50, mobileType: 7 }, dead: false };
  assert.equal(pinFoeTarget(foe), true);
  assert.equal(foeTargetRecord(), foe);

  exitTacticalPause({ relock: false });
  assert.equal(isTacticalPaused(), false);
  assert.equal(enterTacticalPause({ online: true }), false);
  assert.equal(isTacticalPaused(), false);

  assert.equal(toggleTacticalPause({ online: false }), true);
  assert.equal(isTacticalPaused(), true);
  assert.equal(exitTacticalPause({ relock: false }), true);
  assert.equal(isTacticalPaused(), false);
  clearFoeTarget();
});
